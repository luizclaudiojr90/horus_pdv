/**
 * Arquivo: API/NETCORE/Services/Vales/ValeRegras.cs
 * Objetivo: concentra regras de código, validade e uso do vale-troca, sem acesso ao banco.
 * Entradas esperadas: recebe código digitado, saldo, total da venda e data de referência.
 */
using System.Security.Cryptography;

namespace HORUSPDV_API.Services.Vales;

public static class ValeRegras
{
    public const string FormaAcerto = "vale";
    public const int MesesValidade = 6;

    // Sem 0/O, 1/I/L para evitar erro de leitura no balcão.
    private const string Alfabeto = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

    public static string GerarCodigo() => $"VT-{RandomNumberGenerator.GetString(Alfabeto, 5)}";

    /// <summary>Aceita minúsculas, espaços e código sem o prefixo.</summary>
    public static string NormalizarCodigo(string? code)
    {
        var clean = new string((code ?? string.Empty).ToUpperInvariant().Where(char.IsLetterOrDigit).ToArray());
        if (clean.Length == 7 && clean.StartsWith("VT", StringComparison.Ordinal)) clean = clean[2..];
        return $"VT-{clean}";
    }

    public static string ResolverStatus(decimal balance, DateOnly validUntil, DateOnly today)
        => balance <= 0m ? "USADO" : validUntil < today ? "VENCIDO" : "ABERTO";

    public static decimal CalcularUso(decimal balance, decimal saleTotal) => Math.Min(balance, saleTotal);
}
