/**
 * Arquivo: src/services/api/returnService.ts
 * Objetivo: encapsula chamadas HTTP de trocas e devoluções de vendas.
 * Entradas esperadas: recebe payloads já validados pela tela e retorna respostas tipadas da API.
 */
import { apiRequest } from "./apiClient";
import type { VoucherDto } from "./voucherService";

const DEVOLUCAO_API_URL =
  import.meta.env.VITE_DEVOLUCAO_API_URL ?? "http://localhost:5260/api/Devolucao";

export type ReturnRecordDto = {
  id: string;
  saleNumber: string;
  customerName: string;
  type: "DEVOLUCAO" | "TROCA";
  settlementMethod: string;
  returnedAmount: number;
  newItemsAmount: number;
  /** Positivo: cliente pagou a diferença. Negativo: a loja devolveu dinheiro. */
  difference: number;
  reason: string;
  userName: string;
  createdAt: string;
  items: Array<{
    direction: "ENTRADA" | "SAIDA";
    productCode: string;
    productName: string;
    quantity: number;
    itemTotal: number;
    returnToStock: boolean;
  }>;
};

export type ReturnableItemDto = {
  itemId: string;
  productCode: string;
  productName: string;
  quantity: number;
  itemTotal: number;
  availableQuantity: number;
  availableTotal: number;
  fromExchange: boolean;
};

export type ReturnableSaleDto = {
  saleNumber: string;
  customerName: string;
  customerCpf: string;
  paymentType: string;
  saleDate: string;
  items: ReturnableItemDto[];
};

export type RegisterReturnPayload = {
  saleNumber: string;
  settlementMethod: string;
  reason: string;
  returnedItems: Array<{ itemId: string; quantity: number; returnToStock: boolean }>;
  newItems: Array<{ productCode: string; quantity: number }>;
  /** O CPF acha o cliente cadastrado; nome e telefone criam o cadastro quando ele ainda não existe. */
  voucher?: {
    customerDocument: string;
    customerName: string;
    customerPhone: string;
    awaitedProductCode: string;
  };
};

export const returnService = {
  async list() {
    const response = await apiRequest<ReturnRecordDto[]>(DEVOLUCAO_API_URL);
    return response.data ?? [];
  },
  async getSale(saleNumber: string) {
    const response = await apiRequest<ReturnableSaleDto>(
      `${DEVOLUCAO_API_URL}/venda/${encodeURIComponent(saleNumber)}`,
    );
    return response.data;
  },
  async register(payload: RegisterReturnPayload) {
    const response = await apiRequest<{ id: string; voucher?: VoucherDto | null }>(DEVOLUCAO_API_URL, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return response.data;
  },
};
