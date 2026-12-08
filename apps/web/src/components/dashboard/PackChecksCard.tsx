"use client";

import { AlertPanel } from "@/components/ui/AlertPanel";
import type { PackCheck } from "@/lib/api";
import { DismissButton } from "./DismissButton";

const num = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const when = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Pistas do que pode ter acontecido, a partir do tamanho e do sinal da diferença. */
function hint(c: PackCheck) {
  const unit = c.isBottle ? "ml" : "un";
  if (c.delta > 0) {
    return `Tinha ${num(c.delta)} ${unit} a mais do que o sistema: venda lançada a mais, item lançado no produto errado, ou entrada de estoque não registrada.`;
  }
  const missing = -c.delta;
  if (c.isBottle) {
    return `Faltaram ${num(missing)} ml: dose servida maior que a do cadastro, dose não lançada, ou bebida derramada/consumida.`;
  }
  return `Faltaram ${num(missing)} un: venda não lançada no caixa, unidade dada/perdida, ou contagem anterior errada.`;
}

/**
 * Conferências do caixa ("ainda tenho aberto"): o operador viu na prateleira um
 * número diferente do sistema. Mostra quanto foi vendido desde a última abertura
 * pra ajudar a achar a falha.
 */
export function PackChecksCard({ items, onDismiss }: { items: PackCheck[]; onDismiss: (key: string) => Promise<void> }) {
  if (items.length === 0) return null;
  const missing = items.filter((i) => i.delta < 0).length;
  return (
    <AlertPanel
      tone={missing > 0 ? "warning" : "info"}
      title={`Conferência no caixa: ${items.length} diferença${items.length === 1 ? "" : "s"} em soltos/garrafas abertas`}
      summary={`${missing} com falta · o operador informou um número diferente do sistema`}
      href="/packs"
      hrefLabel="Abrir e doses"
    >
      <ul className="divide-y">
        {items.map((c) => {
          const unit = c.isBottle ? "ml" : "un";
          return (
            <li key={c.id} className="py-2.5 text-sm first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">
                  {c.name} <span className="font-normal text-muted">· {when(c.at)}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-semibold tabular-nums" style={{ color: c.delta < 0 ? "var(--danger)" : undefined }}>
                    {c.delta < 0 ? "falta" : "sobra"} {num(Math.abs(c.delta))} {unit}
                  </span>
                  <DismissButton onDismiss={() => onDismiss(`check:${c.id}`)} />
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-600">
                {c.openedAt
                  ? `Desde a abertura em ${when(c.openedAt)} (${num(c.openedQty ?? 0)} ${unit}), foram vendidos ${num(c.soldSince)} ${unit}.`
                  : `Nas 24 h antes foram vendidos ${num(c.soldSince)} ${unit} (sem abertura registrada antes).`}{" "}
                {hint(c)}
              </p>
              {c.reason && <p className="mt-0.5 text-xs italic text-muted">{c.reason}</p>}
            </li>
          );
        })}
      </ul>
    </AlertPanel>
  );
}
