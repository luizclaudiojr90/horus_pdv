/**
 * Arquivo: API/NETCORE/Controllers/ContagemEstoque/ContagemEstoqueController.cs
 * Objetivo: expõe criação, lançamento, aprovação e descarte de contagens de estoque.
 * Entradas esperadas: recebe requisições REST autenticadas; aprovar e descartar exigem gerente ou administrador.
 */
using HORUSPDV_API.Models.Requests;
using HORUSPDV_API.Models.Response;
using HORUSPDV_API.Repositories.DatabaseAccess;
using HORUSPDV_API.Services.Security;
using Microsoft.AspNetCore.Mvc;

namespace HORUSPDV_API.Controllers.ContagemEstoque;

[ApiController]
[Route("api/[controller]")]
public class ContagemEstoqueController(ContagemEstoqueAB contagemAB) : ControllerBase
{
    [HttpGet]
    public Task<IActionResult> Listar() => ResponderAsync((_, _) => Task.FromResult("Contagens obtidas com sucesso."));

    [HttpPost]
    public Task<IActionResult> Criar([FromBody] ContagemEstoqueRequest request) => ResponderAsync(async (companyId, userName) =>
    {
        await contagemAB.CriarAsync(companyId, userName, request.Title);
        return "Contagem iniciada.";
    });

    [HttpPut("{id}/itens/{productId}")]
    public Task<IActionResult> Contar(string id, string productId, [FromBody] ContagemItemRequest request)
        => ResponderAsync(async (companyId, userName) =>
        {
            await contagemAB.ContarAsync(companyId, userName, id, productId, request.Counted);
            return "Quantidade gravada.";
        });

    [HttpPost("{id}/aprovar")]
    [HorusAuthorizeRoles("administrador", "gerente")]
    public Task<IActionResult> Aprovar(string id) => ResponderAsync(async (companyId, userName) =>
    {
        var adjusted = await contagemAB.AprovarAsync(companyId, userName, id);
        return adjusted == 0
            ? "Contagem aprovada. O estoque já estava certo."
            : $"Contagem aprovada. {adjusted} produto(s) ajustado(s).";
    });

    [HttpPost("{id}/descartar")]
    [HorusAuthorizeRoles("administrador", "gerente")]
    public Task<IActionResult> Descartar(string id) => ResponderAsync(async (companyId, userName) =>
    {
        await contagemAB.DescartarAsync(companyId, userName, id);
        return "Contagem descartada. O estoque não mudou.";
    });

    /// <summary>Executa a ação e devolve sempre a lista atualizada, para a tela não ficar com dados antigos.</summary>
    private async Task<IActionResult> ResponderAsync(Func<string, string, Task<string>> action)
    {
        if (HttpContext.Items["CurrentUser"] is not AuthenticatedUser user)
        {
            return Unauthorized(new ApiResponse<object> { Success = false, Message = "Sessão não encontrada." });
        }

        try
        {
            var message = await action(user.CompanyId, user.Name);
            return Ok(new ApiResponse<object>
            {
                Success = true,
                Message = message,
                Data = await contagemAB.ListarAsync(user.CompanyId)
            });
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new ApiResponse<object> { Success = false, Message = ex.Message });
        }
    }
}
