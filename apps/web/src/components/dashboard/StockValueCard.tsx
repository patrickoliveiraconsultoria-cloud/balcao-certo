"use client";

import Link from "next/link";
import type { StockValueRow } from "@/lib/reports";
import { groupStockValue } from "@/lib/reports";
import { BRAND_ACCENT, SEQUENTIAL_BLUE } from "@/lib/chartColors";
import { brl } from "@/lib/format";

const TOP = 5;

/** Início: quanto tem parado no estoque, a custo e a preço de venda, e onde está. */
export function StockValueCard({ rows }: { rows: StockValueRow[] }) {
  const cost = rows.reduce((s, r) => s + r.costTotal, 0);
  const sale = rows.reduce((s, r) => s + r.saleTotal, 0);
  const groups = groupStockValue(rows).filter((g) => g.costTotal > 0 || g.saleTotal > 0);
  const top = groups.slice(0, TOP);
  const rest = groups.slice(TOP);
  if (rest.length > 0) {
    top.push({
      name: `Outras ${rest.length} categorias`,
      costTotal: rest.reduce((s, g) => s + g.costTotal, 0),
      saleTotal: rest.reduce((s, g) => s + g.saleTotal, 0),
      products: rest.reduce((s, g) => s + g.products, 0),
    });
  }
  const max = Math.max(...top.map((g) => g.saleTotal), 0);

  return (
    <div className="card p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="section-title">Estoque em R$</h3>
        <Link href="/stock-value" className="text-xs font-medium underline underline-offset-2">
          Ver por produto
        </Link>
      </div>
      <div className="mb-5 grid grid-cols-2 gap-4">
        <div>
          <p className="text-xs text-muted">Valor de custo</p>
          <p className="text-xl font-semibold tabular-nums">{brl(cost)}</p>
        </div>
        <div>
          <p className="text-xs text-muted">Valor de venda</p>
          <p className="text-xl font-semibold tabular-nums">{brl(sale)}</p>
        </div>
      </div>
      {top.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">Nenhum produto com estoque.</p>
      ) : (
        <>
          <ul className="space-y-3">
            {top.map((g) => (
              <li key={g.name} className="text-sm">
                <div className="mb-1 flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate" title={g.name}>{g.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted">
                    <span className="font-semibold text-zinc-800">{brl(g.costTotal)}</span> custo · {brl(g.saleTotal)} venda
                  </span>
                </div>
                <div className="relative h-2 rounded-full" style={{ background: "var(--surface-sunken)" }}>
                  <div
                    className="absolute inset-y-0 left-0 rounded-full"
                    style={{ width: `${max > 0 ? (g.saleTotal / max) * 100 : 0}%`, background: BRAND_ACCENT, opacity: 0.55 }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 rounded-full"
                    style={{ width: `${max > 0 ? (g.costTotal / max) * 100 : 0}%`, background: SEQUENTIAL_BLUE.line }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 flex flex-wrap gap-4 text-xs text-muted">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-3 rounded-full" style={{ background: SEQUENTIAL_BLUE.line }} /> custo
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-3 rounded-full" style={{ background: BRAND_ACCENT, opacity: 0.55 }} /> venda
            </span>
          </p>
        </>
      )}
    </div>
  );
}
