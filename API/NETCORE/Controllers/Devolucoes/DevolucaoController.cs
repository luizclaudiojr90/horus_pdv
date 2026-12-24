/**
 * Arquivo: API/NETCORE/Controllers/Devolucoes/DevolucaoController.cs
 * Objetivo: expõe endpoints HTTP para consultar e registrar trocas e devoluções de vendas.
 * Entradas esperadas: recebe requisições REST, valida a sessão e delega regras para DevolucaoAB.
 */
using HORUSPDV_API.Models.Requests;
using HORUSPDV_API.Models.Response;
using HORUSPDV_API.Repositories.DatabaseAccess;
using HORUSPDV_API.Services.Caixa;
using HORUSPDV_API.Services.Security;
using Microsoft.AspNetCore.Mvc;

namespace HORUSPDV_API.Controllers.Devolucoes;

[ApiController]
[Route("api/[controller]")]
public class DevolucaoController(DevolucaoAB devolucaoAB, ValeAB valeAB, HorusCaixaService caixaService) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Listar()
    {
        if (GetCurrentUser() is not { } currentUser) return SessaoNaoEncontrada();
        return Ok(new ApiResponse<object>
        {
            Success = true,
            Message = "Trocas e devoluções obtidas com sucesso.",
            Data = await devolucaoAB.ListarAsync(currentUser.CompanyId)
        });
    }

    [HttpGet("venda/{saleNumber}")]
    public async Task<IActionResult> ObterVenda(string saleNumber)
    {
        if (GetCurrentUser() is not { } currentUser) return SessaoNaoEncontrada();
        var sale = await devolucaoAB.ObterVendaAsync(currentUser.CompanyId, saleNumber.Trim());
        return sale is null
            ? NotFound(new ApiResponse<object> { Success = false, Message = "Venda não encontrada." })
            : Ok(new ApiResponse<object> { Success = true, Message = "Venda obtida com sucesso.", Data = sale });
    }

    [HttpPost]
    public async Task<IActionResult> Registrar([FromBody] DevolucaoRequest request)
    {
        if (GetCurrentUser() is not { } currentUser) return SessaoNaoEncontrada();
        try
        {
            await caixaService.EnsureVendaPermitidaAsync(currentUser.CompanyId);
            var cashAvailable = await caixaService.ObterSaldoDinheiroAsync(currentUser.CompanyId);
            var (id, voucherCode) = await devolucaoAB.RegistrarAsync(
                currentUser.CompanyId,
                request,
                currentUser.Id,
                currentUser.Name,
                cashAvailable);
            var voucher = voucherCode is null
                ? null
                : (await valeAB.ListarAsync(currentUser.CompanyId, voucherCode)).FirstOrDefault();
            return StatusCode(StatusCodes.Status201Created, new ApiResponse<object>
            {
                Success = true,
                Message = "Troca ou devolução registrada com sucesso.",
                Data = new { id, voucher }
            });
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new ApiResponse<object> { Success = false, Message = ex.Message });
        }
    }

    private AuthenticatedUser? GetCurrentUser()
        => HttpContext.Items["CurrentUser"] as AuthenticatedUser;

    private IActionResult SessaoNaoEncontrada()
        => Unauthorized(new ApiResponse<object> { Success = false, Message = "Sessão não encontrada." });
}
