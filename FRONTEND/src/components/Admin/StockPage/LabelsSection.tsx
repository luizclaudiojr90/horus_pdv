/**
 * Arquivo: src/components/Admin/StockPage/LabelsSection.tsx
 * Objetivo: monta e imprime etiquetas de produto com código de barras.
 * Entradas esperadas: recebe os produtos cadastrados; a impressão abre em uma janela do navegador.
 */
import { Printer, Search } from "lucide-react";
import { useState } from "react";
import { Toast } from "@/hooks/Dialog";
import type { ProductDto } from "@/services/api/productService";
import { canEncodeCode128, code128Modules, code128Svg } from "@/utils/code128";
import { formatMoneyBr, parseMoneyBr } from "@/utils/inputMasks";

/** Medidas em milímetros. */
const FORMATS = [
  { id: "a4", label: "Folha A4 com 30 etiquetas (70 × 29,7 mm)", width: 70, height: 29.7, page: "A4", columns: 3 },
  { id: "50x30", label: "Rolo 50 × 30 mm", width: 50, height: 30, page: "50mm 30mm", columns: 1 },
  { id: "60x40", label: "Rolo 60 × 40 mm", width: 60, height: 40, page: "60mm 40mm", columns: 1 },
] as const;
type LabelFormat = (typeof FORMATS)[number];

const MAX_LABELS = 1000;
const SIDE_MARGIN = 3;
/** Barra mais fina que isso costuma falhar em impressora e leitor comuns. */
const MIN_BAR_MM = 0.19;

const barWidth = (code: string, format: LabelFormat) =>
  (format.width - SIDE_MARGIN * 2) / code128Modules(code);

