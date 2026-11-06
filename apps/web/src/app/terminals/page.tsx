"use client";

import { useEffect, useState } from "react";
import { Header } from "@/components/Header";

interface Terminal {
  id: string;
  label: string;
  appVersion: string | null;
  lastSyncAt: string | null;
}

interface CreatedTerminal {
  id: string;
  label: string;
  apiKey: string;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

function authHeaders() {
  const token = typeof window !== "undefined" ? localStorage.getItem("accessToken") : null;
  return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

export default function TerminalsPage() {
  const [terminals, setTerminals] = useState<Terminal[]>([]);
  const [label, setLabel] = useState("");
  const [created, setCreated] = useState<CreatedTerminal | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch(`${API_URL}/terminals`, { headers: authHeaders() });
    if (res.ok) setTerminals(await res.json());
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch(`${API_URL}/terminals`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ label }),
      });
      if (!res.ok) throw new Error("Erro ao cadastrar terminal");
      setCreated(await res.json());
      setLabel("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro");
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <Header />
      <h1 className="text-xl font-semibold">Terminais (caixas)</h1>

      <form onSubmit={handleCreate} className="flex gap-2">
        <input
          placeholder="Nome do caixa (ex: Caixa 1)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="flex-1 rounded border px-2 py-1"
          required
        />
        <button type="submit" className="rounded bg-black px-3 py-1 text-white">
          Cadastrar
        </button>
      </form>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {created && (
        <div className="rounded border border-amber-400 bg-amber-50 p-4 text-sm">
          <p className="font-medium">
            Terminal &quot;{created.label}&quot; cadastrado. Copie o ID e a chave abaixo para configurar no PDV —
            a chave não será mostrada de novo.
          </p>
          <p className="mt-2 font-mono">ID: {created.id}</p>
          <p className="font-mono">Chave: {created.apiKey}</p>
        </div>
      )}

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left">
            <th className="py-1">Nome</th>
            <th className="py-1">Último sync</th>
          </tr>
        </thead>
        <tbody>
          {terminals.map((t) => (
            <tr key={t.id} className="border-b">
              <td className="py-1">{t.label}</td>
              <td className="py-1">{t.lastSyncAt ? new Date(t.lastSyncAt).toLocaleString("pt-BR") : "nunca"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
