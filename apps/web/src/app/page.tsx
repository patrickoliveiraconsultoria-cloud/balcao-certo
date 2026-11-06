"use client";

import { useEffect, useState } from "react";
import { Header } from "@/components/Header";
import { todaySales } from "@/lib/api";

export default function Home() {
  const [summary, setSummary] = useState<{ total: number; salesCount: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    todaySales()
      .then(setSummary)
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar vendas"));
  }, []);

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <Header />

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="rounded border p-6">
        <p className="text-sm text-zinc-500">Venda de hoje</p>
        <p className="text-3xl font-semibold">
          {summary ? `R$ ${summary.total.toFixed(2)}` : "—"}
        </p>
        {summary && <p className="text-sm text-zinc-500">{summary.salesCount} venda(s) fechada(s)</p>}
      </div>
    </main>
  );
}
