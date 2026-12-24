/**
 * Arquivo: src/components/Admin/PurchasesPage/StockEntryFormModal.tsx
 * Objetivo: formulário de entrada de pedido: a pessoa digita só o que chegou e vê o novo estoque de cada peça.
 * Entradas esperadas: callbacks de fechamento e de entrada registrada; produtos e fornecedores vêm da API.
 */
import { PackagePlus, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import LoadingButton from "@/components/Loading/LoadingButton";
import { Toast } from "@/hooks/Dialog";
import useInputMasks from "@/hooks/InputMasks/useInputMasks";
import { productService, type ProductDto } from "@/services/api/productService";
import { stockEntryService } from "@/services/api/stockEntryService";
import { supplierService } from "@/services/api/supplierService";
import { formatQuantityPtBr } from "@/utils/scaleBarcode";

type Line = { quantity: string; cost: string };

const EMPTY_LINE: Line = { quantity: "", cost: "" };
const SIZE_ORDER = ["PP", "P", "M", "G", "GG", "XG"];

function splitSize(name: string): [string, number] {
  const match = /^(.*\S)\s+(\S+)$/.exec(name.trim());
  if (!match) return [name, -1];
  const size = match[2].toUpperCase();
  if (/^\d+$/.test(size)) return [match[1], Number(size)];
  const position = SIZE_ORDER.indexOf(size);
  return position >= 0 ? [match[1], 1000 + position] : [name, -1];
}

/** Ordena por peça e depois por tamanho: 2, 4, 6... 14, PP, P, M, G, GG, XG. */
function compareBySize(a: ProductDto, b: ProductDto) {
  const [baseA, sizeA] = splitSize(a.productName);
  const [baseB, sizeB] = splitSize(b.productName);
  return baseA.localeCompare(baseB, "pt-BR") || sizeA - sizeB;
}

function todayIso() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export default function StockEntryFormModal({
  onClose,
  onRegistered,
}: {
  onClose: () => void;
  onRegistered: () => void;
}) {
  const { maskMoneyBr, parseMoneyBr, formatMoneyBr, sanitizeDecimalInput, sanitizeIntegerInput } =
    useInputMasks();
  const [requestId] = useState(() => crypto.randomUUID());
  const [products, setProducts] = useState<ProductDto[] | null>(null);
  const [suppliers, setSuppliers] = useState<string[]>([]);
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [supplier, setSupplier] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [receivedAt, setReceivedAt] = useState(todayIso);
  const [notes, setNotes] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [onlyFilled, setOnlyFilled] = useState(false);
  const [bulkCost, setBulkCost] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    productService
      .list()
      .then((items) => setProducts([...items].sort(compareBySize)))
      .catch(() => {
        setProducts([]);
        Toast.error("Não foi possível carregar os produtos.");
      });
    supplierService
      .list()
      .then((items) =>
        setSuppliers(items.map((item) => item.fantasyName || item.companyName).filter(Boolean)),
      )
      .catch(() => setSuppliers([]));
  }, []);

  const categories = useMemo(
    () =>
      [...new Set((products ?? []).map((item) => item.productCategory?.trim() ?? ""))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "pt-BR")),
    [products],
  );

  const quantityOf = (id: string) => Number(lines[id]?.quantity || 0);

  const visible = (products ?? []).filter((item) => {
    if (onlyFilled && quantityOf(item.id) <= 0) return false;
    if (category && item.productCategory?.trim() !== category) return false;
    const term = search.trim().toLowerCase();
    return (
      !term ||
      item.productName.toLowerCase().includes(term) ||
      item.productCode.toLowerCase().includes(term)
    );
  });

  const filled = (products ?? []).filter((item) => quantityOf(item.id) > 0);
  const totalPieces = filled.reduce((sum, item) => sum + quantityOf(item.id), 0);
  const totalCost = filled.reduce(
    (sum, item) => sum + quantityOf(item.id) * parseMoneyBr(lines[item.id]?.cost ?? ""),
    0,
  );
  const withoutCost = filled.filter((item) => parseMoneyBr(lines[item.id]?.cost ?? "") <= 0).length;

  const setLine = (id: string, patch: Partial<Line>) =>
    setLines((current) => ({ ...current, [id]: { ...EMPTY_LINE, ...current[id], ...patch } }));

  const applyBulkCost = () => {
    if (parseMoneyBr(bulkCost) <= 0) return;
    setLines((current) => {
      const next = { ...current };
      visible.forEach((item) => {
        next[item.id] = { ...EMPTY_LINE, ...next[item.id], cost: bulkCost };
      });
      return next;
    });
  };

  const submit = async () => {
    setSaving(true);
    try {
      const message = await stockEntryService.create({
        requestId,
        supplier,
        orderNumber,
        receivedAt,
        notes,
        items: filled.map((item) => {
          const cost = parseMoneyBr(lines[item.id]?.cost ?? "");
          return {
            productId: item.id,
            quantity: quantityOf(item.id),
            unitCost: cost > 0 ? cost : null,
          };
        }),
      });
      Toast.success(message);
      onRegistered();
    } catch (error) {
      Toast.error(error instanceof Error ? error.message : "Erro ao registrar a entrada.");
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-layer-dialog flex items-end bg-black/55 px-3 backdrop-blur-sm md:items-center md:justify-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-entry-title"
        className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border border-border-primary bg-bg-light shadow-2xl md:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-border-primary px-4 py-3">
          <div>
            <h2 id="stock-entry-title" className="text-base font-semibold text-text-primary">
              Entrada de pedido
            </h2>
            <p className="text-xs text-text-secondary">
              Digite só o que chegou. O sistema soma ao estoque atual.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg p-2 text-text-secondary transition hover:bg-hover-light hover:text-text-primary"
            aria-label="Fechar entrada de pedido"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm font-medium text-text-primary">
              Fornecedor
              <input
                value={supplier}
                onChange={(event) => setSupplier(event.target.value)}
                list="stock-entry-suppliers"
                maxLength={180}
                className="input-field mt-1 w-full"
                placeholder="Opcional"
              />
              <datalist id="stock-entry-suppliers">
                {suppliers.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>
            <label className="block text-sm font-medium text-text-primary">
              Nº do pedido ou nota
              <input
                value={orderNumber}
                onChange={(event) => setOrderNumber(event.target.value)}
                maxLength={60}
                className="input-field mt-1 w-full"
                placeholder="Opcional"
              />
            </label>
            <label className="block text-sm font-medium text-text-primary">
              Data de chegada
              <input
                type="date"
                value={receivedAt}
                max={todayIso()}
                onChange={(event) => setReceivedAt(event.target.value)}
                className="input-field mt-1 w-full"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="relative min-w-52 flex-1">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary"
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="input-field w-full pl-9"
                placeholder="Busque a peça, ex.: camisa azul"
                aria-label="Buscar peça"
              />
            </label>
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="input-field"
              aria-label="Categoria"
            >
              <option value="">Todas as categorias</option>
              {categories.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm text-text-primary">
              <input
                type="checkbox"
                checked={onlyFilled}
                onChange={(event) => setOnlyFilled(event.target.checked)}
              />
              Só as preenchidas
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm text-text-secondary">
            <label className="flex items-center gap-2">
              Mesmo custo para as {visible.length} peças da lista: R$
              <input
                value={bulkCost}
                onChange={(event) => setBulkCost(maskMoneyBr(event.target.value))}
                inputMode="numeric"
                className="input-field w-28"
                placeholder="0,00"
              />
            </label>
            <button type="button" onClick={applyBulkCost} className="btn-outline-secondary">
              Aplicar
            </button>
          </div>

          <div className="max-h-[38vh] min-h-48 overflow-auto rounded-xl border border-border-primary">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="sticky top-0 z-10 bg-bg-primary text-left text-text-secondary">
                <tr>
                  <th className="px-3 py-2">Peça</th>
                  <th className="px-3 py-2 text-right">Tem hoje</th>
                  <th className="px-3 py-2">Chegaram</th>
                  <th className="px-3 py-2">Custo unitário (R$)</th>
                  <th className="px-3 py-2 text-right">Vai ficar</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => {
                  const line = lines[item.id] ?? EMPTY_LINE;
                  const arrived = quantityOf(item.id);
                  const stock = Number(item.productQnt) || 0;
                  return (
                    <tr key={item.id} className="border-t border-border-primary">
                      <td className="px-3 py-2">
                        <span className="block font-medium text-text-primary">{item.productName}</span>
                        <span className="block text-xs text-text-secondary">{item.productCode}</span>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatQuantityPtBr(stock)}</td>
                      <td className="px-3 py-2">
                        <input
                          value={line.quantity}
                          onChange={(event) =>
                            setLine(item.id, {
                              quantity:
                                item.unitType === "KG"
                                  ? sanitizeDecimalInput(event.target.value, 3)
                                  : sanitizeIntegerInput(event.target.value).slice(0, 6),
                            })
                          }
                          inputMode={item.unitType === "KG" ? "decimal" : "numeric"}
                          className="input-field w-24"
                          placeholder="0"
                          aria-label={`Quantidade que chegou de ${item.productName}`}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          value={line.cost}
                          onChange={(event) =>
                            setLine(item.id, { cost: maskMoneyBr(event.target.value) })
                          }
                          inputMode="numeric"
                          className="input-field w-28"
                          placeholder="Opcional"
                          aria-label={`Custo unitário de ${item.productName}`}
                        />
                      </td>
                      <td
                        className={`px-3 py-2 text-right tabular-nums ${arrived > 0 ? "font-bold text-text-primary" : "text-text-secondary"}`}
                      >
                        {formatQuantityPtBr(stock + arrived)}
                      </td>
                    </tr>
                  );
                })}
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-text-secondary">
                      {products === null ? "Carregando..." : "Nenhuma peça encontrada."}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <label className="block text-sm font-medium text-text-primary">
            Observação
            <input
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={500}
              className="input-field mt-1 w-full"
              placeholder="Opcional"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-primary px-4 py-3">
          <p className="text-sm text-text-secondary" aria-live="polite">
            <strong className="text-text-primary">{formatQuantityPtBr(totalPieces)} peça(s)</strong> em{" "}
            {filled.length} item(ns) · Custo R$ {formatMoneyBr(totalCost)}
            {withoutCost > 0 && totalCost > 0 ? ` (${withoutCost} sem custo)` : ""}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="btn-outline-secondary">
              Voltar
            </button>
            <LoadingButton
              type="button"
              onClick={submit}
              isLoading={saving}
              loadingLabel="Registrando..."
              disabled={filled.length === 0 || !receivedAt}
              className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
            >
              <PackagePlus size={16} />
              Registrar entrada
            </LoadingButton>
          </div>
        </div>
      </div>
    </div>
  );
}
