"use client";
import { ErrorState } from "@/components/ui/States";
import { brl } from "@/lib/format";
import { updateProduct } from "@/lib/api";
import { getIncompleteProducts, type IncompleteProducts } from "@/lib/dashboard";
import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Item = IncompleteProducts["items"][number];
type Filter = "all" | "price" | "cost" | "barcode";

const FILTER_LABEL: Record<Filter, string> = {
  all: "Todos",
  price: "Sem preço de venda",
  cost: "Sem preço de compra",
  barcode: "Sem código de barras",
};

const toNumber = (v: string) => Number(v.replace(/\./g, "").replace(",", ".")) || 0;

/**
 * Completar cadastros: só os produtos com pendência (preço, custo, código de
 * barras), editáveis ali mesmo. O código de barras aceita o leitor: bipou,
 * salva e pula para o próximo produto.
 */
export default function IncompleteProductsPage() {
  const [data, setData] = useState<IncompleteProducts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [done, setDone] = useState<Set<string>>(new Set());
  const barcodeRefs = useRef(new Map<string, HTMLInputElement>());

  const load = useCallback(() => {
    getIncompleteProducts(5000)
      .then((d) => {
        setData(d);
        setDone(new Set());
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar"));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.items ?? []).filter(
      (p) => (filter === "all" || p.missing.includes(filter)) && (!q || p.name.toLowerCase().includes(q) || (p.categoryName ?? "").toLowerCase().includes(q)),
    );
  }, [data, filter, search]);

  const focusNextBarcode = (fromId: string) => {
    const list = items.filter((p) => p.missing.includes("barcode") && !done.has(p.id));
    const i = list.findIndex((p) => p.id === fromId);
    const next = list.slice(i + 1).find((p) => p.id !== fromId) ?? null;
    if (next) setTimeout(() => barcodeRefs.current.get(next.id)?.focus(), 50);
  };

  const counts = data?.totals;
  const pending = (data?.items.length ?? 0) - done.size;

  return (
    <div className="page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title">Completar cadastros</h1>
        <Link href="/products" className="text-sm text-blue-700 hover:underline">
          Ir para Produtos
        </Link>
      </div>
      <p className="text-sm text-zinc-500">
        Só os produtos que estão com alguma informação faltando. Preencha na própria linha e clique em <strong>Salvar</strong>. No
        código de barras dá para usar o leitor: bipou, salva sozinho e pula para o próximo.
      </p>

      {error && <ErrorState message={error} compact />}

      {counts && (
        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(FILTER_LABEL) as Filter[]).map((f) => {
            const n = f === "all" ? counts.products : f === "price" ? counts.noPrice : f === "cost" ? counts.noCost : counts.noBarcode;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded px-3 py-1.5 text-sm ${filter === f ? "btn-brand" : "border hover:bg-zinc-50"}`}
              >
                {FILTER_LABEL[f]} ({n})
              </button>
            );
          })}
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar pelo nome ou categoria..."
            className="min-w-56 flex-1 rounded border px-3 py-1.5 text-sm"
          />
        </div>
      )}

      {data && (
        <p className="text-sm text-zinc-600">
          {pending > 0 ? (
            <>
              Faltam <strong>{pending}</strong> produto(s).
            </>
          ) : (
            <span className="font-medium text-green-700">Tudo completo!</span>
          )}
          {done.size > 0 && (
            <>
              {" "}
              {done.size} completado(s) agora.{" "}
              <button type="button" onClick={load} className="text-blue-700 hover:underline">
                tirar os completos da lista
              </button>
            </>
          )}
        </p>
      )}

      {data && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-zinc-50 text-left">
                <th className="px-3 py-2">Produto</th>
                <th className="px-3 py-2">Preço de venda</th>
                <th className="px-3 py-2">Preço de compra</th>
                <th className="px-3 py-2">Código de barras</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <Row
                  key={p.id}
                  item={p}
                  done={done.has(p.id)}
                  barcodeRef={(el) => {
                    if (el) barcodeRefs.current.set(p.id, el);
                    else barcodeRefs.current.delete(p.id);
                  }}
                  onSaved={(viaBarcode) => {
                    setDone((prev) => new Set(prev).add(p.id));
                    if (viaBarcode) focusNextBarcode(p.id);
                  }}
                />
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-zinc-400">
                    Nenhum produto com pendência {filter !== "all" || search ? "nesse filtro" : ""}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Row({
  item,
  done,
  barcodeRef,
  onSaved,
}: {
  item: Item;
  done: boolean;
  barcodeRef: (el: HTMLInputElement | null) => void;
  onSaved: (viaBarcode: boolean) => void;
}) {
  const [left, setLeft] = useState(item.missing);
  const needPrice = left.includes("price");
  const needCost = left.includes("cost");
  const needBarcode = left.includes("barcode");
  const [savedPrice, setSavedPrice] = useState(item.priceSale);
  const [savedCost, setSavedCost] = useState(item.costLast);
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [barcode, setBarcode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(opts: { noBarcode?: boolean; viaBarcode?: boolean } = {}) {
    const patch: Parameters<typeof updateProduct>[1] = {};
    if (needPrice && price.trim()) {
      if (!(toNumber(price) > 0)) return setError("Preço de venda inválido.");
      patch.priceSale = toNumber(price);
    }
    if (needCost && cost.trim()) {
      if (!(toNumber(cost) > 0)) return setError("Preço de compra inválido.");
      patch.costLast = toNumber(cost);
    }
    if (needBarcode && opts.noBarcode) patch.noBarcode = true;
    else if (needBarcode && barcode.trim()) patch.barcodes = [barcode.trim()];
    if (Object.keys(patch).length === 0) return setError("Preencha o que falta.");
    setBusy(true);
    setError(null);
    try {
      await updateProduct(item.id, patch);
      const nowLeft = left.filter(
        (m) => !((m === "price" && patch.priceSale) || (m === "cost" && patch.costLast) || (m === "barcode" && (patch.noBarcode || patch.barcodes))),
      );
      if (patch.priceSale) setSavedPrice(patch.priceSale);
      if (patch.costLast) setSavedCost(patch.costLast);
      setLeft(nowLeft);
      if (nowLeft.length === 0) onSaved(!!opts.viaBarcode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar");
    } finally {
      setBusy(false);
    }
  }

  const onEnter = (viaBarcode: boolean) => (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void save({ viaBarcode });
    }
  };

  if (done) {
    return (
      <tr className="border-b bg-green-50/60 last:border-0">
        <td className="px-3 py-2 font-medium">{item.name}</td>
        <td colSpan={4} className="px-3 py-2 text-green-700">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 size={15} /> Salvo
          </span>
        </td>
      </tr>
    );
  }

  const input = "w-full min-w-28 rounded border px-2 py-1.5 text-sm";
  return (
    <tr className="border-b align-top last:border-0">
      <td className="px-3 py-2">
        <span className="font-medium">{item.name}</span>
        {item.categoryName && <span className="block text-xs text-zinc-500">{item.categoryName}</span>}
        {error && <span className="block text-xs text-red-700">{error}</span>}
      </td>
      <td className="px-3 py-2">
        {needPrice ? (
          <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} onKeyDown={onEnter(false)} placeholder="0,00" className={input} />
        ) : (
          <span className="text-zinc-500">{brl(savedPrice)}</span>
        )}
      </td>
      <td className="px-3 py-2">
        {needCost ? (
          <input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} onKeyDown={onEnter(false)} placeholder="0,00" className={input} />
        ) : (
          <span className="text-zinc-500">{savedCost > 0 ? brl(savedCost) : "—"}</span>
        )}
      </td>
      <td className="px-3 py-2">
        {needBarcode ? (
          <div className="space-y-1">
            <input
              ref={barcodeRef}
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              onKeyDown={onEnter(true)}
              placeholder="Bipe ou digite"
              className={input}
            />
            <button
              type="button"
              onClick={() => save({ noBarcode: true })}
              disabled={busy}
              className="text-xs text-zinc-500 hover:underline"
              title="Produto sem código de barras de verdade (dose, gelo, porção...)"
            >
              não tem código
            </button>
          </div>
        ) : (
          <span className="text-zinc-500">ok</span>
        )}
      </td>
      <td className="px-3 py-2 text-right">
        <button type="button" onClick={() => save()} disabled={busy} className="btn-brand btn-sm">
          {busy ? "Salvando..." : "Salvar"}
        </button>
      </td>
    </tr>
  );
}
