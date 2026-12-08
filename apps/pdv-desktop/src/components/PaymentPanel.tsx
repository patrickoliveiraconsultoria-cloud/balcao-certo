import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import type { AcquirerFeeInfo, CardBrand, CustomerSummary, PaymentInput } from "../types";
import { IconCard, IconCash, IconClose, IconPix, IconUser } from "./Icons";
import { brl } from "../format";

export const PAYMENT_METHODS: {
  value: PaymentInput["method"];
  label: string;
  shortcut: string;
  key: string;
  icon: (p: { className?: string }) => React.ReactElement;
}[] = [
  { value: "cash", label: "Dinheiro", shortcut: "F1", key: "F1", icon: IconCash },
  { value: "pix", label: "Pix", shortcut: "F2", key: "F2", icon: IconPix },
  { value: "debit", label: "Débito", shortcut: "F3", key: "F3", icon: IconCard },
  { value: "credit", label: "Crédito", shortcut: "F4", key: "F4", icon: IconCard },
  { value: "on_account", label: "Fiado", shortcut: "F5", key: "F5", icon: IconUser },
];

export const CARD_BRANDS: { value: CardBrand; label: string }[] = [
  { value: "visa", label: "Visa" },
  { value: "mastercard", label: "Mastercard" },
  { value: "elo", label: "Elo" },
  { value: "amex", label: "Amex" },
  { value: "hipercard", label: "Hipercard" },
  { value: "outra", label: "Outra" },
];

export const METHOD_LABELS: Record<PaymentInput["method"], string> = {
  cash: "Dinheiro",
  pix: "Pix",
  debit: "Débito",
  credit: "Crédito",
  on_account: "Fiado",
};

export function paymentLabel(p: { method: PaymentInput["method"]; cardBrand?: CardBrand | null }) {
  const brand = p.cardBrand ? CARD_BRANDS.find((b) => b.value === p.cardBrand)?.label ?? p.cardBrand : null;
  return brand ? `${METHOD_LABELS[p.method] ?? p.method} · ${brand}` : METHOD_LABELS[p.method] ?? p.method;
}

type PendingStep = "amount" | "brand" | "fiado" | null;

/**
 * Pagamento unificado — mesmo fluxo na venda avulsa e no fechamento de
 * comanda: escolhe a forma -> digita o valor (já vem preenchido com o que
 * falta, mas dá pra editar pra dividir entre formas diferentes) ->
 * confirma -> (bandeira, se cartão / cliente, se fiado) -> lança. A taxa
 * do adquirente é snapshotada aqui, no momento do pagamento.
 *
 * Os pagamentos lançados e o cliente do fiado ficam com quem usa o painel
 * (é quem finaliza a venda); o passo-a-passo de cada lançamento fica aqui.
 */
