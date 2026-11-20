"use client";

import { motion } from "framer-motion";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SalesByDayPoint } from "@/lib/dashboard";
import { CHART_INK, SEQUENTIAL_BLUE } from "@/lib/chartColors";
import { brl, brlCompact, dayMonth } from "@/lib/format";

const WEEKDAY = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const weekday = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return WEEKDAY[new Date(y, m - 1, d).getDay()];
};

function CustomTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: string }) {
  if (!active || !payload?.length || !label) return null;
  return (
    <div className="card px-3 py-2 text-sm shadow-lg">
      <p className="font-medium">
        {weekday(label)}, {dayMonth(label)}
      </p>
      <p className="tabular-nums" style={{ color: SEQUENTIAL_BLUE.line }}>
        {brl(payload[0].value)}
      </p>
    </div>
  );
}

/**
 * Venda por dia — barras, um dia por barra, inclusive os dias sem venda
 * (o backend completa com zero). O dia de hoje ainda está em andamento,
 * então aparece mais claro.
 */
export function SalesLineChart({ data }: { data: SalesByDayPoint[] }) {
  const last = data.length - 1;
  const total = data.reduce((s, d) => s + d.total, 0);
  return (
    <motion.div className="card p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.15 }}>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-zinc-600">Vendas por dia — últimos {data.length} dias</h3>
        <span className="text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
          total {brl(total)}
        </span>
      </div>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={CHART_INK.grid} />
          <XAxis
            dataKey="day"
            tickFormatter={dayMonth}
            tick={{ fill: CHART_INK.muted, fontSize: 12 }}
            axisLine={{ stroke: CHART_INK.baseline }}
            tickLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            tick={{ fill: CHART_INK.muted, fontSize: 12 }}
            tickFormatter={brlCompact}
            axisLine={false}
            tickLine={false}
            width={64}
          />
          <Tooltip content={<CustomTooltip />} cursor={{ fill: CHART_INK.grid, opacity: 0.5 }} />
          <Bar dataKey="total" radius={[4, 4, 0, 0]} maxBarSize={36}>
            {data.map((d, i) => (
              <Cell key={d.day} fill={SEQUENTIAL_BLUE.line} fillOpacity={i === last ? 0.45 : 1} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <p className="mt-2 text-xs" style={{ color: "var(--text-muted)" }}>
        A última barra é hoje, ainda em andamento.
      </p>
    </motion.div>
  );
}
