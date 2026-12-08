import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import type { UserSession } from "../types";

/**
 * Primeiro acesso com senha provisória (ex.: mudar123): antes de usar o
 * caixa, a pessoa cria a própria senha. A troca vai pra nuvem (vale no
 * painel e em todos os caixas); sem internet, dá pra seguir e trocar depois.
 */
export function ChangePasswordScreen({
  session,
  onDone,
  onCancel,
}: {
  session: UserSession;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (next.length < 6) return setError("A senha nova precisa ter pelo menos 6 caracteres.");
    if (next !== confirm) return setError("A confirmação está diferente da senha nova.");
    if (next === current) return setError("A senha nova precisa ser diferente da provisória.");
    setLoading(true);
    try {
      await invoke("change_password", { userId: session.id, currentPassword: current, newPassword: next });
      onDone();
    } catch (err) {
      const msg = typeof err === "string" ? err : "Não foi possível trocar a senha.";
      if (msg === "SEM_INTERNET") {
        setOffline(true);
        setError("Sem internet agora: não deu pra salvar a senha nova.");
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  const inputStyle = { width: "100%", textAlign: "center" as const, fontSize: "1.05rem" };

  return (
    <div className="login-screen">
      <h1 style={{ margin: 0 }}>Olá, {session.name.split(" ")[0]}!</h1>
      <p style={{ margin: 0, color: "rgba(255,255,255,0.8)", maxWidth: 360, textAlign: "center" }}>
        Você entrou com uma senha provisória. Crie agora a sua senha — ela vale aqui no caixa e no painel.
      </p>

      <form onSubmit={handleSubmit} className="stack" style={{ width: 300 }}>
        <input
          placeholder="Senha provisória (a que você recebeu)"
          type="password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          autoFocus
          style={inputStyle}
        />
        <input
          placeholder="Sua senha nova (mín. 6)"
          type="password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          autoComplete="new-password"
          style={inputStyle}
        />
        <input
          placeholder="Repita a senha nova"
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          style={inputStyle}
        />

        {error && (
          <p style={{ color: "#ffb4a8", background: "rgba(0,0,0,0.2)", padding: "6px 14px", borderRadius: 12, textAlign: "center" }}>
            {error}
          </p>
        )}

        <button className="btn-primary" type="submit" disabled={loading || !current || !next || !confirm} style={{ width: "100%" }}>
          {loading ? "Salvando..." : "Salvar minha senha"}
        </button>
        {offline && (
          <button type="button" className="btn-ghost" onClick={onDone} style={{ width: "100%" }}>
            Continuar sem trocar agora (troca no próximo acesso)
          </button>
        )}
      </form>

      <button
        onClick={onCancel}
        style={{ marginTop: 8, background: "none", border: "none", color: "rgba(255,255,255,0.65)", textDecoration: "underline", boxShadow: "none" }}
      >
        Sair
      </button>
    </div>
  );
}
