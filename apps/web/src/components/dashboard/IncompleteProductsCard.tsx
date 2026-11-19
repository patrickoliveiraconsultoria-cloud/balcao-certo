"use client";

import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { updateProduct } from "@/lib/api";
import { STATUS } from "@/lib/chartColors";
import type { IncompleteProducts } from "@/lib/dashboard";

const MISSING_LABEL = { price: "sem preço de venda", cost: "sem preço de compra", barcode: "sem código de barras" } as const;

/**
 * Cadastro incompleto: produtos ativos sem preço de venda, sem custo ou sem
 * código de barras. Produto que não tem código de verdade (dose, gelo...)
 * pode ser marcado aqui mesmo e sai do alerta.
 */
export function IncompleteProductsCard({ data, onChanged }: { data: IncompleteProducts | null; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!data) return null;

  if (data.totals.products === 0) {
    return (
      <div className="card flex items-center gap-2 px-5 py-3 text-sm text-zinc-600">
        <CheckCircle2 size={16} color={STATUS.good} />
        Todos os produtos ativos estão com cadastro completo.
      </div>
    );
  }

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
  // Sem preço/custo pesa mais (afeta venda e margem): vermelho; só código de barras: atenção.
  const severe = totals.noPrice + totals.noCost > 0;
  const tone = severe ? STATUS.critical : STATUS.warning;

  return (
    <motion.div
      className="card p-5"
      style={{ borderColor: tone, borderWidth: 1 }}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.1 }}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: tone }}>
            <AlertTriangle size={16} /> Cadastro incompleto — {totals.products} produto{totals.products === 1 ? "" : "s"}
          </h3>
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-zinc-500">
            {totals.noPrice > 0 && <span>{totals.noPrice} sem preço de venda</span>}
            {totals.noCost > 0 && <span>{totals.noCost} sem preço de compra</span>}
            {totals.noBarcode > 0 && <span>{totals.noBarcode} sem código de barras</span>}
          </p>
        </div>
        <Link href="/products" className="text-xs text-zinc-400 hover:text-zinc-700">
          ir para produtos
        </Link>
      </div>

      <ul className="divide-y text-sm">
        {data.items.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              <Link href={`/products?q=${encodeURIComponent(p.name)}`} className="font-medium hover:underline">
                {p.name}
              </Link>
              {p.categoryName && <span className="text-zinc-400"> · {p.categoryName}</span>}
              <span className="block text-xs text-zinc-500">{p.missing.map((m) => MISSING_LABEL[m]).join(" · ")}</span>
            </span>
            {p.missing.includes("barcode") && (
              <button
                type="button"
                onClick={() => markNoBarcode(p.id)}
                disabled={busy === p.id}
                className="rounded border px-2 py-1 text-xs text-zinc-600 hover:bg-zinc-50 disabled:opacity-50"
                title="Produto que não tem código de barras de verdade (dose, gelo, porção...)"
              >
                {busy === p.id ? "..." : "não tem código"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {totals.products > data.items.length && (
        <p className="mt-2 text-xs text-zinc-500">+ {totals.products - data.items.length} outro(s) em Produtos.</p>
      )}
    </motion.div>
  );
}