export function PaymentPanel({
  total,
  payments,
  onPaymentsChange,
  fiadoCustomer,
  onFiadoCustomerChange,
  shortcutsEnabled = true,
  onChangeDue,
  onPaid,
}: {
  total: number;
  payments: PaymentInput[];
  onPaymentsChange: (payments: PaymentInput[]) => void;
  fiadoCustomer: CustomerSummary | null;
  onFiadoCustomerChange: (customer: CustomerSummary | null) => void;
  shortcutsEnabled?: boolean;
  /** Troco atual (dinheiro entregue acima do restante) — a tela de venda mostra em destaque depois de finalizar. */
  onChangeDue?: (change: number | null) => void;
  /** Chamado quando um pagamento lançado completa o total — a tela finaliza sozinha (F2 → Enter e pronto). */
  onPaid?: () => void;
}) {
  const [pendingMethod, setPendingMethod] = useState<PaymentInput["method"] | null>(null);
  const [pendingStep, setPendingStep] = useState<PendingStep>(null);
  const [pendingAmountInput, setPendingAmountInput] = useState("");
  const [pendingAmountError, setPendingAmountError] = useState<string | null>(null);
  const [lastChange, setLastChange] = useState<number | null>(null);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerResults, setCustomerResults] = useState<CustomerSummary[]>([]);
  const [splitCount, setSplitCount] = useState("");
  // O valor sugerido já vem selecionado: o operador só digita o que o cliente
  // deu (ex.: 20 por cima de 15,50), sem pegar o mouse pra apagar.
  const amountRef = useRef<HTMLInputElement>(null);

  const paid = payments.reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(0, total - paid);

  useEffect(() => {
    onChangeDue?.(lastChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastChange]);

  // Venda finalizada (quem usa o painel zerou os pagamentos) -> limpa o
  // passo-a-passo, o troco e o divisor junto.
  useEffect(() => {
    if (payments.length === 0) {
      resetPending();
      setLastChange(null);
      setSplitCount("");
    }
  }, [payments.length]);

  // Atalhos de teclado pro atendimento rápido: F1-F5 escolhem a forma de
  // pagamento direto, sem precisar tirar a mão do teclado/leitor.
  useEffect(() => {
    if (!shortcutsEnabled) return;
    function handler(e: KeyboardEvent) {
      // Bandeira do cartão pelo número (1 Visa, 2 Master, ...), sem mouse.
      if (pendingStep === "brand" && /^[1-6]$/.test(e.key)) {
        e.preventDefault();
        selectBrand(CARD_BRANDS[Number(e.key) - 1].value);
        return;
      }
      const method = PAYMENT_METHODS.find((m) => m.key === e.key);
      if (!method) return;
      e.preventDefault();
      selectMethod(method.value);
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortcutsEnabled, remaining, pendingStep]);

  useEffect(() => {
    if (pendingStep !== "amount") return;
    const t = setTimeout(() => {
      amountRef.current?.focus();
      amountRef.current?.select();
    }, 0);
    return () => clearTimeout(t);
  }, [pendingStep, pendingMethod]);

  function resetPending() {
    setPendingMethod(null);
    setPendingStep(null);
    setPendingAmountInput("");
    setPendingAmountError(null);
  }

  function selectMethod(method: PaymentInput["method"]) {
    if (remaining <= 0) return;
    // Clicou na forma errada: escolher outra troca na hora (mantém o valor já digitado).
    const keepAmount = pendingStep !== null && pendingAmountInput !== "";
    setPendingMethod(method);
    if (!keepAmount) setPendingAmountInput(remaining.toFixed(2));
    setPendingAmountError(null);
    setPendingStep("amount");
  }

  function addPaymentEntry(payment: PaymentInput) {
    const next = [...payments, payment];
    onPaymentsChange(next);
    if (next.reduce((sum, p) => sum + p.amount, 0) + 0.005 >= total) onPaid?.();
  }

  // Dinheiro é diferente das outras formas: o valor digitado é o que o
  // cliente ENTREGOU, não o que cobre da venda — sobra vira troco. Nas
  // outras formas o valor digitado é exatamente quanto aquela forma cobre
  // (pra dar pra dividir a venda em duas formas, de quaisquer tipos).
  async function confirmAmount() {
    if (!pendingMethod) return;
    const amt = Number(pendingAmountInput.replace(",", "."));
    if (!amt || amt <= 0) {
      setPendingAmountError("Informe um valor válido");
      return;
    }

    if (pendingMethod === "cash") {
      const applied = Math.min(amt, remaining);
      const troco = Math.max(amt - remaining, 0);
      addPaymentEntry({ method: "cash", amount: applied });
      setLastChange(troco > 0 ? troco : null);
      resetPending();
      return;
    }

    if (amt > remaining + 0.005) {
      setPendingAmountError(`Valor maior que o restante (${brl(remaining)})`);
      return;
    }

    if (pendingMethod === "pix") {
      const fee = await invoke<AcquirerFeeInfo | null>("get_acquirer_fee", { method: "pix", cardBrand: null }).catch(() => null);
      addPaymentEntry({
        method: "pix",
        amount: amt,
        acquirerId: fee?.acquirerId ?? null,
        feePercentSnapshot: fee?.feePercent ?? null,
        grossAmount: amt,
        netAmount: fee ? amt * (1 - fee.feePercent / 100) : null,
      });
      resetPending();
      return;
    }

    if (pendingMethod === "debit" || pendingMethod === "credit") {
      setPendingStep("brand");
      return;
    }

    if (pendingMethod === "on_account") {
      setPendingStep("fiado");
      setCustomerQuery("");
      setCustomerResults([]);
    }
  }

  async function selectBrand(brand: CardBrand) {
    if (pendingMethod !== "debit" && pendingMethod !== "credit") return;
    const amt = Math.min(Number(pendingAmountInput.replace(",", ".")) || 0, remaining);
    const fee = await invoke<AcquirerFeeInfo | null>("get_acquirer_fee", { method: pendingMethod, cardBrand: brand }).catch(() => null);
    addPaymentEntry({
      method: pendingMethod,
      amount: amt,
      cardBrand: brand,
      acquirerId: fee?.acquirerId ?? null,
      feePercentSnapshot: fee?.feePercent ?? null,
      grossAmount: amt,
      netAmount: fee ? amt * (1 - fee.feePercent / 100) : null,
    });
    resetPending();
  }

  async function handleCustomerSearch(value: string) {
    setCustomerQuery(value);
    if (value.trim().length < 1) {
      setCustomerResults([]);
      return;
    }
    setCustomerResults(await invoke<CustomerSummary[]>("search_customers", { query: value }));
  }

  function selectFiadoCustomer(customer: CustomerSummary) {
    const amt = Math.min(Number(pendingAmountInput.replace(",", ".")) || 0, remaining);
    onFiadoCustomerChange(customer);
    addPaymentEntry({ method: "on_account", amount: amt });
    resetPending();
  }

  function removePayment(index: number) {
    const removed = payments[index];
    onPaymentsChange(payments.filter((_, i) => i !== index));
    if (removed?.method === "on_account") onFiadoCustomerChange(null);
    if (removed?.method === "cash") setLastChange(null);
  }

  const splitPeople = Number(splitCount);

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3>Pagamento</h3>
        <span style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Falta: {brl(remaining)}</span>
      </div>

      {/* Sempre visíveis: clicou na forma errada, é só clicar na certa. */}
      <div className="method-grid">
        {PAYMENT_METHODS.map((m) => (
          <button
            key={m.value}
            className={`method-btn ${pendingStep && pendingMethod === m.value ? "selected" : ""}`}
            disabled={remaining <= 0 || (m.value === "on_account" && fiadoCustomer !== null)}
            onClick={() => selectMethod(m.value)}
          >
            <m.icon className="icon" />
            <span>{m.label}</span>
            <span className="shortcut">{m.shortcut}</span>
          </button>
        ))}
      </div>

      {pendingStep === "amount" ? (
        <div className="stack">
          <p style={{ margin: 0, fontWeight: 600 }}>{pendingMethod && METHOD_LABELS[pendingMethod]}</p>
          {pendingMethod === "cash" && (
            <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.85rem" }}>
              Quanto o cliente está entregando? O troco sai calculado sozinho.
            </p>
          )}
          <div className="row">
            <input
              ref={amountRef}
              type="number"
              step="0.01"
              autoFocus
              onFocus={(e) => e.target.select()}
              value={pendingAmountInput}
              onChange={(e) => {
                setPendingAmountInput(e.target.value);
                setPendingAmountError(null);
              }}
              onKeyDown={(e) => {
                // Enter ou F10 confirmam o valor; se completar o total, a venda finaliza.
                if (e.key === "Enter" || e.key === "F10") {
                  e.preventDefault();
                  e.stopPropagation();
                  confirmAmount();
                } else if (e.key === "Escape") {
                  resetPending();
                }
              }}
              style={{ width: 120 }}
            />
            <button className="btn-primary" onClick={confirmAmount}>
              Confirmar
            </button>
            <button className="btn-ghost" onClick={resetPending}>
              Cancelar
            </button>
          </div>
          {pendingAmountError && <p style={{ color: "var(--danger)", margin: 0 }}>{pendingAmountError}</p>}
        </div>
      ) : pendingStep === "brand" ? (
        <div className="stack">
          <p style={{ margin: 0, fontWeight: 600 }}>
            Bandeira — {pendingMethod === "debit" ? "Débito" : "Crédito"} · {brl(Number(pendingAmountInput))}
          </p>
          <div className="row" style={{ flexWrap: "wrap" }}>
            {CARD_BRANDS.map((b) => (
              <button key={b.value} className="brand-chip" onClick={() => selectBrand(b.value)}>
                {b.label} <span className="shortcut">{CARD_BRANDS.indexOf(b) + 1}</span>
              </button>
            ))}
          </div>
          <button className="btn-ghost" onClick={resetPending}>
            Cancelar
          </button>
        </div>
      ) : pendingStep === "fiado" ? (
        <div className="stack">
          <p style={{ margin: 0, fontWeight: 600 }}>
            Fiado — cliente ou funcionário · {brl(Number(pendingAmountInput))}
          </p>
          <input
            placeholder="Buscar nome..."
            value={customerQuery}
            onChange={(e) => handleCustomerSearch(e.target.value)}
            autoFocus
            style={{ width: "100%" }}
          />
          {customerResults.length > 0 && (
            <div className="stack" style={{ gap: 4 }}>
              {customerResults.map((c) => (
                <button
                  key={c.id}
                  className="btn-ghost"
                  onClick={() => selectFiadoCustomer(c)}
                  style={{ width: "100%", textAlign: "left", display: "flex", justifyContent: "space-between" }}
                >
                  <span>
                    {c.name}
                    {c.employeeUserId ? " (funcionário)" : ""}
                  </span>
                  <span style={{ color: "var(--text-muted)" }}>saldo {brl(c.balanceCached)}</span>
                </button>
              ))}
            </div>
          )}
          <button className="btn-ghost" onClick={resetPending}>
            Cancelar
          </button>
        </div>
      ) : null}

      {lastChange !== null && (
        <div className="card" style={{ background: "var(--surface-muted)", textAlign: "center" }}>
          <span style={{ color: "var(--text-muted)" }}>Troco: </span>
          <strong style={{ fontSize: "1.3rem", color: "var(--brand-primary)" }}>{brl(lastChange)}</strong>
        </div>
      )}

      {payments.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          {payments.map((p, i) => (
            <div key={i} className="row" style={{ justifyContent: "space-between" }}>
              <span>
                {paymentLabel(p)}
                {p.method === "on_account" && fiadoCustomer ? ` · ${fiadoCustomer.name}` : ""}
              </span>
              <span className="row" style={{ gap: 8 }}>
                <span style={{ fontWeight: 600 }}>{brl(p.amount)}</span>
                <button className="btn-ghost" onClick={() => removePayment(i)} aria-label={`Remover pagamento ${paymentLabel(p)}`} title="Remover pagamento">
                  <IconClose />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}

      <details>
        <summary style={{ cursor: "pointer", color: "var(--text-muted)", fontSize: "0.85rem" }}>
          Dividir a conta entre várias pessoas
        </summary>
        <div className="row" style={{ marginTop: 8, alignItems: "center" }}>
          <input
            type="number"
            min={1}
            step={1}
            placeholder="Nº de pessoas"
            value={splitCount}
            onChange={(e) => setSplitCount(e.target.value)}
            style={{ width: 110 }}
          />
          {splitPeople > 1 && (
            <span>
              Cada um paga <strong>{brl((total / splitPeople))}</strong>
            </span>
          )}
        </div>
      </details>
    </div>
  );
}
