/**
 * Arquivo: src/pages/Admin/ReturnsPage.tsx
 * Objetivo: lista trocas e devoluções e abre o registro a partir da venda original.
 * Entradas esperadas: não recebe props; carrega os registros da API.
 */
import { Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/Admin/PageHeader";
import ReturnFormModal from "@/components/Admin/ReturnFormModal";
import VoucherModal from "@/components/Admin/VoucherModal";
import VouchersTable from "@/components/Admin/VouchersTable";
import TablePagination from "@/components/Pagination/TablePagination";
import PageLayout from "@/layout/PageLayout";
import { returnService, type ReturnRecordDto } from "@/services/api/returnService";
import { voucherService, type VoucherDto } from "@/services/api/voucherService";
import { formatMoneyBr } from "@/utils/inputMasks";

const METHOD_LABEL: Record<string, string> = {
  dinheiro: "Dinheiro",
  pix: "PIX",
  debito: "Cartão Débito",
  credito: "Cartão Crédito",
  vale: "Vale-troca",
};

function describeItems(record: ReturnRecordDto, direction: "ENTRADA" | "SAIDA") {
  return (
    record.items
      .filter((item) => item.direction === direction)
      .map(
        (item) =>
          `${item.quantity}x ${item.productName}${
            direction === "ENTRADA" && !item.returnToStock ? " (não voltou ao estoque)" : ""
          }`,
      )
      .join(", ") || "-"
  );
}

function describeSettlement(record: ReturnRecordDto) {
  if (record.difference === 0) return "Sem diferença";
  const value = `R$ ${formatMoneyBr(Math.abs(record.difference))}`;
  const method = METHOD_LABEL[record.settlementMethod] ?? record.settlementMethod;
  return `${record.difference > 0 ? "Cliente pagou" : "Devolvido"} ${value} · ${method}`;
}

export default function ReturnsPage() {
  const [records, setRecords] = useState<ReturnRecordDto[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [vouchers, setVouchers] = useState<VoucherDto[]>([]);
  const [openVoucher, setOpenVoucher] = useState<VoucherDto | null>(null);
  const [view, setView] = useState<"returns" | "vouchers">("returns");
  const [formOpen, setFormOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const load = useCallback(
    () =>
      Promise.all([returnService.list(), voucherService.list()])
        .then(([data, voucherData]) => {
          setRecords(data);
          setVouchers(voucherData);
          setStatus("ready");
        })
        .catch(() => setStatus("error")),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const safePage = Math.min(currentPage, Math.max(1, Math.ceil(records.length / itemsPerPage)));
  const visible = useMemo(
    () => records.slice((safePage - 1) * itemsPerPage, safePage * itemsPerPage),
    [itemsPerPage, records, safePage],
  );

  return (
    <PageLayout className="space-y-4 py-4 md:space-y-6 md:py-6 lg:py-8">
      <PageHeader
        title="Trocas e Devoluções"
        description="Registre a partir da venda original. O estoque e o caixa são ajustados automaticamente."
        action={
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="btn-primary inline-flex items-center gap-2"
          >
            <Plus size={16} />
            Nova troca ou devolução
          </button>
        }
      />

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["returns", "Trocas e devoluções"],
            ["vouchers", `Vales em aberto (${vouchers.filter((item) => item.status === "ABERTO").length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => setView(key)}
            className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${
              view === key
                ? "border-accent bg-accent text-text-light"
                : "border-border-secondary bg-bg-light text-text-primary hover:bg-hover-light"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {view === "vouchers" ? <VouchersTable vouchers={vouchers} onOpen={setOpenVoucher} /> : null}

      <section className={`card overflow-hidden ${view === "returns" ? "" : "hidden"}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-bg-primary text-left text-text-secondary">
              <tr>
                <th className="px-4 py-3">Data</th>
                <th className="px-4 py-3">Venda</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3">Voltou</th>
                <th className="px-4 py-3">Levou</th>
                <th className="px-4 py-3">Acerto</th>
                <th className="px-4 py-3">Motivo</th>
                <th className="px-4 py-3">Usuário</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((record) => (
                <tr key={record.id} className="border-t border-border-primary align-top">
                  <td className="px-4 py-3">{record.createdAt}</td>
                  <td className="px-4 py-3 font-semibold text-text-primary">{record.saleNumber}</td>
                  <td className="px-4 py-3">{record.type === "TROCA" ? "Troca" : "Devolução"}</td>
                  <td className="px-4 py-3">{describeItems(record, "ENTRADA")}</td>
                  <td className="px-4 py-3">{describeItems(record, "SAIDA")}</td>
                  <td className="px-4 py-3 font-medium text-text-primary">{describeSettlement(record)}</td>
                  <td className="px-4 py-3">{record.reason || "-"}</td>
                  <td className="px-4 py-3">{record.userName}</td>
                </tr>
              ))}
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-text-secondary">
                    {status === "loading"
                      ? "Carregando..."
                      : status === "error"
                        ? "Não foi possível carregar as trocas e devoluções."
                        : "Nenhuma troca ou devolução registrada."}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-4">
          <TablePagination
            totalItems={records.length}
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
        <ReturnFormModal
          onClose={() => setFormOpen(false)}
          onRegistered={(voucher) => {
            setFormOpen(false);
            setOpenVoucher(voucher);
            void load();
          }}
        />
      ) : null}
      {openVoucher ? (
        <VoucherModal
          voucher={openVoucher}
          onClose={() => setOpenVoucher(null)}
          onExtended={() => {
            setOpenVoucher(null);
            void load();
          }}
        />
      ) : null}
    </PageLayout>
  );
}
