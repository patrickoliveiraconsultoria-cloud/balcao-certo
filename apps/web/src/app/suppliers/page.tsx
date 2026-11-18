"use client";

import type { Supplier } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { Pencil, Search, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { createSupplier, deleteSupplier, listSuppliers, lookupCnpj, updateSupplier } from "@/lib/api";

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [document, setDocument] = useState("");
  const [phone, setPhone] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("");
  const [stateRegistration, setStateRegistration] = useState("");
  const [contactName, setContactName] = useState("");
  const [salespersonName, setSalespersonName] = useState("");
  const [saving, setSaving] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);

  const [editing, setEditing] = useState<Supplier | null>(null);

  async function refresh(query?: string) {
    try {
      setSuppliers(await listSuppliers(query));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar fornecedores");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleLookupCnpj() {
    const digits = document.replace(/\D/g, "");
    if (digits.length !== 14) {
      setError("Digite um CNPJ completo (14 dígitos) pra buscar os dados");
      return;
    }
    setLookingUp(true);
    setError(null);
    try {
      const result = await lookupCnpj(digits);
      setName(result.tradeName || result.name);
      if (result.phone) setPhone(result.phone);
      if (!result.active) setError("Atenção: esse CNPJ consta como inativo na Receita Federal.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao buscar CNPJ");
    } finally {
      setLookingUp(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createSupplier({
        name,
        document,
        phone: phone || null,
        defaultPaymentTerms: paymentTerms || null,
        stateRegistration: stateRegistration || null,
        contactName: contactName || null,
        salespersonName: salespersonName || null,
      });
      setName("");
      setDocument("");
      setPhone("");
      setPaymentTerms("");
      setStateRegistration("");
      setContactName("");
      setSalespersonName("");
      await refresh(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar fornecedor");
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
      await updateSupplier(editing.id, {
        name: editing.name,
        document: editing.document ?? undefined,
        phone: editing.phone,
        defaultPaymentTerms: editing.defaultPaymentTerms,
        stateRegistration: editing.stateRegistration,
        contactName: editing.contactName,
        salespersonName: editing.salespersonName,
      });
      setEditing(null);
      await refresh(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar fornecedor");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Remover este fornecedor?")) return;
    try {
      await deleteSupplier(id);
      await refresh(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao remover fornecedor");
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6 md:p-8">
      <h1 className="font-display text-2xl">Fornecedores</h1>

      <motion.form
        onSubmit={handleCreate}
        className="card grid grid-cols-2 gap-3 p-5 sm:grid-cols-4"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <div className="col-span-2 flex gap-2 sm:col-span-2">
          <input
            placeholder="CNPJ/CPF *"
            value={document}
            onChange={(e) => setDocument(e.target.value)}
            className="flex-1 rounded border px-3 py-2"
            required
          />
          <button
            type="button"
            onClick={handleLookupCnpj}
            disabled={lookingUp}
            title="Buscar dados pelo CNPJ (Receita Federal)"
            className="flex items-center gap-1 rounded border px-3 py-2 text-sm hover:bg-zinc-50"
          >
            <Search size={14} /> {lookingUp ? "Buscando..." : "Buscar"}
          </button>
        </div>
        <input placeholder="Nome / Razão social *" value={name} onChange={(e) => setName(e.target.value)} className="col-span-2 rounded border px-3 py-2" required />
        <input placeholder="Telefone" value={phone} onChange={(e) => setPhone(e.target.value)} className="rounded border px-3 py-2" />
        <input
          placeholder="Inscrição estadual"
          value={stateRegistration}
          onChange={(e) => setStateRegistration(e.target.value)}
          className="rounded border px-3 py-2"
        />
        <input placeholder="Contato" value={contactName} onChange={(e) => setContactName(e.target.value)} className="rounded border px-3 py-2" />
        <input
          placeholder="Nome do vendedor"
          value={salespersonName}
          onChange={(e) => setSalespersonName(e.target.value)}
          className="rounded border px-3 py-2"
        />
        <input
          placeholder="Condição de pagamento (ex: 30 dias)"
          value={paymentTerms}
          onChange={(e) => setPaymentTerms(e.target.value)}
          className="col-span-2 rounded border px-3 py-2 sm:col-span-3"
        />
        <button type="submit" disabled={saving} className="btn-brand">
          {saving ? "Salvando..." : "Adicionar"}
        </button>
        <p className="col-span-2 text-xs text-zinc-400 sm:col-span-4">
          &quot;Buscar&quot; preenche nome/telefone pela Receita Federal — inscrição estadual, contato e vendedor não têm cadastro público, precisam ser digitados.
        </p>
      </motion.form>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="card space-y-3 p-5">
        <input
          placeholder="Buscar fornecedor..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            refresh(e.target.value);
          }}
          className="w-full rounded border px-3 py-2"
        />

        <div className="overflow-hidden rounded-lg border">
          <table className="w-full">
            <thead>
              <tr className="border-b bg-zinc-50 text-left">
                <th className="px-3 py-2">Nome</th>
                <th className="px-3 py-2">Documento</th>
                <th className="px-3 py-2">Telefone</th>
                <th className="px-3 py-2">Contato</th>
                <th className="px-3 py-2">Pagamento</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="px-3 py-2">{s.name}</td>
                  <td className="px-3 py-2 text-zinc-500">{s.document ?? "—"}</td>
                  <td className="px-3 py-2 text-zinc-500">{s.phone ?? "—"}</td>
                  <td className="px-3 py-2 text-zinc-500">{s.contactName ?? "—"}</td>
                  <td className="px-3 py-2 text-zinc-500">{s.defaultPaymentTerms ?? "—"}</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-2">
                      <button onClick={() => setEditing(s)} className="text-zinc-500 hover:text-black">
                        <Pencil size={15} />
                      </button>
                      <button onClick={() => handleDelete(s.id)} className="text-zinc-500 hover:text-red-600">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {suppliers.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-sm text-zinc-400">
                    Nenhum fornecedor cadastrado ainda.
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
            className="card w-full max-w-md space-y-3 p-5"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
          >
            <h2 className="font-medium">Editar fornecedor</h2>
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
              placeholder="CNPJ/CPF"
              required
            />
            <input
              value={editing.phone ?? ""}
              onChange={(e) => setEditing({ ...editing, phone: e.target.value || null })}
              className="w-full rounded border px-3 py-2"
              placeholder="Telefone"
            />
            <input
              value={editing.stateRegistration ?? ""}
              onChange={(e) => setEditing({ ...editing, stateRegistration: e.target.value || null })}
              className="w-full rounded border px-3 py-2"
              placeholder="Inscrição estadual"
            />
            <input
              value={editing.contactName ?? ""}
              onChange={(e) => setEditing({ ...editing, contactName: e.target.value || null })}
              className="w-full rounded border px-3 py-2"
              placeholder="Contato"
            />
            <input
              value={editing.salespersonName ?? ""}
              onChange={(e) => setEditing({ ...editing, salespersonName: e.target.value || null })}
              className="w-full rounded border px-3 py-2"
              placeholder="Nome do vendedor"
            />
            <input
              value={editing.defaultPaymentTerms ?? ""}
              onChange={(e) => setEditing({ ...editing, defaultPaymentTerms: e.target.value || null })}
              className="w-full rounded border px-3 py-2"
              placeholder="Condição de pagamento"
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
    </div>
  );
}
