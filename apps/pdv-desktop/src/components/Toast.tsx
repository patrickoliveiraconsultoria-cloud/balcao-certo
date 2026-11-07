import { createContext, useCallback, useContext, useState } from "react";

interface ToastItem {
  id: number;
  text: string;
  kind: "success" | "error" | "info";
}

const ToastContext = createContext<(text: string, kind?: ToastItem["kind"]) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

/**
 * Substitui os parágrafos de mensagem soltos em cada tela por um aviso
 * flutuante que aparece e some sozinho — mais rápido de notar no corre do
 * balcão do que um texto estático no meio da tela.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const show = useCallback((text: string, kind: ToastItem["kind"] = "info") => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div style={{ position: "fixed", bottom: 20, right: 20, display: "flex", flexDirection: "column", gap: 8, zIndex: 1000 }}>
        {toasts.map((t) => (
          <div key={t.id} className="toast" data-kind={t.kind}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
