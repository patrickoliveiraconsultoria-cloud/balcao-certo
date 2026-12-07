import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useEffect, useState } from "react";

const CHECK_EVERY_MS = 30 * 60 * 1000;

/**
 * Atualização do PDV pela internet: procura versão nova ao abrir e a cada
 * 30 min. Não instala sozinho (poderia cair no meio de uma venda) — mostra a
 * faixa e o operador escolhe a hora. Vendas e configuração ficam no banco local
 * e continuam depois da atualização.
 */
export function UpdateBanner() {
  const [update, setUpdate] = useState<Update | null>(null);
  const [status, setStatus] = useState<"idle" | "downloading" | "error">("idle");
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function look() {
      try {
        const found = await check();
        if (!cancelled && found) setUpdate(found);
      } catch {
        // sem internet ou servidor fora: tenta de novo na próxima rodada
      }
    }
    look();
    const id = setInterval(look, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  if (!update) return null;

  async function install() {
    if (!update) return;
    setStatus("downloading");
    let total = 0;
    let done = 0;
    try {
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? 0;
        if (event.event === "Progress") {
          done += event.data.chunkLength;
          if (total > 0) setProgress(Math.round((done / total) * 100));
        }
      });
      await relaunch();
    } catch {
      setStatus("error");
    }
  }

  return (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        flexWrap: "wrap",
        padding: "10px 16px",
        background: "var(--brand-accent)",
        color: "#141414",
        fontWeight: 600,
      }}
    >
      <span style={{ flex: 1 }}>
        {status === "downloading"
          ? `Baixando a versão ${update.version}${progress !== null ? ` (${progress}%)` : ""}… o caixa reabre sozinho.`
          : status === "error"
            ? "Não deu para atualizar agora (internet?). Tente de novo daqui a pouco."
            : `Versão nova do caixa disponível (${update.version}). Atualize quando não tiver venda em andamento — leva menos de 1 minuto.`}
      </span>
      {status !== "downloading" && (
        <button className="btn-primary" onClick={install} style={{ background: "#141414", color: "#fff" }}>
          Atualizar agora
        </button>
      )}
    </div>
  );
}
