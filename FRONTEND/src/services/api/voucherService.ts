/**
 * Arquivo: src/services/api/voucherService.ts
 * Objetivo: encapsula chamadas HTTP de vale-troca.
 * Entradas esperadas: recebe código ou nova validade e retorna respostas tipadas da API.
 */
import { apiRequest } from "./apiClient";

const VALE_API_URL = import.meta.env.VITE_VALE_API_URL ?? "http://localhost:5260/api/Vale";

export type VoucherDto = {
  code: string;
  saleNumber: string;
  /** CPF formatado; vazio nos vales antigos. */
  customerDocument?: string;
  customerName: string;
  customerPhone: string;
  awaitedProductCode: string;
  awaitedProductName: string;
  awaitedStock: number | null;
  initialAmount: number;
  balance: number;
  /** yyyy-MM-dd */
  validUntil: string;
  createdAt: string;
  status: "ABERTO" | "USADO" | "VENCIDO";
};

export const voucherService = {
  async list() {
    const response = await apiRequest<VoucherDto[]>(VALE_API_URL);
    return response.data ?? [];
  },
  async get(code: string) {
    const response = await apiRequest<VoucherDto>(`${VALE_API_URL}/${encodeURIComponent(code.trim())}`);
    return response.data;
  },
  async extend(code: string, validUntil: string) {
    await apiRequest(`${VALE_API_URL}/${encodeURIComponent(code)}/prorrogar`, {
      method: "POST",
      body: JSON.stringify({ validUntil }),
    });
  },
};
