"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Skeleton } from "@/components/ui/States";
import {
  adjustStock,
  applyPacks,
  getBottleReport,
  getPackReport,
  getPackSetup,
  openPack,
  type BottleReportRow,
  type PackReportRow,
  type PackSetup,
} from "@/lib/api";

type LooseDraft = Record<string, { checked: boolean; qty: string; childId: string }>; // por produto fechado
type DoseDraft = Record<string, { checked: boolean; ml: string; bottleId: string; volumeMl: string }>; // por dose

function n(v: string) {
  return Number(v.replace(",", "."));
}

/**
 * Abrir e doses: diz o que cada maço/pacote/garrafa vira ao ser aberto e de
 * qual garrafa sai cada dose. Mostra também se as garrafas estão rendendo as
 * doses que deveriam.
 */
export default function PacksPage() {
  const [setup, setSetup] = useState<PackSetup | null>(null);
  const [report, setReport] = useState<BottleReportRow[] | null>(null);
  const [packReport, setPackReport] = useState<PackReportRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loose, setLoose] = useState<LooseDraft>({});
  const [doses, setDoses] = useState<DoseDraft>({});
  const [manual, setManual] = useState({ productId: "", childId: "", qty: "20" });
  const [openedDraft, setOpenedDraft] = useState<Record<string, string>>({});
  const [bottleQuery, setBottleQuery] = useState("");
  const [bottleId, setBottleId] = useState("");
  const [bottleMl, setBottleMl] = useState("");

  function saveOpened(productId: string, name: string) {
    const raw = openedDraft[productId];
    const qty = raw === undefined ? NaN : n(raw);
    if (!Number.isFinite(qty) || qty < 0) {
      setError("Digite quanto tem aberto (0 ou mais).");
      return;
    }
    run(async () => {
      await adjustStock(productId, { newQty: qty, reason: "Já estava aberto: informado no painel (Abrir e doses)" });
      setOpenedDraft((d) => {
        const { [productId]: _, ...rest } = d;
        return rest;
      });
      return getPackSetup();
    }, `${name}: agora o sistema sabe que tem ${qty.toLocaleString("pt-BR")} aberto.`);
  }

  const fill = useCallback((s: PackSetup) => {
    setSetup(s);
    const l: LooseDraft = {};
    for (const g of s.suggestions.loose)
      for (const c of g.candidates) l[c.productId] = { checked: c.checked, qty: String(c.qty), childId: g.looseId };
    setLoose(l);
    const d: DoseDraft = {};
    for (const x of s.suggestions.doses)
      d[x.doseId] = {
        checked: x.bottle !== null,
        ml: String(x.ml),
        bottleId: x.bottle?.id ?? "",
        volumeMl: String(x.bottle?.volumeMl ?? 1000),
      };
    setDoses(d);
  }, []);

  const load = useCallback(() => {
    setError(null);
    getPackSetup()
      .then(fill)
      .catch((e) => setError(e instanceof Error ? e.message : "Erro ao carregar"));
    getBottleReport()
      .then(setReport)
      .catch(() => setReport([]));
    getPackReport()
      .then(setPackReport)
      .catch(() => setPackReport([]));
  }, [fill]);
  useEffect(load, [load]);

  async function run(action: () => Promise<PackSetup | void>, ok?: string) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const s = await action();
      if (s) fill(s);
      if (ok) setNotice(ok);
      getBottleReport().then(setReport).catch(() => undefined);
      getPackReport().then(setPackReport).catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar");
    } finally {
      setSaving(false);
    }
  }

  function applyLoose() {
    const packs = Object.entries(loose)
      .filter(([, v]) => v.checked && n(v.qty) > 0)
      .map(([productId, v]) => ({ productId, childProductId: v.childId, qty: n(v.qty) }));
    if (packs.length === 0) return setError("Marque pelo menos um produto.");
    run(() => applyPacks({ packs }), `${packs.length} produto(s) configurado(s).`);
  }

  function applyDoses() {
    const list = Object.entries(doses)
      .filter(([, v]) => v.checked && v.bottleId && n(v.ml) > 0 && n(v.volumeMl) > 0)
      .map(([doseId, v]) => ({ doseId, bottleId: v.bottleId, ml: n(v.ml), volumeMl: n(v.volumeMl) }));
    if (list.length === 0) return setError("Marque pelo menos uma dose com garrafa escolhida.");
    run(() => applyPacks({ doses: list }), `${list.length} dose(s) ligada(s) à garrafa.`);
  }

  function addManual() {
    if (!manual.productId || !manual.childId || !(n(manual.qty) > 0)) return setError("Escolha o fechado, o solto e a quantidade.");
    run(
      () => applyPacks({ packs: [{ productId: manual.productId, childProductId: manual.childId, qty: n(manual.qty) }] }),
      "Configurado.",
    ).then(() => setManual({ productId: "", childId: "", qty: "20" }));
  }

  function addBottle() {
    const ml = Number(bottleMl.replace(",", "."));
    if (!bottleId) return setError("Escolha a garrafa.");
    if (!(ml > 0)) return setError("Informe quantos ml tem a garrafa (ex.: 900, 1000, 2000).");
    const name = setup?.products.find((p) => p.id === bottleId)?.name ?? "garrafa";
    run(async () => {
      const r = await applyPacks({ bottles: [{ bottleId, volumeMl: ml }] });
      setBottleId("");
      setBottleQuery("");
      setBottleMl("");
      return r;
    }, `${name}: pronta. Agora ela aparece como "${name} — ABERTA (ml)" para usar em copões e combos.`);
  }

  function removePack(productId: string) {
    run(() => applyPacks({ packs: [{ productId, childProductId: null, qty: null }] }), "Removido.");
  }

  function doOpen(productId: string, name: string) {
    if (!confirm(`Registrar que 1 "${name}" foi aberto agora?`)) return;
    run(async () => {
      const r = await openPack(productId);
      setNotice(`Aberto: ${r.productName} → +${r.added.toLocaleString("pt-BR")} em ${r.childName}`);
    });
  }

  const productOptions = setup?.products ?? [];

  return (
    <div className="page">
      <PageHeader
        title="Abrir e doses"
        subtitle="O que cada maço, pacote ou garrafa vira quando é aberto, e de qual garrafa sai cada dose."
      />

      {error && <ErrorState message={error} compact />}
      {notice && (
        <p role="status" className="card px-4 py-3 text-sm font-medium text-emerald-700">
          {notice}
        </p>
      )}

      {!setup && !error && <Skeleton className="h-40 w-full" />}

      {setup && (
        <>
          {/* 1. Maços e pacotes */}
          <section className="card space-y-4 p-5">
            <h2 className="section-title">Maços e pacotes que viram soltos</h2>

            {setup.packs.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted">
                      <th className="py-2 pr-3 font-medium">Fechado</th>
                      <th className="py-2 pr-3 font-medium">Ao abrir vira</th>
                      <th className="py-2 pr-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {setup.packs.map((p) => (
                      <tr key={p.productId} className="border-t">
                        <td className="py-2 pr-3">{p.name}</td>
                        <td className="py-2 pr-3">
                          {p.qty} × {p.childName}
                        </td>
                        <td className="whitespace-nowrap py-2 text-right">
                          <button type="button" className="mr-3 text-xs font-medium underline" onClick={() => doOpen(p.productId, p.name)} disabled={saving}>
                            Abrir 1
                          </button>
                          <button type="button" className="text-xs text-zinc-500 underline" onClick={() => removePack(p.productId)} disabled={saving}>
                            remover
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {setup.suggestions.loose.length > 0 && (
              <div className="space-y-3">
                <p className="text-sm text-zinc-600">
                  Sugestões pelos nomes — marque os que valem, confira a quantidade e clique em aplicar.
                </p>
                {setup.suggestions.loose.map((g) => (
                  <div key={g.looseId} className="rounded border p-3">
                    <p className="mb-2 text-sm font-semibold">→ {g.looseName}</p>
                    <ul className="space-y-1">
                      {g.candidates.map((c) => {
                        const v = loose[c.productId];
                        if (!v) return null;
                        return (
                          <li key={c.productId} className="flex flex-wrap items-center gap-2 text-sm">
                            <label className="flex flex-1 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={v.checked}
                                onChange={(e) => setLoose({ ...loose, [c.productId]: { ...v, checked: e.target.checked } })}
                              />
                              {c.name}
                            </label>
                            <span className="text-xs text-muted">vira</span>
                            <input
                              type="number"
                              min={1}
                              value={v.qty}
                              onChange={(e) => setLoose({ ...loose, [c.productId]: { ...v, qty: e.target.value } })}
                              className="w-20 rounded border px-2 py-1"
                            />
                            <span className="text-xs text-muted">soltos</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
                <button type="button" className="btn-brand" onClick={applyLoose} disabled={saving}>
                  Aplicar marcados
                </button>
              </div>
            )}

            <details className="text-sm">
              <summary className="cursor-pointer font-medium">Adicionar outro à mão</summary>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1 text-xs font-medium">
                  Fechado
                  <select value={manual.productId} onChange={(e) => setManual({ ...manual, productId: e.target.value })} className="rounded border px-2 py-2 text-sm font-normal">
                    <option value="">—</option>
                    {productOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium">
                  Vira
                  <input type="number" min={1} value={manual.qty} onChange={(e) => setManual({ ...manual, qty: e.target.value })} className="w-20 rounded border px-2 py-2 text-sm font-normal" />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium">
                  Solto
                  <select value={manual.childId} onChange={(e) => setManual({ ...manual, childId: e.target.value })} className="rounded border px-2 py-2 text-sm font-normal">
                    <option value="">—</option>
                    {productOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="btn-brand" onClick={addManual} disabled={saving}>
                  Adicionar
                </button>
              </div>
            </details>
          </section>

          {/* 2. Doses */}
          <section className="card space-y-4 p-5">
            <h2 className="section-title">Doses</h2>
            <p className="text-sm text-zinc-600">
              Cada dose desconta os ml da garrafa aberta. Abrir uma garrafa (no caixa ou aqui) tira 1 garrafa fechada do estoque
              e enche a aberta.
            </p>

            {setup.doses.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted">
                      <th className="py-2 pr-3 font-medium">Dose</th>
                      <th className="py-2 pr-3 font-medium">Sai de</th>
                      <th className="py-2 pr-3 text-right font-medium">Rende</th>
                      <th className="py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {setup.doses.map((d) => (
                      <tr key={d.doseId} className="border-t">
                        <td className="py-2 pr-3">{d.doseName}</td>
                        <td className="py-2 pr-3">
                          {d.ml} ml de {d.bottleName}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">
                          {d.volumeMl ? `${Math.floor(d.volumeMl / d.ml)} por garrafa` : "—"}
                        </td>
                        <td className="whitespace-nowrap py-2 text-right">
                          {d.bottleId && (
                            <button type="button" className="text-xs font-medium underline" onClick={() => doOpen(d.bottleId!, d.bottleName)} disabled={saving}>
                              Abrir garrafa
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {setup.suggestions.doses.length > 0 && (
              <div className="space-y-3">
                <p className="text-sm text-zinc-600">Ainda não ligadas — confira a garrafa e os ml e aplique.</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-muted">
                        <th className="py-2 pr-2" />
                        <th className="py-2 pr-3 font-medium">Dose</th>
                        <th className="py-2 pr-3 font-medium">ml da dose</th>
                        <th className="py-2 pr-3 font-medium">Garrafa</th>
                        <th className="py-2 font-medium">ml da garrafa</th>
                      </tr>
                    </thead>
                    <tbody>
                      {setup.suggestions.doses.map((s) => {
                        const v = doses[s.doseId];
                        if (!v) return null;
                        const set = (patch: Partial<typeof v>) => setDoses({ ...doses, [s.doseId]: { ...v, ...patch } });
                        return (
                          <tr key={s.doseId} className="border-t">
                            <td className="py-2 pr-2">
                              <input type="checkbox" checked={v.checked} onChange={(e) => set({ checked: e.target.checked })} />
                            </td>
                            <td className="py-2 pr-3">{s.doseName}</td>
                            <td className="py-2 pr-3">
                              <input type="number" min={1} value={v.ml} onChange={(e) => set({ ml: e.target.value })} className="w-20 rounded border px-2 py-1" />
                            </td>
                            <td className="py-2 pr-3">
                              <select
                                value={v.bottleId}
                                onChange={(e) => set({ bottleId: e.target.value, checked: e.target.value !== "" })}
                                className="max-w-[16rem] rounded border px-2 py-1"
                              >
                                <option value="">— escolher —</option>
                                {productOptions.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-2">
                              <input type="number" min={1} value={v.volumeMl} onChange={(e) => set({ volumeMl: e.target.value })} className="w-24 rounded border px-2 py-1" />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <button type="button" className="btn-brand" onClick={applyDoses} disabled={saving}>
                  Aplicar marcadas
                </button>
              </div>
            )}
          </section>

          {/* 2a. Garrafas que abrem (para copão/combo) */}
          <section className="card space-y-3 p-5">
            <h2 className="section-title">Garrafas que abrem em ml (copão e combo)</h2>
            <p className="text-sm text-zinc-600">
              Para o copão descontar ml da garrafa (gin, Old, Long One 2L, Baly 2L...), a garrafa precisa estar ligada aqui. Não
              precisa ter produto de dose. Depois ela aparece como <strong>&quot;NOME — ABERTA (ml)&quot;</strong> na tela de Copões e
              combos.
            </p>
            {setup.opened && setup.opened.some((o) => o.isBottle) && (
              <p className="text-sm text-zinc-500">
                Já ligadas:{" "}
                {setup.opened
                  .filter((o) => o.isBottle)
                  .map((o) => `${o.name.replace(/ — ABERTA \(ml\)$/, "")}${o.fullQty ? ` (${o.fullQty} ml)` : ""}`)
                  .join(" · ")}
              </p>
            )}
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs font-medium">
                Procurar garrafa
                <input
                  value={bottleQuery}
                  onChange={(e) => {
                    setBottleQuery(e.target.value);
                    setBottleId("");
                  }}
                  placeholder="ex.: gin qn, baly 2l, old"
                  className="rounded border px-2 py-2 text-sm font-normal"
                />
              </label>
              <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs font-medium">
                Garrafa
                <select
                  value={bottleId}
                  onChange={(e) => {
                    setBottleId(e.target.value);
                    const n = setup.products.find((p) => p.id === e.target.value)?.name ?? "";
                    const ml = n.match(/(\d+(?:[.,]\d+)?)\s*ml\b/i);
                    const l = n.match(/(\d+(?:[.,]\d+)?)\s*(?:l|lt|litro|litros)\b/i);
                    setBottleMl(ml ? ml[1] : l ? String(Math.round(Number(l[1].replace(",", ".")) * 1000)) : "1000");
                  }}
                  className="rounded border px-2 py-2 text-sm font-normal"
                >
                  <option value="">— escolher —</option>
                  {setup.products
                    .filter((p) => {
                      // Sem acento e letra dobrada vira uma: "baly" acha BALLY.
                      const n = (s: string) =>
                        s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/([a-z])\1/g, "$1");
                      const q = n(bottleQuery.trim());
                      return q.length >= 2 && !p.name.endsWith(" — ABERTA (ml)") && n(p.name).includes(q);
                    })
                    .slice(0, 40)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium">
                ml da garrafa
                <input
                  type="number"
                  min={1}
                  value={bottleMl}
                  onChange={(e) => setBottleMl(e.target.value)}
                  className="w-24 rounded border px-2 py-2 text-sm font-normal"
                />
              </label>
              <button type="button" className="btn-brand" onClick={addBottle} disabled={saving || !bottleId}>
                Ligar garrafa
              </button>
            </div>
          </section>

          {/* 2b. O que já está aberto hoje */}
          {setup.opened && setup.opened.length === 0 && (
            <section className="card space-y-2 p-5">
              <h2 className="section-title">Já tem aberto agora?</h2>
              <p className="text-sm text-zinc-600">
                Aqui você informa quanto já tem aberto (ex.: 10 cigarros soltos). Mas primeiro ligue, nos quadros acima, o
                maço/pacote/garrafa fechado ao produto solto ou à dose. Depois de ligar, ele aparece aqui.
              </p>
            </section>
          )}
          {setup.opened && setup.opened.length > 0 && (
            <section className="card space-y-3 p-5">
              <h2 className="section-title">Já tem aberto agora?</h2>
              <p className="text-sm text-zinc-600">
                Garrafa, maço ou palheiro que já estava aberto antes de começar a usar o &quot;Abrir&quot;: informe uma vez
                quanto tem (unidades soltas ou ml que sobram na garrafa — pode ser no olho: meia garrafa de 1 L = 500). Daí
                em diante o caixa desconta sozinho.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-zinc-500">
                      <th className="py-2 pr-3">Aberto</th>
                      <th className="py-2 pr-3 text-right">Sistema diz</th>
                      <th className="py-2 pr-3">Tem agora</th>
                      <th className="py-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {setup.opened.map((o) => {
                      const name = o.name.replace(/ — ABERTA \(ml\)$/, " (garrafa aberta)");
                      const unit = o.isBottle ? "ml" : "un";
                      return (
                        <tr key={o.productId} className="border-b last:border-0">
                          <td className="py-2 pr-3">{name}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">
                            {o.stock.toLocaleString("pt-BR")} {unit}
                          </td>
                          <td className="py-2 pr-3">
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={0}
                                inputMode="decimal"
                                className="w-28 rounded border px-2 py-2 text-sm"
                                aria-label={`Quanto tem aberto de ${name}`}
                                value={openedDraft[o.productId] ?? ""}
                                placeholder={o.isBottle && o.fullQty ? `até ${o.fullQty}` : "0"}
                                onChange={(e) => setOpenedDraft((d) => ({ ...d, [o.productId]: e.target.value }))}
                                onKeyDown={(e) => e.key === "Enter" && saveOpened(o.productId, name)}
                              />
                              <span className="text-zinc-500">{unit}</span>
                            </div>
                          </td>
                          <td className="py-2 text-right">
                            <button
                              type="button"
                              className="btn-secondary"
                              disabled={saving || openedDraft[o.productId] === undefined || openedDraft[o.productId] === ""}
                              onClick={() => saveOpened(o.productId, name)}
                            >
                              Salvar
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 3a. Rendimento dos maços */}
          {packReport && packReport.length > 0 && (
            <section className="card space-y-3 p-5">
              <h2 className="section-title">Os maços estão rendendo?</h2>
              <p className="text-sm text-zinc-600">
                Quando um maço novo é aberto, o sistema confere quantos soltos ainda deveriam ter sobrado do anterior.{" "}
                <strong>Sobrou</strong> = saíram soltos sem venda lançada neste produto (vendeu o maço ou outro cigarro no
                lugar, deu, perdeu). <strong>Faltou</strong> = vendeu mais soltos do que tinha (maço aberto sem apertar
                &quot;Abrir&quot;). Se o solto está parado no número da última abertura e quase não vende, é sinal de que
                os soltos estão sendo lançados em outro produto.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted">
                      <th className="py-2 pr-3 font-medium">Solto</th>
                      <th className="py-2 pr-3 text-right font-medium">Aberturas (30 dias)</th>
                      <th className="py-2 pr-3 text-right font-medium">Soltos vendidos</th>
                      <th className="py-2 pr-3 text-right font-medium">Diferença nas aberturas</th>
                      <th className="py-2 pr-3 text-right font-medium">Desde a última abertura</th>
                      <th className="py-2 text-right font-medium">Sistema diz agora</th>
                    </tr>
                  </thead>
                  <tbody>
                    {packReport.map((r) => {
                      const stuck = r.lastOpenedAt !== null && r.soldSinceLastOpen === 0 && r.looseStock >= r.unitsPerPack;
                      return (
                        <tr key={r.looseId} className="border-t align-top">
                          <td className="py-2 pr-3">
                            {r.looseName}
                            <span className="block text-xs text-zinc-500">
                              abre de: {r.packName} ({r.unitsPerPack} un) · {r.packStock.toLocaleString("pt-BR")} fechado(s)
                            </span>
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">{r.openings}</td>
                          <td className="py-2 pr-3 text-right tabular-nums">{r.sold.toLocaleString("pt-BR")}</td>
                          <td
                            className="py-2 pr-3 text-right font-medium tabular-nums"
                            style={{ color: Math.abs(r.diff) >= 1 ? "var(--danger, #d03b3b)" : undefined }}
                          >
                            {Math.abs(r.diff) < 1 ? "ok" : `${r.diff > 0 ? "sobrou" : "faltou"} ${Math.abs(r.diff).toLocaleString("pt-BR")}`}
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">
                            {r.lastOpenedAt ? (
                              <>
                                vendeu {r.soldSinceLastOpen.toLocaleString("pt-BR")}
                                <span className="block text-xs text-zinc-500">
                                  aberto em {new Date(r.lastOpenedAt).toLocaleDateString("pt-BR")}
                                </span>
                              </>
                            ) : (
                              <span className="text-zinc-400">nunca aberto pelo sistema</span>
                            )}
                          </td>
                          <td className="py-2 text-right tabular-nums">
                            {r.looseStock.toLocaleString("pt-BR")} un
                            {stuck && (
                              <span className="block text-xs text-amber-700">parado: confira se os soltos estão sendo lançados</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 3. Rendimento */}
          <section className="card space-y-3 p-5">
            <h2 className="section-title">As garrafas estão rendendo?</h2>
            <p className="text-sm text-zinc-600">
              Quando uma garrafa nova é aberta, o sistema confere quanto ainda deveria ter na anterior. Sobra = saiu mais bebida
              do que as doses lançadas (dose servida maior ou dose não lançada). Falta = vendeu mais doses do que cabem (dose
              menor ou garrafa aberta sem registrar).
            </p>
            {report && report.length === 0 && <p className="text-sm text-muted">Nenhuma garrafa de dose configurada ainda.</p>}
            {report && report.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted">
                      <th className="py-2 pr-3 font-medium">Garrafa</th>
                      <th className="py-2 pr-3 text-right font-medium">Aberturas</th>
                      <th className="py-2 pr-3 text-right font-medium">ml vendidos</th>
                      <th className="py-2 pr-3 text-right font-medium">Diferença</th>
                      <th className="py-2 text-right font-medium">Aberta agora</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.map((r) => (
                      <tr key={r.openProductId} className="border-t">
                        <td className="py-2 pr-3">{r.name}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{r.openings}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{r.soldMl.toLocaleString("pt-BR")} ml</td>
                        <td
                          className="py-2 pr-3 text-right font-medium tabular-nums"
                          style={{ color: Math.abs(r.diffMl) >= 1 ? "var(--danger, #d03b3b)" : undefined }}
                        >
                          {Math.abs(r.diffMl) < 1
                            ? "ok"
                            : `${r.diffMl > 0 ? "sobra" : "falta"} ${Math.abs(r.diffMl).toLocaleString("pt-BR")} ml`}
                        </td>
                        <td className="py-2 text-right tabular-nums">{r.currentMl.toLocaleString("pt-BR")} ml</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

    </div>
  );
}
