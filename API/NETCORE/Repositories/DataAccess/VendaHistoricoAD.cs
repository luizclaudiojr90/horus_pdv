/**
 * Arquivo: API/NETCORE/Repositories/DataAccess/VendaHistoricoAD.cs
 * Objetivo: representa estrutura de dados de registro de vendas e itens do carrinho retornada pelo acesso ao banco.
 * Entradas esperadas: recebe valores lidos do SQL Server e alimenta serviços/repositórios superiores.
 */
using HORUSPDV_API.Services.Caixa;

namespace HORUSPDV_API.Repositories.DataAccess;

public class VendaHistoricoAD
{
    public string SaleNumber { get; set; } = string.Empty;
    public string CustomerName { get; set; } = string.Empty;
    public string CustomerCpf { get; set; } = string.Empty;
    public string PaymentType { get; set; } = string.Empty;
    public string TotalAmount { get; set; } = string.Empty;
    public decimal VoucherAmount { get; set; }
    /// <summary>Partes do pagamento dividido; vazio quando a venda usou uma forma só.</summary>
    public List<ParcelaPagamento> Payments { get; set; } = [];
    public string OperatorName { get; set; } = string.Empty;
    public string ProductCode { get; set; } = string.Empty;
    public string ProductName { get; set; } = string.Empty;
    public decimal Quantity { get; set; }
    public string UnitPrice { get; set; } = string.Empty;
    public string ItemTotal { get; set; } = string.Empty;
    public string SaleDate { get; set; } = string.Empty;
    /// <summary>Preenchido quando a venda foi cancelada.</summary>
    public string CancelledAt { get; set; } = string.Empty;
    public string CancelledBy { get; set; } = string.Empty;
    public string CancelAuthorizedBy { get; set; } = string.Empty;
    public string CancelReason { get; set; } = string.Empty;
    /// <summary>Verdadeiro enquanto o caixa da venda está aberto e não houve troca ou devolução.</summary>
    public bool CanCancel { get; set; }
}

public class VendaRegistroResultadoAD
{
    public string SaleNumber { get; set; } = string.Empty;
    public List<VendaHistoricoAD> Rows { get; set; } = [];
}
