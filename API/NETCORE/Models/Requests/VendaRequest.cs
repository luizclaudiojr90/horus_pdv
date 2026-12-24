/**
 * Arquivo: API/NETCORE/Models/Requests/VendaRequest.cs
 * Objetivo: define contrato de entrada para operações de registro de vendas e itens do carrinho.
 * Entradas esperadas: recebe dados serializados do frontend nas ações da API.
 */
namespace HORUSPDV_API.Models.Requests;

public class VendaRequest
{
    public string CustomerName { get; set; } = string.Empty;
    public string CustomerCpf { get; set; } = string.Empty;
    public string PaymentType { get; set; } = string.Empty;
    public string TotalAmount { get; set; } = string.Empty;
    public string OperatorName { get; set; } = string.Empty;
    /// <summary>Cobrança PIX paga pelo gateway; quando informada, a venda só é registrada se ela estiver paga.</summary>
    public string PaymentChargeId { get; set; } = string.Empty;
    /// <summary>Vale-troca usado na venda; o restante é pago em PaymentType.</summary>
    public string VoucherCode { get; set; } = string.Empty;
    /// <summary>Valor do vale mostrado ao operador; a API recusa a venda se o saldo tiver mudado.</summary>
    public decimal VoucherAmount { get; set; }
    /// <summary>Partes do pagamento dividido. Vazio quando a venda é paga só com PaymentType.</summary>
    public List<VendaPagamentoRequest>? Payments { get; set; }
    public List<VendaItemRequest> Items { get; set; } = [];
}

public class VendaPagamentoRequest
{
    /// <summary>dinheiro, pix, debito ou credito.</summary>
    public string Method { get; set; } = string.Empty;
    public decimal Amount { get; set; }
}

public class VendaItemRequest
{
    public string ProductCode { get; set; } = string.Empty;
    public string ProductName { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
    /// <summary>Preço unitário avulso informado no caixa (ex.: produtos fatiados ou preço variável).</summary>
    public decimal? UnitPriceOverride { get; set; }
    public decimal? ItemTotalOverride { get; set; }
}
