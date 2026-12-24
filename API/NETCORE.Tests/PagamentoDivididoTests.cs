/**
 * Arquivo: API/NETCORE.Tests/PagamentoDivididoTests.cs
 * Objetivo: testa a conferência das partes de um pagamento dividido e a leitura do que foi gravado.
 */
using HORUSPDV_API.Models.Requests;
using HORUSPDV_API.Services.Caixa;
using Xunit;

namespace HORUSPDV_API.Tests;

public class PagamentoDivididoTests
{
    private static VendaPagamentoRequest Parte(string method, decimal amount) => new() { Method = method, Amount = amount };

    [Fact]
    public void Validar_SemPartesMantemPagamentoUnico()
    {
        Assert.Empty(PagamentoDividido.Validar(null, 80m));
        Assert.Empty(PagamentoDividido.Validar([], 80m));
    }

    [Fact]
    public void Validar_AceitaPartesQueFechamOValor()
    {
        var parts = PagamentoDividido.Validar([Parte("Dinheiro", 30m), Parte("pix", 20.5m), Parte("credito", 29.5m)], 80m);
        Assert.Equal(["dinheiro", "pix", "credito"], parts.Select(item => item.Method).ToArray());
        Assert.Equal(2, PagamentoDividido.Validar([Parte("credito", 40m), Parte("credito", 40m)], 80m).Count);
    }

    [Fact]
    public void Validar_RecusaSomaFormaOuQuantidadeInvalida()
    {
        void Recusa(params VendaPagamentoRequest[] parts)
            => Assert.Throws<InvalidOperationException>(() => PagamentoDividido.Validar(parts, 80m));

        Recusa(Parte("pix", 80m));
        Recusa(Parte("pix", 30m), Parte("credito", 49.99m));
        Recusa(Parte("pix", 90m), Parte("credito", -10m));
        Recusa(Parte("pix", 0m), Parte("credito", 80m));
        Recusa(Parte("pix", 30.005m), Parte("credito", 49.995m));
        Recusa(Parte("vale", 30m), Parte("credito", 50m));
        Recusa(Parte("pix", 30m), Parte("pix", 50m));
        Recusa(Parte("credito", 20m), Parte("credito", 20m), Parte("debito", 20m), Parte("debito", 10m), Parte("pix", 10m));
        // Venda toda paga com vale não tem o que dividir.
        Assert.Throws<InvalidOperationException>(() => PagamentoDividido.Validar([Parte("pix", 1m), Parte("credito", 1m)], 0m));
    }

    [Fact]
    public void Ler_SeparaPartesEUsaFormaUnicaQuandoNaoHouveDivisao()
    {
        var parts = PagamentoDividido.LerOuUnico("dinheiro=30.00;credito=50.55", "misto", 80.55m);
        Assert.Equal([new ParcelaPagamento("dinheiro", 30m), new ParcelaPagamento("credito", 50.55m)], parts);
        Assert.Equal([new ParcelaPagamento("pix", 80m)], PagamentoDividido.LerOuUnico("", "pix", 80m));
        Assert.Equal("dinheiro + credito", PagamentoDividido.Descrever("dinheiro=30.00;credito=20.00;credito=30.00", "misto"));
        Assert.Equal("pix", PagamentoDividido.Descrever(null, "pix"));
    }
}
