import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { METHOD_LABELS } from "../components/PaymentPanel";
import type { PaymentInput, TodayDashboard } from "../types";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/**
 * Tela "Hoje" do PDV: quanto já vendeu, comparado com ontem no mesmo
 * horário, como entrou (forma de pagamento) e quando (por hora). Só este
 * caixa — o painel web mostra a loja inteira, já sincronizada.
 */
export function DashboardScreen() {
  const [data, setData] = useState<TodayDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = () =>
      invoke<TodayDashboard>("get_today_dashboard")
        .then((d) => {
          setData(d);
          setError(null);
        })
        .catch((err) => setError(typeof err === "string" ? err : "Erro ao carregar o resumo do dia"));
    load();
    const interval = setInterval(load, 15000);
    return () => clearInterval(interval);
  }, []);

  if (error) return <p style={{ color: "var(--danger)", padding: 20 }}>{error}</p>;
  if (!data) return <p style={{ color: "var(--text-muted)", padding: 20 }}>Carregando...</p>;

  const ticket = data.salesCount > 0 ? data.total / data.salesCount : 0;

  return (
    <div className="dash stack" style={{ padding: 20, gap: 16 }}>
      <div className="dash-kpis">
        <div className="card dash-hero">
          <span className="dash-label">Vendido hoje</span>
          <span className="dash-hero-value">{brl(data.total)}</span>
          <Delta current={data.total} previous={data.yesterdaySameTimeTotal} />
        </div>
        <Tile label="Vendas fechadas" value={String(data.salesCount)} />
        <Tile label="Ticket médio" value={data.salesCount > 0 ? brl(ticket) : "—"} />
        <Tile
          label="Comandas em aberto"
          value={brl(data.openTabsTotal)}
          note={`${data.openTabsCount} comanda${data.openTabsCount === 1 ? "" : "s"} · ainda não entrou no caixa`}
        />
      </div>

      <div className="dash-grid">
        <section className="card stack" style={{ gap: 12 }}>
          <h3 style={{ margin: 0 }}>Por forma de pagamento</h3>
          <MethodBars rows={data.byMethod} />
        </section>

        <section className="card stack" style={{ gap: 12 }}>
          <h3 style={{ margin: 0 }}>Vendas por hora</h3>
          <HourColumns rows={data.byHour} />
        </section>
      </div>

      <section className="card" style={{ padding: 0, overflow: "hidden" }}>
        <h3 style={{ margin: 0, padding: "14px 16px 6px" }}>Mais vendidos hoje</h3>
        <table>
          <thead>
            <tr>
              <th>Produto</th>
              <th className="num">Qtd</th>
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {data.topProducts.length === 0 && (
              <tr>
                <td colSpan={3} style={{ textAlign: "center", color: "var(--text-muted)", padding: 20 }}>
                  Nenhuma venda fechada hoje ainda.
                </td>
              </tr>
            )}
            {data.topProducts.map((p) => (
              <tr key={p.name}>
                <td>{p.name}</td>
                <td className="num">{p.quantity.toLocaleString("pt-BR")}</td>
                <td className="num">{brl(p.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", margin: 0 }}>
        Números só deste caixa, atualizados a cada 15 segundos. O painel web mostra a loja inteira, já sincronizada.
      </p>
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card dash-tile">
      <span className="dash-label">{label}</span>
      <span className="dash-tile-value">{value}</span>
      {note && <span className="dash-note">{note}</span>}
    </div>
  );
}

/** Variação vs. ontem até o mesmo horário — sinal + seta, nunca só a cor. */
function Delta({ current, previous }: { current: number; previous: number }) {
  if (previous <= 0) {
    return <span className="dash-note">Ontem até este horário: sem vendas</span>;
  }
  const change = ((current - previous) / previous) * 100;
  const up = change >= 0;
  return (
    <span className="dash-note">
      <strong style={{ color: up ? "var(--success)" : "var(--danger)" }}>
        {up ? "▲ +" : "▼ "}
        {change.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%
      </strong>{" "}
      vs. ontem até este horário ({brl(previous)})
    </span>
  );
}

function MethodBars({ rows }: { rows: TodayDashboard["byMethod"] }) {
  const whole = rows.reduce((sum, r) => sum + r.total, 0);
  const max = Math.max(...rows.map((r) => r.total), 0);
  if (rows.length === 0) return <p className="dash-empty">Nenhum pagamento lançado hoje.</p>;

  return (
    <div className="stack" style={{ gap: 10 }} role="list">
      {rows.map((r) => {
        const label = METHOD_LABELS[r.method as PaymentInput["method"]] ?? r.method;
        return (
          <div
            key={r.method}
            className="dash-hbar"
            role="listitem"
            title={`${label}: ${brl(r.total)} em ${r.count} pagamento${r.count === 1 ? "" : "s"} (${pct(r.total, whole)}%)`}
          >
            <span className="dash-hbar-label">{label}</span>
            <span className="dash-hbar-track">
              <span className="dash-hbar-fill" style={{ width: `${max > 0 ? (r.total / max) * 100 : 0}%` }} />
            </span>
            <span className="dash-hbar-value">
              {brl(r.total)} <span className="dash-muted">· {pct(r.total, whole)}%</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function HourColumns({ rows }: { rows: TodayDashboard["byHour"] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (rows.length === 0) return <p className="dash-empty">Nenhuma venda fechada hoje ainda.</p>;

  // Eixo contínuo da primeira hora com venda até a hora atual — horas sem
  // venda aparecem vazias em vez de sumir (o buraco também é informação).
  const nowHour = new Date().getHours();
  const first = Math.min(rows[0].hour, nowHour);
  const last = Math.max(rows[rows.length - 1].hour, nowHour);
  const byHour = new Map(rows.map((r) => [r.hour, r]));
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const max = Math.max(...rows.map((r) => r.total));
  const peak = rows.find((r) => r.total === max)?.hour;
  const shown = hovered != null ? byHour.get(hovered) : undefined;

  return (
    <div className="dash-cols-wrap">
      <div className="dash-tooltip" aria-live="polite">
        {hovered != null ? (
          <>
            <strong>{String(hovered).padStart(2, "0")}h</strong> · {shown ? brl(shown.total) : brl(0)} ·{" "}
            {shown?.count ?? 0} venda{shown?.count === 1 ? "" : "s"}
          </>
        ) : (
          <span className="dash-muted">Passe o mouse numa coluna para ver o valor</span>
        )}
      </div>
      <div className="dash-cols" onMouseLeave={() => setHovered(null)}>
        {hours.map((h) => {
          const r = byHour.get(h);
          const height = r && max > 0 ? Math.max((r.total / max) * 100, 2) : 0;
          return (
            <div
              key={h}
              className={`dash-col ${hovered === h ? "hovered" : ""}`}
              onMouseEnter={() => setHovered(h)}
              aria-label={`${h}h: ${r ? brl(r.total) : "sem vendas"}`}
              role="img"
            >
              <div className="dash-col-plot">
                {h === peak && r && <span className="dash-col-cap">{brl(r.total)}</span>}
                <div className="dash-col-bar" style={{ height: `${height}%` }} />
              </div>
              <span className={`dash-col-axis ${h === nowHour ? "now" : ""}`}>{h === nowHour ? "agora" : `${h}h`}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
