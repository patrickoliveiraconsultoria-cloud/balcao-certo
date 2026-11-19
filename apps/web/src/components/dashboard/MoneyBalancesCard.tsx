"use client";

import type { MoneyAccount, OwnerSummary } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { STATUS } from "@/lib/chartColors";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Saldos por conta (gavetas, cofre, bancos, com o dono) + alerta de
 * dinheiro com o dono sem prestação de contas (vermelho a partir de 7 dias).
 */
export function MoneyBalancesCard({ accounts, owner }: { accounts: MoneyAccount[] | null; owner: OwnerSummary | null }) {
  if (!accounts) return null;
  const active = accounts.filter((a) => a.active);
  const late = owner != null && owner.outstanding > 0 && owner.oldestDays != null && owner.oldestDays >= 7;

  return (
    <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-zinc-600">Saldos</h3>
        <Link href="/money-accounts" className="text-xs text-zinc-400 hover:text-zinc-700">
          contas e saldos
        </Link>
      </div>

      {owner && owner.outstanding > 0 && (
        <Link
          href="/money-accounts"
          className="flex items-center gap-2 rounded px-3 py-2 text-sm"
          style={{ background: late ? "#fdecea" : "#fff7e0", color: late ? STATUS.critical : undefined }}
        >
          <AlertTriangle size={15} color={late ? STATUS.critical : STATUS.warning} />
          <span>
            <b>{brl(owner.outstanding)}</b> com o dono sem prestação de contas
            {owner.oldestDays != null && ` há ${owner.oldestDays} dia${owner.oldestDays === 1 ? "" : "s"}`}
          </span>
        </Link>
      )}

      <ul className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {active.map((a) => (
          <li key={a.id} className="flex justify-between gap-3">
            <span className="text-zinc-600">{a.name}</span>
            <span className="font-medium tabular-nums" style={{ color: a.balance < 0 ? STATUS.critical : undefined }}>
              {brl(a.balance)}
            </span>
          </li>
        ))}
      </ul>
      {active.some((a) => a.kind === "drawer") && (
        <p className="text-xs text-zinc-400">Gavetas: saldo do último fechamento sincronizado.</p>
      )}
    </motion.div>
  );
}
