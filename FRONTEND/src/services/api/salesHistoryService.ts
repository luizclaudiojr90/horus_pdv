/**
 * Arquivo: src/services/api/salesHistoryService.ts
 * Objetivo: encapsula chamadas HTTP de histórico de vendas, registro de venda e recibos.
 * Entradas esperadas: recebe payloads já validados pelas telas e retorna respostas tipadas da API.
 */
import { apiRequest } from "./apiClient";

const HISTORICO_VENDAS_API_URL =
  import.meta.env.VITE_HISTORICO_VENDAS_API_URL ?? "http://localhost:5260/api/HistoricoVendas";

export type SaleHistoryDto = {
  saleNumber: string;
  customerName: string;
  customerCpf: string;
  paymentType: string;
  totalAmount: string;
  voucherAmount?: number;
  /** Partes do pagamento dividido; vazio quando a venda usou uma forma só. */
  payments?: Array<{ method: string; amount: number }>;
  operatorName: string;
  productCode: string;
  productName: string;
  quantity: number;
  unitPrice: string;
  itemTotal: string;
  saleDate: string;
  /** Preenchido quando a venda foi cancelada. */
  cancelledAt?: string;
  cancelledBy?: string;
  cancelAuthorizedBy?: string;
  cancelReason?: string;
  /** Verdadeiro enquanto o caixa da venda está aberto e não houve troca ou devolução. */
  canCancel?: boolean;
};

export type CancelSaleResult = {
  voucherCodes: string[];
  /** Peças que saíram do cadastro e por isso não voltaram ao estoque. */
  missingProducts: string[];
  /** Houve cartão ou PIX: o estorno é feito fora do sistema. */
  needsRefund: boolean;
};

export type RegisterSalePayload = {
  customerName: string;
  customerCpf: string;
  paymentType: string;
  totalAmount: string;
  operatorName: string;
  /** Cobrança PIX paga pelo gateway; a API só registra a venda se ela estiver paga. */
  paymentChargeId?: string;
  voucherCode?: string;
  voucherAmount?: number;
  /** Partes do pagamento dividido; a soma deve ser o total menos o vale. */
  payments?: Array<{ method: string; amount: number }>;
  items: Array<{
    productCode: string;
    productName: string;
    quantity: number;
    unitPriceOverride?: number;
    itemTotalOverride?: number;
  }>;
};

export const salesHistoryService = {
  async list() {
    const response = await apiRequest<SaleHistoryDto[]>(HISTORICO_VENDAS_API_URL);
    return response.data ?? [];
  },
  async register(payload: RegisterSalePayload) {
    const response = await apiRequest<{ saleNumber: string }>(HISTORICO_VENDAS_API_URL, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return response.data;
  },
  async cancel(
    saleNumber: string,
    payload: { reason: string; managerEmail: string; managerPassword: string },
  ): Promise<CancelSaleResult> {
    const response = await apiRequest<CancelSaleResult>(
      `${HISTORICO_VENDAS_API_URL}/${encodeURIComponent(saleNumber)}/cancelar`,
      { method: "POST", body: JSON.stringify(payload) },
    );
    return response.data ?? { voucherCodes: [], missingProducts: [], needsRefund: false };
  },
  async print(saleNumber: string) {
    const response = await apiRequest<{
      saleNumber: string;
      printedAt: string;
      items: number;
      rows: SaleHistoryDto[];
    }>(`${HISTORICO_VENDAS_API_URL}/${saleNumber}/imprimir`, {
      method: "POST",
    });
    return response.data;
  },
};
