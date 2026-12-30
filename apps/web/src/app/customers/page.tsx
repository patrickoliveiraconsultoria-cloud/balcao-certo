"use client";
import { ErrorState } from "@/components/ui/States";

import { brl } from "@/lib/format";
import type { Customer, CustomerLedgerEntry } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { ChevronDown, ChevronRight, Pencil, Trash2, UserRound } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { SaleDetailView } from "@/components/sales/SaleDetailView";
import {
  addCustomerLedgerEntry,
  createCustomer,
  deleteCustomer,
  getCustomerLedger,
  getSaleDetail,
  listCustomers,
  listEmployees,
  updateCustomer,
  type Employee,
  type SaleDetail,
} from "@/lib/api";

export default function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [document, setDocument] = useState("");
  const [phone, setPhone] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [employeeUserId, setEmployeeUserId] = useState("");
  const [saving, setSaving] = useState(false);

  const [editing, setEditing] = useState<Customer | null>(null);
  const [ledgerFor, setLedgerFor] = useState<Customer | null>(null);
  const [ledger, setLedger] = useState<CustomerLedgerEntry[]>([]);
  const [openSale, setOpenSale] = useState<string | null>(null);
  const [sales, setSales] = useState<Record<string, SaleDetail | "error">>({});
  const [ledgerAmount, setLedgerAmount] = useState("");
  const [ledgerType, setLedgerType] = useState<"charge" | "payment">("payment");

  async function refresh(query?: string) {
    try {
      setCustomers(await listCustomers(query));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar clientes");
    }
  }

  useEffect(() => {
    refresh();
    listEmployees().then(setEmployees).catch(() => {});
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createCustomer({
        name,
        document,
        phone: phone || null,
        creditLimit: creditLimit ? Number(creditLimit) : null,
        employeeUserId: employeeUserId || null,
      });
      setName("");
      setDocument("");
      setPhone("");
      setCreditLimit("");
      setEmployeeUserId("");
      await refresh(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar cliente");
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      await updateCustomer(editing.id, {
        name: editing.name,
        document: editing.document ?? undefined,
        phone: editing.phone,
        creditLimit: editing.creditLimit,
      });
      setEditing(null);
      await refresh(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar cliente");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Remover este cliente?")) return;
    try {
      await deleteCustomer(id);
      await refresh(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao remover cliente");
    }
  }

  async function openLedger(customer: Customer) {
    setLedgerFor(customer);
    setLedger([]);
    setOpenSale(null);
    try {
      setLedger(await getCustomerLedger(customer.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao abrir o fiado");
    }
  }

  async function toggleSale(entry: CustomerLedgerEntry) {
    const saleId = entry.referenceSaleId;
    if (!saleId) return;
    if (openSale === entry.id) return setOpenSale(null);
    setOpenSale(entry.id);
    if (sales[saleId] && sales[saleId] !== "error") return;
    try {
      const sale = await getSaleDetail(saleId);
      setSales((prev) => ({ ...prev, [saleId]: sale }));
    } catch {
      setSales((prev) => ({ ...prev, [saleId]: "error" }));
    }
  }

  async function handleAddLedgerEntry() {
    if (!ledgerFor || !ledgerAmount) return;
    try {
      const updated = await addCustomerLedgerEntry(ledgerFor.id, { type: ledgerType, amount: Number(ledgerAmount) });
      setLedgerFor(updated);
      setLedger(await getCustomerLedger(updated.id));
      setLedgerAmount("");
      await refresh(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao lançar no fiado");
    }
  }

  return (
    <div className="page">
      <h1 className="page-title">Clientes</h1>

      <motion.form
        onSubmit={handleCreate}
        className="card grid grid-cols-2 gap-3 p-5 sm:grid-cols-4"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <input placeholder="Nome" value={name} onChange={(e) => setName(e.target.value)} className="col-span-2 rounded border px-3 py-2" required />
        <input placeholder="CPF/CNPJ *" value={document} onChange={(e) => setDocument(e.target.value)} className="rounded border px-3 py-2" required />
        <input placeholder="Telefone" value={phone} onChange={(e) => setPhone(e.target.value)} className="rounded border px-3 py-2" />
        <input
          placeholder="Limite de fiado (R$)"
          type="number"
          step="0.01"
          value={creditLimit}
          onChange={(e) => setCreditLimit(e.target.value)}
          className="rounded border px-3 py-2"
        />
        <select value={employeeUserId} onChange={(e) => setEmployeeUserId(e.target.value)} className="rounded border px-3 py-2 text-sm">
          <option value="">Não é funcionário</option>
          {employees.map((emp) => (
            <option key={emp.id} value={emp.id}>
              Funcionário: {emp.name}
            </option>
          ))}
        </select>
        <button type="submit" disabled={saving} className="btn-brand">
          {saving ? "Salvando..." : "Adicionar"}
        </button>
      </motion.form>

      {error && <ErrorState message={error} compact />}

      <div className="card space-y-3 p-5">
        <input
          placeholder="Buscar cliente..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            refresh(e.target.value);
          }}
          className="w-full rounded border px-3 py-2"
        />

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-zinc-50 text-left">
                <th className="px-3 py-2">Nome</th>
                <th className="px-3 py-2">Telefone</th>
                <th className="px-3 py-2">Limite fiado</th>
                <th className="px-3 py-2">Saldo devedor</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id} className="border-b last:border-0">
                  <td className="px-3 py-2">
                    <button onClick={() => openLedger(c)} className="flex items-center gap-1.5 font-medium hover:underline">
                      {c.name}
                      {c.employeeUserId && (
                        <span className="flex items-center gap-0.5 rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">
                          <UserRound size={10} /> funcionário
                        </span>
                      )}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-zinc-500">{c.phone ?? "—"}</td>
                  <td className="px-3 py-2 text-zinc-500">{c.creditLimit != null ? `${brl(c.creditLimit)}` : "—"}</td>
                  <td className={`px-3 py-2 font-medium ${c.balanceCached > 0 ? "text-red-600" : ""}`}>{brl(c.balanceCached)}</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-2">
                      <button onClick={() => setEditing(c)} className="text-zinc-500 hover:text-black">
                        <Pencil size={15} />
                      </button>
                      <button onClick={() => handleDelete(c.id)} className="text-zinc-500 hover:text-red-600">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {customers.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-zinc-400">
                    Nenhum cliente cadastrado ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <motion.form
            onSubmit={handleUpdate}
            className="card max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto p-5"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
          >
            <h2 className="font-medium">Editar cliente</h2>
            <input
              value={editing.name}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              className="w-full rounded border px-3 py-2"
              placeholder="Nome"
              required
            />
            <input
              value={editing.document ?? ""}
              onChange={(e) => setEditing({ ...editing, document: e.target.value })}
              className="w-full rounded border px-3 py-2"
              placeholder="CPF/CNPJ"
              required
            />
            <input
              value={editing.phone ?? ""}
              onChange={(e) => setEditing({ ...editing, phone: e.target.value || null })}
              className="w-full rounded border px-3 py-2"
              placeholder="Telefone"
            />
            <input
              type="number"
              step="0.01"
              value={editing.creditLimit ?? ""}
              onChange={(e) => setEditing({ ...editing, creditLimit: e.target.value ? Number(e.target.value) : null })}
              className="w-full rounded border px-3 py-2"
              placeholder="Limite de fiado"
            />
            <div className="flex gap-2">
              <button type="submit" disabled={saving} className="btn-brand flex-1">
                {saving ? "Salvando..." : "Salvar"}
              </button>
              <button type="button" onClick={() => setEditing(null)} className="flex-1 rounded border px-3 py-2">
                Cancelar
              </button>
            </div>
          </motion.form>
        </div>
      )}

      {ledgerFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <motion.div className="card max-h-[90dvh] w-full max-w-2xl space-y-3 overflow-y-auto p-5" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
            <div className="flex items-center justify-between">
              <h2 className="font-medium">Fiado — {ledgerFor.name}</h2>
              <span className={`font-semibold ${ledgerFor.balanceCached > 0 ? "text-red-600" : ""}`}>
                Saldo: {brl(ledgerFor.balanceCached)}
              </span>
            </div>

            <div className="flex gap-2">
              <select value={ledgerType} onChange={(e) => setLedgerType(e.target.value as "charge" | "payment")} className="rounded border px-2 py-2 text-sm">
                <option value="payment">Pagamento (reduz saldo)</option>
                <option value="charge">Cobrança (aumenta saldo)</option>
              </select>
              <input
                type="number"
                step="0.01"
                placeholder="Valor"
                value={ledgerAmount}
                onChange={(e) => setLedgerAmount(e.target.value)}
                className="flex-1 rounded border px-2 py-2 text-sm"
              />
              <button type="button" onClick={handleAddLedgerEntry} className="btn-brand">
                Lançar
              </button>
            </div>

            <p className="text-xs text-muted">Clique numa venda para ver os produtos que foram lançados.</p>
            <div className="max-h-[55dvh] overflow-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-zinc-50 text-left">
                    <th className="px-3 py-2">Data</th>
                    <th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.map((entry) => (
                    <Fragment key={entry.id}>
                    <tr className="border-b last:border-0">
                      <td className="px-3 py-2">{new Date(entry.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</td>
                      <td className="px-3 py-2">
                        {entry.referenceSaleId ? (
                          <button
                            type="button"
                            onClick={() => toggleSale(entry)}
                            aria-expanded={openSale === entry.id}
                            className="flex items-center gap-1 font-medium underline underline-offset-2"
                          >
                            {openSale === entry.id ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                            {entry.type === "charge" ? "Venda" : "Pagamento da venda"}
                          </button>
                        ) : entry.type === "charge" ? (
                          "Cobrança lançada à mão"
                        ) : (
                          "Pagamento"
                        )}
                      </td>
                      <td className={`px-3 py-2 font-medium ${entry.type === "charge" ? "text-red-600" : "text-green-700"}`}>
                        {entry.type === "charge" ? "+" : "-"}{brl(entry.amount)}
                      </td>
                    </tr>
                    {entry.referenceSaleId && openSale === entry.id && (
                      <tr className="border-b">
                        <td colSpan={3} className="px-3 py-2">
                          <SaleOf sale={sales[entry.referenceSaleId]} />
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  ))}
                  {ledger.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-3 py-4 text-center text-zinc-400">
                        Sem lançamentos ainda.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <button type="button" onClick={() => setLedgerFor(null)} className="w-full rounded border px-3 py-2">
              Fechar
            </button>
          </motion.div>
        </div>
      )}
    </div>
  );
}

function SaleOf({ sale }: { sale: SaleDetail | "error" | undefined }) {
  if (sale === "error") return <p className="text-sm text-red-600">Não deu para abrir esta venda. Clique de novo para tentar.</p>;
  if (!sale) return <p className="text-sm text-muted">Abrindo venda...</p>;
  return <SaleDetailView sale={sale} />;
}
