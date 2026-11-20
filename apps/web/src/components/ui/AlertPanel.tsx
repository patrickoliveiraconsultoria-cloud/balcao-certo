"use client";

import { AlertTriangle, ChevronDown, Info, OctagonAlert } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

type Tone = "critical" | "warning" | "info";

const TONE: Record<Tone, { color: string; soft: string; Icon: typeof AlertTriangle }> = {
  critical: { color: "var(--danger)", soft: "var(--danger-soft)", Icon: OctagonAlert },
  warning: { color: "var(--warning)", soft: "var(--warning-soft)", Icon: AlertTriangle },
  info: { color: "#3f3c37", soft: "var(--surface-sunken)", Icon: Info },
};

/**
 * Alerta do Início: uma linha compacta (o que é, quanto, link pra resolver)
 * que abre o detalhe só quando a pessoa clica. Vários alertas empilhados
 * ficam legíveis sem empurrar as vendas pra fora da tela. A cor diz a
 * gravidade, mas o ícone e o texto também — cor nunca é o único sinal.
 */
export function AlertPanel({
  tone,
  title,
  summary,
  href,
  hrefLabel,
  children,
  defaultOpen = false,
}: {
  tone: Tone;
  title: ReactNode;
  summary?: ReactNode;
  href?: string;
  hrefLabel?: string;
  children?: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const t = TONE[tone];

  return (
    <section className="card overflow-hidden" style={{ borderLeft: `4px solid ${t.color}` }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
        <t.Icon size={17} style={{ color: t.color }} className="shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold" style={{ color: t.color }}>
            {title}
          </p>
          {summary && <p className="text-xs text-muted">{summary}</p>}
        </div>
        <div className="flex items-center gap-1">
          {href && (
            <Link href={href} className="btn-ghost btn-sm">
              {hrefLabel ?? "Abrir"}
            </Link>
          )}
          {children && (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              className="btn-ghost btn-sm"
              aria-expanded={open}
            >
              {open ? "Ocultar" : "Ver detalhes"}
              <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
            </button>
          )}
        </div>
      </div>
      {open && children && (
        <div className="border-t px-4 py-3" style={{ background: `color-mix(in srgb, ${t.soft} 45%, white)` }}>
          {children}
        </div>
      )}
    </section>
  );
}
