"use client";

import type { InventoryAdjustment, InventoryCount, InventoryCountItem, Product, StockAdjustmentResult } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import {
  adjustStock,
  finishInventoryCount,
  getInventoryCount,
  listInventoryCounts,
  listProducts,
  setCountedItem,
  startInventoryCount,
  zeroAllStock,
  zeroNegativeStock,
} from "@/lib/api";

type ActiveCount = InventoryCount & { items: InventoryCountItem[] };

export default function InventoryPage() {
  const [counts, setCounts] = useState<(InventoryCount & { itemCount: number })[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [active, setActive] = useState<ActiveCount | null>(null);
  const [viewing, setViewing] = useState<ActiveCount | null>(null);
  const [adjustments, setAdjustments] = useState<InventoryAdjustment[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [productId, setProductId] = useState("");
  const [countedQty, setCountedQty] = useState("");

  const [adjustProductId, setAdjustProductId] = useState("");
  const [adjustNewQty, setAdjustNewQty] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjusting, setAdjusting] = useState(false);
  const [adjustResult, setAdjustResult] = useState<StockAdjustmentResult | null>(null);
  const [zeroing, setZeroing] = useState<"negative" | "all" | null>(null);
  const [zeroResult, setZeroResult] = useState<StockAdjustmentResult[] | null>(null);

  async function refresh() {
    try {
      setCounts(await listInventoryCounts());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar contagens");
    }
  }

  useEffect(() => {
    refresh();
    listProducts().then(setProducts).catch(() => {});
  }, []);

  async function handleStart() {
    try {
      setActive(await startInventoryCount());
      setAdjustments(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao iniciar contagem");
    }
  }

  async function handleResume(id: string) {
    try {
      setActive(await getInventoryCount(id));
      setAdjustments(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao abrir contagem");
    }
  }

  async function handleAddItem() {
    if (!active || !productId || !countedQty) return;
    try {
      setActive(await setCountedItem(active.id, { productId, countedQty: Number(countedQty) }));
      setProductId("");
      setCountedQty("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao lançar contagem");
    }
  }

  async function handleFinish() {
    if (!active) return;
    if (!confirm(`Finalizar contagem com ${active.items.length} item(ns)? Isso ajusta o estoque.`)) return;
    try {
      const result = await finishInventoryCount(active.id);
      setAdjustments(result.adjustments);
      setActive(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao finalizar contagem");
    }
  }

  function productName(id: string) {
    return products.find((p) => p.id === id)?.name ?? id;
  }

  async function refreshProducts() {
    try {
      setProducts(await listProducts());
    } catch {
      // mantém a lista anterior se a atualização falhar
    }
  }

  async function handleAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustProductId || !adjustReason.trim()) return;
    setAdjusting(true);
    setError(null);
    try {
      const result = await adjustStock(adjustProductId, { newQty: Number(adjustNewQty), reason: adjustReason.trim() });
      setAdjustResult(result);
      setAdjustProductId("");
      setAdjustNewQty("");
      setAdjustReason("");
      await refreshProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao ajustar estoque");
    } finally {
      setAdjusting(false);
    }
  }

  async function handleZeroNegative() {
    if (!confirm("Zerar o estoque de todo produto com saldo negativo? Fica registrado no histórico, com o motivo.")) return;
    setZeroing("negative");
    setError(null);
    try {
      setZeroResult(await zeroNegativeStock());
      await refreshProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao zerar estoque negativo");
    } finally {
      setZeroing(null);
    }
  }

  async function handleZeroAll() {
    const typed = prompt('Essa ação zera o estoque de TODOS os produtos. Digite "ZERAR" para confirmar:');
    if (typed !== "ZERAR") return;
    setZeroing("all");
    setError(null);
    try {
      setZeroResult(await zeroAllStock());
      await refreshProducts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao zerar todo o estoque");
    } finally {
      setZeroing(null);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6 md:p-8">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl">Contagem de estoque</h1>
        {!active && (
          <button onClick={handleStart} className="btn-brand">
            Nova contagem
          </button>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Ajuste pontual de estoque</h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleZeroNegative}
              disabled={zeroing !== null}
              className="rounded border px-3 py-1.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              {zeroing === "negative" ? "Zerando..." : "Zerar estoque negativo"}
            </button>
            <button
              type="button"
              onClick={handleZeroAll}
              disabled={zeroing !== null}
              className="rounded border px-3 py-1.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              {zeroing === "all" ? "Zerando..." : "Zerar todo o estoque"}
            </button>
          </div>
        </div>
        <p className="text-sm text-zinc-500">
          Corrige um produto só, sem precisar de uma contagem inteira — o motivo fica registrado no histórico.
        </p>
        <form onSubmit={handleAdjust} className="flex flex-wrap items-end gap-2">
          <select
            value={adjustProductId}
            onChange={(e) => setAdjustProductId(e.target.value)}
            className="min-w-[220px] flex-1 rounded border px-3 py-2 text-sm"
            required
          >
            <option value="">Selecione o produto...</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} (atual: {p.stockQtyCached})
              </option>
            ))}
          </select>
          <input
            type="number"
            step="0.001"
            placeholder="Nova quantidade"
            value={adjustNewQty}
            onChange={(e) => setAdjustNewQty(e.target.value)}
            className="w-36 rounded border px-3 py-2 text-sm"
            required
          />
          <input
            placeholder="Motivo (ex: quebra, erro de lançamento)"
            value={adjustReason}
            onChange={(e) => setAdjustReason(e.target.value)}
            className="min-w-[220px] flex-1 rounded border px-3 py-2 text-sm"
            required
          />
          <button type="submit" disabled={adjusting} className="btn-brand">
            {adjusting ? "Salvando..." : "Ajustar"}
          </button>
        </form>
        {adjustResult && (
          <p className="text-sm text-zinc-600">
            {adjustResult.productName}: {adjustResult.previousQty} → {adjustResult.newQty} (
            {adjustResult.delta > 0 ? "+" : ""}
            {adjustResult.delta})
          </p>
        )}
        {zeroResult && (
          <p className="text-sm text-zinc-600">{zeroResult.length} produto(s) zerado(s).</p>
        )}
      </motion.div>

      {adjustments && (
        <motion.div className="card space-y-2 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
          <h2 className="font-medium">Contagem finalizada</h2>
          {adjustments.length === 0 ? (
            <p className="text-sm text-zinc-500">Nenhuma diferença encontrada — estoque já estava correto.</p>
          ) : (
            <div className="overflow-hidden rounded-lg border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-zinc-50 text-left">
                    <th className="px-3 py-2">Produto</th>
                    <th className="px-3 py-2">Sistema</th>
                    <th className="px-3 py-2">Contado</th>
                    <th className="px-3 py-2">Ajuste</th>
                  </tr>
                </thead>
                <tbody>
                  {adjustments.map((a) => (
                    <tr key={a.productId} className="border-b last:border-0">
                      <td className="px-3 py-2">{a.productName}</td>
                      <td className="px-3 py-2 text-zinc-500">{a.systemQty}</td>
                      <td className="px-3 py-2">{a.countedQty}</td>
                      <td className={`px-3 py-2 font-medium ${a.delta > 0 ? "text-green-700" : "text-red-600"}`}>
                        {a.delta > 0 ? "+" : ""}
                        {a.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button onClick={() => setAdjustments(null)} className="rounded border px-3 py-1.5 text-sm">
            Ok
          </button>
        </motion.div>
      )}

      {active && (
        <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
          <h2 className="font-medium">Contagem em andamento</h2>
          <div className="flex gap-2">
            <select value={productId} onChange={(e) => setProductId(e.target.value)} className="flex-1 rounded border px-3 py-2 text-sm">
              <option value="">Selecione o produto...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (sistema: {p.stockQtyCached})
                </option>
              ))}
            </select>
            <input
              type="number"
              step="0.001"
              placeholder="Qtd contada"
              value={countedQty}
              onChange={(e) => setCountedQty(e.target.value)}
              className="w-32 rounded border px-3 py-2 text-sm"
            />
            <button type="button" onClick={handleAddItem} className="rounded border px-3 py-2 text-sm hover:bg-zinc-50">
              Lançar
            </button>
          </div>

          <div className="overflow-hidden rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-zinc-50 text-left">
                  <th className="px-3 py-2">Produto</th>
                  <th className="px-3 py-2">Sistema (no momento)</th>
                  <th className="px-3 py-2">Contado</th>
                  <th className="px-3 py-2">Diferença</th>
                </tr>
              </thead>
              <tbody>
                {active.items.map((item) => {
                  const delta = item.countedQty - item.systemQtySnapshot;
                  return (
                    <tr key={item.id} className="border-b last:border-0">
                      <td className="px-3 py-2">{item.productName ?? productName(item.productId)}</td>
                      <td className="px-3 py-2 text-zinc-500">{item.systemQtySnapshot}</td>
                      <td className="px-3 py-2">{item.countedQty}</td>
                      <td className={`px-3 py-2 font-medium ${delta === 0 ? "text-zinc-400" : delta > 0 ? "text-green-700" : "text-red-600"}`}>
                        {delta > 0 ? "+" : ""}
                        {delta}
                      </td>
                    </tr>
                  );
                })}
                {active.items.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-center text-zinc-400">
                      Nenhum item lançado ainda.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex gap-2">
            <button onClick={handleFinish} disabled={active.items.length === 0} className="btn-brand">
              Finalizar contagem
            </button>
            <button onClick={() => setActive(null)} className="rounded border px-3 py-2">
              Continuar depois
            </button>
          </div>
        </motion.div>
      )}

      <div className="card overflow-hidden p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Início</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Itens</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {counts.map((c) => (
              <tr key={c.id} className="border-b last:border-0">
                <td className="px-3 py-2">{new Date(c.startedAt).toLocaleString("pt-BR")}</td>
                <td className="px-3 py-2">{c.status === "open" ? "Em andamento" : c.status === "finished" ? "Finalizada" : "Cancelada"}</td>
                <td className="px-3 py-2 text-zinc-500">{c.itemCount}</td>
                <td className="px-3 py-2">
                  {c.status === "open" ? (
                    <button onClick={() => handleResume(c.id)} className="text-xs text-blue-700 hover:underline">
                      continuar
                    </button>
                  ) : (
                    <button onClick={() => getInventoryCount(c.id).then(setViewing)} className="text-xs text-zinc-500 hover:underline">
                      ver
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {counts.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-zinc-400">
                  Nenhuma contagem registrada ainda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {viewing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setViewing(null)}>
          <motion.div
            className="card w-full max-w-lg space-y-3 p-5"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-medium">Contagem de {new Date(viewing.startedAt).toLocaleDateString("pt-BR")}</h2>
            <div className="max-h-80 overflow-y-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-zinc-50 text-left">
                    <th className="px-3 py-2">Produto</th>
                    <th className="px-3 py-2">Sistema</th>
                    <th className="px-3 py-2">Contado</th>
                  </tr>
                </thead>
                <tbody>
                  {viewing.items.map((item) => (
                    <tr key={item.id} className="border-b last:border-0">
                      <td className="px-3 py-2">{item.productName}</td>
                      <td className="px-3 py-2 text-zinc-500">{item.systemQtySnapshot}</td>
                      <td className="px-3 py-2">{item.countedQty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="button" onClick={() => setViewing(null)} className="w-full rounded border px-3 py-2">
              Fechar
            </button>
          </motion.div>
        </div>
      )}
    </div>
  );
}
