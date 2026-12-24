/**
 * Arquivo: API/NETCORE/Controllers/EntradasPedido/EntradaPedidoController.cs
 * Objetivo: expõe a lista, o lançamento e o cancelamento de entradas de pedido.
 * Entradas esperadas: recebe requisições REST autenticadas; regras de estoque ficam no repositório.
 */
using HORUSPDV_API.Models.Requests;
using HORUSPDV_API.Models.Response;
using HORUSPDV_API.Repositories;
using HORUSPDV_API.Repositories.DataAccess;
using HORUSPDV_API.Repositories.DatabaseAccess;
using HORUSPDV_API.Services.Security;
using Microsoft.AspNetCore.Mvc;

namespace HORUSPDV_API.Controllers.EntradasPedido;

[ApiController]
[Route("api/[controller]")]
// A entrada altera estoque e custo: restrita a quem pode alterar preços.
[HorusAuthorizeRoles("administrador", "gerente")]
public class EntradaPedidoController(Connection connection) : ControllerBase
{
    private readonly EntradaPedidoAB entradaPedidoAB = new(connection);

    [HttpGet]
    public async Task<IActionResult> Listar()
    {
        if (HttpContext.Items["CurrentUser"] is not AuthenticatedUser user) return SemSessao();
        return Ok(new ApiResponse<List<EntradaPedidoAD>>
        {
            Success = true,
            Message = "Entradas obtidas com sucesso.",
            Data = await entradaPedidoAB.ListarAsync(user.CompanyId)
        });
    }

    [HttpPost]
    public async Task<IActionResult> Registrar([FromBody] EntradaPedidoRequest request)
    {
        if (HttpContext.Items["CurrentUser"] is not AuthenticatedUser user) return SemSessao();
        try
        {
            var created = await entradaPedidoAB.RegistrarAsync(user.CompanyId, user.Name, request);
            return Ok(new ApiResponse<object>
            {
                Success = true,
                Message = created ? "Entrada registrada e estoque atualizado." : "Esta entrada já tinha sido registrada."
            });
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new ApiResponse<object> { Success = false, Message = ex.Message });
        }
    }

    [HttpPost("{id}/cancelar")]
    public async Task<IActionResult> Cancelar(string id)
    {
        if (HttpContext.Items["CurrentUser"] is not AuthenticatedUser user) return SemSessao();
        try
        {
            await entradaPedidoAB.CancelarAsync(user.CompanyId, user.Name, id);
            return Ok(new ApiResponse<object> { Success = true, Message = "Entrada cancelada e estoque corrigido." });
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new ApiResponse<object> { Success = false, Message = ex.Message });
        }
    }

    private UnauthorizedObjectResult SemSessao()
        => Unauthorized(new ApiResponse<object> { Success = false, Message = "Sessão não encontrada." });
}
