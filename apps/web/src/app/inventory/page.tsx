"use client";
import { ErrorState } from "@/components/ui/States";

import type { InventoryAdjustment, InventoryCount, InventoryCountItem, Product, StockAdjustmentResult } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { ScanBarcode } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BarcodeScanner } from "@/components/BarcodeScanner";
import {
  adjustStock,
  findProductByBarcode,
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

/** Minúsculas e sem acento, para a busca achar "agua" em "ÁGUA". */
function normalize(text: string) {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export default function InventoryPage() {
  const [counts, setCounts] = useState<(InventoryCount & { itemCount: number })[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [active, setActive] = useState<ActiveCount | null>(null);
  const [viewing, setViewing] = useState<ActiveCount | null>(null);
  const [adjustments, setAdjustments] = useState<InventoryAdjustment[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [productId, setProductId] = useState("");
  const [countedQty, setCountedQty] = useState("");
  const [search, setSearch] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const qtyRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    const term = normalize(search.trim());
    if (term.length < 2 || /^\d{6,}$/.test(term)) return [];
    const words = term.split(/\s+/);
    return products.filter((p) => {
      const name = normalize(p.name);
      return words.every((w) => name.includes(w));
    }).slice(0, 8);
  }, [search, products]);
  const alreadyCounted = active?.items.find((i) => i.productId === productId)?.countedQty;

  function selectProduct(id: string) {
    setProductId(id);
    setSearch("");
    setScanMessage(null);
    setCountedQty("");
    setTimeout(() => qtyRef.current?.focus(), 50);
  }

  function clearSelection() {
    setProductId("");
    setCountedQty("");
  }

  const handleBarcode = useCallback(async (code: string) => {
    setScanning(false);
    setScanMessage(null);
    try {
      const product = await findProductByBarcode(code);
      selectProduct(product.id);
    } catch {
      setScanMessage(`Código ${code} não está cadastrado em nenhum produto. Busque pelo nome.`);
    }
  }, []);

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
      clearSelection();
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
    <div className="page">
      <div className="flex items-center justify-between">
        <h1 className="page-title">Contagem de estoque</h1>
        {!active && (
          <button onClick={handleStart} className="btn-brand">
            Nova contagem
          </button>
        )}
      </div>

      {error && <ErrorState message={error} compact />}

      {adjustments && (
        <motion.div className="card space-y-2 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
          <h2 className="font-medium">Contagem finalizada</h2>
          {adjustments.length === 0 ? (
            <p className="text-sm text-zinc-500">Nenhuma diferença encontrada — estoque já estava correto.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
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
          <button onClick={() => setAdjustments(null)} className="btn-secondary btn-sm">
            Ok
          </button>
        </motion.div>
      )}

      {active && (
        <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
          <h2 className="font-medium">Contagem em andamento</h2>
          {!productId ? (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="search"
                  placeholder="Buscar pelo nome ou digitar o código"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (/^\d{6,}$/.test(search.trim())) handleBarcode(search.trim());
                      else if (matches.length === 1) selectProduct(matches[0].id);
                    }
                  }}
                  className="min-w-0 flex-1 rounded border px-3 py-2 text-sm"
                />
                <button type="button" onClick={() => setScanning(true)} className="btn-brand flex items-center gap-1.5">
                  <ScanBarcode size={18} />
                  Câmera
                </button>
              </div>
              {matches.length > 0 && (
                <ul className="divide-y rounded-lg border">
                  {matches.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => selectProduct(p.id)}
                        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-zinc-50"
                      >
                        <span>{p.name}</span>
                        <span className="shrink-0 text-xs text-zinc-500">sistema: {p.stockQtyCached}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAddItem();
              }}
              className="space-y-2 rounded-lg border p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{productName(productId)}</p>
                  <p className="text-xs text-zinc-500">
                    Sistema: {products.find((p) => p.id === productId)?.stockQtyCached ?? 0}
                    {alreadyCounted !== undefined && ` · já contado: ${alreadyCounted} (o novo valor substitui)`}
                  </p>
                </div>
                <button type="button" onClick={clearSelection} className="text-xs text-zinc-500 hover:underline">
                  trocar
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  ref={qtyRef}
                  type="number"
                  inputMode="decimal"
                  step="0.001"
                  min="0"
                  placeholder="Quantidade contada"
                  value={countedQty}
                  onChange={(e) => setCountedQty(e.target.value)}
                  className="min-w-0 flex-1 rounded border px-3 py-2 text-base"
                  required
                />
                <button type="submit" className="btn-brand">
                  Lançar
                </button>
              </div>
            </form>
          )}
          {scanMessage && <p className="text-sm text-[var(--danger)]">{scanMessage}</p>}

          <div className="overflow-x-auto rounded-lg border">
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

      <div className="card overflow-x-auto p-0">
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

      <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Ajuste pontual de estoque</h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleZeroNegative}
              disabled={zeroing !== null}
              className="btn-secondary btn-sm !text-[var(--danger)]"
            >
              {zeroing === "negative" ? "Zerando..." : "Zerar estoque negativo"}
            </button>
            <button
              type="button"
              onClick={handleZeroAll}
              disabled={zeroing !== null}
              className="btn-secondary btn-sm !text-[var(--danger)]"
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

      {scanning && <BarcodeScanner onDetected={handleBarcode} onClose={() => setScanning(false)} />}

      {viewing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setViewing(null)}>
          <motion.div
            className="card max-h-[90dvh] w-full max-w-lg space-y-3 overflow-y-auto p-5"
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