function labelProblem(code: string, format: LabelFormat) {
  if (!canEncodeCode128(code)) return "O código tem acento ou símbolo que o leitor não lê.";
  if (barWidth(code, format) < MIN_BAR_MM) return "Código longo demais para este tamanho.";
  return null;
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function buildLabelsHtml(labels: ProductDto[], format: LabelFormat, showPrice: boolean) {
  const cells = labels.map((product) => {
    // Código curto não precisa ocupar a etiqueta inteira: 0,38 mm por módulo já lê bem.
    const width = Math.min(barWidth(product.productCode, format), 0.38) * code128Modules(product.productCode);
    const price = parseMoneyBr(product.productSalePrice?.trim() || product.productUnitPrice || "0");
    return `<div class="label"><div class="name">${escapeHtml(product.productName)}</div>
<div class="bars" style="width:${width.toFixed(2)}mm">${code128Svg(product.productCode)}</div>
<div class="code">${escapeHtml(product.productCode)}</div>
${showPrice && price > 0 ? `<div class="price">R$ ${formatMoneyBr(price)}</div>` : ""}</div>`;
  });
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8" /><title>Etiquetas</title><style>
@page{size:${format.page};margin:0}*{box-sizing:border-box}body{margin:0;color:#000;background:#fff;font-family:Arial,sans-serif}
main{display:grid;grid-template-columns:repeat(${format.columns},${format.width}mm)}
.label{width:${format.width}mm;height:${format.height}mm;padding:2mm ${SIDE_MARGIN}mm;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;break-inside:avoid${format.columns === 1 ? ";break-after:page" : ""}}
.label:last-child{break-after:auto}
.name{font-size:9pt;font-weight:700;line-height:1.1;max-height:2.2em;overflow:hidden}
.bars{flex:1;min-height:8mm;max-height:14mm;margin:1mm 0}.bars svg{display:block;width:100%;height:100%}
.code{font-size:8pt}.price{font-size:11pt;font-weight:700}
</style></head><body><main>${cells.join("")}</main>
<script>window.addEventListener("load",()=>window.print());</script></body></html>`;
}

export default function LabelsSection({ products }: { products: ProductDto[] }) {
  const [search, setSearch] = useState("");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [formatId, setFormatId] = useState<string>("a4");
  const [showPrice, setShowPrice] = useState(true);
  const format = FORMATS.find((item) => item.id === formatId) ?? FORMATS[0];
  const term = search.trim().toLowerCase();
  const visible = products.filter((product) =>
    `${product.productName} ${product.productCode} ${product.productCategory ?? ""}`.toLowerCase().includes(term),
  );
  const selected = products.filter((product) => (quantities[product.id] ?? 0) > 0);
  const total = selected.reduce((sum, product) => sum + quantities[product.id], 0);

  const fillFromStock = () =>
    setQuantities((current) => ({
      ...current,
      ...Object.fromEntries(
        visible
          .filter((product) => !labelProblem(product.productCode, format))
          .map((product) => [
            product.id,
            Math.max(0, Math.floor(Number(String(product.productQnt || "0").replace(",", ".")) || 0)),
          ]),
      ),
    }));

  const print = () => {
    const invalid = selected.find((product) => labelProblem(product.productCode, format));
    if (invalid) {
      Toast.error(`${invalid.productName}: ${labelProblem(invalid.productCode, format)}`);
      return;
    }
    if (total > MAX_LABELS) {
      Toast.error(`Imprima no máximo ${MAX_LABELS} etiquetas por vez.`);
      return;
    }
    const popup = window.open("", "_blank", "width=900,height=700");
    if (!popup) {
      Toast.error("O navegador bloqueou a janela de impressão. Libere os pop-ups e tente de novo.");
      return;
    }
    const labels = selected.flatMap((product) => Array.from({ length: quantities[product.id] }, () => product));
    popup.document.open();
    popup.document.write(buildLabelsHtml(labels, format, showPrice));
    popup.document.close();
  };

  return (
    <section className="card overflow-hidden">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-end gap-4">
          <label className="block min-w-[260px] flex-1">
            <span className="mb-1.5 block text-sm font-medium text-text-secondary">Tamanho da etiqueta</span>
            <select value={formatId} onChange={(event) => setFormatId(event.target.value)} className="input-field w-full">
              {FORMATS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex h-11 items-center gap-2 text-sm text-text-secondary">
            <input type="checkbox" checked={showPrice} onChange={(event) => setShowPrice(event.target.checked)} />
            Mostrar preço
          </label>
          <button
            type="button"
            onClick={print}
            disabled={total === 0}
            className="btn-primary inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Printer size={16} />
            {total === 0 ? "Imprimir etiquetas" : `Imprimir ${total} etiqueta${total === 1 ? "" : "s"}`}
          </button>
        </div>
        <p className="text-sm text-text-secondary">
          Na janela de impressão, use escala 100% e margens “Nenhuma”. Imprima uma etiqueta e teste no leitor antes do lote.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative block min-w-[240px] flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Buscar produto para etiquetar"
              className="input-field w-full pl-9"
              placeholder="Nome, código ou categoria"
            />
          </label>
          <button type="button" onClick={fillFromStock} className="btn-outline-secondary">
            Uma por peça em estoque
          </button>
          <button type="button" onClick={() => setQuantities({})} className="btn-outline-secondary">
            Limpar
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-bg-primary text-left text-text-secondary">
            <tr>
              <th className="px-4 py-3">Produto</th>
              <th className="px-4 py-3">Código</th>
              <th className="px-4 py-3 text-right">Em estoque</th>
              <th className="px-4 py-3 text-right">Etiquetas</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((product) => {
              const problem = labelProblem(product.productCode, format);
              return (
                <tr key={product.id} className="border-t border-border-primary">
                  <td className="px-4 py-2 font-medium text-text-primary">{product.productName}</td>
                  <td className="px-4 py-2">
                    {product.productCode}
                    {problem ? <span className="block text-xs text-primary">{problem}</span> : null}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{product.productQnt}</td>
                  <td className="px-4 py-2 text-right">
                    <input
                      type="number"
                      min={0}
                      max={MAX_LABELS}
                      disabled={Boolean(problem)}
                      aria-label={`Etiquetas de ${product.productName}`}
                      value={quantities[product.id] || ""}
                      onChange={(event) =>
                        setQuantities((current) => ({
                          ...current,
                          [product.id]: Math.min(MAX_LABELS, Math.max(0, Math.floor(Number(event.target.value) || 0))),
                        }))
                      }
                      className="input-field w-24 text-right tabular-nums disabled:opacity-50"
                    />
                  </td>
                </tr>
              );
            })}
            {visible.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-text-secondary">
                  Nenhum produto para mostrar.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
