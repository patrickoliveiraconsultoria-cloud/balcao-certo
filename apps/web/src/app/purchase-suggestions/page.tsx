"use client";

import type { Product, ProductCategory, Supplier } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { AlertTriangle, MessageCircle, Truck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { getPurchaseCycle, listCategories, listProducts, listSuppliers, setPurchaseCycle } from "@/lib/api";
import { getPurchaseSuggestions, type PurchaseSuggestion } from "@/lib/reports";

const PERIOD_OPTIONS = [7, 14, 30, 60, 90];

export default function PurchaseSuggestionsPage() {
  const [days, setDays] = useState(7);
  const [supplierFilter, setSupplierFilter] = useState("");
  const [productFilter, setProductFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [cycleDays, setCycleDays] = useState(7);
  const [cycleInput, setCycleInput] = useState("7");
  const [savingCycle, setSavingCycle] = useState(false);
  const [suggestions, setSuggestions] = useState<PurchaseSuggestion[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    listSuppliers().then(setSuppliers).catch(() => {});
    listProducts().then(setProducts).catch(() => {});
    listCategories().then(setCategories).catch(() => {});
    getPurchaseCycle()
      .then((c) => {
        setCycleDays(c.cycleDays);
        setCycleInput(String(c.cycleDays));
      })
      .catch(() => {});
  }, []);

  async function saveCycle() {
    const n = Number(cycleInput);
    if (!Number.isInteger(n) || n < 1 || n > 90) {
      setError("Ciclo de compra deve ser um número de 1 a 90 dias");
      return;
    }
    setSavingCycle(true);
    try {
      const saved = await setPurchaseCycle(n);
      setCycleDays(saved.cycleDays);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar ciclo de compra");
    } finally {
      setSavingCycle(false);
    }
  }

  useEffect(() => {
    setLoading(true);
    getPurchaseSuggestions(days, {
      supplierId: supplierFilter || undefined,
      productId: productFilter || undefined,
      categoryId: categoryFilter || undefined,
    })
      .then(setSuggestions)
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar sugestões"))
      .finally(() => setLoading(false));
  }, [days, supplierFilter, productFilter, categoryFilter, cycleDays]);

  const toOrder = suggestions.filter((s) => s.suggestedOrderQty > 0);
  const deadStock = suggestions.filter((s) => s.isDeadStock);

  const groupedBySupplier = useMemo(() => {
    const groups = new Map<string, PurchaseSuggestion[]>();
    for (const s of toOrder) {
      const key = s.lastSupplierName ?? "Sem fornecedor identificado";
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    return Array.from(groups.entries());
  }, [toOrder]);

  function supplierPhone(name: string) {
    return suppliers.find((s) => s.name === name)?.phone ?? null;
  }

  function whatsappLink(supplierName: string, items: PurchaseSuggestion[]) {
    const phone = supplierPhone(supplierName);
    const lines = items.map((i) => `• ${i.productName} — ${i.suggestedOrderQty} un.`);
    const text = `Olá! Gostaria de fazer um pedido:\n\n${lines.join("\n")}`;
    const digits = phone ? phone.replace(/\D/g, "") : "";
    return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl">Sugestão de Pedido de Compra</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-zinc-500">Período de análise:</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded border px-3 py-2">
            {PERIOD_OPTIONS.map((d) => (
              <option key={d} value={d}>
                últimos {d} dias
              </option>
            ))}
          </select>
          <select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)} className="rounded border px-3 py-2">
            <option value="">Todos os fornecedores</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="rounded border px-3 py-2">
            <option value="">Todas as categorias</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select value={productFilter} onChange={(e) => setProductFilter(e.target.value)} className="rounded border px-3 py-2">
            <option value="">Todos os produtos</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="card flex flex-wrap items-center gap-2 p-4 text-sm">
        <span className="text-zinc-600">Ciclo de compra (de quantos em quantos dias vocês repõem):</span>
        <input
          type="number"
          min={1}
          max={90}
          value={cycleInput}
          onChange={(e) => setCycleInput(e.target.value)}
          className="w-20 rounded border px-3 py-1.5"
        />
        <span className="text-zinc-500">dias</span>
        <button
          type="button"
          onClick={saveCycle}
          disabled={savingCycle || Number(cycleInput) === cycleDays}
          className="rounded border px-3 py-1.5 hover:bg-zinc-50 disabled:opacity-50"
        >
          {savingCycle ? "Salvando..." : "Salvar"}
        </button>
      </div>

      <p className="text-sm text-zinc-500">
        Mede o giro de cada produto no período escolhido e sugere repor o suficiente pra <b>um ciclo de compra ({cycleDays} dias)</b>,
        descontando o estoque atual. A coluna &quot;média por ciclo&quot; divide o total vendido pelo número de ciclos no período —
        dá pra comparar a variação de um período pro outro.
      </p>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {loading && <p className="text-sm text-zinc-500">Calculando...</p>}

      {groupedBySupplier.length === 0 && !loading ? (
        <div className="card p-8 text-center text-sm text-zinc-500">Nenhum produto precisa de reposição nesse período.</div>
      ) : (
        groupedBySupplier.map(([supplierName, items]) => (
          <motion.div key={supplierName} className="card space-y-3 p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-medium">
                <Truck size={16} /> {supplierName}
              </h3>
              <a
                href={whatsappLink(supplierName, items)}
                target="_blank"
                rel="noreferrer"
                className="btn-brand flex items-center gap-1.5 text-sm"
              >
                <MessageCircle size={15} /> Enviar por WhatsApp
              </a>
            </div>
            {!supplierPhone(supplierName) && supplierName !== "Sem fornecedor identificado" && (
              <p className="text-xs text-amber-600">Esse fornecedor não tem telefone cadastrado — o link abrirá sem número preenchido.</p>
            )}
            <div className="overflow-hidden rounded-lg border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-zinc-50 text-left">
                    <th className="px-3 py-2">Produto</th>
                    <th className="px-3 py-2">Estoque atual</th>
                    <th className="px-3 py-2">Vendido no período</th>
                    <th className="px-3 py-2">Média por ciclo ({cycleDays}d)</th>
                    <th className="px-3 py-2">Sugestão de compra</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i) => (
                    <tr key={i.productId} className="border-b last:border-0">
                      <td className="px-3 py-2">{i.productName}</td>
                      <td className="px-3 py-2 text-zinc-500">{i.currentStock}</td>
                      <td className="px-3 py-2 text-zinc-500">{i.quantitySold}</td>
                      <td className="px-3 py-2 text-zinc-500">{i.perCycle.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</td>
                      <td className="px-3 py-2 font-medium text-green-700">{i.suggestedOrderQty} un.</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </motion.div>
        ))
      )}

      <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <h3 className="flex items-center gap-2 font-medium text-amber-700">
          <AlertTriangle size={16} /> Parados no período — não comprar mais
        </h3>
        {deadStock.length === 0 ? (
          <p className="py-4 text-center text-sm text-zinc-500">Nenhum produto parado nesse período.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {deadStock.map((d) => (
              <li key={d.productId} className="flex justify-between gap-2">
                <span>{d.productName}</span>
                <span className="text-zinc-500">estoque: {d.currentStock}</span>
              </li>
            ))}
          </ul>
        )}
      </motion.div>
    </div>
  );
}
