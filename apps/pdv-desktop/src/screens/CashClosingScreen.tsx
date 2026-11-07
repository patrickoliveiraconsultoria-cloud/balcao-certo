import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { CardBrand, CashSummary, CloseRegisterResult, PaymentInput } from "../types";

const METHOD_LABELS: Record<PaymentInput["method"], string> = {
  cash: "Dinheiro",
  pix: "Pix",
  debit: "Débito",
  credit: "Crédito",
  on_account: "Fiado",
};

const BRAND_LABELS: Record<CardBrand, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  elo: "Elo",
  amex: "Amex",
  hipercard: "Hipercard",
  outra: "Outra",
};

interface Row {
  method: PaymentInput["method"];
  cardBrand: CardBrand | null;
  expectedAmount: number;
  countedAmount: string;
}

function rowLabel(r: { method: PaymentInput["method"]; cardBrand: CardBrand | null }) {
  const method = METHOD_LABELS[r.method] ?? r.method;
  return r.cardBrand ? `${method} · ${BRAND_LABELS[r.cardBrand] ?? r.cardBrand}` : method;
}

export function CashClosingScreen() {
  const [summary, setSummary] = useState<CashSummary | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [addMethod, setAddMethod] = useState<PaymentInput["method"]>("cash");
  const [addBrand, setAddBrand] = useState<CardBrand | "">("");
  const [result, setResult] = useState<CloseRegisterResult | null>(null);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      const s = await invoke<CashSummary>("get_cash_summary");
      setSummary(s);
      setRows(s.lines.map((l) => ({ ...l, countedAmount: l.expectedAmount.toFixed(2) })));
      setResult(null);
      setError(null);
    } catch (err) {
      setError(typeof err === "string" ? err : "Erro ao carregar resumo do caixa");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  function updateCounted(index: number, value: string) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, countedAmount: value } : r)));
  }

  function addRow() {
    const cardBrand = addMethod === "debit" || addMethod === "credit" ? (addBrand || "outra") : null;
    if (rows.some((r) => r.method === addMethod && r.cardBrand === cardBrand)) return;
    setRows((prev) => [...prev, { method: addMethod, cardBrand: cardBrand as CardBrand | null, expectedAmount: 0, countedAmount: "0" }]);
    setAddBrand("");
  }

  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, i) => i !== index));
  }

  const totalExpected = rows.reduce((sum, r) => sum + r.expectedAmount, 0);
  const totalCounted = rows.reduce((sum, r) => sum + (Number(r.countedAmount) || 0), 0);
  const totalDiff = totalCounted - totalExpected;

  async function handleClose() {
    setClosing(true);
    setError(null);
    try {
      const closeResult = await invoke<CloseRegisterResult>("close_register", {
        input: {
          lines: rows.map((r) => ({
            method: r.method,
            cardBrand: r.cardBrand,
            countedAmount: Number(r.countedAmount) || 0,
          })),
        },
      });
      setResult(closeResult);
      await refresh();
    } catch (err) {
      setError(typeof err === "string" ? err : "Erro ao fechar o caixa");
    } finally {
      setClosing(false);
    }
  }

  return (
    <div style={{ padding: 20, maxWidth: 720 }} className="stack">
      <h2>Fechamento de caixa</h2>
      {summary && (
        <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", margin: 0 }}>
          Período: {new Date(summary.periodStart).toLocaleString("pt-BR")} até{" "}
          {new Date(summary.periodEnd).toLocaleString("pt-BR")}
        </p>
      )}

      {error && <p style={{ color: "var(--danger)" }}>{error}</p>}

      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <table>
          <thead>
            <tr>
              <th>Forma</th>
              <th>Esperado</th>
              <th>Contado</th>
              <th>Diferença</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: 24 }}>
                  Nenhuma venda nesse período ainda.
                </td>
              </tr>
            )}
            {rows.map((r, i) => {
              const diff = (Number(r.countedAmount) || 0) - r.expectedAmount;
              return (
                <tr key={`${r.method}-${r.cardBrand ?? ""}`}>
                  <td>{rowLabel(r)}</td>
                  <td>R$ {r.expectedAmount.toFixed(2)}</td>
                  <td>
                    <input
                      type="number"
                      step="0.01"
                      value={r.countedAmount}
                      onChange={(e) => updateCounted(i, e.target.value)}
                      style={{ width: 100 }}
                    />
                  </td>
                  <td
                    style={{
                      fontWeight: 700,
                      color: diff === 0 ? "var(--success)" : diff < 0 ? "var(--danger)" : "var(--brand-primary)",
                    }}
                  >
                    {diff === 0 ? "bateu" : diff < 0 ? `falta R$ ${Math.abs(diff).toFixed(2)}` : `sobra R$ ${diff.toFixed(2)}`}
                  </td>
                  <td>
                    <button className="btn-ghost" onClick={() => removeRow(i)}>
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr style={{ fontWeight: 700 }}>
                <td>Total</td>
                <td>R$ {totalExpected.toFixed(2)}</td>
                <td>R$ {totalCounted.toFixed(2)}</td>
                <td style={{ color: totalDiff === 0 ? "var(--success)" : "var(--danger)" }}>
                  {totalDiff === 0 ? "bateu" : totalDiff < 0 ? `falta R$ ${Math.abs(totalDiff).toFixed(2)}` : `sobra R$ ${totalDiff.toFixed(2)}`}
                </td>
                <td></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="row">
        <select value={addMethod} onChange={(e) => setAddMethod(e.target.value as PaymentInput["method"])}>
          {(Object.keys(METHOD_LABELS) as PaymentInput["method"][])
            .filter((m) => m !== "on_account")
            .map((m) => (
              <option key={m} value={m}>
                {METHOD_LABELS[m]}
              </option>
            ))}
        </select>
        {(addMethod === "debit" || addMethod === "credit") && (
          <select value={addBrand} onChange={(e) => setAddBrand(e.target.value as CardBrand)}>
            <option value="">Bandeira...</option>
            {(Object.keys(BRAND_LABELS) as CardBrand[]).map((b) => (
              <option key={b} value={b}>
                {BRAND_LABELS[b]}
              </option>
            ))}
          </select>
        )}
        <button onClick={addRow}>+ Adicionar linha</button>
      </div>

      <button className="btn-primary" onClick={handleClose} disabled={closing || rows.length === 0}>
        {closing ? "Fechando..." : "Fechar caixa"}
      </button>

      {result && (
        <div className="card" style={{ borderColor: "var(--brand-accent)" }}>
          <p style={{ fontWeight: 700, margin: 0 }}>Caixa fechado ✓</p>
          <div className="stack" style={{ gap: 4, marginTop: 8 }}>
            {result.lines.map((l, i) => (
              <div key={i} className="row" style={{ justifyContent: "space-between" }}>
                <span>{rowLabel(l)}</span>
                <span style={{ color: l.difference === 0 ? "var(--success)" : "var(--danger)", fontWeight: 600 }}>
                  {l.difference === 0
                    ? "bateu"
                    : l.difference < 0
                      ? `falta R$ ${Math.abs(l.difference).toFixed(2)}`
                      : `sobra R$ ${l.difference.toFixed(2)}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
