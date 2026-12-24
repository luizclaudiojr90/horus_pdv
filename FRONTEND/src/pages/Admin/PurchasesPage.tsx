/**
 * Arquivo: src/pages/Admin/PurchasesPage.tsx
 * Objetivo: lista as entradas de pedido, permite lançar uma nova e cancelar um lançamento errado.
 * Entradas esperadas: não recebe props; usa a API de entradas de pedido.
 */
import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import { Fragment, useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/Admin/PageHeader";
import StockEntryFormModal from "@/components/Admin/PurchasesPage/StockEntryFormModal";
import LoadingButton from "@/components/Loading/LoadingButton";
import TablePagination from "@/components/Pagination/TablePagination";
import { Toast, useStatusDialog } from "@/hooks/Dialog";
import useInputMasks from "@/hooks/InputMasks/useInputMasks";
import PageLayout from "@/layout/PageLayout";
import { stockEntryService, type StockEntryDto } from "@/services/api/stockEntryService";
import { computeLineTotal, formatQuantityPtBr } from "@/utils/scaleBarcode";

function formatDate(value: string) {
  const [date, time] = value.split(" ");
  const formatted = date.split("-").reverse().join("/");
  return time ? `${formatted} ${time.slice(0, 5)}` : formatted;
}

export default function PurchasesPage() {
  const { formatMoneyBr } = useInputMasks();
  const statusDialog = useStatusDialog();
  const [entries, setEntries] = useState<StockEntryDto[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [formOpen, setFormOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const load = useCallback(
    () =>
      stockEntryService
        .list()
        .then((items) => {
          setEntries(items);
          setStatus("ready");
        })
        .catch(() => setStatus("error")),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const cancelEntry = async (entry: StockEntryDto) => {
    const pieces = entry.items.reduce((sum, item) => sum + item.quantity, 0);
    const confirmed = await statusDialog.confirm(
      `Cancelar esta entrada? ${formatQuantityPtBr(pieces)} peça(s) sairão do estoque. O registro continua na lista como cancelado.`,
      { confirmLabel: "Cancelar entrada", cancelLabel: "Voltar" },
    );
    if (!confirmed) return;
    setCancellingId(entry.id);
    try {
      Toast.success(await stockEntryService.cancel(entry.id));
      await load();
    } catch (error) {
      Toast.error(error instanceof Error ? error.message : "Erro ao cancelar a entrada.");
    } finally {
      setCancellingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(entries.length / itemsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const visible = entries.slice((safePage - 1) * itemsPerPage, safePage * itemsPerPage);

  return (
    <PageLayout className="space-y-4 py-4 md:space-y-6 md:py-6 lg:py-8">
      <PageHeader
        title="Compras e Reposição"
        description="Lance o que chegou de cada pedido. As quantidades são somadas ao estoque."
        action={
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="btn-primary inline-flex items-center gap-2"
          >
            <Plus size={16} />
            Nova entrada de pedido
          </button>
        }
      />

      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-bg-primary text-left text-text-secondary">
              <tr>
                <th className="px-4 py-3">Chegada</th>
                <th className="px-4 py-3">Fornecedor</th>
                <th className="px-4 py-3">Pedido/nota</th>
                <th className="px-4 py-3 text-right">Peças</th>
                <th className="px-4 py-3 text-right">Custo</th>
                <th className="px-4 py-3">Situação</th>
                <th className="px-4 py-3">
                  <span className="sr-only">Detalhes</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((entry) => {
                const open = openId === entry.id;
                const pieces = entry.items.reduce((sum, item) => sum + item.quantity, 0);
                const cost = entry.items.reduce(
                  (sum, item) => sum + computeLineTotal(item.unitCost ?? 0, item.quantity),
                  0,
                );
                return (
                  <Fragment key={entry.id}>
                    <tr className="border-t border-border-primary">
                      <td className="px-4 py-3 font-medium text-text-primary">
                        {formatDate(entry.receivedAt)}
                      </td>
                      <td className="px-4 py-3">{entry.supplier || "-"}</td>
                      <td className="px-4 py-3">{entry.orderNumber || "-"}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatQuantityPtBr(pieces)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {cost > 0 ? `R$ ${formatMoneyBr(cost)}` : "-"}
                      </td>
                      <td className="px-4 py-3">
                        {entry.cancelledAt ? (
                          <span className="font-medium text-red-600">Cancelada</span>
                        ) : (
                          <span className="font-medium text-emerald-700">No estoque</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setOpenId(open ? null : entry.id)}
                          aria-expanded={open}
                          className="btn-outline-secondary inline-flex items-center gap-1"
                        >
                          {open ? "Fechar" : "Ver peças"}
                          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                      </td>
                    </tr>
                    {open ? (
                      <tr className="bg-bg-primary/50">
                        <td colSpan={7} className="px-4 py-4">
                          <table className="w-full text-sm">
                            <thead className="text-left text-xs text-text-secondary">
                              <tr>
                                <th className="py-1 pr-3">Peça</th>
                                <th className="py-1 pr-3 text-right">Chegaram</th>
                                <th className="py-1 pr-3 text-right">Estoque na hora</th>
                                <th className="py-1 text-right">Custo unitário</th>
                              </tr>
                            </thead>
                            <tbody>
                              {entry.items.map((item) => (
                                <tr key={item.productId} className="border-t border-border-primary">
                                  <td className="py-1.5 pr-3">
                                    {item.productName}{" "}
                                    <span className="text-xs text-text-secondary">{item.productCode}</span>
                                  </td>
                                  <td className="py-1.5 pr-3 text-right font-semibold tabular-nums">
                                    +{formatQuantityPtBr(item.quantity)}
                                  </td>
                                  <td className="py-1.5 pr-3 text-right tabular-nums">
                                    {formatQuantityPtBr(item.stockBefore)} → {formatQuantityPtBr(item.stockAfter)}
                                  </td>
                                  <td className="py-1.5 text-right tabular-nums">
                                    {item.unitCost ? `R$ ${formatMoneyBr(item.unitCost)}` : "-"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {entry.notes ? <p className="mt-3 text-text-secondary">Obs.: {entry.notes}</p> : null}
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                            <p className="text-xs text-text-secondary">
                              Lançada por {entry.userName} em {formatDate(entry.createdAt)}
                              {entry.cancelledAt
                                ? ` · Cancelada por ${entry.cancelledBy} em ${formatDate(entry.cancelledAt)}`
                                : ""}
                            </p>
                            {entry.cancelledAt ? null : (
                              <LoadingButton
                                type="button"
                                onClick={() => cancelEntry(entry)}
                                isLoading={cancellingId === entry.id}
                                loadingLabel="Cancelando..."
                                className="btn-cancel inline-flex items-center gap-2"
                              >
                                Cancelar entrada
                              </LoadingButton>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-text-secondary">
                    {status === "loading"
                      ? "Carregando..."
                      : status === "error"
                        ? "Não foi possível carregar as entradas. É preciso ser administrador ou gerente."
                        : "Nenhuma entrada registrada."}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-4">
          <TablePagination
            totalItems={entries.length}
            currentPage={safePage}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={(value) => {
              setItemsPerPage(value);
              setCurrentPage(1);
            }}
          />
        </div>
      </section>

      {formOpen ? (
        <StockEntryFormModal
          onClose={() => setFormOpen(false)}
          onRegistered={() => {
            setFormOpen(false);
            void load();
          }}
        />
      ) : null}
      {statusDialog.Dialog}
    </PageLayout>
  );
}
