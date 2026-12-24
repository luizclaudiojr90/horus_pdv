/**
 * Arquivo: src/components/Admin/VoucherModal.tsx
 * Objetivo: mostra um vale-troca para imprimir, enviar por mensagem ou prorrogar.
 * Entradas esperadas: recebe o vale e callbacks de fechamento e de validade alterada.
 */
import { Copy, Printer, X } from "lucide-react";
import { useEffect, useState } from "react";
import LoadingButton from "@/components/Loading/LoadingButton";
import { Toast } from "@/hooks/Dialog";
import { companyService } from "@/services/api/companyService";
import { voucherService, type VoucherDto } from "@/services/api/voucherService";
import { getStoredAuthUser } from "@/utils/authStorage";
import { formatIsoDateBr } from "@/utils/productExpiration";
import { formatMoneyBr } from "@/utils/inputMasks";

type VoucherModalProps = {
  voucher: VoucherDto;
  onClose: () => void;
  onExtended: () => void;
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildPrintHtml(voucher: VoucherDto, companyName: string) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8" /><title>Vale-troca ${escapeHtml(voucher.code)}</title>
<style>@page{size:80mm auto;margin:4mm}body{margin:0;font:13px/1.4 ui-monospace,Consolas,monospace;text-align:center}
main{width:72mm;margin:0 auto}.code{font-size:26px;font-weight:800;margin:8px 0}.value{font-size:20px;font-weight:800}
hr{border:0;border-top:1px dashed #475569;margin:10px 0}</style></head><body><main>
<strong>${escapeHtml(companyName)}</strong><hr /><div>VALE-TROCA</div>
<div class="code">${escapeHtml(voucher.code)}</div><div class="value">R$ ${formatMoneyBr(voucher.balance)}</div><hr />
<div>${escapeHtml(voucher.customerName)}</div>
${voucher.awaitedProductName ? `<div>Aguardando: ${escapeHtml(voucher.awaitedProductName)}</div>` : ""}
<div>Válido até ${formatIsoDateBr(voucher.validUntil)}</div><div>Referente à venda ${escapeHtml(voucher.saleNumber)}</div>
<hr /><div>Apresente este código na próxima compra.</div></main>
<script>window.addEventListener("load",()=>window.print());</script></body></html>`;
}

export default function VoucherModal({ voucher, onClose, onExtended }: VoucherModalProps) {
  const [companyName, setCompanyName] = useState("");
  const [validUntil, setValidUntil] = useState(voucher.validUntil);
  const [isSaving, setIsSaving] = useState(false);
  const canExtend =
    voucher.status !== "USADO" && getStoredAuthUser()?.role?.trim().toLowerCase() === "administrador";

  useEffect(() => {
    companyService
      .get()
      .then((company) => setCompanyName(company?.fantasyName || company?.corporateName || ""))
      .catch(() => undefined);
  }, []);

  const print = () => {
    const popup = window.open("", "_blank", "width=420,height=640");
    if (!popup) {
      Toast.error("O navegador bloqueou a janela de impressão. Libere os pop-ups e tente de novo.");
      return;
    }
    popup.document.open();
    popup.document.write(buildPrintHtml(voucher, companyName));
    popup.document.close();
  };

  const copyMessage = async () => {
    const message = [
      `Olá! Tudo bem? Registrei o vale-troca de ${voucher.customerName}.`,
      `Código: ${voucher.code}`,
      `Valor: R$ ${formatMoneyBr(voucher.balance)}`,
      `Válido até: ${formatIsoDateBr(voucher.validUntil)}`,
      voucher.awaitedProductName
        ? `Assim que a peça ${voucher.awaitedProductName} chegar, eu aviso. É só apresentar este código na compra.`
        : "É só apresentar este código na próxima compra.",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(message);
      Toast.success("Mensagem copiada. É só colar no WhatsApp.");
    } catch {
      Toast.error("Não foi possível copiar a mensagem.");
    }
  };

  const extend = async () => {
    setIsSaving(true);
    try {
      await voucherService.extend(voucher.code, validUntil);
      Toast.success("Validade atualizada.");
      onExtended();
    } catch (error) {
      Toast.error(error instanceof Error ? error.message : "Erro ao atualizar a validade.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-layer-modal flex items-center justify-center bg-black/55 px-3 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="voucher-title"
    >
      <div className="card w-full max-w-md rounded-2xl p-5 shadow-2xl">
        <div className="flex items-start justify-between">
          <h3 id="voucher-title" className="text-lg font-bold text-text-primary">
            Vale-troca
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar vale"
            className="rounded-lg p-1.5 text-text-secondary transition hover:bg-hover-light"
          >
            <X size={18} />
          </button>
        </div>

        <div className="my-4 rounded-xl bg-bg-primary p-5 text-center">
          <p className="text-3xl font-bold text-text-primary">{voucher.code}</p>
          <p className="mt-1 text-xl font-semibold text-success">R$ {formatMoneyBr(voucher.balance)}</p>
          <p className="mt-3 text-sm text-text-primary">{voucher.customerName}</p>
          {voucher.customerDocument ? (
            <p className="text-sm text-text-secondary">CPF {voucher.customerDocument}</p>
          ) : null}
          {voucher.awaitedProductName ? (
            <p className="text-sm text-text-secondary">Aguardando: {voucher.awaitedProductName}</p>
          ) : null}
          <p className="text-sm text-text-secondary">
            {voucher.status === "USADO"
              ? "Já usado por completo"
              : `${voucher.status === "VENCIDO" ? "Venceu em" : "Válido até"} ${formatIsoDateBr(voucher.validUntil)}`}
          </p>
        </div>

        {canExtend ? (
          <div className="mb-4 flex items-end gap-2">
            <label className="block flex-1">
              <span className="mb-1.5 block text-sm font-medium text-text-secondary">Validade</span>
              <input
                type="date"
                value={validUntil}
                onChange={(event) => setValidUntil(event.target.value)}
                className="input-field w-full"
              />
            </label>
            <LoadingButton
              type="button"
              onClick={extend}
              isLoading={isSaving}
              disabled={!validUntil || validUntil === voucher.validUntil}
              className="rounded-xl border border-border-secondary bg-bg-light px-4 py-2 text-sm font-semibold text-text-primary transition hover:bg-hover-light disabled:cursor-not-allowed disabled:opacity-60"
            >
              Alterar
            </LoadingButton>
          </div>
        ) : null}

        {voucher.status === "ABERTO" ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={copyMessage}
              className="rounded-xl border border-border-secondary bg-bg-light px-4 py-2 text-sm font-semibold text-text-primary transition hover:bg-hover-light inline-flex items-center justify-center gap-2"
            >
              <Copy size={16} />
              Copiar mensagem
            </button>
            <button
              type="button"
              onClick={print}
              className="btn-primary inline-flex items-center justify-center gap-2"
            >
              <Printer size={16} />
              Imprimir
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
