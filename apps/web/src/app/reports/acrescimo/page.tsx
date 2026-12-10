"use client";
import { ErrorState } from "@/components/ui/States";
import { getSurchargeCheck, type SurchargeCheck, type SurchargeSaleRow } from "@/lib/api";
import { localISODate } from "@/lib/dates";
import { brl } from "@/lib/format";
import { useCallback, useEffect, useState } from "react";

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
  const [data, setData] = useState<SurchargeCheck | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getSurchargeCheck({ from, to, productId, categoryIds })
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Erro ao carregar"));
  }, [from, to, productId, categoryIds]);

  useEffect(load, [load]);

  const selected = new Set(data?.selectedCategoryIds ?? []);
  const toggleCategory = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCategoryIds([...next]);
  };

  return (
    <div className="page">
      <h1 className="page-title">Acréscimo de cartão/Pix</h1>
      <p className="text-sm text-zinc-600">
        Toda venda com cigarro paga no <strong>cartão ou Pix</strong> deveria ter o item de acréscimo. Aqui aparecem as que
        ficaram sem ele (acréscimo esquecido) e quem fez a venda.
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
            <span className="text-xs text-zinc-500">Categorias que cobram acréscimo:</span>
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
            <Tile label="Vendas de cigarro no cartão/Pix" value={String(data.totals.expectedSales)} />
            <Tile label="Com acréscimo" value={String(data.totals.chargedSales)} />
            <Tile
              label="Sem acréscimo"
              value={String(data.totals.missingSales)}
              danger={data.totals.missingSales > 0}
              hint={data.totals.missingSales > 0 ? `≈ ${brl(data.totals.missingValue)} deixados de cobrar` : undefined}
            />
            <Tile
              label="Acréscimo sem precisar"
              value={String(data.totals.unexpectedSales)}
              hint="pago em dinheiro ou sem cigarro"
            />
          </div>

          {data.byEmployee.length > 0 && (
            <section className="card space-y-2 p-4">
              <h2 className="section-title">Por funcionário</h2>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-zinc-500">
                    <th className="py-1.5 pr-3 font-medium">Funcionário</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Vendas de cigarro no cartão/Pix</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Sem acréscimo</th>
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
            hint="Cigarro pago no cartão ou Pix e o acréscimo não foi lançado."
            rows={data.missing}
            empty="Nenhuma — todas as vendas de cigarro no cartão/Pix tiveram acréscimo."
          />
          {data.unexpected.length > 0 && (
            <SalesList
              title="Acréscimo lançado sem precisar"
              hint="Teve acréscimo, mas foi pago só em dinheiro/fiado ou não tinha cigarro nessas categorias. Pode ser cigarro em outra categoria — se for, marque a categoria acima."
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
  return (
    <section className="card space-y-2 p-4">
      <h2 className="section-title">
        {title} ({rows.length})
      </h2>
      <p className="text-xs text-zinc-500">{hint}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-green-700">{empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-zinc-500">
                <th className="py-1.5 pr-3 font-medium">Quando</th>
                <th className="py-1.5 pr-3 font-medium">Funcionário</th>
                <th className="py-1.5 pr-3 font-medium">Cigarro</th>
                <th className="py-1.5 pr-3 font-medium">Pagamento</th>
                <th className="py-1.5 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.saleId} className="border-t align-top">
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    {new Date(r.closedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                    {r.terminalLabel && <span className="block text-xs text-zinc-500">{r.terminalLabel}</span>}
                  </td>
                  <td className="py-1.5 pr-3">{r.employeeName}</td>
                  <td className="py-1.5 pr-3">
                    {r.cigaretteNames ?? "—"}
                    {r.cigaretteQty > 0 && <span className="text-zinc-500"> ({r.cigaretteQty.toLocaleString("pt-BR")})</span>}
                  </td>
                  <td className="py-1.5 pr-3">{r.methods.map((m) => METHOD_LABEL[m] ?? m).join(" + ")}</td>
                  <td className="py-1.5 text-right tabular-nums">{brl(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
