/**
 * Arquivo: src/pages/Admin/StockPage.tsx
 * Objetivo: reúne a contagem de estoque e a impressão de etiquetas com código de barras.
 * Entradas esperadas: não recebe props; usa as APIs de produtos e de contagem.
 */
import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/Admin/PageHeader";
import LabelsSection from "@/components/Admin/StockPage/LabelsSection";
import StockCountSection from "@/components/Admin/StockPage/StockCountSection";
import { Toast } from "@/hooks/Dialog";
import PageLayout from "@/layout/PageLayout";
import { productService, type ProductDto } from "@/services/api/productService";

const VIEWS = [
  ["count", "Contagem de estoque"],
  ["labels", "Etiquetas com código de barras"],
] as const;

export default function StockPage() {
  const [view, setView] = useState<"count" | "labels">("count");
  const [products, setProducts] = useState<ProductDto[]>([]);

  const loadProducts = useCallback(
    () =>
      productService
        .list()
        .then((items) =>
          setProducts([...items].sort((a, b) => a.productName.localeCompare(b.productName, "pt-BR", { numeric: true }))),
        )
        .catch(() => {
          Toast.error("Não foi possível carregar os produtos.");
        }),
    [],
  );

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  return (
    <PageLayout className="space-y-4 py-4 md:space-y-6 md:py-6 lg:py-8">
      <PageHeader
        title="Estoque e Inventário"
        description="Confira as peças da prateleira com o sistema e imprima etiquetas para o leitor."
      />
      <div className="flex flex-wrap gap-2">
        {VIEWS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => setView(key)}
            className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${
              view === key
                ? "border-accent bg-accent text-text-light"
                : "border-border-secondary bg-bg-light text-text-primary hover:bg-hover-light"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {view === "count" ? (
        <StockCountSection products={products} onStockChanged={() => void loadProducts()} />
      ) : (
        <LabelsSection products={products} />
      )}
    </PageLayout>
  );
}
