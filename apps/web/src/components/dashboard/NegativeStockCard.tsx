"use client";

import { AlertPanel } from "@/components/ui/AlertPanel";
import type { NegativeStockItem } from "@/lib/dashboard";

const qty = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "nunca";

/**
 * Produtos vendidos com estoque negativo no sistema. O PDV não bloqueia a
 * venda (decisão de arquitetura) — este alerta aponta o que conferir na
 * prateleira e ajustar. Sem itens, não aparece.
 */
export function NegativeStockCard({ items, days }: { items: NegativeStockItem[] | null; days: number }) {
  if (!items || items.length === 0) return null;

  return (
    <AlertPanel
      tone="warning"
      title={`Estoque negativo: ${items.length} produto${items.length === 1 ? "" : "s"} vendido${items.length === 1 ? "" : "s"} sem estoque no sistema`}
      summary="Confira o estoque real e faça um ajuste. Veja também se falta lançar alguma compra."
      href="/inventory"
      hrefLabel="Estoque"
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-1.5 pr-3">Produto</th>
              <th className="py-1.5 pr-3 text-right">No sistema</th>
              <th className="py-1.5 pr-3 text-right">Vendido ({days}d)</th>
              <th className="py-1.5 pr-3">Última venda</th>
              <th className="py-1.5 pr-3">Última compra</th>
              <th className="py-1.5">Última contagem</th>
            </tr>
          </thead>
          <tbody>
            {items.slice(0, 10).map((p) => (
              <tr key={p.id} className="border-b last:border-0">
                <td className="py-1.5 pr-3">{p.name}</td>
                <td className="py-1.5 pr-3 text-right font-semibold" style={{ color: "var(--danger)" }}>
                  {qty(p.stock)}
                </td>
                <td className="py-1.5 pr-3 text-right">{qty(p.soldQty)}</td>
                <td className="py-1.5 pr-3">{day(p.lastSaleAt)}</td>
                <td className="py-1.5 pr-3">{day(p.lastPurchaseAt)}</td>
                <td className="py-1.5">{day(p.lastAdjustAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {items.length > 10 && <p className="mt-2 text-xs text-muted">+ {items.length - 10} outro(s).</p>}
    </AlertPanel>
  );
}
