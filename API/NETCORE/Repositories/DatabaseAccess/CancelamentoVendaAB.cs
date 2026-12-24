/**
 * Arquivo: API/NETCORE/Repositories/DatabaseAccess/CancelamentoVendaAB.cs
 * Objetivo: desfaz uma venda registrada por engano: estoque, caixa e vale-troca, em uma única transação.
 * Entradas esperadas: recebe a venda, o motivo e os nomes de quem cancelou e de quem autorizou.
 */
using System.Globalization;
using HORUSPDV_API.Services.Caixa;
using Microsoft.Data.SqlClient;

namespace HORUSPDV_API.Repositories.DatabaseAccess;

public sealed record CancelamentoResultado(List<string> VoucherCodes, List<string> MissingProducts, bool NeedsRefund);

public class CancelamentoVendaAB(Connection connection)
{
    public const string TipoMovimento = "CANCELAMENTO";

    public async Task<CancelamentoResultado> CancelarAsync(
        string companyId,
        string saleNumber,
        string reason,
        string userId,
        string userName,
        string authorizedBy,
        decimal cashAvailable)
    {
        await using var db = await connection.OpenConnectionAsync();
        await using var transaction = (SqlTransaction)await db.BeginTransactionAsync();
        try
        {
            var now = DateTimeOffset.Now;
            var openSession = await HistoricoVendasAB.ResolveActiveCaixaSessionAsync(db, transaction, companyId, now);

            string saleId;
            List<ParcelaPagamento> payments;
            await using (var select = new SqlCommand(
                             $"""
                             SELECT v.Id, v.CaixaSessaoId, v.CanceladaEm, v.PaymentType, v.TotalAmount, v.VoucherAmount,
                                    (SELECT COUNT(1) FROM Devolucoes d WHERE d.VendaId = v.Id) AS Devolucoes,
                                    {PagamentoDividido.ColunaSql}
                             FROM Vendas v WITH (UPDLOCK, ROWLOCK)
                             WHERE v.CompanyId = @CompanyId AND v.SaleNumber = @SaleNumber;
                             """,
                             db,
                             transaction))
            {
                select.Parameters.AddWithValue("@CompanyId", companyId);
                select.Parameters.AddWithValue("@SaleNumber", saleNumber);
                await using var reader = await select.ExecuteReaderAsync();
                if (!await reader.ReadAsync()) throw new InvalidOperationException("Venda não encontrada.");
                saleId = Text(reader, "Id");
                if (!reader.IsDBNull(reader.GetOrdinal("CanceladaEm")))
                {
                    throw new InvalidOperationException("Esta venda já foi cancelada.");
                }

                if (Text(reader, "CaixaSessaoId") != openSession.SessionId)
                {
                    throw new InvalidOperationException(
                        "Só dá para cancelar vendas do caixa que está aberto. Para vendas anteriores, use a devolução.");
                }

                if (Convert.ToInt32(reader.GetValue(reader.GetOrdinal("Devolucoes")), CultureInfo.InvariantCulture) > 0)
                {
                    throw new InvalidOperationException("Esta venda já tem troca ou devolução e não pode ser cancelada.");
                }

                var paid = HistoricoVendasAB.ParseMoney(Text(reader, "TotalAmount"))
                           - reader.GetDecimal(reader.GetOrdinal("VoucherAmount"));
                payments = PagamentoDividido.LerOuUnico(Text(reader, "Pagamentos"), Text(reader, "PaymentType"), paid)
                    .Select(part => part with { Method = HorusCaixaService.NormalizePaymentMethod(part.Method) })
                    .Where(part => part.Amount > 0m)
                    .ToList();
            }

            if (payments.Where(part => part.Method == "dinheiro").Sum(part => part.Amount) > cashAvailable)
            {
                throw new InvalidOperationException(
                    "Não há dinheiro suficiente na gaveta para desfazer esta venda. Faça um suprimento antes.");
            }

            var missing = await DevolverEstoqueAsync(db, transaction, companyId, saleId);
            var vouchers = await DevolverValesAsync(db, transaction, companyId, saleNumber, now);

            await using (var update = new SqlCommand(
                             """
                             UPDATE Vendas
                                SET CanceladaEm = @Now,
                                    CanceladaPor = @UserName,
                                    CancelamentoAutorizadoPor = @AuthorizedBy,
                                    CancelamentoMotivo = @Reason
                              WHERE Id = @Id;
                             """,
                             db,
                             transaction))
            {
                update.Parameters.AddWithValue("@Now", now);
                update.Parameters.AddWithValue("@UserName", userName);
                update.Parameters.AddWithValue("@AuthorizedBy", authorizedBy);
                update.Parameters.AddWithValue("@Reason", reason);
                update.Parameters.AddWithValue("@Id", saleId);
                await update.ExecuteNonQueryAsync();
            }

            // Os totais do caixa já ignoram a venda cancelada; estes lançamentos só deixam o rastro na sessão.
            foreach (var part in payments)
            {
                await using var movement = new SqlCommand(
                    """
                    INSERT INTO CaixaMovimentacoes
                        (Id, CompanyId, CaixaSessaoId, Tipo, FormaPagamento, Valor, Descricao, SaleNumber, UsuarioId, UsuarioName, DataHora)
                    VALUES
                        (@Id, @CompanyId, @CaixaSessaoId, @Tipo, @FormaPagamento, @Valor, @Descricao, @SaleNumber, @UsuarioId, @UsuarioName, @DataHora);
                    """,
                    db,
                    transaction);
                movement.Parameters.AddWithValue("@Id", $"mov-{Guid.NewGuid():N}"[..36]);
                movement.Parameters.AddWithValue("@CompanyId", companyId);
                movement.Parameters.AddWithValue("@CaixaSessaoId", openSession.SessionId);
                movement.Parameters.AddWithValue("@Tipo", TipoMovimento);
                movement.Parameters.AddWithValue("@FormaPagamento", part.Method);
                movement.Parameters.AddWithValue("@Valor", part.Amount);
                movement.Parameters.AddWithValue("@Descricao", $"Cancelamento da venda #{saleNumber}");
                movement.Parameters.AddWithValue("@SaleNumber", saleNumber);
                movement.Parameters.AddWithValue("@UsuarioId", userId);
                movement.Parameters.AddWithValue("@UsuarioName", userName);
                movement.Parameters.AddWithValue("@DataHora", now);
                await movement.ExecuteNonQueryAsync();
            }

            await transaction.CommitAsync();
            return new CancelamentoResultado(vouchers, missing, payments.Any(part => part.Method != "dinheiro"));
        }
        catch
        {
            await transaction.RollbackAsync();
            throw;
        }
    }

