"use client";
import { PAYMENT_LABEL, SaleDetailView, paymentText } from "@/components/sales/SaleDetailView";
import { ErrorState } from "@/components/ui/States";
import { getSalesOfDay, type SaleDetail } from "@/lib/api";
import { localISODate } from "@/lib/dates";
import { brl } from "@/lib/format";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

/**
 * Vendas do dia: todas as vendas de um dia, com quem vendeu e como pagou.
 * Clicando na venda aparecem os produtos.
 */
export default function SalesOfDayPage() {
  const [date, setDate] = useState(() => localISODate());
  const [sales, setSales] = useState<SaleDetail[] | null>(null);
  const [loadedDate, setLoadedDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [employee, setEmployee] = useState("");
  const [method, setMethod] = useState("");

  useEffect(() => {
    if (!date) return;
    let alive = true;
    getSalesOfDay(date)
      .then((s) => {
        if (!alive) return;
        setSales(s);
        setLoadedDate(date);
        setError(null);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Erro ao carregar"));
    return () => {
      alive = false;
    };
  }, [date]);

  const employees = useMemo(() => [...new Set((sales ?? []).map((s) => s.employeeName))].sort(), [sales]);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (sales ?? []).filter(
      (s) =>
        (!employee || s.employeeName === employee) &&
        (!method || s.payments.some((p) => p.method === method)) &&
        (!q ||
          s.items.some((i) => i.name.toLowerCase().includes(q)) ||
          (s.tabLabel ?? "").toLowerCase().includes(q) ||
          (s.customerName ?? "").toLowerCase().includes(q) ||
          s.total.toFixed(2).replace(".", ",").includes(q.replace("r$", "").trim())),
    );
  }, [sales, search, employee, method]);

  const closed = list.filter((s) => s.status === "closed");
  const total = closed.reduce((t, s) => t + s.total, 0);
  const byMethod = new Map<string, number>();
  for (const s of closed) for (const p of s.payments) byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + p.amount);
  const loading = loadedDate !== date;

  return (
    <div className="page">
      <h1 className="page-title">Vendas do dia</h1>
      <p className="text-sm text-zinc-600">
        Escolha o dia e veja todas as vendas: hora, quem vendeu e como pagou. Clique numa venda para ver os produtos.
      </p>

      {error && <ErrorState message={error} compact />}

      <div className="card flex flex-wrap items-end gap-3 p-4 text-sm">
        <label className="space-y-1">
          <span className="block text-xs text-zinc-500">Dia</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded border px-2 py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-zinc-500">Quem vendeu</span>
          <select value={employee} onChange={(e) => setEmployee(e.target.value)} className="rounded border px-2 py-1.5">
            <option value="">Todos</option>
            {employees.map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-zinc-500">Forma de pagamento</span>
          <select value={method} onChange={(e) => setMethod(e.target.value)} className="rounded border px-2 py-1.5">
            <option value="">Todas</option>
            {Object.entries(PAYMENT_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-56 flex-1 space-y-1">
          <span className="block text-xs text-zinc-500">Buscar produto, comanda, cliente ou valor</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ex.: marlboro, mesa 3, 47,00"
            className="w-full rounded border px-2 py-1.5"
          />
        </label>
      </div>

      {sales && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="card p-4">
            <div className="text-xs text-zinc-500">Vendas</div>
            <div className="text-2xl font-semibold tabular-nums">{closed.length}</div>
            {list.length > closed.length && (
              <div className="text-xs text-red-700">+ {list.length - closed.length} cancelada(s)</div>
            )}
          </div>
          <div className="card p-4">
            <div className="text-xs text-zinc-500">Total vendido</div>
            <div className="text-2xl font-semibold tabular-nums">{brl(total)}</div>
            {closed.length > 0 && <div className="text-xs text-zinc-500">ticket médio {brl(total / closed.length)}</div>}
          </div>
          <div className="card p-4 text-sm">
            <div className="text-xs text-zinc-500">Recebido por forma</div>
            {[...byMethod.entries()].map(([m, v]) => (
              <div key={m} className="flex justify-between tabular-nums">
                <span>{PAYMENT_LABEL[m] ?? m}</span>
                <span>{brl(v)}</span>
              </div>
            ))}
            {byMethod.size === 0 && <div className="text-zinc-400">—</div>}
          </div>
        </div>
      )}

      {sales && (
        <div className={`card overflow-x-auto p-0 ${loading ? "opacity-60" : ""}`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-zinc-50 text-left">
                <th className="w-6 px-2 py-2"></th>
                <th className="px-3 py-2">Hora</th>
                <th className="px-3 py-2">Quem vendeu</th>
                <th className="px-3 py-2">Itens</th>
                <th className="px-3 py-2">Pagamento</th>
                <th className="px-3 py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => {
                const isOpen = open === s.id;
                const first = s.items.slice(0, 2).map((i) => i.name).join(", ");
                return (
                  <SaleRow
                    key={s.id}
                    sale={s}
                    isOpen={isOpen}
                    summary={first + (s.items.length > 2 ? ` e mais ${s.items.length - 2}` : "")}
                    onToggle={() => setOpen(isOpen ? null : s.id)}
                  />
                );
              })}
              {list.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-zinc-400">
                    {loading ? "Carregando..." : "Nenhuma venda nesse dia (ou nesse filtro)."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {!sales && !error && <p className="text-sm text-zinc-500">Carregando...</p>}
    </div>
  );
}

function SaleRow({ sale, isOpen, summary, onToggle }: { sale: SaleDetail; isOpen: boolean; summary: string; onToggle: () => void }) {
  const when = new Date(sale.closedAt ?? sale.openedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const cancelled = sale.status === "cancelled";
  return (
    <>
      <tr onClick={onToggle} className={`cursor-pointer border-b hover:bg-zinc-50 ${cancelled ? "text-zinc-400 line-through" : ""}`}>
        <td className="px-2 py-2 text-zinc-400">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
        <td className="px-3 py-2 tabular-nums">
          {when}
          {sale.terminalLabel && <span className="block text-xs text-zinc-500 no-underline">{sale.terminalLabel}</span>}
        </td>
        <td className="px-3 py-2">{sale.employeeName}</td>
        <td className="px-3 py-2">
          {sale.type === "comanda" && <span className="mr-1 rounded bg-zinc-100 px-1.5 text-xs">{sale.tabLabel ?? "Comanda"}</span>}
          {summary}
        </td>
        <td className="px-3 py-2">{sale.payments.map(paymentText).join(" + ") || "—"}</td>
        <td className="px-3 py-2 text-right font-medium tabular-nums">{brl(sale.total)}</td>
      </tr>
      {isOpen && (
        <tr className="border-b">
          <td colSpan={6} className="px-3 py-2">
            <SaleDetailView sale={sale} />
          </td>
        </tr>
      )}
    </>
  );
}
