"use client";

import type { ImportedProductRow, Product } from "@pata-beer/shared-types";
import { useEffect, useRef, useState } from "react";
import { Header } from "@/components/Header";
import { confirmProductsImport, createProduct, importProductsFile, listProducts } from "@/lib/api";

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [priceSale, setPriceSale] = useState("");
  const [costLast, setCostLast] = useState("");
  const [barcode, setBarcode] = useState("");
  const [saving, setSaving] = useState(false);

  const [importRows, setImportRows] = useState<ImportedProductRow[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function refresh(query?: string) {
    try {
      setProducts(await listProducts(query));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar produtos");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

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
        barcodes: barcode ? [barcode] : [],
      });
      setName("");
      setPriceSale("");
      setCostLast("");
      setBarcode("");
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
    <main className="mx-auto max-w-4xl space-y-8 p-6">
      <Header />
      <h1 className="text-xl font-semibold">Produtos</h1>

      <form onSubmit={handleCreate} className="grid grid-cols-2 gap-3 rounded border p-4 sm:grid-cols-5">
        <input
          placeholder="Nome"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="col-span-2 rounded border px-2 py-1 sm:col-span-2"
          required
        />
        <input
          placeholder="Código de barras"
          value={barcode}
          onChange={(e) => setBarcode(e.target.value)}
          className="rounded border px-2 py-1"
        />
        <input
          placeholder="Custo"
          type="number"
          step="0.01"
          value={costLast}
          onChange={(e) => setCostLast(e.target.value)}
          className="rounded border px-2 py-1"
        />
        <input
          placeholder="Preço de venda"
          type="number"
          step="0.01"
          value={priceSale}
          onChange={(e) => setPriceSale(e.target.value)}
          className="rounded border px-2 py-1"
          required
        />
        <button type="submit" disabled={saving} className="col-span-2 rounded bg-black px-3 py-1 text-white sm:col-span-5">
          {saving ? "Salvando..." : "Adicionar produto"}
        </button>
      </form>

      <div className="rounded border p-4">
        <h2 className="mb-2 font-medium">Cadastro em lote (planilha .xlsx/.csv ou PDF de lista de preços)</h2>
        <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv,.pdf" onChange={handleFileSelected} disabled={importing} />
        {importing && <p className="text-sm text-zinc-500">Lendo arquivo...</p>}

        {importRows && (
          <div className="mt-4 space-y-2">
            <p className="text-sm text-zinc-600">
              {importRows.length} linha(s) encontradas — confira antes de confirmar. Linhas já casadas com um produto
              existente serão atualizadas (custo/preço); as demais criam produtos novos.
            </p>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="py-1">Nome</th>
                  <th className="py-1">Código</th>
                  <th className="py-1">Custo</th>
                  <th className="py-1">Venda</th>
                  <th className="py-1">Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {importRows.map((row, i) => (
                  <tr key={i} className="border-b">
                    <td className="py-1">{row.name}</td>
                    <td className="py-1">{row.barcode ?? "—"}</td>
                    <td className="py-1">{row.costLast != null ? `R$ ${row.costLast.toFixed(2)}` : "—"}</td>
                    <td className="py-1">{row.priceSale != null ? `R$ ${row.priceSale.toFixed(2)}` : "—"}</td>
                    <td className="py-1 text-xs">
                      {row.matchedProductId ? `Atualiza "${row.matchedProductName}"` : "Produto novo"}
                    </td>
                    <td className="py-1">
                      <button type="button" onClick={() => removeImportRow(i)} className="text-red-600">
                        remover
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={confirming}
                className="rounded bg-black px-3 py-1 text-white"
              >
                {confirming ? "Confirmando..." : `Confirmar importação (${importRows.length})`}
              </button>
              <button type="button" onClick={() => setImportRows(null)} className="rounded border px-3 py-1">
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <input
          placeholder="Buscar por nome ou SKU..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            refresh(e.target.value);
          }}
          className="w-full rounded border px-2 py-1"
        />

        {error && <p className="text-sm text-red-600">{error}</p>}

        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-1">Nome</th>
              <th className="py-1">Custo</th>
              <th className="py-1">Venda</th>
              <th className="py-1">Estoque</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className="border-b">
                <td className="py-1">{p.name}</td>
                <td className="py-1">R$ {p.costAvg.toFixed(2)}</td>
                <td className="py-1">R$ {p.priceSale.toFixed(2)}</td>
                <td className="py-1">{p.stockQtyCached}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
