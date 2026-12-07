"use client";

import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const HINTS = new Map<DecodeHintType, unknown>([
  [
    DecodeHintType.POSSIBLE_FORMATS,
    [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128],
  ],
]);

/**
 * Lê código de barras pela câmera (traseira, no celular). Chama onDetected uma
 * vez com o código lido e fecha. A câmera só funciona em https ou localhost.
 */
export function BarcodeScanner({ onDetected, onClose }: { onDetected: (code: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let controls: IScannerControls | null = null;
    let done = false;
    const reader = new BrowserMultiFormatReader(HINTS);
    reader
      .decodeFromConstraints({ video: { facingMode: { ideal: "environment" } } }, videoRef.current!, (result) => {
        if (!result || done) return;
        done = true;
        controls?.stop();
        if (navigator.vibrate) navigator.vibrate(80);
        onDetected(result.getText());
      })
      .then((c) => {
        controls = c;
        if (done) c.stop();
      })
      .catch((err: unknown) => {
        const name = err instanceof Error ? err.name : "";
        setError(
          name === "NotAllowedError"
            ? "O navegador não deixou usar a câmera. Libere a câmera para este site nas configurações do navegador."
            : "Não foi possível abrir a câmera neste aparelho.",
        );
      });
    return () => {
      done = true;
      controls?.stop();
    };
  }, [onDetected]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-label="Ler código de barras">
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <span className="text-sm font-medium">Aponte para o código de barras</span>
        <button type="button" onClick={onClose} aria-label="Fechar câmera" className="rounded p-2 hover:bg-white/10">
          <X size={22} />
        </button>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
        <div className="pointer-events-none absolute inset-x-8 top-1/2 h-28 -translate-y-1/2 rounded-lg border-2 border-[var(--color-brand-accent)]" />
        {error && (
          <div className="absolute inset-x-4 top-4 rounded-lg bg-white p-4 text-sm text-red-700">{error}</div>
        )}
      </div>
    </div>
  );
}
