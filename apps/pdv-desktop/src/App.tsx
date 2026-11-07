import { useState } from "react";
import logo from "./assets/pata-beer-logo.jpg";
import { IconBox, IconCart, IconChart, IconLogout, IconRegister, IconSettings, IconTab } from "./components/Icons";
import { CashClosingScreen } from "./screens/CashClosingScreen";
import { DashboardScreen } from "./screens/DashboardScreen";
import { LoginForm } from "./screens/LoginForm";
import { OpenTabsScreen } from "./screens/OpenTabsScreen";
import { SaleScreen } from "./screens/SaleScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { StockScreen } from "./screens/StockScreen";
import { BRAND } from "./theme";
import type { UserSession } from "./types";

type Tab = "venda" | "comandas" | "estoque" | "hoje" | "caixa" | "config";

const TABS: { key: Tab; label: string; icon: (p: { className?: string }) => React.ReactElement }[] = [
  { key: "venda", label: "Venda", icon: IconCart },
  { key: "comandas", label: "Comandas", icon: IconTab },
  { key: "estoque", label: "Estoque", icon: IconBox },
  { key: "hoje", label: "Hoje", icon: IconChart },
  { key: "caixa", label: "Fechar Caixa", icon: IconRegister },
  { key: "config", label: "Config", icon: IconSettings },
];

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
    return <LoginForm onLogin={setSession} onShowSettings={() => setShowSettingsBeforeLogin(true)} />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh" }}>
      <header className="app-header">
        <img src={logo} alt={BRAND.name} className="app-logo" />
        {TABS.map(({ key, label, icon: Icon }) => (
          <button key={key} className={`tab-btn ${tab === key ? "active" : ""}`} onClick={() => setTab(key)}>
            <Icon className="icon" />
            {label}
          </button>
        ))}
        <span style={{ marginLeft: "auto", opacity: 0.9 }}>{session.name}</span>
        <button className="btn-ghost" style={{ color: "#fff" }} onClick={() => setSession(null)}>
          <IconLogout className="icon" /> Sair
        </button>
      </header>

      <div style={{ flex: 1, overflow: "auto" }}>
        {tab === "venda" && <SaleScreen session={session} />}
        {tab === "comandas" && <OpenTabsScreen />}
        {tab === "estoque" && <StockScreen />}
        {tab === "hoje" && <DashboardScreen />}
        {tab === "caixa" && <CashClosingScreen />}
        {tab === "config" && <SettingsScreen />}
      </div>
    </div>
  );
}

export default App;
