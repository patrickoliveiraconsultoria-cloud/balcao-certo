import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import type { CashOpening, CashSessionState, MoneyAccountOption, UserSession } from "../types";
import { brl } from "../format";

/**
 * Abertura de caixa: aparece depois do login quando não há turno aberto
 * e bloqueia a venda até o atendente informar o troco inicial da gaveta.
 * Vem pré-preenchido com o dinheiro contado no último fechamento (o que
 * deveria ter ficado na gaveta), mas é editável — se tiraram o excedente,
 * o atendente corrige pro valor que realmente está lá.
 */
export function OpenRegisterScreen({
  session,
  suggestedAmount,
  onOpened,
}: {
  session: UserSession;
  suggestedAmount: number | null;
  onOpened: (opening: CashOpening) => void;
}) {
  const [amount, setAmount] = useState(suggestedAmount != null ? suggestedAmount.toFixed(2) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [accounts, setAccounts] = useState<MoneyAccountOption[]>([]);
  const [handoverAccountId, setHandoverAccountId] = useState("");

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    // Contas do painel (sincronizadas). Sem nenhuma, a diferença vai pro dono no backend.
    invoke<MoneyAccountOption[]>("list_money_accounts")
      .then((list) => {
        setAccounts(list);
        setHandoverAccountId(list[0]?.id ?? "");
      })
      .catch(() => setAccounts([]));
  }, []);

  const parsed = Number(amount.replace(",", "."));
  const valid = amount.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;
  const differsFromSuggestion = valid && suggestedAmount != null && Math.abs(parsed - suggestedAmount) >= 0.005;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) {
      setError("Informe o valor em dinheiro que está na gaveta (pode ser 0).");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const opening = await invoke<CashOpening>("open_register", {
        input: {
          employeeId: session.id,
          amount: parsed,
          handoverAccountId: differsFromSuggestion ? handoverAccountId || null : null,
        },
      });
      onOpened(opening);
    } catch (err) {
      setError(typeof err === "string" ? err : "Erro ao abrir o caixa");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "flex", justifyContent: "center", padding: "48px 20px" }}>
      <form onSubmit={handleSubmit} className="card stack" style={{ width: 380, gap: 14 }}>
        <h2 style={{ margin: 0 }}>Abrir caixa</h2>
        <p style={{ margin: 0, color: "var(--text-muted)" }}>
          Olá, {session.name}. Conte o dinheiro da gaveta e informe o troco inicial antes de começar a vender.
        </p>

        <label className="stack" style={{ gap: 6 }}>
          <span style={{ fontWeight: 600 }}>Dinheiro na gaveta (R$)</span>
          <input
            ref={inputRef}
            type="number"
            step="0.01"
            min="0"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            style={{ fontSize: "1.4rem", padding: "10px 12px" }}
          />
        </label>

        {suggestedAmount != null && (
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-muted)" }}>
            No último fechamento ficaram {brl(suggestedAmount)} contados na gaveta.
            {differsFromSuggestion && (
              <span style={{ display: "block", color: "var(--brand-primary)", fontWeight: 600, marginTop: 4 }}>
                Valor diferente do último fechamento ({parsed - suggestedAmount > 0 ? "+" : "−"}
                {brl(Math.abs(parsed - suggestedAmount))}) — confira se houve retirada.
              </span>
            )}
          </p>
        )}

        {differsFromSuggestion && accounts.length > 0 && (
          <label className="stack" style={{ gap: 6 }}>
            <span style={{ fontWeight: 600 }}>
              {parsed < (suggestedAmount ?? 0) ? "Para onde foi a diferença?" : "De onde veio a diferença?"}
            </span>
            <select value={handoverAccountId} onChange={(e) => setHandoverAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {error && <p style={{ color: "var(--danger)", margin: 0 }}>{error}</p>}

        <button className="btn-primary" type="submit" disabled={saving || !valid} style={{ width: "100%" }}>
          {saving ? "Abrindo..." : "Abrir caixa"}
        </button>
      </form>
    </div>
  );
}

export async function loadCashSession(): Promise<CashSessionState> {
  return invoke<CashSessionState>("get_cash_session");
}
