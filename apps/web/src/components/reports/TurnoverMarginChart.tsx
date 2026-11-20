"use client";

import { pct } from "@/lib/format";
import { motion } from "framer-motion";
import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import type { TurnoverMarginRow } from "@/lib/reports";
import { CHART_INK, QUADRANT_COLOR, QUADRANT_LABEL } from "@/lib/chartColors";

const QUADRANTS = ["core", "attraction", "promote", "review"] as const;

const QUADRANT_HINT: Record<(typeof QUADRANTS)[number], string> = {
  core: "Vende bem e dá bom lucro — o carro-chefe da loja.",
  attraction: "Vende muito mas com margem apertada — segura o cliente na porta.",
  promote: "Vende pouco mas dá bom lucro — vale destacar mais.",
  review: "Vende pouco e dá pouco lucro — candidato a sair do estoque.",
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function CustomTooltip({ active, payload }: { active?: boolean; payload?: { payload: TurnoverMarginRow }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="card px-3 py-2 text-sm shadow-lg">
      <p className="font-medium">{p.productName}</p>
      <p className="text-zinc-500">{p.quantity} un. vendidas</p>
      <p className="text-zinc-500">margem {pct(p.marginPercent)}</p>
      <p className="mt-1 font-medium" style={{ color: QUADRANT_COLOR[p.quadrant] }}>
        {QUADRANT_LABEL[p.quadrant]}
      </p>
    </div>
  );
}

export function TurnoverMarginChart({ data }: { data: TurnoverMarginRow[] }) {
  const medianQuantity = median(data.map((d) => d.quantity));
  const medianMargin = median(data.map((d) => d.marginPercent));

  return (
    <motion.div className="card p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <h3 className="mb-1 text-sm font-semibold text-zinc-600">Giro × margem — o que fazer com cada produto</h3>
      <p className="mb-4 text-xs text-zinc-500">
        Cada ponto é um produto. Horizontal: quanto vendeu. Vertical: a margem. As linhas pontilhadas marcam a média da loja —
        elas dividem o gráfico em 4 grupos, explicados abaixo.
      </p>

      {data.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">Sem vendas no período.</p>
      ) : (
        <>
          <ResponsiveContainer width="100%" height={340}>
            <ScatterChart margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
              <CartesianGrid stroke={CHART_INK.grid} />
              <XAxis
                type="number"
                dataKey="quantity"
                name="Quantidade vendida"
                tick={{ fill: CHART_INK.muted, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                label={{ value: "Quantidade vendida →", position: "insideBottom", offset: -4, fill: CHART_INK.muted, fontSize: 11 }}
              />
              <YAxis
                type="number"
                dataKey="marginPercent"
                name="Margem %"
                tickFormatter={(v) => `${v}%`}
                tick={{ fill: CHART_INK.muted, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                label={{ value: "Margem % →", angle: -90, position: "insideLeft", fill: CHART_INK.muted, fontSize: 11 }}
              />
              <ZAxis range={[45, 45]} />
              <ReferenceLine x={medianQuantity} stroke={CHART_INK.baseline} strokeDasharray="4 4" />
              <ReferenceLine y={medianMargin} stroke={CHART_INK.baseline} strokeDasharray="4 4" />
              <Tooltip content={<CustomTooltip />} cursor={{ strokeDasharray: "3 3" }} />
              {QUADRANTS.map((q) => (
                <Scatter key={q} name={QUADRANT_LABEL[q]} data={data.filter((d) => d.quadrant === q)} fill={QUADRANT_COLOR[q]} />
              ))}
            </ScatterChart>
          </ResponsiveContainer>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {QUADRANTS.map((q) => (
              <div key={q} className="flex items-start gap-2 rounded-lg border p-2.5 text-xs">
                <span className="mt-0.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: QUADRANT_COLOR[q] }} />
                <div>
                  <p className="font-medium text-zinc-700">{QUADRANT_LABEL[q]}</p>
                  <p className="text-zinc-500">{QUADRANT_HINT[q]}</p>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </motion.div>
  );
}
