import { useState } from "react";
import logo from "./assets/pata-beer-logo.jpg";
import { DashboardScreen } from "./screens/DashboardScreen";
import { LoginPin } from "./screens/LoginPin";
import { OpenTabsScreen } from "./screens/OpenTabsScreen";
import { SaleScreen } from "./screens/SaleScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { StockScreen } from "./screens/StockScreen";
import { BRAND } from "./theme";
import type { UserSession } from "./types";

type Tab = "venda" | "comandas" | "estoque" | "hoje" | "config";

const TAB_LABELS: Record<Tab, string> = {
  venda: "Venda",
  comandas: "Comandas",
  estoque: "Estoque",
  hoje: "Hoje",
  config: "Config",
};

function App() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [tab, setTab] = useState<Tab>("venda");
  // Config precisa ficar acessível mesmo deslogado: é justamente o que
  // configura a sincronização que traz os usuários/PINs pra cá — sem essa
  // porta de saída da tela de login, um caixa novo nunca conseguiria logar.
  const [showSettingsBeforeLogin, setShowSettingsBeforeLogin] = useState(false);

  if (!session) {
    if (showSettingsBeforeLogin) {
      return (
        <div>
          <button className="btn-ghost" onClick={() => setShowSettingsBeforeLogin(false)} style={{ margin: 16 }}>
            ← Voltar para o login
          </button>
          <SettingsScreen />
        </div>
      );
    }
    return <LoginPin onLogin={setSession} onShowSettings={() => setShowSettingsBeforeLogin(true)} />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh" }}>
      <header className="app-header">
        <img src={logo} alt={BRAND.name} className="app-logo" />
        {(Object.keys(TAB_LABELS) as Tab[]).map((t) => (
          <button key={t} className={`tab-btn ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
            {TAB_LABELS[t]}
          </button>
        ))}
        <span style={{ marginLeft: "auto", opacity: 0.9 }}>{session.name}</span>
        <button className="btn-ghost" style={{ color: "#fff" }} onClick={() => setSession(null)}>
          Sair
        </button>
      </header>

      <div style={{ flex: 1, overflow: "auto" }}>
        {tab === "venda" && <SaleScreen session={session} />}
        {tab === "comandas" && <OpenTabsScreen />}
        {tab === "estoque" && <StockScreen />}
        {tab === "hoje" && <DashboardScreen />}
        {tab === "config" && <SettingsScreen />}
      </div>
    </div>
  );
}

export default App;
