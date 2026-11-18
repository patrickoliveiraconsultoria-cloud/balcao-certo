"use client";

import type { Product, Supplier } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { AlertTriangle, MessageCircle, Truck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { listProducts, listSuppliers } from "@/lib/api";
import { getPurchaseSuggestions, type PurchaseSuggestion } from "@/lib/reports";

const PERIOD_OPTIONS = [7, 14, 30, 60, 90];

export default function PurchaseSuggestionsPage() {
  const [days, setDays] = useState(7);
  const [supplierFilter, setSupplierFilter] = useState("");
  const [productFilter, setProductFilter] = useState("");
  const [suggestions, setSuggestions] = useState<PurchaseSuggestion[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    listSuppliers().then(setSuppliers).catch(() => {});
    listProducts().then(setProducts).catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    getPurchaseSuggestions(days, { supplierId: supplierFilter || undefined, productId: productFilter || undefined })
      .then(setSuggestions)
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao carregar sugestões"))
      .finally(() => setLoading(false));
  }, [days, supplierFilter, productFilter]);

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

      <p className="text-sm text-zinc-500">
        Calcula a velocidade de venda de cada produto no período escolhido e sugere repor o suficiente pra cobrir o mesmo
        período de novo — compara com o fornecedor da última compra de cada item.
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
                    <th className="px-3 py-2">Sugestão de compra</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i) => (
                    <tr key={i.productId} className="border-b last:border-0">
                      <td className="px-3 py-2">{i.productName}</td>
                      <td className="px-3 py-2 text-zinc-500">{i.currentStock}</td>
                      <td className="px-3 py-2 text-zinc-500">{i.quantitySold}</td>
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
