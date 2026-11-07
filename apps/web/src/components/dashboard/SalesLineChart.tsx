"use client";

import { motion } from "framer-motion";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SalesByDayPoint } from "@/lib/dashboard";
import { CHART_INK, SEQUENTIAL_BLUE } from "@/lib/chartColors";

function formatDay(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function CustomTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="card px-3 py-2 text-sm shadow-lg">
      <p className="font-medium">{label ? formatDay(label) : ""}</p>
      <p style={{ color: SEQUENTIAL_BLUE.line }}>R$ {payload[0].value.toFixed(2)}</p>
    </div>
  );
}

export function SalesLineChart({ data }: { data: SalesByDayPoint[] }) {
  return (
    <motion.div className="card p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.15 }}>
      <h3 className="mb-4 text-sm font-semibold text-zinc-600">Vendas por dia (últimos {data.length} dias)</h3>
      <ResponsiveContainer width="100%" height={240}>
        <AreaChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SEQUENTIAL_BLUE.fillFrom} stopOpacity={0.55} />
              <stop offset="100%" stopColor={SEQUENTIAL_BLUE.fillFrom} stopOpacity={0.05} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={CHART_INK.grid} />
          <XAxis
            dataKey="day"
            tickFormatter={formatDay}
            tick={{ fill: CHART_INK.muted, fontSize: 12 }}
            axisLine={{ stroke: CHART_INK.baseline }}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: CHART_INK.muted, fontSize: 12 }}
            tickFormatter={(v) => `R$${v}`}
            axisLine={false}
            tickLine={false}
            width={56}
          />
          <Tooltip content={<CustomTooltip />} />
          <Area
            type="monotone"
            dataKey="total"
            stroke={SEQUENTIAL_BLUE.line}
            strokeWidth={2}
            fill="url(#salesFill)"
            dot={{ r: 3, fill: SEQUENTIAL_BLUE.line, strokeWidth: 0 }}
            activeDot={{ r: 5 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </motion.div>
  );
}
