import { Camera, Check, ChevronDown, FileText, OctagonAlert, TriangleAlert, Wifi, WifiOff } from "lucide-react";

/*
 * Recortes das telas reais do sistema, recriados em HTML (nítidos em
 * qualquer tela). Dados de uma LOJA DE DEMONSTRAÇÃO — ilustram como a tela
 * é, não resultados de cliente.
 */

function Frame({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <figure className={`screen ${className}`}>
      <div className="screen-bar" aria-hidden>
        <span />
        <span />
        <span />
        <p className="ml-2 text-[11px] font-medium text-muted">{label}</p>
      </div>
      {children}
      <figcaption className="sr-only">{label} — tela do sistema com dados de demonstração</figcaption>
    </figure>
  );
}

const money = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Abertura: Início do painel (vendas + alertas + venda por dia). */
export function DashboardMock() {
  const bars = [62, 48, 71, 55, 90, 100, 34, 58, 66, 52, 77, 95, 88, 40];
  return (
    <Frame label="Painel · Início">
      <div className="space-y-3 p-4 sm:p-5">
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {[
            ["Hoje", 1842.5, "+12,4%"],
            ["Semana", 9310.8, "+6,1%"],
            ["Mês", 31877.2, "+3,8%"],
          ].map(([l, v, c]) => (
            <div key={l as string} className="rounded-xl border p-2.5 sm:p-3">
              <p className="text-[10px] text-muted sm:text-xs">Venda {(l as string).toLowerCase()}</p>
              <p className="font-display text-[15px] font-semibold tabular-nums sm:text-xl">{money(v as number)}</p>
              <p className="text-[10px] font-medium text-bottle sm:text-xs">{c as string}</p>
            </div>
          ))}
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 rounded-lg border border-l-4 px-3 py-2" style={{ borderLeftColor: "var(--danger)" }}>
            <OctagonAlert size={14} className="shrink-0 text-danger" aria-hidden />
            <p className="min-w-0 flex-1 truncate text-[11px] font-semibold text-danger sm:text-xs">
              Quebra de caixa: falta de R$ 20,00 no Caixa 2
            </p>
            <ChevronDown size={13} className="text-muted" aria-hidden />
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-l-4 px-3 py-2" style={{ borderLeftColor: "var(--amber)" }}>
            <TriangleAlert size={14} className="shrink-0 text-amber-ink" aria-hidden />
            <p className="min-w-0 flex-1 truncate text-[11px] font-semibold text-amber-ink sm:text-xs">
              Estoque negativo: 2 produtos vendidos sem estoque
            </p>
            <ChevronDown size={13} className="text-muted" aria-hidden />
          </div>
        </div>
        <div className="rounded-xl border p-3">
          <p className="mb-2 text-[11px] font-semibold text-ink-2 sm:text-xs">Vendas por dia — últimos 14 dias</p>
          <div className="flex h-20 items-end gap-1 sm:h-24">
            {bars.map((h, i) => (
              <div
                key={i}
                className="flex-1 rounded-t-[3px]"
                style={{ height: `${h}%`, background: "#2a78d6", opacity: i === bars.length - 1 ? 0.45 : 1 }}
              />
            ))}
          </div>
        </div>
      </div>
    </Frame>
  );
}

/** Dinheiro: fechamento às cegas com diferença e justificativa. */
export function CashClosingMock() {
  return (
    <Frame label="Caixa · Fechamento">
      <div className="space-y-3 p-5">
        <p className="text-sm font-semibold">Conte o dinheiro da gaveta</p>
        <p className="text-xs text-muted">O operador não vê quanto deveria ter — só digita o que contou.</p>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-lg border px-3 py-2">
            <p className="text-[11px] text-muted">Contado</p>
            <p className="font-semibold tabular-nums">R$ 812,00</p>
          </div>
          <div className="rounded-lg border px-3 py-2" style={{ background: "#fdf0ef" }}>
            <p className="text-[11px] text-muted">Diferença</p>
            <p className="font-semibold tabular-nums text-danger">falta R$ 20,00</p>
          </div>
        </div>
        <div className="rounded-lg border px-3 py-2 text-xs">
          <p className="text-[11px] text-muted">Justificativa (obrigatória com diferença)</p>
          <p className="mt-0.5 italic text-ink-2">“Troco errado para cliente das 21h”</p>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-bottle">
          <Check size={14} aria-hidden /> Resumo enviado por e-mail para o dono
        </p>
      </div>
    </Frame>
  );
}

