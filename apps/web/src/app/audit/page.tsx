"use client";

import { motion } from "framer-motion";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { getAuditEntityTypes, getAuditLog, type AuditEntry } from "@/lib/audit";

const ENTITY_LABEL: Record<string, string> = {
  product: "Produto",
  supplier: "Fornecedor",
  customer: "Cliente",
  customer_ledger: "Fiado",
  purchase: "Compra",
  account_payable_receivable: "Conta a pagar/receber",
  inventory_count: "Contagem de estoque",
  app_user: "Funcionário",
};

const ACTION_LABEL: Record<string, string> = {
  create: "Criado",
  update: "Atualizado",
  delete: "Excluído",
  sync_conflict_resolved: "Conflito resolvido",
};

const ACTION_COLOR: Record<string, string> = {
  create: "text-green-700",
  update: "text-blue-700",
  delete: "text-red-600",
  sync_conflict_resolved: "text-amber-700",
};

export default function AuditPage() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [entityTypes, setEntityTypes] = useState<string[]>([]);
  const [entityType, setEntityType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      setEntries(await getAuditLog({ entityType: entityType || undefined, from: from || undefined, to: to || undefined }));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar auditoria");
    }
  }

  useEffect(() => {
    getAuditEntityTypes().then(setEntityTypes).catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityType, from, to]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6 md:p-8">
      <h1 className="font-display text-2xl">Auditoria</h1>
      <p className="text-sm text-zinc-500">
        Histórico de alterações feitas no painel — criação, edição e exclusão de cadastros e lançamentos financeiros.
      </p>

      <div className="card flex flex-wrap items-center gap-2 p-4">
        <select value={entityType} onChange={(e) => setEntityType(e.target.value)} className="rounded border px-3 py-2 text-sm">
          <option value="">Todos os tipos</option>
          {entityTypes.map((t) => (
            <option key={t} value={t}>
              {ENTITY_LABEL[t] ?? t}
            </option>
          ))}
        </select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border px-3 py-2 text-sm" />
        <span className="text-zinc-400">até</span>
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded border px-3 py-2 text-sm" />
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="card overflow-hidden p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Data</th>
              <th className="px-3 py-2">Usuário</th>
              <th className="px-3 py-2">Tipo</th>
              <th className="px-3 py-2">Ação</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <Fragment key={entry.id}>
                <tr
                  className="cursor-pointer border-b last:border-0 hover:bg-zinc-50"
                  onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}
                >
                  <td className="px-3 py-2">{new Date(entry.createdAt).toLocaleString("pt-BR")}</td>
                  <td className="px-3 py-2">{entry.userName ?? "—"}</td>
                  <td className="px-3 py-2">{ENTITY_LABEL[entry.entityType] ?? entry.entityType}</td>
                  <td className={`px-3 py-2 font-medium ${ACTION_COLOR[entry.action] ?? ""}`}>{ACTION_LABEL[entry.action] ?? entry.action}</td>
                  <td className="px-3 py-2 text-zinc-400">{expanded === entry.id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                </tr>
                {expanded === entry.id && (
                  <tr className="border-b bg-zinc-50">
                    <td colSpan={5} className="px-3 py-3">
                      <motion.div
                        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                      >
                        {entry.beforeJson != null && (
                          <div>
                            <p className="mb-1 text-xs font-medium text-zinc-500">Antes</p>
                            <pre className="overflow-x-auto rounded border bg-white p-2 text-xs">{JSON.stringify(entry.beforeJson, null, 2)}</pre>
                          </div>
                        )}
                        {entry.afterJson != null && (
                          <div>
                            <p className="mb-1 text-xs font-medium text-zinc-500">Depois</p>
                            <pre className="overflow-x-auto rounded border bg-white p-2 text-xs">{JSON.stringify(entry.afterJson, null, 2)}</pre>
                          </div>
                        )}
                      </motion.div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {entries.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-zinc-400">
                  Nenhum registro de auditoria para esse filtro.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
