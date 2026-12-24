/**
 * Arquivo: src/components/Admin/StockPage/StockCountSection.tsx
 * Objetivo: conduz a contagem de estoque: iniciar, lançar quantidades, conferir diferenças e aprovar.
 * Entradas esperadas: recebe os produtos cadastrados e o aviso de que o estoque mudou.
 */
import { ClipboardCheck, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import LoadingButton from "@/components/Loading/LoadingButton";
import { Toast, useStatusDialog } from "@/hooks/Dialog";
import type { ProductDto } from "@/services/api/productService";
import {
  stockCountService,
  type StockCountDto,
  type StockCountItemDto,
  type StockCountResult,
} from "@/services/api/stockCountService";
import { canOverrideFixedPrice, getStoredUserRole } from "@/utils/roles";
import { formatQuantityPtBr } from "@/utils/scaleBarcode";

type StockCountSectionProps = {
  products: ProductDto[];
  onStockChanged: () => void;
};

const STATUS_LABEL = { ABERTA: "Aberta", APROVADA: "Aprovada", DESCARTADA: "Descartada" };

export default function StockCountSection({ products, onStockChanged }: StockCountSectionProps) {
  const statusDialog = useStatusDialog();
  const [counts, setCounts] = useState<StockCountDto[] | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const canApprove = canOverrideFixedPrice(getStoredUserRole());

  const run = useCallback(async (action: () => Promise<StockCountResult>, notify = true) => {
    setBusy(true);
    try {
      const result = await action();
      setCounts(result.counts);
      if (notify) Toast.success(result.message);
      return true;
    } catch (error) {
      Toast.error(error instanceof Error ? error.message : "Erro na contagem de estoque.");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    stockCountService
      .list()
      .then((result) => setCounts(result.counts))
      .catch(() => {
        setCounts([]);
        Toast.error("Não foi possível carregar as contagens.");
      });
  }, []);

  if (!counts) return <p className="py-8 text-center text-text-secondary">Carregando...</p>;
  const open = counts.find((count) => count.status === "ABERTA");
  const finished = counts.filter((count) => count.status !== "ABERTA");

  const approve = async (count: StockCountDto) => {
    const changed = count.items.filter((item) => item.difference !== 0).length;
    const confirmed = await statusDialog.confirm(
      changed > 0
        ? `Aprovar a contagem? O estoque de ${changed} produto(s) será ajustado. Produtos não contados ficam como estão.`
        : "Aprovar a contagem? Nenhuma diferença foi encontrada nos produtos contados.",
      { confirmLabel: "Aprovar", cancelLabel: "Voltar", confirmIntent: "success" },
    );
    if (confirmed && (await run(() => stockCountService.approve(count.id)))) onStockChanged();
  };

  const discard = async (count: StockCountDto) => {
    const confirmed = await statusDialog.confirm("Descartar esta contagem? O estoque não será alterado.", {
      confirmLabel: "Descartar",
      cancelLabel: "Voltar",
    });
    if (confirmed) await run(() => stockCountService.discard(count.id));
  };

  return (
    <div className="space-y-4">
      {open ? (
        <OpenCount
          key={open.id}
          count={open}
          products={products}
          busy={busy}
          canApprove={canApprove}
          onCount={(productId, counted) =>
            run(() => stockCountService.count(open.id, productId, counted), false)
          }
          onApprove={() => void approve(open)}
          onDiscard={() => void discard(open)}
        />
      ) : (
        <form
          className="card flex flex-wrap items-end gap-3 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => stockCountService.create(title)).then((ok) => ok && setTitle(""));
          }}
        >
          <label className="block min-w-[240px] flex-1">
            <span className="mb-1.5 block text-sm font-medium text-text-secondary">
              Nome da contagem (opcional)
            </span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={120}
              className="input-field w-full"
              placeholder="Ex.: Uniformes de janeiro"
            />
          </label>
          <LoadingButton type="submit" isLoading={busy} className="btn-primary inline-flex items-center gap-2">
            <ClipboardCheck size={16} />
            Começar contagem
          </LoadingButton>
        </form>
      )}

      {finished.length > 0 ? (
        <section className="card overflow-hidden">
          <h3 className="px-4 py-3 font-semibold text-text-primary">Contagens anteriores</h3>
          <ul>
            {finished.map((count) => (
              <li key={count.id} className="border-t border-border-primary">
                <details>
                  <summary className="cursor-pointer px-4 py-3 text-sm">
                    <strong className="text-text-primary">{count.title}</strong>{" "}
                    <span className="text-text-secondary">
                      · {STATUS_LABEL[count.status]} por {count.finishedBy} em {count.finishedAt} ·{" "}
                      {count.items.length} contado(s), {count.items.filter((item) => item.difference !== 0).length}{" "}
                      com diferença
                    </span>
                  </summary>
                  <DifferenceList items={count.items} />
                </details>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {statusDialog.Dialog}
    </div>
  );
}

function OpenCount({
  count,
  products,
  busy,
  canApprove,
  onCount,
  onApprove,
  onDiscard,
}: {
  count: StockCountDto;
  products: ProductDto[];
  busy: boolean;
  canApprove: boolean;
  onCount: (productId: string, counted: number | null) => Promise<boolean>;
  onApprove: () => void;
  onDiscard: () => void;
}) {
  const [search, setSearch] = useState("");
  const [onlyPending, setOnlyPending] = useState(false);
  const counted = useMemo(() => new Map(count.items.map((item) => [item.productId, item])), [count.items]);
  const term = search.trim().toLowerCase();
  const visible = products.filter(
    (product) =>
      `${product.productName} ${product.productCode} ${product.productCategory ?? ""}`.toLowerCase().includes(term) &&
      !(onlyPending && counted.has(product.id)),
  );

  return (
    <section className="card overflow-hidden">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-text-primary">{count.title}</h3>
            <p className="text-sm text-text-secondary">
              Aberta por {count.createdBy} em {count.createdAt} · {count.items.length} de {products.length} contados
            </p>
          </div>
          {canApprove ? (
            <div className="flex gap-2">
              <button type="button" onClick={onDiscard} disabled={busy} className="btn-outline-secondary">
                Descartar
              </button>
              <LoadingButton
                type="button"
                onClick={onApprove}
                isLoading={busy}
                disabled={count.items.length === 0}
                className="btn-success"
              >
                Aprovar e ajustar
              </LoadingButton>
            </div>
          ) : (
            <p className="text-sm text-text-secondary">Um gerente ou administrador precisa aprovar.</p>
          )}
        </div>
        <p className="text-sm text-text-secondary">
          Digite quantas peças você encontrou. Cada quantidade é gravada ao sair do campo, e a diferença aparece depois.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <label className="relative block min-w-[240px] flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Buscar produto para contar"
              className="input-field w-full pl-9"
              placeholder="Nome, código ou categoria"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-text-secondary">
            <input
              type="checkbox"
              checked={onlyPending}
              onChange={(event) => setOnlyPending(event.target.checked)}
            />
            Só os que faltam contar
          </label>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-bg-primary text-left text-text-secondary">
            <tr>
              <th className="px-4 py-3">Produto</th>
              <th className="px-4 py-3">Contei</th>
              <th className="px-4 py-3 text-right">No sistema</th>
              <th className="px-4 py-3 text-right">Diferença</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((product) => (
              <CountRow key={product.id} product={product} item={counted.get(product.id)} onCount={onCount} />
            ))}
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

function CountRow({
  product,
  item,
  onCount,
}: {
  product: ProductDto;
  item?: StockCountItemDto;
  onCount: (productId: string, counted: number | null) => Promise<boolean>;
}) {
  const saved = item ? String(item.counted).replace(".", ",") : "";
  const [value, setValue] = useState(saved);

  const save = async () => {
    if (value.trim() === saved) return;
    const parsed = value.trim() === "" ? null : Number(value.replace(",", "."));
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) {
      Toast.error("Quantidade inválida.");
      setValue(saved);
      return;
    }
    if (!(await onCount(product.id, parsed))) setValue(saved);
  };

  return (
    <tr className="border-t border-border-primary">
      <td className="px-4 py-2">
        <span className="block font-medium text-text-primary">{product.productName}</span>
        <span className="block text-xs text-text-secondary">{product.productCode}</span>
      </td>
      <td className="px-4 py-2">
        <input
          value={value}
          inputMode="decimal"
          aria-label={`Quantidade contada de ${product.productName}`}
          onChange={(event) => setValue(event.target.value.replace(/[^\d,.]/g, ""))}
          onBlur={() => void save()}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          className="input-field w-24 text-right tabular-nums"
        />
      </td>
      <td className="px-4 py-2 text-right tabular-nums">{item ? formatQuantityPtBr(item.systemStock) : "-"}</td>
      <td className="px-4 py-2 text-right">{item ? <Difference value={item.difference} /> : "-"}</td>
    </tr>
  );
}

function Difference({ value }: { value: number }) {
  if (value === 0) return <span className="font-semibold text-success">Certo</span>;
  return (
    <span className="font-semibold tabular-nums text-primary">
      {value > 0 ? `Sobram ${formatQuantityPtBr(value)}` : `Faltam ${formatQuantityPtBr(-value)}`}
    </span>
  );
}

function DifferenceList({ items }: { items: StockCountItemDto[] }) {
  const changed = items.filter((item) => item.difference !== 0);
  if (changed.length === 0) {
    return <p className="px-4 pb-4 text-sm text-text-secondary">Nenhuma diferença encontrada.</p>;
  }
  return (
    <ul className="space-y-1 px-4 pb-4 text-sm">
      {changed.map((item) => (
        <li key={item.productId} className="flex justify-between gap-3">
          <span>
            {item.productName}: contados {formatQuantityPtBr(item.counted)}, sistema{" "}
            {formatQuantityPtBr(item.systemStock)}
          </span>
          <Difference value={item.difference} />
        </li>
      ))}
    </ul>
  );
}
