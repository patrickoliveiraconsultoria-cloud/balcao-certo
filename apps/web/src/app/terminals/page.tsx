"use client";

import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Header } from "@/components/Header";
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
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <Header />
      <h1 className="text-xl font-semibold">Terminais (caixas)</h1>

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

      {error && <p className="text-sm text-red-600">{error}</p>}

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
              <th className="px-3 py-2">Último sync</th>
            </tr>
          </thead>
          <tbody>
            {terminals.map((t) => (
              <tr key={t.id} className="border-b last:border-0">
                <td className="px-3 py-2">{t.label}</td>
                <td className="px-3 py-2">{t.lastSyncAt ? new Date(t.lastSyncAt).toLocaleString("pt-BR") : "nunca"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
