"use client";

import type { AccountPayableReceivable, MoneyAccount, OwnerSummary } from "@pata-beer/shared-types";
import { useEffect, useState } from "react";
import { useBranding } from "@/components/BrandingProvider";
import { CashDiscrepancyCard } from "@/components/dashboard/CashDiscrepancyCard";
import { IncompleteProductsCard } from "@/components/dashboard/IncompleteProductsCard";
import { KpiCard } from "@/components/dashboard/KpiCard";
import { MoneyBalancesCard } from "@/components/dashboard/MoneyBalancesCard";
import { NegativeStockCard } from "@/components/dashboard/NegativeStockCard";
import { LowStockCard } from "@/components/dashboard/LowStockCard";
import { PaymentMethodChart } from "@/components/dashboard/PaymentMethodChart";
import { SalesLineChart } from "@/components/dashboard/SalesLineChart";
import { TopProductsChart } from "@/components/dashboard/TopProductsChart";
import { UpcomingAccountsCard } from "@/components/dashboard/UpcomingAccountsCard";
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

const DISCREPANCY_DAYS = 30;
const ALERT_DAYS = 30;

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

export default function Home() {
  const { branding } = useBranding();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [salesByDay, setSalesByDay] = useState<SalesByDayPoint[]>([]);
  const [topProducts, setTopProducts] = useState<TopProduct[]>([]);
  const [salesByMethod, setSalesByMethod] = useState<SalesByMethod[]>([]);
  const [lowStock, setLowStock] = useState<LowStockItem[]>([]);
  const [accountsSummary, setAccountsSummary] = useState<AccountsSummary | null>(null);
  const [upcomingAccounts, setUpcomingAccounts] = useState<AccountPayableReceivable[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [discrepancies, setDiscrepancies] = useState<CashDiscrepancy[] | null>(null);
  const [negativeStock, setNegativeStock] = useState<NegativeStockItem[] | null>(null);
  const [incomplete, setIncomplete] = useState<IncompleteProducts | null>(null);
  const [moneyAccounts, setMoneyAccounts] = useState<MoneyAccount[] | null>(null);
  const [ownerSummary, setOwnerSummary] = useState<OwnerSummary | null>(null);

  useEffect(() => {
    Promise.all([
      getSummary(),
      getSalesByDay(14),
      getTopProducts(30, 6),
      getSalesByMethod(30),
      getLowStock(10),
      getAccountsSummary(),
      listAccounts({ type: "payable", status: "open" }),
    ])
      .then(([s, byDay, products, byMethod, stock, accSummary, accounts]) => {
        setSummary(s);
        setSalesByDay(byDay);
        setTopProducts(products);
        setSalesByMethod(byMethod);
        setLowStock(stock);
        setAccountsSummary(accSummary);
        setUpcomingAccounts(accounts.slice(0, 5));
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar o dashboard"));
    // Separado do Promise.all: um alerta que falhe não pode derrubar o dashboard inteiro.
    getCashDiscrepancies(DISCREPANCY_DAYS)
      .then(setDiscrepancies)
      .catch(() => setDiscrepancies(null));
    getNegativeStock(ALERT_DAYS)
      .then(setNegativeStock)
      .catch(() => setNegativeStock(null));
    getIncompleteProducts()
      .then(setIncomplete)
      .catch(() => setIncomplete(null));
    Promise.all([listMoneyAccounts(), getOwnerSummary()])
      .then(([list, owner]) => {
        setMoneyAccounts(list);
        setOwnerSummary(owner);
      })
      .catch(() => setMoneyAccounts(null));
  }, []);

  const todayRaw = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const today = todayRaw.charAt(0).toUpperCase() + todayRaw.slice(1);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6 md:p-8">
      <div>
        <h1 className="font-display text-3xl">
          {greeting()}, {branding?.name ?? "bem-vindo"}
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
          {today}
        </p>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <CashDiscrepancyCard items={discrepancies} days={DISCREPANCY_DAYS} />
      <NegativeStockCard items={negativeStock} days={ALERT_DAYS} />
      <IncompleteProductsCard
        data={incomplete}
        onChanged={() => getIncompleteProducts().then(setIncomplete).catch(() => undefined)}
      />
      <MoneyBalancesCard accounts={moneyAccounts} owner={ownerSummary} />

      {summary && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <KpiCard
            label="Venda de hoje"
            total={summary.today.total}
            previousTotal={summary.today.previousTotal}
            previousLabel="ontem até esta hora"
            changePercent={summary.today.changePercent}
            delay={0}
          />
          <KpiCard
            label="Venda na semana"
            total={summary.thisWeek.total}
            previousTotal={summary.thisWeek.previousTotal}
            previousLabel="na semana passada até hoje"
            changePercent={summary.thisWeek.changePercent}
            delay={0.05}
          />
          <KpiCard
            label="Venda no mês"
            total={summary.thisMonth.total}
            previousTotal={summary.thisMonth.previousTotal}
            previousLabel="no mês passado até hoje"
            changePercent={summary.thisMonth.changePercent}
            delay={0.1}
          />
        </div>
      )}

      <SalesLineChart data={salesByDay} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <TopProductsChart data={topProducts} />
        <PaymentMethodChart data={salesByMethod} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LowStockCard items={lowStock} />
        <UpcomingAccountsCard summary={accountsSummary} upcoming={upcomingAccounts} />
      </div>
    </div>
  );
}
