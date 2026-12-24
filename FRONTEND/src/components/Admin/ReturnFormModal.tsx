/**
 * Arquivo: src/components/Admin/ReturnFormModal.tsx
 * Objetivo: conduz a troca ou devolução: achar a venda, escolher peças, indicar peças novas e acertar a diferença.
 * Entradas esperadas: recebe callbacks de fechamento e de registro concluído.
 */
import { Plus, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import LoadingButton from "@/components/Loading/LoadingButton";
import { Toast } from "@/hooks/Dialog";
import { customerService, type CustomerDto } from "@/services/api/customerService";
import { productService, type ProductDto } from "@/services/api/productService";
import type { VoucherDto } from "@/services/api/voucherService";
import { returnService, type ReturnableItemDto, type ReturnableSaleDto } from "@/services/api/returnService";
import { salesHistoryService, type SaleHistoryDto } from "@/services/api/salesHistoryService";
import { formatMoneyBr, maskCellphoneBr, maskCpf, onlyDigits, parseMoneyBr } from "@/utils/inputMasks";
import { isValidCpf } from "@/utils/validators";

type ReturnFormModalProps = {
  onClose: () => void;
  onRegistered: (voucher: VoucherDto | null) => void;
};

type ReturnLine = { quantity: number; returnToStock: boolean };
type NewLine = { product: ProductDto; quantity: number };

const PAYMENT_OPTIONS = [
  { value: "dinheiro", label: "Dinheiro" },
  { value: "pix", label: "PIX" },
  { value: "debito", label: "Cartão de débito" },
  { value: "credito", label: "Cartão de crédito" },
];

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

function productPrice(product: ProductDto) {
  return parseMoneyBr(product.productSalePrice?.trim() || product.productUnitPrice || "0,00");
}

/** Mesma conta da API: proporcional ao valor pago, e a última unidade leva o saldo. */
function returnedValue(item: ReturnableItemDto, quantity: number) {
  if (quantity >= item.availableQuantity) return item.availableTotal;
  return Math.min(round2((item.itemTotal * quantity) / item.quantity), item.availableTotal);
}

export default function ReturnFormModal({ onClose, onRegistered }: ReturnFormModalProps) {
  const [sales, setSales] = useState<SaleHistoryDto[]>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [saleSearch, setSaleSearch] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [sale, setSale] = useState<ReturnableSaleDto | null>(null);
  const [returned, setReturned] = useState<Record<string, ReturnLine>>({});
  const [newLines, setNewLines] = useState<NewLine[]>([]);
  const [method, setMethod] = useState("");
  const [reason, setReason] = useState("");
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [customerCpf, setCustomerCpf] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [awaitedCode, setAwaitedCode] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    salesHistoryService.list().then(setSales).catch(() => setErrorMessage("Não foi possível carregar as vendas."));
    productService.list().then((data) => setProducts(data ?? [])).catch(() => setProducts([]));
    // Sem a lista, a API ainda reconhece o CPF já cadastrado ao registrar.
    customerService.list().then((data) => setCustomers(data ?? [])).catch(() => setCustomers([]));
  }, []);

  const saleOptions = useMemo(() => {
    const term = saleSearch.trim().toLowerCase();
    const grouped = new Map<string, { sale: SaleHistoryDto; names: string[] }>();
    for (const row of sales) {
      if (row.cancelledAt) continue;
      const entry = grouped.get(row.saleNumber);
      if (entry) entry.names.push(row.productName);
      else grouped.set(row.saleNumber, { sale: row, names: [row.productName] });
    }
    return [...grouped.values()]
      .filter(({ sale: row, names }) =>
        [row.saleNumber, row.customerName, row.customerCpf, ...names].some((text) =>
          text.toLowerCase().includes(term),
        ),
      )
      .slice(0, 6);
  }, [saleSearch, sales]);

  const productOptions = useMemo(() => {
    const term = productSearch.trim().toLowerCase();
    if (!term) return [];
    return products
      .filter((product) => `${product.productName} ${product.productCode}`.toLowerCase().includes(term))
      .slice(0, 6);
  }, [productSearch, products]);

  const returnedTotal = round2(
    (sale?.items ?? []).reduce(
      (sum, item) => sum + (returned[item.itemId] ? returnedValue(item, returned[item.itemId].quantity) : 0),
      0,
    ),
  );
  const newTotal = round2(
    newLines.reduce((sum, line) => sum + round2(productPrice(line.product) * line.quantity), 0),
  );
  const difference = round2(newTotal - returnedTotal);
  // O vale só existe quando a loja deve valor ao cliente; se a conta virar, a escolha deixa de valer.
  const activeMethod = method === "vale" && difference >= 0 ? "" : method;
  const usesVoucher = activeMethod === "vale";
  const cpfIsValid = isValidCpf(customerCpf);
  const knownCustomer = cpfIsValid
    ? customers.find((customer) => onlyDigits(customer.document) === onlyDigits(customerCpf))
    : undefined;
  const hasReturned = Object.keys(returned).length > 0;

  const selectSale = async (saleNumber: string) => {
    setErrorMessage("");
    try {
      const data = await returnService.getSale(saleNumber);
      setSale(data ?? null);
      setReturned({});
      setNewLines([]);
      setMethod("");
      setCustomerCpf(data && isValidCpf(data.customerCpf) ? maskCpf(data.customerCpf) : "");
      setCustomerName(data && data.customerName !== "Consumidor" ? data.customerName : "");
      setCustomerPhone("");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Erro ao abrir a venda.");
    }
  };

  const toggleReturned = (item: ReturnableItemDto) => {
    setReturned((current) => {
      const next = { ...current };
      if (next[item.itemId]) delete next[item.itemId];
      else next[item.itemId] = { quantity: Math.min(1, item.availableQuantity), returnToStock: true };
      return next;
    });
  };

  const updateReturned = (itemId: string, patch: Partial<ReturnLine>) => {
    setReturned((current) => ({ ...current, [itemId]: { ...current[itemId], ...patch } }));
  };

  const addProduct = (product: ProductDto) => {
    setNewLines((current) =>
      current.some((line) => line.product.id === product.id)
        ? current.map((line) =>
            line.product.id === product.id ? { ...line, quantity: line.quantity + 1 } : line,
          )
        : [...current, { product, quantity: 1 }],
    );
    setProductSearch("");
  };

  const submit = async () => {
    if (!sale) return;
    setErrorMessage("");
    if (!hasReturned) {
      setErrorMessage("Marque ao menos uma peça que o cliente está devolvendo.");
      return;
    }
    if ([...Object.values(returned), ...newLines].some((line) => !(line.quantity > 0))) {
      setErrorMessage("Informe uma quantidade maior que zero.");
      return;
    }
    if (difference !== 0 && !activeMethod) {
      setErrorMessage(
        difference > 0 ? "Escolha como o cliente pagou a diferença." : "Escolha como o valor foi devolvido.",
      );
      return;
    }

    if (usesVoucher && !cpfIsValid) {
      setErrorMessage("Informe um CPF válido para emitir o vale-troca.");
      return;
    }
    if (usesVoucher && !knownCustomer && customerName.trim().length < 3) {
      setErrorMessage("Este CPF ainda não está cadastrado. Informe o nome do cliente.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await returnService.register({
        saleNumber: sale.saleNumber,
        settlementMethod: difference === 0 ? "" : activeMethod,
        reason: reason.trim(),
        returnedItems: Object.entries(returned).map(([itemId, line]) => ({ itemId, ...line })),
        newItems: newLines.map((line) => ({
          productCode: line.product.productCode,
          quantity: line.quantity,
        })),
        ...(usesVoucher
          ? {
              voucher: {
                customerDocument: customerCpf,
                customerName: knownCustomer?.customerName ?? customerName.trim(),
                customerPhone: customerPhone.trim(),
                awaitedProductCode: awaitedCode,
              },
            }
          : {}),
      });
      Toast.success(newLines.length > 0 ? "Troca registrada." : "Devolução registrada.");
      onRegistered(result?.voucher ?? null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Erro ao registrar.");
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-layer-modal flex items-center justify-center bg-black/55 px-3 py-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="return-form-title"
    >
      <div className="card flex max-h-full w-full max-w-2xl flex-col rounded-2xl shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border-primary p-5">
          <div>
            <h3 id="return-form-title" className="text-lg font-bold text-text-primary">
              Nova troca ou devolução
            </h3>
            <p className="text-sm text-text-secondary">
              {sale
                ? `Venda ${sale.saleNumber} · ${sale.customerName} · ${sale.saleDate}`
                : "Encontre a venda original."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Fechar"
            className="rounded-lg p-1.5 text-text-secondary transition hover:bg-hover-light hover:text-text-primary"
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {!sale ? (
            <>
              <label className="relative block">
                <span className="mb-1.5 block text-sm font-medium text-text-secondary">Buscar venda</span>
                <Search size={16} className="pointer-events-none absolute bottom-3 left-3 text-text-tertiary" />
                <input
                  value={saleSearch}
                  onChange={(event) => setSaleSearch(event.target.value)}
                  className="input-field w-full pl-9"
                  placeholder="Número da venda, cliente, CPF ou peça"
                  autoFocus
                />
              </label>
              <ul className="space-y-2">
                {saleOptions.map(({ sale: row, names }) => (
                  <li key={row.saleNumber}>
                    <button
                      type="button"
                      onClick={() => selectSale(row.saleNumber)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-border-primary px-4 py-3 text-left text-sm transition hover:bg-hover-light"
                    >
                      <span className="min-w-0">
                        <span className="block font-semibold text-text-primary">
                          Venda {row.saleNumber} · {row.customerName}
                        </span>
                        <span className="block break-words text-text-secondary">{names.join(", ")}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-semibold text-text-primary">R$ {row.totalAmount}</span>
                        <span className="block text-xs text-text-secondary">{row.saleDate}</span>
                      </span>
                    </button>
                  </li>
                ))}
                {saleOptions.length === 0 ? (
                  <li className="py-4 text-center text-sm text-text-secondary">Nenhuma venda encontrada.</li>
                ) : null}
              </ul>
            </>
          ) : (
            <>
              <section>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h4 className="font-semibold text-text-primary">O que o cliente está devolvendo?</h4>
                  <button
                    type="button"
                    onClick={() => setSale(null)}
                    disabled={isSubmitting}
                    className="text-sm font-semibold text-secondary hover:underline"
                  >
                    Escolher outra venda
                  </button>
                </div>
                <ul className="space-y-2">
                  {sale.items.map((item) => {
                    const line = returned[item.itemId];
                    const available = item.availableQuantity > 0;
                    return (
                      <li key={item.itemId} className="rounded-xl border border-border-primary px-4 py-3 text-sm">
                        <label className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={Boolean(line)}
                            disabled={!available}
                            onChange={() => toggleReturned(item)}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold text-text-primary">{item.productName}</span>
                            <span className="block text-text-secondary">
                              {available
                                ? `${item.productCode} · ${item.availableQuantity} disponível para devolver`
                                : "Já devolvida"}
                              {item.fromExchange ? " · recebida em troca" : ""}
                            </span>
                          </span>
                          <span className="shrink-0 font-semibold text-text-primary">
                            R$ {formatMoneyBr(available ? item.availableTotal : item.itemTotal)}
                          </span>
                        </label>
                        {line ? (
                          <div className="mt-3 flex flex-wrap items-center gap-4 pl-6">
                            <label className="flex items-center gap-2 text-text-secondary">
                              Quantidade
                              <input
                                type="number"
                                min={item.availableQuantity % 1 === 0 ? 1 : 0.001}
                                max={item.availableQuantity}
                                step={item.availableQuantity % 1 === 0 ? 1 : 0.001}
                                value={line.quantity || ""}
                                onChange={(event) =>
                                  updateReturned(item.itemId, {
                                    quantity: Math.min(Number(event.target.value), item.availableQuantity),
                                  })
                                }
                                className="input-field w-24"
                              />
                            </label>
                            <label className="flex items-center gap-2 text-text-secondary">
                              <input
                                type="checkbox"
                                checked={line.returnToStock}
                                onChange={(event) =>
                                  updateReturned(item.itemId, { returnToStock: event.target.checked })
                                }
                              />
                              Volta ao estoque (desmarque se tiver defeito)
                            </label>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>

              <section>
                <h4 className="font-semibold text-text-primary">Vai levar outra peça?</h4>
                <p className="mb-2 text-sm text-text-secondary">Deixe vazio se for só devolução.</p>
                {newLines.map((line) => (
                  <div
                    key={line.product.id}
                    className="mb-2 flex flex-wrap items-center gap-3 rounded-xl border border-border-primary px-4 py-3 text-sm"
                  >
                    <span className="min-w-0 flex-1 font-semibold text-text-primary">{line.product.productName}</span>
                    <input
                      type="number"
                      min={1}
                      value={line.quantity || ""}
                      aria-label={`Quantidade de ${line.product.productName}`}
                      onChange={(event) =>
                        setNewLines((current) =>
                          current.map((entry) =>
                            entry.product.id === line.product.id
                              ? { ...entry, quantity: Number(event.target.value) }
                              : entry,
                          ),
                        )
                      }
                      className="input-field w-20"
                    />
                    <span className="font-semibold text-text-primary">
                      R$ {formatMoneyBr(round2(productPrice(line.product) * line.quantity))}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remover ${line.product.productName}`}
                      onClick={() =>
                        setNewLines((current) => current.filter((entry) => entry.product.id !== line.product.id))
                      }
                      className="rounded-lg p-1.5 text-text-secondary hover:bg-hover-light"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
                <input
                  value={productSearch}
                  onChange={(event) => setProductSearch(event.target.value)}
                  className="input-field w-full"
                  aria-label="Buscar peça nova"
                  placeholder="Busque a peça nova por nome ou código"
                />
                {productOptions.length > 0 ? (
                  <ul className="mt-2 overflow-hidden rounded-xl border border-border-primary">
                    {productOptions.map((product) => (
                      <li key={product.id} className="border-b border-border-primary last:border-b-0">
                        <button
                          type="button"
                          onClick={() => addProduct(product)}
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-hover-light"
                        >
                          <Plus size={14} className="shrink-0" />
                          <span className="min-w-0 flex-1 text-text-primary">{product.productName}</span>
                          <span className="text-text-secondary">{product.productQnt} em estoque</span>
                          <span className="font-semibold text-text-primary">
                            R$ {formatMoneyBr(productPrice(product))}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>

              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-text-secondary">Motivo (opcional)</span>
                <input
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={300}
                  className="input-field w-full"
                  placeholder="Ex.: tamanho errado"
                />
              </label>

              {hasReturned ? (
                <section className="rounded-xl bg-bg-primary px-4 py-3 text-sm" aria-live="polite">
                  <div className="flex justify-between text-text-secondary">
                    <span>Peças devolvidas</span>
                    <span>R$ {formatMoneyBr(returnedTotal)}</span>
                  </div>
                  <div className="flex justify-between text-text-secondary">
                    <span>Peças novas</span>
                    <span>R$ {formatMoneyBr(newTotal)}</span>
                  </div>
                  <div className="mt-2 flex justify-between text-base font-bold text-text-primary">
                    <span>
                      {difference === 0
                        ? "Sem diferença a acertar"
                        : difference > 0
                          ? "Cliente paga"
                          : "Devolver ao cliente"}
                    </span>
                    <span>R$ {formatMoneyBr(Math.abs(difference))}</span>
                  </div>
                  {difference !== 0 ? (
                    <>
                      <label className="mt-3 block">
                        <span className="mb-1.5 block font-medium text-text-secondary">
                          {difference > 0 ? "Como o cliente pagou?" : "Como você devolveu?"}
                        </span>
                        <select
                          value={activeMethod}
                          onChange={(event) => setMethod(event.target.value)}
                          className="input-field w-full"
                        >
                          <option value="">Selecione</option>
                          {difference < 0 ? <option value="vale">Vale-troca (usar depois)</option> : null}
                          {PAYMENT_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      {usesVoucher ? (
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <label className="block sm:col-span-2">
                            <span className="mb-1.5 block font-medium text-text-secondary">CPF do cliente *</span>
                            <input
                              value={customerCpf}
                              inputMode="numeric"
                              onChange={(event) => setCustomerCpf(maskCpf(event.target.value))}
                              className="input-field w-full"
                              placeholder="000.000.000-00"
                            />
                          </label>
                          {knownCustomer ? (
                            <p className="rounded-xl border border-success/30 bg-success/10 px-3 py-2 text-text-primary sm:col-span-2">
                              Cliente cadastrado: <strong>{knownCustomer.customerName}</strong>
                              {knownCustomer.cellphone ? ` · ${knownCustomer.cellphone}` : ""}
                            </p>
                          ) : null}
                          {cpfIsValid && !knownCustomer ? (
                            <>
                              <p className="text-text-secondary sm:col-span-2">
                                CPF ainda não cadastrado. Preencha abaixo para já criar o cadastro do cliente.
                              </p>
                              <label className="block">
                                <span className="mb-1.5 block font-medium text-text-secondary">Nome do cliente *</span>
                                <input
                                  value={customerName}
                                  onChange={(event) => setCustomerName(event.target.value)}
                                  maxLength={180}
                                  className="input-field w-full"
                                />
                              </label>
                            </>
                          ) : null}
                          {cpfIsValid && !knownCustomer?.cellphone ? (
                            <label className="block">
                              <span className="mb-1.5 block font-medium text-text-secondary">WhatsApp (opcional)</span>
                              <input
                                value={customerPhone}
                                inputMode="tel"
                                onChange={(event) => setCustomerPhone(maskCellphoneBr(event.target.value))}
                                className="input-field w-full"
                              />
                            </label>
                          ) : null}
                          <label className="block sm:col-span-2">
                            <span className="mb-1.5 block font-medium text-text-secondary">
                              Peça que está esperando (opcional)
                            </span>
                            <select
                              value={awaitedCode}
                              onChange={(event) => setAwaitedCode(event.target.value)}
                              className="input-field w-full"
                            >
                              <option value="">Não informar</option>
                              {products.map((product) => (
                                <option key={product.id} value={product.productCode}>
                                  {product.productName} ({product.productQnt} em estoque)
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      ) : null}
                      {activeMethod && activeMethod !== "dinheiro" && !usesVoucher ? (
                        <p className="mt-2 text-text-secondary">
                          {difference > 0
                            ? "Receba a diferença na maquininha ou no banco antes de confirmar."
                            : "Faça o estorno na maquininha ou no banco. O sistema só registra, não devolve o valor sozinho."}
                        </p>
                      ) : null}
                    </>
                  ) : null}
                </section>
              ) : null}
            </>
          )}

          {errorMessage ? (
            <p role="alert" className="rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm font-medium text-primary">
              {errorMessage}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-border-primary p-5 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={isSubmitting} className="btn-cancel">
            Cancelar
          </button>
          {sale ? (
            <LoadingButton type="button" onClick={submit} isLoading={isSubmitting} className="btn-primary">
              {newLines.length > 0 ? "Confirmar troca" : "Confirmar devolução"}
            </LoadingButton>
          ) : null}
        </div>
      </div>
    </div>
  );
}
