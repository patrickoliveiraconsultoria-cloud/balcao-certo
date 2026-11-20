"use client";

import { motion } from "framer-motion";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { brl, pct } from "@/lib/format";
import { AnimatedNumber } from "./AnimatedNumber";

/**
 * Venda do período + comparação com o período anterior ATÉ O MESMO PONTO
 * (o backend já compara "ontem até esta hora", não o dia inteiro).
 */
export function KpiCard({
  label,
  total,
  previousTotal,
  previousLabel,
  changePercent,
  delay = 0,
}: {
  label: string;
  total: number;
  previousTotal: number;
  previousLabel: string;
  changePercent: number | null;
  delay?: number;
}) {
  const trend = changePercent == null ? "flat" : changePercent > 0.5 ? "up" : changePercent < -0.5 ? "down" : "flat";
  const trendColor = trend === "up" ? "#006300" : trend === "down" ? "#d03b3b" : "#6f6a62";
  const TrendIcon = trend === "up" ? TrendingUp : trend === "down" ? TrendingDown : Minus;

  return (
    <motion.div
      className="card-hero p-6"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
    >
      <p className="text-sm" style={{ color: "var(--text-muted)" }}>
        {label}
      </p>
      <p className="font-display mt-1.5 text-4xl tabular-nums" style={{ color: "var(--color-brand-primary)" }}>
        <AnimatedNumber value={total} format={brl} />
      </p>
      <p className="mt-3 flex flex-wrap items-center gap-x-1.5 text-sm">
        {changePercent == null ? (
          <span style={{ color: "var(--text-muted)" }}>sem vendas {previousLabel} para comparar</span>
        ) : (
          <>
            <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap" style={{ color: trendColor }}>
              <TrendIcon size={15} aria-hidden />
              {pct(changePercent, true)}
            </span>
            <span className="whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
              vs {brl(previousTotal)} {previousLabel}
            </span>
          </>
        )}
      </p>
    </motion.div>
  );
}
