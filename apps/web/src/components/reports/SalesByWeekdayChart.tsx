"use client";

import { brl } from "@/lib/format";
import { motion } from "framer-motion";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SalesByWeekday } from "@/lib/reports";
import { CHART_INK, SEQUENTIAL_BLUE, WEEKDAY_LABELS } from "@/lib/chartColors";

function CustomTooltip({ active, payload }: { active?: boolean; payload?: { payload: SalesByWeekday }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="card px-3 py-2 text-sm shadow-lg">
      <p className="font-medium">{WEEKDAY_LABELS[p.weekday]}</p>
      <p style={{ color: SEQUENTIAL_BLUE.line }}>{brl(p.total)}</p>
      <p className="text-zinc-500">{p.saleCount} venda(s)</p>
    </div>
  );
}

export function SalesByWeekdayChart({ data }: { data: SalesByWeekday[] }) {
  const best = data.reduce((b, d) => (d.total > (b?.total ?? -1) ? d : b), data[0]);
  const worst = data.filter((d) => d.total > 0).reduce((w, d) => (d.total < (w?.total ?? Infinity) ? d : w), data.find((d) => d.total > 0));

  return (
    <motion.div className="card p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.1 }}>
      <h3 className="mb-1 text-sm font-semibold text-zinc-600">Vendas por dia da semana</h3>
      {best && best.total > 0 && (
        <p className="mb-3 text-xs text-zinc-500">
          Melhor: <span className="font-medium text-zinc-700">{WEEKDAY_LABELS[best.weekday]}</span>
          {worst && worst !== best && (
            <>
              {" "}
              · Pior: <span className="font-medium text-zinc-700">{WEEKDAY_LABELS[worst.weekday]}</span>
            </>
          )}
        </p>
      )}
      {data.every((d) => d.total === 0) ? (
        <p className="py-8 text-center text-sm text-zinc-500">Sem vendas no período.</p>
      ) : (
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={CHART_INK.grid} />
            <XAxis
              dataKey="weekday"
              tickFormatter={(w) => WEEKDAY_LABELS[w]}
              tick={{ fill: CHART_INK.muted, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis tick={{ fill: CHART_INK.muted, fontSize: 11 }} tickFormatter={(v) => `R$${v}`} axisLine={false} tickLine={false} />
            <Tooltip content={<CustomTooltip />} cursor={{ fill: CHART_INK.grid }} />
            <Bar dataKey="total" radius={[3, 3, 0, 0]} maxBarSize={32}>
              {data.map((d, i) => (
                <Cell key={i} fill={SEQUENTIAL_BLUE.line} opacity={d.weekday === best?.weekday ? 1 : 0.55} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </motion.div>
  );
}
