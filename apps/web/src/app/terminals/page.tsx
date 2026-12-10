"use client";
import { ErrorState } from "@/components/ui/States";

import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { createTerminal, listTerminals, type CreatedTerminal, type Terminal } from "@/lib/api";

export default function TerminalsPage() {
  const [terminals, setTerminals] = useState<Terminal[]>([]);
  const [label, setLabel] = useState("");
  const [created, setCreated] = useState<CreatedTerminal | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      setTerminals(await listTerminals());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar terminais");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      setCreated(await createTerminal(label));
      setLabel("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar terminal");
    }
  }

  return (
    <div className="page">
      <h1 className="page-title">Terminais (caixas)</h1>

      <form onSubmit={handleCreate} className="card flex gap-2 p-5">
        <input
          placeholder="Nome do caixa (ex: Caixa 1)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="flex-1 rounded border px-3 py-2"
          required
        />
        <button type="submit" className="btn-brand">
          Cadastrar
        </button>
      </form>

      {error && <ErrorState message={error} compact />}

      {created && (
        <motion.div
          className="card space-y-1 border-amber-300 bg-amber-50 p-4 text-sm"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <p className="font-medium">
            Terminal &quot;{created.label}&quot; cadastrado. Copie o ID e a chave abaixo para configurar no PDV —
            a chave não será mostrada de novo.
          </p>
          <p className="font-mono text-xs">ID: {created.id}</p>
          <p className="font-mono text-xs">Chave: {created.apiKey}</p>
        </motion.div>
      )}

      <div className="card overflow-hidden p-0">
        <table className="w-full">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Nome</th>
              <th className="px-3 py-2">Última venda aceita</th>
              <th className="px-3 py-2">Último contato</th>
              <th className="px-3 py-2">Envio</th>
              <th className="px-3 py-2">O que chegou no painel</th>
            </tr>
          </thead>
          <tbody>
            {terminals.map((t) => (
              <tr key={t.id} className="border-b last:border-0">
                <td className="px-3 py-2">
                  {t.label}
                  <div className="font-mono text-xs text-zinc-500">{t.id.slice(0, 8)}</div>
                </td>
                <td className="px-3 py-2">{t.lastSyncAt ? new Date(t.lastSyncAt).toLocaleString("pt-BR") : "nunca"}</td>
                <td className="px-3 py-2">
                  {t.lastPullAt || t.lastPushAt
                    ? new Date(
                        Math.max(t.lastPullAt ? Date.parse(t.lastPullAt) : 0, t.lastPushAt ? Date.parse(t.lastPushAt) : 0),
                      ).toLocaleString("pt-BR")
                    : "—"}
                </td>
                <td className="px-3 py-2 text-sm">
                  {t.lastPushFailed ? (
                    <span className="text-red-700">
                      {t.lastPushFailed} recusado(s): <span className="font-mono text-xs break-all">{t.lastPushError}</span>
                    </span>
                  ) : t.lastPushAt ? (
                    <span className="text-green-700">ok</span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-3 py-2 text-sm">
                  <div>
                    Última venda: {t.lastSaleAt ? new Date(t.lastSaleAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "nenhuma"}
                  </div>
                  <div>
                    Último fechamento:{" "}
                    {t.lastClosingAt
                      ? `${new Date(t.lastClosingAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} (${t.closings7d ?? 0} em 7 dias)`
                      : "nenhum"}
                  </div>
                  {(() => {
                    const contact = Math.max(t.lastPullAt ? Date.parse(t.lastPullAt) : 0, t.lastPushAt ? Date.parse(t.lastPushAt) : 0);
                    const hours = contact ? (Date.now() - contact) / 3600000 : Infinity;
                    return hours > 1 ? (
                      <div className="mt-1 text-xs font-medium text-red-700">
                        Este caixa não fala com o painel {contact ? `há ${hours < 48 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} dias`}` : "desde que foi cadastrado"}. Se o PDV
                        está ligado, confira a internet e, no PDV, o endereço do servidor em Configurações.
                      </div>
                    ) : null;
                  })()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
