"use client";

import type { ComboItem, Product, ProductCategory } from "@pata-beer/shared-types";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { getComboItems, getPriceHistory, setComboItems as setComboItemsApi, type PriceHistoryEntry } from "@/lib/api";
import { brl } from "@/lib/format";

const SOURCE_LABEL: Record<PriceHistoryEntry["source"], string> = { manual: "manual", purchase: "nota/compra", create: "cadastro", derived: "receita/embalagem" };

function dateBR(iso: string | null | undefined) {
  return iso ? new Date(iso).toLocaleDateString("pt-BR") : null;
}

export function ProductEditModal({
  product,
  categories,
  allProducts,
  onClose,
  onSave,
  onDelete,
}: {
  product: Product | null;
  categories: ProductCategory[];
  allProducts: Product[];
  onClose: () => void;
  onSave: (
    id: string,
    patch: { name: string; categoryId: string | null; costLast: number; priceSale: number; active: boolean; noBarcode: boolean },
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(product?.name ?? "");
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "");
  const [costLast, setCostLast] = useState(String(product?.costLast ?? 0));
  const [priceSale, setPriceSale] = useState(String(product?.priceSale ?? 0));
  const [active, setActive] = useState(product?.active ?? true);
  const [noBarcode, setNoBarcode] = useState(product?.noBarcode ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isCombo, setIsCombo] = useState(product?.isCombo ?? false);
  const [comboItems, setComboItems] = useState<ComboItem[]>([]);
  const [newComponentId, setNewComponentId] = useState("");
  const [newComponentQty, setNewComponentQty] = useState("1");
  const [history, setHistory] = useState<PriceHistoryEntry[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    setIsCombo(product?.isCombo ?? false);
    if (product?.isCombo) {
      getComboItems(product.id).then(setComboItems).catch(() => setComboItems([]));
    } else {
      setComboItems([]);
    }
  }, [product]);

  useEffect(() => {
    setHistory(null);
    setShowHistory(false);
    if (product) getPriceHistory(product.id).then(setHistory).catch(() => setHistory([]));
  }, [product]);

  function addComboComponent() {
    if (!newComponentId) return;
    const comp = allProducts.find((p) => p.id === newComponentId);
    if (!comp) return;
    setComboItems((prev) => [
      ...prev.filter((i) => i.componentProductId !== newComponentId),
      { id: "", componentProductId: newComponentId, componentProductName: comp.name, quantity: Number(newComponentQty) || 1 },
    ]);
    setNewComponentId("");
    setNewComponentQty("1");
  }

  function removeComboComponent(componentProductId: string) {
    setComboItems((prev) => prev.filter((i) => i.componentProductId !== componentProductId));
  }

  async function handleSave() {
    if (!product) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(product.id, {
        name,
        categoryId: categoryId || null,
        costLast: Number(costLast) || 0,
        priceSale: Number(priceSale) || 0,
        active,
        noBarcode,
      });
      await setComboItemsApi(product.id, {
        items: isCombo ? comboItems.map((i) => ({ componentProductId: i.componentProductId, quantity: i.quantity })) : [],
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!product) return;
    if (!confirm(`Excluir "${product.name}"? Essa ação não pode ser desfeita.`)) return;
    setSaving(true);
    try {
      await onDelete(product.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AnimatePresence>
      {product && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            className="card max-h-[90dvh] w-full max-w-sm space-y-3 overflow-y-auto p-6"
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Editar produto</h2>
              <button onClick={onClose} className="text-zinc-400 hover:text-zinc-700">
                <X size={18} />
              </button>
            </div>

            <label className="block text-sm">
              Nome
              <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded border px-3 py-2" />
            </label>

            <label className="block text-sm">
              Categoria
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="mt-1 w-full rounded border px-3 py-2">
                <option value="">Sem categoria</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">
                Custo
                <input
                  type="number"
                  step="0.01"
                  value={costLast}
                  onChange={(e) => setCostLast(e.target.value)}
                  className="mt-1 w-full rounded border px-3 py-2"
                />
              </label>
              <label className="block text-sm">
                Preço de venda
                <input
                  type="number"
                  step="0.01"
                  value={priceSale}
                  onChange={(e) => setPriceSale(e.target.value)}
                  className="mt-1 w-full rounded border px-3 py-2"
                />
              </label>
            </div>
            <div className="text-xs text-zinc-500">
              <p>
                Custo alterado em {dateBR(product.costChangedAt) ?? "—"} · Preço alterado em {dateBR(product.priceChangedAt) ?? "—"}
              </p>
              {history && history.length > 0 && (
                <button type="button" className="mt-1 underline underline-offset-2" onClick={() => setShowHistory((v) => !v)}>
                  {showHistory ? "Esconder histórico" : `Ver histórico (${history.length})`}
                </button>
              )}
              {showHistory && history && (
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded border p-2">
                  {history.map((h) => (
                    <li key={h.id} className="flex justify-between gap-2">
                      <span>
                        {dateBR(h.createdAt)} · {h.field === "cost" ? "Custo" : "Preço"} ({SOURCE_LABEL[h.source]}
                        {h.userName ? `, ${h.userName}` : ""})
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {h.oldValue != null ? `${brl(h.oldValue)} → ` : ""}
                        <span className="font-medium text-zinc-800">{brl(h.newValue)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
              Ativo (aparece na venda)
            </label>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={noBarcode} onChange={(e) => setNoBarcode(e.target.checked)} />
              Não tem código de barras (dose, gelo, porção...)
            </label>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={isCombo} onChange={(e) => setIsCombo(e.target.checked)} />
              É um combo (desconta os componentes na venda)
            </label>

            {isCombo && (
              <div className="space-y-2 rounded border bg-zinc-50 p-3">
                {comboItems.map((item) => (
                  <div key={item.componentProductId} className="flex items-center justify-between text-sm">
                    <span>
                      {item.quantity}x {item.componentProductName ?? item.componentProductId}
                    </span>
                    <button type="button" onClick={() => removeComboComponent(item.componentProductId)} className="text-zinc-400 hover:text-red-600">
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
                <div className="flex gap-1">
                  <select
                    value={newComponentId}
                    onChange={(e) => setNewComponentId(e.target.value)}
                    className="flex-1 rounded border px-2 py-1 text-xs"
                  >
                    <option value="">Adicionar componente...</option>
                    {allProducts.filter((p) => p.id !== product?.id).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.001"
                    value={newComponentQty}
                    onChange={(e) => setNewComponentQty(e.target.value)}
                    className="w-16 rounded border px-2 py-1 text-xs"
                  />
                  <button type="button" onClick={addComboComponent} className="rounded border px-2 text-zinc-500 hover:text-black">
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            )}

            {error && <p className="text-sm text-red-600">{error}</p>}

            <div className="flex items-center justify-between pt-2">
              <button onClick={handleDelete} disabled={saving} className="text-sm text-red-600">
                Excluir produto
              </button>
              <div className="flex gap-2">
                <button onClick={onClose} className="btn-secondary btn-sm">
                  Cancelar
                </button>
                <button onClick={handleSave} disabled={saving} className="btn-brand">
                  {saving ? "Salvando..." : "Salvar"}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
