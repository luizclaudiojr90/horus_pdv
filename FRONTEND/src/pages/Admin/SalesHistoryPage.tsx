/**
 * Arquivo: src/pages/Admin/SalesHistoryPage.tsx
 * Objetivo: exibe histórico de vendas com busca local e ação de impressão por registro.
 * Entradas esperadas: não recebe props; processa filtro textual e renderiza dados vindos da API.
 */

import { Ban, FileText, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import CancelSaleModal from "@/components/Admin/CancelSaleModal";
import PageHeader from "@/components/Admin/PageHeader";
import ReceiptPreviewModal, { type SaleReceipt } from "@/components/Admin/ReceiptPreviewModal";
import RowActionsMenu from "@/components/Admin/RowActionsMenu";
import TablePagination from "@/components/Pagination/TablePagination";
import { showSalesPage } from "@/domain/navigation/events";
import { Toast } from "@/hooks/Dialog";
import useInputMasks from "@/hooks/InputMasks/useInputMasks";
import PageLayout from "@/layout/PageLayout";
import { companyService, type CompanyDto } from "@/services/api/companyService";
import {
  salesHistoryService,
  type CancelSaleResult,
  type SaleHistoryDto,
} from "@/services/api/salesHistoryService";
import { getStoredAuthUser } from "@/utils/authStorage";
import { saveRedoSale } from "@/utils/redoSale";

type SaleHistoryRow = SaleHistoryDto;

const PAYMENT_LABEL: Record<string, string> = {
  dinheiro: "Dinheiro",
  pix: "PIX",
  debito: "Cartão Débito",
  credito: "Cartão Crédito",
  vale: "Vale-troca",
  misto: "Dividido",
};

function toCompanyReceipt(company: CompanyDto | null): SaleReceipt["company"] {
  if (!company) return null;
  return {
    fantasyName: company.fantasyName,
    corporateName: company.corporateName,
    cnpj: company.cnpj,
    address: company.address,
    number: company.number,
    neighborhood: company.neighborhood,
    city: company.city,
    uf: company.uf,
    phone: company.phone,
    sacPhone: company.sacPhone,
  };
}

function splitSaleDate(value: string) {
  const [date = value, time = ""] = value.split(" ");
  return { date, time };
}

export default function SalesHistoryPage() {
  const { formatMoneyBr, parseMoneyBr } = useInputMasks();
  const [search, setSearch] = useState("");
  const [salesHistory, setSalesHistory] = useState<SaleHistoryRow[]>([]);
  const [company, setCompany] = useState<CompanyDto | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [printingSaleNumbers, setPrintingSaleNumbers] = useState<Set<string>>(() => new Set());
  const [receiptPreview, setReceiptPreview] = useState<SaleReceipt | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SaleHistoryRow | null>(null);

  useEffect(() => {
    salesHistoryService.list().then(setSalesHistory).catch(() => setSalesHistory([]));
    companyService.get().then((data) => setCompany(data ?? null)).catch(() => setCompany(null));
  }, []);

  const filteredSales = useMemo(() => {
    // Busca local por número da venda ou nome do cliente.
    const normalized = search.trim().toLowerCase();
    if (!normalized) return salesHistory;

    return salesHistory.filter(
      (sale) =>
        sale.saleNumber.toLowerCase().includes(normalized) ||
        sale.customerName.toLowerCase().includes(normalized),
    );
  }, [salesHistory, search]);

  const totalPages = Math.max(1, Math.ceil(filteredSales.length / itemsPerPage));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedSales = useMemo(() => {
    const start = (safeCurrentPage - 1) * itemsPerPage;
    return filteredSales.slice(start, start + itemsPerPage);
  }, [filteredSales, itemsPerPage, safeCurrentPage]);

  const getUnitPrice = (sale: SaleHistoryRow) => parseMoneyBr(sale.unitPrice || "0,00");
  const getItemTotal = (sale: SaleHistoryRow) => {
    const unitPrice = getUnitPrice(sale);
    return parseMoneyBr(sale.itemTotal || "0,00") || unitPrice * sale.quantity;
  };

  const toReceipt = (
    saleNumber: string,
    rows: SaleHistoryRow[],
    printedAt?: string,
  ): SaleReceipt | null => {
    if (rows.length === 0) return null;

    const [first] = rows;
    const items = rows.map((row, index) => {
      const unitPrice = parseMoneyBr(row.unitPrice || "0,00");
      const itemTotal = parseMoneyBr(row.itemTotal || "0,00") || unitPrice * row.quantity;
      return {
        id: `${row.saleNumber}-${row.productCode}-${index}`,
        code: row.productCode,
        name: row.productName,
        quantity: row.quantity,
        unitPrice,
        total: itemTotal,
      };
    });
    const itemsSubtotal = items.reduce((sum, item) => sum + item.total, 0);
    const receiptTotal = parseMoneyBr(first.totalAmount || "0,00") || itemsSubtotal;
    const paymentType = first.paymentType || "-";
    const storedUser = getStoredAuthUser();

    return {
      saleNumber,
      issuedAt: first.saleDate,
      printedAt,
      company: toCompanyReceipt(company),
      customerCpf: first.customerCpf || "-",
      paymentType,
      paymentLabel: PAYMENT_LABEL[paymentType] || paymentType || "-",
      operatorName: first.operatorName || storedUser?.name || "Operador",
      subtotal: receiptTotal,
      voucherAmount: first.voucherAmount || undefined,
      payments: first.payments?.map((part) => ({
        label: PAYMENT_LABEL[part.method] || part.method,
        amount: part.amount,
      })),
      cashGiven: paymentType === "dinheiro" ? receiptTotal - (first.voucherAmount ?? 0) : 0,
      change: 0,
      cancelledAt: first.cancelledAt || undefined,
      items,
    };
  };

  const openPrintPreview = async (sale: SaleHistoryRow) => {
    setPrintingSaleNumbers((current) => new Set(current).add(sale.saleNumber));
    try {
      const result = await salesHistoryService.print(sale.saleNumber);
      const rows =
        result?.rows && result.rows.length > 0
          ? result.rows
          : salesHistory.filter((item) => item.saleNumber === sale.saleNumber);
      const receipt = toReceipt(sale.saleNumber, rows, result?.printedAt);
      if (!receipt) {
        Toast.error("Venda não encontrada para impressão.");
        return;
      }
      setReceiptPreview(receipt);
    } catch (error) {
      Toast.error(error instanceof Error ? error.message : "Erro ao preparar impressão.");
    } finally {
      setPrintingSaleNumbers((current) => {
        const next = new Set(current);
        next.delete(sale.saleNumber);
        return next;
      });
    }
  };

  const handleCancelled = (result: CancelSaleResult, redo: boolean) => {
    if (!cancelTarget) return;
    const { saleNumber } = cancelTarget;
    const rows = salesHistory.filter((item) => item.saleNumber === saleNumber);
    setCancelTarget(null);
    Toast.success(`Venda ${saleNumber} cancelada.`);
    if (result.voucherCodes.length > 0) {
      Toast.info(`O saldo voltou para o vale ${result.voucherCodes.join(", ")}. Aplique de novo na venda certa.`);
    }
    if (result.needsRefund) Toast.info("Faça o estorno do cartão ou PIX na maquininha ou no banco.");
    if (result.missingProducts.length > 0) {
      Toast.error(`Fora do cadastro, não voltou ao estoque: ${result.missingProducts.join(", ")}.`);
    }
    if (redo) {
      saveRedoSale({
        saleNumber,
        items: rows.map((row) => ({
          code: row.productCode,
          quantity: row.quantity,
          unitPrice: getUnitPrice(row),
        })),
      });
      showSalesPage();
    }
    salesHistoryService.list().then(setSalesHistory).catch(() => {
      Toast.error("A venda foi cancelada, mas a lista não atualizou. Recarregue a página.");
    });
  };

  return (
    <PageLayout className="space-y-4 py-4 md:space-y-6 md:py-6 lg:py-8">
      <PageHeader
        title="Histórico de Vendas"
        description="Consulta de vendas com detalhes por cliente e itens vendidos."
      />

      <section className="card p-4 md:p-5">
        <label className="relative mx-auto block w-full max-w-xl">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary"
          />
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setCurrentPage(1);
            }}
            className="input-field w-full pl-9"
            placeholder="Pesquise pelo número da venda ou cliente"
          />
        </label>
      </section>

      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] table-fixed text-sm">
            <thead className="bg-bg-primary text-left text-text-secondary">
              <tr>
                <th className="w-[8%] px-3 py-3">Venda</th>
                <th className="w-[13%] px-3 py-3">Cliente</th>
                <th className="w-[10%] px-3 py-3">CPF</th>
                <th className="w-[16%] px-3 py-3">Cód. Produto</th>
                <th className="w-[16%] px-3 py-3">Produto</th>
                <th className="w-[5%] px-3 py-3 text-center">QNT</th>
                <th className="w-[10%] px-3 py-3 text-right">Vl. Unit.</th>
                <th className="w-[9%] px-3 py-3 text-right">Vl. Total</th>
                <th className="w-[9%] px-3 py-3">Data</th>
                <th className="w-[4%] px-3 py-3 text-center">Ações</th>
              </tr>
            </thead>
            <tbody>
              {paginatedSales.map((sale) => (
                <tr key={`${sale.saleNumber}-${sale.productCode}`} className="border-t border-border-primary">
                  <td className="px-3 py-3 font-semibold text-text-primary">
                    {sale.saleNumber}
                    {sale.cancelledAt ? (
                      <span
                        className="block text-xs text-primary"
                        title={`${sale.cancelReason} · cancelada por ${sale.cancelledBy}, autorizada por ${sale.cancelAuthorizedBy}, em ${sale.cancelledAt}`}
                      >
                        Cancelada
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-3">
                    <span className="block break-words leading-snug" title={sale.customerName}>
                      {sale.customerName}
                    </span>
                  </td>
                  <td className="px-3 py-3 break-words">{sale.customerCpf}</td>
                  <td className="px-3 py-3">
                    <span className="block break-all font-medium leading-snug text-text-primary" title={sale.productCode}>
                      {sale.productCode}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <span className="block break-words leading-snug" title={sale.productName}>
                      {sale.productName}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-center tabular-nums">{sale.quantity}</td>
                  <td className="px-3 py-3 text-right font-medium text-text-primary">
                    R$ {formatMoneyBr(getUnitPrice(sale))}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold text-text-primary">
                    R$ {formatMoneyBr(getItemTotal(sale))}
                  </td>
                  <td className="px-3 py-3">
                    <span className="block whitespace-nowrap">{splitSaleDate(sale.saleDate).date}</span>
                    <span className="block whitespace-nowrap text-xs text-text-secondary">
                      {splitSaleDate(sale.saleDate).time}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <RowActionsMenu
                      items={[
                        {
                          key: "print",
                          label: "Imprimir venda",
                          icon: <FileText size={13} />,
                          loading: printingSaleNumbers.has(sale.saleNumber),
                          loadingLabel: "Preparando...",
                          onClick: () => openPrintPreview(sale),
                        },
                        ...(sale.canCancel
                          ? [
                              {
                                key: "cancel",
                                label: "Cancelar venda",
                                icon: <Ban size={13} />,
                                danger: true,
                                onClick: () => setCancelTarget(sale),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-4">
          <TablePagination
            totalItems={filteredSales.length}
            currentPage={safeCurrentPage}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={(value) => {
              setItemsPerPage(value);
              setCurrentPage(1);
            }}
          />
        </div>
      </section>

      {cancelTarget ? (
        <CancelSaleModal
          saleNumber={cancelTarget.saleNumber}
          totalAmount={cancelTarget.totalAmount}
          onClose={() => setCancelTarget(null)}
          onCancelled={handleCancelled}
        />
      ) : null}
      {receiptPreview ? (
        <ReceiptPreviewModal
          receipt={receiptPreview}
          formatMoney={formatMoneyBr}
          onClose={() => setReceiptPreview(null)}
        />
      ) : null}
    </PageLayout>
  );
}
