import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import logo from "../assets/pata-beer-logo.jpg";
import { BRAND } from "../theme";
import type { UserSession } from "../types";

export function LoginPin({ onLogin }: { onLogin: (session: UserSession) => void }) {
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
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 16,
        padding: 32,
        minHeight: "100vh",
        backgroundColor: BRAND.primaryColor,
        color: "#fff",
      }}
    >
      <img src={logo} alt={BRAND.name} width={160} style={{ objectFit: "contain", marginTop: 24 }} />
      <h1>{BRAND.name} — PDV</h1>
      <div style={{ fontSize: 32, letterSpacing: 8, minHeight: 40 }}>{"•".repeat(pin.length)}</div>
      {error && <p style={{ color: "#ff8a8a" }}>{error}</p>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 70px)", gap: 8 }}>
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button key={d} onClick={() => pressDigit(d)} style={{ fontSize: 20, padding: 16 }}>
            {d}
          </button>
        ))}
        <button onClick={() => setPin("")} style={{ fontSize: 16, padding: 16 }}>
          Limpar
        </button>
        <button onClick={() => pressDigit("0")} style={{ fontSize: 20, padding: 16 }}>
          0
        </button>
        <button
          disabled={loading || pin.length === 0}
          onClick={() => submit(pin)}
          style={{ fontSize: 16, padding: 16, backgroundColor: BRAND.accentColor, fontWeight: "bold" }}
        >
          OK
        </button>
      </div>
    </div>
  );
}
