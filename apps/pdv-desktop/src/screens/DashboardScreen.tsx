import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { TodaySummary } from "../types";

export function DashboardScreen() {
  const [summary, setSummary] = useState<TodaySummary | null>(null);

  useEffect(() => {
    invoke<TodaySummary>("get_today_sales").then(setSummary);
    const interval = setInterval(() => {
      invoke<TodaySummary>("get_today_sales").then(setSummary);
    }, 15000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div style={{ padding: 16 }}>
      <h2>Venda de hoje (neste caixa)</h2>
      <p style={{ fontSize: 32 }}>{summary ? `R$ ${summary.total.toFixed(2)}` : "—"}</p>
      {summary && <p>{summary.salesCount} venda(s) fechada(s)</p>}
      <p style={{ color: "#888" }}>
        Esse número é só deste caixa. O painel web mostra a loja inteira, já sincronizada.
      </p>
    </div>
  );
}
