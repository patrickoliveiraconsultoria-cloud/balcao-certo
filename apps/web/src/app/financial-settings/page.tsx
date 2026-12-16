"use client";
import { ErrorState } from "@/components/ui/States";

import type { Acquirer, AcquirerFeeRule, ChartOfAccount } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { ClosingEmailSection } from "@/components/ClosingEmailSection";
import { useEffect, useState } from "react";
import {
  createAcquirer,
  createAcquirerFeeRule,
  createChartOfAccount,
  listAcquirerFeeRules,
  listAcquirers,
  listChartOfAccounts,
  updateChartOfAccount,
} from "@/lib/api";

const DRE_GROUP_LABEL: Record<string, string> = {
  sales_tax: "Impostos sobre vendas",
  nonrecurring_expense: "Despesa não recorrente",
  revenue: "Receita",
  cogs: "Custo de mercadoria (CMV)",
  fixed_expense: "Despesa fixa",
  variable_expense: "Despesa variável",
  acquirer_fee: "Taxa de adquirente",
  owner_draw: "Pró-labore / retirada do dono",
  loan_payment: "Pagamento de empréstimo",
  owner_contribution: "Aporte do dono",
  loan_received: "Empréstimo recebido",
};

const PAYMENT_METHOD_LABEL: Record<string, string> = {
  debit: "Débito",
  credit_1x: "Crédito à vista",
  credit_installments: "Crédito parcelado",
  pix: "Pix",
};

const CARD_BRAND_LABEL: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  elo: "Elo",
  amex: "Amex",
  hipercard: "Hipercard",
  outra: "Outra",
};

const BRAND_METHODS = new Set(["debit", "credit_1x", "credit_installments"]);

export default function FinancialSettingsPage() {
  const [tab, setTab] = useState<"chart" | "acquirers" | "closingEmail">("chart");

  return (
    <div className="page">
      <h1 className="page-title">Configurações</h1>

      <div className="flex gap-2">
        <button
          onClick={() => setTab("chart")}
          className={`rounded px-3 py-1.5 text-sm ${tab === "chart" ? "btn-brand" : "border hover:bg-zinc-50"}`}
        >
          Plano de contas
        </button>
        <button
          onClick={() => setTab("acquirers")}
          className={`rounded px-3 py-1.5 text-sm ${tab === "acquirers" ? "btn-brand" : "border hover:bg-zinc-50"}`}
        >
          Adquirentes e taxas
        </button>
        <button
          onClick={() => setTab("closingEmail")}
          className={`rounded px-3 py-1.5 text-sm ${tab === "closingEmail" ? "btn-brand" : "border hover:bg-zinc-50"}`}
        >
          E-mail do fechamento
        </button>
      </div>

      {tab === "chart" && <ChartOfAccountsSection />}
      {tab === "acquirers" && <AcquirersSection />}
      {tab === "closingEmail" && <ClosingEmailSection />}
    </div>
  );
}

