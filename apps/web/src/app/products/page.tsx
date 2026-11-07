"use client";

import type { ImportedProductRow, Product, ProductCategory } from "@pata-beer/shared-types";
import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { Header } from "@/components/Header";
import { ProductEditModal } from "@/components/ProductEditModal";
import {
  confirmProductsImport,
  createCategory,
  createProduct,
  deleteProduct,
  importProductsFile,
  listCategories,
  listProducts,
  updateProduct,
} from "@/lib/api";

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [priceSale, setPriceSale] = useState("");
  const [costLast, setCostLast] = useState("");
  const [barcode, setBarcode] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [saving, setSaving] = useState(false);

  const [importRows, setImportRows] = useState<ImportedProductRow[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  async function refresh(query?: string) {
    try {
      setProducts(await listProducts(query));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar produtos");
    }
  }

  async function refreshCategories() {
    setCategories(await listCategories());
  }

  useEffect(() => {
    refresh();
    refreshCategories();
  }, []);

  function categoryName(id: string | null) {
    return categories.find((c) => c.id === id)?.name ?? "—";
  }

  async function handleAddCategory() {
    if (!newCategoryName.trim()) return;
    const created = await createCategory({ name: newCategoryName.trim() });
    setNewCategoryName("");
    await refreshCategories();
    setCategoryId(created.id);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createProduct({
        name,
        priceSale: Number(priceSale) || 0,
        costLast: Number(costLast) || 0,
        unit: "un",
        stockMin: 0,
        categoryId: categoryId || null,
        barcodes: barcode ? [barcode] : [],
      });
      setName("");
      setPriceSale("");
      setCostLast("");
      setBarcode("");
      setCategoryId("");
      await refresh(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar produto");
    } finally {
      setSaving(false);
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setError(null);
    try {
      const result = await importProductsFile(file);
      setImportRows(result.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao importar arquivo");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function removeImportRow(index: number) {
    setImportRows((rows) => rows?.filter((_, i) => i !== index) ?? null);
  }

  async function handleConfirmImport() {
    if (!importRows || importRows.length === 0) return;
    setConfirming(true);
    setError(null);
    try {
      const result = await confirmProductsImport({ rows: importRows });
      setImportRows(null);
      await refresh(search);
      setError(null);
      alert(`Importação concluída: ${result.created} produto(s) criado(s), ${result.updated} atualizado(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao confirmar importação");
    } finally {
      setConfirming(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-6">
      <Header />
      <h1 className="text-xl font-semibold">Produtos</h1>

      <form onSubmit={handleCreate} className="card grid grid-cols-2 gap-3 p-5 sm:grid-cols-6">
        <input
          placeholder="Nome"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="col-span-2 rounded border px-3 py-2"
          required
        />
        <input
          placeholder="Código de barras"
          value={barcode}
          onChange={(e) => setBarcode(e.target.value)}
          className="rounded border px-3 py-2"
        />
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="rounded border px-3 py-2">
          <option value="">Sem categoria</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input
          placeholder="Custo"
          type="number"
          step="0.01"
          value={costLast}
          onChange={(e) => setCostLast(e.target.value)}
          className="rounded border px-3 py-2"
        />
        <input
          placeholder="Preço de venda"
          type="number"
          step="0.01"
          value={priceSale}
          onChange={(e) => setPriceSale(e.target.value)}
          className="rounded border px-3 py-2"
          required
        />
        <button type="submit" disabled={saving} className="btn-brand col-span-2 sm:col-span-6">
          {saving ? "Salvando..." : "Adicionar produto"}
        </button>
      </form>

      <div className="card flex flex-wrap items-center gap-2 p-4 text-sm">
        <span className="text-zinc-500">Categorias:</span>
        {categories.map((c) => (
          <span key={c.id} className="rounded-full bg-zinc-100 px-3 py-1">
            {c.name}
          </span>
        ))}
        <input
          placeholder="Nova categoria..."
          value={newCategoryName}
          onChange={(e) => setNewCategoryName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleAddCategory()}
          className="rounded border px-2 py-1"
        />
        <button type="button" onClick={handleAddCategory} className="rounded border px-2 py-1">
          + adicionar
        </button>
      </div>

      <div className="card p-5">
        <h2 className="mb-2 font-medium">Cadastro em lote (planilha .xlsx/.csv ou PDF de lista de preços)</h2>
        <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv,.pdf" onChange={handleFileSelected} disabled={importing} />
        {importing && <p className="text-sm text-zinc-500">Lendo arquivo...</p>}

        {importRows && (
          <div className="mt-4 space-y-3">
            <p className="text-sm text-zinc-600">
              {importRows.length} linha(s) encontradas — confira antes de confirmar. Linhas já casadas com um produto
              existente serão atualizadas (custo/preço); as demais criam produtos novos.
            </p>
            <div className="overflow-hidden rounded-lg border">
              <table className="w-full">
                <thead>
                  <tr className="border-b bg-zinc-50 text-left">
                    <th className="px-3 py-2">Nome</th>
                    <th className="px-3 py-2">Código</th>
                    <th className="px-3 py-2">Custo</th>
                    <th className="px-3 py-2">Venda</th>
                    <th className="px-3 py-2">Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {importRows.map((row, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td className="px-3 py-2">{row.name}</td>
                      <td className="px-3 py-2">{row.barcode ?? "—"}</td>
                      <td className="px-3 py-2">{row.costLast != null ? `R$ ${row.costLast.toFixed(2)}` : "—"}</td>
                      <td className="px-3 py-2">{row.priceSale != null ? `R$ ${row.priceSale.toFixed(2)}` : "—"}</td>
                      <td className="px-3 py-2 text-xs">
                        {row.matchedProductId ? `Atualiza "${row.matchedProductName}"` : "Produto novo"}
                      </td>
                      <td className="px-3 py-2">
                        <button type="button" onClick={() => removeImportRow(i)} className="text-red-600">
                          remover
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={handleConfirmImport} disabled={confirming} className="btn-brand">
                {confirming ? "Confirmando..." : `Confirmar importação (${importRows.length})`}
              </button>
              <button type="button" onClick={() => setImportRows(null)} className="rounded border px-3 py-1.5">
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="card space-y-3 p-5">
        <input
          placeholder="Buscar por nome ou SKU..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            refresh(e.target.value);
          }}
          className="w-full rounded border px-3 py-2"
        />

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="overflow-hidden rounded-lg border">
          <table className="w-full">
            <thead>
              <tr className="border-b bg-zinc-50 text-left">
                <th className="px-3 py-2">Nome</th>
                <th className="px-3 py-2">Categoria</th>
                <th className="px-3 py-2">Custo</th>
                <th className="px-3 py-2">Venda</th>
                <th className="px-3 py-2">Estoque</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id} className={`border-b last:border-0 ${!p.active ? "opacity-50" : ""}`}>
                  <td className="px-3 py-2">{p.name}</td>
                  <td className="px-3 py-2 text-zinc-500">{categoryName(p.categoryId)}</td>
                  <td className="px-3 py-2">R$ {p.costAvg.toFixed(2)}</td>
                  <td className="px-3 py-2 font-medium">R$ {p.priceSale.toFixed(2)}</td>
                  <td className="px-3 py-2">{p.stockQtyCached}</td>
                  <td className="px-3 py-2">
                    <button onClick={() => setEditingProduct(p)} className="text-zinc-500 hover:text-black">
                      <Pencil size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ProductEditModal
        key={editingProduct?.id ?? "none"}
        product={editingProduct}
        categories={categories}
        onClose={() => setEditingProduct(null)}
        onSave={async (id, patch) => {
          await updateProduct(id, patch);
          await refresh(search);
        }}
        onDelete={async (id) => {
          await deleteProduct(id);
          await refresh(search);
        }}
      />
    </main>
  );
}
