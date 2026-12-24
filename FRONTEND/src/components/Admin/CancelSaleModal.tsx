/**
 * Arquivo: src/components/Admin/CancelSaleModal.tsx
 * Objetivo: pede motivo e autorização do gerente para cancelar uma venda registrada por engano.
 * Entradas esperadas: recebe a venda e callbacks de fechamento e de venda cancelada.
 */
import { X } from "lucide-react";
import { useState } from "react";
import LoadingButton from "@/components/Loading/LoadingButton";
import { salesHistoryService, type CancelSaleResult } from "@/services/api/salesHistoryService";
import { getStoredAuthUser } from "@/utils/authStorage";
import { canOverrideFixedPrice } from "@/utils/roles";

type CancelSaleModalProps = {
  saleNumber: string;
  totalAmount: string;
  onClose: () => void;
  onCancelled: (result: CancelSaleResult, redo: boolean) => void;
};

export default function CancelSaleModal({ saleNumber, totalAmount, onClose, onCancelled }: CancelSaleModalProps) {
  const [reason, setReason] = useState("");
  const [email, setEmail] = useState(() => {
    const user = getStoredAuthUser();
    return user && canOverrideFixedPrice(user.role) ? user.email : "";
  });
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [submitting, setSubmitting] = useState<"cancel" | "redo" | null>(null);

  const submit = async (redo: boolean) => {
    if (submitting) return;
    if (reason.trim().length < 3) {
      setErrorMessage("Informe o motivo do cancelamento.");
      return;
    }
    if (!email.trim() || !password) {
      setErrorMessage("Informe o e-mail e a senha do gerente ou administrador.");
      return;
    }
    setErrorMessage("");
    setSubmitting(redo ? "redo" : "cancel");
    try {
      const result = await salesHistoryService.cancel(saleNumber, {
        reason: reason.trim(),
        managerEmail: email.trim(),
        managerPassword: password,
      });
      onCancelled(result, redo);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Erro ao cancelar a venda.");
      setPassword("");
      setSubmitting(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-layer-modal flex items-center justify-center bg-black/55 px-3 py-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-sale-title"
    >
      <form
        className="card max-h-full w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl p-5 shadow-2xl"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(false);
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="cancel-sale-title" className="text-lg font-bold text-text-primary">
              Cancelar venda {saleNumber}
            </h3>
            <p className="text-sm text-text-secondary">
              Total de R$ {totalAmount}. As peças voltam ao estoque e a venda sai do caixa e dos relatórios.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting !== null}
            aria-label="Fechar cancelamento"
            className="rounded-lg p-1.5 text-text-secondary transition hover:bg-hover-light"
          >
            <X size={18} />
          </button>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-text-secondary">Motivo *</span>
          <input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={300}
            autoFocus
            className="input-field w-full"
            placeholder="Ex.: tamanho lançado errado"
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-text-secondary">E-mail do gerente *</span>
            <input
              type="email"
              value={email}
              autoComplete="off"
              onChange={(event) => setEmail(event.target.value)}
              className="input-field w-full"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-text-secondary">Senha do gerente *</span>
            <input
              type="password"
              value={password}
              autoComplete="new-password"
              onChange={(event) => setPassword(event.target.value)}
              className="input-field w-full"
            />
          </label>
        </div>
        <p className="text-sm text-text-secondary">
          Cartão e PIX não são estornados sozinhos: devolva o valor na maquininha ou no banco.
        </p>
        {errorMessage ? (
          <p role="alert" className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm font-medium text-primary">
            {errorMessage}
          </p>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <LoadingButton
            type="submit"
            isLoading={submitting === "cancel"}
            disabled={submitting !== null}
            className="btn-cancel"
          >
            Só cancelar
          </LoadingButton>
          <LoadingButton
            type="button"
            onClick={() => void submit(true)}
            isLoading={submitting === "redo"}
            disabled={submitting !== null}
            className="btn-primary"
          >
            Cancelar e refazer
          </LoadingButton>
        </div>
      </form>
    </div>
  );
}
