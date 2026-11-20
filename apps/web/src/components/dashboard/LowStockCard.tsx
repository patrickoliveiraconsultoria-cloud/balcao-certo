"use client";

import { motion } from "framer-motion";
import { AlertTriangle, OctagonAlert } from "lucide-react";
import type { LowStockItem } from "@/lib/dashboard";
import { STATUS } from "@/lib/chartColors";

export function LowStockCard({ items }: { items: LowStockItem[] }) {
  if (items.length === 0) {
    return (
      <p className="card px-4 py-3 text-sm text-muted">
        <span className="font-semibold text-zinc-700">Estoque baixo:</span> nenhum produto abaixo do mínimo. Só entram
        aqui os produtos com estoque mínimo definido no cadastro.
      </p>
    );
  }
  return (
    <motion.div className="card p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.35 }}>
      <h3 className="section-title mb-4">Estoque baixo</h3>
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">
          Nenhum produto abaixo do estoque mínimo.
          <br />
          <span className="text-xs">Só entram aqui os produtos com estoque mínimo definido no cadastro.</span>
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const critical = item.stock <= 0;
            const color = critical ? STATUS.critical : STATUS.warning;
            const Icon = critical ? OctagonAlert : AlertTriangle;
            return (
              <li key={item.name} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2">
                  <Icon size={15} color={color} />
                  {item.name}
                </span>
                <span className="whitespace-nowrap font-medium tabular-nums" style={{ color }}>
                  tem {item.stock} · mín. {item.stockMin}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </motion.div>
  );
}
