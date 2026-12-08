"use client";

import type { AccountPayableReceivable, MoneyAccount, OwnerSummary } from "@pata-beer/shared-types";
import { CheckCircle2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useBranding } from "@/components/BrandingProvider";
import { CashDiscrepancyCard } from "@/components/dashboard/CashDiscrepancyCard";
import { IncompleteProductsCard } from "@/components/dashboard/IncompleteProductsCard";
import { KpiCard } from "@/components/dashboard/KpiCard";
import { MoneyBalancesCard } from "@/components/dashboard/MoneyBalancesCard";
import {
  dismissAlert,
  getDismissedAlerts,
  getOpenTabAlerts,
  getPackChecks,
  type OpenTabAlert,
  type PackCheck,
} from "@/lib/api";
import { NegativeStockCard, negativeStockKey } from "@/components/dashboard/NegativeStockCard";
import { OpenTabsCard } from "@/components/dashboard/OpenTabsCard";
import { PackChecksCard } from "@/components/dashboard/PackChecksCard";
import { LowStockCard } from "@/components/dashboard/LowStockCard";
import { PaymentMethodChart } from "@/components/dashboard/PaymentMethodChart";
import { SalesLineChart } from "@/components/dashboard/SalesLineChart";
import { StockValueCard } from "@/components/dashboard/StockValueCard";
import { TopProductsChart } from "@/components/dashboard/TopProductsChart";
import { UpcomingAccountsCard } from "@/components/dashboard/UpcomingAccountsCard";
import { PageHeader } from "@/components/ui/PageHeader";
import { CardSkeleton, ErrorState, Skeleton } from "@/components/ui/States";
import { getAccountsSummary, getOwnerSummary, listAccounts, listMoneyAccounts, type AccountsSummary } from "@/lib/api";
import {
  getCashDiscrepancies,
  getIncompleteProducts,
  getLowStock,
  getNegativeStock,
  getSalesByDay,
  getSalesByMethod,
  getSummary,
  getTopProducts,
  type CashDiscrepancy,
  type IncompleteProducts,
  type DashboardSummary,
  type LowStockItem,
  type NegativeStockItem,
  type SalesByDayPoint,
  type SalesByMethod,
  type TopProduct,
} from "@/lib/dashboard";
import { getStockValue, type StockValueRow } from "@/lib/reports";

const DISCREPANCY_DAYS = 30;
const ALERT_DAYS = 30;

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

interface MainData {
  summary: DashboardSummary;
  salesByDay: SalesByDayPoint[];
  topProducts: TopProduct[];
  salesByMethod: SalesByMethod[];
  lowStock: LowStockItem[];
  accountsSummary: AccountsSummary;
  upcomingAccounts: AccountPayableReceivable[];
}

/**
 * Início — responde, nesta ordem: quanto vendi (hoje/semana/mês), o que
 * precisa de atenção agora (alertas compactos, abrem sob demanda), como as
 * vendas andaram, e por fim dinheiro e contas.
 */
