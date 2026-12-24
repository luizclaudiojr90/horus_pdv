/**
 * Arquivo: src/services/api/stockCountService.ts
 * Objetivo: encapsula chamadas HTTP da contagem de estoque.
 * Entradas esperadas: toda ação devolve a mensagem e a lista de contagens atualizada.
 */
import { apiRequest } from "./apiClient";

const CONTAGEM_API_URL =
  import.meta.env.VITE_CONTAGEM_ESTOQUE_API_URL ?? "http://localhost:5260/api/ContagemEstoque";

export type StockCountItemDto = {
  productId: string;
  productCode: string;
  productName: string;
  counted: number;
  systemStock: number;
  difference: number;
  countedBy: string;
};

export type StockCountDto = {
  id: string;
  title: string;
  status: "ABERTA" | "APROVADA" | "DESCARTADA";
  createdBy: string;
  createdAt: string;
  finishedBy: string;
  finishedAt: string;
  items: StockCountItemDto[];
};

export type StockCountResult = { message: string; counts: StockCountDto[] };

async function request(path = "", method = "GET", body?: unknown): Promise<StockCountResult> {
  const response = await apiRequest<StockCountDto[]>(`${CONTAGEM_API_URL}${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { message: response.message, counts: response.data ?? [] };
}

export const stockCountService = {
  list: () => request(),
  create: (title: string) => request("", "POST", { title }),
  count: (id: string, productId: string, counted: number | null) =>
    request(`/${encodeURIComponent(id)}/itens/${encodeURIComponent(productId)}`, "PUT", { counted }),
  approve: (id: string) => request(`/${encodeURIComponent(id)}/aprovar`, "POST"),
  discard: (id: string) => request(`/${encodeURIComponent(id)}/descartar`, "POST"),
};
