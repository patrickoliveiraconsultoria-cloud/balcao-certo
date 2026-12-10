"use client";
import { ErrorState } from "@/components/ui/States";
import { SaleDetailView } from "@/components/sales/SaleDetailView";
import { getSaleDetail, getSurchargeCheck, type SaleDetail, type SurchargeCheck, type SurchargeSaleRow } from "@/lib/api";
import { ChevronDown, ChevronRight } from "lucide-react";
import { localISODate } from "@/lib/dates";
import { brl } from "@/lib/format";
import { Fragment, useCallback, useEffect, useState } from "react";

const METHOD_LABEL: Record<string, string> = {
  cash: "dinheiro",
  debit: "débito",
  credit: "crédito",
  pix: "Pix",
  on_account: "fiado",
};

/**
 * Conferência do acréscimo de cartão/Pix: toda venda com cigarro paga no
 * cartão ou Pix deveria ter o item de acréscimo. Mostra as que ficaram sem.
 */
export default function SurchargeCheckPage() {
  const [from, setFrom] = useState(() => localISODate(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)));
  const [to, setTo] = useState(() => localISODate());
  const [productId, setProductId] = useState<string | undefined>();
  const [categoryIds, setCategoryIds] = useState<string[] | undefined>();
  const [excluded, setExcluded] = useState<string[] | undefined>();
  const [showProducts, setShowProducts] = useState(false);
  const [data, setData] = useState<SurchargeCheck | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getSurchargeCheck({ from, to, productId, categoryIds, excluded })
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Erro ao carregar"));
  }, [from, to, productId, categoryIds, excluded]);

  useEffect(load, [load]);

  const selected = new Set(data?.selectedCategoryIds ?? []);
  const toggleCategory = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCategoryIds([...next]);
    setExcluded(undefined);
  };
  const toggleProduct = (id: string) => {
    const current = (data?.products ?? []).filter((p) => !p.counted).map((p) => p.id);
    setExcluded(current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);
  };
  const countedCount = data?.products.filter((p) => p.counted).length ?? 0;

  return (
    <div className="page">
      <h1 className="page-title">Acréscimo de cartão/Pix</h1>
      <p className="text-sm text-zinc-600">
        O acréscimo é cobrado <strong>por maço</strong>: em toda venda paga no <strong>cartão ou Pix</strong>, a quantidade
        de acréscimo tem que ser igual à de maços de cigarro. Aqui aparecem as vendas em que faltou acréscimo e quem fez a
        venda.
      </p>

      {error && <ErrorState message={error} compact />}

      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="space-y-1">
            <span className="block text-xs text-zinc-500">De</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border px-2 py-1.5" />
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-zinc-500">Até</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded border px-2 py-1.5" />
          </label>
          {data && data.surchargeCandidates.length > 0 && (
            <label className="space-y-1">
              <span className="block text-xs text-zinc-500">Item de acréscimo</span>
              <select
                value={data.surchargeProduct?.id ?? ""}
                onChange={(e) => setProductId(e.target.value)}
                className="rounded border px-2 py-1.5"
              >
                {data.surchargeCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {data && (
          <div className="text-sm">
            <span className="text-xs text-zinc-500">Categoria dos cigarros:</span>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {data.categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggleCategory(c.id)}
                  className={`rounded-full border px-2.5 py-0.5 text-xs ${selected.has(c.id) ? "border-amber-500 bg-amber-100 font-medium" : "text-zinc-500 hover:bg-zinc-50"}`}
                >
                  {selected.has(c.id) ? "✓ " : ""}
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {data && data.products.length > 0 && (
        <div className="card p-4 text-sm">
          <button type="button" onClick={() => setShowProducts((v) => !v)} className="text-left">
            <strong>{countedCount}</strong> cigarro(s) cobram acréscimo
            {data.products.length - countedCount > 0 && (
              <span className="text-zinc-500">
                {" "}
                · fora da conta: {data.products.filter((p) => !p.counted).map((p) => p.name).join(", ")}
              </span>
            )}{" "}
            <span className="text-blue-700 hover:underline">{showProducts ? "fechar" : "mudar"}</span>
          </button>
          {showProducts && (
            <div className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
              {data.products.map((p) => (
                <label key={p.id} className="flex items-center gap-2">
                  <input type="checkbox" checked={p.counted} onChange={() => toggleProduct(p.id)} />
                  <span className={p.counted ? "" : "text-zinc-400 line-through"}>{p.name}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      {data && !data.surchargeProduct && (
        <p className="card p-4 text-sm text-zinc-600">
          Não achei nenhum produto com &quot;acréscimo&quot; no nome. Cadastre o item de acréscimo (ex.: &quot;ACRÉSCIMO CIGARRO
          CARTÃO/PIX&quot;) e volte aqui.
        </p>
      )}
      {data && data.surchargeProduct && data.selectedCategoryIds.length === 0 && (
        <p className="card p-4 text-sm text-zinc-600">Marque acima a categoria dos cigarros.</p>
      )}

      {data?.totals && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Tile label="Maços vendidos no cartão/Pix" value={String(data.totals.expectedPacks)} />
            <Tile label="Maços com acréscimo" value={String(data.totals.chargedPacks)} />
            <Tile
              label="Maços sem acréscimo"
              value={String(data.totals.missingPacks)}
              danger={data.totals.missingPacks > 0}
              hint={
                data.totals.missingPacks > 0
                  ? `${brl(data.totals.missingValue)} deixados de cobrar, em ${data.totals.missingSales} venda(s)`
                  : undefined
              }
            />
            <Tile label="Acréscimo a mais" value={String(data.totals.unexpectedSales)} hint="venda(s) pagas em dinheiro ou com acréscimo sobrando" />
          </div>

          {data.byEmployee.length > 0 && (
            <section className="card space-y-2 p-4">
              <h2 className="section-title">Por funcionário</h2>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-zinc-500">
                    <th className="py-1.5 pr-3 font-medium">Funcionário</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Maços no cartão/Pix</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Maços sem acréscimo</th>
                    <th className="py-1.5 text-right font-medium">%</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byEmployee.map((e) => (
                    <tr key={e.employeeName} className="border-t">
                      <td className="py-1.5 pr-3">{e.employeeName}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{e.expected}</td>
                      <td className={`py-1.5 pr-3 text-right tabular-nums ${e.missing > 0 ? "font-medium text-red-700" : ""}`}>{e.missing}</td>
                      <td className="py-1.5 text-right tabular-nums">{e.expected ? Math.round((e.missing / e.expected) * 100) : 0}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <SalesList
            title="Vendas sem acréscimo"
            hint="Cigarro pago no cartão ou Pix com menos acréscimos do que maços."
            rows={data.missing}
            empty="Nenhuma — todos os maços pagos no cartão/Pix tiveram acréscimo."
          />
          {data.unexpected.length > 0 && (
            <SalesList
              title="Acréscimo a mais"
              hint="Pago só em dinheiro/fiado, ou com mais acréscimos do que maços (às vezes o cigarro está fora da conta — confira a lista acima)."
              rows={data.unexpected}
              empty=""
            />
          )}
        </>
      )}
      {!data && !error && <p className="text-sm text-zinc-500">Carregando...</p>}
    </div>
  );
}

function Tile({ label, value, hint, danger }: { label: string; value: string; hint?: string; danger?: boolean }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-2xl font-semibold tabular-nums ${danger ? "text-red-700" : ""}`}>{value}</div>
      {hint && <div className="text-xs text-zinc-500">{hint}</div>}
    </div>
  );
}

function SalesList({ title, hint, rows, empty }: { title: string; hint: string; rows: SurchargeSaleRow[]; empty: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, SaleDetail | string>>({});
  function toggle(id: string) {
    if (open === id) return setOpen(null);
    setOpen(id);
    if (!details[id])
      getSaleDetail(id)
        .then((d) => setDetails((prev) => ({ ...prev, [id]: d })))
        .catch((e) => setDetails((prev) => ({ ...prev, [id]: e instanceof Error ? e.message : "Erro ao abrir a venda" })));
  }
  return (
    <section className="card space-y-2 p-4">
      <h2 className="section-title">
        {title} ({rows.length})
      </h2>
      <p className="text-xs text-zinc-500">{hint} Clique na venda para ver todos os produtos dela.</p>
      {rows.length === 0 ? (
        <p className="text-sm text-green-700">{empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-zinc-500">
                <th className="w-5 py-1.5"></th>
                <th className="py-1.5 pr-3 font-medium">Quando</th>
                <th className="py-1.5 pr-3 font-medium">Funcionário</th>
                <th className="py-1.5 pr-3 font-medium">Cigarro (maços)</th>
                <th className="py-1.5 pr-3 text-right font-medium">Acréscimos</th>
                <th className="py-1.5 pr-3 font-medium">Pagamento</th>
                <th className="py-1.5 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.saleId}>
                <tr onClick={() => toggle(r.saleId)} className="cursor-pointer border-t align-top hover:bg-zinc-50">
                  <td className="py-1.5 text-zinc-400">{open === r.saleId ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    {new Date(r.closedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                    {r.terminalLabel && <span className="block text-xs text-zinc-500">{r.terminalLabel}</span>}
                  </td>
                  <td className="py-1.5 pr-3">{r.employeeName}</td>
                  <td className="py-1.5 pr-3">
                    {r.cigaretteNames ?? "—"}
                    {r.cigaretteQty > 0 && <span className="text-zinc-500"> ({r.cigaretteQty.toLocaleString("pt-BR")})</span>}
                  </td>
                  <td className={`py-1.5 pr-3 text-right tabular-nums ${r.missingQty > 0 ? "font-medium text-red-700" : ""}`}>
                    {r.surchargeQty.toLocaleString("pt-BR")}
                    {r.missingQty > 0 && <span className="block text-xs">faltou {r.missingQty.toLocaleString("pt-BR")}</span>}
                  </td>
                  <td className="py-1.5 pr-3">{r.methods.map((m) => METHOD_LABEL[m] ?? m).join(" + ")}</td>
                  <td className="py-1.5 text-right tabular-nums">{brl(r.total)}</td>
                </tr>
                {open === r.saleId && (
                  <tr>
                    <td colSpan={7} className="pb-3">
                      {typeof details[r.saleId] === "object" ? (
                        <SaleDetailView sale={details[r.saleId] as SaleDetail} />
                      ) : (
                        <p className="py-2 text-sm text-zinc-500">{(details[r.saleId] as string | undefined) ?? "Abrindo a venda..."}</p>
                      )}
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