/** Dinheiro: retiradas do dono e prestação de contas. */
export function OwnerMoneyMock() {
  const rows: [string, string, string][] = [
    ["Gaveta → Cofre", "R$ 600,00", "fim do turno"],
    ["Retirada do dono", "R$ 400,00", "sem destino"],
    ["Pago: fornecedor de gelo", "R$ 180,00", "prestado"],
  ];
  return (
    <Frame label="Painel · Contas e saldos">
      <div className="space-y-3 p-5">
        <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ background: "#fff7e0" }}>
          <TriangleAlert size={14} className="shrink-0 text-amber-ink" aria-hidden />
          <span>
            <b>R$ 400,00</b> com o dono sem prestação de contas há 3 dias
          </span>
        </div>
        <ul className="divide-y text-xs">
          {rows.map(([a, b, c]) => (
            <li key={a} className="flex items-center justify-between gap-3 py-2">
              <span>
                {a}
                <span className="block text-[11px] text-muted">{c}</span>
              </span>
              <span className="font-semibold tabular-nums">{b}</span>
            </li>
          ))}
        </ul>
      </div>
    </Frame>
  );
}

/** Estoque: compra lançada pela foto da nota. */
export function InvoicePhotoMock() {
  const items: [string, string, string][] = [
    ["Cerveja Lata 350ml cx/12", "10 cx", "R$ 38,90"],
    ["Água Mineral 500ml cx/12", "6 cx", "R$ 14,40"],
    ["Energético 250ml cx/6", "4 cx", "R$ 41,70"],
  ];
  return (
    <Frame label="Painel · Compras · Nota por foto">
      <div className="grid gap-4 p-5 sm:grid-cols-[120px_1fr]">
        <div
          className="flex aspect-[3/4] flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-center text-[11px] text-muted"
          style={{ background: "var(--paper-2)" }}
        >
          <Camera size={22} aria-hidden />
          foto da nota
          <span className="flex items-center gap-1 text-[10px]">
            <FileText size={11} aria-hidden /> ou PDF
          </span>
        </div>
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-semibold">A IA leu 3 itens — confira e lance</p>
          <ul className="divide-y rounded-lg border text-[11px]">
            {items.map(([n, q, p]) => (
              <li key={n} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                <span className="min-w-0 truncate">{n}</span>
                <span className="shrink-0 tabular-nums text-muted">
                  {q} · {p}
                </span>
              </li>
            ))}
          </ul>
          <p className="flex items-center gap-1.5 text-[11px] text-bottle">
            <Check size={13} aria-hidden /> Entra no estoque, atualiza o custo e cria a conta a pagar
          </p>
        </div>
      </div>
    </Frame>
  );
}

/** Lucro: resultado de promoção antes x durante. */
export function PromoMock() {
  const rows: [string, number, number][] = [
    ["Vendido por dia", 40, 85],
    ["Faturamento por dia", 55, 78],
    ["Lucro por dia", 60, 52],
  ];
  return (
    <Frame label="Painel · Promoções · Resultado">
      <div className="space-y-3 p-5">
        <div className="flex gap-4 text-[11px] text-muted">
          <span className="flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-sm" style={{ background: "#2a78d6" }} /> antes
          </span>
          <span className="flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-sm" style={{ background: "#eb6834" }} /> durante
          </span>
        </div>
        {rows.map(([l, a, d]) => (
          <div key={l} className="space-y-1">
            <p className="text-xs">{l}</p>
            <div className="h-2 rounded-full" style={{ width: `${a}%`, background: "#2a78d6" }} />
            <div className="h-2 rounded-full" style={{ width: `${d}%`, background: "#eb6834" }} />
          </div>
        ))}
        <p className="rounded-lg px-3 py-2 text-xs" style={{ background: "var(--paper-2)" }}>
          Vendeu o dobro, mas o lucro por dia caiu. O desconto está alto demais.
        </p>
      </div>
    </Frame>
  );
}

/** Funciona sempre: PDV offline sincronizando. */
export function OfflineMock() {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-2xl border border-white/15 bg-white/5 p-5">
        <WifiOff size={20} className="text-amber" aria-hidden />
        <p className="mt-3 font-semibold text-white">Internet caiu</p>
        <p className="mt-1 text-sm text-white/70">O caixa continua vendendo, abrindo comanda e fechando turno normalmente.</p>
      </div>
      <div className="rounded-2xl border border-white/15 bg-white/5 p-5">
        <Wifi size={20} className="text-amber" aria-hidden />
        <p className="mt-3 font-semibold text-white">Internet voltou</p>
        <p className="mt-1 text-sm text-white/70">Tudo sobe sozinho para o painel, sem venda duplicada e sem perder nada.</p>
      </div>
    </div>
  );
}
