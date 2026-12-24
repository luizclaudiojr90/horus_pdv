/**
 * Arquivo: API/NETCORE/Models/Requests/DevolucaoRequest.cs
 * Objetivo: define contrato de entrada para registro de trocas e devoluções de uma venda.
 * Entradas esperadas: recebe número da venda, peças devolvidas, peças novas (troca) e forma de acerto.
 */
namespace HORUSPDV_API.Models.Requests;

public class DevolucaoRequest
{
    public string SaleNumber { get; set; } = string.Empty;
    /// <summary>Forma usada para devolver ou receber a diferença: dinheiro, pix, debito, credito ou vale (só para devolver valor).</summary>
    public string SettlementMethod { get; set; } = string.Empty;
    public string Reason { get; set; } = string.Empty;
    public List<DevolucaoItemRequest> ReturnedItems { get; set; } = [];
    /// <summary>Peças que o cliente leva no lugar. Vazio significa devolução simples.</summary>
    public List<DevolucaoNovoItemRequest> NewItems { get; set; } = [];
    /// <summary>Dados do vale-troca, usados quando a forma de acerto é vale.</summary>
    public ValeEmissaoRequest? Voucher { get; set; }
}

public class DevolucaoItemRequest
{
    /// <summary>Id do item na venda original ou da peça entregue em uma troca anterior da mesma venda.</summary>
    public string ItemId { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
    /// <summary>Falso quando a peça tem defeito e não pode ser vendida de novo.</summary>
    public bool ReturnToStock { get; set; } = true;
}

public class DevolucaoNovoItemRequest
{
    public string ProductCode { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
}
