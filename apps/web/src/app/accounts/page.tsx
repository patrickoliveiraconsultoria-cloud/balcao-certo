"use client";
import { ErrorState } from "@/components/ui/States";
import { brl } from "@/lib/format";

import type { AccountPayableReceivable, AccountTransaction, ChartOfAccount, Customer, DreGroup, MoneyAccount, RecurringExpense, Supplier } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, FileSpreadsheet, Repeat, Trash2, Undo2 } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import {
  createAccount,
  createRecurringExpense,
  deactivateRecurringExpense,
  deleteAccount,
  formatDateOnly,
  getAccountsSummary,
  listAccounts,
  listMoneyAccounts,
  createChartOfAccount,
  listAccountTransactions,
  listChartOfAccounts,
  listCustomers,
  listRecurringExpenses,
  listSuppliers,
  payAccount,
  reverseAccountTransaction,
  type AccountsSummary,
} from "@/lib/api";
import { exportRowsToExcel } from "@/lib/exportExcel";
import { localISODate } from "@/lib/dates";

const PAYMENT_METHOD_OPTIONS = [
  { value: "dinheiro", label: "Dinheiro" },
  { value: "pix", label: "Pix" },
  { value: "debit", label: "Cartão débito" },
  { value: "credit", label: "Cartão crédito" },
  { value: "transferencia", label: "Transferência" },
  { value: "boleto", label: "Boleto" },
];

const STATUS_LABEL: Record<string, string> = {
  open: "Aberto",
  partially_paid: "Parcial",
  paid: "Pago",
  overdue: "Vencido",
};

