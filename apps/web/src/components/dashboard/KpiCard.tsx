"use client";

import { motion } from "framer-motion";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { AnimatedNumber } from "./AnimatedNumber";

const currency = (n: number) => `R$ ${n.toFixed(2)}`;

export function KpiCard({
  label,
  total,
  changePercent,
  delay = 0,
}: {
  label: string;
  total: number;
  changePercent: number | null;
  delay?: number;
}) {
  const trend = changePercent == null ? "flat" : changePercent > 0.5 ? "up" : changePercent < -0.5 ? "down" : "flat";
  const trendColor = trend === "up" ? "#006300" : trend === "down" ? "#d03b3b" : "#898781";
  const TrendIcon = trend === "up" ? TrendingUp : trend === "down" ? TrendingDown : Minus;

  return (
    <motion.div
      className="card p-5"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
    >
      <p className="text-xs font-medium tracking-wide text-zinc-500 uppercase">{label}</p>
      <p className="mt-1 text-3xl font-bold" style={{ color: "var(--color-brand-primary)" }}>
        <AnimatedNumber value={total} format={currency} />
      </p>
      <div className="mt-2 flex items-center gap-1 text-sm font-medium" style={{ color: trendColor }}>
        <TrendIcon size={15} />
        <span>
          {changePercent == null
            ? "sem período anterior pra comparar"
            : `${changePercent > 0 ? "+" : ""}${changePercent.toFixed(1)}% vs período anterior`}
        </span>
      </div>
    </motion.div>
  );
}
