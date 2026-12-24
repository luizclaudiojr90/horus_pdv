/**
 * Arquivo: API/NETCORE/Repositories/DatabaseAccess/EntradaPedidoAB.cs
 * Objetivo: grava entradas de pedido somando as quantidades ao estoque e permite cancelar um lançamento errado.
 * Entradas esperadas: recebe conexão configurada, empresa/usuário da sessão e itens com a quantidade que chegou.
 */
using System.Data;
using System.Globalization;
using HORUSPDV_API.Models.Requests;
using HORUSPDV_API.Repositories.DataAccess;
using Microsoft.Data.SqlClient;

namespace HORUSPDV_API.Repositories.DatabaseAccess;

public class EntradaPedidoAB(Connection connection)
{
    private const decimal MaxQuantity = 100000m;
    private const decimal MaxCost = 1000000m;
    private static readonly CultureInfo PtBr = new("pt-BR");
    private static readonly SemaphoreSlim SchemaLock = new(1, 1);
    private static bool schemaReady;

    public async Task<List<EntradaPedidoAD>> ListarAsync(string companyId)
    {
        await GarantirTabelasAsync();
        await using var db = await connection.OpenConnectionAsync();
        var entries = new List<EntradaPedidoAD>();
        await using (var command = new SqlCommand(
            """
            SELECT Id, Supplier, OrderNumber, ReceivedAt, Notes, UserName, CreatedAt, CancelledAt, CancelledBy
            FROM EntradasPedido
            WHERE CompanyId = @CompanyId
            ORDER BY CreatedAt DESC;
            """, db))
        {
            command.Parameters.AddWithValue("@CompanyId", companyId);
            await using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                entries.Add(new EntradaPedidoAD
                {
                    Id = Text(reader, "Id"),
                    Supplier = Text(reader, "Supplier"),
                    OrderNumber = Text(reader, "OrderNumber"),
                    ReceivedAt = Text(reader, "ReceivedAt"),
                    Notes = Text(reader, "Notes"),
                    UserName = Text(reader, "UserName"),
                    CreatedAt = Text(reader, "CreatedAt"),
                    CancelledAt = Text(reader, "CancelledAt"),
                    CancelledBy = Text(reader, "CancelledBy")
                });
            }
        }

        var byId = entries.ToDictionary(entry => entry.Id);
        await using var itemsCommand = new SqlCommand(
            """
            SELECT i.EntryId, i.ProductId, i.ProductCode, i.ProductName, i.Quantity, i.UnitCost, i.StockBefore, i.StockAfter
            FROM EntradasPedidoItens i
            INNER JOIN EntradasPedido e ON e.Id = i.EntryId
            WHERE e.CompanyId = @CompanyId
            ORDER BY i.EntryId, i.LineNumber;
            """, db);
        itemsCommand.Parameters.AddWithValue("@CompanyId", companyId);
        await using var itemsReader = await itemsCommand.ExecuteReaderAsync();
        while (await itemsReader.ReadAsync())
        {
            if (!byId.TryGetValue(Text(itemsReader, "EntryId"), out var entry)) continue;
            entry.Items.Add(new EntradaPedidoItemAD
            {
                ProductId = Text(itemsReader, "ProductId"),
                ProductCode = Text(itemsReader, "ProductCode"),
                ProductName = Text(itemsReader, "ProductName"),
                Quantity = Number(itemsReader, "Quantity") ?? 0m,
                UnitCost = Number(itemsReader, "UnitCost"),
                StockBefore = Number(itemsReader, "StockBefore") ?? 0m,
                StockAfter = Number(itemsReader, "StockAfter") ?? 0m
            });
        }

