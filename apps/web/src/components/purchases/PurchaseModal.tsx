"use client";
import { ErrorState } from "@/components/ui/States";
import { deletePurchase, formatDateOnly, getPurchase, listCashWithdrawals, updatePurchase, type PurchaseDetail } from "@/lib/api";
import { brl } from "@/lib/format";
import { purchaseTotal, type CashWithdrawalOption, type MoneyAccount, type Product, type Supplier } from "@pata-beer/shared-types";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { newPart, PaymentParts, paymentMethodLabel, resolveParts, type PaymentPart } from "./PaymentParts";

interface EditItem {
  productId: string;
  productName: string | null;
  rawDescription: string | null;
  quantity: string;
  unitCost: string;
}

/** O pagamento de hoje como linhas editáveis. Pago inteiro de uma vez: fica em branco e acompanha o total. */
function partsOf(p: PurchaseDetail): PaymentPart[] {
  const whole = p.payments.length === 1 && p.openAmount <= 0.009;
  return p.payments.map((x) => ({
    method: x.cashMovementId ? "retirada" : x.method === "cash" ? "dinheiro" : (x.method ?? "outro"),
    amount: whole ? "" : String(x.amount),
    moneyAccountId: x.cashMovementId ? "" : (x.moneyAccountId ?? ""),
    cashMovementId: x.cashMovementId ?? "",
  }));
}

const stockKeptText = (names: string[]) =>
  names.length ? ` Estoque não mexido em: ${names.join(", ")} (foi contado ou ajustado depois da compra, vale a contagem).` : "";

