"use client";

import type { AccountPayableReceivable, ChartOfAccount, MoneyAccount, OwnerSummary } from "@pata-beer/shared-types";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { listAccounts, listChartOfAccounts, ownerDraw, ownerPayExpense, payAccount, transferMoney } from "@/lib/api";
import { STATUS } from "@/lib/chartColors";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

type Action = "bill" | "expense" | "deposit" | "personal";

const ACTIONS: { key: Action; label: string }[] = [
  { key: "bill", label: "Paguei uma conta em aberto" },
  { key: "expense", label: "Paguei outra despesa da empresa" },
  { key: "deposit", label: "Depositei / guardei" },
  { key: "personal", label: "Uso pessoal" },
];

/**
 * Prestação de contas do dinheiro que está com o dono: mostra quanto ainda
 * não foi explicado e há quanto tempo, e registra o que foi feito com ele —
 * pagar conta da empresa, depositar/guardar ou uso pessoal (fora do DRE).
 */
export function OwnerAccountability({
  summary,
  accounts,
  onChanged,
}: {
  summary: OwnerSummary;
  accounts: MoneyAccount[];
  onChanged: () => void;
}) {
  const [action, setAction] = useState<Action | null>(null);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [billId, setBillId] = useState("");
  const [chartId, setChartId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [bills, setBills] = useState<AccountPayableReceivable[]>([]);
  const [charts, setCharts] = useState<ChartOfAccount[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const targets = accounts.filter((a) => a.active && a.id !== summary.accountId && a.kind !== "drawer");

  useEffect(() => {
    if (action === "bill" && bills.length === 0) {
      listAccounts({ type: "payable", status: "open" })
        .then(setBills)
        .catch(() => setBills([]));
    }
    if (action === "expense" && charts.length === 0) {
      listChartOfAccounts()
        .then((list) => setCharts(list.filter((c) => c.active && c.dreGroup !== "revenue")))
        .catch(() => setCharts([]));
    }
    if (action === "deposit" && !targetId && targets[0]) setTargetId(targets[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action]);

  function choose(a: Action) {
    setAction(a === action ? null : a);
    setAmount("");
    setDescription("");
    setBillId("");
    setMessage(null);
  }

  const value = Number(amount.replace(",", "."));
  const bill = bills.find((b) => b.id === billId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!(value > 0)) return;
    setSaving(true);
    setMessage(null);
    try {
      if (action === "bill") {
        if (!bill) throw new Error("Escolha a conta que foi paga");
        await payAccount(bill.id, { amount: value, moneyAccountId: summary.accountId, method: "dinheiro" });
      } else if (action === "expense") {
        await ownerPayExpense({ accountId: summary.accountId, amount: value, chartOfAccountId: chartId, description });
      } else if (action === "deposit") {
        await transferMoney({ fromAccountId: summary.accountId, toAccountId: targetId, amount: value, description: description || undefined });
      } else if (action === "personal") {
        await ownerDraw({ accountId: summary.accountId, amount: value, description: description || undefined });
      }
      setMessage({ ok: true, text: "Registrado." });
      setAction(null);
      setBills([]);
      onChanged();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Erro ao registrar" });
    } finally {
      setSaving(false);
    }
  }

  const late = summary.oldestDays != null && summary.oldestDays >= 7;

  return (
    <div className="card space-y-4 p-5" style={late ? { borderColor: STATUS.critical, borderWidth: 1 } : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-zinc-600">{summary.accountName} — prestação de contas</h2>
          <p className="mt-1 text-3xl font-semibold tabular-nums">{brl(summary.outstanding)}</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm" style={{ color: late ? STATUS.critical : undefined }}>
            {summary.outstanding <= 0 ? (
              <>
                <CheckCircle2 size={14} color={STATUS.good} /> Tudo explicado — nenhum valor pendente.
              </>
            ) : (
              <>
                {late && <AlertTriangle size={14} />} a explicar
                {summary.oldestDays != null && ` · o valor mais antigo está há ${summary.oldestDays} dia${summary.oldestDays === 1 ? "" : "s"}`}
              </>
            )}
          </p>
        </div>
        <p className="max-w-xs text-xs text-zinc-500">
          Dinheiro que saiu da gaveta para o dono entra aqui. Diga o que foi feito com ele: pagar conta da empresa,
          depositar/guardar ou uso pessoal (uso pessoal não é despesa da empresa).
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {ACTIONS.map((a) => (
          <button
            key={a.key}
            type="button"
            onClick={() => choose(a.key)}
            className={`rounded px-3 py-1.5 text-sm ${action === a.key ? "btn-brand" : "border hover:bg-zinc-50"}`}
          >
            {a.label}
          </button>
        ))}
      </div>

      {action && (
        <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {action === "bill" && (
            <label className="flex flex-col gap-1 text-xs text-zinc-500 sm:col-span-2">
              Conta paga
              <select
                value={billId}
                onChange={(e) => {
                  setBillId(e.target.value);
                  const b = bills.find((x) => x.id === e.target.value);
                  if (b) setAmount((b.amount - b.paidAmount).toFixed(2));
                }}
                className="rounded border px-3 py-2 text-sm"
                required
              >
                <option value="">{bills.length === 0 ? "Nenhuma conta em aberto" : "Escolha..."}</option>
                {bills.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.counterpartyName ?? b.chartOfAccountName ?? "Conta"} — {brl(b.amount - b.paidAmount)} (vence {b.dueDate.slice(8, 10)}/{b.dueDate.slice(5, 7)})
                  </option>
                ))}
              </select>
            </label>
          )}
          {action === "expense" && (
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Categoria (plano de contas)
              <select value={chartId} onChange={(e) => setChartId(e.target.value)} className="rounded border px-3 py-2 text-sm" required>
                <option value="">Escolha...</option>
                {charts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {action === "deposit" && (
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Para qual conta
              <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className="rounded border px-3 py-2 text-sm" required>
                {targets.length === 0 && <option value="">Cadastre um cofre ou banco abaixo</option>}
                {targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-xs text-zinc-500">
            Valor
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="rounded border px-3 py-2 text-sm"
              required
            />
          </label>
          {action !== "bill" && (
            <label className="flex flex-col gap-1 text-xs text-zinc-500 sm:col-span-2">
              {action === "expense" ? "Descrição (obrigatória)" : "Descrição (opcional)"}
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={action === "personal" ? "Ex.: mercado, aluguel de casa" : action === "expense" ? "Ex.: conta de luz" : ""}
                className="rounded border px-3 py-2 text-sm"
                required={action === "expense"}
              />
            </label>
          )}
          <div className="sm:col-span-2">
            <button type="submit" disabled={saving || !(value > 0)} className="btn-brand rounded px-4 py-1.5 text-sm disabled:opacity-50">
              {saving ? "Salvando..." : "Registrar"}
            </button>
          </div>
        </form>
      )}

      {message && (
        <p className="text-sm" style={{ color: message.ok ? STATUS.good : STATUS.critical }}>
          {message.text}
        </p>
      )}
    </div>
  );
}