export default function AccountsPage() {
  const [accounts, setAccounts] = useState<AccountPayableReceivable[]>([]);
  const [summary, setSummary] = useState<AccountsSummary | null>(null);
  const [typeFilter, setTypeFilter] = useState<string>("payable");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [recurringExpenses, setRecurringExpenses] = useState<RecurringExpense[]>([]);
  const [showRecurringForm, setShowRecurringForm] = useState(false);
  const [recurringDescription, setRecurringDescription] = useState("");
  const [recurringAmount, setRecurringAmount] = useState("");
  const [recurringDueDay, setRecurringDueDay] = useState("10");
  const [chartOfAccounts, setChartOfAccounts] = useState<ChartOfAccount[]>([]);
  const [recurringChartAccountId, setRecurringChartAccountId] = useState("");
  const [savingRecurring, setSavingRecurring] = useState(false);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [showNewAccountForm, setShowNewAccountForm] = useState(false);
  const [newType, setNewType] = useState<"payable" | "receivable">("payable");
  const [newCounterpartyType, setNewCounterpartyType] = useState<"supplier" | "customer" | "other">("other");
  const [newCounterpartyId, setNewCounterpartyId] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newChartAccountId, setNewChartAccountId] = useState("");
  const [newDueDate, setNewDueDate] = useState(() => localISODate());
  const [newAmount, setNewAmount] = useState("");
  const [savingNewAccount, setSavingNewAccount] = useState(false);
  // "Já foi pago": cadastra e dá baixa no mesmo passo.
  const [newPaidNow, setNewPaidNow] = useState(false);
  const [newPaidAccountId, setNewPaidAccountId] = useState("");
  const [newPaidMethod, setNewPaidMethod] = useState("dinheiro");
  // "+" nova categoria do plano de contas sem sair da tela.
  const [showNewChart, setShowNewChart] = useState(false);
  const [newChartName, setNewChartName] = useState("");
  const [newChartGroup, setNewChartGroup] = useState<DreGroup>("variable_expense");
  const [textSearch, setTextSearch] = useState("");
  const [reversing, setReversing] = useState<{ accountId: string; tx: AccountTransaction } | null>(null);
  const [reversingBusy, setReversingBusy] = useState(false);

  const [payingAccount, setPayingAccount] = useState<AccountPayableReceivable | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState("");
  const [payMethod, setPayMethod] = useState("dinheiro");
  const [payNote, setPayNote] = useState("");
  const [payMoneyAccountId, setPayMoneyAccountId] = useState("");
  const [moneyAccounts, setMoneyAccounts] = useState<MoneyAccount[]>([]);
  const [paying, setPaying] = useState(false);

  const [expandedAccountId, setExpandedAccountId] = useState<string | null>(null);
  const [transactionsByAccount, setTransactionsByAccount] = useState<Record<string, AccountTransaction[]>>({});

  async function refresh() {
    try {
      setAccounts(
        await listAccounts({
          type: typeFilter || undefined,
          status: statusFilter || undefined,
          from: from || undefined,
          to: to || undefined,
        }),
      );
      setSummary(await getAccountsSummary());
      setRecurringExpenses(await listRecurringExpenses());
      const accounts = await listChartOfAccounts();
      setChartOfAccounts(accounts);
      setRecurringChartAccountId((current) => current || accounts[0]?.id || "");
      setNewChartAccountId((current) => current || accounts[0]?.id || "");
      setSuppliers(await listSuppliers());
      setCustomers(await listCustomers());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar contas");
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeFilter, statusFilter, from, to]);

  async function handleCreateRecurring(e: React.FormEvent) {
    e.preventDefault();
    const chartAccount = chartOfAccounts.find((c) => c.id === recurringChartAccountId);
    if (!chartAccount) {
      setError("Cadastre uma conta no plano de contas antes (Financeiro > Plano de contas e taxas)");
      return;
    }
    setSavingRecurring(true);
    setError(null);
    try {
      await createRecurringExpense({
        description: recurringDescription,
        amount: Number(recurringAmount),
        dueDay: Number(recurringDueDay),
        dreCategory: chartAccount.dreGroup,
        counterpartyType: "other",
      });
      setRecurringDescription("");
      setRecurringAmount("");
      setRecurringDueDay("10");
      setShowRecurringForm(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar despesa recorrente");
    } finally {
      setSavingRecurring(false);
    }
  }

  async function handleDeactivateRecurring(id: string) {
    if (!confirm("Desativar essa despesa recorrente? Ela para de gerar novas contas, mas as já lançadas continuam.")) return;
    try {
      await deactivateRecurringExpense(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao desativar despesa recorrente");
    }
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setSavingNewAccount(true);
    setError(null);
    try {
      if (newPaidNow && !newPaidAccountId) throw new Error("Escolha de qual conta saiu (ou pra qual entrou) o dinheiro");
      const created = await createAccount({
        type: newType,
        counterpartyType: newCounterpartyType,
        counterpartyId: newCounterpartyType === "other" ? null : newCounterpartyId || null,
        chartOfAccountId: newChartAccountId,
        dueDate: newDueDate,
        amount: Number(newAmount.replace(",", ".")),
        description: newDescription || null,
      });
      if (newPaidNow) {
        try {
          await payAccount(created.id, {
            amount: created.amount,
            method: newPaidMethod,
            moneyAccountId: newPaidAccountId,
            paidAt: new Date(`${newDueDate}T12:00:00`).toISOString(),
          });
        } catch (payErr) {
          // A conta já existe: avisa que ficou em aberto em vez de perder o cadastro.
          throw new Error(
            `Conta cadastrada, mas a baixa falhou (${payErr instanceof Error ? payErr.message : "erro"}). Registre o pagamento na lista.`,
          );
        }
      }
      setNewPaidNow(false);
      setNewCounterpartyId("");
      setNewDescription("");
      setNewAmount("");
      setShowNewAccountForm(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar conta");
    } finally {
      setSavingNewAccount(false);
    }
  }

  function openPayModal(account: AccountPayableReceivable) {
    setPayingAccount(account);
    setPayAmount((account.amount - account.paidAmount).toFixed(2));
    setPayDate(localISODate());
    setPayMethod("dinheiro");
    setPayNote("");
    setPayMoneyAccountId("");
    // Lista fresca a cada pagamento: saldo atualizado e contas novas/desativadas.
    listMoneyAccounts()
      .then((list) => setMoneyAccounts(list.filter((m) => m.active)))
      .catch(() => setMoneyAccounts([]));
  }

  async function handleConfirmPay(e: React.FormEvent) {
    e.preventDefault();
    if (!payingAccount) return;
    const amount = Number(payAmount.replace(",", "."));
    if (!amount || amount <= 0 || !payMoneyAccountId) return;

    setPaying(true);
    setError(null);
    try {
      await payAccount(payingAccount.id, {
        amount,
        method: payMethod,
        accountNote: payNote || null,
        moneyAccountId: payMoneyAccountId,
        paidAt: new Date(`${payDate}T12:00:00`).toISOString(),
      });
      setPayingAccount(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao registrar pagamento");
    } finally {
      setPaying(false);
    }
  }

  async function toggleTransactions(accountId: string) {
    if (expandedAccountId === accountId) {
      setExpandedAccountId(null);
      return;
    }
    setExpandedAccountId(accountId);
    if (!transactionsByAccount[accountId]) {
      try {
        const txs = await listAccountTransactions(accountId);
        setTransactionsByAccount((prev) => ({ ...prev, [accountId]: txs }));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erro ao carregar pagamentos");
      }
    }
  }

  async function confirmReverse() {
    if (!reversing) return;
    const { accountId, tx } = reversing;
    setReversingBusy(true);
    try {
      await reverseAccountTransaction(tx.id);
      const txs = await listAccountTransactions(accountId);
      setTransactionsByAccount((prev) => ({ ...prev, [accountId]: txs }));
      setReversing(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao estornar pagamento");
    } finally {
      setReversingBusy(false);
    }
  }

  function ensureMoneyAccountsLoaded() {
    if (moneyAccounts.length > 0) return;
    listMoneyAccounts()
      .then((list) => setMoneyAccounts(list.filter((m) => m.active)))
      .catch(() => setMoneyAccounts([]));
  }

  async function handleCreateChart() {
    const name = newChartName.trim();
    if (!name) return;
    try {
      const created = await createChartOfAccount({ name, dreGroup: newChartGroup });
      setChartOfAccounts((prev) => [...prev, created]);
      setNewChartAccountId(created.id);
      setNewChartName("");
      setShowNewChart(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar categoria");
    }
  }

  // Credores avulsos (energia, internet, contador...) já usados antes viram sugestão.
  const creditorSuggestions = Array.from(
    new Set(
      [...accounts.filter((a) => a.counterpartyType === "other").map((a) => a.description), ...recurringExpenses.map((r) => r.description)].filter(
        (d): d is string => Boolean(d && d.trim()),
      ),
    ),
  ).sort((x, y) => x.localeCompare(y, "pt-BR"));

  const search = textSearch.trim().toLowerCase();
  const visibleAccounts = search
    ? accounts.filter((a) =>
        [a.counterpartyName, a.description, a.chartOfAccountName].some((v) => v?.toLowerCase().includes(search)),
      )
    : accounts;

  async function handleDeleteAccount(account: AccountPayableReceivable) {
    if (!confirm("Excluir essa conta? Essa ação não pode ser desfeita.")) return;
    try {
      await deleteAccount(account.id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir conta");
    }
  }

  return (
    <div className="page">
      <h1 className="page-title">Contas a pagar e receber</h1>

      {summary && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <SummaryCard label="A pagar vencido" value={summary.payable.overdue} tone="critical" />
          <SummaryCard label="A pagar em 7 dias" value={summary.payable.dueSoon} tone="warning" />
          <SummaryCard label="A receber vencido" value={summary.receivable.overdue} tone="critical" />
          <SummaryCard label="A receber em 7 dias" value={summary.receivable.dueSoon} tone="warning" />
        </div>
      )}

      <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
        <div className="flex items-center justify-between">
          <h2 className="font-medium">Contas avulsas</h2>
          <button type="button" onClick={() => setShowNewAccountForm((v) => !v)} className="btn-secondary btn-sm">
            {showNewAccountForm ? "Cancelar" : "+ Nova conta"}
          </button>
        </div>

        {showNewAccountForm && (
          <form onSubmit={handleCreateAccount} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <select value={newType} onChange={(e) => setNewType(e.target.value as "payable" | "receivable")} className="rounded border px-3 py-2 text-sm">
              <option value="payable">A pagar</option>
              <option value="receivable">A receber</option>
            </select>
            <select
              value={newCounterpartyType}
              onChange={(e) => {
                setNewCounterpartyType(e.target.value as "supplier" | "customer" | "other");
                setNewCounterpartyId("");
              }}
              className="rounded border px-3 py-2 text-sm"
            >
              <option value="other">Outro credor (energia, internet, contador...)</option>
              <option value="supplier">Fornecedor</option>
              <option value="customer">Cliente</option>
            </select>
            {newCounterpartyType === "other" ? (
              <>
                <input
                  placeholder="Credor / descrição (ex: Enel - energia, Contador)"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  list="creditor-suggestions"
                  className="col-span-2 rounded border px-3 py-2 text-sm"
                  required
                />
                <datalist id="creditor-suggestions">
                  {creditorSuggestions.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </>
            ) : (
              <select value={newCounterpartyId} onChange={(e) => setNewCounterpartyId(e.target.value)} className="col-span-2 rounded border px-3 py-2 text-sm" required>
                <option value="">Selecione...</option>
                {(newCounterpartyType === "supplier" ? suppliers : customers).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <div className="flex gap-1">
              <select
                value={newChartAccountId}
                onChange={(e) => setNewChartAccountId(e.target.value)}
                className="min-w-0 flex-1 rounded border px-3 py-2 text-sm"
                required
              >
                {chartOfAccounts.length === 0 && <option value="">Cadastre uma categoria</option>}
                {chartOfAccounts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowNewChart((v) => !v)}
                title="Nova categoria do plano de contas"
                className="rounded border px-3 text-sm hover:bg-zinc-50"
              >
                +
              </button>
            </div>
            {showNewChart && (
              <div className="col-span-2 flex flex-wrap gap-2 rounded border bg-zinc-50 p-2 sm:col-span-4">
                <input
                  placeholder="Nome da categoria (ex: Energia)"
                  value={newChartName}
                  onChange={(e) => setNewChartName(e.target.value)}
                  className="min-w-40 flex-1 rounded border px-3 py-1.5 text-sm"
                />
                <select
                  value={newChartGroup}
                  onChange={(e) => setNewChartGroup(e.target.value as typeof newChartGroup)}
                  className="btn-secondary btn-sm"
                >
                  <option value="fixed_expense">Despesa fixa</option>
                  <option value="variable_expense">Despesa variável</option>
                  <option value="cogs">Custo de mercadoria</option>
                  <option value="revenue">Receita</option>
                  <option value="owner_draw">Pró-labore / retirada do dono (fora do resultado)</option>
                  <option value="loan_payment">Pagamento de empréstimo (fora do resultado)</option>
                  <option value="owner_contribution">Aporte do dono (fora do resultado)</option>
                  <option value="loan_received">Empréstimo recebido (fora do resultado)</option>
                </select>
                <button type="button" onClick={handleCreateChart} className="btn-brand btn-sm">
                  Criar categoria
                </button>
              </div>
            )}
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Vencimento
              <input type="date" value={newDueDate} onChange={(e) => setNewDueDate(e.target.value)} className="rounded border px-3 py-2 text-sm" required />
            </label>
            <input
              type="number"
              step="0.01"
              placeholder="Valor"
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              className="rounded border px-3 py-2 text-sm"
              required
            />
            <div className="col-span-2 flex flex-wrap items-center gap-3 rounded border px-3 py-2 sm:col-span-4">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={newPaidNow}
                  onChange={(e) => {
                    setNewPaidNow(e.target.checked);
                    if (e.target.checked) ensureMoneyAccountsLoaded();
                  }}
                />
                {newType === "receivable" ? "Já foi recebido" : "Já foi pago"} (dá baixa junto, na data acima)
              </label>
              {newPaidNow && (
                <>
                  <select
                    value={newPaidAccountId}
                    onChange={(e) => setNewPaidAccountId(e.target.value)}
                    className="btn-secondary btn-sm"
                    required
                  >
                    <option value="">{newType === "receivable" ? "Entrou em qual conta..." : "Saiu de qual conta..."}</option>
                    {moneyAccounts.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <select value={newPaidMethod} onChange={(e) => setNewPaidMethod(e.target.value)} className="btn-secondary btn-sm">
                    {PAYMENT_METHOD_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
            <button type="submit" disabled={savingNewAccount} className="btn-brand col-span-2 sm:col-span-4">
              {savingNewAccount ? "Salvando..." : newPaidNow ? "Cadastrar já pago" : "Cadastrar conta"}
            </button>
          </form>
        )}
      </motion.div>

      <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-medium">
            <Repeat size={16} /> Despesas fixas recorrentes
          </h2>
          <button type="button" onClick={() => setShowRecurringForm((v) => !v)} className="btn-secondary btn-sm">
            {showRecurringForm ? "Cancelar" : "+ Nova recorrente"}
          </button>
        </div>

        {showRecurringForm && (
          <form onSubmit={handleCreateRecurring} className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <input
              placeholder="Descrição (ex: Aluguel)"
              value={recurringDescription}
              onChange={(e) => setRecurringDescription(e.target.value)}
              className="col-span-2 rounded border px-3 py-2 text-sm"
              required
            />
            <input
              type="number"
              step="0.01"
              placeholder="Valor"
              value={recurringAmount}
              onChange={(e) => setRecurringAmount(e.target.value)}
              className="rounded border px-3 py-2 text-sm"
              required
            />
            <input
              type="number"
              min="1"
              max="28"
              placeholder="Dia do vencimento"
              value={recurringDueDay}
              onChange={(e) => setRecurringDueDay(e.target.value)}
              className="rounded border px-3 py-2 text-sm"
              required
            />
            <select
              value={recurringChartAccountId}
              onChange={(e) => setRecurringChartAccountId(e.target.value)}
              className="rounded border px-3 py-2 text-sm"
              required
            >
              {chartOfAccounts.length === 0 && <option value="">Cadastre uma conta primeiro</option>}
              {chartOfAccounts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button type="submit" disabled={savingRecurring} className="btn-brand col-span-2 sm:col-span-5">
              {savingRecurring ? "Salvando..." : "Cadastrar"}
            </button>
          </form>
        )}

        {recurringExpenses.length > 0 && (
          <ul className="divide-y text-sm">
            {recurringExpenses.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2">
                <span className={r.active ? "" : "text-zinc-400 line-through"}>
                  {r.description} — {brl(r.amount)} todo dia {r.dueDay}
                </span>
                {r.active && (
                  <button onClick={() => handleDeactivateRecurring(r.id)} className="text-zinc-400 hover:text-red-600">
                    <Trash2 size={14} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </motion.div>

      <div className="card flex flex-wrap items-center gap-2 p-4">
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="rounded border px-3 py-2 text-sm">
          <option value="payable">A pagar</option>
          <option value="receivable">A receber</option>
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded border px-3 py-2 text-sm">
          <option value="">Todos os status</option>
          <option value="open">Aberto</option>
          <option value="partially_paid">Parcial</option>
          <option value="paid">Pago</option>
          <option value="overdue">Vencido</option>
        </select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border px-3 py-2 text-sm" />
        <span className="text-zinc-400">até</span>
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded border px-3 py-2 text-sm" />
        <input
          placeholder="Buscar credor, descrição ou categoria"
          value={textSearch}
          onChange={(e) => setTextSearch(e.target.value)}
          className="min-w-56 flex-1 rounded border px-3 py-2 text-sm"
        />
      </div>

      {error && <ErrorState message={error} compact />}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() =>
            exportRowsToExcel(
              `contas-${localISODate()}.xlsx`,
              "Contas",
              accounts.map((a) => ({
                Vencimento: formatDateOnly(a.dueDate),
                Contraparte: a.counterpartyName ?? "",
                Categoria: a.dreCategory,
                Valor: a.amount,
                Pago: a.paidAmount,
                Status: STATUS_LABEL[a.status] ?? a.status,
              })),
            )
          }
          disabled={accounts.length === 0}
          className="flex items-center gap-1.5 rounded border px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-50"
        >
          <FileSpreadsheet size={14} /> Exportar Excel
        </button>
      </div>

      <div className="card overflow-hidden p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Vencimento</th>
              <th className="px-3 py-2">Contraparte</th>
              <th className="px-3 py-2">Categoria</th>
              <th className="px-3 py-2">Valor</th>
              <th className="px-3 py-2">Pago</th>
              <th className="px-3 py-2">Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {visibleAccounts.map((a) => {
              const isOverdue = a.status !== "paid" && a.dueDate.slice(0, 10) < localISODate();
              const expanded = expandedAccountId === a.id;
              return (
                <Fragment key={a.id}>
                  <motion.tr className="border-b last:border-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    <td className="px-3 py-2">
                      <button onClick={() => toggleTransactions(a.id)} className="flex items-center gap-1 text-zinc-400 hover:text-black">
                        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        {formatDateOnly(a.dueDate)}
                      </button>
                    </td>
                    <td className="px-3 py-2">{a.counterpartyName ?? "—"}</td>
                    <td className="px-3 py-2 text-zinc-500">{a.chartOfAccountName ?? a.dreCategory}</td>
                    <td className="px-3 py-2 font-medium">{brl(a.amount)}</td>
                    <td className="px-3 py-2 text-zinc-500">{brl(a.paidAmount)}</td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1 text-xs">
                        {a.status === "paid" ? (
                          <CheckCircle2 size={13} className="text-green-600" />
                        ) : isOverdue ? (
                          <AlertTriangle size={13} className="text-red-600" />
                        ) : null}
                        {STATUS_LABEL[a.status] ?? a.status}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {a.status !== "paid" && (
                          <button onClick={() => openPayModal(a)} className="rounded border px-2 py-1 text-xs hover:bg-zinc-50">
                            Registrar pagamento
                          </button>
                        )}
                        {a.paidAmount === 0 && (
                          <button onClick={() => handleDeleteAccount(a)} className="text-zinc-400 hover:text-red-600" title="Excluir conta">
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </motion.tr>
                  {expanded && (
                    <tr className="border-b bg-zinc-50">
                      <td colSpan={7} className="px-3 py-3">
                        {!transactionsByAccount[a.id] ? (
                          <p className="text-xs text-zinc-400">Carregando...</p>
                        ) : transactionsByAccount[a.id].length === 0 ? (
                          <p className="text-xs text-zinc-400">Nenhum pagamento registrado ainda.</p>
                        ) : (
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-left text-zinc-500">
                                <th className="py-1">Data</th>
                                <th className="py-1">Valor</th>
                                <th className="py-1">Forma</th>
                                <th className="py-1">Conta</th>
                                <th className="py-1"></th>
                              </tr>
                            </thead>
                            <tbody>
                              {transactionsByAccount[a.id].map((tx) => (
                                <tr key={tx.id} className={tx.reversedAt ? "text-zinc-400 line-through" : ""}>
                                  <td className="py-1">{new Date(tx.paidAt).toLocaleString("pt-BR")}</td>
                                  <td className="py-1 font-medium">{brl(tx.amount)}</td>
                                  <td className="py-1">{PAYMENT_METHOD_OPTIONS.find((m) => m.value === tx.method)?.label ?? tx.method ?? "—"}</td>
                                  <td className="py-1">
                                    {tx.moneyAccountName ?? "—"}
                                    {tx.accountNote && <span className="block text-zinc-400">{tx.accountNote}</span>}
                                  </td>
                                  <td className="py-1">
                                    {!tx.reversedAt && (
                                      <button
                                        onClick={() => setReversing({ accountId: a.id, tx })}
                                        className="flex items-center gap-1 text-red-600 hover:underline"
                                      >
                                        <Undo2 size={12} /> Estornar
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {accounts.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-zinc-400">
                  Nenhuma conta encontrada para esse filtro.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {reversing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setReversing(null)}>
          <motion.div
            className="card w-full max-w-sm space-y-3 p-5"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-medium">Estornar pagamento</h2>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-zinc-500">Valor</dt>
                <dd className="font-medium">{brl(reversing.tx.amount)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500">Data</dt>
                <dd>{new Date(reversing.tx.paidAt).toLocaleDateString("pt-BR")}</dd>
              </div>
              {reversing.tx.moneyAccountName && (
                <div className="flex justify-between">
                  <dt className="text-zinc-500">Conta</dt>
                  <dd>{reversing.tx.moneyAccountName}</dd>
                </div>
              )}
            </dl>
            <p className="text-xs text-zinc-500">
              O valor volta pro saldo em aberto da conta e devolve o dinheiro à conta de origem. O pagamento continua no histórico,
              riscado — nada é apagado.
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={confirmReverse} disabled={reversingBusy} className="btn-danger flex-1">
                {reversingBusy ? "Estornando..." : "Estornar"}
              </button>
              <button type="button" onClick={() => setReversing(null)} className="flex-1 rounded border px-3 py-2">
                Cancelar
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {payingAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setPayingAccount(null)}>
          <motion.form
            onSubmit={handleConfirmPay}
            className="card w-full max-w-sm space-y-3 p-5"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-medium">Registrar pagamento</h2>
            <p className="text-sm text-zinc-500">{payingAccount.counterpartyName ?? payingAccount.chartOfAccountName}</p>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Valor
              <input type="number" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="rounded border px-3 py-2 text-sm" required />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Data do pagamento
              <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="rounded border px-3 py-2 text-sm" required />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Forma de pagamento
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="rounded border px-3 py-2 text-sm">
                {PAYMENT_METHOD_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              {payingAccount.type === "receivable" ? "Entrou em qual conta" : "Saiu de qual conta"} *
              <select
                value={payMoneyAccountId}
                onChange={(e) => setPayMoneyAccountId(e.target.value)}
                className="rounded border px-3 py-2 text-sm"
                required
              >
                <option value="">Escolha a conta...</option>
                {moneyAccounts.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} (saldo {brl(m.balance)})
                  </option>
                ))}
              </select>
              {moneyAccounts.length === 0 && (
                <span className="text-zinc-400">
                  Cadastre suas contas (cofre, bancos) em Contas e saldos.
                </span>
              )}
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Observação (opcional)
              <input
                placeholder="Ex: Pix agendado, comprovante no WhatsApp..."
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                className="rounded border px-3 py-2 text-sm"
              />
            </label>
            <div className="flex gap-2">
              <button type="submit" disabled={paying || !payMoneyAccountId} className="btn-brand flex-1">
                {paying ? "Salvando..." : "Confirmar"}
              </button>
              <button type="button" onClick={() => setPayingAccount(null)} className="flex-1 rounded border px-3 py-2">
                Cancelar
              </button>
            </div>
          </motion.form>
        </div>
      )}
    </div>
  );
}

function SummaryCard({ label, value, tone }: { label: string; value: number; tone: "critical" | "warning" }) {
  const color = tone === "critical" ? "var(--color-status-critical, #dc2626)" : "var(--color-status-warning, #d97706)";
  return (
    <div className="card p-4">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="text-lg font-semibold" style={{ color: value > 0 ? color : undefined }}>
        {brl(value)}
      </p>
    </div>
  );
}
