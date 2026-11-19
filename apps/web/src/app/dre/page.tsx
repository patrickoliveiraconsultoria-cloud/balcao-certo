"use client";

import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { getDre, type DreResult } from "@/lib/api";

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export default function DrePage() {
  const [month, setMonth] = useState(currentMonth());
  const [dre, setDre] = useState<DreResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getDre(month)
      .then(setDre)
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar o DRE"));
  }, [month]);

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-6 md:p-8">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl">DRE — fechamento do mês</h1>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="rounded border px-3 py-2 text-sm" />
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {dre && (
        <motion.div className="card-hero space-y-1 p-6" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
          <Line label="Receita de vendas" value={dre.revenue} />
          <Line label="(−) Custo de mercadoria vendida" value={-dre.cogs} />
          <div className="my-2 border-t" />
          <Line label="= Lucro bruto" value={dre.grossProfit} bold />
          <div className="my-2" />
          <Line label="(−) Despesas fixas" value={-dre.fixedExpense} />
          <Line label="(−) Despesas variáveis" value={-dre.variableExpense} />
          <Line label="(−) Taxas de adquirente" value={-dre.acquirerFee} />
          <div className="my-2 border-t" />
          <Line label="= Lucro líquido" value={dre.netProfit} bold highlight />
          {dre.ownerDraws > 0 && (
            <>
              <div className="my-2" />
              <Line label="(−) Retiradas dos sócios (uso pessoal)" value={-dre.ownerDraws} />
              <div className="my-2 border-t" />
              <Line label="= Resultado após retiradas" value={dre.netProfit - dre.ownerDraws} bold />
              <p className="pt-1 text-xs text-zinc-500">
                Retirada pessoal não é despesa da empresa: não muda o lucro, mas mostra quanto dele o dono levou.
              </p>
            </>
          )}
        </motion.div>
      )}
    </div>
  );
}

function Line({ label, value, bold, highlight }: { label: string; value: number; bold?: boolean; highlight?: boolean }) {
  const money = `R$ ${Math.abs(value).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const negative = value < 0;
  return (
    <div className={`flex items-center justify-between py-1.5 ${bold ? "text-base font-semibold" : "text-sm text-zinc-600"}`}>
      <span>{label}</span>
      <span
        className={highlight ? "font-display text-xl" : undefined}
        style={{ color: highlight ? (value >= 0 ? "var(--color-brand-accent)" : "var(--color-status-critical, #dc2626)") : negative ? "#b91c1c" : undefined }}
      >
        {negative ? "-" : ""}
        {money}
      </span>
    </div>
  );
}
