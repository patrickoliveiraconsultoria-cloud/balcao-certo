import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

interface SyncStatus {
  pending: number;
  oldestPendingAt: string | null;
}

/**
 * Faixa vermelha quando há lançamentos parados há mais de 3 minutos sem subir
 * pra nuvem. As vendas ficam guardadas no caixa; o aviso é para o dono saber
 * que o painel não está recebendo (antes isso passava despercebido).
 */
export function SyncWarning() {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  useEffect(() => {
    const load = () => invoke<SyncStatus>("get_sync_status").then(setStatus).catch(() => {});
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);
  if (!status || status.pending === 0 || !status.oldestPendingAt) return null;
  const minutes = (Date.now() - Date.parse(status.oldestPendingAt)) / 60_000;
  if (minutes < 3) return null;
  return (
    <div
      role="alert"
      style={{ background: "#b91c1c", color: "#fff", padding: "8px 16px", fontWeight: 600, textAlign: "center" }}
    >
      {status.pending} lançamento(s) ainda não enviados para o painel (o mais antigo há {Math.round(minutes)} min). As vendas
      estão guardadas neste caixa — confira a internet; se continuar, avise o suporte.
    </div>
  );
}
