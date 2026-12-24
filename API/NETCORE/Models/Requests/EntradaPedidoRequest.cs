/**
 * Arquivo: API/NETCORE/Models/Requests/EntradaPedidoRequest.cs
 * Objetivo: representa o recebimento de um pedido de compra enviado pela tela Compras e Reposição.
 * Entradas esperadas: recebe só as quantidades que chegaram; a API soma ao saldo atual de cada produto.
 */
namespace HORUSPDV_API.Models.Requests;

public class EntradaPedidoRequest
{
    /// <summary>Identificador gerado pela tela: reenviar o mesmo pedido não soma o estoque duas vezes.</summary>
    public string RequestId { get; set; } = string.Empty;
    public string Supplier { get; set; } = string.Empty;
    public string OrderNumber { get; set; } = string.Empty;
    /// <summary>Data de chegada no formato yyyy-MM-dd.</summary>
    public string ReceivedAt { get; set; } = string.Empty;
    public string Notes { get; set; } = string.Empty;
    public List<EntradaPedidoItemRequest> Items { get; set; } = [];
}

public class EntradaPedidoItemRequest
{
    public string ProductId { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
    /// <summary>Custo unitário opcional. Quando informado, vira o custo do produto.</summary>
    public decimal? UnitCost { get; set; }
}
