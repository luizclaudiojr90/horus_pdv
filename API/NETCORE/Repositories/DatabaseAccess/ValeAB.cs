/**
 * Arquivo: API/NETCORE/Repositories/DatabaseAccess/ValeAB.cs
 * Objetivo: concentra comandos SQL de emissão, consulta, uso e prorrogação de vale-troca.
 * Entradas esperadas: recebe conexão configurada; emissão e uso participam da transação da devolução ou da venda.
 */
using System.Globalization;
using HORUSPDV_API.Models.Requests;
using HORUSPDV_API.Repositories.DataAccess;
using HORUSPDV_API.Services.Vales;
using Microsoft.Data.SqlClient;

namespace HORUSPDV_API.Repositories.DatabaseAccess;

public class ValeAB(Connection connection)
{
    public async Task<List<ValeAD>> ListarAsync(string companyId, string? code = null)
    {
        await using var db = await connection.OpenConnectionAsync();
        await using var command = new SqlCommand(
            """
            SELECT l.Codigo, l.SaleNumber, l.CustomerDocument, l.CustomerName, l.CustomerPhone, l.PecaCodigo, l.PecaNome,
                   l.ValorInicial, l.Saldo, l.ValidoAte, l.CriadoEm, p.ProductQnt AS EstoquePeca
            FROM Vales l
            LEFT JOIN Produtos p ON p.CompanyId = l.CompanyId AND p.ProductCode = l.PecaCodigo
            WHERE l.CompanyId = @CompanyId
              AND (@Codigo = N'' OR l.Codigo = @Codigo)
            ORDER BY l.CriadoEm DESC;
            """,
            db);
        command.Parameters.AddWithValue("@CompanyId", companyId);
        command.Parameters.AddWithValue("@Codigo", code is null ? string.Empty : ValeRegras.NormalizarCodigo(code));
        await using var reader = await command.ExecuteReaderAsync();
        var today = DateOnly.FromDateTime(DateTime.Now);
        var rows = new List<ValeAD>();
        while (await reader.ReadAsync())
        {
            var balance = reader.GetDecimal(reader.GetOrdinal("Saldo"));
            var validUntil = DateOnly.FromDateTime(reader.GetDateTime(reader.GetOrdinal("ValidoAte")));
            var stockOrdinal = reader.GetOrdinal("EstoquePeca");
            rows.Add(new ValeAD
            {
                Code = reader.GetString(reader.GetOrdinal("Codigo")),
                SaleNumber = reader.GetString(reader.GetOrdinal("SaleNumber")),
                CustomerDocument = reader.GetString(reader.GetOrdinal("CustomerDocument")),
                CustomerName = reader.GetString(reader.GetOrdinal("CustomerName")),
                CustomerPhone = reader.GetString(reader.GetOrdinal("CustomerPhone")),
                AwaitedProductCode = reader.GetString(reader.GetOrdinal("PecaCodigo")),
                AwaitedProductName = reader.GetString(reader.GetOrdinal("PecaNome")),
                AwaitedStock = reader.IsDBNull(stockOrdinal)
                    ? null
                    : Convert.ToDecimal(reader.GetValue(stockOrdinal), CultureInfo.InvariantCulture),
                InitialAmount = reader.GetDecimal(reader.GetOrdinal("ValorInicial")),
                Balance = balance,
                ValidUntil = validUntil.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                CreatedAt = reader.GetDateTimeOffset(reader.GetOrdinal("CriadoEm")).LocalDateTime
                    .ToString("dd/MM/yyyy HH:mm:ss", CultureInfo.InvariantCulture),
                Status = ValeRegras.ResolverStatus(balance, validUntil, today)
            });
        }

        return rows;
    }

    public async Task<bool> ProrrogarAsync(string companyId, string code, DateOnly validUntil)
    {
        await using var db = await connection.OpenConnectionAsync();
        await using var command = new SqlCommand(
            "UPDATE Vales SET ValidoAte = @ValidoAte WHERE CompanyId = @CompanyId AND Codigo = @Codigo AND Saldo > 0;",
            db);
        command.Parameters.AddWithValue("@ValidoAte", validUntil.ToDateTime(TimeOnly.MinValue));
        command.Parameters.AddWithValue("@CompanyId", companyId);
        command.Parameters.AddWithValue("@Codigo", ValeRegras.NormalizarCodigo(code));
        return await command.ExecuteNonQueryAsync() > 0;
    }