function ChartOfAccountsSection() {
  const [accounts, setAccounts] = useState<ChartOfAccount[]>([]);
  const [name, setName] = useState("");
  const [dreGroup, setDreGroup] = useState("fixed_expense");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      setAccounts(await listChartOfAccounts(true));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar plano de contas");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createChartOfAccount({ name, dreGroup: dreGroup as ChartOfAccount["dreGroup"] });
      setName("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar conta");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(account: ChartOfAccount) {
    try {
      await updateChartOfAccount(account.id, { active: !account.active });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar conta");
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-zinc-500">
        Cada conta cadastrada aqui aparece na hora de lançar uma despesa/receita, e soma pro grupo certo no DRE do mês.
      </p>

      <motion.form
        onSubmit={handleCreate}
        className="card grid grid-cols-2 gap-3 p-5 sm:grid-cols-4"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <input
          placeholder="Nome (ex: Energia elétrica)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="col-span-2 rounded border px-3 py-2 sm:col-span-2"
          required
        />
        <select value={dreGroup} onChange={(e) => setDreGroup(e.target.value)} className="rounded border px-3 py-2">
          {Object.entries(DRE_GROUP_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button type="submit" disabled={saving} className="btn-brand">
          {saving ? "Salvando..." : "Adicionar"}
        </button>
      </motion.form>

      {error && <ErrorState message={error} compact />}

      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Nome</th>
              <th className="px-3 py-2">Grupo (DRE)</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id} className={`border-b last:border-0 ${a.active ? "" : "opacity-50"}`}>
                <td className="px-3 py-2">{a.name}</td>
                <td className="px-3 py-2 text-zinc-500">{DRE_GROUP_LABEL[a.dreGroup] ?? a.dreGroup}</td>
                <td className="px-3 py-2 text-right">
                  <button onClick={() => handleToggleActive(a)} className="text-xs text-zinc-500 hover:text-black">
                    {a.active ? "Desativar" : "Reativar"}
                  </button>
                </td>
              </tr>
            ))}
            {accounts.length === 0 && (
              <tr>
                <td colSpan={3} className="px-3 py-6 text-center text-zinc-400">
                  Nenhuma conta cadastrada ainda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AcquirersSection() {
  const [acquirers, setAcquirers] = useState<Acquirer[]>([]);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Acquirer | null>(null);
  const [feeRules, setFeeRules] = useState<AcquirerFeeRule[]>([]);
  const [feeMethod, setFeeMethod] = useState("debit");
  const [feeBrand, setFeeBrand] = useState("visa");
  const [feePercent, setFeePercent] = useState("");
  const [savingFee, setSavingFee] = useState(false);

  async function refresh() {
    try {
      setAcquirers(await listAcquirers());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar adquirentes");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function refreshFeeRules(acquirerId: string) {
    try {
      setFeeRules(await listAcquirerFeeRules(acquirerId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar taxas");
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createAcquirer({ name });
      setName("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar adquirente");
    } finally {
      setSaving(false);
    }
  }

  function handleSelect(acquirer: Acquirer) {
    setSelected(acquirer);
    refreshFeeRules(acquirer.id);
  }

  async function handleCreateFeeRule(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSavingFee(true);
    setError(null);
    try {
      await createAcquirerFeeRule(selected.id, {
        paymentMethod: feeMethod,
        cardBrand: BRAND_METHODS.has(feeMethod) ? feeBrand : null,
        feePercent: Number(feePercent.replace(",", ".")),
      });
      setFeePercent("");
      await refreshFeeRules(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar taxa");
    } finally {
      setSavingFee(false);
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-zinc-500">
        A taxa cadastrada aqui é a que entra no cálculo do líquido de cada venda em cartão/pix, e é o que puxa a linha de
        &quot;taxa de adquirente&quot; no DRE.
      </p>

      <motion.form
        onSubmit={handleCreate}
        className="card flex gap-3 p-5"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <input
          placeholder="Nome do adquirente (ex: InfinitePay)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="flex-1 rounded border px-3 py-2"
          required
        />
        <button type="submit" disabled={saving} className="btn-brand">
          {saving ? "Salvando..." : "Adicionar"}
        </button>
      </motion.form>

      {error && <ErrorState message={error} compact />}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card space-y-2 p-4">
          <h2 className="text-sm font-medium">Adquirentes</h2>
          <ul className="divide-y text-sm">
            {acquirers.map((a) => (
              <li key={a.id}>
                <button
                  onClick={() => handleSelect(a)}
                  className={`w-full rounded px-2 py-2 text-left hover:bg-zinc-50 ${selected?.id === a.id ? "bg-zinc-100 font-medium" : ""}`}
                >
                  {a.name}
                </button>
              </li>
            ))}
            {acquirers.length === 0 && <li className="py-4 text-center text-zinc-400">Nenhum adquirente cadastrado.</li>}
          </ul>
        </div>

        <div className="card space-y-3 p-4">
          <h2 className="text-sm font-medium">{selected ? `Taxas — ${selected.name}` : "Selecione um adquirente"}</h2>
          {selected && (
            <>
              <form onSubmit={handleCreateFeeRule} className="flex flex-wrap gap-2">
                <select value={feeMethod} onChange={(e) => setFeeMethod(e.target.value)} className="rounded border px-2 py-1.5 text-sm">
                  {Object.entries(PAYMENT_METHOD_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                {BRAND_METHODS.has(feeMethod) && (
                  <select value={feeBrand} onChange={(e) => setFeeBrand(e.target.value)} className="rounded border px-2 py-1.5 text-sm">
                    {Object.entries(CARD_BRAND_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="number"
                  step="0.01"
                  placeholder="% taxa"
                  value={feePercent}
                  onChange={(e) => setFeePercent(e.target.value)}
                  className="w-24 rounded border px-2 py-1.5 text-sm"
                  required
                />
                <button type="submit" disabled={savingFee} className="btn-secondary btn-sm">
                  {savingFee ? "Salvando..." : "Adicionar"}
                </button>
              </form>
              <ul className="divide-y text-sm">
                {feeRules.map((r) => (
                  <li key={r.id} className="flex items-center justify-between py-1.5">
                    <span>
                      {PAYMENT_METHOD_LABEL[r.paymentMethod] ?? r.paymentMethod}
                      {r.cardBrand && ` · ${CARD_BRAND_LABEL[r.cardBrand] ?? r.cardBrand}`}
                    </span>
                    <span className="text-zinc-500">{r.feePercent.toFixed(2)}%</span>
                  </li>
                ))}
                {feeRules.length === 0 && <li className="py-4 text-center text-zinc-400">Nenhuma taxa cadastrada.</li>}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
