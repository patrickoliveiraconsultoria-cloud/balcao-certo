"use client";
import { ErrorState } from "@/components/ui/States";
import { createLoss, listLosses, listProducts, undoLoss, type LossReport } from "@/lib/api";
import { brl } from "@/lib/format";
import type { Product } from "@pata-beer/shared-types";
import { PackageX, Search, Undo2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const REASONS = ["Quebrou", "Furou / vazou", "Venceu", "Estragou", "Consumo da casa", "Outro"];

function today() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}
function firstOfMonth() {
  return `${today().slice(0, 7)}-01`;
}
function qtyText(n: number, unit: string) {
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${unit}`;
}

export default function LossesPage() {
  const [from, setFrom] = useState(firstOfMonth());
  const [to, setTo] = useState(today());
  const [report, setReport] = useState<LossReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [busyUndo, setBusyUndo] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    listLosses(from, to)
      .then((r) => alive && (setReport(r), setError(null)))
      .catch((err) => alive && setError(err instanceof Error ? err.message : "Erro ao carregar"));
    return () => {
      alive = false;
    };
  }, [from, to, reloadKey]);

  async function handleUndo(id: string, name: string) {
    if (!confirm(`Desfazer a avaria de "${name}"? A quantidade volta para o estoque.`)) return;
    setBusyUndo(id);
    try {
      await undoLoss(id);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível desfazer");
    } finally {
      setBusyUndo(null);
    }
  }

  return (
    <div className="page">
      <div>
        <h1 className="page-title">Avarias e perdas</h1>
        <p className="text-sm text-zinc-500">
          Quebrou, furou, venceu? Registre aqui: sai do estoque na hora, sem virar diferença no inventário, e o custo entra no DRE.
        </p>
      </div>

      <LossForm onSaved={() => setReloadKey((k) => k + 1)} />

      <section className="card space-y-4 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <h2 className="section-title flex-1">Registradas</h2>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-zinc-500">
              De
              <input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className="block w-full rounded border px-2 py-1.5 text-sm" />
            </label>
            <label className="text-xs text-zinc-500">
              Até
              <input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className="block w-full rounded border px-2 py-1.5 text-sm" />
            </label>
          </div>
        </div>

        {error && <ErrorState message={error} compact />}

        {report && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border p-3">
                <p className="text-xs text-zinc-500">Perdido no período (a custo)</p>
                <p className="text-xl font-semibold text-red-700">{brl(report.totalValue)}</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-xs text-zinc-500">Registros</p>
                <p className="text-xl font-semibold">{report.totalCount}</p>
              </div>
            </div>

            {report.byReason.length > 0 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Summary title="Por motivo" rows={report.byReason} />
                <Summary title="Produtos que mais perdem" rows={report.byProduct.slice(0, 8)} />
              </div>
            )}

            {report.items.length === 0 ? (
              <p className="py-4 text-center text-sm text-zinc-500">Nenhuma avaria registrada neste período.</p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {report.items.map((i) => (
                  <li key={i.id} className="flex items-start gap-3 p-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{i.productName}</p>
                      <p className="text-xs text-zinc-500">
                        {new Date(i.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                        {" · "}
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-700">{i.reason}</span>
                        {i.userName && ` · ${i.userName}`}
                        {i.terminalName && ` · no caixa ${i.terminalName}`}
                      </p>
                      {i.note && <p className="mt-0.5 text-xs italic text-zinc-500">{i.note}</p>}
                    </div>
                    <div className="text-right">
                      <p className="font-medium">{qtyText(i.quantity, i.unit)}</p>
                      <p className="text-xs text-red-700">{brl(i.value)}</p>
                    </div>
                    <button
                      type="button"
                      title="Desfazer (lançado por engano)"
                      disabled={busyUndo === i.id}
                      onClick={() => handleUndo(i.id, i.productName)}
                      className="mt-0.5 rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                    >
                      <Undo2 size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function Summary({ title, rows }: { title: string; rows: LossReport["byReason"] }) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</p>
      <ul className="space-y-1 text-sm">
        {rows.map((r) => (
          <li key={r.name} className="flex justify-between gap-2">
            <span className="truncate">
              {r.name} <span className="text-xs text-zinc-400">({r.count}x)</span>
            </span>
            <span className="whitespace-nowrap text-red-700">{brl(r.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Busca o produto (nome ou código de barras), quantidade e motivo. */
function LossForm({ onSaved }: { onSaved: () => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [product, setProduct] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState(REASONS[0]);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const qtyRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (product || query.trim().length < 2) return;
    let alive = true;
    const t = setTimeout(() => {
      listProducts(query.trim())
        .then((list) => {
          if (!alive) return;
          const usable = list.filter((p) => p.active && !p.isCombo);
          // Código de barras bipado: um resultado só → já escolhe.
          if (/^\d{6,}$/.test(query.trim()) && usable.length === 1) pick(usable[0]);
          else setResults(usable.slice(0, 12));
        })
        .catch(() => {});
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query, product]);

  function pick(p: Product) {
    setProduct(p);
    setResults([]);
    setDone(null);
    setTimeout(() => qtyRef.current?.select(), 50);
  }

  function clearProduct() {
    setProduct(null);
    setQuery("");
    setResults([]);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const qty = Number(quantity.replace(",", "."));
    if (!product) return setError("Escolha o produto.");
    if (!(qty > 0)) return setError("Informe a quantidade.");
    if (reason === "Outro" && !note.trim()) return setError("Conte o que aconteceu na observação.");
    setSaving(true);
    setError(null);
    try {
      const r = await createLoss({ productId: product.id, quantity: qty, reason, note: note.trim() || undefined });
      setDone(`Registrado: ${qtyText(qty, product.unit)} de ${r.productName} (${brl(r.value)}).`);
      clearProduct();
      setQuantity("1");
      setNote("");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível registrar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-4 p-4 sm:p-5">
      <h2 className="section-title flex items-center gap-2">
        <PackageX size={18} /> Registrar avaria
      </h2>

      <div>
        <label className="mb-1 block text-xs font-medium text-zinc-600">Produto</label>
        {product ? (
          <div className="flex items-center gap-3 rounded-lg border bg-zinc-50 p-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{product.name}</p>
              <p className="text-xs text-zinc-500">
                Estoque agora: {qtyText(product.stockQtyCached, product.unit)} · custo {brl(product.costLast)}
              </p>
            </div>
            <button type="button" onClick={clearProduct} className="rounded p-1 text-zinc-500 hover:bg-zinc-200" title="Trocar produto">
              <X size={18} />
            </button>
          </div>
        ) : (
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-3 text-zinc-400" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (e.target.value.trim().length < 2) setResults([]);
              }}
              placeholder="Nome ou código de barras"
              className="w-full rounded-lg border py-2.5 pl-9 pr-3"
              autoComplete="off"
            />
            {results.length > 0 && (
              <ul className="mt-1 max-h-72 divide-y overflow-y-auto rounded-lg border bg-white shadow-sm">
                {results.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => pick(p)} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm hover:bg-zinc-50">
                      <span>{p.name}</span>
                      <span className="whitespace-nowrap text-xs text-zinc-500">est. {qtyText(p.stockQtyCached, p.unit)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-[7rem_1fr] gap-3 sm:grid-cols-[9rem_1fr]">
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-600">Quantidade</label>
          <input
            ref={qtyRef}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            inputMode="decimal"
            className="w-full rounded-lg border px-3 py-2.5 text-lg"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-zinc-600">Observação {reason === "Outro" ? "*" : "(opcional)"}</label>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ex.: caiu da prateleira, fornecedor trocou..."
            className="w-full rounded-lg border px-3 py-2.5"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-zinc-600">Motivo</label>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className={`rounded-full border px-3 py-1.5 text-sm ${reason === r ? "border-black bg-black text-white" : "bg-white text-zinc-700"}`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}
      {done && <p className="text-sm text-green-700">{done}</p>}

      <button type="submit" disabled={saving} className="btn-brand w-full sm:w-auto">
        {saving ? "Registrando..." : "Registrar e tirar do estoque"}
      </button>
    </form>
  );
}