    /// <summary>Devolve as peças ao estoque. Produto excluído do cadastro não impede o cancelamento, mas é informado.</summary>
    private static async Task<List<string>> DevolverEstoqueAsync(
        SqlConnection db, SqlTransaction transaction, string companyId, string saleId)
    {
        var items = new List<(string Code, string Name, decimal Quantity, bool Exists)>();
        await using (var select = new SqlCommand(
                         """
                         SELECT i.ProductCode, MAX(i.ProductName) AS ProductName, SUM(i.Quantity) AS Quantity,
                                CASE WHEN EXISTS (SELECT 1 FROM Produtos p
                                                   WHERE p.CompanyId = @CompanyId AND p.ProductCode = i.ProductCode)
                                     THEN 1 ELSE 0 END AS Existe
                         FROM VendaItens i
                         WHERE i.VendaId = @VendaId
                         GROUP BY i.ProductCode
                         ORDER BY i.ProductCode;
                         """,
                         db,
                         transaction))
        {
            select.Parameters.AddWithValue("@CompanyId", companyId);
            select.Parameters.AddWithValue("@VendaId", saleId);
            await using var reader = await select.ExecuteReaderAsync();
            while (await reader.ReadAsync())
            {
                items.Add((Text(reader, "ProductCode"), Text(reader, "ProductName"),
                    Convert.ToDecimal(reader.GetValue(reader.GetOrdinal("Quantity")), CultureInfo.InvariantCulture),
                    reader.GetInt32(reader.GetOrdinal("Existe")) == 1));
            }
        }

        foreach (var item in items.Where(item => item.Exists))
        {
            await DevolucaoAB.MovimentarEstoqueAsync(db, transaction, companyId, item.Code, item.Quantity, item.Name);
        }

        return items.Where(item => !item.Exists).Select(item => item.Name).ToList();
    }

    /// <summary>Devolve ao vale o saldo gasto nesta venda. O uso original fica registrado, com um estorno negativo.</summary>
    private static async Task<List<string>> DevolverValesAsync(
        SqlConnection db, SqlTransaction transaction, string companyId, string saleNumber, DateTimeOffset now)
    {
        var used = new List<(string Code, decimal Amount)>();
        await using (var select = new SqlCommand(
                         """
                         SELECT u.Codigo, SUM(u.Valor) AS Valor
                         FROM ValeUsos u
                         INNER JOIN Vales l ON l.Codigo = u.Codigo AND l.CompanyId = @CompanyId
                         WHERE u.SaleNumber = @SaleNumber
                         GROUP BY u.Codigo
                         HAVING SUM(u.Valor) > 0;
                         """,
                         db,
                         transaction))
        {
            select.Parameters.AddWithValue("@CompanyId", companyId);
            select.Parameters.AddWithValue("@SaleNumber", saleNumber);
            await using var reader = await select.ExecuteReaderAsync();
            while (await reader.ReadAsync()) used.Add((Text(reader, "Codigo"), reader.GetDecimal(reader.GetOrdinal("Valor"))));
        }

        foreach (var (code, amount) in used)
        {
            await using var restore = new SqlCommand(
                """
                UPDATE Vales SET Saldo = Saldo + @Valor WHERE CompanyId = @CompanyId AND Codigo = @Codigo;
                INSERT INTO ValeUsos (Id, Codigo, SaleNumber, Valor, DataHora) VALUES (@Id, @Codigo, @SaleNumber, -@Valor, @DataHora);
                """,
                db,
                transaction);
            restore.Parameters.AddWithValue("@Valor", amount);
            restore.Parameters.AddWithValue("@CompanyId", companyId);
            restore.Parameters.AddWithValue("@Codigo", code);
            restore.Parameters.AddWithValue("@Id", $"vus-{Guid.NewGuid():N}");
            restore.Parameters.AddWithValue("@SaleNumber", saleNumber);
            restore.Parameters.AddWithValue("@DataHora", now);
            await restore.ExecuteNonQueryAsync();
        }

        return used.Select(item => item.Code).ToList();
    }

    private static string Text(SqlDataReader reader, string name)
    {
        var ordinal = reader.GetOrdinal(name);
        return reader.IsDBNull(ordinal)
            ? string.Empty
            : Convert.ToString(reader.GetValue(ordinal), CultureInfo.InvariantCulture) ?? string.Empty;
    }
}
