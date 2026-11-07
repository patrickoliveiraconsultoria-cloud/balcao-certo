"use client";

import type { Product, ProductCategory } from "@pata-beer/shared-types";
import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { X } from "lucide-react";

export function ProductEditModal({
  product,
  categories,
  onClose,
  onSave,
  onDelete,
}: {
  product: Product | null;
  categories: ProductCategory[];
  onClose: () => void;
  onSave: (id: string, patch: { name: string; categoryId: string | null; costLast: number; priceSale: number; active: boolean }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(product?.name ?? "");
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "");
  const [costLast, setCostLast] = useState(String(product?.costLast ?? 0));
  const [priceSale, setPriceSale] = useState(String(product?.priceSale ?? 0));
  const [active, setActive] = useState(product?.active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
            className="card w-full max-w-sm space-y-3 p-6"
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

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
              Ativo (aparece na venda)
            </label>

            {error && <p className="text-sm text-red-600">{error}</p>}

            <div className="flex items-center justify-between pt-2">
              <button onClick={handleDelete} disabled={saving} className="text-sm text-red-600">
                Excluir produto
              </button>
              <div className="flex gap-2">
                <button onClick={onClose} className="rounded border px-3 py-1.5 text-sm">
                  Cancelar
                </button>
                <button onClick={handleSave} disabled={saving} className="btn-brand text-sm">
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
