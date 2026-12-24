/**
 * Arquivo: API/NETCORE/Services/Devolucoes/DevolucaoCalculadora.cs
 * Objetivo: concentra as regras de valor e validação de trocas e devoluções, sem acesso ao banco.
 * Entradas esperadas: recebe itens devolvíveis da venda e a requisição enviada pela tela.
 */
using HORUSPDV_API.Models.Requests;
using HORUSPDV_API.Repositories.DataAccess;
using HORUSPDV_API.Services.Vales;

namespace HORUSPDV_API.Services.Devolucoes;

public static class DevolucaoCalculadora
{
    private static readonly HashSet<string> MetodosAceitos = new(StringComparer.OrdinalIgnoreCase)
    {
        "dinheiro", "pix", "debito", "credito"
    };

    public static void ValidarRequisicao(DevolucaoRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.SaleNumber))
        {
            throw new InvalidOperationException("Informe o número da venda.");
        }

        if (request.ReturnedItems is null || request.ReturnedItems.Count == 0)
        {
            throw new InvalidOperationException("Escolha ao menos uma peça para devolver.");
        }

        if (request.ReturnedItems.GroupBy(item => item.ItemId?.Trim(), StringComparer.OrdinalIgnoreCase).Any(group => group.Count() > 1))
        {
            throw new InvalidOperationException("A mesma peça foi informada mais de uma vez na devolução.");
        }

        foreach (var quantity in request.ReturnedItems.Select(item => item.Quantity)
                     .Concat((request.NewItems ?? []).Select(item => item.Quantity)))
        {
            if (quantity <= 0m || decimal.Round(quantity, 3) != quantity)
            {
                throw new InvalidOperationException("Quantidade deve ser maior que zero e ter no máximo 3 casas decimais.");
            }
        }

        if ((request.NewItems ?? []).Any(item => string.IsNullOrWhiteSpace(item.ProductCode)))
        {
            throw new InvalidOperationException("Informe o produto que o cliente vai levar na troca.");
        }
    }

    /// <summary>
    /// Valor a devolver, proporcional ao que foi realmente pago. A última unidade leva o saldo restante,
    /// para que devoluções parciais nunca somem mais (ou menos) que o total pago.
    /// </summary>
    public static decimal CalcularValorDevolvido(ItemDevolvivelAD item, decimal quantity)
    {
        if (quantity > item.AvailableQuantity)
        {
            throw new InvalidOperationException(item.AvailableQuantity <= 0m
                ? $"{item.ProductName} já foi devolvido nesta venda."
                : $"Só é possível devolver {item.AvailableQuantity:0.###} de {item.ProductName}.");
        }

        if (quantity == item.AvailableQuantity)
        {
            return item.AvailableTotal;
        }

        var proportional = Math.Round(item.ItemTotal * quantity / item.Quantity, 2, MidpointRounding.AwayFromZero);
        return Math.Min(proportional, item.AvailableTotal);
    }

    /// <summary>Forma de acerto normalizada; "-" quando a troca é de mesmo valor.</summary>
    public static string ResolverFormaAcerto(string? method, decimal difference)
    {
        if (difference == 0m)
        {
            return "-";
        }

        var normalized = (method ?? string.Empty).Trim().ToLowerInvariant();
        // Vale-troca só guarda valor que a loja deve ao cliente.
        if (difference < 0m && normalized == ValeRegras.FormaAcerto)
        {
            return normalized;
        }

        if (!MetodosAceitos.Contains(normalized))
        {
            throw new InvalidOperationException(difference > 0m
                ? "Informe como o cliente pagou a diferença."
                : "Informe como o valor foi devolvido ao cliente.");
        }

        return normalized;
    }

    /// <summary>
    /// Movimento de caixa do acerto. Dinheiro recebido entra como SUPRIMENTO, que já compõe o saldo esperado da gaveta;
    /// diferença em cartão/PIX fica registrada como TROCA, sem alterar a gaveta. Vale-troca não gera movimento: nenhum dinheiro saiu.
    /// </summary>
    public static (string Tipo, decimal Valor)? ResolverMovimento(decimal difference, string method)
    {
        if (difference == 0m || method == ValeRegras.FormaAcerto) return null;
        if (difference < 0m) return ("DEVOLUCAO", -difference);
        return (method == "dinheiro" ? "SUPRIMENTO" : "TROCA", difference);
    }
}
