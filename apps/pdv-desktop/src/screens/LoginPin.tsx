import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import logo from "../assets/pata-beer-logo.jpg";
import { BRAND } from "../theme";
import type { UserSession } from "../types";

export function LoginPin({
  onLogin,
  onShowSettings,
}: {
  onLogin: (session: UserSession) => void;
  onShowSettings: () => void;
}) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function pressDigit(d: string) {
    if (pin.length < 6) setPin(pin + d);
  }

  async function submit(value: string) {
    setLoading(true);
    setError(null);
    try {
      const session = await invoke<UserSession>("login_pin", { pin: value });
      onLogin(session);
    } catch {
      setError("PIN inválido");
      setPin("");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-screen">
      <img src={logo} alt={BRAND.name} width={150} style={{ objectFit: "contain", borderRadius: 12 }} />
      <h1 style={{ fontWeight: 700, letterSpacing: 0.2 }}>{BRAND.name} — PDV</h1>
      <div className="pin-dots">{"•".repeat(pin.length) || "– – – –"}</div>
      {error && (
        <p style={{ color: "#ffb4a8", background: "rgba(0,0,0,0.2)", padding: "6px 14px", borderRadius: 999 }}>
          {error}
        </p>
      )}
      <div className="numpad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} onClick={() => pressDigit(d)}>
            {d}
          </button>
        ))}
        <button onClick={() => setPin("")}>Limpar</button>
        <button onClick={() => pressDigit("0")}>0</button>
        <button className="btn-primary" disabled={loading || pin.length === 0} onClick={() => submit(pin)}>
          OK
        </button>
      </div>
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
