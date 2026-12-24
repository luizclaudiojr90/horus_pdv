/**
 * Arquivo: API/NETCORE/Models/Requests/ContagemEstoqueRequest.cs
 * Objetivo: define contratos de entrada da contagem de estoque.
 * Entradas esperadas: recebe o nome da contagem ou a quantidade contada de um produto.
 */
namespace HORUSPDV_API.Models.Requests;

public class ContagemEstoqueRequest
{
    public string Title { get; set; } = string.Empty;
}

public class ContagemItemRequest
{
    /// <summary>Quantidade encontrada na prateleira. Nulo desfaz a contagem do produto.</summary>
    public decimal? Counted { get; set; }
}
