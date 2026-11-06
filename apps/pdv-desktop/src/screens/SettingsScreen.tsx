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

  useEffect(() => {
    invoke<TerminalConfig | null>("get_terminal_config").then((existing) => {
      if (existing) setConfig(existing);
    });
  }, []);

  async function save() {
    await invoke("set_terminal_config", { config });
    setSaved(true);
  }

  return (
    <div style={{ padding: 16, maxWidth: 480 }}>
      <h2>Configuração deste caixa</h2>
      <p>Cadastre este caixa no painel web (Terminais) e cole aqui o ID e a chave gerados.</p>

      <label>
        ID do terminal
        <input
          value={config.terminalId}
          onChange={(e) => setConfig({ ...config, terminalId: e.target.value })}
          style={{ width: "100%", padding: 6 }}
        />
      </label>
      <label>
        Chave do terminal
        <input
          value={config.apiKey}
          onChange={(e) => setConfig({ ...config, apiKey: e.target.value })}
          style={{ width: "100%", padding: 6 }}
        />
      </label>
      <label>
        URL do backend
        <input
          value={config.backendUrl}
          onChange={(e) => setConfig({ ...config, backendUrl: e.target.value })}
          style={{ width: "100%", padding: 6 }}
        />
      </label>

      <button onClick={save} style={{ marginTop: 12, padding: 8 }}>
        Salvar
      </button>
      {saved && <p>Configuração salva. A sincronização roda em segundo plano.</p>}
    </div>
  );
}