    internal static async Task<string> EmitirAsync(
        SqlConnection db,
        SqlTransaction transaction,
        string companyId,
        string devolucaoId,
        string saleNumber,
        ValeEmissaoRequest? request,
        decimal amount,
        DateTimeOffset now)
    {
        var document = ValeRegras.FormatarCpf(request?.CustomerDocument)
                       ?? throw new InvalidOperationException("Informe um CPF válido para emitir o vale-troca.");
        var (customerName, customerPhone) = await ObterOuCadastrarClienteAsync(
            db, transaction, companyId, document, request?.CustomerName, request?.CustomerPhone);

        var productCode = (request?.AwaitedProductCode ?? string.Empty).Trim();
        var productName = string.Empty;
        if (productCode.Length > 0)
        {
            await using var product = new SqlCommand(
                "SELECT ProductName FROM Produtos WHERE CompanyId = @CompanyId AND ProductCode = @ProductCode;",
                db,
                transaction);
            product.Parameters.AddWithValue("@CompanyId", companyId);
            product.Parameters.AddWithValue("@ProductCode", productCode);
            productName = Convert.ToString(await product.ExecuteScalarAsync(), CultureInfo.InvariantCulture) ?? string.Empty;
            if (productName.Length == 0) throw new InvalidOperationException("A peça esperada não foi encontrada no cadastro.");
        }

        var code = await GerarCodigoLivreAsync(db, transaction);
        await using var insert = new SqlCommand(
            """
            INSERT INTO Vales
                (Codigo, CompanyId, DevolucaoId, SaleNumber, CustomerDocument, CustomerName, CustomerPhone, PecaCodigo, PecaNome,
                 ValorInicial, Saldo, ValidoAte, CriadoEm)
            VALUES
                (@Codigo, @CompanyId, @DevolucaoId, @SaleNumber, @CustomerDocument, @CustomerName, @CustomerPhone, @PecaCodigo, @PecaNome,
                 @Valor, @Valor, @ValidoAte, @CriadoEm);
            """,
            db,
            transaction);
        insert.Parameters.AddWithValue("@Codigo", code);
        insert.Parameters.AddWithValue("@CompanyId", companyId);
        insert.Parameters.AddWithValue("@DevolucaoId", devolucaoId);
        insert.Parameters.AddWithValue("@SaleNumber", saleNumber);
        insert.Parameters.AddWithValue("@CustomerDocument", document);
        insert.Parameters.AddWithValue("@CustomerName", customerName);
        insert.Parameters.AddWithValue("@CustomerPhone", customerPhone);
        insert.Parameters.AddWithValue("@PecaCodigo", productCode);
        insert.Parameters.AddWithValue("@PecaNome", productName);
        insert.Parameters.AddWithValue("@Valor", amount);
        insert.Parameters.AddWithValue("@ValidoAte", now.Date.AddMonths(ValeRegras.MesesValidade));
        insert.Parameters.AddWithValue("@CriadoEm", now);
        await insert.ExecuteNonQueryAsync();
        return code;
    }

    /// <summary>
    /// Acha o cliente pelo CPF ou cria o cadastro na mesma transação. O nome de quem já é cliente nunca é alterado;
    /// o celular só é preenchido quando está vazio no cadastro.
    /// </summary>
    private static async Task<(string Name, string Phone)> ObterOuCadastrarClienteAsync(
        SqlConnection db,
        SqlTransaction transaction,
        string companyId,
        string document,
        string? typedName,
        string? typedPhone)
    {
        var phone = (typedPhone ?? string.Empty).Trim();
        if (phone.Length > 30) phone = phone[..30];

        string? id = null;
        var name = string.Empty;
        var savedPhone = string.Empty;
        await using (var select = new SqlCommand(
                         """
                         SELECT TOP 1 Id, CustomerName, COALESCE(NULLIF(Cellphone, N''), Telephone) AS Phone
                         FROM Clientes WITH (UPDLOCK, HOLDLOCK)
                         WHERE CompanyId = @CompanyId
                           AND REPLACE(REPLACE(REPLACE(Document, N'.', N''), N'-', N''), N' ', N'') = @Digits;
                         """,
                         db,
                         transaction))
        {
            select.Parameters.AddWithValue("@CompanyId", companyId);
            select.Parameters.AddWithValue("@Digits", document.Replace(".", string.Empty).Replace("-", string.Empty));
            await using var reader = await select.ExecuteReaderAsync();
            if (await reader.ReadAsync())
            {
                id = reader.GetString(reader.GetOrdinal("Id"));
                name = reader.GetString(reader.GetOrdinal("CustomerName"));
                savedPhone = reader.GetString(reader.GetOrdinal("Phone"));
            }
        }

        if (id is null)
        {
            name = (typedName ?? string.Empty).Trim();
            if (name.Length < 3)
            {
                throw new InvalidOperationException("Este CPF ainda não está cadastrado. Informe o nome do cliente.");
            }

            if (name.Length > 180) name = name[..180];
            await using var insert = new SqlCommand(
                """
                INSERT INTO Clientes (Id, CompanyId, CustomerName, Document, Cellphone)
                VALUES (@Id, @CompanyId, @CustomerName, @Document, @Cellphone);
                """,
                db,
                transaction);
            insert.Parameters.AddWithValue("@Id", $"cl-{Guid.NewGuid():N}");
            insert.Parameters.AddWithValue("@CompanyId", companyId);
            insert.Parameters.AddWithValue("@CustomerName", name);
            insert.Parameters.AddWithValue("@Document", document);
            insert.Parameters.AddWithValue("@Cellphone", phone);
            await insert.ExecuteNonQueryAsync();
            return (name, phone);
        }

        if (savedPhone.Length == 0 && phone.Length > 0)
        {
            await using var update = new SqlCommand(
                "UPDATE Clientes SET Cellphone = @Cellphone WHERE Id = @Id AND CompanyId = @CompanyId;",
                db,
                transaction);
            update.Parameters.AddWithValue("@Cellphone", phone);
            update.Parameters.AddWithValue("@Id", id);
            update.Parameters.AddWithValue("@CompanyId", companyId);
            await update.ExecuteNonQueryAsync();
        }

        return (name, phone.Length > 0 ? phone : savedPhone);
    }

