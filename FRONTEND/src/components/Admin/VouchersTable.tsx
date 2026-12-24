/**
 * Arquivo: src/components/Admin/VouchersTable.tsx
 * Objetivo: lista vales-troca, com destaque para clientes cuja peça esperada já chegou.
 * Entradas esperadas: recebe os vales e o callback para abrir um deles.
 */
import { useState } from "react";
import type { VoucherDto } from "@/services/api/voucherService";
import { formatMoneyBr } from "@/utils/inputMasks";
import { formatIsoDateBr } from "@/utils/productExpiration";

type VouchersTableProps = {
  vouchers: VoucherDto[];
  onOpen: (voucher: VoucherDto) => void;
};

const STATUS_LABEL = { ABERTO: "Em aberto", USADO: "Usado", VENCIDO: "Vencido" };

export default function VouchersTable({ vouchers, onOpen }: VouchersTableProps) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? vouchers : vouchers.filter((voucher) => voucher.status === "ABERTO");

  return (
    <section className="card overflow-hidden">
      <label className="flex items-center gap-2 px-4 py-3 text-sm text-text-secondary">
        <input type="checkbox" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />
        Mostrar também usados e vencidos
      </label>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-bg-primary text-left text-text-secondary">
            <tr>
              <th className="px-4 py-3">Código</th>
              <th className="px-4 py-3">Cliente</th>
              <th className="px-4 py-3">Peça esperada</th>
              <th className="px-4 py-3 text-right">Saldo</th>
              <th className="px-4 py-3">Validade</th>
              <th className="px-4 py-3">Situação</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {visible.map((voucher) => (
              <tr key={voucher.code} className="border-t border-border-primary">
                <td className="px-4 py-3 font-semibold text-text-primary">{voucher.code}</td>
                <td className="px-4 py-3">
                  <span className="block text-text-primary">{voucher.customerName}</span>
                  {voucher.customerDocument ? (
                    <span className="block text-text-secondary">CPF {voucher.customerDocument}</span>
                  ) : null}
                  <span className="block text-text-secondary">{voucher.customerPhone}</span>
                </td>
                <td className="px-4 py-3">
                  {voucher.awaitedProductName || "-"}
                  {voucher.status === "ABERTO" && (voucher.awaitedStock ?? 0) > 0 ? (
                    <span className="block font-semibold text-success">Já tem em estoque: avise o cliente</span>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-right font-semibold text-text-primary">
                  R$ {formatMoneyBr(voucher.balance)}
                </td>
                <td className="px-4 py-3">{formatIsoDateBr(voucher.validUntil)}</td>
                <td className="px-4 py-3">{STATUS_LABEL[voucher.status]}</td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => onOpen(voucher)}
                    className="font-semibold text-secondary hover:underline"
                  >
                    Abrir
                  </button>
                </td>
              </tr>
            ))}
            {visible.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-text-secondary">
                  Nenhum vale-troca {showAll ? "registrado" : "em aberto"}.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