        return entries;
    }

    /// <summary>Grava a entrada e soma o estoque em uma única transação. Devolve false se o pedido já tinha sido gravado.</summary>
    public async Task<bool> RegistrarAsync(string companyId, string userName, EntradaPedidoRequest request)
    {
        var receivedAt = Validar(request);
        await GarantirTabelasAsync();
        await using var db = await connection.OpenConnectionAsync();
        await using var transaction = (SqlTransaction)await db.BeginTransactionAsync();
        try
        {
            var entryId = request.RequestId.Trim();
            await using (var exists = new SqlCommand(
                "SELECT COUNT(1) FROM EntradasPedido WITH (UPDLOCK, HOLDLOCK) WHERE Id = @Id;", db, transaction))
            {
                exists.Parameters.AddWithValue("@Id", entryId);
                if (Convert.ToInt32(await exists.ExecuteScalarAsync(), CultureInfo.InvariantCulture) > 0)
                {
                    await transaction.RollbackAsync();
                    return false;
                }
            }

            await using (var insert = new SqlCommand(
                """
                INSERT INTO EntradasPedido (Id, CompanyId, Supplier, OrderNumber, ReceivedAt, Notes, UserName, CreatedAt)
                VALUES (@Id, @CompanyId, @Supplier, @OrderNumber, @ReceivedAt, @Notes, @UserName, @CreatedAt);
                """, db, transaction))
            {
                insert.Parameters.AddWithValue("@Id", entryId);
                insert.Parameters.AddWithValue("@CompanyId", companyId);
                insert.Parameters.AddWithValue("@Supplier", request.Supplier.Trim());
                insert.Parameters.AddWithValue("@OrderNumber", request.OrderNumber.Trim());
                insert.Parameters.AddWithValue("@ReceivedAt", receivedAt);
                insert.Parameters.AddWithValue("@Notes", request.Notes.Trim());
                insert.Parameters.AddWithValue("@UserName", userName);
                insert.Parameters.AddWithValue("@CreatedAt", Now());
                await insert.ExecuteNonQueryAsync();
            }

            var line = 0;
            // Bloqueia sempre na mesma ordem para duas entradas simultâneas não travarem uma à outra.
            foreach (var item in request.Items.OrderBy(item => item.ProductId, StringComparer.Ordinal))
            {
                var product = await BloquearProdutoAsync(db, transaction, companyId, item.ProductId)
                    ?? throw new InvalidOperationException("Um dos produtos não existe mais. Atualize a tela e tente de novo.");
                if (product.UnitType != "KG" && decimal.Truncate(item.Quantity) != item.Quantity)
                {
                    throw new InvalidOperationException($"{product.Name} é vendido por unidade: use uma quantidade inteira.");
                }

                var nextStock = product.Stock + item.Quantity;
                if (nextStock > 999999999m) throw new InvalidOperationException($"Estoque de {product.Name} acima do limite.");
                var nextCost = item.UnitCost is { } cost ? cost.ToString("N2", PtBr) : product.UnitPrice;
                await SalvarEstoqueAsync(db, transaction, companyId, item.ProductId, nextStock, nextCost);

                await using var insertItem = new SqlCommand(
                    """
                    INSERT INTO EntradasPedidoItens
                        (EntryId, LineNumber, ProductId, ProductCode, ProductName, Quantity, UnitCost, PreviousCost, StockBefore, StockAfter)
                    VALUES
                        (@EntryId, @LineNumber, @ProductId, @ProductCode, @ProductName, @Quantity, @UnitCost, @PreviousCost, @StockBefore, @StockAfter);
                    """, db, transaction);
                insertItem.Parameters.AddWithValue("@EntryId", entryId);
                insertItem.Parameters.AddWithValue("@LineNumber", ++line);
                insertItem.Parameters.AddWithValue("@ProductId", item.ProductId);
                insertItem.Parameters.AddWithValue("@ProductCode", product.Code);
                insertItem.Parameters.AddWithValue("@ProductName", product.Name);
                insertItem.Parameters.AddWithValue("@PreviousCost", product.UnitPrice);
                AddDecimal(insertItem, "@Quantity", item.Quantity, 3);
                AddDecimal(insertItem, "@UnitCost", item.UnitCost, 2);
                AddDecimal(insertItem, "@StockBefore", product.Stock, 3);
                AddDecimal(insertItem, "@StockAfter", nextStock, 3);
                await insertItem.ExecuteNonQueryAsync();
            }

            await transaction.CommitAsync();
            return true;
        }
        catch
        {
            await DesfazerAsync(transaction);
            throw;
        }
    }

    /// <summary>Cancela a entrada, retirando do estoque o que ela somou. O registro continua no histórico.</summary>
    public async Task CancelarAsync(string companyId, string userName, string entryId)
    {
        await GarantirTabelasAsync();
        await using var db = await connection.OpenConnectionAsync();
        await using var transaction = (SqlTransaction)await db.BeginTransactionAsync();
        try
        {
            await using (var cancel = new SqlCommand(
                """
                UPDATE EntradasPedido
                   SET CancelledAt = @CancelledAt, CancelledBy = @CancelledBy
                 WHERE Id = @Id AND CompanyId = @CompanyId AND CancelledAt = '';
                """, db, transaction))
            {
                cancel.Parameters.AddWithValue("@CancelledAt", Now());
                cancel.Parameters.AddWithValue("@CancelledBy", userName);
                cancel.Parameters.AddWithValue("@Id", entryId);
                cancel.Parameters.AddWithValue("@CompanyId", companyId);
                if (await cancel.ExecuteNonQueryAsync() == 0)
                {
                    throw new InvalidOperationException("Entrada não encontrada ou já cancelada.");
                }
            }

            var items = new List<(string ProductId, string Name, decimal Quantity, decimal? UnitCost, string PreviousCost)>();
            await using (var select = new SqlCommand(
                "SELECT ProductId, ProductName, Quantity, UnitCost, PreviousCost FROM EntradasPedidoItens WHERE EntryId = @EntryId ORDER BY LineNumber;",
                db, transaction))
            {
                select.Parameters.AddWithValue("@EntryId", entryId);
                await using var reader = await select.ExecuteReaderAsync();
                while (await reader.ReadAsync())
                {
                    items.Add((Text(reader, "ProductId"), Text(reader, "ProductName"), Number(reader, "Quantity") ?? 0m,
                        Number(reader, "UnitCost"), Text(reader, "PreviousCost")));
                }
            }

            foreach (var item in items)
            {
                var product = await BloquearProdutoAsync(db, transaction, companyId, item.ProductId)
                    ?? throw new InvalidOperationException($"{item.Name} foi excluído do cadastro. Não é possível cancelar esta entrada.");
                if (product.Stock < item.Quantity)
                {
                    throw new InvalidOperationException(
                        $"Não dá para cancelar: entraram {Format(item.Quantity)} de {product.Name}, mas só há {Format(product.Stock)} em estoque.");
                }

                // Só devolve o custo antigo se ninguém o alterou depois desta entrada.
                var cost = item.UnitCost is { } entered && product.UnitPrice == entered.ToString("N2", PtBr)
                    ? item.PreviousCost
                    : product.UnitPrice;
                await SalvarEstoqueAsync(db, transaction, companyId, item.ProductId, product.Stock - item.Quantity, cost);
            }

            await transaction.CommitAsync();
        }
        catch
        {
            await DesfazerAsync(transaction);
            throw;
        }
    }

    internal static string Validar(EntradaPedidoRequest request)
    {
        if (!Guid.TryParse(request.RequestId, out _)) throw new InvalidOperationException("Identificador da entrada inválido. Atualize a tela.");
        if (request.Supplier.Trim().Length > 180) throw new InvalidOperationException("Nome do fornecedor muito longo.");
        if (request.OrderNumber.Trim().Length > 60) throw new InvalidOperationException("Número do pedido muito longo.");
        if (request.Notes.Trim().Length > 500) throw new InvalidOperationException("Observação muito longa (máximo de 500 letras).");
        if (!DateTime.TryParseExact(request.ReceivedAt, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
        {
            throw new InvalidOperationException("Informe a data de chegada.");
        }

        if (date.Date > DateTime.Today) throw new InvalidOperationException("A data de chegada não pode ser no futuro.");
        if (request.Items.Count == 0) throw new InvalidOperationException("Informe a quantidade de pelo menos uma peça.");
        if (request.Items.Select(item => item.ProductId).Distinct(StringComparer.OrdinalIgnoreCase).Count() != request.Items.Count)
        {
            throw new InvalidOperationException("Há um produto repetido na entrada.");
        }

        foreach (var item in request.Items)
        {
            if (item.Quantity <= 0 || item.Quantity > MaxQuantity || decimal.Round(item.Quantity, 3) != item.Quantity)
            {
                throw new InvalidOperationException("Há uma quantidade inválida na entrada.");
            }

            if (item.UnitCost is { } cost && (cost <= 0 || cost > MaxCost || decimal.Round(cost, 2) != cost))
            {
                throw new InvalidOperationException("Há um custo inválido na entrada.");
            }
        }

        return date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    }

    private async Task GarantirTabelasAsync()
    {
        if (schemaReady) return;
        await SchemaLock.WaitAsync();
        try
        {
            if (schemaReady) return;
            await using var db = await connection.OpenConnectionAsync();
            await using var command = new SqlCommand(
                """
                IF OBJECT_ID(N'EntradasPedido', N'U') IS NULL
                CREATE TABLE EntradasPedido
                (
                    Id NVARCHAR(40) NOT NULL CONSTRAINT PK_EntradasPedido PRIMARY KEY,
                    CompanyId NVARCHAR(40) NOT NULL,
                    Supplier NVARCHAR(180) NOT NULL,
                    OrderNumber NVARCHAR(60) NOT NULL,
                    ReceivedAt NVARCHAR(10) NOT NULL,
                    Notes NVARCHAR(500) NOT NULL,
                    UserName NVARCHAR(180) NOT NULL,
                    CreatedAt NVARCHAR(19) NOT NULL,
                    CancelledAt NVARCHAR(19) NOT NULL CONSTRAINT DF_EntradasPedido_CancelledAt DEFAULT N'',
                    CancelledBy NVARCHAR(180) NOT NULL CONSTRAINT DF_EntradasPedido_CancelledBy DEFAULT N''
                );

                IF OBJECT_ID(N'EntradasPedidoItens', N'U') IS NULL
                CREATE TABLE EntradasPedidoItens
                (
                    EntryId NVARCHAR(40) NOT NULL CONSTRAINT FK_EntradasPedidoItens_Entrada REFERENCES EntradasPedido (Id),
                    LineNumber INT NOT NULL,
                    ProductId NVARCHAR(40) NOT NULL,
                    ProductCode NVARCHAR(80) NOT NULL,
                    ProductName NVARCHAR(180) NOT NULL,
                    Quantity DECIMAL(12,3) NOT NULL,
                    UnitCost DECIMAL(12,2) NULL,
                    PreviousCost NVARCHAR(30) NOT NULL,
                    StockBefore DECIMAL(12,3) NOT NULL,
                    StockAfter DECIMAL(12,3) NOT NULL,
                    CONSTRAINT PK_EntradasPedidoItens PRIMARY KEY (EntryId, LineNumber)
                );
                """, db);
            await command.ExecuteNonQueryAsync();
            schemaReady = true;
        }
        finally
        {
            SchemaLock.Release();
        }
    }

    internal static async Task<ProdutoBloqueado?> BloquearProdutoAsync(SqlConnection db, SqlTransaction transaction, string companyId, string productId)
    {
        await using var select = new SqlCommand(
            """
            SELECT ProductCode, ProductName, ProductQnt, ProductUnitPrice, UnitType
            FROM Produtos WITH (UPDLOCK, ROWLOCK)
            WHERE Id = @Id AND CompanyId = @CompanyId;
            """, db, transaction);
        select.Parameters.AddWithValue("@Id", productId);
        select.Parameters.AddWithValue("@CompanyId", companyId);
        await using var reader = await select.ExecuteReaderAsync();
        if (!await reader.ReadAsync()) return null;
        return new ProdutoBloqueado(
            Text(reader, "ProductCode"),
            Text(reader, "ProductName"),
            Number(reader, "ProductQnt") ?? 0m,
            Text(reader, "ProductUnitPrice"),
            Text(reader, "UnitType").Trim().ToUpperInvariant());
    }

    internal static async Task SalvarEstoqueAsync(
        SqlConnection db, SqlTransaction transaction, string companyId, string productId, decimal stock, string unitPrice)
    {
        await using var update = new SqlCommand(
            """
            UPDATE Produtos
               SET ProductQnt = @ProductQnt,
                   ProductUnitPrice = @ProductUnitPrice,
                   TotalPriceOnProduct = @TotalPriceOnProduct
             WHERE Id = @Id AND CompanyId = @CompanyId;
            """, db, transaction);
        AddDecimal(update, "@ProductQnt", stock, 3);
        update.Parameters.AddWithValue("@ProductUnitPrice", unitPrice);
        update.Parameters.AddWithValue("@TotalPriceOnProduct",
            Math.Round(Parse(unitPrice) * stock, 2, MidpointRounding.AwayFromZero).ToString("N2", PtBr));
        update.Parameters.AddWithValue("@Id", productId);
        update.Parameters.AddWithValue("@CompanyId", companyId);
        await update.ExecuteNonQueryAsync();
    }

    private static async Task DesfazerAsync(SqlTransaction transaction)
    {
        try { await transaction.RollbackAsync(); }
        catch (Exception ex) when (ex is InvalidOperationException or SqlException)
        {
            // O SQL Server já desfez a transação: mantém o erro original.
        }
    }

    private static void AddDecimal(SqlCommand command, string name, decimal? value, byte scale)
    {
        var parameter = command.Parameters.Add(name, SqlDbType.Decimal);
        parameter.Precision = 12;
        parameter.Scale = scale;
        parameter.Value = value is null ? DBNull.Value : value.Value;
    }

    private static string Text(SqlDataReader reader, string name)
    {
        var ordinal = reader.GetOrdinal(name);
        return reader.IsDBNull(ordinal) ? string.Empty : Convert.ToString(reader.GetValue(ordinal), CultureInfo.InvariantCulture) ?? string.Empty;
    }

    private static decimal? Number(SqlDataReader reader, string name)
    {
        var ordinal = reader.GetOrdinal(name);
        if (reader.IsDBNull(ordinal)) return null;
        var raw = reader.GetValue(ordinal);
        return raw is string text ? Parse(text) : Convert.ToDecimal(raw, CultureInfo.InvariantCulture);
    }

    private static decimal Parse(string value)
    {
        var text = value.Replace("R$", string.Empty, StringComparison.OrdinalIgnoreCase).Trim();
        if (text.Contains(',')) text = text.Replace(".", string.Empty).Replace(',', '.');
        return decimal.TryParse(text, NumberStyles.Number, CultureInfo.InvariantCulture, out var parsed) ? parsed : 0m;
    }

    private static string Format(decimal value) => value.ToString("0.###", PtBr);

    private static string Now() => DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture);

    internal sealed record ProdutoBloqueado(string Code, string Name, decimal Stock, string UnitPrice, string UnitType);
}
