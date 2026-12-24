/**
 * Arquivo: API/NETCORE/Models/Requests/ValeRequest.cs
 * Objetivo: define contratos de entrada para emissão e prorrogação de vale-troca.
 * Entradas esperadas: recebe dados do cliente na devolução ou a nova validade do vale.
 */
namespace HORUSPDV_API.Models.Requests;

public class ValeEmissaoRequest
{
    /// <summary>CPF do cliente. Identifica o cadastro existente ou cria um novo.</summary>
    public string CustomerDocument { get; set; } = string.Empty;
    /// <summary>Usado só quando o CPF ainda não está cadastrado.</summary>
    public string CustomerName { get; set; } = string.Empty;
    public string CustomerPhone { get; set; } = string.Empty;
    /// <summary>Produto (peça/tamanho) que o cliente está esperando chegar. Opcional.</summary>
    public string AwaitedProductCode { get; set; } = string.Empty;
}

public class ValeProrrogacaoRequest
{
    public DateOnly ValidUntil { get; set; }
}
