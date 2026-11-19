"use client";

import { AlertTriangle, CheckCircle2, Clock, TrendingDown } from "lucide-react";
import { useEffect, useState } from "react";
import { getPromotionAnalysis, type PromotionAnalysis } from "@/lib/api";
import { CATEGORICAL, CHART_INK, STATUS } from "@/lib/chartColors";

const BEFORE = CATEGORICAL.blue;
const DURING = CATEGORICAL.orange;

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const date = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

const VERDICT = {
  up: { icon: CheckCircle2, color: STATUS.good, title: "Promoção puxou venda" },
  flat: { icon: AlertTriangle, color: STATUS.warning, title: "Promoção não mudou a venda" },
  down: { icon: TrendingDown, color: STATUS.critical, title: "Venda caiu durante a promoção" },
  too_early: { icon: Clock, color: CHART_INK.secondary, title: "Ainda é cedo pra concluir" },
} as const;

/**
 * Resultado de uma promoção: mesmo nº de dias antes x durante, por dia
 * (quantidade, faturamento, lucro), gráfico diário e o texto de análise.
 */
export function PromotionAnalysisPanel({ promotionId }: { promotionId: string }) {
  const [data, setData] = useState<PromotionAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);

  useEffect(() => {
    setData(null);
    getPromotionAnalysis(promotionId)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar análise"));
  }, [promotionId]);

  if (error) return <p className="p-4 text-sm text-red-600">{error}</p>;
  if (!data) return <p className="p-4 text-sm text-zinc-400">Calculando...</p>;

  const v = VERDICT[data.verdict];
  const days = data.period.days;
  const metrics = [
    { label: "Vendido por dia", before: data.before.qty / days, during: data.during.qty / days, fmt: num, pct: data.qtyChangePct },
    { label: "Faturamento por dia", before: data.before.revenue / days, during: data.during.revenue / days, fmt: brl, pct: data.revenueChangePct },
    { label: "Lucro por dia", before: data.before.profit / days, during: data.during.profit / days, fmt: brl, pct: data.profitChangePct },
  ];
  const maxDaily = Math.max(1, ...data.daily.flatMap((d) => [d.before, d.during]));
  const shown = hovered != null ? data.daily.find((d) => d.day === hovered) : null;

  return (
    <div className="space-y-5 p-4">
      <div className="flex items-start gap-3 rounded-lg border p-3" style={{ borderColor: v.color }}>
        <v.icon size={18} color={v.color} className="mt-0.5 shrink-0" />
        <div className="space-y-1 text-sm">
          <p className="font-semibold" style={{ color: v.color }}>
            {v.title}
          </p>
          {data.messages.map((m, i) => (
            <p key={i} className="text-zinc-700">
              {m}
            </p>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-600">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: BEFORE }} /> Antes ({date(data.period.beforeFrom)} a{" "}
          {date(data.period.duringFrom)})
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: DURING }} /> Durante ({date(data.period.duringFrom)} a{" "}
          {date(data.period.duringTo)})
        </span>
        <span className="text-zinc-400">· {days} dia{days === 1 ? "" : "s"} em cada janela</span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {metrics.map((m) => {
          const max = Math.max(m.before, m.during, 0.0001);
          return (
            <div key={m.label} className="space-y-2">
              <p className="text-xs font-medium text-zinc-500">
                {m.label}
                {m.pct != null && (
                  <span className="ml-1.5 font-semibold" style={{ color: m.pct >= 0 ? STATUS.good : STATUS.critical }}>
                    {m.pct >= 0 ? "▲ +" : "▼ "}
                    {m.pct}%
                  </span>
                )}
              </p>
              {[
                { key: "Antes", value: m.before, color: BEFORE },
                { key: "Durante", value: m.during, color: DURING },
              ].map((row) => (
                <div key={row.key} className="flex items-center gap-2 text-xs">
                  <span className="w-14 text-zinc-500">{row.key}</span>
                  <span className="h-3 flex-1">
                    <span
                      className="block h-full rounded-r"
                      style={{ width: `${Math.max(0, (row.value / max) * 100)}%`, minWidth: row.value > 0 ? 2 : 0, background: row.color }}
                    />
                  </span>
                  <span className="w-20 text-right font-medium tabular-nums">{m.fmt(row.value)}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      {data.daily.length > 1 && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-zinc-500">
            Quantidade vendida por dia da janela{" "}
            <span className="font-normal text-zinc-400">
              {shown ? `· dia ${shown.day}: antes ${num(shown.before)}, durante ${num(shown.during)}` : "· passe o mouse para ver"}
            </span>
          </p>
          <div className="flex h-28 items-end gap-1 border-b" onMouseLeave={() => setHovered(null)}>
            {data.daily.map((d) => (
              <div
                key={d.day}
                className={`flex h-full flex-1 items-end justify-center gap-0.5 rounded-t ${hovered === d.day ? "bg-zinc-100" : ""}`}
                onMouseEnter={() => setHovered(d.day)}
                role="img"
                aria-label={`Dia ${d.day}: antes ${d.before}, durante ${d.during}`}
              >
                {[
                  { value: d.before, color: BEFORE },
                  { value: d.during, color: DURING },
                ].map((bar, i) => (
                  <span
                    key={i}
                    className="block rounded-t"
                    style={{
                      width: "min(10px, 45%)",
                      height: `${(bar.value / maxDaily) * 100}%`,
                      minHeight: bar.value > 0 ? 2 : 0,
                      background: bar.color,
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[10px] text-zinc-400">
            <span>dia 1</span>
            <span>dia {data.daily[data.daily.length - 1].day}</span>
          </div>
        </div>
      )}
    </div>
  );
}
