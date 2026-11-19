"use client";

import type { MoneyAccount } from "@pata-beer/shared-types";
import { useState } from "react";
import { adjustMoney, transferMoney } from "@/lib/api";

/**
 * Transferência entre contas (ex.: cofre → banco quando deposita) e acerto
 * manual com motivo (ex.: contagem do cofre não bateu). Nada se apaga: o
 * acerto é um movimento a mais, visível no extrato.
 */
export function TransferForm({ accounts, onDone }: { accounts: MoneyAccount[]; onDone: () => void }) {
  const active = accounts.filter((a) => a.active);
  const [mode, setMode] = useState<"transfer" | "adjust">("transfer");
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [direction, setDirection] = useState<"in" | "out">("out");
  const [amount, setAmount] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = Number(amount.replace(",", "."));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!(value > 0)) return;
    setSaving(true);
    setError(null);
    try {
      if (mode === "transfer") {
        await transferMoney({ fromAccountId: fromId, toAccountId: toId, amount: value, description: text || undefined });
      } else {
        await adjustMoney({ accountId, amount: direction === "in" ? value : -value, reason: text });
      }
      setAmount("");
      setText("");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  }

  const select = (value: string, onChange: (v: string) => void, exclude?: string) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded border px-3 py-2 text-sm" required>
      <option value="">Escolha...</option>
      {active
        .filter((a) => a.id !== exclude)
        .map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
    </select>
  );

  return (
    <form onSubmit={submit} className="card space-y-3 p-5">
      <div className="flex gap-2">
        <button type="button" onClick={() => setMode("transfer")} className={`rounded px-3 py-1.5 text-sm ${mode === "transfer" ? "btn-brand" : "border hover:bg-zinc-50"}`}>
          Transferir entre contas
        </button>
        <button type="button" onClick={() => setMode("adjust")} className={`rounded px-3 py-1.5 text-sm ${mode === "adjust" ? "btn-brand" : "border hover:bg-zinc-50"}`}>
          Acerto de saldo
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        {mode === "transfer" ? (
          <>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              De {select(fromId, setFromId, toId)}
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Para {select(toId, setToId, fromId)}
            </label>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Conta {select(accountId, setAccountId)}
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Tipo
              <select value={direction} onChange={(e) => setDirection(e.target.value as "in" | "out")} className="rounded border px-3 py-2 text-sm">
                <option value="out">Tem menos do que o sistema</option>
                <option value="in">Tem mais do que o sistema</option>
              </select>
            </label>
          </>
        )}
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          Valor
          <input type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="rounded border px-3 py-2 text-sm" required />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          {mode === "transfer" ? "Descrição (opcional)" : "Motivo (obrigatório)"}
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={mode === "transfer" ? "Ex.: depósito no banco" : "Ex.: contagem do cofre"}
            className="rounded border px-3 py-2 text-sm"
            required={mode === "adjust"}
          />
        </label>
      </div>

      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving || !(value > 0)} className="btn-brand rounded px-4 py-1.5 text-sm disabled:opacity-50">
          {saving ? "Salvando..." : mode === "transfer" ? "Transferir" : "Lançar acerto"}
        </button>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </form>
  );
}
