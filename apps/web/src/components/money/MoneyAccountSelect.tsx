"use client";
import type { MoneyAccount, MoneyAccountKind } from "@pata-beer/shared-types";
import { useState } from "react";
import { createMoneyAccount } from "@/lib/api";
import { brl } from "@/lib/format";

const NEW = "__new";

const KIND_GROUP: [MoneyAccountKind, string][] = [
  ["drawer", "Caixa"],
  ["safe", "Cofre"],
  ["bank", "Banco"],
  ["credit_card", "Cartão de crédito"],
  ["owner", "Com o dono"],
  ["other", "Outras"],
];

/**
 * Escolha da conta de onde saiu (ou para onde entrou) o dinheiro, agrupada por
 * tipo, com "+ Cadastrar nova conta" ali mesmo (banco, cartão de crédito...).
 */
export function MoneyAccountSelect({
  accounts,
  value,
  onChange,
  onCreated,
  placeholder = "Escolha a conta...",
  showBalance = false,
  className = "rounded border px-3 py-2 text-sm",
  suggestKind = "bank",
}: {
  accounts: MoneyAccount[];
  value: string;
  onChange: (id: string) => void;
  /** Avisado depois de cadastrar: recarregue a lista de contas. */
  onCreated: (account: MoneyAccount) => void | Promise<void>;
  placeholder?: string;
  showBalance?: boolean;
  className?: string;
  suggestKind?: Exclude<MoneyAccountKind, "drawer">;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Exclude<MoneyAccountKind, "drawer">>(suggestKind);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const active = accounts.filter((a) => a.active);

  async function save() {
    if (!name.trim()) {
      setError("Dê um nome (ex.: InfinitePay, Nubank, Cartão Itaú).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await createMoneyAccount({ name: name.trim(), kind, openingBalance: 0 });
      await onCreated(created);
      onChange(created.id);
      setCreating(false);
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar a conta");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <select
        value={value}
        onChange={(e) => {
          if (e.target.value === NEW) {
            setKind(suggestKind);
            setCreating(true);
            return;
          }
          onChange(e.target.value);
        }}
        className={className}
      >
        <option value="">{placeholder}</option>
        {KIND_GROUP.map(([k, label]) => {
          const list = active.filter((a) => a.kind === k);
          if (list.length === 0) return null;
          return (
            <optgroup key={k} label={label}>
              {list.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {showBalance ? ` (saldo ${brl(a.balance)})` : ""}
                </option>
              ))}
            </optgroup>
          );
        })}
        <option value={NEW}>+ Cadastrar nova conta (banco, cartão...)</option>
      </select>
      {creating && (
        <span className="mt-2 flex flex-wrap items-center gap-2 rounded border bg-zinc-50 p-2 text-xs text-zinc-600">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome (ex.: InfinitePay)"
            className="min-w-40 flex-1 rounded border px-2 py-1.5 text-sm text-zinc-900"
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
            className="rounded border px-2 py-1.5 text-sm text-zinc-900"
          >
            <option value="bank">Banco / conta digital</option>
            <option value="credit_card">Cartão de crédito</option>
            <option value="safe">Cofre</option>
            <option value="owner">Com o dono / sócio</option>
            <option value="other">Outra</option>
          </select>
          <button type="button" disabled={busy} onClick={save} className="btn-brand btn-sm">
            {busy ? "Salvando..." : "Cadastrar"}
          </button>
          <button type="button" onClick={() => setCreating(false)} className="text-zinc-500 hover:underline">
            cancelar
          </button>
          {error && <span className="w-full text-red-700">{error}</span>}
        </span>
      )}
    </>
  );
}