export default function Home() {
  const { branding } = useBranding();
  const [main, setMain] = useState<MainData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [discrepancies, setDiscrepancies] = useState<CashDiscrepancy[] | null>(null);
  const [negativeStock, setNegativeStock] = useState<NegativeStockItem[] | null>(null);
  const [incomplete, setIncomplete] = useState<IncompleteProducts | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [openTabs, setOpenTabs] = useState<OpenTabAlert[]>([]);
  const [packChecks, setPackChecks] = useState<PackCheck[]>([]);
  const [moneyAccounts, setMoneyAccounts] = useState<MoneyAccount[] | null>(null);
  const [ownerSummary, setOwnerSummary] = useState<OwnerSummary | null>(null);
  const [stockValue, setStockValue] = useState<StockValueRow[] | null>(null);

  const load = useCallback(() => {
    setError(null);
    Promise.all([
      getSummary(),
      getSalesByDay(14),
      getTopProducts(30, 6),
      getSalesByMethod(30),
      getLowStock(10),
      getAccountsSummary(),
      listAccounts({ type: "payable", status: "open" }),
    ])
      .then(([summary, salesByDay, topProducts, salesByMethod, lowStock, accountsSummary, accounts]) =>
        setMain({ summary, salesByDay, topProducts, salesByMethod, lowStock, accountsSummary, upcomingAccounts: accounts.slice(0, 5) }),
      )
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar o painel"));
    // Separado do Promise.all: um alerta que falhe não pode derrubar o painel inteiro.
    getCashDiscrepancies(DISCREPANCY_DAYS).then(setDiscrepancies).catch(() => setDiscrepancies(null));
    getNegativeStock(ALERT_DAYS).then(setNegativeStock).catch(() => setNegativeStock(null));
    getIncompleteProducts().then(setIncomplete).catch(() => setIncomplete(null));
    getDismissedAlerts().then((keys) => setDismissed(new Set(keys))).catch(() => undefined);
    getOpenTabAlerts().then(setOpenTabs).catch(() => setOpenTabs([]));
    getPackChecks(14).then(setPackChecks).catch(() => setPackChecks([]));
    getStockValue().then(setStockValue).catch(() => setStockValue(null));
    Promise.all([listMoneyAccounts(), getOwnerSummary()])
      .then(([list, owner]) => {
        setMoneyAccounts(list);
        setOwnerSummary(owner);
      })
      .catch(() => setMoneyAccounts(null));
  }, []);

  useEffect(load, [load]);
  // Vendas dos caixas chegam a cada ~10 s: recarrega sozinho a cada minuto e ao voltar pra aba.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const todayRaw = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const today = todayRaw.charAt(0).toUpperCase() + todayRaw.slice(1);

  const alertsLoaded = discrepancies !== null && negativeStock !== null && incomplete !== null;
  // Avisos marcados como resolvidos somem do Início (para todos da loja).
  const onDismiss = useCallback(async (key: string) => {
    await dismissAlert(key);
    setDismissed((prev) => new Set(prev).add(key));
  }, []);
  const visibleDiscrepancies = discrepancies?.filter((c) => !dismissed.has(`cash:${c.id}`)) ?? null;
  const visibleNegative = negativeStock?.filter((p) => !dismissed.has(negativeStockKey(p))) ?? null;
  const visibleTabs = openTabs.filter((t) => !dismissed.has(`tab:${t.id}`));
  const visibleChecks = packChecks.filter((c) => !dismissed.has(`check:${c.id}`));
  const allClear =
    alertsLoaded &&
    (visibleDiscrepancies?.length ?? 0) === 0 &&
    (visibleNegative?.length ?? 0) === 0 &&
    incomplete.totals.products === 0 &&
    visibleTabs.length === 0 &&
    visibleChecks.length === 0;

  return (
    <div className="page">
      <PageHeader
        title={branding ? `${greeting()}, ${branding.name}` : <Skeleton className="h-8 w-72" />}
        subtitle={today}
      />

      {error && <ErrorState message={error} onRetry={load} />}

      {/* 1. Quanto vendi */}
      {main ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <KpiCard
            label="Venda de hoje"
            total={main.summary.today.total}
            previousTotal={main.summary.today.previousTotal}
            previousLabel="ontem até esta hora"
            changePercent={main.summary.today.changePercent}
          />
          <KpiCard
            label="Venda na semana"
            total={main.summary.thisWeek.total}
            previousTotal={main.summary.thisWeek.previousTotal}
            previousLabel="na semana passada até hoje"
            changePercent={main.summary.thisWeek.changePercent}
          />
          <KpiCard
            label="Venda no mês"
            total={main.summary.thisMonth.total}
            previousTotal={main.summary.thisMonth.previousTotal}
            previousLabel="no mês passado até hoje"
            changePercent={main.summary.thisMonth.changePercent}
          />
        </div>
      ) : (
        !error && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-busy="true" aria-label="Carregando vendas">
            {[0, 1, 2].map((i) => (
              <div key={i} className="card-hero space-y-3 p-6">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-9 w-40" />
                <Skeleton className="h-4 w-48" />
              </div>
            ))}
          </div>
        )
      )}

      {/* 2. O que precisa de atenção */}
      {alertsLoaded && (
        <section className="space-y-2" aria-label="Precisa de atenção">
          {allClear ? (
            <p className="card flex items-center gap-2 px-4 py-3 text-sm text-zinc-700">
              <CheckCircle2 size={16} style={{ color: "var(--success)" }} aria-hidden />
              Tudo em ordem: sem quebra de caixa, sem estoque negativo e cadastros completos.
            </p>
          ) : (
            <>
              <h2 className="section-title">Precisa de atenção</h2>
              <CashDiscrepancyCard items={visibleDiscrepancies} days={DISCREPANCY_DAYS} onDismiss={onDismiss} />
              <OpenTabsCard items={visibleTabs} onDismiss={onDismiss} />
              <PackChecksCard items={visibleChecks} onDismiss={onDismiss} />
              <NegativeStockCard items={visibleNegative} days={ALERT_DAYS} onDismiss={onDismiss} />
              <IncompleteProductsCard
                data={incomplete}
                onChanged={() => getIncompleteProducts().then(setIncomplete).catch(() => undefined)}
              />
            </>
          )}
        </section>
      )}

      {/* 3. Como as vendas andaram */}
      {main ? (
        <>
          <SalesLineChart data={main.salesByDay} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <TopProductsChart data={main.topProducts} />
            <PaymentMethodChart data={main.salesByMethod} />
          </div>
        </>
      ) : (
        !error && (
          <>
            <CardSkeleton height={240} />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <CardSkeleton height={200} />
              <CardSkeleton height={200} />
            </div>
          </>
        )
      )}

      {/* 4. Dinheiro e contas */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <MoneyBalancesCard accounts={moneyAccounts} owner={ownerSummary} />
        {main && <UpcomingAccountsCard summary={main.accountsSummary} upcoming={main.upcomingAccounts} />}
      </div>

      {/* 5. Estoque */}
      {stockValue && <StockValueCard rows={stockValue} />}
      {main && <LowStockCard items={main.lowStock} />}
    </div>
  );
}
