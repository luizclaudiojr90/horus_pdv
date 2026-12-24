/**
 * Arquivo: API/NETCORE/Repositories/DatabaseAccess/ContagemEstoqueAB.cs
 * Objetivo: grava contagens de estoque e aplica as diferenças quando o gerente aprova.
 * Entradas esperadas: recebe conexão configurada; o saldo do sistema é lido no momento de cada contagem.
 */
using System.Data;
using System.Globalization;
using HORUSPDV_API.Repositories.DataAccess;
using Microsoft.Data.SqlClient;

namespace HORUSPDV_API.Repositories.DatabaseAccess;

public class ContagemEstoqueAB(Connection connection)
{
    public async Task<List<ContagemEstoqueAD>> ListarAsync(string companyId)
    {
        await using var db = await connection.OpenConnectionAsync();
        var rows = new List<ContagemEstoqueAD>();
        await using (var command = new SqlCommand(
                         """
                         SELECT TOP 50 Id, Titulo, Status, CriadaPor, CriadaEm, FinalizadaPor, FinalizadaEm
                         FROM ContagensEstoque
                         WHERE CompanyId = @CompanyId
                         ORDER BY CriadaEm DESC;
                         """,
                         db))
        {
            command.Parameters.AddWithValue("@CompanyId", companyId);
            await using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                rows.Add(new ContagemEstoqueAD
                {
                    Id = reader.GetString(0),
                    Title = reader.GetString(1),
                    Status = reader.GetString(2),
                    CreatedBy = reader.GetString(3),
                    CreatedAt = FormatDate(reader.GetDateTimeOffset(4)),
                    FinishedBy = reader.GetString(5),
                    FinishedAt = reader.IsDBNull(6) ? string.Empty : FormatDate(reader.GetDateTimeOffset(6))
                });
            }
        }

        var byId = rows.ToDictionary(item => item.Id);
        await using var items = new SqlCommand(
            """
            SELECT i.ContagemId, i.ProductId, i.ProductCode, i.ProductName, i.Contado, i.SaldoNaHora, i.ContadoPor
            FROM ContagemItens i
            INNER JOIN ContagensEstoque c ON c.Id = i.ContagemId
            WHERE c.CompanyId = @CompanyId
            ORDER BY i.ProductName;
            """,
            db);
        items.Parameters.AddWithValue("@CompanyId", companyId);
        await using var itemsReader = await items.ExecuteReaderAsync();
        while (await itemsReader.ReadAsync())
        {
            if (!byId.TryGetValue(itemsReader.GetString(0), out var count)) continue;
            count.Items.Add(new ContagemItemAD
            {
                ProductId = itemsReader.GetString(1),
                ProductCode = itemsReader.GetString(2),
                ProductName = itemsReader.GetString(3),
                Counted = itemsReader.GetDecimal(4),
                SystemStock = itemsReader.GetDecimal(5),
                CountedBy = itemsReader.GetString(6)
            });
        }

