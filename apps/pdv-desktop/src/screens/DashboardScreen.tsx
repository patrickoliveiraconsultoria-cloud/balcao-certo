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
    <div style={{ padding: 20, maxWidth: 420 }}>
      <div className="card stat-tile">
        <span className="label">Venda de hoje (neste caixa)</span>
        <span className="value">{summary ? `R$ ${summary.total.toFixed(2)}` : "—"}</span>
        {summary && <span style={{ color: "var(--text-muted)" }}>{summary.salesCount} venda(s) fechada(s)</span>}
      </div>
      <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginTop: 12 }}>
        Esse número é só deste caixa. O painel web mostra a loja inteira, já sincronizada.
      </p>
    </div>
  );
}