    /// <summary>
    /// Consome o vale na transação da venda e devolve o valor usado. O UPDATE condicional impede que duas vendas
    /// simultâneas gastem o mesmo saldo.
    /// </summary>
    internal static async Task<decimal> UsarAsync(
        SqlConnection db,
        SqlTransaction transaction,
        string companyId,
        string typedCode,
        string saleNumber,
        decimal saleTotal,
        decimal expectedAmount,
        DateTimeOffset now)
    {
        var code = ValeRegras.NormalizarCodigo(typedCode);
        decimal balance;
        DateOnly validUntil;
        await using (var select = new SqlCommand(
                         "SELECT Saldo, ValidoAte FROM Vales WITH (UPDLOCK, ROWLOCK) WHERE CompanyId = @CompanyId AND Codigo = @Codigo;",
                         db,
                         transaction))
        {
            select.Parameters.AddWithValue("@CompanyId", companyId);
            select.Parameters.AddWithValue("@Codigo", code);
            await using var reader = await select.ExecuteReaderAsync();
            if (!await reader.ReadAsync()) throw new InvalidOperationException("Vale-troca não encontrado.");
            balance = reader.GetDecimal(reader.GetOrdinal("Saldo"));
            validUntil = DateOnly.FromDateTime(reader.GetDateTime(reader.GetOrdinal("ValidoAte")));
        }

        switch (ValeRegras.ResolverStatus(balance, validUntil, DateOnly.FromDateTime(now.LocalDateTime)))
        {
            case "USADO": throw new InvalidOperationException("Este vale-troca já foi usado por completo.");
            case "VENCIDO": throw new InvalidOperationException($"Este vale-troca venceu em {validUntil:dd/MM/yyyy}.");
        }

        var amount = ValeRegras.CalcularUso(balance, saleTotal);
        if (amount != expectedAmount)
        {
            throw new InvalidOperationException("O saldo do vale mudou. Aplique o código de novo antes de confirmar.");
        }

        await using (var update = new SqlCommand(
                         """
                         UPDATE Vales SET Saldo = Saldo - @Valor
                         WHERE CompanyId = @CompanyId AND Codigo = @Codigo AND Saldo >= @Valor;
                         """,
                         db,
                         transaction))
        {
            update.Parameters.AddWithValue("@Valor", amount);
            update.Parameters.AddWithValue("@CompanyId", companyId);
            update.Parameters.AddWithValue("@Codigo", code);
            if (await update.ExecuteNonQueryAsync() == 0) throw new InvalidOperationException("Saldo do vale insuficiente.");
        }

        await using var usage = new SqlCommand(
            "INSERT INTO ValeUsos (Id, Codigo, SaleNumber, Valor, DataHora) VALUES (@Id, @Codigo, @SaleNumber, @Valor, @DataHora);",
            db,
            transaction);
        usage.Parameters.AddWithValue("@Id", $"vus-{Guid.NewGuid():N}");
        usage.Parameters.AddWithValue("@Codigo", code);
        usage.Parameters.AddWithValue("@SaleNumber", saleNumber);
        usage.Parameters.AddWithValue("@Valor", amount);
        usage.Parameters.AddWithValue("@DataHora", now);
        await usage.ExecuteNonQueryAsync();
        return amount;
    }

    private static async Task<string> GerarCodigoLivreAsync(SqlConnection db, SqlTransaction transaction)
    {
        for (var attempt = 0; attempt < 10; attempt += 1)
        {
            var code = ValeRegras.GerarCodigo();
            await using var exists = new SqlCommand("SELECT COUNT(1) FROM Vales WHERE Codigo = @Codigo;", db, transaction);
            exists.Parameters.AddWithValue("@Codigo", code);
            if (Convert.ToInt32(await exists.ExecuteScalarAsync(), CultureInfo.InvariantCulture) == 0) return code;
        }

        throw new InvalidOperationException("Não foi possível gerar o código do vale. Tente de novo.");
    }
}
