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

function App() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [tab, setTab] = useState<Tab>("venda");

  if (!session) {
    return <LoginPin onLogin={setSession} />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh" }}>
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: 8,
          backgroundColor: BRAND.primaryColor,
          color: "#fff",
        }}
      >
        <img src={logo} alt={BRAND.name} height={32} style={{ objectFit: "contain" }} />
        {(["venda", "comandas", "estoque", "hoje", "config"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            style={{
              fontWeight: tab === t ? "bold" : "normal",
              backgroundColor: tab === t ? BRAND.accentColor : "transparent",
              color: tab === t ? BRAND.primaryColor : "#fff",
              border: "1px solid " + BRAND.accentColor,
            }}
          >
            {t === "venda" && "Venda"}
            {t === "comandas" && "Comandas"}
            {t === "estoque" && "Estoque"}
            {t === "hoje" && "Hoje"}
            {t === "config" && "Config"}
          </button>
        ))}
        <span style={{ marginLeft: "auto" }}>{session.name}</span>
        <button onClick={() => setSession(null)}>Sair</button>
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
