"use client";

import type { Product } from "@pata-beer/shared-types";
import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { applyPacks, getCombo, listProducts, setCombo, type ComboDefinition } from "@/lib/api";
import { brl } from "@/lib/format";

type FixedDraft = { productId: string; quantity: string };
type OptionDraft = { productId: string; quantity: string; priceDelta: string };
type GroupDraft = { name: string; picks: string; options: OptionDraft[] };

function num(v: string) {
  return Number(String(v).replace(",", "."));
}

/** Sem acento, minúsculo e letra dobrada vira uma (baly acha BALLY). */
function norm(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/([a-z])\1/g, "$1");
}

const OPEN_SUFFIX = " — ABERTA (ml)";
const isOpen = (p: Product) => p.name.endsWith(OPEN_SUFFIX);
/** Garrafa/lata fechada que se vende (não é dose, copão, combo nem garrafa aberta). */
const isClosedItem = (p: Product) => p.active && !p.isCombo && !isOpen(p) && !/^(dose|cop[aã]o|combo)\b/i.test(p.name);

/** ml da garrafa pelo nome (900ML, 1L, 2L...); senão o padrão informado. */
function mlFromName(name: string, fallback: number) {
  const ml = name.match(/(\d+(?:[.,]\d+)?)\s*ml\b/i);
  if (ml) return Number(ml[1].replace(",", "."));
  const l = name.match(/(\d+(?:[.,]\d+)?)\s*(?:l|lt|litros?)\b/i);
  if (l) return Math.round(Number(l[1].replace(",", ".")) * 1000);
  return fallback;
}