/** Uma compra lançada: ver itens e pagamento, corrigir ou excluir. */
export function PurchaseModal({
  purchaseId,
  products,
  suppliers,
  moneyAccounts,
  onMoneyAccountCreated,
  onClose,
  onChanged,
}: {
  purchaseId: string;
  products: Product[];
  suppliers: Supplier[];
  moneyAccounts: MoneyAccount[];
  onMoneyAccountCreated: () => void | Promise<void>;
  onClose: () => void;
  onChanged: (message: string) => void;
}) {
  const [purchase, setPurchase] = useState<PurchaseDetail | null>(null);
  const [withdrawals, setWithdrawals] = useState<CashWithdrawalOption[]>([]);
  const [mode, setMode] = useState<"view" | "edit" | "delete">("view");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [supplierId, setSupplierId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [items, setItems] = useState<EditItem[]>([]);
  const [parts, setParts] = useState<PaymentPart[]>([]);

  useEffect(() => {
    let alive = true;
    getPurchase(purchaseId)
      .then((p) => {
        if (!alive) return;
        setPurchase(p);
        listCashWithdrawals(p.purchaseDate.slice(0, 10), p.id)
          .then((w) => alive && setWithdrawals(w))
          .catch(() => {});
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Erro ao abrir a compra"));
    return () => {
      alive = false;
    };
  }, [purchaseId]);

  function startEdit() {
    if (!purchase) return;
    setSupplierId(purchase.supplierId ?? "");
    setInvoiceNumber(purchase.invoiceNumber ?? "");
    setPurchaseDate(purchase.purchaseDate.slice(0, 10));
    setDueDate(purchase.dueDate ?? "");
    setItems(
      purchase.items.map((i) => ({
        productId: i.productId ?? "",
        productName: i.productName,
        rawDescription: i.rawDescription,
        quantity: String(i.quantity),
        unitCost: String(i.unitCost),
      })),
    );
    setParts(partsOf(purchase));
    setError(null);
    setMode("edit");
  }

  const updateItem = (i: number, patch: Partial<EditItem>) => setItems((prev) => prev.map((it, j) => (j === i ? { ...it, ...patch } : it)));

  const parsedItems = items.map((i) => ({ productId: i.productId, quantity: Number(i.quantity), unitCost: Number(i.unitCost), rawDescription: i.rawDescription }));
  const total = purchaseTotal(parsedItems);
  const resolved = resolveParts(parts, total, withdrawals);
  const paymentChanged =
    !!purchase &&
    (parts.length !== purchase.payments.length ||
      JSON.stringify(partsOf(purchase).map((p) => ({ ...p, amount: "" }))) !== JSON.stringify(parts.map((p) => ({ ...p, amount: "" }))) ||
      resolved.amounts.some((a, i) => Math.abs(a - purchase.payments[i].amount) > 0.05));
  const problem =
    items.length === 0
      ? "A compra precisa de pelo menos 1 item. Para tirar tudo, exclua a compra."
      : parsedItems.some((i) => !i.productId || !(i.quantity > 0) || !(i.unitCost >= 0))
        ? "Confira produto, quantidade e custo de cada item"
        : !supplierId || !purchaseDate
          ? "Informe o fornecedor e a data"
          : parts.length > 0 && (paymentChanged || resolved.paid > total + 0.05)
            ? resolved.error
            : null;

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError(null);
    try {
      onChanged(await action());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não deu certo. Tente de novo.");
      setBusy(false);
    }
  }

  const save = () =>
    run(async () => {
      const r = await updatePurchase(purchaseId, {
        supplierId,
        invoiceNumber: invoiceNumber || null,
        purchaseDate,
        dueDate: dueDate || null,
        items: parsedItems,
        ...(paymentChanged ? { payments: resolved.payments } : {}),
      });
      return `Compra corrigida: total ${brl(total)}.${stockKeptText(r.stockKept)}`;
    });

  const remove = () =>
    run(async () => {
      const r = await deletePurchase(purchaseId);
      return `Compra excluída: estoque, custo e pagamento desfeitos.${stockKeptText(r.stockKept)}`;
    });

  const matched = purchase?.payments.some((p) => p.bankMatched);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Compra">
      <div className="card max-h-[92dvh] w-full max-w-3xl space-y-4 overflow-y-auto p-5">
        {!purchase ? (
          <>
            {error ? <ErrorState message={error} compact /> : <p className="text-sm text-muted">Abrindo compra...</p>}
            <button type="button" onClick={onClose} className="btn-secondary">
              Fechar
            </button>
          </>
        ) : mode === "edit" ? (
          <>
            <h2 className="font-medium">Corrigir compra</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs text-muted">
                Fornecedor
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="mt-1 w-full rounded border px-3 py-2 text-sm text-zinc-900">
                  <option value="">Escolha...</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-muted">
                Número da nota
                <input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} className="mt-1 w-full rounded border px-3 py-2 text-sm text-zinc-900" />
              </label>
              <label className="block text-xs text-muted">
                Data da compra
                <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="mt-1 w-full rounded border px-3 py-2 text-sm text-zinc-900" />
              </label>
            </div>

            <div className="space-y-2">
              <p className="section-title">Itens</p>
              {items.map((it, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 border-b pb-2 sm:grid-cols-[1fr_6rem_7rem_6rem_auto]">
                  <label className="col-span-3 block text-xs text-muted sm:col-span-1">
                    Produto
                    <select value={it.productId} onChange={(e) => updateItem(i, { productId: e.target.value })} className="mt-1 w-full rounded border px-2 py-2 text-sm text-zinc-900">
                      <option value="">Escolha o produto...</option>
                      {it.productId && !products.some((p) => p.id === it.productId) && <option value={it.productId}>{it.productName ?? "Produto"}</option>}
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs text-muted">
                    Quantidade
                    <input type="number" step="0.001" min="0" value={it.quantity} onChange={(e) => updateItem(i, { quantity: e.target.value })} className="mt-1 w-full rounded border px-2 py-2 text-sm text-zinc-900" />
                  </label>
                  <label className="block text-xs text-muted">
                    Custo unit. (R$)
                    <input type="number" step="0.0001" min="0" value={it.unitCost} onChange={(e) => updateItem(i, { unitCost: e.target.value })} className="mt-1 w-full rounded border px-2 py-2 text-sm text-zinc-900" />
                  </label>
                  <span className="hidden py-2 text-right text-sm tabular-nums sm:block">{brl((Number(it.quantity) || 0) * (Number(it.unitCost) || 0))}</span>
                  <button type="button" onClick={() => setItems((prev) => prev.filter((_, j) => j !== i))} className="p-2 text-zinc-500 hover:text-red-600" aria-label="Tirar item">
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setItems((prev) => [...prev, { productId: "", productName: null, rawDescription: null, quantity: "1", unitCost: "" }])}
                  className="btn-secondary btn-sm"
                >
                  <Plus size={13} aria-hidden /> Adicionar item
                </button>
                <span className="font-medium">Total: {brl(total)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <p className="section-title">Pagamento</p>
              {parts.length > 0 ? (
                <PaymentParts parts={parts} onChange={setParts} total={total} accounts={moneyAccounts} withdrawals={withdrawals} onAccountCreated={onMoneyAccountCreated} />
              ) : (
                <p className="text-sm text-muted">Nada pago ainda: a compra inteira está em aberto.</p>
              )}
              <div className="flex flex-wrap items-end gap-3">
                {parts.length === 0 ? (
                  <button type="button" onClick={() => setParts([newPart("dinheiro", moneyAccounts)])} className="btn-secondary btn-sm">
                    Já foi paga
                  </button>
                ) : (
                  <button type="button" onClick={() => setParts([])} className="btn-secondary btn-sm">
                    Não foi paga ainda
                  </button>
                )}
                {(parts.length === 0 || resolved.rest > 0) && (
                  <label className="block text-xs text-muted">
                    Vencimento do que falta
                    <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="mt-1 block rounded border px-3 py-2 text-sm text-zinc-900" />
                  </label>
                )}
              </div>
              {matched && paymentChanged && (
                <p className="text-xs" style={{ color: "var(--warning)" }}>
                  Este pagamento já estava conferido com o extrato do banco. Mudando ele, a linha do extrato volta para a conciliação para conferir de novo.
                </p>
              )}
            </div>

            {problem && (
              <p className="text-sm" style={{ color: "var(--warning)" }}>
                {problem}
              </p>
            )}
            {error && <ErrorState message={error} compact />}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setMode("view")} disabled={busy} className="btn-secondary">
                Voltar
              </button>
              <button type="button" onClick={save} disabled={busy || !!problem} className="btn-brand">
                {busy ? "Salvando..." : "Salvar correção"}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-medium">{purchase.supplierName ?? "Compra"}</h2>
                <p className="text-sm text-muted">
                  {formatDateOnly(purchase.purchaseDate)}
                  {purchase.invoiceNumber ? ` · nota ${purchase.invoiceNumber}` : ""}
                </p>
              </div>
              <span className="text-lg font-semibold tabular-nums">{brl(purchase.totalValue ?? 0)}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-1 pr-3 font-medium">Produto</th>
                    <th className="py-1 pr-3 text-right font-medium">Qtd</th>
                    <th className="py-1 pr-3 text-right font-medium">Custo un.</th>
                    <th className="py-1 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {purchase.items.map((i) => (
                    <tr key={i.id} className="border-t">
                      <td className="py-1.5 pr-3">{i.productName ?? i.rawDescription ?? "—"}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{i.quantity.toLocaleString("pt-BR")}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{brl(i.unitCost)}</td>
                      <td className="py-1.5 text-right tabular-nums">{brl(i.totalCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-1 text-sm">
              <p className="section-title">Pagamento</p>
              {purchase.payments.map((p) => (
                <p key={p.id}>
                  {p.cashMovementId ? "Retirada do caixa" : paymentMethodLabel(p.method)} <strong>{brl(p.amount)}</strong>
                  {p.moneyAccountName ? ` · saiu de ${p.moneyAccountName}` : ""}
                  {p.bankMatched ? " · conferido no extrato" : ""}
                </p>
              ))}
              {purchase.openAmount > 0.009 && (
                <p style={{ color: "var(--warning)" }}>
                  Em aberto <strong>{brl(purchase.openAmount)}</strong>
                  {purchase.dueDate ? ` · vence ${formatDateOnly(purchase.dueDate)}` : ""}
                </p>
              )}
            </div>

            {mode === "delete" && (
              <div className="space-y-2 rounded-lg border p-3 text-sm" style={{ borderColor: "var(--danger, #d03b3b)" }}>
                <p className="font-medium">Excluir esta compra de {brl(purchase.totalValue ?? 0)}? Não dá para desfazer.</p>
                <p className="text-muted">
                  Os itens saem do estoque, o custo dos produtos volta ao que era sem ela e o pagamento é desfeito (o dinheiro volta para a conta de onde saiu).
                  {matched ? " A linha do extrato do banco que estava conferida com ela volta para a conciliação." : ""}
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={remove} disabled={busy} className="rounded bg-red-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
                    {busy ? "Excluindo..." : "Sim, excluir"}
                  </button>
                  <button type="button" onClick={() => setMode("view")} disabled={busy} className="btn-secondary">
                    Não
                  </button>
                </div>
              </div>
            )}
            {error && <ErrorState message={error} compact />}
            {mode === "view" && (
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => setMode("delete")} className="btn-secondary" style={{ color: "var(--danger, #d03b3b)" }}>
                  <Trash2 size={14} aria-hidden /> Excluir
                </button>
                <button type="button" onClick={startEdit} className="btn-secondary">
                  <Pencil size={14} aria-hidden /> Corrigir
                </button>
                <button type="button" onClick={onClose} className="btn-brand">
                  Fechar
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
