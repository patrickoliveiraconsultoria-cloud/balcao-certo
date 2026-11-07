import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

interface TerminalConfig {
  terminalId: string;
  apiKey: string;
  backendUrl: string;
  label?: string | null;
}

/**
 * Configura este caixa para sincronizar com o backend. terminalId e apiKey
 * vêm de POST /terminals no painel web (feito uma vez, ao cadastrar este
 * caixa). Sem essa configuração o PDV funciona normalmente — só não
 * sincroniza (ver sync::outbox_worker no lado Rust).
 */
export function SettingsScreen() {
  const [config, setConfig] = useState<TerminalConfig>({ terminalId: "", apiKey: "", backendUrl: "http://localhost:3001" });
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    invoke<TerminalConfig | null>("get_terminal_config")
      .then((existing) => {
        if (existing) setConfig(existing);
      })
      .catch((err) => setError(String(err)));
  }, []);

  async function save() {
    setSaved(false);
    setError(null);
    try {
      await invoke("set_terminal_config", { config });
      setSaved(true);
    } catch (err) {
      setError(String(err));
    }
  }

  return (
    <div style={{ padding: 24, maxWidth: 480 }}>
      <div className="card stack">
        <h2>Configuração deste caixa</h2>
        <p style={{ color: "var(--text-muted)", marginTop: -8 }}>
          Cadastre este caixa no painel web (Terminais) e cole aqui o ID e a chave gerados.
        </p>

        <div>
          <label>ID do terminal</label>
          <input
            value={config.terminalId}
            onChange={(e) => setConfig({ ...config, terminalId: e.target.value })}
            style={{ width: "100%" }}
          />
        </div>
        <div>
          <label>Chave do terminal</label>
          <input
            value={config.apiKey}
            onChange={(e) => setConfig({ ...config, apiKey: e.target.value })}
            style={{ width: "100%" }}
          />
        </div>
        <div>
          <label>URL do backend</label>
          <input
            value={config.backendUrl}
            onChange={(e) => setConfig({ ...config, backendUrl: e.target.value })}
            style={{ width: "100%" }}
          />
        </div>

        <button className="btn-primary" onClick={save} style={{ marginTop: 8 }}>
          Salvar
        </button>
        {saved && <p style={{ color: "var(--success)" }}>Configuração salva. A sincronização roda em segundo plano.</p>}
        {error && <p style={{ color: "var(--danger)" }}>Erro: {error}</p>}
      </div>
    </div>
  );
}
