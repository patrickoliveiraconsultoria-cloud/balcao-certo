"use client";
import { MoneyAccountSelect } from "@/components/money/MoneyAccountSelect";
import { ErrorState } from "@/components/ui/States";
import { brl, pct } from "@/lib/format";

import type { CashWithdrawalOption, MoneyAccount, Product, PurchaseImportPreview, Supplier } from "@pata-beer/shared-types";
import { FileSpreadsheet, Plus, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { InvoiceReview } from "@/components/purchases/InvoiceReview";
import {
  createPurchase,
  formatDateOnly,
  closeCashWithdrawal,
  importPurchaseFile,
  listCashWithdrawals,
  listMoneyAccounts,
  listProducts,
  listPurchases,
  listSuppliers,
  type Purchase,
} from "@/lib/api";
import { exportRowsToExcel } from "@/lib/exportExcel";
import { localISODate } from "@/lib/dates";

interface DraftItem {
  productId: string;
  quantity: string;
  unitCost: string;
  rawDescription?: string | null;
}

export default function PurchasesPage() {
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [supplierId, setSupplierId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(() => localISODate());
  const [dueDate, setDueDate] = useState("");
  const [payNow, setPayNow] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("dinheiro");
  const [moneyAccountId, setMoneyAccountId] = useState("");
  const [moneyAccounts, setMoneyAccounts] = useState<MoneyAccount[]>([]);
  const [withdrawals, setWithdrawals] = useState<CashWithdrawalOption[]>([]);
  const [cashMovementId, setCashMovementId] = useState("");
  const [items, setItems] = useState<DraftItem[]>([{ productId: "", quantity: "1", unitCost: "" }]);
  const [saving, setSaving] = useState(false);

  const [importPreview, setImportPreview] = useState<PurchaseImportPreview | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function refresh() {
    listCashWithdrawals(localISODate())
      .then(setWithdrawals)
      .catch(() => setWithdrawals([]));
    try {
      setPurchases(await listPurchases());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar compras");
    }
  }

  useEffect(() => {
    refresh();
    listSuppliers().then(setSuppliers).catch(() => {});
    listProducts().then(setProducts).catch(() => {});
    listMoneyAccounts().then(setMoneyAccounts).catch(() => {});
  }, []);

  function updateItem(index: number, patch: Partial<DraftItem>) {
    setItems((prev) => prev.map((it, i) => (i === index ? { ...it, ...patch } : it)));
  }

  // Ao escolher o produto, já puxa o último custo lançado — evita digitar o
  // mesmo valor toda vez pra um fornecedor que não mudou o preço.
  function selectItemProduct(index: number, productId: string) {
    const product = products.find((p) => p.id === productId);
    setItems((prev) =>
      prev.map((it, i) =>
        i === index
          ? { ...it, productId, unitCost: it.unitCost || (product?.costLast ? String(product.costLast) : it.unitCost) }
          : it,
      ),
    );
  }

  function addItem() {
    setItems((prev) => [...prev, { productId: "", quantity: "1", unitCost: "" }]);
  }

  function removeItem(index: number) {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  const total = items.reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unitCost) || 0), 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const validItems = items.filter((it) => it.productId && Number(it.quantity) > 0);
      if (validItems.length === 0) throw new Error("Adicione ao menos um item válido.");

      const fromImport = validItems.some((it) => it.rawDescription);
      const result = await createPurchase({
        supplierId,
        invoiceNumber: invoiceNumber || null,
        purchaseDate,
        dueDate: payNow ? null : dueDate || null,
        payNow,
        paymentMethod: payNow ? (paymentMethod === "retirada" ? "dinheiro" : paymentMethod) : null,
        moneyAccountId: payNow && paymentMethod !== "retirada" ? moneyAccountId || null : null,
        cashMovementId: payNow && paymentMethod === "retirada" ? cashMovementId || null : null,
        source: fromImport ? "ocr_photo" : "manual",
        items: validItems.map((it) => ({
          productId: it.productId,
          quantity: Number(it.quantity),
          unitCost: Number(it.unitCost) || 0,
          rawDescription: it.rawDescription ?? null,
        })),
      });

      let message = `Compra registrada — total ${brl(result.totalValue)}.`;
      if (result.costAlerts.length > 0) {
        message += ` Atenção: ${result.costAlerts
          .map((a) => `${a.productName} subiu ${pct(a.increasePercent)}`)
          .join(", ")}.`;
      }
      setSuccess(message);
      setSupplierId("");
      setInvoiceNumber("");
      setPurchaseDate(localISODate());
      setDueDate("");
      setPayNow(false);
      setPaymentMethod("dinheiro");
      setMoneyAccountId("");
      setCashMovementId("");
      setItems([{ productId: "", quantity: "1", unitCost: "" }]);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao registrar compra");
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
      setImportPreview(await importPurchaseFile(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao ler a nota");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }


  return (
    <div className="page">
      <h1 className="page-title">Compras</h1>

      <div className="card space-y-3 p-5">
        <h2 className="font-medium">Lançar nota por foto ou PDF</h2>
        <p className="text-sm text-zinc-500">
          Cupom fiscal, nota em sulfite do fornecedor ou PDF — a IA extrai os itens e você confere antes de confirmar.
        </p>
        <input ref={fileInputRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,image/*" onChange={handleFileSelected} disabled={importing} />
        {importing && <p className="text-sm text-zinc-500">Lendo nota...</p>}
      </div>

      {withdrawals.length > 0 && !importPreview && (
        <div className="card space-y-2 p-5">
          <h2 className="font-medium">Retiradas do caixa com saldo para compras</h2>
          <p className="text-sm text-zinc-500">
            Dinheiro tirado do caixa no PDV que ainda não foi usado em nenhuma nota. Ao lançar a compra, escolha a forma de pagamento
            &quot;Retirada do caixa (PDV)&quot; e o valor é abatido daqui. Total em aberto:{" "}
            <strong>{brl(withdrawals.reduce((t, w) => t + w.remaining, 0))}</strong>.
          </p>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-zinc-50 text-left">
                  <th className="px-3 py-2">Data</th>
                  <th className="px-3 py-2">Descrição</th>
                  <th className="px-3 py-2">Caixa</th>
                  <th className="px-3 py-2 text-right">Retirado</th>
                  <th className="px-3 py-2 text-right">Saldo</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {withdrawals.map((w) => (
                  <tr key={w.id} className="border-b last:border-0">
                    <td className="px-3 py-2 whitespace-nowrap">{new Date(w.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</td>
                    <td className="px-3 py-2 text-zinc-600">{w.description ?? "—"}</td>
                    <td className="px-3 py-2 text-zinc-500">
                      {w.terminalLabel ?? "—"}
                      {w.employeeName ? ` · ${w.employeeName}` : ""}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{brl(w.amount)}</td>
                    <td className="px-3 py-2 text-right font-medium tabular-nums">{brl(w.remaining)}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          if (!confirm("Essa retirada não foi para compra de mercadoria? Ela sai desta lista (continua registrada no caixa).")) return;
                          try {
                            await closeCashWithdrawal(w.id);
                            await refresh();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : "Erro ao atualizar a retirada");
                          }
                        }}
                        className="text-xs text-zinc-500 hover:underline"
                      >
                        não é para compra
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {importPreview && (
        <InvoiceReview
          preview={importPreview}
          products={products}
          suppliers={suppliers}
          moneyAccounts={moneyAccounts}
          onSupplierCreated={(sup) => setSuppliers((prev) => [...prev, sup].sort((a, b) => a.name.localeCompare(b.name)))}
          onProductCreated={(p) => setProducts((prev) => [...prev, p])}
          onMoneyAccountCreated={() => listMoneyAccounts().then(setMoneyAccounts).catch(() => {})}
          onCancel={() => setImportPreview(null)}
          onDone={async (result) => {
            setImportPreview(null);
            let message = `Nota registrada: ${brl(result.totalValue)} deram entrada no estoque e no financeiro.`;
            if (result.costAlerts.length > 0) {
              message += ` Atenção: ${result.costAlerts.map((a) => `${a.productName} subiu ${pct(a.increasePercent)}`).join(", ")}.`;
            }
            setSuccess(message);
            await refresh();
            listMoneyAccounts().then(setMoneyAccounts).catch(() => {});
          }}
        />
      )}
      {success && !importPreview && (
        <p className="card px-4 py-3 text-sm" style={{ color: "var(--success)" }} role="status">
          {success}
        </p>
      )}

      <form onSubmit={handleSubmit} className="card space-y-4 p-5">
        <h2 className="font-medium">Lançamento manual</h2>
        <p className="text-sm text-muted">Para notas sem foto. Com foto ou PDF, use a leitura acima, que confere tudo antes de lançar.</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="col-span-2 rounded border px-3 py-2" required>
            <option value="">Selecione o fornecedor...</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input
            placeholder="Número da nota"
            value={invoiceNumber}
            onChange={(e) => setInvoiceNumber(e.target.value)}
            className="rounded border px-3 py-2"
          />
          <label className="flex flex-col gap-1 text-xs text-zinc-500">
            Data da compra
            <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="rounded border px-3 py-2 text-sm" required />
          </label>
          {payNow && paymentMethod === "retirada" && (
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Qual retirada
              <select value={cashMovementId} onChange={(e) => setCashMovementId(e.target.value)} className="rounded border px-3 py-2 text-sm" required>
                <option value="">{withdrawals.length ? "Escolha a retirada..." : "Nenhuma retirada com saldo"}</option>
                {withdrawals.map((w) => (
                  <option key={w.id} value={w.id}>
                    {new Date(w.createdAt).toLocaleDateString("pt-BR")} · saldo {brl(w.remaining)}
                    {w.description ? ` · ${w.description}` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          {payNow && paymentMethod !== "retirada" && (
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Saiu de
              <MoneyAccountSelect
                accounts={moneyAccounts}
                value={moneyAccountId}
                onChange={setMoneyAccountId}
                onCreated={() => listMoneyAccounts().then(setMoneyAccounts).catch(() => {})}
                suggestKind={paymentMethod === "credit" ? "credit_card" : "bank"}
              />
            </label>
          )}
          {payNow ? (
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Forma de pagamento
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="rounded border px-3 py-2 text-sm">
                <option value="dinheiro">Dinheiro</option>
                <option value="pix">Pix</option>
                <option value="debit">Cartão débito</option>
                <option value="credit">Cartão crédito</option>
                <option value="retirada">Retirada do caixa (PDV)</option>
                <option value="transferencia">Transferência</option>
              </select>
            </label>
          ) : (
            <label className="flex flex-col gap-1 text-xs text-zinc-500">
              Vencimento (se não for pago agora)
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="rounded border px-3 py-2 text-sm" />
            </label>
          )}
          <label className="flex items-center gap-2 rounded border px-3 py-2 text-sm">
            <input type="checkbox" checked={payNow} onChange={(e) => setPayNow(e.target.checked)} />
            Pago no ato
          </label>
        </div>

        <div className="space-y-2">
          {items.map((item, i) => (
            <div key={i} className="grid grid-cols-5 gap-2 sm:grid-cols-12">
              <select
                value={item.productId}
                onChange={(e) => selectItemProduct(i, e.target.value)}
                className="col-span-5 rounded border px-2 py-2 text-sm sm:col-span-6"
                required
              >
                <option value="">
                  {item.rawDescription ? `"${item.rawDescription}" — selecione o produto` : "Selecione o produto..."}
                </option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.001"
                placeholder="Qtd"
                value={item.quantity}
                onChange={(e) => updateItem(i, { quantity: e.target.value })}
                className="col-span-2 rounded border px-2 py-2 text-sm sm:col-span-2"
                required
              />
              <input
                type="number"
                step="0.01"
                placeholder="Custo unit."
                value={item.unitCost}
                onChange={(e) => updateItem(i, { unitCost: e.target.value })}
                className="col-span-2 rounded border px-2 py-2 text-sm sm:col-span-3"
                required
              />
              <button
                type="button"
                onClick={() => removeItem(i)}
                className="col-span-1 flex items-center justify-center rounded border text-zinc-500 hover:text-red-600"
                aria-label="Remover item"
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
          <button type="button" onClick={addItem} className="flex items-center gap-1 text-sm text-zinc-600 hover:text-black">
            <Plus size={15} /> Adicionar item
          </button>
        </div>

        <div className="flex items-center justify-between border-t pt-3">
          <span className="font-medium">Total: {brl(total)}</span>
          <button type="submit" disabled={saving} className="btn-brand">
            {saving ? "Salvando..." : "Registrar compra"}
          </button>
        </div>

        {error && <ErrorState message={error} compact />}
      </form>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() =>
            exportRowsToExcel(
              `compras-${localISODate()}.xlsx`,
              "Compras",
              purchases.map((p) => ({
                Data: formatDateOnly(p.purchaseDate),
                Fornecedor: p.supplierName ?? "",
                Nota: p.invoiceNumber ?? "",
                Total: p.totalValue ?? 0,
                Origem: p.source === "ocr_photo" ? "foto/PDF" : "manual",
              })),
            )
          }
          disabled={purchases.length === 0}
          className="flex items-center gap-1.5 rounded border px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-50"
        >
          <FileSpreadsheet size={14} /> Exportar Excel
        </button>
      </div>

      <div className="card overflow-hidden p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Data</th>
              <th className="px-3 py-2">Fornecedor</th>
              <th className="px-3 py-2">Nota</th>
              <th className="px-3 py-2">Total</th>
              <th className="px-3 py-2">Origem</th>
            </tr>
          </thead>
          <tbody>
            {purchases.map((p) => (
              <tr key={p.id} className="border-b last:border-0">
                <td className="px-3 py-2">{formatDateOnly(p.purchaseDate)}</td>
                <td className="px-3 py-2">{p.supplierName ?? "—"}</td>
                <td className="px-3 py-2 text-zinc-500">{p.invoiceNumber ?? "—"}</td>
                <td className="px-3 py-2 font-medium">{p.totalValue != null ? `${brl(p.totalValue)}` : "—"}</td>
                <td className="px-3 py-2 text-xs text-zinc-500">{p.source === "ocr_photo" ? <span className="flex items-center gap-1"><Upload size={12} /> foto/PDF</span> : "manual"}</td>
              </tr>
            ))}
            {purchases.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-zinc-400">
                  Nenhuma compra registrada ainda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
