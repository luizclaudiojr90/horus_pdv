/**
 * Arquivo: src/utils/redoSale.ts
 * Objetivo: leva as peças de uma venda cancelada para a frente de caixa, que pode estar em outra aba.
 * Entradas esperadas: o histórico grava; o caixa retira assim que o carrinho está vazio.
 */
export const REDO_SALE_STORAGE_KEY = "horus-pdv-redo-sale";
const MAX_AGE_MS = 30 * 60 * 1000;

export type RedoSale = {
  saleNumber: string;
  items: Array<{ code: string; quantity: number; unitPrice: number }>;
};

export function saveRedoSale(sale: RedoSale) {
  window.localStorage.setItem(REDO_SALE_STORAGE_KEY, JSON.stringify({ ...sale, savedAt: Date.now() }));
}

/** Lê e apaga, para a mesma venda não entrar duas vezes no carrinho. */
export function takeRedoSale(): RedoSale | null {
  const stored = window.localStorage.getItem(REDO_SALE_STORAGE_KEY);
  if (!stored) return null;
  window.localStorage.removeItem(REDO_SALE_STORAGE_KEY);
  try {
    const sale = JSON.parse(stored) as RedoSale & { savedAt: number };
    return Date.now() - sale.savedAt <= MAX_AGE_MS && Array.isArray(sale.items) ? sale : null;
  } catch {
    return null;
  }
}
