"use client";

import { motion } from "framer-motion";
import type { TopProduct } from "@/lib/dashboard";
import { SEQUENTIAL_BLUE } from "@/lib/chartColors";
import { brl } from "@/lib/format";

/**
 * Mais vendidos (faturamento, 30 dias) como lista ranqueada com barra:
 * nome inteiro, valor escrito e quantidade — nada de eixo pra adivinhar
 * nem nome cortado, que acontecia no gráfico de barras com rótulo fixo.
 */
export function TopProductsChart({ data }: { data: TopProduct[] }) {
  const max = Math.max(...data.map((d) => d.total), 0);
  return (
    <motion.div className="card p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.25 }}>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h3 className="section-title">Produtos mais vendidos</h3>
        <span className="text-xs text-muted">últimos 30 dias</span>
      </div>
      {data.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">Sem vendas no período.</p>
      ) : (
        <ol className="space-y-3">
          {data.map((p, i) => (
            <li key={p.name} className="text-sm">
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate" title={p.name}>
                  <span className="mr-2 inline-block w-4 text-right text-xs text-muted tabular-nums">{i + 1}</span>
                  {p.name}
                </span>
                <span className="shrink-0 tabular-nums">
                  <span className="font-semibold">{brl(p.total)}</span>
                  <span className="ml-2 text-xs text-muted">{p.quantity.toLocaleString("pt-BR")} un.</span>
                </span>
              </div>
              <div className="ml-6 h-1.5 rounded-full" style={{ background: "var(--surface-sunken)" }}>
                <div
                  className="h-full rounded-full"
                  style={{ width: `${max > 0 ? (p.total / max) * 100 : 0}%`, background: SEQUENTIAL_BLUE.line }}
                />
              </div>
            </li>
          ))}
        </ol>
      )}
    </motion.div>
  );
}
