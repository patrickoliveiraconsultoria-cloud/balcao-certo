"use client";

import type { AccountPayableReceivable } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { AlertTriangle, CalendarClock } from "lucide-react";
import Link from "next/link";
import { formatDateOnly } from "@/lib/api";
import { STATUS } from "@/lib/chartColors";
import type { AccountsSummary } from "@/lib/api";

export function UpcomingAccountsCard({ summary, upcoming }: { summary: AccountsSummary | null; upcoming: AccountPayableReceivable[] }) {
  const totalOverdue = summary?.payable.overdue ?? 0;

  return (
    <motion.div className="card p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.4 }}>
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-zinc-600">Contas a vencer</h3>
        <Link href="/accounts" className="text-xs text-zinc-400 hover:text-zinc-700">
          ver tudo
        </Link>
      </div>

      {totalOverdue > 0 && (
        <p className="mb-3 flex items-center gap-1.5 text-sm font-medium" style={{ color: STATUS.critical }}>
          <AlertTriangle size={14} /> R$ {totalOverdue.toFixed(2)} vencido
        </p>
      )}

      {upcoming.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">Nenhuma conta a vencer nos próximos dias. 🎉</p>
      ) : (
        <ul className="space-y-2">
          {upcoming.map((a) => {
            const isOverdue = a.dueDate.slice(0, 10) < new Date().toISOString().slice(0, 10);
            return (
              <li key={a.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2">
                  <CalendarClock size={14} color={isOverdue ? STATUS.critical : STATUS.warning} />
                  {a.counterpartyName ?? a.dreCategory}
                </span>
                <span className="font-medium" style={{ color: isOverdue ? STATUS.critical : undefined }}>
                  R$ {(a.amount - a.paidAmount).toFixed(2)} · {formatDateOnly(a.dueDate)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </motion.div>
  );
}