/** "COPAO GIN QN" → "gin qn"; "COMBO OLD STAR + BALY" → "old star". */
function spiritOf(name: string) {
  return norm(name)
    .replace(/cop[aã]o|combo|\+|\bcom\b|\be\b/g, " ")
    .replace(/\bbal[l]?y\b.*$|\blong( one)?\b.*$|\benergetico\b.*$/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Valor de venda de 1 unidade (ou 1 ml da garrafa aberta). A garrafa aberta
 * não tem preço próprio: é o preço da garrafa fechada dividido pelos ml dela.
 */
function unitSale(p: Product, all: Product[]) {
  if (!isOpen(p)) return p.priceSale;
  const closed = all.find((x) => x.name + OPEN_SUFFIX === p.name);
  if (!closed) return 0;
  // ml da garrafa: pelo nome (2L, 900ML); senão pela relação de custo garrafa ÷ custo do ml (arredonda de 50 em 50).
  const ratio = closed.costLast > 0 && p.costLast > 0 ? Math.round(closed.costLast / p.costLast / 50) * 50 : 0;
  const volume = mlFromName(closed.name, ratio > 0 ? ratio : 1000);
  return closed.priceSale / volume;
}

/**
 * Acréscimo de trocar o padrão (1ª opção, ex.: 400 ml de Long One) por esta
 * (ex.: Red Bull lata): preço de venda da lata menos o valor de VENDA do que
 * deixa de ir (é a parte do preço do copão que o cliente não leva).
 */
function suggestDelta(option: OptionDraft, standard: OptionDraft, byId: Map<string, Product>, all: Product[]) {
  const p = byId.get(option.productId);
  const s = byId.get(standard.productId);
  if (!p || !s) return null;
  const sale = unitSale(p, all) * num(option.quantity);
  const back = unitSale(s, all) * num(standard.quantity);
  const delta = Math.round((sale - back) * 100) / 100;
  const sName = s.name.replace(OPEN_SUFFIX, "");
  const sQty = `${num(standard.quantity)} ${unitOf(s)}`;
  return {
    delta,
    text: `venda ${p.name} ${brl(sale)} − venda de ${sQty} ${sName} ${brl(back)} = ${brl(delta)}`,
  };
}

type Template = { fixed: FixedDraft[]; groups: GroupDraft[]; missing: string[] };

/** Monta o começo do copão/combo com o que existe no cadastro; a pessoa só confere e ajusta. */
function buildTemplate(kind: "copao" | "combo", combo: Product, products: Product[]): Template {
  const missing: string[] = [];
  const has = (p: Product, word: string) => norm(p.name).includes(norm(word));
  const opt = (p: Product, quantity: string): OptionDraft => ({ productId: p.id, quantity, priceDelta: "" });
  const spirit = spiritOf(combo.name);
  const gelos = products.filter((p) => isClosedItem(p) && /^gelo\b/i.test(p.name) && !/kg|cubo|unidades/i.test(p.name));
  const copo = products.find((p) => isClosedItem(p) && /^copo\b/i.test(p.name));
  const canudo = products.find((p) => isClosedItem(p) && /^canudo/i.test(p.name));
  const fixed: FixedDraft[] = [];
  const groups: GroupDraft[] = [];

  if (copo) fixed.push({ productId: copo.id, quantity: kind === "combo" ? "3" : "1" });
  else missing.push("copo (cadastre um produto COPO)");

  if (kind === "copao") {
    if (canudo) fixed.push({ productId: canudo.id, quantity: "1" });
    else missing.push("canudo (cadastre um produto CANUDO, se quiser baixar do estoque)");
    const spirits = spirit ? products.filter((p) => isOpen(p) && has(p, spirit)) : [];
    const closedNotLinked = spirit
      ? products.filter((p) => isClosedItem(p) && has(p, spirit) && !products.some((o) => o.name === p.name + OPEN_SUFFIX))
      : [];
    if (spirits.length === 1) fixed.push({ productId: spirits[0].id, quantity: "150" });
    else groups.push({ name: "Qual destilado", picks: "1", options: spirits.map((p) => opt(p, "150")) });
    if (closedNotLinked.length > 0) missing.push(`garrafas ainda não ligadas em ml: ${closedNotLinked.map((p) => p.name).join(", ")}`);
    groups.push({ name: "Sabor do gelo", picks: "1", options: gelos.map((p) => opt(p, "1")) });
    // Long One primeiro: é o padrão (o botão Calcular desconta o valor dele).
    const energy = products
      .filter((p) => isOpen(p) && (has(p, "long one") || (has(p, "baly") && /2\s*l/i.test(p.name))))
      .sort((a, b) => Number(has(b, "long one")) - Number(has(a, "long one")));
    groups.push({ name: "Energético", picks: "1", options: energy.map((p) => opt(p, "400")) });
  } else {
    const bottles = spirit ? products.filter((p) => isClosedItem(p) && has(p, spirit)) : [];
    if (bottles.length === 1) fixed.push({ productId: bottles[0].id, quantity: "1" });
    else groups.push({ name: "Qual destilado", picks: "1", options: bottles.map((p) => opt(p, "1")) });
    groups.push({ name: "Sabor do gelo", picks: "3", options: gelos.map((p) => opt(p, "1")) });
    const n = norm(combo.name);
    const long = products.find((p) => isClosedItem(p) && has(p, "long one") && /2\s*l/i.test(p.name));
    const balys = products.filter((p) => isClosedItem(p) && has(p, "baly") && /2\s*l/i.test(p.name));
    if (n.includes("long")) {
      if (long) fixed.push({ productId: long.id, quantity: "1" });
      else missing.push("Long One 2L");
    } else {
      groups.push({ name: "Sabor do Baly", picks: "1", options: balys.map((p) => opt(p, "1")) });
    }
  }
  return { fixed, groups, missing };
}

/** Produtos que parecem copão/combo pelo nome — pra achar rápido os que ainda não foram montados. */
const COMBO_NAME = /cop[aã]o|combo/i;

function unitOf(p: Product | undefined) {
  return p?.unit === "ml" ? "ml" : "un";
}

/**
 * Copões e combos: o que sai do estoque em cada venda. Itens fixos (copo, 400 ml
 * de Long One...) e escolhas que a atendente faz na hora (sabor do gelo,
 * qual energético...).
 */
export default function CombosPage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fixed, setFixed] = useState<FixedDraft[]>([]);
  const [groups, setGroups] = useState<GroupDraft[]>([]);
  const [loadingCombo, setLoadingCombo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copyFrom, setCopyFrom] = useState("");
  const [missing, setMissing] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    try {
      setProducts(await listProducts());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar produtos");
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const byId = useMemo(() => new Map((products ?? []).map((p) => [p.id, p])), [products]);
  const sorted = useMemo(() => [...(products ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [products]);

  const comboList = useMemo(() => {
    const q = norm(filter.trim());
    return sorted.filter((p) => {
      if (q) return norm(p.name).includes(q);
      return p.isCombo || (COMBO_NAME.test(p.name) && p.active);
    });
  }, [sorted, filter]);

  function toDraft(def: ComboDefinition) {
    setFixed(def.items.map((i) => ({ productId: i.componentProductId, quantity: String(i.quantity) })));
    setGroups(
      def.groups.map((g) => ({
        name: g.name,
        picks: String(g.picks),
        options: g.options.map((o) => ({
          productId: o.productId,
          quantity: String(o.quantity),
          priceDelta: o.priceDelta ? String(o.priceDelta) : "",
        })),
      })),
    );
  }

  async function select(id: string) {
    setSelectedId(id);
    setNotice(null);
    setError(null);
    setCopyFrom("");
    setMissing([]);
    setLoadingCombo(true);
    try {
      toDraft(await getCombo(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar a montagem");
    } finally {
      setLoadingCombo(false);
    }
  }

  async function copy() {
    if (!copyFrom) return;
    try {
      toDraft(await getCombo(copyFrom));
      setNotice(`Montagem copiada de ${byId.get(copyFrom)?.name}. Ajuste o que for diferente e clique em Salvar.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao copiar");
    }
  }

  function startAs(kind: "copao" | "combo") {
    if (!selected || !products) return;
    if ((fixed.length > 0 || groups.length > 0) && !window.confirm("Isso troca a montagem que está na tela (só vale depois de Salvar). Continuar?")) return;
    const t = buildTemplate(kind, selected, products);
    setFixed(t.fixed);
    setGroups(t.groups);
    setMissing(t.missing);
    setError(null);
    setNotice(
      `Começo de ${kind === "copao" ? "copão" : "combo"} montado com o que achei no cadastro. Confira as quantidades, tire o que não vai (lixeira) e clique em Salvar montagem.`,
    );
  }

  async function save() {
    if (!selectedId) return;
    setError(null);
    setNotice(null);
    const items = fixed
      .filter((f) => f.productId)
      .map((f) => ({ componentProductId: f.productId, quantity: num(f.quantity) }));
    const outGroups = groups.map((g) => ({
      name: g.name.trim(),
      picks: Math.round(num(g.picks)),
      options: g.options
        .filter((o) => o.productId)
        .map((o) => ({ productId: o.productId, quantity: num(o.quantity), priceDelta: o.priceDelta.trim() ? num(o.priceDelta) : 0 })),
    }));
    if (items.some((i) => !(i.quantity > 0))) return setError("Confira as quantidades dos itens fixos.");
    for (const g of outGroups) {
      if (!g.name) return setError("Dê um nome para cada escolha (ex.: Sabor do gelo).");
      if (!(g.picks > 0)) return setError(`"${g.name}": quantas escolhas? (ex.: 1 ou 3)`);
      if (g.options.length === 0) return setError(`"${g.name}": adicione as opções.`);
      if (g.options.some((o) => !(o.quantity > 0))) return setError(`"${g.name}": confira as quantidades.`);
      if (g.options.some((o) => !Number.isFinite(o.priceDelta))) return setError(`"${g.name}": confira o acréscimo/desconto.`);
    }
    setSaving(true);
    try {
      toDraft(await setCombo(selectedId, { items, groups: outGroups }));
      setNotice(`${byId.get(selectedId)?.name}: montagem salva. O caixa recebe em até 1 minuto.`);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar");
    } finally {
      setSaving(false);
    }
  }

  const selected = selectedId ? byId.get(selectedId) : undefined;
  const others = sorted.filter((p) => p.isCombo && p.id !== selectedId);

  return (
    <div className="page">
      <PageHeader
        title="Copões e combos"
        subtitle="Monte o que sai do estoque em cada venda: itens fixos e as escolhas que a atendente faz no caixa (sabor do gelo, energético...)."
      />
      {error && <ErrorState message={error} compact />}
      {notice && (
        <p className="card px-4 py-3 text-sm" role="status" style={{ borderColor: "var(--success)" }}>
          {notice}
        </p>
      )}

      {!products ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <section className="card space-y-2 p-4">
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Procurar produto (ex.: copão, combo)"
              className="w-full rounded border px-3 py-2 text-sm"
            />
            <p className="text-xs text-muted">
              {filter ? "Resultado da busca: qualquer produto pode virar combo." : "Copões e combos (pelo nome) e o que já está montado."}
            </p>
            <ul className="max-h-[65vh] space-y-1 overflow-auto">
              {comboList.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => select(p.id)}
                    className={`flex w-full items-center justify-between rounded px-3 py-2 text-left text-sm ${
                      p.id === selectedId ? "bg-zinc-900 text-white" : "hover:bg-zinc-100"
                    }`}
                  >
                    <span>{p.name}</span>
                    <span className={`text-xs ${p.isCombo ? "" : "text-amber-600"}`}>{p.isCombo ? "montado" : "falta montar"}</span>
                  </button>
                </li>
              ))}
              {comboList.length === 0 && <li className="text-sm text-muted">Nada encontrado.</li>}
            </ul>
          </section>

          <section className="card space-y-5 p-5">
            {!selected ? (
              <p className="text-sm text-muted">Escolha um copão ou combo na lista para montar.</p>
            ) : loadingCombo ? (
              <Skeleton className="h-40" />
            ) : (
              <>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="section-title">{selected.name}</h2>
                    <p className="text-sm text-muted">Preço de venda: {brl(selected.priceSale)}</p>
                  </div>
                  {others.length > 0 && (
                    <div className="flex items-center gap-2">
                      <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} className="rounded border px-2 py-2 text-sm">
                        <option value="">Copiar montagem de...</option>
                        {others.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <button type="button" className="btn-secondary" disabled={!copyFrom} onClick={copy}>
                        Copiar
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 rounded border border-dashed p-3">
                  <span className="text-sm font-medium">Começar pronto:</span>
                  <button type="button" className="btn-secondary" onClick={() => startAs("copao")}>
                    Começar como copão
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => startAs("combo")}>
                    Começar como combo
                  </button>
                  <span className="text-xs text-muted">
                    Copão: copo, canudo, destilado em ml, 1 gelo, energético em ml. Combo: 3 copos, garrafa fechada, 3 gelos, energético.
                  </span>
                </div>
                {missing.length > 0 && (
                  <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">
                    <p className="font-medium">Faltou no cadastro:</p>
                    <ul className="list-disc pl-5">
                      {missing.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <LinkBottles
                  products={sorted}
                  onLinked={async (names) => {
                    await refresh();
                    setNotice(`${names} ${names.includes(",") ? "ligadas" : "ligada"} em ml. Agora aparecem com "— ABERTA (ml)" nas opções.`);
                  }}
                  onError={setError}
                />

                {/* Itens fixos */}
                <div className="space-y-2">
                  <h3 className="font-semibold">Sempre vai</h3>
                  <p className="text-sm text-muted">
                    O que sai em todo {selected.name.toLowerCase().includes("copão") || selected.name.toLowerCase().includes("copao") ? "copão" : "combo"}, sem escolha. Ex.: 1 copo, 400 ml de Long One (garrafa aberta), 1 garrafa de Old.
                  </p>
                  {fixed.map((f, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2">
                      <QtyInput value={f.quantity} onChange={(v) => setFixed(fixed.map((x, j) => (j === i ? { ...x, quantity: v } : x)))} />
                      <span className="w-6 text-sm text-muted">{unitOf(byId.get(f.productId))}</span>
                      <ProductPicker
                        products={sorted}
                        value={f.productId}
                        exclude={selectedId}
                        onChange={(id) => setFixed(fixed.map((x, j) => (j === i ? { ...x, productId: id } : x)))}
                      />
                      <RemoveButton label="Tirar item" onClick={() => setFixed(fixed.filter((_, j) => j !== i))} />
                    </div>
                  ))}
                  <button type="button" className="btn-secondary" onClick={() => setFixed([...fixed, { productId: "", quantity: "1" }])}>
                    <Plus size={14} className="mr-1 inline" /> Item fixo
                  </button>
                </div>

                {/* Grupos de escolha */}
                <div className="space-y-3">
                  <h3 className="font-semibold">Escolhas na hora da venda</h3>
                  <p className="text-sm text-muted">
                    O caixa pergunta e a atendente escolhe. Ex.: &quot;Sabor do gelo&quot;, escolher 3 (pode repetir sabor);
                    &quot;Energético&quot;, escolher 1 entre Long One e Bally; &quot;Qual Old&quot;, escolher 1 entre maçã e tradicional (125 ml).
                  </p>
                  {groups.map((g, gi) => (
                    <GroupEditor
                      key={gi}
                      group={g}
                      products={sorted}
                      byId={byId}
                      exclude={selectedId}
                      onChange={(ng) => setGroups(groups.map((x, j) => (j === gi ? ng : x)))}
                      onRemove={() => setGroups(groups.filter((_, j) => j !== gi))}
                    />
                  ))}
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setGroups([...groups, { name: groups.length === 0 ? "Sabor do gelo" : "", picks: "1", options: [] }])}
                  >
                    <Plus size={14} className="mr-1 inline" /> Escolha
                  </button>
                </div>

                <div className="flex gap-2 border-t pt-4">
                  <button type="button" className="btn-brand" onClick={save} disabled={saving}>
                    {saving ? "Salvando..." : "Salvar montagem"}
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => select(selected.id)} disabled={saving}>
                    Desfazer alterações
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function GroupEditor({
  group,
  products,
  byId,
  exclude,
  onChange,
  onRemove,
}: {
  group: GroupDraft;
  products: Product[];
  byId: Map<string, Product>;
  exclude: string | null;
  onChange: (g: GroupDraft) => void;
  onRemove: () => void;
}) {
  const [bulk, setBulk] = useState("");
  const [calcInfo, setCalcInfo] = useState<Record<number, string>>({});
  // "Calcular" só faz sentido em troca de energético (lata no lugar do Long One/Baly), não no gelo.
  const canCalc = (o: OptionDraft, i: number) =>
    i > 0 &&
    !!o.productId &&
    !!group.options[0]?.productId &&
    unitOf(byId.get(o.productId)) !== "ml" &&
    (unitOf(byId.get(group.options[0].productId)) === "ml" || /energ|bal+y|long/i.test(group.name));
  const matches = useMemo(() => {
    const q = norm(bulk.trim());
    if (q.length < 2) return [];
    return products.filter((p) => p.active && p.id !== exclude && norm(p.name).includes(q) && !group.options.some((o) => o.productId === p.id));
  }, [bulk, products, exclude, group.options]);

  function addAll() {
    // Mesma quantidade da 1ª opção só se for da mesma unidade (400 ml de Long One ≠ 400 latas de Red Bull).
    const first = group.options[0];
    const firstUnit = first ? unitOf(byId.get(first.productId)) : null;
    const qtyFor = (p: Product) => (first && firstUnit === unitOf(p) ? first.quantity : unitOf(p) === "ml" ? "150" : "1");
    onChange({ ...group, options: [...group.options, ...matches.map((p) => ({ productId: p.id, quantity: qtyFor(p), priceDelta: "" }))] });
    setBulk("");
  }

  return (
    <div className="space-y-2 rounded border bg-zinc-50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={group.name}
          onChange={(e) => onChange({ ...group, name: e.target.value })}
          placeholder="Nome (ex.: Sabor do gelo)"
          className="min-w-48 flex-1 rounded border px-2 py-2 text-sm font-medium"
        />
        <label className="flex items-center gap-1 text-sm">
          escolher
          <input
            type="number"
            min={1}
            value={group.picks}
            onChange={(e) => onChange({ ...group, picks: e.target.value })}
            className="w-16 rounded border px-2 py-2 text-sm"
          />
        </label>
        <RemoveButton label="Tirar esta escolha" onClick={onRemove} />
      </div>
      <p className="text-xs text-muted">
        Opções: quanto sai do estoque a cada escolha e, se mudar o preço, o acréscimo (+) ou desconto (−). Ex.: Red Bull à
        parte = 1 un de Red Bull e <strong>+8</strong>. O botão <strong>Calcular</strong> faz a conta: preço de venda da lata menos o
        valor de venda do que deixa de ir (a 1ª opção da lista, ex.: 400 ml de Long One). Deixe o padrão sempre em 1º.
      </p>
      {group.options.map((o, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <QtyInput
            value={o.quantity}
            onChange={(v) => onChange({ ...group, options: group.options.map((x, j) => (j === i ? { ...x, quantity: v } : x)) })}
          />
          <span className="w-6 text-sm text-muted">{unitOf(byId.get(o.productId))}</span>
          <ProductPicker
            products={products}
            value={o.productId}
            exclude={exclude}
            onChange={(id) => {
              // Trocou ml por lata (ou o contrário)? A quantidade copiada da 1ª opção não serve.
              const before = unitOf(byId.get(o.productId || group.options[0]?.productId));
              const after = unitOf(byId.get(id));
              const quantity = before === after ? o.quantity : after === "ml" ? "150" : "1";
              onChange({ ...group, options: group.options.map((x, j) => (j === i ? { ...x, productId: id, quantity } : x)) });
            }}
          />
          <label className="flex items-center gap-1 text-xs text-muted" title="Muda o preço quando esta opção é escolhida">
            preço +/− R$
            <input
              type="number"
              step="0.01"
              inputMode="decimal"
              value={o.priceDelta}
              placeholder="0"
              onChange={(e) =>
                onChange({ ...group, options: group.options.map((x, j) => (j === i ? { ...x, priceDelta: e.target.value } : x)) })
              }
              className="w-20 rounded border px-2 py-2 text-sm"
              aria-label="Acréscimo ou desconto no preço"
            />
          </label>
          {canCalc(o, i) && (
            <button
              type="button"
              className="btn-secondary"
              title={`Preço de venda desta opção menos o valor de venda de ${byId.get(group.options[0].productId)?.name ?? "a 1ª opção"} que deixa de ir`}
              onClick={() => {
                const r = suggestDelta(o, group.options[0], byId, products);
                if (!r) return;
                onChange({ ...group, options: group.options.map((x, j) => (j === i ? { ...x, priceDelta: String(r.delta) } : x)) });
                setCalcInfo((c) => ({ ...c, [i]: r.text }));
              }}
            >
              Calcular
            </button>
          )}
          {calcInfo[i] && <span className="basis-full pl-28 text-xs text-muted">{calcInfo[i]}</span>}
          <RemoveButton label="Tirar opção" onClick={() => onChange({ ...group, options: group.options.filter((_, j) => j !== i) })} />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-secondary"
          onClick={() =>
            onChange({ ...group, options: [...group.options, { productId: "", quantity: group.options[0]?.quantity ?? "1", priceDelta: "" }] })
          }
        >
          <Plus size={14} className="mr-1 inline" /> Opção
        </button>
        {group.options.some((o, i) => canCalc(o, i)) && (
          <button
            type="button"
            className="btn-secondary"
            title="Para cada lata da lista: preço de venda menos o valor de venda da 1ª opção (ex.: 400 ml de Long One)"
            onClick={() => {
              const info: Record<number, string> = {};
              const options = group.options.map((x, j) => {
                if (!canCalc(x, j)) return x;
                const r = suggestDelta(x, group.options[0], byId, products);
                if (!r) return x;
                info[j] = r.text;
                return { ...x, priceDelta: String(r.delta) };
              });
              onChange({ ...group, options });
              setCalcInfo(info);
            }}
          >
            Calcular todos os acréscimos
          </button>
        )}
        <span className="text-xs text-muted">ou adicione vários de uma vez:</span>
        <input
          value={bulk}
          onChange={(e) => setBulk(e.target.value)}
          placeholder='palavra do nome, ex.: "gelo"'
          className="w-48 rounded border px-2 py-2 text-sm"
        />
        <button type="button" className="btn-secondary" disabled={matches.length === 0} onClick={addAll}>
          Adicionar {matches.length > 0 ? `${matches.length} produto(s)` : ""}
        </button>
      </div>
      {matches.length > 0 && (
        <p className="text-xs text-muted">
          Vai adicionar: {matches.slice(0, 12).map((p) => p.name).join(", ")}
          {matches.length > 12 ? ` e mais ${matches.length - 12}` : ""}
        </p>
      )}
    </div>
  );
}

/** Garrafa que ainda não abre em ml (não tem "— ABERTA (ml)"): liga aqui mesmo, uma ou várias de uma vez. */
function LinkBottles({
  products,
  onLinked,
  onError,
}: {
  products: Product[];
  onLinked: (names: string) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [word, setWord] = useState("");
  const [ml, setMl] = useState("1000");
  const [busy, setBusy] = useState(false);
  const notLinked = useMemo(() => {
    const q = norm(word.trim());
    if (q.length < 2) return [];
    const openNames = new Set(products.filter(isOpen).map((p) => p.name));
    return products.filter((p) => isClosedItem(p) && p.unit !== "ml" && norm(p.name).includes(q) && !openNames.has(p.name + OPEN_SUFFIX));
  }, [products, word]);

  async function link() {
    const fallback = num(ml);
    if (!(fallback > 0)) return onError("Informe quantos ml tem a garrafa.");
    setBusy(true);
    try {
      await applyPacks({ bottles: notLinked.map((p) => ({ bottleId: p.id, volumeMl: mlFromName(p.name, fallback) })) });
      const names = notLinked.map((p) => p.name).join(", ");
      setWord("");
      await onLinked(names);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Não foi possível ligar a garrafa");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="rounded border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Não acha a garrafa em ml (ex.: GIN QN MELANCIA — ABERTA)? Ligue aqui</summary>
      <p className="mt-2 text-xs text-muted">
        Para sair em ml no copão, a garrafa precisa estar ligada. Digite parte do nome: liga todas que ainda não estão. Não precisa ter
        garrafa aberta agora: quando vender, o caixa pergunta se abriu uma.
      </p>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <input value={word} onChange={(e) => setWord(e.target.value)} placeholder="ex.: gin qn, baly 2l" className="w-48 rounded border px-2 py-2" />
        <label className="flex items-center gap-1 text-xs">
          ml de cada (se o nome não diz)
          <input type="number" min={1} value={ml} onChange={(e) => setMl(e.target.value)} className="w-20 rounded border px-2 py-2 text-sm" />
        </label>
        <button type="button" className="btn-brand" disabled={busy || notLinked.length === 0} onClick={link}>
          {busy ? "Ligando..." : `Ligar ${notLinked.length || ""} garrafa(s)`}
        </button>
      </div>
      {word.trim().length >= 2 && (
        <p className="mt-2 text-xs text-muted">
          {notLinked.length === 0
            ? "Nenhuma garrafa por ligar com esse nome (as que já estão ligadas aparecem com — ABERTA (ml))."
            : `Vai ligar: ${notLinked.map((p) => `${p.name} (${mlFromName(p.name, num(ml) || 1000)} ml)`).join(", ")}`}
        </p>
      )}
    </details>
  );
}

function QtyInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="number"
      min={0}
      step="any"
      inputMode="decimal"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-20 rounded border px-2 py-2 text-sm"
      aria-label="Quantidade"
    />
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="p-1 text-zinc-400 hover:text-red-600" aria-label={label} title={label}>
      <Trash2 size={16} />
    </button>
  );
}

/** Escolher produto digitando parte do nome (a lista inteira é grande demais pra um select). */
function ProductPicker({
  products,
  value,
  exclude,
  onChange,
}: {
  products: Product[];
  value: string;
  exclude: string | null;
  onChange: (id: string) => void;
}) {
  const current = products.find((p) => p.id === value);
  const [text, setText] = useState(current?.name ?? "");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setText(current?.name ?? "");
  }, [current?.name]);

  const list = useMemo(() => {
    const q = norm(text.trim());
    if (!open) return [];
    return products.filter((p) => p.id !== exclude && (!q || norm(p.name).includes(q))).slice(0, 30);
  }, [products, text, open, exclude]);

  return (
    <div className="relative min-w-56 flex-1">
      <input
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Digite o nome do produto..."
        className={`w-full rounded border px-2 py-2 text-sm ${value ? "" : "border-amber-400"}`}
      />
      {list.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded border bg-white shadow">
          {list.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(p.id);
                  setText(p.name);
                  setOpen(false);
                }}
                className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-zinc-100"
              >
                <span>{p.name}</span>
                <span className="text-xs text-muted">{p.unit === "ml" ? "ml" : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
