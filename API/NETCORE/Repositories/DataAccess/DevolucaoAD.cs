/**
 * Arquivo: API/NETCORE/Repositories/DataAccess/DevolucaoAD.cs
 * Objetivo: representa trocas/devoluções registradas e os itens de uma venda que ainda podem ser devolvidos.
 * Entradas esperadas: recebe registros das tabelas Devolucoes, DevolucaoItens, Vendas e VendaItens.
 */
namespace HORUSPDV_API.Repositories.DataAccess;

public class DevolucaoAD
{
    public string Id { get; set; } = string.Empty;
    public string SaleNumber { get; set; } = string.Empty;
    public string CustomerName { get; set; } = string.Empty;
    /// <summary>DEVOLUCAO ou TROCA.</summary>
    public string Type { get; set; } = string.Empty;
    public string SettlementMethod { get; set; } = "-";
    public decimal ReturnedAmount { get; set; }
    public decimal NewItemsAmount { get; set; }
    /// <summary>Positivo: cliente pagou a diferença. Negativo: a loja devolveu dinheiro.</summary>
    public decimal Difference { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string UserName { get; set; } = string.Empty;
    public string CreatedAt { get; set; } = string.Empty;
    public List<DevolucaoItemAD> Items { get; set; } = [];
}

public class DevolucaoItemAD
{
    /// <summary>ENTRADA (peça que voltou) ou SAIDA (peça nova entregue).</summary>
    public string Direction { get; set; } = string.Empty;
    public string ProductCode { get; set; } = string.Empty;
    public string ProductName { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
    public decimal ItemTotal { get; set; }
    public bool ReturnToStock { get; set; }
}

public class VendaDevolvivelAD
{
    public string SaleNumber { get; set; } = string.Empty;
    public string CustomerName { get; set; } = string.Empty;
    public string CustomerCpf { get; set; } = string.Empty;
    public string PaymentType { get; set; } = string.Empty;
    public string SaleDate { get; set; } = string.Empty;
    public List<ItemDevolvivelAD> Items { get; set; } = [];
}

public class ItemDevolvivelAD
{
    public string ItemId { get; set; } = string.Empty;
    public string ProductCode { get; set; } = string.Empty;
    public string ProductName { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
    public decimal ItemTotal { get; set; }
    public decimal ReturnedQuantity { get; set; }
    public decimal ReturnedTotal { get; set; }
    public decimal AvailableQuantity => Quantity - ReturnedQuantity;
    public decimal AvailableTotal => ItemTotal - ReturnedTotal;
    /// <summary>Verdadeiro quando a peça foi entregue em uma troca anterior desta venda.</summary>
    public bool FromExchange { get; set; }
    internal string UnitCostPrice { get; set; } = "0,00";
}
