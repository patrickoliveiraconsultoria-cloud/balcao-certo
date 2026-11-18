"use client";

import { motion } from "framer-motion";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { AnimatedNumber } from "./AnimatedNumber";

const currency = (n: number) => `R$ ${n.toFixed(2)}`;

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
  const trendColor = trend === "up" ? "#006300" : trend === "down" ? "#d03b3b" : "#898781";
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
      <p className="font-display mt-1.5 text-4xl" style={{ color: "var(--color-brand-primary)" }}>
        <AnimatedNumber value={total} format={currency} />
      </p>
      <div className="mt-3 flex items-center gap-1.5 text-sm font-medium" style={{ color: trendColor }}>
        <TrendIcon size={15} />
        <span>{changePercent == null ? "vendas começaram agora" : `${changePercent > 0 ? "+" : ""}${changePercent.toFixed(1)}%`}</span>
        <span className="font-normal" style={{ color: "var(--text-muted)" }}>
          · {currency(previousTotal)} {previousLabel}
        </span>
      </div>
    </motion.div>
  );
}
