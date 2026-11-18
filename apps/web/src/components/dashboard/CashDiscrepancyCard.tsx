"use client";

import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { PAYMENT_METHOD_LABEL, STATUS } from "@/lib/chartColors";
import type { CashDiscrepancy } from "@/lib/dashboard";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function signed(diff: number) {
  return diff < 0 ? `falta ${brl(Math.abs(diff))}` : `sobra ${brl(diff)}`;
}

/**
 * Alerta de quebra de caixa: fechamentos com sobra/falta nos últimos 30
 * dias, com onde foi a diferença, quem abriu/fechou e a justificativa
 * escrita no PDV. Sem quebras, vira uma linha discreta de "tudo certo".
 */
export function CashDiscrepancyCard({ items, days }: { items: CashDiscrepancy[] | null; days: number }) {
  if (!items) return null;

  if (items.length === 0) {
    return (
      <div className="card flex items-center gap-2 px-5 py-3 text-sm text-zinc-600">
        <CheckCircle2 size={16} color={STATUS.good} />
        Nenhuma quebra de caixa nos últimos {days} dias.
      </div>
    );
  }

  const net = items.reduce((sum, i) => sum + i.totalDifference, 0);
  const shortages = items.filter((i) => i.totalDifference < 0).length;

  return (
    <motion.div
      className="card p-5"
      style={{ borderColor: STATUS.critical, borderWidth: 1 }}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold" style={{ color: STATUS.critical }}>
            <AlertTriangle size={16} /> Quebra de caixa — {items.length} fechamento{items.length === 1 ? "" : "s"} com diferença
          </h3>
          <p className="mt-1 text-xs text-zinc-500">
            Últimos {days} dias · {shortages} com falta · saldo {net < 0 ? "negativo" : "positivo"} de {brl(Math.abs(net))}
          </p>
        </div>
        <Link href="/reports" className="text-xs text-zinc-400 hover:text-zinc-700">
          histórico de fechamentos
        </Link>
      </div>

      <ul className="divide-y">
        {items.slice(0, 6).map((c) => (
          <li key={c.id} className="py-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">
                {new Date(c.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                {" · "}
                {c.terminalLabel}
                <span className="font-normal text-zinc-500">
                  {" · "}
                  {c.openedBy && c.openedBy !== c.closedBy ? `aberto por ${c.openedBy}, fechado por ` : "fechado por "}
                  {c.closedBy ?? "—"}
                </span>
              </span>
              <span className="font-semibold" style={{ color: c.totalDifference < 0 ? STATUS.critical : undefined }}>
                {c.totalDifference < 0 ? "▼ " : "▲ "}
                {signed(c.totalDifference)}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600">
              {c.lines.map((l, i) => (
                <span key={i}>
                  {PAYMENT_METHOD_LABEL[l.method] ?? l.method}
                  {l.cardBrand ? ` ${l.cardBrand}` : ""}: {signed(l.difference)}{" "}
                  <span className="text-zinc-400">
                    (esperado {brl(l.expectedAmount)}, contado {brl(l.countedAmount)})
                  </span>
                </span>
              ))}
            </div>
            <p className="mt-1 text-xs italic text-zinc-500">
              {c.note ? `“${c.note}”` : "Sem justificativa (fechamento anterior à regra)"}
            </p>
          </li>
        ))}
      </ul>
      {items.length > 6 && (
        <p className="mt-2 text-xs text-zinc-500">
          + {items.length - 6} outro(s) — veja todos no histórico de fechamentos.
        </p>
      )}
    </motion.div>
  );
}
