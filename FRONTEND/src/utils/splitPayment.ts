/**
 * Arquivo: src/utils/splitPayment.ts
 * Objetivo: regras do pagamento dividido na frente de caixa, sem depender da tela.
 * Entradas esperadas: recebe as partes em reais e o valor a pagar já descontado o vale-troca.
 */
export type SplitMethod = "dinheiro" | "pix" | "debito" | "credito";

export type SplitPart = { method: SplitMethod; amount: number };

export const MAX_SPLIT_PARTS = 4;

const toCents = (value: number) => Math.round(value * 100);

/** Quanto falta (positivo) ou sobra (negativo) para fechar o valor a pagar. */
export function getSplitRemaining(parts: SplitPart[], amountDue: number) {
  return (toCents(amountDue) - parts.reduce((sum, part) => sum + toCents(part.amount), 0)) / 100;
}

export function sumSplitMethod(parts: SplitPart[], method: SplitMethod) {
  return parts.reduce((sum, part) => sum + (part.method === method ? toCents(part.amount) : 0), 0) / 100;
}

/** Mensagem do primeiro problema encontrado ou null quando a divisão pode ser confirmada. */
export function getSplitError(parts: SplitPart[], amountDue: number): string | null {
  if (parts.length < 2) return "Use pelo menos duas formas de pagamento.";
  if (parts.length > MAX_SPLIT_PARTS) return `Use no máximo ${MAX_SPLIT_PARTS} partes.`;
  if (parts.some((part) => toCents(part.amount) <= 0)) return "Informe o valor de cada parte.";
  for (const [method, label] of [["dinheiro", "dinheiro"], ["pix", "PIX"]] as const) {
    if (parts.filter((part) => part.method === method).length > 1) return `Use só uma parte em ${label}.`;
  }
  const remaining = getSplitRemaining(parts, amountDue);
  if (remaining > 0) return "Ainda falta valor para completar o pagamento.";
  if (remaining < 0) return "A soma das partes passou do valor a pagar.";
  return null;
}
