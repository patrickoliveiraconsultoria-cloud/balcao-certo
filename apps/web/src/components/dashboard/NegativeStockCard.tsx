"use client";

import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { STATUS } from "@/lib/chartColors";
import type { NegativeStockItem } from "@/lib/dashboard";

const qty = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "nunca";

/**
 * Produtos vendidos com estoque negativo no sistema. O PDV não bloqueia a
 * venda (decisão de arquitetura) — este alerta aponta o que conferir na
 * prateleira e ajustar. Sem itens, vira uma linha discreta de "tudo certo".
 */
export function NegativeStockCard({ items, days }: { items: NegativeStockItem[] | null; days: number }) {
  if (!items) return null;

  if (items.length === 0) {
    return (
      <div className="card flex items-center gap-2 px-5 py-3 text-sm text-zinc-600">
        <CheckCircle2 size={16} color={STATUS.good} />
        Nenhum produto vendido com estoque negativo nos últimos {days} dias.
      </div>
    );
  }

  return (
    <motion.div
      className="card p-5"
      style={{ borderColor: STATUS.critical, borderWidth: 1 }}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.05 }}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: STATUS.critical }}>
            <AlertTriangle size={16} /> Estoque negativo — {items.length} produto{items.length === 1 ? "" : "s"} vendido
            {items.length === 1 ? "" : "s"} sem estoque no sistema
          </h3>
          <p className="mt-1 text-xs text-zinc-500">
            O PDV não bloqueia a venda. Confira o estoque real desses itens e faça um ajuste — e veja se falta lançar
            alguma compra.
          </p>
        </div>
        <Link href="/inventory" className="text-xs text-zinc-400 hover:text-zinc-700">
          ir para estoque
        </Link>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-zinc-500">
              <th className="py-1.5 pr-3 font-medium">Produto</th>
              <th className="py-1.5 pr-3 text-right font-medium">No sistema</th>
              <th className="py-1.5 pr-3 text-right font-medium">Vendido ({days}d)</th>
              <th className="py-1.5 pr-3 font-medium">Última venda</th>
              <th className="py-1.5 pr-3 font-medium">Última compra</th>
              <th className="py-1.5 font-medium">Última contagem/ajuste</th>
            </tr>
          </thead>
          <tbody>
            {items.slice(0, 10).map((p) => (
              <tr key={p.id} className="border-b last:border-0">
                <td className="py-1.5 pr-3">{p.name}</td>
                <td className="py-1.5 pr-3 text-right font-semibold tabular-nums" style={{ color: STATUS.critical }}>
                  {qty(p.stock)}
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{qty(p.soldQty)}</td>
                <td className="py-1.5 pr-3">{day(p.lastSaleAt)}</td>
                <td className="py-1.5 pr-3">{day(p.lastPurchaseAt)}</td>
                <td className="py-1.5">{day(p.lastAdjustAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {items.length > 10 && <p className="mt-2 text-xs text-zinc-500">+ {items.length - 10} outro(s).</p>}
    </motion.div>
  );
}
