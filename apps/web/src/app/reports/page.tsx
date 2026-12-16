"use client";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { brl, pct } from "@/lib/format";

import type { Supplier } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { ChevronDown, ChevronRight, FileSpreadsheet, FileText } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { PaymentMethodChart } from "@/components/dashboard/PaymentMethodChart";
import { SalesByCategoryChart } from "@/components/reports/SalesByCategoryChart";
import { SalesByEmployeeChart } from "@/components/reports/SalesByEmployeeChart";
import { SalesByHourChart } from "@/components/reports/SalesByHourChart";
import { SalesByWeekdayChart } from "@/components/reports/SalesByWeekdayChart";
import { TurnoverMarginChart } from "@/components/reports/TurnoverMarginChart";
import {
  getByChartOfAccount,
  getPurchasesBySupplier,
  listSuppliers,
  type ByChartOfAccountRow,
  type PurchasesBySupplierRow,
} from "@/lib/api";
import { ABC_CLASS_COLOR, PAYMENT_METHOD_LABEL } from "@/lib/chartColors";
import { exportReportsToExcel, exportReportsToPdf } from "@/lib/exportReports";
import {
  getAbcCurve,
  getAcquirerFees,
  getCashClosingHistory,
  getPaymentMethodsReport,
  getSalesByCategory,
  getSalesByEmployee,
  getSalesByHour,
  getSalesByWeekday,
  getSalesSummaryReport,
  getSupplierPayments,
  getTurnoverMargin,
  type AbcCurveRow,
  type AcquirerFeeRow,
  type CashClosingHistoryRow,
  type SalesByCategory,
  type SalesByEmployee,
  type SalesByHour,
  type SalesByWeekday,
  type SalesSummary,
  type SupplierPaymentRow,
  type TurnoverMarginRow,
} from "@/lib/reports";
import { localISODate } from "@/lib/dates";

const DRE_GROUP_LABEL: Record<string, string> = {
  sales_tax: "Impostos sobre vendas",
  nonrecurring_expense: "Despesa não recorrente",
  revenue: "Receita",
  cogs: "CMV",
  fixed_expense: "Despesa fixa",
  variable_expense: "Despesa variável",
  acquirer_fee: "Taxa de adquirente",
  owner_draw: "Pró-labore / retirada do dono",
  loan_payment: "Pagamento de empréstimo",
  owner_contribution: "Aporte do dono",
  loan_received: "Empréstimo recebido",
};

const TABS = [
  { value: "vendas", label: "Vendas" },
  { value: "financeiro", label: "Financeiro" },
  { value: "giro", label: "Giro & Promoções" },
] as const;

function toDateInput(d: Date) {
  return localISODate(d);
}