        return rows;
    }

    public async Task CriarAsync(string companyId, string userName, string title)
    {
        var name = title.Trim();
        if (name.Length == 0) name = $"Contagem de {DateTime.Now:dd/MM/yyyy}";
        if (name.Length > 120) name = name[..120];
        await using var db = await connection.OpenConnectionAsync();
        await using var command = new SqlCommand(
            """
            INSERT INTO ContagensEstoque (Id, CompanyId, Titulo, Status, CriadaPor, CriadaEm)
            SELECT @Id, @CompanyId, @Titulo, N'ABERTA', @CriadaPor, @CriadaEm
            WHERE NOT EXISTS (SELECT 1 FROM ContagensEstoque WITH (UPDLOCK, HOLDLOCK)
                               WHERE CompanyId = @CompanyId AND Status = N'ABERTA');
            """,
            db);
        command.Parameters.AddWithValue("@Id", $"cnt-{Guid.NewGuid():N}");
        command.Parameters.AddWithValue("@CompanyId", companyId);
        command.Parameters.AddWithValue("@Titulo", name);
        command.Parameters.AddWithValue("@CriadaPor", userName);
        command.Parameters.AddWithValue("@CriadaEm", DateTimeOffset.Now);
        // Uma contagem aberta por vez: duas ao mesmo tempo poderiam ajustar a mesma diferença duas vezes.
        if (await command.ExecuteNonQueryAsync() == 0)
        {
            throw new InvalidOperationException("Já existe uma contagem aberta. Termine ou descarte antes de começar outra.");
        }
    }

    /// <summary>Grava a quantidade contada junto com o saldo do sistema naquele instante.</summary>
    public async Task ContarAsync(string companyId, string userName, string countId, string productId, decimal? counted)
    {
        if (counted is < 0m or > 999999999m || (counted is { } value && decimal.Round(value, 3) != value))
        {
            throw new InvalidOperationException("Quantidade contada inválida.");
        }

        await using var db = await connection.OpenConnectionAsync();
        await using var transaction = (SqlTransaction)await db.BeginTransactionAsync();
        try
        {
            await ExigirAbertaAsync(db, transaction, companyId, countId);
            await using (var delete = new SqlCommand(
                             "DELETE FROM ContagemItens WHERE ContagemId = @ContagemId AND ProductId = @ProductId;", db, transaction))
            {
                delete.Parameters.AddWithValue("@ContagemId", countId);
                delete.Parameters.AddWithValue("@ProductId", productId);
                await delete.ExecuteNonQueryAsync();
            }

            if (counted is { } quantity)
            {
                var product = await EntradaPedidoAB.BloquearProdutoAsync(db, transaction, companyId, productId)
                              ?? throw new InvalidOperationException("Produto não encontrado. Atualize a tela.");
                if (product.UnitType != "KG" && decimal.Truncate(quantity) != quantity)
                {
                    throw new InvalidOperationException($"{product.Name} é vendido por unidade: use uma quantidade inteira.");
                }

                await using var insert = new SqlCommand(
                    """
                    INSERT INTO ContagemItens
                        (ContagemId, ProductId, ProductCode, ProductName, Contado, SaldoNaHora, ContadoPor, ContadoEm)
                    VALUES
                        (@ContagemId, @ProductId, @ProductCode, @ProductName, @Contado, @SaldoNaHora, @ContadoPor, @ContadoEm);
                    """,
                    db,
                    transaction);
                insert.Parameters.AddWithValue("@ContagemId", countId);
                insert.Parameters.AddWithValue("@ProductId", productId);
                insert.Parameters.AddWithValue("@ProductCode", product.Code);
                insert.Parameters.AddWithValue("@ProductName", product.Name);
                AddQuantity(insert, "@Contado", quantity);
                AddQuantity(insert, "@SaldoNaHora", product.Stock);
                insert.Parameters.AddWithValue("@ContadoPor", userName);
                insert.Parameters.AddWithValue("@ContadoEm", DateTimeOffset.Now);
                await insert.ExecuteNonQueryAsync();
            }

            await transaction.CommitAsync();
        }
        catch
        {
            await transaction.RollbackAsync();
            throw;
        }
    }

    /// <summary>
    /// Aplica a diferença encontrada ao saldo atual. Assim, o que foi vendido ou recebido depois da contagem continua valendo.
    /// </summary>
    public async Task<int> AprovarAsync(string companyId, string userName, string countId)
    {
        await using var db = await connection.OpenConnectionAsync();
        await using var transaction = (SqlTransaction)await db.BeginTransactionAsync();
        try
        {
            await ExigirAbertaAsync(db, transaction, companyId, countId);
            var items = new List<(string ProductId, string Name, decimal Difference)>();
            var counted = 0;
            await using (var select = new SqlCommand(
                             "SELECT ProductId, ProductName, Contado - SaldoNaHora FROM ContagemItens WHERE ContagemId = @Id ORDER BY ProductId;",
                             db,
                             transaction))
            {
                select.Parameters.AddWithValue("@Id", countId);
                await using var reader = await select.ExecuteReaderAsync();
                while (await reader.ReadAsync())
                {
                    counted += 1;
                    if (reader.GetDecimal(2) != 0m) items.Add((reader.GetString(0), reader.GetString(1), reader.GetDecimal(2)));
                }
            }

            if (counted == 0) throw new InvalidOperationException("Conte pelo menos um produto antes de aprovar.");

            foreach (var item in items)
            {
                var product = await EntradaPedidoAB.BloquearProdutoAsync(db, transaction, companyId, item.ProductId)
                              ?? throw new InvalidOperationException($"{item.Name} foi excluído do cadastro. Apague a contagem dele e aprove de novo.");
                var nextStock = product.Stock + item.Difference;
                if (nextStock < 0m)
                {
                    throw new InvalidOperationException(
                        $"O ajuste deixaria {product.Name} com estoque negativo. Conte essa peça de novo.");
                }

                await EntradaPedidoAB.SalvarEstoqueAsync(
                    db, transaction, companyId, item.ProductId, nextStock, product.UnitPrice);
            }

            await FinalizarAsync(db, transaction, countId, "APROVADA", userName);
            await transaction.CommitAsync();
            return items.Count;
        }
        catch
        {
            await transaction.RollbackAsync();
            throw;
        }
    }

    public async Task DescartarAsync(string companyId, string userName, string countId)
    {
        await using var db = await connection.OpenConnectionAsync();
        await using var transaction = (SqlTransaction)await db.BeginTransactionAsync();
        try
        {
            await ExigirAbertaAsync(db, transaction, companyId, countId);
            await FinalizarAsync(db, transaction, countId, "DESCARTADA", userName);
            await transaction.CommitAsync();
        }
        catch
        {
            await transaction.RollbackAsync();
            throw;
        }
    }

    private static async Task ExigirAbertaAsync(SqlConnection db, SqlTransaction transaction, string companyId, string countId)
    {
        await using var command = new SqlCommand(
            "SELECT Status FROM ContagensEstoque WITH (UPDLOCK, ROWLOCK) WHERE Id = @Id AND CompanyId = @CompanyId;",
            db,
            transaction);
        command.Parameters.AddWithValue("@Id", countId);
        command.Parameters.AddWithValue("@CompanyId", companyId);
        if (await command.ExecuteScalarAsync() as string != "ABERTA")
        {
            throw new InvalidOperationException("Esta contagem não está mais aberta. Atualize a tela.");
        }
    }

    private static async Task FinalizarAsync(
        SqlConnection db, SqlTransaction transaction, string countId, string status, string userName)
    {
        await using var command = new SqlCommand(
            "UPDATE ContagensEstoque SET Status = @Status, FinalizadaPor = @UserName, FinalizadaEm = @Now WHERE Id = @Id;",
            db,
            transaction);
        command.Parameters.AddWithValue("@Status", status);
        command.Parameters.AddWithValue("@UserName", userName);
        command.Parameters.AddWithValue("@Now", DateTimeOffset.Now);
        command.Parameters.AddWithValue("@Id", countId);
        await command.ExecuteNonQueryAsync();
    }

    private static void AddQuantity(SqlCommand command, string name, decimal value)
    {
        var parameter = command.Parameters.Add(name, SqlDbType.Decimal);
        parameter.Precision = 12;
        parameter.Scale = 3;
        parameter.Value = value;
    }

    private static string FormatDate(DateTimeOffset value)
        => value.LocalDateTime.ToString("dd/MM/yyyy HH:mm", CultureInfo.InvariantCulture);
}
