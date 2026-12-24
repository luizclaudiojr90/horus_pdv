/**
 * Arquivo: API/NETCORE/Models/Requests/CancelamentoVendaRequest.cs
 * Objetivo: define contrato de entrada para cancelar uma venda registrada por engano.
 * Entradas esperadas: recebe o motivo e o login do gerente ou administrador que autoriza.
 */
namespace HORUSPDV_API.Models.Requests;

public class CancelamentoVendaRequest
{
    public string Reason { get; set; } = string.Empty;
    public string ManagerEmail { get; set; } = string.Empty;
    public string ManagerPassword { get; set; } = string.Empty;
}
