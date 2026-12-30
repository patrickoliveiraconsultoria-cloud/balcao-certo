"use client";
import { MoneyAccountSelect } from "@/components/money/MoneyAccountSelect";
import { brl } from "@/lib/format";
import type { CashWithdrawalOption, MoneyAccount, PurchasePaymentInput } from "@pata-beer/shared-types";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";

export interface PaymentPart {
  method: string;
  /** Vazio = o que faltar para fechar o total. */
  amount: string;
  moneyAccountId: string;
  cashMovementId: string;
}

const METHODS: [string, string][] = [
  ["dinheiro", "Dinheiro"],
  ["pix", "Pix"],
  ["debit", "Cartão de débito"],
  ["credit", "Cartão de crédito"],
  ["retirada", "Retirada do caixa (PDV)"],
  ["transferencia", "Transferência"],
  ["boleto", "Boleto"],
];

export const paymentMethodLabel = (m: string | null) => METHODS.find(([v]) => v === m)?.[1] ?? (m === "cash" ? "Dinheiro" : m || "Outra forma");

export function defaultAccountFor(method: string, accounts: MoneyAccount[]): string {
  const active = accounts.filter((a) => a.active);
  const pick =
    method === "dinheiro"
      ? (active.find((a) => a.kind === "drawer") ?? active.find((a) => a.kind === "safe"))
      : method === "credit"
        ? active.find((a) => a.kind === "credit_card")
        : active.find((a) => a.kind === "bank");
  return pick?.id ?? "";
}

export const newPart = (method: string, accounts: MoneyAccount[]): PaymentPart => ({
  method,
  amount: "",
  moneyAccountId: defaultAccountFor(method, accounts),
  cashMovementId: "",
});

const cents = (n: number) => Math.round(n * 100) / 100;

