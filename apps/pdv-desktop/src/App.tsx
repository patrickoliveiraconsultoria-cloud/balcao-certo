import { useEffect, useState } from "react";
import logo from "./assets/pata-beer-logo.jpg";
import { IconBox, IconCart, IconChart, IconHelp, IconLogout, IconReceipt, IconRegister, IconSettings, IconTab } from "./components/Icons";
import { CashClosingScreen } from "./screens/CashClosingScreen";
import { DashboardScreen } from "./screens/DashboardScreen";
import { LoginForm } from "./screens/LoginForm";
import { ChangePasswordScreen } from "./screens/ChangePasswordScreen";
import { OpenRegisterScreen, loadCashSession } from "./screens/OpenRegisterScreen";
import { OpenTabsScreen } from "./screens/OpenTabsScreen";
import { SaleScreen } from "./screens/SaleScreen";
import { SalesHistoryScreen } from "./screens/SalesHistoryScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { UpdateBanner } from "./components/UpdateBanner";
import { SyncWarning } from "./components/SyncWarning";
import { StockScreen } from "./screens/StockScreen";
import { HelpScreen } from "./screens/HelpScreen";
import { BRAND } from "./theme";
import type { CashSessionState, UserSession } from "./types";

type Tab = "venda" | "comandas" | "vendas" | "estoque" | "hoje" | "caixa" | "config" | "ajuda";

const TABS: { key: Tab; label: string; icon: (p: { className?: string }) => React.ReactElement }[] = [
  { key: "venda", label: "Venda", icon: IconCart },
  { key: "comandas", label: "Comandas", icon: IconTab },
  { key: "vendas", label: "Vendas efetuadas", icon: IconReceipt },
  { key: "estoque", label: "Estoque", icon: IconBox },
  { key: "hoje", label: "Hoje", icon: IconChart },
  { key: "caixa", label: "Fechar Caixa", icon: IconRegister },
  { key: "config", label: "Config", icon: IconSettings },
  { key: "ajuda", label: "Ajuda", icon: IconHelp },
];

/** Abas com números da loja (total do dia, formas, mais vendidos): só gerência. */
const MANAGER_TABS: Tab[] = ["hoje"];

/** Admin/gerente/dono pelo nome do cargo cadastrado no painel. */
export function isManager(session: UserSession | null) {
  const role = (session?.roleName ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return /admin|gerente|dono|propriet|socio|gestor/.test(role);
}

/** Abas que recebem dinheiro — exigem turno aberto (troco inicial informado). */
const GATED_TABS: Tab[] = ["venda", "comandas"];

function App() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [tab, setTab] = useState<Tab>("venda");
  // Config precisa ficar acessível mesmo deslogado: é justamente o que
  // configura a sincronização que traz os usuários/PINs pra cá — sem essa
  // porta de saída da tela de login, um caixa novo nunca conseguiria logar.
  const [showSettingsBeforeLogin, setShowSettingsBeforeLogin] = useState(false);
  // Turno do caixa: sem abertura, Venda/Comandas mostram a tela de
  // abertura — vender exige informar o troco inicial antes.
  const [cash, setCash] = useState<CashSessionState | null>(null);
  const [cashError, setCashError] = useState<string | null>(null);

  async function refreshCash() {
    try {
      setCash(await loadCashSession());
      setCashError(null);
    } catch (err) {
      setCashError(typeof err === "string" ? err : "Erro ao consultar o caixa");
    }
  }

  useEffect(() => {
    if (session) refreshCash();
    else setCash(null);
  }, [session]);

  if (!session) {
    if (showSettingsBeforeLogin) {
      return (
        <div>
          <button className="btn-ghost" onClick={() => setShowSettingsBeforeLogin(false)} style={{ margin: 16 }}>
            Voltar para o login
          </button>
          <SettingsScreen />
        </div>
      );
    }
    return (
      <>
        <UpdateBanner />
        <LoginForm onLogin={setSession} onShowSettings={() => setShowSettingsBeforeLogin(true)} />
      </>
    );
  }

  if (session.mustChangePassword) {
    return (
      <ChangePasswordScreen
        session={session}
        onDone={() => setSession({ ...session, mustChangePassword: false })}
        onCancel={() => setSession(null)}
      />
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh" }}>
      <UpdateBanner />
      <SyncWarning />
      <header className="app-header">
        <img src={logo} alt={BRAND.name} className="app-logo" />
        {TABS.filter((t) => !MANAGER_TABS.includes(t.key) || isManager(session)).map(({ key, label, icon: Icon }) => (
          <button key={key} className={`tab-btn ${tab === key ? "active" : ""}`} onClick={() => setTab(key)}>
            <Icon className="icon" />
            {label}
          </button>
        ))}
        <span style={{ marginLeft: "auto", opacity: 0.9, textAlign: "right", lineHeight: 1.2 }}>
          {session.name}
          {cash?.open && (
            <small style={{ display: "block", opacity: 0.75 }}>
              Caixa aberto às {new Date(cash.open.openedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
              {cash.open.employeeName ? ` por ${cash.open.employeeName}` : ""}
            </small>
          )}
        </span>
        <button className="btn-ghost" style={{ color: "#fff" }} onClick={() => setSession(null)}>
          <IconLogout className="icon" /> Sair
        </button>
      </header>

      <div style={{ flex: 1, overflow: "auto" }}>
        {cashError && <p style={{ color: "var(--danger)", padding: 20 }}>{cashError}</p>}
        {cash && !cash.open && GATED_TABS.includes(tab) ? (
          <OpenRegisterScreen
            session={session}
            suggestedAmount={cash.suggestedAmount}
            onOpened={(opening) => setCash({ ...cash, open: opening })}
          />
        ) : (
          <>
            {tab === "venda" && <SaleScreen session={session} />}
            {tab === "comandas" && <OpenTabsScreen />}
            {tab === "vendas" && <SalesHistoryScreen session={session} canCancel={isManager(session)} />}
            {tab === "estoque" && <StockScreen session={session} />}
            {tab === "hoje" && isManager(session) && <DashboardScreen />}
            {tab === "caixa" && <CashClosingScreen session={session} onClosed={refreshCash} />}
            {tab === "config" && <SettingsScreen />}
            {tab === "ajuda" && <HelpScreen />}
          </>
        )}
      </div>
    </div>
  );
}

export default App;
