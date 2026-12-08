"use client";

import { AlertPanel } from "@/components/ui/AlertPanel";
import { PAYMENT_METHOD_LABEL } from "@/lib/chartColors";
import type { CashDiscrepancy } from "@/lib/dashboard";
import { brl } from "@/lib/format";
import { DismissButton } from "./DismissButton";

function signed(diff: number) {
  return diff < 0 ? `falta ${brl(Math.abs(diff))}` : `sobra ${brl(diff)}`;
}

function who(c: CashDiscrepancy) {
  if (!c.closedBy && !c.openedBy) return null;
  if (c.openedBy && c.closedBy && c.openedBy !== c.closedBy) return `aberto por ${c.openedBy}, fechado por ${c.closedBy}`;
  return `fechado por ${c.closedBy ?? c.openedBy}`;
}

/**
 * Alerta de quebra de caixa: fechamentos com sobra/falta nos últimos 30
 * dias, com onde foi a diferença, quem abriu/fechou e a justificativa
 * escrita no PDV. Sem quebras, não aparece (o Início mostra "tudo em ordem").
 */
export function CashDiscrepancyCard({
  items,
  days,
  onDismiss,
}: {
  items: CashDiscrepancy[] | null;
  days: number;
  onDismiss?: (key: string) => Promise<void>;
}) {
  if (!items || items.length === 0) return null;

  const net = items.reduce((sum, i) => sum + i.totalDifference, 0);
  const shortages = items.filter((i) => i.totalDifference < 0).length;

  return (
    <AlertPanel
      tone={shortages > 0 ? "critical" : "warning"}
      title={`Quebra de caixa: ${items.length} fechamento${items.length === 1 ? "" : "s"} com diferença`}
      summary={`Últimos ${days} dias · ${shortages} com falta · saldo ${net < 0 ? "negativo" : "positivo"} de ${brl(Math.abs(net))}`}
      href="/reports"
      hrefLabel="Histórico"
    >
      <ul className="divide-y">
        {items.slice(0, 6).map((c) => {
          const by = who(c);
          return (
            <li key={c.id} className="py-2.5 text-sm first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">
                  {new Date(c.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                  {" · "}
                  {c.terminalLabel}
                  {by && <span className="font-normal text-muted"> · {by}</span>}
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-semibold tabular-nums" style={{ color: c.totalDifference < 0 ? "var(--danger)" : undefined }}>
                    {signed(c.totalDifference)}
                  </span>
                  {onDismiss && <DismissButton onDismiss={() => onDismiss(`cash:${c.id}`)} />}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600">
                {c.lines.map((l, i) => (
                  <span key={i}>
                    {PAYMENT_METHOD_LABEL[l.method] ?? l.method}
                    {l.cardBrand ? ` ${l.cardBrand}` : ""}: {signed(l.difference)}{" "}
                    <span className="text-muted">
                      (esperado {brl(l.expectedAmount)}, contado {brl(l.countedAmount)})
                    </span>
                  </span>
                ))}
              </div>
              <p className="mt-1 text-xs italic text-muted">
                {c.note ? `“${c.note}”` : "Sem justificativa (fechamento anterior à regra)"}
              </p>
            </li>
          );
        })}
      </ul>
      {items.length > 6 && (
        <p className="mt-2 text-xs text-muted">+ {items.length - 6} outro(s) no histórico de fechamentos.</p>
      )}
    </AlertPanel>
  );
}
