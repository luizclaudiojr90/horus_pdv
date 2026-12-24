/**
 * Arquivo: API/NETCORE/Controllers/Vales/ValeController.cs
 * Objetivo: expõe endpoints HTTP para consultar e prorrogar vales-troca.
 * Entradas esperadas: recebe requisições REST, valida a sessão e delega regras para ValeAB.
 */
using HORUSPDV_API.Models.Requests;
using HORUSPDV_API.Models.Response;
using HORUSPDV_API.Repositories.DatabaseAccess;
using HORUSPDV_API.Services.Security;
using Microsoft.AspNetCore.Mvc;

namespace HORUSPDV_API.Controllers.Vales;

[ApiController]
[Route("api/[controller]")]
public class ValeController(ValeAB valeAB) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> Listar()
    {
        if (GetCurrentUser() is not { } currentUser) return SessaoNaoEncontrada();
        return Ok(new ApiResponse<object>
        {
            Success = true,
            Message = "Vales obtidos com sucesso.",
            Data = await valeAB.ListarAsync(currentUser.CompanyId)
        });
    }

    [HttpGet("{code}")]
    public async Task<IActionResult> Obter(string code)
    {
        if (GetCurrentUser() is not { } currentUser) return SessaoNaoEncontrada();
        var voucher = (await valeAB.ListarAsync(currentUser.CompanyId, code)).FirstOrDefault();
        return voucher is null
            ? NotFound(new ApiResponse<object> { Success = false, Message = "Vale-troca não encontrado." })
            : Ok(new ApiResponse<object> { Success = true, Message = "Vale obtido com sucesso.", Data = voucher });
    }

    [HttpPost("{code}/prorrogar")]
    [HorusAuthorizeRoles("administrador")]
    public async Task<IActionResult> Prorrogar(string code, [FromBody] ValeProrrogacaoRequest request)
    {
        if (GetCurrentUser() is not { } currentUser) return SessaoNaoEncontrada();
        if (request.ValidUntil < DateOnly.FromDateTime(DateTime.Now))
        {
            return BadRequest(new ApiResponse<object> { Success = false, Message = "A nova validade não pode ser uma data passada." });
        }

        return await valeAB.ProrrogarAsync(currentUser.CompanyId, code, request.ValidUntil)
            ? Ok(new ApiResponse<object> { Success = true, Message = "Validade atualizada." })
            : NotFound(new ApiResponse<object> { Success = false, Message = "Vale-troca não encontrado ou já usado." });
    }

    private AuthenticatedUser? GetCurrentUser()
        => HttpContext.Items["CurrentUser"] as AuthenticatedUser;

    private IActionResult SessaoNaoEncontrada()
        => Unauthorized(new ApiResponse<object> { Success = false, Message = "Sessão não encontrada." });
}
