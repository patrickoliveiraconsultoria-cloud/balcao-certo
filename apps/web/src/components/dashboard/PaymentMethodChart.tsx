"use client";

import { brl } from "@/lib/format";
import { motion } from "framer-motion";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { SalesByMethod } from "@/lib/dashboard";
import { PAYMENT_METHOD_COLOR, PAYMENT_METHOD_LABEL } from "@/lib/chartColors";

function CustomTooltip({ active, payload }: { active?: boolean; payload?: { payload: SalesByMethod }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="card px-3 py-2 text-sm shadow-lg">
      <p className="font-medium">{PAYMENT_METHOD_LABEL[p.method] ?? p.method}</p>
      <p>{brl(p.total)}</p>
    </div>
  );
}

export function PaymentMethodChart({ data }: { data: SalesByMethod[] }) {
  const total = data.reduce((sum, d) => sum + d.total, 0);

  return (
    <motion.div className="card p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.3 }}>
      <h3 className="mb-4 text-sm font-semibold text-zinc-600">Vendas por forma de pagamento</h3>
      {data.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">Sem vendas no período.</p>
      ) : (
        <div className="flex items-center gap-4">
          <ResponsiveContainer width={140} height={140}>
            <PieChart>
              <Pie data={data} dataKey="total" nameKey="method" innerRadius={42} outerRadius={64} paddingAngle={2} stroke="#fff" strokeWidth={2}>
                {data.map((d) => (
                  <Cell key={d.method} fill={PAYMENT_METHOD_COLOR[d.method] ?? "#898781"} />
                ))}
              </Pie>
              <Tooltip content={<CustomTooltip />} />
            </PieChart>
          </ResponsiveContainer>
          <ul className="flex-1 space-y-2 text-sm">
            {data.map((d) => (
              <li key={d.method} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: PAYMENT_METHOD_COLOR[d.method] ?? "#898781" }} />
                  {PAYMENT_METHOD_LABEL[d.method] ?? d.method}
                </span>
                <span className="font-medium text-zinc-600">{total > 0 ? ((d.total / total) * 100).toFixed(0) : 0}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </motion.div>
  );
}
