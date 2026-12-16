"use client";
import { ErrorState } from "@/components/ui/States";

import { motion } from "framer-motion";
import { ChevronDown, ChevronRight } from "lucide-react";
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
    <div className="page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">DRE — fechamento do mês</h1>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="rounded border px-3 py-2 text-sm" />
      </div>

      {error && <ErrorState message={error} compact />}

      {dre && (
        <motion.div className="card-hero space-y-1 p-6" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
          <Group label="Receita de vendas" value={dre.revenue} items={dre.details.revenue} />
          <Group label="(−) Impostos sobre vendas" value={-dre.salesTax} items={dre.details.sales_tax} hint="Simples / DAS" />
          <Group label="(−) Taxas de cartão e Pix" value={-dre.acquirerFee} items={dre.details.acquirer_fee} />
          <div className="my-2 border-t" />
          <Line label="= Receita líquida" value={dre.netRevenue} bold />
          <Group label="(−) Custo da mercadoria vendida (CMV)" value={-dre.cogs} items={dre.details.cogs} />
          <div className="my-2 border-t" />
          <Line label="= Lucro bruto" value={dre.grossProfit} bold />
          <div className="my-2" />
          <Group
            label="(−) Despesas variáveis"
            value={-dre.variableExpense}
            items={dre.details.variable_expense}
            hint="acompanham o movimento: freelancer, limpeza, descartáveis..."
          />
          <Group
            label="(−) Despesas fixas"
            value={-dre.fixedExpense}
            items={dre.details.fixed_expense}
            hint="não mudam com a venda: aluguel, energia, salários, contador..."
          />
          <div className="my-2 border-t" />
          <Line label="= Resultado da operação" value={dre.operatingProfit} bold />
          {dre.nonrecurringExpense > 0 && (
            <Group
              label="(−) Despesas não recorrentes"
              value={-dre.nonrecurringExpense}
              items={dre.details.nonrecurring_expense}
              hint="não se repetem todo mês: advogado, multa..."
            />
          )}
          <div className="my-2 border-t" />
          <Line label="= Lucro líquido" value={dre.netProfit} bold highlight />
          {(dre.ownerDraws > 0 || dre.loanPayments > 0 || dre.loanReceived > 0 || dre.ownerContributions > 0) && (
            <>
              <div className="my-2" />
              <p className="pt-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Fora do resultado (mexe no caixa)</p>
              {dre.ownerDraws > 0 && <Line label="(−) Pró-labore / retiradas do dono" value={-dre.ownerDraws} />}
              {dre.loanPayments > 0 && <Line label="(−) Parcelas de empréstimo pagas" value={-dre.loanPayments} />}
              {dre.loanReceived > 0 && <Line label="(+) Empréstimo recebido" value={dre.loanReceived} />}
              {dre.ownerContributions > 0 && <Line label="(+) Aporte do dono" value={dre.ownerContributions} />}
              <div className="my-2 border-t" />
              <Line
                label="= Sobra de caixa do mês"
                value={dre.netProfit - dre.ownerDraws - dre.loanPayments + dre.loanReceived + dre.ownerContributions}
                bold
              />
              <p className="pt-1 text-xs text-zinc-500">
                Pró-labore, empréstimo e aporte não são despesa nem receita da loja: não mudam o lucro, mas mostram para onde foi o
                dinheiro que sobrou.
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

/** Linha do DRE que abre para mostrar cada categoria (aluguel, energia, freelancer...). */
function Group({ label, value, items, hint }: { label: string; value: number; items?: { name: string; total: number }[]; hint?: string }) {
  const [open, setOpen] = useState(false);
  const list = (items ?? []).filter((i) => Math.abs(i.total) >= 0.005);
  const canOpen = list.length > 1 || (list.length === 1 && Math.abs(list[0].total - Math.abs(value)) >= 0.005);
  return (
    <div>
      <button
        type="button"
        onClick={() => canOpen && setOpen((o) => !o)}
        className={`w-full text-left ${canOpen ? "cursor-pointer" : "cursor-default"}`}
        title={canOpen ? "Ver por categoria" : undefined}
      >
        <div className="flex items-center gap-1">
          <span className="w-4 text-zinc-400">{canOpen ? open ? <ChevronDown size={14} /> : <ChevronRight size={14} /> : null}</span>
          <div className="flex-1">
            <Line label={label} value={value} />
          </div>
        </div>
        {hint && !open && <p className="-mt-1 pl-5 text-xs text-zinc-400">{hint}</p>}
      </button>
      {open && (
        <div className="mb-1 ml-5 border-l pl-3">
          {list.map((i) => (
            <div key={i.name} className="flex justify-between py-0.5 text-xs text-zinc-500">
              <span>{i.name}</span>
              <span className="tabular-nums">R$ {i.total.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