export default function ReportsPage() {
  const [from, setFrom] = useState(() => toDateInput(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)));
  const [to, setTo] = useState(() => toDateInput(new Date()));
  const [supplierFilter, setSupplierFilter] = useState("");
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);

  const [summary, setSummary] = useState<SalesSummary | null>(null);
  const [byEmployee, setByEmployee] = useState<SalesByEmployee[]>([]);
  const [byHour, setByHour] = useState<SalesByHour[]>([]);
  const [byWeekday, setByWeekday] = useState<SalesByWeekday[]>([]);
  const [abcCurve, setAbcCurve] = useState<AbcCurveRow[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<{ method: string; total: number }[]>([]);
  const [acquirerFees, setAcquirerFees] = useState<AcquirerFeeRow[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPaymentRow[]>([]);
  const [cashClosings, setCashClosings] = useState<CashClosingHistoryRow[]>([]);
  const [expandedClosing, setExpandedClosing] = useState<string | null>(null);
  const [salesByCategory, setSalesByCategory] = useState<SalesByCategory[]>([]);
  const [turnoverMargin, setTurnoverMargin] = useState<TurnoverMarginRow[]>([]);
  const [byChartOfAccount, setByChartOfAccount] = useState<ByChartOfAccountRow[]>([]);
  const [purchasesBySupplier, setPurchasesBySupplier] = useState<PurchasesBySupplierRow[]>([]);
  const [tab, setTab] = useState<(typeof TABS)[number]["value"]>("vendas");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState<"excel" | "pdf" | null>(null);

  function exportData() {
    return { from, to, summary, byEmployee, byHour, byWeekday, abcCurve, paymentMethods, acquirerFees, supplierPayments, cashClosings };
  }

  async function handleExportExcel() {
    setExporting("excel");
    try {
      await exportReportsToExcel(exportData());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao exportar Excel");
    } finally {
      setExporting(null);
    }
  }

  async function handleExportPdf() {
    setExporting("pdf");
    try {
      await exportReportsToPdf(exportData());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao exportar PDF");
    } finally {
      setExporting(null);
    }
  }

  useEffect(() => {
    listSuppliers().then(setSuppliers).catch(() => {});
  }, []);

  useEffect(() => {
    const period = { from, to };
    setLoading(true);
    // Cada quadro carrega sozinho: se um falhar, os outros (ex.: histórico de
    // fechamento) continuam aparecendo — antes um erro em qualquer um zerava todos.
    const failed: string[] = [];
    const load = <T,>(label: string, p: Promise<T>, set: (v: T) => void) =>
      p.then(set).catch(() => {
        failed.push(label);
      });
    Promise.all([
      load("resumo de vendas", getSalesSummaryReport(period), setSummary),
      load("vendas por funcionário", getSalesByEmployee(period), setByEmployee),
      load("vendas por hora", getSalesByHour(period), setByHour),
      load("vendas por dia da semana", getSalesByWeekday(period), setByWeekday),
      load("curva ABC", getAbcCurve(period), setAbcCurve),
      load("formas de pagamento", getPaymentMethodsReport(period), (methods) => {
        const methodTotals = new Map<string, number>();
        for (const m of methods) methodTotals.set(m.method, (methodTotals.get(m.method) ?? 0) + m.total);
        setPaymentMethods(Array.from(methodTotals, ([method, total]) => ({ method, total })));
      }),
      load("taxas das maquininhas", getAcquirerFees(period), setAcquirerFees),
      load("pagamentos a fornecedores", getSupplierPayments({ ...period, supplierId: supplierFilter || undefined }), setSupplierPayments),
      load("fechamentos de caixa", getCashClosingHistory(period), setCashClosings),
      load("vendas por categoria", getSalesByCategory(period), setSalesByCategory),
      load("giro e margem", getTurnoverMargin(period), setTurnoverMargin),
      load("plano de contas", getByChartOfAccount(period), setByChartOfAccount),
      load("compras por fornecedor", getPurchasesBySupplier(period), setPurchasesBySupplier),
    ])
      .then(() => setError(failed.length ? `Não carregou: ${failed.join(", ")}. Os outros quadros estão certos.` : null))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, supplierFilter, reloadKey]);

  return (
    <div className="page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Relatórios</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border px-3 py-2" />
          <span className="text-zinc-400">até</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded border px-3 py-2" />
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting !== null}
            className="btn-secondary"
          >
            <FileSpreadsheet size={15} />
            {exporting === "excel" ? "Gerando..." : "Excel"}
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exporting !== null}
            className="btn-secondary"
          >
            <FileText size={15} />
            {exporting === "pdf" ? "Gerando..." : "PDF"}
          </button>
        </div>
      </div>

      <div className="card flex gap-1 p-1.5" style={{ width: "fit-content" }}>
        {TABS.map((t) => (
          <button
            key={t.value}
            onClick={() => setTab(t.value)}
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === t.value ? "btn-brand" : "text-zinc-500 hover:bg-zinc-50"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />}

      {tab === "vendas" && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatTile
              label="Faturamento no período"
              loading={loading}
              value={`${brl((summary?.total ?? 0))}`}
              comparison={
                summary?.changePercent == null
                  ? `${brl((summary?.previousTotal ?? 0))} no período anterior`
                  : `${summary.changePercent > 0 ? "+" : ""}${pct(summary.changePercent)} · ${brl(summary.previousTotal)} no período anterior`
              }
            />
            <StatTile loading={loading} label="Vendas" value={(summary?.saleCount ?? 0).toLocaleString("pt-BR")} />
            <StatTile loading={loading} label="Ticket médio" value={`${brl((summary?.averageTicket ?? 0))}`} />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SalesByHourChart data={byHour} />
            <SalesByWeekdayChart data={byWeekday} />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SalesByEmployeeChart data={byEmployee} />
            <PaymentMethodChart data={paymentMethods} />
          </div>

          <SalesByCategoryChart data={salesByCategory} />

          <motion.div className="card p-5">
            <h3 className="mb-4 text-sm font-semibold text-zinc-600">Mais e menos vendidos</h3>
            {abcCurve.length === 0 ? (
              <p className="py-6 text-center text-sm text-zinc-500">Sem vendas no período.</p>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-2 text-xs font-medium text-zinc-500 uppercase">Top 5 mais vendidos</p>
                  <ul className="space-y-1.5 text-sm">
                    {abcCurve.slice(0, 5).map((r) => (
                      <li key={r.name} className="flex justify-between gap-2">
                        <span>{r.name}</span>
                        <span className="font-medium text-green-700">{brl(r.total)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="mb-2 text-xs font-medium text-zinc-500 uppercase">Top 5 menos vendidos</p>
                  <ul className="space-y-1.5 text-sm">
                    {[...abcCurve]
                      .reverse()
                      .slice(0, 5)
                      .map((r) => (
                        <li key={r.name} className="flex justify-between gap-2">
                          <span>{r.name}</span>
                          <span className="font-medium text-red-600">{brl(r.total)}</span>
                        </li>
                      ))}
                  </ul>
                </div>
              </div>
            )}
          </motion.div>

          <motion.div className="card p-5">
            <h3 className="mb-4 text-sm font-semibold text-zinc-600">Curva ABC de produtos</h3>
            {abcCurve.length === 0 ? (
              <p className="py-6 text-center text-sm text-zinc-500">Sem vendas no período.</p>
            ) : (
              <div className="max-h-96 overflow-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-zinc-50">
                    <tr className="border-b text-left">
                      <th className="px-3 py-2">Produto</th>
                      <th className="px-3 py-2">Qtd</th>
                      <th className="px-3 py-2">Faturamento</th>
                      <th className="px-3 py-2">% acumulado</th>
                      <th className="px-3 py-2">Classe</th>
                    </tr>
                  </thead>
                  <tbody>
                    {abcCurve.map((row) => (
                      <tr key={row.name} className="border-b last:border-0">
                        <td className="px-3 py-2">{row.name}</td>
                        <td className="px-3 py-2">{row.quantity}</td>
                        <td className="px-3 py-2 font-medium">{brl(row.total)}</td>
                        <td className="px-3 py-2 text-zinc-500">{pct(row.cumulativePercent)}</td>
                        <td className="px-3 py-2">
                          <span
                            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-semibold text-white"
                            style={{ background: ABC_CLASS_COLOR[row.abcClass] }}
                          >
                            {row.abcClass}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </motion.div>
        </>
      )}

      {tab === "financeiro" && (
        <>
      <motion.div className="card p-5">
        <h3 className="mb-4 text-sm font-semibold text-zinc-600">Taxas de adquirente</h3>
        {acquirerFees.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">Sem pagamentos com adquirente registrado no período.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-zinc-50 text-left">
                  <th className="px-3 py-2">Adquirente</th>
                  <th className="px-3 py-2">Bruto</th>
                  <th className="px-3 py-2">Líquido</th>
                  <th className="px-3 py-2">Taxa</th>
                  <th className="px-3 py-2">% taxa</th>
                  <th className="px-3 py-2">Transações</th>
                </tr>
              </thead>
              <tbody>
                {acquirerFees.map((a, i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="px-3 py-2">{a.acquirerName ?? "—"}</td>
                    <td className="px-3 py-2">{brl(a.gross)}</td>
                    <td className="px-3 py-2">{brl(a.net)}</td>
                    <td className="px-3 py-2 font-medium text-red-700">{brl(a.fee)}</td>
                    <td className="px-3 py-2 text-zinc-500">{a.feePercent.toFixed(2)}%</td>
                    <td className="px-3 py-2 text-zinc-500">{a.transactionCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </motion.div>

      <motion.div className="card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-600">Pagamentos a fornecedores</h3>
          <select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)} className="rounded border px-2 py-1 text-sm">
            <option value="">Todos os fornecedores</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        {supplierPayments.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">Sem pagamentos registrados no período.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-zinc-50 text-left">
                  <th className="px-3 py-2">Data</th>
                  <th className="px-3 py-2">Fornecedor</th>
                  <th className="px-3 py-2">Valor</th>
                  <th className="px-3 py-2">Método</th>
                </tr>
              </thead>
              <tbody>
                {supplierPayments.map((p, i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="px-3 py-2">{new Date(p.paidAt).toLocaleString("pt-BR")}</td>
                    <td className="px-3 py-2">{p.supplierName ?? "—"}</td>
                    <td className="px-3 py-2 font-medium">{brl(p.amount)}</td>
                    <td className="px-3 py-2 text-zinc-500">{p.method ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </motion.div>

      <motion.div className="card p-5">
        <h3 className="mb-4 text-sm font-semibold text-zinc-600">Por plano de contas</h3>
        {byChartOfAccount.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">Sem contas pagas/recebidas no período.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-zinc-50 text-left">
                  <th className="px-3 py-2">Conta</th>
                  <th className="px-3 py-2">Grupo</th>
                  <th className="px-3 py-2">Total</th>
                </tr>
              </thead>
              <tbody>
                {byChartOfAccount.map((r, i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="px-3 py-2">{r.name}</td>
                    <td className="px-3 py-2 text-zinc-500">{DRE_GROUP_LABEL[r.dreGroup] ?? r.dreGroup}</td>
                    <td className="px-3 py-2 font-medium">{brl(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </motion.div>

      <motion.div className="card p-5">
        <h3 className="mb-4 text-sm font-semibold text-zinc-600">Compras por fornecedor (ranking do período)</h3>
        {purchasesBySupplier.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">Sem compras confirmadas no período.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-zinc-50 text-left">
                  <th className="px-3 py-2">Fornecedor</th>
                  <th className="px-3 py-2">Total comprado</th>
                  <th className="px-3 py-2">Nº de compras</th>
                </tr>
              </thead>
              <tbody>
                {purchasesBySupplier.map((r, i) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="px-3 py-2">{r.supplierName ?? "—"}</td>
                    <td className="px-3 py-2 font-medium">{brl(r.total)}</td>
                    <td className="px-3 py-2 text-zinc-500">{r.purchaseCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </motion.div>

      <motion.div className="card p-5">
        <h3 className="mb-4 text-sm font-semibold text-zinc-600">Histórico de fechamento de caixa</h3>
        {cashClosings.length === 0 ? (
          <p className="py-6 text-center text-sm text-zinc-500">Nenhum fechamento sincronizado no período.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-zinc-50 text-left">
                  <th className="px-3 py-2">Data</th>
                  <th className="px-3 py-2">Terminal</th>
                  <th className="px-3 py-2">Abertura</th>
                  <th className="px-3 py-2">Fechado por</th>
                  <th className="px-3 py-2">Diferença total</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {cashClosings.map((c) => {
                  const totalDifference = c.lines.reduce((sum, l) => sum + l.difference, 0);
                  return (
                    <Fragment key={c.id}>
                      <tr
                        className="cursor-pointer border-b last:border-0 hover:bg-zinc-50"
                        onClick={() => setExpandedClosing(expandedClosing === c.id ? null : c.id)}
                      >
                        <td className="px-3 py-2">{new Date(c.createdAt).toLocaleString("pt-BR")}</td>
                        <td className="px-3 py-2">{c.terminalLabel}</td>
                        <td className="px-3 py-2">
                          {c.openingAmount != null ? (
                            <>
                              {brl(c.openingAmount)}
                              <span className="block text-xs text-zinc-500">
                                {[
                                  c.openedByName,
                                  c.openedAt &&
                                    new Date(c.openedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2">{c.employeeName ?? "—"}</td>
                        <td className={`px-3 py-2 font-medium ${totalDifference === 0 ? "text-zinc-500" : totalDifference > 0 ? "text-green-700" : "text-red-600"}`}>
                          {totalDifference > 0 ? "+" : ""}{brl(totalDifference)}
                        </td>
                        <td className="px-3 py-2 text-zinc-400">
                          {expandedClosing === c.id ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </td>
                      </tr>
                      {expandedClosing === c.id && (
                        <tr className="border-b bg-zinc-50">
                          <td colSpan={6} className="px-3 py-3">
                            {c.note && (
                              <p className="mb-2 text-xs text-zinc-600">
                                <span className="font-medium">Justificativa:</span> <span className="italic">“{c.note}”</span>
                              </p>
                            )}
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="text-left text-zinc-500">
                                  <th className="px-2 py-1">Forma</th>
                                  <th className="px-2 py-1">Bandeira</th>
                                  <th className="px-2 py-1">Esperado</th>
                                  <th className="px-2 py-1">Contado</th>
                                  <th className="px-2 py-1">Diferença</th>
                                </tr>
                              </thead>
                              <tbody>
                                {c.lines.map((l, i) => (
                                  <tr key={i}>
                                    <td className="px-2 py-1">{PAYMENT_METHOD_LABEL[l.method] ?? l.method}</td>
                                    <td className="px-2 py-1">{l.cardBrand ?? "—"}</td>
                                    <td className="px-2 py-1">{brl(l.expectedAmount)}</td>
                                    <td className="px-2 py-1">{brl(l.countedAmount)}</td>
                                    <td className={`px-2 py-1 font-medium ${l.difference === 0 ? "" : l.difference > 0 ? "text-green-700" : "text-red-600"}`}>
                                      {l.difference > 0 ? "+" : ""}{brl(l.difference)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </motion.div>
        </>
      )}

      {tab === "giro" && (
        <>
          <TurnoverMarginChart data={turnoverMargin} />
        </>
      )}
    </div>
  );
}

function StatTile({ label, value, comparison, loading = false }: { label: string; value: string; comparison?: string; loading?: boolean }) {
  return (
    <motion.div className="card-hero p-5" aria-busy={loading}>
      <p className="text-sm" style={{ color: "var(--text-muted)" }}>
        {label}
      </p>
      {loading ? (
        <Skeleton className="mt-2 h-8 w-36" />
      ) : (
        <p className="font-display mt-1 text-3xl tabular-nums" style={{ color: "var(--color-brand-primary)" }}>
          {value}
        </p>
      )}
      {comparison && !loading && (
        <p className="mt-2 text-sm font-medium" style={{ color: "var(--text-muted)" }}>
          {comparison}
        </p>
      )}
    </motion.div>
  );
}
