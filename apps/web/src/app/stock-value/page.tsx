"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { brl, pct } from "@/lib/format";
import { getStockValue, groupStockValue, type StockValueRow } from "@/lib/reports";

type Show = "in_stock" | "all" | "no_cost" | "negative";
type Sort = "cost" | "sale" | "qty" | "name";

const SHOW_LABEL: Record<Show, string> = {
  in_stock: "Com estoque",
  all: "Todos os produtos",
  no_cost: "Com estoque e sem custo",
  negative: "Estoque negativo",
};

const SORT_LABEL: Record<Sort, string> = {
  cost: "Maior valor de custo",
  sale: "Maior valor de venda",
  qty: "Maior quantidade",
  name: "Nome (A–Z)",
};

function normalize(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Estoque em R$: quanto vale o que está parado, a custo e a preço de venda. */
export default function StockValuePage() {
  const [rows, setRows] = useState<StockValueRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [show, setShow] = useState<Show>("in_stock");
  const [sort, setSort] = useState<Sort>("cost");

  const load = useCallback(() => {
    setError(null);
    getStockValue()
      .then(setRows)
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar o estoque"));
  }, []);
  useEffect(load, [load]);

  const groups = useMemo(() => (rows ? groupStockValue(rows) : []), [rows]);

  const filtered = useMemo(() => {
    if (!rows) return [];
    const words = normalize(search).split(/\s+/).filter(Boolean);
    const list = rows.filter((r) => {
      if (group && r.groupName !== group) return false;
      if (show === "in_stock" && r.quantity <= 0) return false;
      if (show === "no_cost" && !(r.quantity > 0 && r.unitCost <= 0)) return false;
      if (show === "negative" && r.quantity >= 0) return false;
      if (words.length > 0) {
        const name = normalize(r.productName);
        if (!words.every((w) => name.includes(w))) return false;
      }
      return true;
    });
    const by: Record<Sort, (a: StockValueRow, b: StockValueRow) => number> = {
      cost: (a, b) => b.costTotal - a.costTotal,
      sale: (a, b) => b.saleTotal - a.saleTotal,
      qty: (a, b) => b.quantity - a.quantity,
      name: (a, b) => a.productName.localeCompare(b.productName, "pt-BR"),
    };
    return list.sort((a, b) => by[sort](a, b) || a.productName.localeCompare(b.productName, "pt-BR"));
  }, [rows, search, group, show, sort]);

  const totals = useMemo(() => {
    const cost = filtered.reduce((s, r) => s + r.costTotal, 0);
    const sale = filtered.reduce((s, r) => s + r.saleTotal, 0);
    const units = filtered.reduce((s, r) => s + Math.max(r.quantity, 0), 0);
    return { cost, sale, profit: sale - cost, margin: sale > 0 ? ((sale - cost) / sale) * 100 : 0, units };
  }, [filtered]);

  const warnings = useMemo(() => {
    if (!rows) return { noCost: 0, negative: 0 };
    return {
      noCost: rows.filter((r) => r.quantity > 0 && r.unitCost <= 0).length,
      negative: rows.filter((r) => r.quantity < 0).length,
    };
  }, [rows]);

  return (
    <div className="page">
      <PageHeader
        title="Estoque em R$"
        subtitle="Quanto vale o que está no estoque agora, pelo custo e pelo preço de venda."
      />

      {error && <ErrorState message={error} onRetry={load} />}

      {!rows && !error && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card space-y-3 p-5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-8 w-40" />
            </div>
          ))}
        </div>
      )}

      {rows && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="card-hero p-5">
              <p className="text-sm text-muted">Valor de custo</p>
              <p className="text-2xl font-semibold tabular-nums">{brl(totals.cost)}</p>
              <p className="mt-1 text-xs text-muted">o que você pagou pelo que está parado</p>
            </div>
            <div className="card-hero p-5">
              <p className="text-sm text-muted">Valor de venda</p>
              <p className="text-2xl font-semibold tabular-nums">{brl(totals.sale)}</p>
              <p className="mt-1 text-xs text-muted">se vender tudo pelo preço de hoje</p>
            </div>
            <div className="card-hero p-5">
              <p className="text-sm text-muted">Lucro bruto possível</p>
              <p className="text-2xl font-semibold tabular-nums">{brl(totals.profit)}</p>
              <p className="mt-1 text-xs text-muted">margem de {pct(totals.margin)} sobre a venda</p>
            </div>
          </div>

          {(warnings.noCost > 0 || warnings.negative > 0) && (
            <div className="card space-y-1 px-4 py-3 text-sm">
              {warnings.noCost > 0 && (
                <p>
                  <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setShow("no_cost")}>
                    {warnings.noCost} {warnings.noCost === 1 ? "produto" : "produtos"} com estoque e sem custo
                  </button>{" "}
                  cadastrado — entram com custo zero, então o valor de custo real é maior que o mostrado.
                </p>
              )}
              {warnings.negative > 0 && (
                <p>
                  <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setShow("negative")}>
                    {warnings.negative} {warnings.negative === 1 ? "produto" : "produtos"} com estoque negativo
                  </button>{" "}
                  — contam como zero nas somas.
                </p>
              )}
            </div>
          )}

          <section className="card p-5">
            <h2 className="section-title mb-3">Por categoria</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-2 pr-3 font-medium">Categoria</th>
                    <th className="py-2 pr-3 text-right font-medium">Produtos c/ estoque</th>
                    <th className="py-2 pr-3 text-right font-medium">Custo</th>
                    <th className="py-2 text-right font-medium">Venda</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.filter((g) => g.products > 0 || g.name === group).map((g) => (
                    <tr
                      key={g.name}
                      className="cursor-pointer border-t hover:bg-black/[0.03]"
                      style={group === g.name ? { background: "color-mix(in srgb, var(--color-brand-accent) 18%, transparent)" } : undefined}
                      onClick={() => setGroup(group === g.name ? "" : g.name)}
                      title={group === g.name ? "Clique para ver todas" : "Clique para filtrar"}
                    >
                      <td className="py-2 pr-3">{g.name}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{g.products}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{brl(g.costTotal)}</td>
                      <td className="py-2 text-right tabular-nums">{brl(g.saleTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card space-y-4 p-5">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs font-medium">
                Buscar produto
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ex.: heineken 600"
                  className="rounded border px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                Categoria
                <select value={group} onChange={(e) => setGroup(e.target.value)} className="rounded border px-3 py-2 text-sm font-normal">
                  <option value="">Todas</option>
                  {groups.map((g) => (
                    <option key={g.name} value={g.name}>
                      {g.name}
                    </option>
                  ))}
                </select>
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

            <p className="text-xs text-muted">
              {filtered.length} {filtered.length === 1 ? "produto" : "produtos"} ·{" "}
              {totals.units.toLocaleString("pt-BR")} unidades · os valores lá em cima seguem estes filtros
            </p>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-2 pr-3 font-medium">Produto</th>
                    <th className="py-2 pr-3 text-right font-medium">Qtd</th>
                    <th className="py-2 pr-3 text-right font-medium">Custo un.</th>
                    <th className="py-2 pr-3 text-right font-medium">Custo total</th>
                    <th className="py-2 pr-3 text-right font-medium">Preço</th>
                    <th className="py-2 text-right font-medium">Venda total</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr key={r.productId} className="border-t">
                      <td className="py-2 pr-3">
                        <span className="block">{r.productName}</span>
                        <span className="block text-xs text-muted">{r.categoryName}</span>
                      </td>
                      <td
                        className="py-2 pr-3 text-right tabular-nums"
                        style={r.quantity < 0 ? { color: "var(--danger, #d03b3b)", fontWeight: 600 } : undefined}
                      >
                        {r.quantity.toLocaleString("pt-BR")}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {r.unitCost > 0 ? brl(r.unitCost) : <span className="text-xs text-muted">sem custo</span>}
                      </td>
                      <td className="py-2 pr-3 text-right font-medium tabular-nums">{brl(r.costTotal)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{brl(r.unitPrice)}</td>
                      <td className="py-2 text-right font-medium tabular-nums">{brl(r.saleTotal)}</td>
                    </tr>
                  ))}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted">
                        Nenhum produto com esses filtros.
                      </td>
                    </tr>
                  )}
                </tbody>
                {filtered.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 font-semibold">
                      <td className="py-2 pr-3">Total</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{totals.units.toLocaleString("pt-BR")}</td>
                      <td />
                      <td className="py-2 pr-3 text-right tabular-nums">{brl(totals.cost)}</td>
                      <td />
                      <td className="py-2 text-right tabular-nums">{brl(totals.sale)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
