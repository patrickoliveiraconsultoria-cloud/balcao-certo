import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import logo from "../assets/pata-beer-logo.jpg";
import { BRAND } from "../theme";
import type { UserSession } from "../types";

/**
 * Login usuário+senha — cada funcionário com a própria credencial, em vez
 * de um PIN só digitado num teclado numérico compartilhado. Funciona
 * offline: valida contra o cache local de app_user (ver commands/auth.rs
 * login_password), sincronizado do backend.
 */
export function LoginForm({
  onLogin,
  onShowSettings,
}: {
  onLogin: (session: UserSession) => void;
  onShowSettings: () => void;
}) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const session = await invoke<UserSession>("login_password", { login, password });
      onLogin(session);
    } catch (err) {
      setError(typeof err === "string" ? err : "Usuário ou senha inválidos");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-screen">
      <img src={logo} alt={BRAND.name} width={150} style={{ objectFit: "contain", borderRadius: 12 }} />
      <h1 style={{ margin: 0 }}>Caixa</h1>
      <p style={{ margin: 0, color: "rgba(255,255,255,0.72)" }}>
        Entre com o seu usuário para abrir o caixa da {BRAND.name}.
      </p>

      <form onSubmit={handleSubmit} className="stack" style={{ width: 280 }}>
        <input
          placeholder="Usuário"
          value={login}
          onChange={(e) => setLogin(e.target.value)}
          autoComplete="username"
          autoFocus
          style={{ width: "100%", textAlign: "center", fontSize: "1.05rem" }}
        />
        <input
          placeholder="Senha"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          style={{ width: "100%", textAlign: "center", fontSize: "1.05rem" }}
        />

        {error && (
          <p style={{ color: "#ffb4a8", background: "rgba(0,0,0,0.2)", padding: "6px 14px", borderRadius: 999, textAlign: "center" }}>
            {error}
          </p>
        )}

        <button className="btn-primary" type="submit" disabled={loading || !login || !password} style={{ width: "100%" }}>
          {loading ? "Entrando..." : "Entrar"}
        </button>
      </form>

      <button
        onClick={onShowSettings}
        style={{
          marginTop: 8,
          background: "none",
          border: "none",
          color: "rgba(255,255,255,0.65)",
          textDecoration: "underline",
          boxShadow: "none",
        }}
      >
        Configurar este caixa
      </button>
    </div>
  );
}
