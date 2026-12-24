/**
 * Arquivo: API/NETCORE/Repositories/DataAccess/ContagemEstoqueAD.cs
 * Objetivo: representa uma contagem de estoque e os produtos contados.
 * Entradas esperadas: preenchido pelo repositório ContagemEstoqueAB.
 */
namespace HORUSPDV_API.Repositories.DataAccess;

public class ContagemEstoqueAD
{
    public string Id { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    /// <summary>ABERTA, APROVADA ou DESCARTADA.</summary>
    public string Status { get; set; } = string.Empty;
    public string CreatedBy { get; set; } = string.Empty;
    public string CreatedAt { get; set; } = string.Empty;
    public string FinishedBy { get; set; } = string.Empty;
    public string FinishedAt { get; set; } = string.Empty;
    public List<ContagemItemAD> Items { get; set; } = [];
}

public class ContagemItemAD
{
    public string ProductId { get; set; } = string.Empty;
    public string ProductCode { get; set; } = string.Empty;
    public string ProductName { get; set; } = string.Empty;
    public decimal Counted { get; set; }
    /// <summary>Saldo do sistema no momento em que o produto foi contado.</summary>
    public decimal SystemStock { get; set; }
    public decimal Difference => Counted - SystemStock;
    public string CountedBy { get; set; } = string.Empty;
}
