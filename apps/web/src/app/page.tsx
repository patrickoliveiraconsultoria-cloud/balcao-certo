"use client";

import { useEffect, useState } from "react";
import { Header } from "@/components/Header";
import { KpiCard } from "@/components/dashboard/KpiCard";
import { LowStockCard } from "@/components/dashboard/LowStockCard";
import { PaymentMethodChart } from "@/components/dashboard/PaymentMethodChart";
import { SalesLineChart } from "@/components/dashboard/SalesLineChart";
import { TopProductsChart } from "@/components/dashboard/TopProductsChart";
import {
  getLowStock,
  getSalesByDay,
  getSalesByMethod,
  getSummary,
  getTopProducts,
  type DashboardSummary,
  type LowStockItem,
  type SalesByDayPoint,
  type SalesByMethod,
  type TopProduct,
} from "@/lib/dashboard";

export default function Home() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [salesByDay, setSalesByDay] = useState<SalesByDayPoint[]>([]);
  const [topProducts, setTopProducts] = useState<TopProduct[]>([]);
  const [salesByMethod, setSalesByMethod] = useState<SalesByMethod[]>([]);
  const [lowStock, setLowStock] = useState<LowStockItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([getSummary(), getSalesByDay(14), getTopProducts(30, 6), getSalesByMethod(30), getLowStock(10)])
      .then(([s, byDay, products, byMethod, stock]) => {
        setSummary(s);
        setSalesByDay(byDay);
        setTopProducts(products);
        setSalesByMethod(byMethod);
        setLowStock(stock);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar o dashboard"));
  }, []);

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <Header />

      {error && <p className="text-sm text-red-600">{error}</p>}

      {summary && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <KpiCard label="Venda de hoje" total={summary.today.total} changePercent={summary.today.changePercent} delay={0} />
          <KpiCard label="Venda na semana" total={summary.thisWeek.total} changePercent={summary.thisWeek.changePercent} delay={0.05} />
          <KpiCard label="Venda no mês" total={summary.thisMonth.total} changePercent={summary.thisMonth.changePercent} delay={0.1} />
        </div>
      )}

      <SalesLineChart data={salesByDay} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <TopProductsChart data={topProducts} />
        <div className="space-y-4">
          <PaymentMethodChart data={salesByMethod} />
          <LowStockCard items={lowStock} />
        </div>
      </div>
    </main>
  );
}
