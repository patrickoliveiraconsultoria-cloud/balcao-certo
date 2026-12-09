"use client";
import { ErrorState } from "@/components/ui/States";

import type { MoneyAccount, MoneyAccountKind, MoneyMovement, OwnerSummary } from "@pata-beer/shared-types";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { OwnerAccountability } from "@/components/money/OwnerAccountability";
import { TransferForm } from "@/components/money/TransferForm";
import { createMoneyAccount, getMoneyStatement, getOwnerSummary, listMoneyAccounts, updateMoneyAccount } from "@/lib/api";

const KIND_LABEL: Record<MoneyAccountKind, string> = {
  drawer: "Gaveta do caixa",
  owner: "Com o dono",
  safe: "Cofre",
  bank: "Banco",
  credit_card: "Cartão de crédito",
  other: "Outra",
};

const MOVEMENT_LABEL: Record<MoneyMovement["kind"], string> = {
  cash_sales: "Vendas em dinheiro",
  closing_difference: "Sobra/falta no fechamento",
  transfer: "Transferência",
  payment: "Pagamento",
  receipt: "Recebimento",
  owner_draw: "Uso pessoal do dono",
  adjustment: "Acerto",
};

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Contas e saldos: onde está o dinheiro da loja (gavetas, cofre, bancos, com o dono) e o que entrou/saiu de cada uma. */
export default function MoneyAccountsPage() {
  const [accounts, setAccounts] = useState<MoneyAccount[]>([]);
  const [owner, setOwner] = useState<OwnerSummary | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [statement, setStatement] = useState<MoneyMovement[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ name: string; kind: Exclude<MoneyAccountKind, "drawer">; openingBalance: string }>({
    name: "",
    kind: "safe",
    openingBalance: "0",
  });
  const [saving, setSaving] = useState(false);

  async function refresh() {
    try {
      const [list, summary] = await Promise.all([listMoneyAccounts(), getOwnerSummary()]);
      setAccounts(list);
      setOwner(summary);
      if (expanded) setStatement(await getMoneyStatement(expanded));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar as contas");
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggle(id: string) {
    if (expanded === id) {
      setExpanded(null);
      setStatement(null);
      return;
    }
    setExpanded(id);
    setStatement(null);
    setStatement(await getMoneyStatement(id).catch(() => []));
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await createMoneyAccount({ name: form.name, kind: form.kind, openingBalance: Number(form.openingBalance.replace(",", ".")) || 0 });
      setForm({ name: "", kind: "safe", openingBalance: "0" });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar conta");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(a: MoneyAccount) {
    try {
      await updateMoneyAccount(a.id, { active: !a.active });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar conta");
    }
  }

  const total = accounts.filter((a) => a.active).reduce((sum, a) => sum + a.balance, 0);

  return (
    <div className="page">
      <div>
        <h1 className="page-title">Contas e saldos</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Onde está o dinheiro da loja. Gavetas são atualizadas a cada fechamento de caixa sincronizado.
        </p>
      </div>

      {error && <ErrorState message={error} compact />}

      {owner && <OwnerAccountability summary={owner} accounts={accounts} onChanged={refresh} />}

      <div className="card overflow-hidden p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Conta</th>
              <th className="px-3 py-2">Tipo</th>
              <th className="px-3 py-2 text-right">Saldo</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <Fragment key={a.id}>
                <tr className={`cursor-pointer border-b hover:bg-zinc-50 ${a.active ? "" : "text-zinc-400"}`} onClick={() => toggle(a.id)}>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-1.5">
                      {expanded === a.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      {a.name}
                      {!a.active && <span className="text-xs">(desativada)</span>}
                    </span>
                  </td>
                  <td className="px-3 py-2">{KIND_LABEL[a.kind]}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums" style={{ color: a.balance < 0 ? "#b91c1c" : undefined }}>
                    {brl(a.balance)}
                  </td>
                  <td className="px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                    {a.kind !== "drawer" && (
                      <button type="button" onClick={() => toggleActive(a)} className="text-xs text-zinc-500 hover:underline">
                        {a.active ? "desativar" : "reativar"}
                      </button>
                    )}
                  </td>
                </tr>
                {expanded === a.id && (
                  <tr className="border-b bg-zinc-50">
                    <td colSpan={4} className="px-3 py-3">
                      {!statement ? (
                        <p className="text-xs text-zinc-400">Carregando...</p>
                      ) : statement.length === 0 ? (
                        <p className="text-xs text-zinc-400">Nenhum movimento ainda. Saldo inicial: {brl(a.openingBalance)}.</p>
                      ) : (
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-left text-zinc-500">
                              <th className="py-1">Data</th>
                              <th className="py-1">O quê</th>
                              <th className="py-1">Descrição</th>
                              <th className="py-1 text-right">Valor</th>
                              <th className="py-1 text-right">Saldo</th>
                            </tr>
                          </thead>
                          <tbody>
                            {statement.map((m) => (
                              <tr key={m.id} className={m.reversedAt ? "text-zinc-400 line-through" : ""}>
                                <td className="py-1">{new Date(m.occurredAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</td>
                                <td className="py-1">
                                  {MOVEMENT_LABEL[m.kind]}
                                  {m.counterpartAccountName && (
                                    <span className="text-zinc-500"> {m.amount < 0 ? "→" : "←"} {m.counterpartAccountName}</span>
                                  )}
                                </td>
                                <td className="py-1">
                                  {m.description ?? "—"}
                                  {m.createdByName && <span className="text-zinc-400"> · {m.createdByName}</span>}
                                </td>
                                <td className="py-1 text-right tabular-nums" style={{ color: m.amount < 0 ? "#b91c1c" : undefined }}>
                                  {m.amount > 0 ? "+" : ""}
                                  {brl(m.amount)}
                                </td>
                                <td className="py-1 text-right tabular-nums">{brl(m.balanceAfter)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="px-3 py-2" colSpan={2}>
                Total (contas ativas)
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{brl(total)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>

      <TransferForm accounts={accounts} onDone={refresh} />

      <form onSubmit={create} className="card grid grid-cols-1 gap-3 p-5 sm:grid-cols-4">
        <h2 className="text-sm font-medium sm:col-span-4">Nova conta</h2>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          Nome
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Cofre, Banco Inter" className="rounded border px-3 py-2 text-sm" required />
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          Tipo
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as typeof form.kind })} className="rounded border px-3 py-2 text-sm">
            <option value="safe">Cofre</option>
            <option value="bank">Banco</option>
            <option value="credit_card">Cartão de crédito</option>
            <option value="owner">Com o dono / sócio</option>
            <option value="other">Outra</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-zinc-500">
          Saldo atual (hoje)
          <input type="number" step="0.01" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} className="rounded border px-3 py-2 text-sm" />
        </label>
        <div className="flex items-end">
          <button type="submit" disabled={saving || !form.name.trim()} className="btn-brand w-full">
            {saving ? "Criando..." : "Criar conta"}
          </button>
        </div>
      </form>
    </div>
  );
}
