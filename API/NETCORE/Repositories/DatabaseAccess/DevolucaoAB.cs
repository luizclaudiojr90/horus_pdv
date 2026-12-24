/**
 * Arquivo: API/NETCORE/Repositories/DatabaseAccess/DevolucaoAB.cs
 * Objetivo: concentra comandos SQL de trocas e devoluções, com estoque e caixa na mesma transação.
 * Entradas esperadas: recebe conexão configurada, empresa, usuário e requisição validada.
 */
using System.Data;
using System.Globalization;
using HORUSPDV_API.Models.Requests;
using HORUSPDV_API.Repositories.DataAccess;
using HORUSPDV_API.Services.Devolucoes;
using HORUSPDV_API.Services.Vales;
using Microsoft.Data.SqlClient;

namespace HORUSPDV_API.Repositories.DatabaseAccess;

public class DevolucaoAB(Connection connection)
{
    public async Task<List<DevolucaoAD>> ListarAsync(string companyId)
    {
        await using var db = await connection.OpenConnectionAsync();
        var records = new List<DevolucaoAD>();

        await using (var command = new SqlCommand(
                         """
                         SELECT d.Id, d.SaleNumber, v.CustomerName, d.Tipo, d.FormaAcerto, d.ValorDevolvido,
                                d.ValorNovo, d.Diferenca, d.Motivo, d.UsuarioName, d.DataHora
                         FROM Devolucoes d
                         INNER JOIN Vendas v ON v.Id = d.VendaId
                         WHERE d.CompanyId = @CompanyId
                         ORDER BY d.DataHora DESC;
                         """,
                         db))
        {
            command.Parameters.AddWithValue("@CompanyId", companyId);
            await using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                records.Add(new DevolucaoAD
                {
                    Id = ReadString(reader, "Id"),
                    SaleNumber = ReadString(reader, "SaleNumber"),
                    CustomerName = ReadString(reader, "CustomerName"),
                    Type = ReadString(reader, "Tipo"),
                    SettlementMethod = ReadString(reader, "FormaAcerto"),
                    ReturnedAmount = ReadDecimal(reader, "ValorDevolvido"),
                    NewItemsAmount = ReadDecimal(reader, "ValorNovo"),
                    Difference = ReadDecimal(reader, "Diferenca"),
                    Reason = ReadString(reader, "Motivo"),
                    UserName = ReadString(reader, "UsuarioName"),
                    CreatedAt = FormatDate(reader, "DataHora")
                });
            }
        }

        var byId = records.ToDictionary(item => item.Id);
        await using var itemsCommand = new SqlCommand(
            """
            SELECT i.DevolucaoId, i.Direcao, i.ProductCode, i.ProductName, i.Quantity, i.ItemTotal, i.RetornaEstoque
            FROM DevolucaoItens i
            INNER JOIN Devolucoes d ON d.Id = i.DevolucaoId
            WHERE d.CompanyId = @CompanyId
            ORDER BY i.Direcao, i.ProductName;
            """,
            db);
        itemsCommand.Parameters.AddWithValue("@CompanyId", companyId);
        await using var itemsReader = await itemsCommand.ExecuteReaderAsync();
        while (await itemsReader.ReadAsync())
        {
            if (!byId.TryGetValue(ReadString(itemsReader, "DevolucaoId"), out var record)) continue;
            record.Items.Add(new DevolucaoItemAD
            {
                Direction = ReadString(itemsReader, "Direcao"),
                ProductCode = ReadString(itemsReader, "ProductCode"),
                ProductName = ReadString(itemsReader, "ProductName"),
                Quantity = ReadDecimal(itemsReader, "Quantity"),
                ItemTotal = ReadDecimal(itemsReader, "ItemTotal"),
                ReturnToStock = ReadBool(itemsReader, "RetornaEstoque")
            });
        }

