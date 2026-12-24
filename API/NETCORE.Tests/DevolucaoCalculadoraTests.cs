/**
 * Arquivo: API/NETCORE.Tests/DevolucaoCalculadoraTests.cs
 * Objetivo: testa valores, limites e lançamentos de caixa das trocas e devoluções.
 */
using HORUSPDV_API.Models.Requests;
using HORUSPDV_API.Repositories.DataAccess;
using HORUSPDV_API.Repositories.DatabaseAccess;
using HORUSPDV_API.Services.Devolucoes;
using Xunit;

namespace HORUSPDV_API.Tests;

public class DevolucaoCalculadoraTests
{
    [Fact]
    public void DevolucoesParciais_SomamExatamenteOTotalPago()
    {
        var item = new ItemDevolvivelAD { ProductName = "Camisa", Quantity = 3m, ItemTotal = 100.00m };
        for (var index = 0; index < 3; index += 1)
        {
            var value = DevolucaoCalculadora.CalcularValorDevolvido(item, 1m);
            item.ReturnedQuantity += 1m;
            item.ReturnedTotal += value;
        }

        Assert.Equal(100.00m, item.ReturnedTotal);
        Assert.Throws<InvalidOperationException>(() => DevolucaoCalculadora.CalcularValorDevolvido(item, 1m));
    }

    [Fact]
    public void Movimento_SegueSentidoEFormaDoAcerto()
    {
        Assert.Null(DevolucaoCalculadora.ResolverMovimento(0m, "-"));
        Assert.Equal(("DEVOLUCAO", 63m), DevolucaoCalculadora.ResolverMovimento(-63m, "pix")!.Value);
        Assert.Equal(("SUPRIMENTO", 8m), DevolucaoCalculadora.ResolverMovimento(8m, "dinheiro")!.Value);
        Assert.Equal(("TROCA", 8m), DevolucaoCalculadora.ResolverMovimento(8m, "credito")!.Value);
    }

    [Fact]
    public void FormaAcerto_ObrigatoriaSomenteQuandoHaDiferenca()
    {
        Assert.Equal("-", DevolucaoCalculadora.ResolverFormaAcerto("", 0m));
        Assert.Equal("pix", DevolucaoCalculadora.ResolverFormaAcerto(" PIX ", -10m));
        Assert.Throws<InvalidOperationException>(() => DevolucaoCalculadora.ResolverFormaAcerto("", 10m));
    }

    [Fact]
    public void Requisicao_RecusaPecaRepetidaEQuantidadeInvalida()
    {
        var repeated = new DevolucaoRequest
        {
            SaleNumber = "15044",
            ReturnedItems = [new() { ItemId = "a", Quantity = 1m }, new() { ItemId = "A", Quantity = 1m }]
        };
        var negative = new DevolucaoRequest
        {
            SaleNumber = "15044",
            ReturnedItems = [new() { ItemId = "a", Quantity = -1m }]
        };

        Assert.Throws<InvalidOperationException>(() => DevolucaoCalculadora.ValidarRequisicao(repeated));
        Assert.Throws<InvalidOperationException>(() => DevolucaoCalculadora.ValidarRequisicao(negative));
    }

    [Fact]
    public void LucroReal_DescontaDevolucaoSemContarComoVenda()
    {
        var date = new DateTimeOffset(2026, 12, 23, 12, 0, 0, TimeSpan.Zero);
        var items = new[]
        {
            new RelatorioAB.LucroItemInput("1", date, "CAM", "Camisa", 2m, 63m, 30m, 126m),
            new RelatorioAB.LucroItemInput("1", date, "CAM", "Camisa", -1m, 63m, 30m, -63m, true)
        };

        var row = RelatorioAB.CalcularLucroReal(items).Rows[0];
        Assert.Equal(1, Convert.ToInt32(row["vendas"]));
        Assert.Contains("63,00", row["receitaBruta"].ToString()!);
        Assert.Contains("33,00", row["lucroBruto"].ToString()!);
    }
}

public class ValeRegrasTests
{
    [Theory]
    [InlineData("vt-7k4m9")]
    [InlineData(" VT 7K4M9 ")]
    [InlineData("7k4m9")]
    [InlineData("VT7K4M9")]
    public void Codigo_AceitaFormasComunsDeDigitar(string typed)
        => Assert.Equal("VT-7K4M9", HORUSPDV_API.Services.Vales.ValeRegras.NormalizarCodigo(typed));

    [Theory]
    [InlineData("529.982.247-25", "529.982.247-25")]
    [InlineData("52998224725", "529.982.247-25")]
    [InlineData("529.982.247-24", null)]
    [InlineData("111.111.111-11", null)]
    [InlineData("5299822472", null)]
    [InlineData("", null)]
    public void Cpf_ConfereDigitosEFormata(string typed, string? expected)
        => Assert.Equal(expected, HORUSPDV_API.Services.Vales.ValeRegras.FormatarCpf(typed));

    [Fact]
    public void Status_AceitaOValeNoDiaDaValidade()
    {
        var day = new DateOnly(2027, 6, 23);
        Assert.Equal("ABERTO", HORUSPDV_API.Services.Vales.ValeRegras.ResolverStatus(8m, day, day));
        Assert.Equal("VENCIDO", HORUSPDV_API.Services.Vales.ValeRegras.ResolverStatus(8m, day, day.AddDays(1)));
        Assert.Equal("USADO", HORUSPDV_API.Services.Vales.ValeRegras.ResolverStatus(0m, day, day));
    }

    [Fact]
    public void Vale_SoServeParaDevolverValorENaoMexeNoCaixa()
    {
        Assert.Equal("vale", DevolucaoCalculadora.ResolverFormaAcerto("vale", -63m));
        Assert.Throws<InvalidOperationException>(() => DevolucaoCalculadora.ResolverFormaAcerto("vale", 8m));
        Assert.Null(DevolucaoCalculadora.ResolverMovimento(-63m, "vale"));
    }
}
