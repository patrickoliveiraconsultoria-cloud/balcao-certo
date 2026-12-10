"use client";

import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

const MY_BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
const CHECK_EVERY_MS = 5 * 60 * 1000;

/**
 * Aba do painel aberta há horas continua com o código antigo depois de uma
 * atualização. Confere a versão publicada de tempos em tempos (e ao voltar
 * para a aba) e oferece recarregar.
 */
export function UpdateBanner() {
  const [outdated, setOutdated] = useState(false);

  useEffect(() => {
    if (MY_BUILD === "dev") return;
    let alive = true;
    const check = () =>
      fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((v: { buildId?: string } | null) => {
          if (alive && v?.buildId && v.buildId !== "dev" && v.buildId !== MY_BUILD) setOutdated(true);
        })
        .catch(() => {});
    const timer = setInterval(check, CHECK_EVERY_MS);
    const onFocus = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onFocus);
    check();
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);

  if (!outdated) return null;
  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl border bg-white px-4 py-3 text-sm shadow-lg"
    >
      <span>Saiu uma versão nova do painel.</span>
      <button type="button" onClick={() => window.location.reload()} className="btn-brand btn-sm">
        <RefreshCw size={14} aria-hidden /> Atualizar agora
      </button>
    </div>
  );
}
