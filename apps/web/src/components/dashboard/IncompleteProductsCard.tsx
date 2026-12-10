"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertPanel } from "@/components/ui/AlertPanel";
import { updateProduct } from "@/lib/api";
import type { IncompleteProducts } from "@/lib/dashboard";

const MISSING_LABEL = { price: "sem preço de venda", cost: "sem preço de compra", barcode: "sem código de barras" } as const;

/**
 * Cadastro incompleto: produtos ativos sem preço de venda, sem custo ou sem
 * código de barras. Produto que não tem código de verdade (dose, gelo...)
 * pode ser marcado aqui mesmo e sai do alerta. Sem pendências, não aparece.
 */
export function IncompleteProductsCard({ data, onChanged }: { data: IncompleteProducts | null; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!data || data.totals.products === 0) return null;

  async function markNoBarcode(id: string) {
    setBusy(id);
    try {
      await updateProduct(id, { noBarcode: true });
      onChanged();
    } finally {
      setBusy(null);
    }
  }

  const { totals } = data;
  const parts = [
    totals.noPrice > 0 && `${totals.noPrice} sem preço de venda`,
    totals.noCost > 0 && `${totals.noCost} sem preço de compra`,
    totals.noBarcode > 0 && `${totals.noBarcode} sem código de barras`,
  ].filter(Boolean);

  return (
    <AlertPanel
      // Sem preço afeta a venda: vermelho. Só custo/código: atenção.
      tone={totals.noPrice > 0 ? "critical" : "warning"}
      title={`Cadastro incompleto: ${totals.products} produto${totals.products === 1 ? "" : "s"}`}
      summary={parts.join(" · ")}
      href="/products/incomplete"
      hrefLabel="Completar cadastros"
    >
      <ul className="divide-y text-sm">
        {data.items.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
            <span className="min-w-0">
              <Link href={`/products?q=${encodeURIComponent(p.name)}`} className="font-medium hover:underline">
                {p.name}
              </Link>
              {p.categoryName && <span className="text-muted"> · {p.categoryName}</span>}
              <span className="block text-xs text-muted">{p.missing.map((m) => MISSING_LABEL[m]).join(" · ")}</span>
            </span>
            {p.missing.includes("barcode") && (
              <button
                type="button"
                onClick={() => markNoBarcode(p.id)}
                disabled={busy === p.id}
                className="btn-secondary btn-sm"
                title="Produto que não tem código de barras de verdade (dose, gelo, porção...)"
              >
                {busy === p.id ? "Salvando..." : "Não tem código"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {totals.products > data.items.length && (
        <p className="mt-2 text-xs text-muted">
          + {totals.products - data.items.length} outro(s).{" "}
          <Link href="/products/incomplete" className="underline">
            Completar todos numa lista só
          </Link>
        </p>
      )}
    </AlertPanel>
  );
}
