/**
 * Arquivo: src/components/Admin/SalesStartPage/SplitPaymentEditor.tsx
 * Objetivo: edita as partes de um pagamento dividido na janela de pagamento.
 * Entradas esperadas: partes atuais, valor que falta e callback com a lista alterada.
 */
import { Plus, Trash2 } from "lucide-react";
import { MAX_SPLIT_PARTS, type SplitMethod } from "@/utils/splitPayment";

export type SplitLine = { id: number; method: SplitMethod; amount: string };

type SplitPaymentEditorProps = {
  lines: SplitLine[];
  options: Array<{ value: SplitMethod; label: string }>;
  remaining: number;
  /** PIX com QR Code gerado: a parte não pode mais mudar. */
  pixLocked: boolean;
  formatMoney: (value: number) => string;
  maskMoney: (value: string) => string;
  onChange: (lines: SplitLine[]) => void;
};

export default function SplitPaymentEditor({
  lines,
  options,
  remaining,
  pixLocked,
  formatMoney,
  maskMoney,
  onChange,
}: SplitPaymentEditorProps) {
  const isLocked = (line: SplitLine) => pixLocked && line.method === "pix";
  const update = (id: number, patch: Partial<SplitLine>) =>
    onChange(lines.map((line) => (line.id === id ? { ...line, ...patch } : line)));

  return (
    <div className="space-y-2">
      {lines.map((line, index) => (
        <div key={line.id} className="flex items-center gap-2">
          <select
            aria-label={`Forma da parte ${index + 1}`}
            value={line.method}
            disabled={isLocked(line)}
            onChange={(event) => update(line.id, { method: event.target.value as SplitMethod })}
            className="input-field min-w-0 flex-1"
          >
            {options.map((option) => (
              <option
                key={option.value}
                value={option.value}
                disabled={
                  (option.value === "dinheiro" || option.value === "pix") &&
                  lines.some((other) => other.id !== line.id && other.method === option.value)
                }
              >
                {option.label}
              </option>
            ))}
          </select>
          <input
            aria-label={`Valor da parte ${index + 1}`}
            value={line.amount}
            readOnly={isLocked(line)}
            autoFocus={index === 0}
            inputMode="numeric"
            onChange={(event) => update(line.id, { amount: maskMoney(event.target.value) })}
            className="input-field pdv-tabular w-32 text-right text-lg font-semibold"
            placeholder="0,00"
          />
          <button
            type="button"
            aria-label={`Remover parte ${index + 1}`}
            disabled={lines.length <= 2 || isLocked(line)}
            onClick={() => onChange(lines.filter((item) => item.id !== line.id))}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-secondary text-text-secondary transition hover:bg-hover-light disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={lines.length >= MAX_SPLIT_PARTS}
          onClick={() =>
            onChange([
              ...lines,
              {
                id: Math.max(...lines.map((line) => line.id)) + 1,
                method: "credito",
                amount: remaining > 0 ? formatMoney(remaining) : "",
              },
            ])
          }
          className="inline-flex h-10 items-center gap-1.5 text-sm font-semibold text-secondary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus size={15} />
          Adicionar forma
        </button>
        <span
          role="status"
          className={`pdv-tabular text-sm font-semibold ${remaining === 0 ? "text-success" : "text-primary"}`}
        >
          {remaining === 0
            ? "Valor completo"
            : remaining > 0
              ? `Falta R$ ${formatMoney(remaining)}`
              : `Passou R$ ${formatMoney(-remaining)}`}
        </span>
      </div>
    </div>
  );
}
