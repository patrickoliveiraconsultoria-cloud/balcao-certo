import { invoke } from "@tauri-apps/api/core";
import { Fragment, useEffect, useState } from "react";
import { METHOD_LABELS, paymentLabel } from "../components/PaymentPanel";
import type { ClosedSale, PaymentInput, UserSession } from "../types";
import { useToast } from "../components/Toast";
import { brl } from "../format";

type Scope = "shift" | "today";

const SCOPES: { value: Scope; label: string; hint: string }[] = [
  { value: "shift", label: "Turno atual", hint: "Desde o último fechamento de caixa — é o que o próximo fechamento vai conferir." },
  { value: "today", label: "Hoje", hint: "Todas as vendas fechadas hoje, de todos os turnos." },
];

const fmt = brl;
const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/**
 * Vendas efetuadas (avulsas + comandas fechadas) com hora e forma de
 * pagamento, pra conferir durante o dia se foi tudo lançado certo — antes
 * de chegar no fechamento e descobrir a diferença.
 */
export function SalesHistoryScreen({ session, canCancel }: { session: UserSession; canCancel: boolean }) {
  const toast = useToast();
  const [reload, setReload] = useState(0);
  const [scope, setScope] = useState<Scope>("shift");
  const [sales, setSales] = useState<ClosedSale[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    invoke<ClosedSale[]>("list_closed_sales", { scope })
      .then((rows) => {
        setSales(rows);
        setError(null);
      })
      .catch((err) => setError(typeof err === "string" ? err : "Erro ao carregar vendas"));
  }, [scope, reload]);

  async function cancelSale(s: ClosedSale) {
    const what = s.type === "comanda" ? `a comanda "${s.tabLabel ?? "sem nome"}"` : `a venda das ${time(s.closedAt)}`;
    if (!window.confirm(`Excluir ${what} (${fmt(s.total)})? Os itens voltam para o estoque e ela sai do caixa e do painel.`)) return;
    try {
      await invoke("cancel_closed_sale", { saleId: s.id, userId: session.id });
      toast("Venda excluída", "success");
      setExpanded(null);
      setReload((n) => n + 1);
    } catch (err) {
      toast(typeof err === "string" ? err : "Não foi possível excluir", "error");
    }
  }

  const total = sales.reduce((sum, s) => sum + s.total, 0);
  const byMethod = new Map<PaymentInput["method"], number>();
  for (const s of sales) for (const p of s.payments) byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + p.amount);

  return (
    <div style={{ padding: 20 }} className="stack">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <h2 style={{ margin: 0 }}>Vendas efetuadas</h2>
        <div className="row" style={{ gap: 8 }}>
          {SCOPES.map((s) => (
            <button key={s.value} className={scope === s.value ? "btn-primary" : "btn-ghost"} onClick={() => setScope(s.value)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.85rem" }}>{SCOPES.find((s) => s.value === scope)?.hint}</p>

      {error && <p style={{ color: "var(--danger)" }}>{error}</p>}

      <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
        <div className="card" style={{ minWidth: 160 }}>
          <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>
            {sales.length} venda{sales.length === 1 ? "" : "s"}
          </div>
          <div style={{ fontSize: "1.4rem", fontWeight: 700, color: "var(--brand-primary)" }}>{fmt(total)}</div>
        </div>
        {[...byMethod.entries()].map(([method, amount]) => (
          <div key={method} className="card" style={{ minWidth: 120 }}>
            <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>{METHOD_LABELS[method] ?? method}</div>
            <div style={{ fontSize: "1.1rem", fontWeight: 600 }}>{fmt(amount)}</div>
          </div>
        ))}
      </div>

      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <table>
          <thead>
            <tr>
              <th>Hora</th>
              <th>Venda</th>
              <th>Atendente</th>
              <th>Pagamento</th>
              <th style={{ textAlign: "right" }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {sales.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: 24 }}>
                  Nenhuma venda fechada nesse período.
                </td>
              </tr>
            )}
            {sales.map((s) => {
              const unpaid = s.total - s.payments.reduce((sum, p) => sum + p.amount, 0);
              return (
                <Fragment key={s.id}>
                  <tr style={{ cursor: "pointer" }} onClick={() => setExpanded(expanded === s.id ? null : s.id)}>
                    <td>{time(s.closedAt)}</td>
                    <td>
                      {s.type === "comanda" ? `Comanda · ${s.tabLabel ?? "sem nome"}` : "Avulsa"}
                      {s.type === "comanda" && (
                        <small style={{ display: "block", color: "var(--text-muted)" }}>aberta às {time(s.openedAt)}</small>
                      )}
                    </td>
                    <td>{s.employeeName ?? "—"}</td>
                    <td>
                      {s.payments.length === 0 ? (
                        <span style={{ color: "var(--danger)", fontWeight: 600 }}>sem pagamento lançado</span>
                      ) : (
                        s.payments.map((p, i) => (
                          <span key={i} style={{ display: "block" }}>
                            {paymentLabel(p)}
                            {p.method === "on_account" && s.customerName ? ` · ${s.customerName}` : ""} — {fmt(p.amount)}
                          </span>
                        ))
                      )}
                      {s.payments.length > 0 && unpaid > 0.005 && (
                        <span style={{ display: "block", color: "var(--danger)", fontWeight: 600 }}>faltou {fmt(unpaid)}</span>
                      )}
                    </td>
                    <td style={{ textAlign: "right", fontWeight: 700 }}>{fmt(s.total)}</td>
                  </tr>
                  {expanded === s.id && (
                    <tr>
                      <td colSpan={5} style={{ background: "var(--surface-muted)" }}>
                        {s.items.map((it, i) => (
                          <div key={i} className="row" style={{ justifyContent: "space-between", fontSize: "0.9rem" }}>
                            <span>
                              {it.quantity} × {it.productName}
                            </span>
                            <span>{fmt(it.total)}</span>
                          </div>
                        ))}
                        {canCancel && scope === "shift" && (
                          <div className="row" style={{ justifyContent: "flex-end", marginTop: 8 }}>
                            <button
                              className="btn-ghost"
                              style={{ color: "var(--danger)" }}
                              onClick={(e) => {
                                e.stopPropagation();
                                cancelSale(s);
                              }}
                            >
                              Excluir venda
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
