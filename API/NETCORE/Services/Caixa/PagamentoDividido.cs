/**
 * Arquivo: API/NETCORE/Services/Caixa/PagamentoDividido.cs
 * Objetivo: concentra as regras de uma venda paga em mais de uma forma, sem acesso ao banco.
 * Entradas esperadas: recebe as partes enviadas pelo caixa e o valor a pagar (total menos vale-troca).
 */
using System.Globalization;
using HORUSPDV_API.Models.Requests;

namespace HORUSPDV_API.Services.Caixa;

public sealed record ParcelaPagamento(string Method, decimal Amount);

public static class PagamentoDividido
{
    /// <summary>Valor gravado em Vendas.PaymentType; as partes ficam em VendaPagamentos.</summary>
    public const string Misto = "misto";
    public const int MaximoPartes = 4;

    /// <summary>
    /// Coluna com as partes da venda no formato "dinheiro=30.00;credito=50.00", ou NULL quando há uma forma só.
    /// Exige que a consulta use o apelido "v" para Vendas.
    /// </summary>
    public const string ColunaSql = """
        (SELECT STRING_AGG(CONCAT(vp.FormaPagamento, N'=', vp.Valor), N';') WITHIN GROUP (ORDER BY vp.Ordem)
           FROM VendaPagamentos vp WHERE vp.VendaId = v.Id) AS Pagamentos
        """;

    /// <summary>Confere as partes contra o valor a pagar. Devolve lista vazia quando a venda não foi dividida.</summary>
    public static List<ParcelaPagamento> Validar(IReadOnlyCollection<VendaPagamentoRequest>? payments, decimal amountDue)
    {
        if (payments is null || payments.Count == 0) return [];
        if (payments.Count is < 2 or > MaximoPartes)
        {
            throw new InvalidOperationException($"O pagamento dividido precisa ter de 2 a {MaximoPartes} partes.");
        }

        var parts = payments
            .Select(item => new ParcelaPagamento(HorusCaixaService.NormalizePaymentMethod(item.Method), item.Amount))
            .ToList();
        if (parts.Any(item => item.Method == "outros"))
        {
            throw new InvalidOperationException("Há uma forma de pagamento inválida no pagamento dividido.");
        }

        if (parts.Any(item => item.Amount <= 0m || decimal.Round(item.Amount, 2) != item.Amount))
        {
            throw new InvalidOperationException("Cada parte do pagamento deve ter um valor maior que zero.");
        }

        // A cobrança PIX e o troco se referem a uma única parte. Dois cartões na mesma venda são permitidos.
        if (parts.Count(item => item.Method == "pix") > 1 || parts.Count(item => item.Method == "dinheiro") > 1)
        {
            throw new InvalidOperationException("Use só uma parte em dinheiro e uma em PIX.");
        }

        if (parts.Sum(item => item.Amount) != amountDue)
        {
            throw new InvalidOperationException("A soma das partes é diferente do valor a pagar.");
        }

        return parts;
    }

    /// <summary>Lê o texto montado por <see cref="ColunaSql"/>.</summary>
    public static List<ParcelaPagamento> Ler(string? value)
        => (value ?? string.Empty)
            .Split(';', StringSplitOptions.RemoveEmptyEntries)
            .Select(item => item.Split('='))
            .Where(item => item.Length == 2)
            .Select(item => new ParcelaPagamento(item[0], decimal.Parse(item[1], CultureInfo.InvariantCulture)))
            .ToList();

    /// <summary>Partes da venda; quando não foi dividida, uma parte única com a forma e o valor informados.</summary>
    public static List<ParcelaPagamento> LerOuUnico(string? value, string paymentType, decimal amount)
    {
        var parts = Ler(value);
        return parts.Count > 0 ? parts : [new ParcelaPagamento(paymentType, amount)];
    }

    /// <summary>Texto para relatórios, como "dinheiro + pix".</summary>
    public static string Descrever(string? value, string paymentType)
    {
        var parts = Ler(value);
        return parts.Count > 0 ? string.Join(" + ", parts.Select(item => item.Method).Distinct()) : paymentType;
    }
}
