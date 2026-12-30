"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { formatDateOnly, getCostDetail, getCostMargins, getStaleCosts, refreshCosts, type CostDetail, type CostMarginRow, type StaleCost } from "@/lib/api";
import { localISODate } from "@/lib/dates";
import { brl, pct } from "@/lib/format";

type Show = "varied" | "up" | "low" | "negative" | "all";
type Sort = "variation" | "margin" | "sales" | "name";

const SHOW_LABEL: Record<Show, string> = {
  varied: "Custo variou no período",
  up: "Última compra mais cara",
  low: "Margem abaixo de 20%",
  negative: "Estoque negativo",
  all: "Todos",
};
const SORT_LABEL: Record<Sort, string> = {
  variation: "Maior variação de custo",
  margin: "Menor margem",
  sales: "Mais vendidos (R$)",
  name: "Nome (A–Z)",
};

const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const spread = (r: CostMarginRow) => (r.minCost && r.maxCost && r.minCost > 0 ? ((r.maxCost - r.minCost) / r.minCost) * 100 : 0);
const lastChange = (r: CostMarginRow) => (r.previousCost && r.previousCost > 0 && r.latestCost != null ? ((r.latestCost - r.previousCost) / r.previousCost) * 100 : 0);
const margin = (price: number, cost: number) => (price > 0 && cost > 0 ? ((price - cost) / price) * 100 : null);
const qty = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
/** Dose e copão têm custo de centavos: mostra mais casas quando precisa. */
const cost = (n: number) => (n > 0 && n < 0.1 ? `R$ ${n.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}` : brl(n));
const RED = { color: "var(--danger, #d03b3b)" };
const GREEN = { color: "var(--success)" };

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localISODate(d);
}