        return records;
    }

    public async Task<VendaDevolvivelAD?> ObterVendaAsync(string companyId, string saleNumber)
    {
        await using var db = await connection.OpenConnectionAsync();
        var loaded = await CarregarVendaAsync(db, null, companyId, saleNumber);
        return loaded?.Sale;
    }

    /// <summary>Registra a operação e devolve o id e, quando houver, o código do vale-troca emitido.</summary>
    public async Task<(string Id, string? VoucherCode)> RegistrarAsync(
        string companyId,
        DevolucaoRequest request,
        string usuarioId,
        string usuarioName,
        decimal dinheiroDisponivel)
    {
        DevolucaoCalculadora.ValidarRequisicao(request);
        await using var db = await connection.OpenConnectionAsync();
        await using var transaction = (SqlTransaction)await db.BeginTransactionAsync();

        try
        {
            var now = DateTimeOffset.Now;
            var openSession = await HistoricoVendasAB.ResolveActiveCaixaSessionAsync(db, transaction, companyId, now);
            // A venda fica bloqueada até o fim: duas devoluções simultâneas não devolvem a mesma peça.
            var loaded = await CarregarVendaAsync(db, transaction, companyId, request.SaleNumber.Trim())
                         ?? throw new InvalidOperationException("Venda não encontrada.");

            var records = new List<ItemRecord>();
            foreach (var returned in request.ReturnedItems)
            {
                var item = loaded.Sale.Items.FirstOrDefault(row =>
                               string.Equals(row.ItemId, returned.ItemId?.Trim(), StringComparison.OrdinalIgnoreCase))
                           ?? throw new InvalidOperationException("Peça não encontrada nesta venda.");
                var total = DevolucaoCalculadora.CalcularValorDevolvido(item, returned.Quantity);
                if (returned.ReturnToStock)
                {
                    await MovimentarEstoqueAsync(db, transaction, companyId, item.ProductCode, returned.Quantity, item.ProductName);
                }

                records.Add(new ItemRecord(
                    "ENTRADA", item.ItemId, item.ProductCode, item.ProductName, returned.Quantity,
                    item.UnitCostPrice, total, returned.ReturnToStock));
            }

            foreach (var group in (request.NewItems ?? []).GroupBy(item => item.ProductCode.Trim(), StringComparer.OrdinalIgnoreCase))
            {
                var quantity = group.Sum(item => item.Quantity);
                var product = await MovimentarEstoqueAsync(db, transaction, companyId, group.Key, -quantity, group.Key);
                if (product.SalePrice <= 0m)
                {
                    throw new InvalidOperationException($"{product.Name} está sem preço de venda cadastrado.");
                }

                records.Add(new ItemRecord(
                    "SAIDA", null, product.Code, product.Name, quantity, product.CostPrice,
                    Math.Round(product.SalePrice * quantity, 2, MidpointRounding.AwayFromZero), false));
            }

            var returnedAmount = records.Where(item => item.Direction == "ENTRADA").Sum(item => item.Total);
            var newAmount = records.Where(item => item.Direction == "SAIDA").Sum(item => item.Total);
            var difference = newAmount - returnedAmount;
            var method = DevolucaoCalculadora.ResolverFormaAcerto(request.SettlementMethod, difference);
            var type = records.Any(item => item.Direction == "SAIDA") ? "TROCA" : "DEVOLUCAO";
            var movement = DevolucaoCalculadora.ResolverMovimento(difference, method);

            if (difference < 0m && method == "dinheiro" && -difference > dinheiroDisponivel)
            {
                throw new InvalidOperationException(
                    "Não há dinheiro suficiente na gaveta para esta devolução. Faça um suprimento ou escolha outra forma.");
            }

            var id = $"dev-{Guid.NewGuid():N}";
            await using (var insert = new SqlCommand(
                             """
                             INSERT INTO Devolucoes
                                 (Id, CompanyId, VendaId, SaleNumber, CaixaSessaoId, Tipo, FormaAcerto, ValorDevolvido, ValorNovo,
                                  Diferenca, Motivo, UsuarioId, UsuarioName, DataHora)
                             VALUES
                                 (@Id, @CompanyId, @VendaId, @SaleNumber, @CaixaSessaoId, @Tipo, @FormaAcerto, @ValorDevolvido, @ValorNovo,
                                  @Diferenca, @Motivo, @UsuarioId, @UsuarioName, @DataHora);
                             """,
                             db,
                             transaction))
            {
                insert.Parameters.AddWithValue("@Id", id);
                insert.Parameters.AddWithValue("@CompanyId", companyId);
                insert.Parameters.AddWithValue("@VendaId", loaded.SaleId);
                insert.Parameters.AddWithValue("@SaleNumber", loaded.Sale.SaleNumber);
                insert.Parameters.AddWithValue("@CaixaSessaoId", openSession.SessionId);
                insert.Parameters.AddWithValue("@Tipo", type);
                insert.Parameters.AddWithValue("@FormaAcerto", method);
                insert.Parameters.AddWithValue("@ValorDevolvido", returnedAmount);
                insert.Parameters.AddWithValue("@ValorNovo", newAmount);
                insert.Parameters.AddWithValue("@Diferenca", difference);
                insert.Parameters.AddWithValue("@Motivo", Truncate(request.Reason, 300));
                insert.Parameters.AddWithValue("@UsuarioId", usuarioId);
                insert.Parameters.AddWithValue("@UsuarioName", usuarioName);
                insert.Parameters.AddWithValue("@DataHora", now);
                await insert.ExecuteNonQueryAsync();
            }

            foreach (var item in records)
            {
                await using var insertItem = new SqlCommand(
                    """
                    INSERT INTO DevolucaoItens
                        (Id, DevolucaoId, Direcao, OrigemItemId, ProductCode, ProductName, Quantity, UnitCostPrice, ItemTotal, RetornaEstoque)
                    VALUES
                        (@Id, @DevolucaoId, @Direcao, @OrigemItemId, @ProductCode, @ProductName, @Quantity, @UnitCostPrice, @ItemTotal, @RetornaEstoque);
                    """,
                    db,
                    transaction);
                insertItem.Parameters.AddWithValue("@Id", $"dvi-{Guid.NewGuid():N}");
                insertItem.Parameters.AddWithValue("@DevolucaoId", id);
                insertItem.Parameters.AddWithValue("@Direcao", item.Direction);
                insertItem.Parameters.AddWithValue("@OrigemItemId", (object?)item.SourceItemId ?? DBNull.Value);
                insertItem.Parameters.AddWithValue("@ProductCode", item.Code);
                insertItem.Parameters.AddWithValue("@ProductName", item.Name);
                AddDecimal(insertItem, "@Quantity", item.Quantity);
                insertItem.Parameters.AddWithValue("@UnitCostPrice", item.UnitCostPrice);
                insertItem.Parameters.AddWithValue("@ItemTotal", item.Total);
                insertItem.Parameters.AddWithValue("@RetornaEstoque", item.ReturnToStock);
                await insertItem.ExecuteNonQueryAsync();
            }

            string? voucherCode = null;
            if (method == ValeRegras.FormaAcerto)
            {
                voucherCode = await ValeAB.EmitirAsync(
                    db, transaction, companyId, id, loaded.Sale.SaleNumber, request.Voucher, -difference, now);
            }

            if (movement is { } cash)
            {
                await using var insertMovement = new SqlCommand(
                    """
                    INSERT INTO CaixaMovimentacoes
                        (Id, CompanyId, CaixaSessaoId, Tipo, FormaPagamento, Valor, Descricao, SaleNumber, UsuarioId, UsuarioName, DataHora)
                    VALUES
                        (@Id, @CompanyId, @CaixaSessaoId, @Tipo, @FormaPagamento, @Valor, @Descricao, @SaleNumber, @UsuarioId, @UsuarioName, @DataHora);
                    """,
                    db,
                    transaction);
                insertMovement.Parameters.AddWithValue("@Id", $"mov-{Guid.NewGuid():N}"[..36]);
                insertMovement.Parameters.AddWithValue("@CompanyId", companyId);
                insertMovement.Parameters.AddWithValue("@CaixaSessaoId", openSession.SessionId);
                insertMovement.Parameters.AddWithValue("@Tipo", cash.Tipo);
                insertMovement.Parameters.AddWithValue("@FormaPagamento", method);
                insertMovement.Parameters.AddWithValue("@Valor", cash.Valor);
                insertMovement.Parameters.AddWithValue("@Descricao",
                    $"{(type == "TROCA" ? "Diferença de troca" : "Devolução")} da venda #{loaded.Sale.SaleNumber}");
                insertMovement.Parameters.AddWithValue("@SaleNumber", loaded.Sale.SaleNumber);
                insertMovement.Parameters.AddWithValue("@UsuarioId", usuarioId);
                insertMovement.Parameters.AddWithValue("@UsuarioName", usuarioName);
                insertMovement.Parameters.AddWithValue("@DataHora", now);
                await insertMovement.ExecuteNonQueryAsync();
            }

            await transaction.CommitAsync();
            return (id, voucherCode);
        }
        catch
        {
            await transaction.RollbackAsync();
            throw;
        }
    }

    private static async Task<(string SaleId, VendaDevolvivelAD Sale)?> CarregarVendaAsync(
        SqlConnection db,
        SqlTransaction? transaction,
        string companyId,
        string saleNumber)
    {
        var lockHint = transaction is null ? string.Empty : " WITH (UPDLOCK, ROWLOCK)";
        string saleId;
        var sale = new VendaDevolvivelAD();
        await using (var command = new SqlCommand(
                         $"""
                         SELECT Id, SaleNumber, CustomerName, CustomerCpf, PaymentType, SaleDate
                         FROM Vendas{lockHint}
                         WHERE CompanyId = @CompanyId AND SaleNumber = @SaleNumber AND CanceladaEm IS NULL;
                         """,
                         db,
                         transaction))
        {
            command.Parameters.AddWithValue("@CompanyId", companyId);
            command.Parameters.AddWithValue("@SaleNumber", saleNumber);
            await using var reader = await command.ExecuteReaderAsync();
            if (!await reader.ReadAsync()) return null;
            saleId = ReadString(reader, "Id");
            sale.SaleNumber = ReadString(reader, "SaleNumber");
            sale.CustomerName = ReadString(reader, "CustomerName");
            sale.CustomerCpf = ReadString(reader, "CustomerCpf");
            sale.PaymentType = ReadString(reader, "PaymentType");
            sale.SaleDate = FormatDate(reader, "SaleDate");
        }

        await using (var command = new SqlCommand(
                         """
                         SELECT Id, ProductCode, ProductName, Quantity, UnitCostPrice, ItemTotal
                         FROM VendaItens
                         WHERE VendaId = @VendaId
                         ORDER BY Id;
                         """,
                         db,
                         transaction))
        {
            command.Parameters.AddWithValue("@VendaId", saleId);
            await using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync()) sale.Items.Add(MapReturnable(reader, false));
        }

        // Peças entregues em trocas anteriores também podem ser trocadas ou devolvidas.
        await using (var command = new SqlCommand(
                         """
                         SELECT i.Id, i.ProductCode, i.ProductName, i.Quantity, i.UnitCostPrice, i.ItemTotal
                         FROM DevolucaoItens i
                         INNER JOIN Devolucoes d ON d.Id = i.DevolucaoId
                         WHERE d.VendaId = @VendaId AND i.Direcao = N'SAIDA'
                         ORDER BY d.DataHora, i.Id;
                         """,
                         db,
                         transaction))
        {
            command.Parameters.AddWithValue("@VendaId", saleId);
            await using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync()) sale.Items.Add(MapReturnable(reader, true));
        }

        await using (var command = new SqlCommand(
                         """
                         SELECT i.OrigemItemId, SUM(i.Quantity) AS Quantity, SUM(i.ItemTotal) AS ItemTotal
                         FROM DevolucaoItens i
                         INNER JOIN Devolucoes d ON d.Id = i.DevolucaoId
                         WHERE d.VendaId = @VendaId AND i.Direcao = N'ENTRADA'
                         GROUP BY i.OrigemItemId;
                         """,
                         db,
                         transaction))
        {
            command.Parameters.AddWithValue("@VendaId", saleId);
            await using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                var sourceId = ReadString(reader, "OrigemItemId");
                var item = sale.Items.FirstOrDefault(row => string.Equals(row.ItemId, sourceId, StringComparison.OrdinalIgnoreCase));
                if (item is null) continue;
                item.ReturnedQuantity = ReadDecimal(reader, "Quantity");
                item.ReturnedTotal = ReadDecimal(reader, "ItemTotal");
            }
        }

        return (saleId, sale);
    }

    private static ItemDevolvivelAD MapReturnable(SqlDataReader reader, bool fromExchange) => new()
    {
        ItemId = ReadString(reader, "Id"),
        ProductCode = ReadString(reader, "ProductCode"),
        ProductName = ReadString(reader, "ProductName"),
        Quantity = ReadDecimal(reader, "Quantity"),
        ItemTotal = ReadDecimal(reader, "ItemTotal"),
        UnitCostPrice = ReadString(reader, "UnitCostPrice"),
        FromExchange = fromExchange
    };

    internal static async Task<(string Code, string Name, decimal SalePrice, string CostPrice)> MovimentarEstoqueAsync(
        SqlConnection db,
        SqlTransaction transaction,
        string companyId,
        string productCode,
        decimal delta,
        string label)
    {
        string id, code, name, costPrice, salePriceText;
        decimal stock;
        await using (var select = new SqlCommand(
                         """
                         SELECT Id, ProductCode, ProductName, ProductQnt, ProductUnitPrice, ProductSalePrice
                         FROM Produtos WITH (UPDLOCK, ROWLOCK)
                         WHERE CompanyId = @CompanyId AND ProductCode = @ProductCode;
                         """,
                         db,
                         transaction))
        {
            select.Parameters.AddWithValue("@CompanyId", companyId);
            select.Parameters.AddWithValue("@ProductCode", productCode);
            await using var reader = await select.ExecuteReaderAsync();
            if (!await reader.ReadAsync())
            {
                throw new InvalidOperationException(delta > 0m
                    ? $"{label} não está mais no cadastro. Desmarque \"Volta ao estoque\" ou cadastre o produto de novo."
                    : $"Produto {label} não encontrado.");
            }

            id = ReadString(reader, "Id");
            code = ReadString(reader, "ProductCode");
            name = ReadString(reader, "ProductName");
            stock = ReadDecimal(reader, "ProductQnt");
            costPrice = ReadString(reader, "ProductUnitPrice");
            salePriceText = ReadString(reader, "ProductSalePrice");
        }

        var nextStock = Math.Round(stock + delta, 3, MidpointRounding.AwayFromZero);
        if (nextStock < 0m)
        {
            throw new InvalidOperationException($"Estoque insuficiente para {name}. Disponível: {stock:0.###}.");
        }

        await using var update = new SqlCommand(
            """
            UPDATE Produtos
               SET ProductQnt = @ProductQnt,
                   TotalPriceOnProduct = @TotalPriceOnProduct
             WHERE Id = @Id AND CompanyId = @CompanyId;
            """,
            db,
            transaction);
        AddDecimal(update, "@ProductQnt", nextStock);
        update.Parameters.AddWithValue("@TotalPriceOnProduct", HistoricoVendasAB.CalculateTotal(costPrice, nextStock));
        update.Parameters.AddWithValue("@Id", id);
        update.Parameters.AddWithValue("@CompanyId", companyId);
        await update.ExecuteNonQueryAsync();

        // Mesma regra da venda: sem preço de venda preenchido, vale o preço unitário.
        var effectivePrice = HistoricoVendasAB.ParseMoney(string.IsNullOrWhiteSpace(salePriceText) ? costPrice : salePriceText);
        return (code, name, effectivePrice, string.IsNullOrWhiteSpace(costPrice) ? "0,00" : costPrice);
    }

    private static void AddDecimal(SqlCommand command, string name, decimal value)
    {
        var parameter = command.Parameters.Add(name, SqlDbType.Decimal);
        parameter.Precision = 12;
        parameter.Scale = 3;
        parameter.Value = value;
    }

    private static string Truncate(string? value, int length)
    {
        var trimmed = (value ?? string.Empty).Trim();
        return trimmed.Length <= length ? trimmed : trimmed[..length];
    }

    private static string FormatDate(SqlDataReader reader, string name)
        => reader.GetDateTimeOffset(reader.GetOrdinal(name)).LocalDateTime.ToString("dd/MM/yyyy HH:mm:ss", CultureInfo.InvariantCulture);

    private static bool ReadBool(SqlDataReader reader, string name)
        => Convert.ToBoolean(reader.GetValue(reader.GetOrdinal(name)), CultureInfo.InvariantCulture);

    private static decimal ReadDecimal(SqlDataReader reader, string name)
    {
        var ordinal = reader.GetOrdinal(name);
        if (reader.IsDBNull(ordinal)) return 0m;
        var raw = reader.GetValue(ordinal);
        return raw is string text ? HistoricoVendasAB.ParseMoney(text) : Convert.ToDecimal(raw, CultureInfo.InvariantCulture);
    }

    private static string ReadString(SqlDataReader reader, string name)
    {
        var ordinal = reader.GetOrdinal(name);
        return reader.IsDBNull(ordinal)
            ? string.Empty
            : Convert.ToString(reader.GetValue(ordinal), CultureInfo.InvariantCulture) ?? string.Empty;
    }

    private sealed record ItemRecord(
        string Direction,
        string? SourceItemId,
        string Code,
        string Name,
        decimal Quantity,
        string UnitCostPrice,
        decimal Total,
        bool ReturnToStock);
}
