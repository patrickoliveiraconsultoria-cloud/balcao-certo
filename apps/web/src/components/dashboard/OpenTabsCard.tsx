"use client";

import { AlertPanel } from "@/components/ui/AlertPanel";
import type { OpenTabAlert } from "@/lib/api";
import { brl } from "@/lib/format";
import { DismissButton } from "./DismissButton";

/** Comandas que ficaram abertas de um dia pro outro: cobrar o cliente ou excluir no caixa. */
export function OpenTabsCard({ items, onDismiss }: { items: OpenTabAlert[]; onDismiss: (key: string) => Promise<void> }) {
  if (items.length === 0) return null;
  const total = items.reduce((s, i) => s + i.total, 0);
  return (
    <AlertPanel
      tone="warning"
      title={`Comandas pendentes: ${items.length} aberta${items.length === 1 ? "" : "s"} há mais de um turno`}
      summary={`${brl(total)} a receber · o motivo escrito no fechamento do caixa aparece no histórico de fechamentos`}
    >
      <ul className="divide-y">
        {items.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0">
            <span>
              <span className="font-medium">{t.tabLabel ?? "Comanda"}</span>
              <span className="text-muted">
                {" · aberta "}
                {new Date(t.openedAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                {t.employeeName ? ` por ${t.employeeName}` : ""}
                {t.terminalLabel ? ` · ${t.terminalLabel}` : ""}
              </span>
            </span>
            <span className="flex items-center gap-3">
              <span className="font-semibold tabular-nums">{brl(t.total)}</span>
              <DismissButton label="Visto" onDismiss={() => onDismiss(`tab:${t.id}`)} />
            </span>
          </li>
        ))}
      </ul>
    </AlertPanel>
  );
}
