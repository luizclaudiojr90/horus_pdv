/**
 * Arquivo: API/NETCORE/Repositories/DataAccess/EntradaPedidoAD.cs
 * Objetivo: representa a entrada de pedido e seus itens como são gravados e devolvidos pela API.
 * Entradas esperadas: preenchido pelo repositório EntradaPedidoAB.
 */
namespace HORUSPDV_API.Repositories.DataAccess;

public class EntradaPedidoAD
{
    public string Id { get; set; } = string.Empty;
    public string Supplier { get; set; } = string.Empty;
    public string OrderNumber { get; set; } = string.Empty;
    public string ReceivedAt { get; set; } = string.Empty;
    public string Notes { get; set; } = string.Empty;
    public string UserName { get; set; } = string.Empty;
    public string CreatedAt { get; set; } = string.Empty;
    public string CancelledAt { get; set; } = string.Empty;
    public string CancelledBy { get; set; } = string.Empty;
    public List<EntradaPedidoItemAD> Items { get; set; } = [];
}

public class EntradaPedidoItemAD
{
    public string ProductId { get; set; } = string.Empty;
    public string ProductCode { get; set; } = string.Empty;
    public string ProductName { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
    public decimal? UnitCost { get; set; }
    public decimal StockBefore { get; set; }
    public decimal StockAfter { get; set; }
}
