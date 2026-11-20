"use client";

import { brl } from "@/lib/format";
import { motion } from "framer-motion";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SalesByCategory } from "@/lib/reports";
import { CHART_INK, SEQUENTIAL_BLUE } from "@/lib/chartColors";

function CustomTooltip({ active, payload }: { active?: boolean; payload?: { payload: SalesByCategory }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="card px-3 py-2 text-sm shadow-lg">
      <p className="font-medium">{p.categoryName ?? "Sem categoria"}</p>
      <p style={{ color: SEQUENTIAL_BLUE.line }}>{brl(p.total)}</p>
      <p className="text-zinc-500">{p.quantity} un. vendidas</p>
    </div>
  );
}

export function SalesByCategoryChart({ data }: { data: SalesByCategory[] }) {
  return (
    <motion.div className="card p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <h3 className="mb-4 text-sm font-semibold text-zinc-600">Vendas por categoria</h3>
      {data.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">Sem vendas no período.</p>
      ) : (
        <ResponsiveContainer width="100%" height={Math.max(160, data.length * 38)}>
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 24, bottom: 0, left: 0 }}>
            <CartesianGrid horizontal={false} stroke={CHART_INK.grid} />
            <XAxis type="number" tick={{ fill: CHART_INK.muted, fontSize: 12 }} tickFormatter={(v) => `R$${v}`} axisLine={false} tickLine={false} />
            <YAxis
              type="category"
              dataKey="categoryName"
              width={120}
              tick={{ fill: CHART_INK.primary, fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={<CustomTooltip />} cursor={{ fill: CHART_INK.grid }} />
            <Bar dataKey="total" radius={[0, 4, 4, 0]} maxBarSize={22}>
              {data.map((_, i) => (
                <Cell key={i} fill={SEQUENTIAL_BLUE.line} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </motion.div>
  );
}