/** Transforma as linhas da tela no pagamento a enviar e diz o que falta preencher. */
export function resolveParts(parts: PaymentPart[], total: number, withdrawals: CashWithdrawalOption[]) {
  const blanks = parts.filter((p) => p.amount.trim() === "").length;
  const typed = cents(parts.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const amounts = parts.map((p) => (p.amount.trim() === "" ? (blanks === 1 ? cents(total - typed) : 0) : cents(Number(p.amount))));
  const paid = cents(amounts.reduce((s, a) => s + a, 0));
  const diff = cents(total - paid);
  // Centavos de arredondamento do custo unitário não viram conta em aberto.
  const rest = diff > 0.05 ? diff : 0;
  const payments: PurchasePaymentInput[] = parts.map((p, i) => ({
    method: p.method === "retirada" ? "dinheiro" : p.method,
    amount: amounts[i],
    moneyAccountId: p.method === "retirada" ? null : p.moneyAccountId || null,
    cashMovementId: p.method === "retirada" ? p.cashMovementId || null : null,
  }));
  const used = parts.filter((p) => p.method === "retirada" && p.cashMovementId).map((p) => p.cashMovementId);
  let error: string | null = null;
  if (blanks > 1) error = "Preencha o valor de cada forma de pagamento (só uma pode ficar em branco)";
  else if (amounts.some((a) => !(a > 0)) || diff < -0.05) error = `As formas de pagamento passam do total (${brl(total)})`;
  else if (parts.some((p) => p.method === "retirada" && !p.cashMovementId)) error = "Escolha a retirada do caixa que pagou";
  else if (parts.some((p) => p.method !== "retirada" && !p.moneyAccountId)) error = "Diga de onde saiu o dinheiro";
  else if (new Set(used).size !== used.length) error = "A mesma retirada do caixa está em duas linhas";
  else if (parts.some((p, i) => p.method === "retirada" && (withdrawals.find((w) => w.id === p.cashMovementId)?.remaining ?? Infinity) + 0.009 < amounts[i]))
    error = "A retirada escolhida não tem saldo para esse valor";
  return { payments, amounts, paid, rest, error };
}

/** Formas de pagamento de uma compra: uma linha para cada (ex.: parte Pix, parte dinheiro). */
export function PaymentParts({
  parts,
  onChange,
  total,
  accounts,
  withdrawals,
  onAccountCreated,
}: {
  parts: PaymentPart[];
  onChange: (parts: PaymentPart[]) => void;
  total: number;
  accounts: MoneyAccount[];
  withdrawals: CashWithdrawalOption[];
  onAccountCreated: () => void | Promise<void>;
}) {
  const { amounts, paid, rest } = resolveParts(parts, total, withdrawals);
  const update = (i: number, patch: Partial<PaymentPart>) => onChange(parts.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const field = "mt-1 w-full rounded border px-3 py-2 text-sm text-zinc-900";

  return (
    <div className="space-y-3">
      {parts.map((p, i) => {
        const account = accounts.find((a) => a.id === p.moneyAccountId);
        const low = p.method !== "retirada" && account != null && account.kind !== "credit_card" && account.balance < amounts[i];
        return (
          <div key={i} className="grid items-start gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_8rem_1.4fr_auto]">
            <label className="block text-xs text-muted">
              Forma de pagamento
              <select
                value={p.method}
                onChange={(e) => {
                  const method = e.target.value;
                  update(i, {
                    method,
                    moneyAccountId: method === "retirada" ? "" : defaultAccountFor(method, accounts),
                    cashMovementId: method === "retirada" && withdrawals.length === 1 ? withdrawals[0].id : "",
                  });
                }}
                className={field}
              >
                {!METHODS.some(([v]) => v === p.method) && <option value={p.method}>{paymentMethodLabel(p.method)}</option>}
                {METHODS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-muted">
              Valor (R$)
              <input
                type="number"
                step="0.01"
                min="0"
                value={p.amount}
                placeholder={amounts[i] > 0 ? amounts[i].toFixed(2).replace(".", ",") : "0,00"}
                onChange={(e) => update(i, { amount: e.target.value })}
                className={field}
              />
            </label>
            {p.method === "retirada" ? (
              <label className="block text-xs text-muted">
                Qual retirada
                <select value={p.cashMovementId} onChange={(e) => update(i, { cashMovementId: e.target.value })} className={field}>
                  <option value="">{withdrawals.length ? "Escolha a retirada..." : "Nenhuma retirada com saldo"}</option>
                  {withdrawals.map((w) => (
                    <option key={w.id} value={w.id}>
                      {new Date(w.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · saldo{" "}
                      {brl(w.remaining)}
                      {w.description ? ` · ${w.description}` : ""}
                      {w.employeeName ? ` (${w.employeeName})` : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="block text-xs text-muted">
                Saiu de
                <MoneyAccountSelect
                  accounts={accounts}
                  value={p.moneyAccountId}
                  onChange={(id) => update(i, { moneyAccountId: id })}
                  onCreated={onAccountCreated}
                  showBalance
                  suggestKind={p.method === "credit" ? "credit_card" : "bank"}
                  className={field}
                />
                {low && (
                  <span className="mt-1 flex items-center gap-1 font-medium" style={{ color: "var(--warning)" }}>
                    <AlertTriangle size={13} aria-hidden /> Saldo de {brl(account!.balance)} não cobre: confira de onde saiu.
                  </span>
                )}
              </div>
            )}
            {parts.length > 1 && (
              <button
                type="button"
                onClick={() => onChange(parts.filter((_, j) => j !== i))}
                className="self-center p-2 text-zinc-500 hover:text-red-600"
                aria-label="Tirar esta forma de pagamento"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => onChange([...parts, newPart(parts.some((p) => p.method === "pix") ? "dinheiro" : "pix", accounts)])} className="btn-secondary btn-sm">
          <Plus size={13} aria-hidden /> Outra forma de pagamento
        </button>
        <p className="text-xs text-muted">
          Pago {brl(paid)} de {brl(total)}
          {rest > 0 && <strong style={{ color: "var(--warning)" }}> · fica em aberto {brl(rest)}</strong>}
        </p>
      </div>
      {parts.length > 1 && <p className="text-xs text-muted">Deixe um valor em branco para ele completar o total sozinho.</p>}
    </div>
  );
}
