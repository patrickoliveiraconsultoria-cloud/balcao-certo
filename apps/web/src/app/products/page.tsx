"use client";
import { ErrorState } from "@/components/ui/States";
import { brl } from "@/lib/format";

import type { ImportedProductRow, Product, ProductCategory } from "@pata-beer/shared-types";
import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { ProductEditModal } from "@/components/ProductEditModal";
import {
  confirmProductsImport,
  createCategory,
  createProduct,
  deleteProduct,
  importProductsFile,
  listCategories,
  listProducts,
  lookupBarcode,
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
  const [noBarcode, setNoBarcode] = useState(false);
  const [barcodeHint, setBarcodeHint] = useState<{ tone: "ok" | "warn" | "muted"; text: string } | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);

  // Leitor USB digita o código e manda Enter: aqui o Enter busca os dados do
  // produto (catálogo → base de códigos) em vez de enviar o formulário pela metade.
  async function handleBarcodeLookup() {
    const code = barcode.trim();
    if (!code) return;
    setLookingUp(true);
    setBarcodeHint(null);
    try {
      const r = await lookupBarcode(code);
      if (r.existing) {
        setBarcodeHint({ tone: "warn", text: `Esse código já está cadastrado: ${r.existing.name}` });
      } else if (r.found) {
        const qty = r.found.quantity;
        const suggested = qty && !r.found.name.toLowerCase().includes(qty.toLowerCase()) ? `${r.found.name} ${qty}` : r.found.name;
        if (!name.trim()) setName(suggested);
        setBarcodeHint({
          tone: "ok",
          text: `Encontrado na ${r.source}: ${suggested}${r.found.brand ? ` (${r.found.brand})` : ""} — confira o nome e preencha os preços.`,
        });
        priceRef.current?.focus();
        return;
      } else {
        setBarcodeHint({ tone: "muted", text: "Não encontrado nas bases de códigos — preencha o nome." });
      }
      nameRef.current?.focus();
    } catch (err) {
      setBarcodeHint({ tone: "muted", text: err instanceof Error ? err.message : "Não foi possível consultar o código." });
    } finally {
      setLookingUp(false);
    }
  }
  const [categoryId, setCategoryId] = useState("");
  const [ncm, setNcm] = useState("");
  const [cest, setCest] = useState("");
  const [icmsOrigin, setIcmsOrigin] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [saving, setSaving] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);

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
    // ?q=<nome> (ex.: link do alerta de cadastro incompleto) já abre filtrado.
    const q = new URLSearchParams(window.location.search).get("q") ?? "";
    if (q) setSearch(q);
    refresh(q || undefined);
    refreshCategories();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        barcodes: barcode && !noBarcode ? [barcode] : [],
        noBarcode,
        ncm: ncm || null,
        cest: cest || null,
        icmsOrigin: icmsOrigin || null,
      });
      setName("");
      setPriceSale("");
      setCostLast("");
      setBarcode("");
      setNoBarcode(false);
      setBarcodeHint(null);
      setCategoryId("");
      setNcm("");
      setCest("");
      setIcmsOrigin("");
      await refresh(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar produto");
    } finally {
      setSaving(false);
    }
  }

  function toggleSelected(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
  }

  async function handleBulkDelete() {
    if (selectedIds.length === 0) return;
    if (!confirm(`Excluir ${selectedIds.length} produto(s) selecionado(s)? Essa ação não pode ser desfeita.`)) return;
    setBulkDeleting(true);
    setError(null);
    try {
      for (const id of selectedIds) {
        await deleteProduct(id);
      }
      setSelectedIds([]);
      await refresh(search);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir produtos selecionados");
    } finally {
      setBulkDeleting(false);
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
    <div className="page">
      <h1 className="page-title">Produtos</h1>

      <form onSubmit={handleCreate} className="card grid grid-cols-2 gap-3 p-5 sm:grid-cols-6 max-sm:order-3">
        <input
          ref={nameRef}
          placeholder="Nome"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="col-span-2 rounded border px-3 py-2"
          required
        />
        <div className="flex flex-col gap-1">
          <input
            placeholder={noBarcode ? "Sem código de barras" : lookingUp ? "Buscando..." : "Código de barras * (bipe aqui)"}
            value={noBarcode ? "" : barcode}
            onChange={(e) => {
              setBarcode(e.target.value);
              setBarcodeHint(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleBarcodeLookup();
              }
            }}
            onBlur={() => {
              if (barcode.trim() && !barcodeHint && !lookingUp) handleBarcodeLookup();
            }}
            inputMode="numeric"
            className="rounded border px-3 py-2 disabled:bg-zinc-50"
            required={!noBarcode}
            disabled={noBarcode}
          />
          <label className="flex items-center gap-1.5 text-xs text-zinc-500">
            <input type="checkbox" checked={noBarcode} onChange={(e) => setNoBarcode(e.target.checked)} />
            Não tem código
          </label>
          {barcodeHint && (
            <span
              className={`text-xs ${barcodeHint.tone === "ok" ? "text-green-700" : barcodeHint.tone === "warn" ? "text-amber-700" : "text-zinc-500"}`}
            >
              {barcodeHint.text}
            </span>
          )}
        </div>
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="rounded border px-3 py-2">
          <option value="">Sem categoria</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input
          ref={priceRef}
          placeholder="Preço de compra *"
          type="number"
          step="0.01"
          value={costLast}
          onChange={(e) => setCostLast(e.target.value)}
          className="rounded border px-3 py-2"
          required
        />
        <input
          placeholder="Preço de venda *"
          type="number"
          step="0.01"
          value={priceSale}
          onChange={(e) => setPriceSale(e.target.value)}
          className="rounded border px-3 py-2"
          required
        />
        <input placeholder="NCM" value={ncm} onChange={(e) => setNcm(e.target.value)} className="rounded border px-3 py-2" />
        <input placeholder="CEST" value={cest} onChange={(e) => setCest(e.target.value)} className="rounded border px-3 py-2" />
        <input
          placeholder="Origem (ICMS)"
          value={icmsOrigin}
          onChange={(e) => setIcmsOrigin(e.target.value)}
          className="rounded border px-3 py-2"
        />
        <button type="submit" disabled={saving} className="btn-brand col-span-2 sm:col-span-6">
          {saving ? "Salvando..." : "Adicionar produto"}
        </button>
        <p className="col-span-2 text-xs text-zinc-400 sm:col-span-6">
          * obrigatório. NCM/CEST/Origem são dados fiscais opcionais, pra quando for emitir nota.
        </p>
      </form>

      <div className="card flex flex-wrap items-center gap-2 p-4 text-sm max-sm:order-3">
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

      <div className="card p-5 max-sm:order-3">
        <h2 className="mb-2 font-medium">Cadastro em lote (planilha .xlsx/.csv ou PDF de lista de preços)</h2>
        <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv,.pdf" onChange={handleFileSelected} disabled={importing} />
        {importing && <p className="text-sm text-zinc-500">Lendo arquivo...</p>}

        {importRows && (
          <div className="mt-4 space-y-3">
            <p className="text-sm text-zinc-600">
              {importRows.length} linha(s) encontradas — confira antes de confirmar. Linhas já casadas com um produto
              existente serão atualizadas (custo/preço/categoria); as demais criam produtos novos. Categorias que
              ainda não existem são criadas automaticamente.
            </p>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full">
                <thead>
                  <tr className="border-b bg-zinc-50 text-left">
                    <th className="px-3 py-2">Nome</th>
                    <th className="px-3 py-2">Código</th>
                    <th className="px-3 py-2">Categoria</th>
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
                      <td className="px-3 py-2">{row.categoryName ?? "—"}</td>
                      <td className="px-3 py-2">{row.costLast != null ? `${brl(row.costLast)}` : "—"}</td>
                      <td className="px-3 py-2">{row.priceSale != null ? `${brl(row.priceSale)}` : "—"}</td>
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

      <div className="card space-y-3 p-4 max-sm:order-1 sm:p-5">
        <input
          placeholder="Buscar por nome ou código de barras..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            refresh(e.target.value);
          }}
          className="w-full rounded border px-3 py-2"
        />

        {error && <ErrorState message={error} compact />}

        {selectedIds.length > 0 && (
          <div className="flex items-center justify-between rounded border border-red-200 bg-red-50 px-3 py-2 text-sm">
            <span>{selectedIds.length} produto(s) selecionado(s)</span>
            <button type="button" onClick={handleBulkDelete} disabled={bulkDeleting} className="font-medium text-red-600 hover:underline">
              {bulkDeleting ? "Excluindo..." : "Excluir selecionados"}
            </button>
          </div>
        )}

        {/* Celular: um cartão por produto, toca para abrir. */}
        <ul className="divide-y rounded-lg border sm:hidden">
          {products.map((p) => {
            const low = p.stockQtyCached <= p.stockMin;
            return (
              <li key={p.id} className={!p.active ? "opacity-50" : ""}>
                <button type="button" onClick={() => setEditingProduct(p)} className="flex w-full items-center gap-3 p-3 text-left">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium leading-snug">{p.name}</p>
                    <p className="text-xs text-zinc-500">
                      {categoryName(p.categoryId)} · custo {brl(p.costLast)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">{brl(p.priceSale)}</p>
                    <p className={`text-xs ${p.stockQtyCached < 0 ? "font-semibold text-red-700" : low ? "text-amber-700" : "text-zinc-500"}`}>
                      estoque {p.stockQtyCached.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}
                    </p>
                  </div>
                  <Pencil size={15} className="shrink-0 text-zinc-400" />
                </button>
              </li>
            );
          })}
        </ul>

        <div className="hidden overflow-x-auto rounded-lg border sm:block">
          <table className="w-full">
            <thead>
              <tr className="border-b bg-zinc-50 text-left">
                <th className="px-3 py-2">
                  <input
                    type="checkbox"
                    checked={products.length > 0 && selectedIds.length === products.length}
                    onChange={(e) => setSelectedIds(e.target.checked ? products.map((p) => p.id) : [])}
                  />
                </th>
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
                  <td className="px-3 py-2">
                    <input type="checkbox" checked={selectedIds.includes(p.id)} onChange={() => toggleSelected(p.id)} />
                  </td>
                  <td className="px-3 py-2">{p.name}</td>
                  <td className="px-3 py-2 text-zinc-500">{categoryName(p.categoryId)}</td>
                  <td className="px-3 py-2">
                    {brl(p.costLast)}
                    {p.costChangedAt && (
                      <span className="block text-xs text-zinc-400">{new Date(p.costChangedAt).toLocaleDateString("pt-BR")}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-medium">
                    {brl(p.priceSale)}
                    {p.priceChangedAt && (
                      <span className="block text-xs font-normal text-zinc-400">
                        {new Date(p.priceChangedAt).toLocaleDateString("pt-BR")}
                      </span>
                    )}
                  </td>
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
        allProducts={products}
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
    </div>
  );
}
