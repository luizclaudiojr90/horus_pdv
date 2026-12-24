/**
 * Arquivo: src/services/api/stockEntryService.ts
 * Objetivo: encapsula chamadas HTTP das entradas de pedido (recebimento de mercadoria).
 * Entradas esperadas: recebe só as quantidades que chegaram; a API soma ao estoque atual.
 */
import { apiRequest } from "./apiClient";

const ENTRADA_PEDIDO_API_URL =
  import.meta.env.VITE_ENTRADA_PEDIDO_API_URL ?? "http://localhost:5260/api/EntradaPedido";

export type StockEntryItemDto = {
  productId: string;
  productCode: string;
  productName: string;
  quantity: number;
  unitCost: number | null;
  stockBefore: number;
  stockAfter: number;
};

export type StockEntryDto = {
  id: string;
  supplier: string;
  orderNumber: string;
  receivedAt: string;
  notes: string;
  userName: string;
  createdAt: string;
  cancelledAt: string;
  cancelledBy: string;
  items: StockEntryItemDto[];
};

export type StockEntryPayload = {
  requestId: string;
  supplier: string;
  orderNumber: string;
  receivedAt: string;
  notes: string;
  items: { productId: string; quantity: number; unitCost: number | null }[];
};

export const stockEntryService = {
  async list() {
    const response = await apiRequest<StockEntryDto[]>(ENTRADA_PEDIDO_API_URL);
    return response.data ?? [];
  },
  async create(payload: StockEntryPayload) {
    const response = await apiRequest<object>(ENTRADA_PEDIDO_API_URL, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return response.message;
  },
  async cancel(id: string) {
    const response = await apiRequest<object>(
      `${ENTRADA_PEDIDO_API_URL}/${encodeURIComponent(id)}/cancelar`,
      { method: "POST" },
    );
    return response.message;
  },
};
