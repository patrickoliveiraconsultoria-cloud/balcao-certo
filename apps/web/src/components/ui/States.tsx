import { RefreshCw, WifiOff } from "lucide-react";

/**
 * Erro ao carregar dados — diz o que aconteceu em português e dá um jeito
 * de tentar de novo. "Failed to fetch" (servidor fora do ar / sem rede)
 * vira uma frase que o lojista entende.
 */
export function ErrorState({ message, onRetry, compact = false }: { message: string; onRetry?: () => void; compact?: boolean }) {
  const offline = /failed to fetch|networkerror|load failed/i.test(message);
  const text = offline
    ? "Não foi possível falar com o servidor. Confira se ele está ligado e a internet do computador."
    : message;
  return (
    <div
      role="alert"
      className={`card flex flex-wrap items-center gap-3 ${compact ? "px-4 py-3" : "px-5 py-4"}`}
      style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, transparent)", background: "var(--danger-soft)" }}
    >
      <WifiOff size={18} style={{ color: "var(--danger)" }} aria-hidden />
      <p className="min-w-0 flex-1 text-sm" style={{ color: "var(--danger)" }}>
        {offline && <strong className="mr-1">Sem conexão.</strong>}
        {text}
      </p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-secondary btn-sm">
          <RefreshCw size={14} aria-hidden /> Tentar de novo
        </button>
      )}
    </div>
  );
}

/** Bloco cinza animado no lugar de um conteúdo que ainda está carregando. */
export function Skeleton({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden />;
}

/** Card de carregamento com título e linhas — mantém o layout enquanto os dados chegam. */
export function CardSkeleton({ height = 160, className = "" }: { height?: number; className?: string }) {
  return (
    <div className={`card p-5 ${className}`} aria-busy="true" aria-label="Carregando">
      <Skeleton className="mb-4 h-4 w-40" />
      <Skeleton style={{ height }} className="w-full" />
    </div>
  );
}
