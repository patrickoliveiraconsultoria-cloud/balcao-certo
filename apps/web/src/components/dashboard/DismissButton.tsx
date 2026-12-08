"use client";

import { Check } from "lucide-react";
import { useState } from "react";

/** "Resolvido": tira o aviso do Início (para todos da loja). Se a situação mudar, ele volta. */
export function DismissButton({ onDismiss, label = "Resolvido" }: { onDismiss: () => Promise<void> | void; label?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
      disabled={busy}
      title="Já vi / já resolvi: tirar este aviso do Início"
      onClick={async (e) => {
        e.stopPropagation();
        setBusy(true);
        try {
          await onDismiss();
        } finally {
          setBusy(false);
        }
      }}
    >
      <Check size={12} aria-hidden /> {label}
    </button>
  );
}
