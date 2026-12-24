/**
 * Arquivo: API/NETCORE/Repositories/DataAccess/ValeAD.cs
 * Objetivo: representa um vale-troca emitido em uma devolução, com saldo e validade.
 * Entradas esperadas: recebe registros da tabela Vales.
 */
namespace HORUSPDV_API.Repositories.DataAccess;

public class ValeAD
{
    public string Code { get; set; } = string.Empty;
    public string SaleNumber { get; set; } = string.Empty;
    public string CustomerDocument { get; set; } = string.Empty;
    public string CustomerName { get; set; } = string.Empty;
    public string CustomerPhone { get; set; } = string.Empty;
    public string AwaitedProductCode { get; set; } = string.Empty;
    public string AwaitedProductName { get; set; } = string.Empty;
    /// <summary>Estoque atual da peça esperada; nulo quando nenhuma foi informada.</summary>
    public decimal? AwaitedStock { get; set; }
    public decimal InitialAmount { get; set; }
    public decimal Balance { get; set; }
    /// <summary>Data no formato yyyy-MM-dd; o vale ainda é aceito nesse dia.</summary>
    public string ValidUntil { get; set; } = string.Empty;
    public string CreatedAt { get; set; } = string.Empty;
    /// <summary>ABERTO, USADO ou VENCIDO.</summary>
    public string Status { get; set; } = string.Empty;
}