/** Custos e margens: quanto o preço de compra variou e quanto sobrou em cada venda. */
export default function CostsPage() {
  const [from, setFrom] = useState(() => daysAgo(30));
  const [to, setTo] = useState(() => localISODate());
  const [rows, setRows] = useState<CostMarginRow[] | null>(null);
  const [stale, setStale] = useState<StaleCost[]>([]);
  const [showStale, setShowStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("varied");
  const [sort, setSort] = useState<Sort>("variation");
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<CostDetail | null>(null);

  const load = useCallback(async () => {
    if (!from || !to) return;
    try {
      const [r, s] = await Promise.all([getCostMargins(from, to), getStaleCosts()]);
      setRows(r);
      setStale(s);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar os custos");
    }
  }, [from, to]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function toggle(id: string) {
    if (open === id) return setOpen(null);
    setOpen(id);
    setDetail(null);
    try {
      setDetail(await getCostDetail(id, from, to));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao abrir o produto");
      setOpen(null);
    }
  }

  const filtered = useMemo(() => {
    const words = normalize(search).split(/\s+/).filter(Boolean);
    const m = (r: CostMarginRow) => margin(r.price, r.costAvg) ?? 999;
    const list = (rows ?? []).filter((r) => {
      // Buscando pelo nome, o filtro não esconde o produto procurado.
      if (words.length > 0) return words.every((w) => normalize(r.productName).includes(w));
      if (show === "varied") return spread(r) >= 0.5;
      if (show === "up") return lastChange(r) >= 0.5;
      if (show === "low") return m(r) < 20;
      if (show === "negative") return r.stock < 0;
      return true;
    });
    const by: Record<Sort, (a: CostMarginRow, b: CostMarginRow) => number> = {
      variation: (a, b) => spread(b) - spread(a),
      margin: (a, b) => m(a) - m(b),
      sales: (a, b) => b.revenue - a.revenue,
      name: () => 0,
    };
    return list.sort((a, b) => by[sort](a, b) || a.productName.localeCompare(b.productName, "pt-BR"));
  }, [rows, search, show, sort]);

  const totals = useMemo(() => {
    const all = rows ?? [];
    const revenue = all.reduce((s, r) => s + r.revenue, 0);
    const cogs = all.reduce((s, r) => s + r.cogs, 0);
    return { revenue, cogs, varied: all.filter((r) => spread(r) >= 0.5).length, up: all.filter((r) => lastChange(r) >= 0.5).length, negative: all.filter((r) => r.stock < 0).length };
  }, [rows]);

  return (
    <div className="page">
      <PageHeader title="Custos e margens" subtitle="Quanto o preço de compra variou e quanto sobrou nas vendas de cada produto." />

      <details className="card px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">Como o sistema calcula o custo</summary>
        <div className="mt-2 space-y-1 text-muted">
          <p>
            O custo é a <strong>média do que está no estoque</strong>. Exemplo: 100 latas a R$ 3,00 e entram 100 a R$ 3,40 — as 200 passam a custar R$ 3,20.
          </p>
          <p>Cada venda guarda o custo do momento em que foi feita. Uma compra nova não muda o lucro das vendas que já passaram.</p>
          <p>
            Com estoque <strong>zerado ou negativo</strong> não há o que misturar: vale o preço da última compra. Por isso a contagem de estoque precisa estar em dia.
          </p>
        </div>
      </details>

      {error && <ErrorState message={error} onRetry={load} />}
      {!rows && !error && <Skeleton className="h-40 w-full" />}

      {rows && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="card-hero p-5">
              <p className="text-sm text-muted">Margem das vendas no período</p>
              <p className="text-2xl font-semibold tabular-nums">{totals.revenue > 0 ? pct(((totals.revenue - totals.cogs) / totals.revenue) * 100) : "—"}</p>
              <p className="mt-1 text-xs text-muted">
                vendeu {brl(totals.revenue)}, custou {brl(totals.cogs)}
              </p>
            </div>
            <button type="button" onClick={() => setShow("varied")} className="card-hero p-5 text-left">
              <p className="text-sm text-muted">Produtos com custo variando</p>
              <p className="text-2xl font-semibold tabular-nums">{totals.varied}</p>
              <p className="mt-1 text-xs text-muted">comprados por preços diferentes no período</p>
            </button>
            <button type="button" onClick={() => setShow("up")} className="card-hero p-5 text-left">
              <p className="text-sm text-muted">Última compra mais cara</p>
              <p className="text-2xl font-semibold tabular-nums">{totals.up}</p>
              <p className="mt-1 text-xs text-muted">subiram em relação à compra anterior</p>
            </button>
          </div>

          {totals.negative > 0 && (
            <p className="card px-4 py-3 text-sm">
              <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setShow("negative")}>
                {totals.negative} {totals.negative === 1 ? "produto está" : "produtos estão"} com estoque negativo
              </button>{" "}
              — neles não dá para fazer a média, o custo é sempre o da última compra. Contando o estoque, a média volta a funcionar.
            </p>
          )}

          {stale.length > 0 && (
            <div className="card space-y-2 px-4 py-3 text-sm">
              <p>
                <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setShowStale((v) => !v)}>
                  {stale.length} {stale.length === 1 ? "dose, copão, combo ou solto está" : "doses, copões, combos ou soltos estão"} com custo desatualizado
                </button>{" "}
                em relação ao custo de hoje dos produtos que os formam.
              </p>
              {showStale && (
                <>
                  <ul className="max-h-64 divide-y overflow-y-auto rounded border px-3">
                    {stale.map((s) => (
                      <li key={s.id} className="flex justify-between gap-3 py-1.5">
                        <span>{s.name}</span>
                        <span className="tabular-nums">
                          {cost(s.current)} → <strong>{cost(s.expected)}</strong>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={refreshing}
                    className="btn-brand"
                    onClick={async () => {
                      setRefreshing(true);
                      try {
                        await refreshCosts();
                        await load();
                      } catch (e) {
                        setError(e instanceof Error ? e.message : "Não deu para atualizar");
                      } finally {
                        setRefreshing(false);
                      }
                    }}
                  >
                    {refreshing ? "Atualizando..." : "Atualizar esses custos"}
                  </button>
                </>
              )}
            </div>
          )}

          <section className="card space-y-4 p-5">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs font-medium">
                Buscar produto
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ex.: boa 350" className="rounded border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                De
                <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setOpen(null); }} className="rounded border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Até
                <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setOpen(null); }} className="rounded border px-3 py-2 text-sm font-normal" />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Mostrar
                <select value={show} onChange={(e) => setShow(e.target.value as Show)} className="rounded border px-3 py-2 text-sm font-normal">
                  {(Object.keys(SHOW_LABEL) as Show[]).map((k) => (
                    <option key={k} value={k}>
                      {SHOW_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Ordenar por
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded border px-3 py-2 text-sm font-normal">
                  {(Object.keys(SORT_LABEL) as Sort[]).map((k) => (
                    <option key={k} value={k}>
                      {SORT_LABEL[k]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-2 pr-3 font-medium">Produto</th>
                    <th className="py-2 pr-3 text-right font-medium">Pagou de / até</th>
                    <th className="py-2 pr-3 text-right font-medium">Última compra</th>
                    <th className="py-2 pr-3 text-right font-medium">Custo médio</th>
                    <th className="py-2 pr-3 text-right font-medium">Preço</th>
                    <th className="py-2 pr-3 text-right font-medium">Margem hoje</th>
                    <th className="py-2 text-right font-medium">Margem vendida</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => {
                    const change = lastChange(r);
                    const now = margin(r.price, r.costAvg);
                    const sold = r.revenue > 0 ? ((r.revenue - r.cogs) / r.revenue) * 100 : null;
                    return (
                      <Fragment key={r.productId}>
                        <tr className="border-t">
                          <td className="py-2 pr-3">
                            <button type="button" onClick={() => toggle(r.productId)} aria-expanded={open === r.productId} className="flex items-center gap-1 text-left hover:underline">
                              {open === r.productId ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                              {r.productName}
                            </button>
                            {r.stock < 0 && (
                              <span className="ml-5 block text-xs" style={RED}>
                                estoque {qty(r.stock)}
                              </span>
                            )}
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">
                            {r.minCost == null || r.maxCost == null ? (
                              <span className="text-xs text-muted">sem compra</span>
                            ) : r.minCost === r.maxCost ? (
                              cost(r.minCost)
                            ) : (
                              <>
                                {cost(r.minCost)} – {cost(r.maxCost)}
                                <span className="block text-xs text-muted">variou {pct(spread(r))}</span>
                              </>
                            )}
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">
                            {r.latestCost == null ? cost(r.costLast) : cost(r.latestCost)}
                            {Math.abs(change) >= 0.5 && (
                              <span className="block text-xs" style={change > 0 ? RED : GREEN}>
                                {pct(change, true)}
                              </span>
                            )}
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">{cost(r.costAvg)}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{brl(r.price)}</td>
                          <td className="py-2 pr-3 text-right font-medium tabular-nums" style={now != null && now < 0 ? RED : undefined}>
                            {now == null ? "—" : pct(now)}
                          </td>
                          <td className="py-2 text-right tabular-nums" style={sold != null && sold < 0 ? RED : undefined}>
                            {sold == null ? "—" : pct(sold)}
                            {sold != null && <span className="block text-xs text-muted">lucro {brl(r.revenue - r.cogs)}</span>}
                          </td>
                        </tr>
                        {open === r.productId && (
                          <tr>
                            <td colSpan={7} className="pb-4">
                              {detail ? <Detail detail={detail} /> : <Skeleton className="h-24 w-full" />}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-muted">
                        Nenhum produto com esses filtros neste período.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted">
              &quot;Margem hoje&quot; usa o custo médio atual e o preço de venda. &quot;Margem vendida&quot; é a das vendas do período, com o custo que valia em cada venda e já com descontos.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function Detail({ detail }: { detail: CostDetail }) {
  return (
    <div className="grid gap-4 rounded-lg border p-3 lg:grid-cols-2" style={{ background: "var(--surface-sunken)" }}>
      <div>
        <p className="section-title mb-1">Compras no período</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-2 font-medium">Data</th>
              <th className="py-1 pr-2 font-medium">Fornecedor</th>
              <th className="py-1 pr-2 text-right font-medium">Qtd</th>
              <th className="py-1 text-right font-medium">Pagou (un.)</th>
            </tr>
          </thead>
          <tbody>
            {detail.purchases.map((p, i) => {
              const prev = detail.purchases[i + 1]?.unitCost;
              const ch = prev && prev > 0 ? ((p.unitCost - prev) / prev) * 100 : 0;
              return (
                <tr key={i} className="border-t">
                  <td className="py-1 pr-2 whitespace-nowrap">{formatDateOnly(p.date)}</td>
                  <td className="py-1 pr-2">{p.supplierName ?? "—"}</td>
                  <td className="py-1 pr-2 text-right tabular-nums">{qty(p.quantity)}</td>
                  <td className="py-1 text-right tabular-nums">
                    {cost(p.unitCost)}
                    {Math.abs(ch) >= 0.5 && (
                      <span className="ml-1 text-xs" style={ch > 0 ? RED : GREEN}>
                        {pct(ch, true)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
            {detail.purchases.length === 0 && (
              <tr>
                <td colSpan={4} className="py-3 text-muted">
                  Nenhuma compra no período.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div>
        <p className="section-title mb-1">Vendas por custo</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-2 font-medium">Quando</th>
              <th className="py-1 pr-2 text-right font-medium">Custo usado</th>
              <th className="py-1 pr-2 text-right font-medium">Vendeu</th>
              <th className="py-1 text-right font-medium">Margem</th>
            </tr>
          </thead>
          <tbody>
            {detail.sales.map((s, i) => (
              <tr key={i} className="border-t">
                <td className="py-1 pr-2 whitespace-nowrap">
                  {formatDateOnly(s.firstDay)}
                  {s.lastDay !== s.firstDay ? ` a ${formatDateOnly(s.lastDay)}` : ""}
                </td>
                <td className="py-1 pr-2 text-right tabular-nums">{cost(s.unitCost)}</td>
                <td className="py-1 pr-2 text-right tabular-nums">
                  {qty(s.quantity)} <span className="text-xs text-muted">({brl(s.revenue)})</span>
                </td>
                <td className="py-1 text-right tabular-nums">{s.revenue > 0 ? pct(((s.revenue - s.quantity * s.unitCost) / s.revenue) * 100) : "—"}</td>
              </tr>
            ))}
            {detail.sales.length === 0 && (
              <tr>
                <td colSpan={4} className="py-3 text-muted">
                  Nenhuma venda no período.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
