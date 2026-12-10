"use client";
import { MoneyAccountSelect } from "@/components/money/MoneyAccountSelect";

import type { CashWithdrawalOption, ConfirmPurchaseResult, MoneyAccount, Product, PurchaseImportPreview, Supplier } from "@pata-beer/shared-types";
import { AlertTriangle, Check, CheckCircle2, Circle, Plus, Split, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createProduct, createPurchase, createSupplier, listCashWithdrawals } from "@/lib/api";
import { brl } from "@/lib/format";
import { localISODate } from "@/lib/dates";

/** Abaixo disso o casamento por nome é incerto: a linha pede "conferido". */
const CONFIDENT_MATCH = 0.7;
/** Custo convertido destoando mais que isso do cadastro também pede conferência. */
const COST_DEVIATION = 0.3;

type PreviewRow = PurchaseImportPreview["rows"][number];

interface ReviewRow {
  rawDescription: string;
  unit: string;
  noteQty: number;
  noteUnitCost: number;
  pack: number;
  productId: string;
  /** Motivo pra conferir (casamento incerto, custo destoando); some quando a pessoa marca conferido. */
  doubt: string | null;
  checked: boolean;
  catalogUnitCost: number | null;
  barcode: string | null;
  /** Já lançado antes deste fornecedor: produto e embalagem vieram da última nota. */
  remembered: boolean;
}

/** Nome sugerido para cadastrar: a descrição da nota sem o texto de embalagem, com iniciais maiúsculas. */
function suggestName(raw: string) {
  const clean = raw
    .replace(/\bC\/\s*\d+\s*[A-Za-z]*\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return clean.replace(/(^|\s)(\S)/g, (_, sp: string, c: string) => sp + c.toUpperCase());
}

type PayMode = "ato" | "prazo";
const ATO_METHODS = [
  { value: "dinheiro", label: "Dinheiro" },
  { value: "pix", label: "Pix" },
  { value: "debit", label: "Cartão de débito" },
  { value: "credit", label: "Cartão de crédito" },
  { value: "retirada", label: "Retirada do caixa (PDV)" },
  { value: "transferencia", label: "Transferência" },
];
const PRAZO_METHODS = [
  { value: "boleto", label: "Boleto" },
  { value: "credit", label: "Cartão de crédito" },
  { value: "fiado", label: "Fiado com o fornecedor" },
];

const qty = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const today = () => localISODate();

function doubtOf(row: PreviewRow): string | null {
  if (!row.matchedProductId) return null;
  if ((row.matchConfidence ?? 1) < CONFIDENT_MATCH) return "produto incerto";
  const pack = row.unitsPerPack && row.unitsPerPack > 0 ? row.unitsPerPack : 1;
  const cost = row.unitCost / pack;
  if (row.catalogUnitCost && Math.abs(cost - row.catalogUnitCost) / row.catalogUnitCost > COST_DEVIATION) {
    return `custo bem diferente do cadastro (${brl(row.catalogUnitCost)})`;
  }
  return null;
}

/** Lê a forma de pagamento escrita na nota e sugere o preenchimento. */
function guessPayment(hint: string | null | undefined): { mode: PayMode; method: string } {
  const h = (hint ?? "").toLowerCase();
  if (/prazo|boleto|fatur|30|28|dias/.test(h)) return { mode: "prazo", method: "boleto" };
  if (/pix/.test(h)) return { mode: "ato", method: "pix" };
  if (/d[eé]bito/.test(h)) return { mode: "ato", method: "debit" };
  if (/cr[eé]dito/.test(h)) return { mode: "prazo", method: "credit" };
  return { mode: "ato", method: "dinheiro" };
}

function defaultAccountFor(method: string, accounts: MoneyAccount[]): string {
  const active = accounts.filter((a) => a.active);
  const pick =
    method === "dinheiro"
      ? (active.find((a) => a.kind === "drawer") ?? active.find((a) => a.kind === "safe"))
      : method === "credit"
        ? active.find((a) => a.kind === "credit_card")
        : active.find((a) => a.kind === "bank");
  return pick?.id ?? "";
}

/**
 * Conferência da nota lida pela IA (foto/PDF): mostra fornecedor, itens
 * (já convertidos da embalagem da nota pra unidade de venda), valores e
 * pagamento, com um checklist do que falta resolver. Nada entra no estoque
 * nem no financeiro antes do "Confirmar entrada" — e o botão só libera com
 * o checklist todo resolvido.
 */
export function InvoiceReview({
  preview,
  products,
  suppliers,
  moneyAccounts,
  onSupplierCreated,
  onProductCreated,
  onMoneyAccountCreated,
  onDone,
  onCancel,
}: {
  preview: PurchaseImportPreview;
  products: Product[];
  suppliers: Supplier[];
  moneyAccounts: MoneyAccount[];
  onSupplierCreated: (s: Supplier) => void;
  onProductCreated: (p: Product) => void;
  onMoneyAccountCreated: () => void | Promise<void>;
  onDone: (result: ConfirmPurchaseResult) => void;
  onCancel: () => void;
}) {
  const [supplierId, setSupplierId] = useState(preview.matchedSupplierId ?? "");
  const [newSupplier, setNewSupplier] = useState({
    name: preview.supplierNameGuess ?? "",
    document: preview.supplierDocumentGuess ?? "",
    phone: preview.supplierPhoneGuess ?? "",
  });
  const [creatingSupplier, setCreatingSupplier] = useState(false);
  const [invoiceNumber, setInvoiceNumber] = useState(preview.invoiceNumber ?? "");
  const [purchaseDate, setPurchaseDate] = useState(preview.purchaseDateGuess ?? today());
  const [rows, setRows] = useState<ReviewRow[]>(() => {
    // Sabores diferentes caindo no mesmo produto cadastrado: quase sempre falta cadastrar o sabor.
    const sameProduct = new Map<string, number>();
    for (const r of preview.rows) if (r.matchedProductId) sameProduct.set(r.matchedProductId, (sameProduct.get(r.matchedProductId) ?? 0) + 1);
    return preview.rows.map((r) => ({
      rawDescription: r.rawDescription,
      unit: r.unit ?? "un",
      noteQty: r.quantity,
      noteUnitCost: r.unitCost,
      pack: r.unitsPerPack && r.unitsPerPack > 0 ? r.unitsPerPack : 1,
      productId: r.matchedProductId ?? "",
      doubt:
        r.matchedProductId && (sameProduct.get(r.matchedProductId) ?? 0) > 1
          ? "outras linhas da nota caíram no mesmo produto (sabor diferente?)"
          : doubtOf(r),
      checked: false,
      catalogUnitCost: r.catalogUnitCost ?? null,
      barcode: r.barcode ?? null,
      remembered: !!r.rememberedFromSupplier,
    }));
  });
  const [creatingRow, setCreatingRow] = useState<number | null>(null);
  const [withdrawals, setWithdrawals] = useState<CashWithdrawalOption[]>([]);
  const [cashMovementId, setCashMovementId] = useState("");
  const guessed = guessPayment(preview.paymentHint);
  const [payMode, setPayMode] = useState<PayMode>(guessed.mode);
  const [method, setMethod] = useState(guessed.method);
  const [moneyAccountId, setMoneyAccountId] = useState(() => defaultAccountFor(guessed.method, moneyAccounts));
  const [dueDate, setDueDate] = useState("");
  const [totalAck, setTotalAck] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const productByName = useMemo(() => new Map(products.map((p) => [p.name.toLowerCase(), p])), [products]);

  const sum = rows.reduce((s, r) => s + r.noteQty * r.noteUnitCost, 0);
  const totalMismatch = preview.totalValue != null && preview.totalValue > 0 && Math.abs(sum - preview.totalValue) / preview.totalValue > 0.02;
  const withdrawal = withdrawals.find((w) => w.id === cashMovementId);
  const account = moneyAccounts.find((a) => a.id === moneyAccountId);
  const accountName = withdrawal ? `retirada do caixa (${withdrawal.accountName ?? "gaveta"})` : account?.name;
  // Não bloqueia (o saldo pode estar desatualizado), mas avisa: a gaveta não pode ficar negativa de verdade.
  const lowBalance = payMode === "ato" && !withdrawal && account != null && account.balance < sum;
  const withdrawalShort = !!withdrawal && withdrawal.remaining + 0.009 < sum;

  // Retiradas do caixa perto da data da nota: a compra pode ter sido paga com uma delas.
  useEffect(() => {
    let alive = true;
    listCashWithdrawals(purchaseDate)
      .then((list) => alive && setWithdrawals(list))
      .catch(() => alive && setWithdrawals([]));
    return () => {
      alive = false;
    };
  }, [purchaseDate]);

  function updateRow(i: number, patch: Partial<ReviewRow>) {
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  function chooseProduct(i: number, typed: string) {
    const p = productByName.get(typed.trim().toLowerCase());
    // Escolher o produto à mão já é a conferência: some o "incerto".
    updateRow(i, p ? { productId: p.id, doubt: null, checked: true, catalogUnitCost: p.costLast || null } : { productId: "" });
  }

  /** Divide a linha: cria outra logo abaixo (outro sabor/variação) para repartir a quantidade. */
  function splitRow(i: number) {
    setRows((prev) => {
      const r = prev[i];
      const half = r.noteQty >= 2 ? Math.floor(r.noteQty / 2) : 0;
      const copy: ReviewRow = { ...r, noteQty: half, productId: "", doubt: null, checked: false, catalogUnitCost: null, barcode: null, remembered: false };
      const next = [...prev];
      next[i] = { ...r, noteQty: r.noteQty - half };
      next.splice(i + 1, 0, copy);
      return next;
    });
  }

  function changeMethod(m: string) {
    setMethod(m);
    if (m !== "retirada") setCashMovementId("");
    else if (!cashMovementId && withdrawals.length === 1) setCashMovementId(withdrawals[0].id);
    if (payMode === "ato") setMoneyAccountId(defaultAccountFor(m, moneyAccounts));
  }

  async function handleCreateSupplier() {
    setCreatingSupplier(true);
    setError(null);
    try {
      const s = await createSupplier({ name: newSupplier.name.trim(), document: newSupplier.document.trim(), phone: newSupplier.phone.trim() || null });
      onSupplierCreated(s);
      setSupplierId(s.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível cadastrar o fornecedor");
    } finally {
      setCreatingSupplier(false);
    }
  }

  // ---- Checklist: tudo que precisa estar resolvido antes de confirmar ----
  const unmatched = rows.filter((r) => !r.productId).length;
  const doubtful = rows.filter((r) => r.productId && r.doubt && !r.checked).length;
  const badValues = rows.filter((r) => !(r.noteQty > 0) || !(r.noteUnitCost >= 0) || !(r.pack > 0)).length;
  const checklist = [
    { ok: !!supplierId, label: supplierId ? "Fornecedor definido" : "Escolha ou cadastre o fornecedor" },
    { ok: rows.length > 0, label: rows.length > 0 ? `${rows.length} ${rows.length === 1 ? "item" : "itens"} na nota` : "A nota precisa de pelo menos 1 item" },
    { ok: unmatched === 0, label: unmatched === 0 ? "Todos os itens ligados a um produto" : `${unmatched} ${unmatched === 1 ? "item sem produto" : "itens sem produto"}: escolha ou remova` },
    { ok: doubtful === 0, label: doubtful === 0 ? "Itens incertos conferidos" : `${doubtful} ${doubtful === 1 ? "item para conferir" : "itens para conferir"}` },
    { ok: badValues === 0, label: badValues === 0 ? "Quantidades e valores preenchidos" : `${badValues} ${badValues === 1 ? "item com valor inválido" : "itens com valor inválido"}` },
    {
      ok: !totalMismatch || totalAck,
      label: !totalMismatch ? "Soma dos itens bate com o total da nota" : `Soma (${brl(sum)}) diferente do total da nota (${brl(preview.totalValue ?? 0)})`,
    },
    {
      ok: payMode === "ato" ? (method === "retirada" ? !!cashMovementId && !withdrawalShort : !!moneyAccountId) : !!dueDate,
      label:
        payMode === "ato"
          ? withdrawalShort
            ? "A retirada escolhida é menor que a compra"
            : method === "retirada" && !cashMovementId
              ? "Escolha a retirada do caixa que pagou"
            : moneyAccountId || cashMovementId
              ? `Pago no ato: sai de ${accountName}`
              : "Diga de onde saiu o dinheiro"
          : dueDate
            ? "Vencimento definido"
            : "Informe o vencimento",
    },
  ];
  const ready = checklist.every((c) => c.ok);

  async function confirm() {
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      const result = await createPurchase({
        supplierId,
        invoiceNumber: invoiceNumber || null,
        purchaseDate,
        source: "ocr_photo",
        payNow: payMode === "ato",
        paymentMethod: method === "retirada" ? "dinheiro" : method,
        moneyAccountId: payMode === "ato" && method !== "retirada" ? moneyAccountId : null,
        cashMovementId: payMode === "ato" && method === "retirada" ? cashMovementId : null,
        dueDate: payMode === "prazo" ? dueDate : null,
        items: rows.map((r) => ({
          productId: r.productId,
          quantity: Number((r.noteQty * r.pack).toFixed(3)),
          unitCost: Number((r.noteUnitCost / r.pack).toFixed(4)),
          rawDescription: r.rawDescription,
          unitsPerPack: r.pack,
        })),
      });
      onDone(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao registrar a compra");
    } finally {
      setSaving(false);
    }
  }

  const stockUnits = rows.reduce((s, r) => s + r.noteQty * r.pack, 0);

  return (
    <section className="card space-y-6 p-5" aria-label="Conferência da nota">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="section-title text-base">Conferência da nota</h2>
          <p className="text-sm text-muted">Confira o que a IA leu. Nada entra no estoque nem no financeiro antes de você confirmar.</p>
        </div>
        <button type="button" onClick={onCancel} className="btn-ghost btn-sm">
          <X size={15} aria-hidden /> Descartar
        </button>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0 space-y-6">
          {/* 1. Fornecedor e nota */}
          <fieldset className="space-y-3">
            <legend className="section-title mb-2">1. Fornecedor e nota</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs text-muted sm:col-span-3">
                Fornecedor {preview.supplierNameGuess && <span>(na nota: <b className="text-zinc-700">{preview.supplierNameGuess}</b>)</span>}
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="mt-1 w-full rounded border px-3 py-2 text-sm text-zinc-900">
                  <option value="">{suppliers.length ? "Escolha o fornecedor..." : "Nenhum fornecedor cadastrado"}</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              {!supplierId && (
                <div className="space-y-2 rounded-lg border border-dashed p-3 sm:col-span-3" style={{ background: "var(--surface-sunken)" }}>
                  <p className="text-xs font-medium text-zinc-700">Fornecedor novo? Cadastre aqui mesmo:</p>
                  <div className="grid gap-2 sm:grid-cols-[2fr_1.3fr_1fr_auto]">
                    <input placeholder="Nome" value={newSupplier.name} onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })} className="rounded border px-3 py-2 text-sm" />
                    <input placeholder="CNPJ ou CPF" value={newSupplier.document} onChange={(e) => setNewSupplier({ ...newSupplier, document: e.target.value })} className="rounded border px-3 py-2 text-sm" />
                    <input placeholder="Telefone" value={newSupplier.phone} onChange={(e) => setNewSupplier({ ...newSupplier, phone: e.target.value })} className="rounded border px-3 py-2 text-sm" />
                    <button
                      type="button"
                      onClick={handleCreateSupplier}
                      disabled={creatingSupplier || !newSupplier.name.trim() || !newSupplier.document.trim()}
                      className="btn-secondary"
                    >
                      {creatingSupplier ? "Salvando..." : "Cadastrar"}
                    </button>
                  </div>
                </div>
              )}
              <label className="block text-xs text-muted">
                Número da nota
                <input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} className="mt-1 w-full rounded border px-3 py-2 text-sm text-zinc-900" />
              </label>
              <label className="block text-xs text-muted">
                Data da compra
                <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="mt-1 w-full rounded border px-3 py-2 text-sm text-zinc-900" />
              </label>
              <div className="text-xs text-muted">
                Total da nota
                <p className="mt-1 py-2 text-base font-semibold tabular-nums text-zinc-900">{preview.totalValue != null ? brl(preview.totalValue) : "não lido"}</p>
              </div>
            </div>
          </fieldset>

          {/* 2. Itens */}
          <fieldset className="space-y-3">
            <legend className="section-title mb-2">2. Itens</legend>
            <datalist id="invoice-products">
              {products.map((p) => (
                <option key={p.id} value={p.name} />
              ))}
            </datalist>
            <ul className="space-y-2">
              {rows.map((r, i) => {
                const product = productById.get(r.productId);
                const stockQty = r.noteQty * r.pack;
                const stockCost = r.pack > 0 ? r.noteUnitCost / r.pack : 0;
                const needsCheck = !!r.productId && !!r.doubt && !r.checked;
                const tone = !r.productId ? "var(--danger)" : needsCheck ? "var(--warning)" : "var(--border)";
                return (
                  <li key={i} className="rounded-lg border p-3" style={{ borderLeft: `4px solid ${tone}` }}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium">{r.rawDescription}</p>
                      <span className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          onClick={() => splitRow(i)}
                          className="btn-ghost btn-sm !px-1.5 text-xs"
                          title="Dividir em outro sabor/variação"
                        >
                          <Split size={14} aria-hidden /> Dividir
                        </button>
                        <button type="button" onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))} className="btn-ghost btn-sm !px-1.5" aria-label={`Remover ${r.rawDescription}`}>
                          <Trash2 size={14} aria-hidden />
                        </button>
                      </span>
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-[2.2fr_0.8fr_1fr_0.8fr]">
                      <label className="block text-xs text-muted">
                        Produto no sistema
                        <input
                          list="invoice-products"
                          defaultValue={product?.name ?? ""}
                          key={r.productId || `vazio-${i}`}
                          onBlur={(e) => chooseProduct(i, e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), chooseProduct(i, (e.target as HTMLInputElement).value))}
                          placeholder="Digite para buscar o produto..."
                          className="mt-1 w-full rounded border px-2 py-1.5 text-sm text-zinc-900"
                        />
                      </label>
                      <label className="block text-xs text-muted">
                        Qtd ({r.unit})
                        <input type="number" step="0.001" min="0" value={r.noteQty} onChange={(e) => updateRow(i, { noteQty: Number(e.target.value) })} className="mt-1 w-full rounded border px-2 py-1.5 text-sm tabular-nums text-zinc-900" />
                      </label>
                      <label className="block text-xs text-muted">
                        Valor por {r.unit}
                        <input type="number" step="0.01" min="0" value={r.noteUnitCost} onChange={(e) => updateRow(i, { noteUnitCost: Number(e.target.value) })} className="mt-1 w-full rounded border px-2 py-1.5 text-sm tabular-nums text-zinc-900" />
                      </label>
                      <label className="block text-xs text-muted">
                        Un. por {r.unit}
                        <input type="number" step="1" min="1" value={r.pack} onChange={(e) => updateRow(i, { pack: Number(e.target.value) })} className="mt-1 w-full rounded border px-2 py-1.5 text-sm tabular-nums text-zinc-900" />
                      </label>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      {r.remembered && r.productId && (
                        <span className="w-full font-medium" style={{ color: "var(--success)" }}>
                          ✓ Lembrado das notas anteriores deste fornecedor (produto e embalagem)
                        </span>
                      )}
                      {r.productId && r.catalogUnitCost && Math.abs(stockCost - r.catalogUnitCost) / r.catalogUnitCost > 0.01 && (
                        <span className="w-full font-medium" style={{ color: "var(--warning)" }}>
                          Custo mudou: era {brl(r.catalogUnitCost)}, agora {brl(stockCost)} ({stockCost > r.catalogUnitCost ? "+" : ""}
                          {(((stockCost - r.catalogUnitCost) / r.catalogUnitCost) * 100).toFixed(1).replace(".", ",")}%)
                        </span>
                      )}
                      <span className="text-muted">
                        Entra no estoque: <b className="text-zinc-900">+{qty(stockQty)} un a {brl(stockCost)}</b>
                        {r.catalogUnitCost ? <> · cadastro hoje {brl(r.catalogUnitCost)}</> : null} · total {brl(r.noteQty * r.noteUnitCost)}
                      </span>
                      {!r.productId && creatingRow !== i && (
                        <span className="flex items-center gap-2 font-medium" style={{ color: "var(--danger)" }}>
                          Escolha o produto ou
                          <button type="button" onClick={() => setCreatingRow(i)} className="btn-secondary btn-sm">
                            <Plus size={13} aria-hidden /> Cadastrar produto novo
                          </button>
                        </span>
                      )}
                      {r.productId && creatingRow !== i && (
                        <button type="button" onClick={() => setCreatingRow(i)} className="btn-secondary btn-sm">
                          <Plus size={13} aria-hidden /> Não é esse? Cadastrar novo
                        </button>
                      )}
                      {r.productId && r.doubt && (
                        <label className="flex items-center gap-1.5 font-medium" style={{ color: r.checked ? "var(--success)" : "var(--warning)" }}>
                          <input type="checkbox" checked={r.checked} onChange={(e) => updateRow(i, { checked: e.target.checked })} />
                          {r.checked ? "Conferido" : `Confira: ${r.doubt}`}
                        </label>
                      )}
                    </div>
                    {creatingRow === i && (
                      <NewProductForm
                        row={r}
                        stockCost={stockCost}
                        onCancel={() => setCreatingRow(null)}
                        onCreated={(p) => {
                          onProductCreated(p);
                          updateRow(i, { productId: p.id, doubt: null, checked: true, catalogUnitCost: p.costLast || null });
                          setCreatingRow(null);
                        }}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </fieldset>

          {/* 3. Pagamento */}
          <fieldset className="space-y-3">
            <legend className="section-title mb-2">3. Pagamento</legend>
            {preview.paymentHint && <p className="text-xs text-muted">Na nota: “{preview.paymentHint}”</p>}
            <div className="inline-flex rounded-lg border p-1" role="radiogroup" aria-label="Quando foi pago">
              {(["ato", "prazo"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={payMode === m}
                  onClick={() => {
                    setPayMode(m);
                    const first = (m === "ato" ? ATO_METHODS : PRAZO_METHODS)[0].value;
                    setMethod(first);
                    if (m === "ato") setMoneyAccountId(defaultAccountFor(first, moneyAccounts));
                  }}
                  className={`rounded-md px-4 py-1.5 text-sm font-medium ${payMode === m ? "bg-[var(--color-brand-accent)] text-[var(--color-brand-primary)]" : "text-zinc-600"}`}
                >
                  {m === "ato" ? "Pago no ato" : "A prazo"}
                </button>
              ))}
            </div>
            {payMode === "ato" && method === "dinheiro" && withdrawals.length > 0 && (
              <p className="text-xs" style={{ color: "var(--warning)" }}>
                Teve {withdrawals.length === 1 ? "1 retirada" : `${withdrawals.length} retiradas`} do caixa nesses dias. Se o dinheiro saiu de uma
                delas, escolha &quot;Retirada do caixa (PDV)&quot; na forma de pagamento — senão a gaveta desconta duas vezes.
              </p>
            )}
            {payMode === "ato" && method === "retirada" && (
              <label className="block text-xs text-muted">
                Qual retirada do caixa pagou esta compra?
                {withdrawals.length === 0 && (
                  <span className="mt-1 block font-medium" style={{ color: "var(--warning)" }}>
                    Nenhuma retirada do caixa com saldo nos últimos 90 dias. Confira se a retirada foi feita no PDV (Caixa → Retirada) e se o
                    caixa já sincronizou.
                  </span>
                )}
                <select
                  value={cashMovementId}
                  onChange={(e) => setCashMovementId(e.target.value)}
                  className="mt-1 w-full rounded border px-3 py-2 text-sm text-zinc-900"
                  disabled={withdrawals.length === 0}
                >
                  <option value="">Escolha a retirada...</option>
                  {withdrawals.map((w) => (
                    <option key={w.id} value={w.id}>
                      {new Date(w.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · saldo{" "}
                      {brl(w.remaining)}
                      {w.remaining < w.amount ? ` de ${brl(w.amount)}` : ""}
                      {w.description ? ` · ${w.description}` : ""}
                      {w.terminalLabel ? ` · ${w.terminalLabel}` : ""}
                      {w.employeeName ? ` (${w.employeeName})` : ""}
                    </option>
                  ))}
                </select>
                {withdrawal && !withdrawalShort && (
                  <span className="mt-1 block text-zinc-600">
                    A compra é abatida dessa retirada: o dinheiro sai {withdrawal.kind === "expense" ? "da gaveta" : `de ${withdrawal.accountName ?? "onde a retirada foi"}`} uma vez só.
                    {withdrawal.remaining - sum > 0.009 ? ` Sobra ${brl(withdrawal.remaining - sum)} de saldo para as próximas compras.` : " A retirada fica toda usada."}
                  </span>
                )}
                {withdrawalShort && (
                  <span className="mt-1 flex items-center gap-1 font-medium" style={{ color: "var(--warning)" }}>
                    <AlertTriangle size={13} aria-hidden /> O saldo da retirada ({brl(withdrawal!.remaining)}) é menor que a compra ({brl(sum)}).
                  </span>
                )}
              </label>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-muted">
                Forma de pagamento
                <select value={method} onChange={(e) => changeMethod(e.target.value)} className="mt-1 w-full rounded border px-3 py-2 text-sm text-zinc-900">
                  {(payMode === "ato" ? ATO_METHODS : PRAZO_METHODS).map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
              {payMode === "ato" && method === "retirada" ? null : payMode === "ato" ? (
                <label className="block text-xs text-muted">
                  Saiu de
                  <MoneyAccountSelect
                    accounts={moneyAccounts}
                    value={moneyAccountId}
                    onChange={setMoneyAccountId}
                    onCreated={onMoneyAccountCreated}
                    showBalance
                    suggestKind={method === "credit" ? "credit_card" : "bank"}
                    className="mt-1 w-full rounded border px-3 py-2 text-sm text-zinc-900"
                  />
                  {lowBalance && (
                    <span className="mt-1 flex items-center gap-1 font-medium" style={{ color: "var(--warning)" }}>
                      <AlertTriangle size={13} aria-hidden /> Saldo de {brl(account!.balance)} não cobre a compra: confira de onde saiu.
                    </span>
                  )}
                </label>
              ) : (
                <label className="block text-xs text-muted">
                  {method === "credit" ? "Vencimento da fatura" : "Vencimento"}
                  <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="mt-1 w-full rounded border px-3 py-2 text-sm text-zinc-900" />
                </label>
              )}
            </div>
          </fieldset>
        </div>

        {/* Checklist + confirmação */}
        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <div className="rounded-xl border p-4" style={{ background: "var(--surface-sunken)" }}>
            <p className="section-title mb-3">Antes de confirmar</p>
            <ul className="space-y-2 text-sm">
              {checklist.map((c, i) => (
                <li key={i} className="flex gap-2">
                  {c.ok ? (
                    <CheckCircle2 size={17} className="mt-0.5 shrink-0" style={{ color: "var(--success)" }} aria-label="ok" />
                  ) : (
                    <Circle size={17} className="mt-0.5 shrink-0" style={{ color: "var(--warning)" }} aria-label="pendente" />
                  )}
                  <span className={c.ok ? "text-zinc-700" : "font-medium text-zinc-900"}>{c.label}</span>
                </li>
              ))}
            </ul>
            {totalMismatch && (
              <label className="mt-3 flex items-start gap-2 text-xs text-zinc-700">
                <input type="checkbox" checked={totalAck} onChange={(e) => setTotalAck(e.target.checked)} className="mt-0.5" />
                Conferi os valores: a diferença do total está certa (frete, desconto...)
              </label>
            )}
          </div>

          <div className="space-y-1 text-sm">
            <p className="flex justify-between">
              <span className="text-muted">Entrada no estoque</span>
              <b className="tabular-nums">{qty(stockUnits)} un</b>
            </p>
            <p className="flex justify-between">
              <span className="text-muted">Valor da compra</span>
              <b className="tabular-nums">{brl(sum)}</b>
            </p>
          </div>

          {error && (
            <p className="flex items-start gap-1.5 text-sm" style={{ color: "var(--danger)" }} role="alert">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden /> {error}
            </p>
          )}
          <button type="button" onClick={confirm} disabled={!ready || saving} className="btn-brand w-full">
            <Check size={16} aria-hidden /> {saving ? "Registrando..." : "Confirmar entrada da nota"}
          </button>
          {!ready && <p className="text-center text-xs text-muted">Resolva os itens pendentes para liberar.</p>}
        </aside>
      </div>
    </section>
  );
}

/** Cadastro rápido do produto que veio na nota e não existe no sistema. */
function NewProductForm({
  row,
  stockCost,
  onCreated,
  onCancel,
}: {
  row: ReviewRow;
  stockCost: number;
  onCreated: (p: Product) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(() => suggestName(row.rawDescription));
  const [price, setPrice] = useState("");
  const [barcode, setBarcode] = useState(row.barcode ?? "");
  const [noBarcode, setNoBarcode] = useState(!row.barcode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const priceSale = Number(price.replace(",", "."));
    if (!name.trim()) return setError("Informe o nome.");
    if (!(priceSale > 0)) return setError("Informe o preço de venda.");
    if (!noBarcode && !barcode.trim()) return setError("Informe o código de barras ou marque \"não tem\".");
    setBusy(true);
    setError(null);
    try {
      const p = await createProduct({
        name: name.trim(),
        unit: "un",
        costLast: Math.max(Number(stockCost.toFixed(4)), 0.01),
        priceSale,
        stockMin: 0,
        barcodes: noBarcode ? [] : [barcode.trim()],
        noBarcode,
      });
      onCreated(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível cadastrar o produto");
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-2 rounded-lg border border-dashed p-3" style={{ background: "var(--surface-sunken)" }}>
      <p className="text-xs font-medium text-zinc-700">
        Cadastrar produto novo · custo da nota: {brl(stockCost)} por unidade (o resto você completa depois em Produtos)
      </p>
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1.4fr]">
        <label className="block text-xs text-muted">
          Nome
          <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded border px-2 py-1.5 text-sm text-zinc-900" />
        </label>
        <label className="block text-xs text-muted">
          Preço de venda
          <input
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="0,00"
            className="mt-1 w-full rounded border px-2 py-1.5 text-sm tabular-nums text-zinc-900"
          />
        </label>
        <label className="block text-xs text-muted">
          Código de barras
          <input
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            disabled={noBarcode}
            className="mt-1 w-full rounded border px-2 py-1.5 text-sm text-zinc-900 disabled:bg-zinc-100"
          />
          <span className="mt-1 flex items-center gap-1.5">
            <input type="checkbox" checked={noBarcode} onChange={(e) => setNoBarcode(e.target.checked)} /> não tem código
          </span>
        </label>
      </div>
      {error && <p className="text-xs" style={{ color: "var(--danger)" }}>{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={busy} className="btn-brand btn-sm">
          {busy ? "Salvando..." : "Cadastrar e usar nesta linha"}
        </button>
        <button type="button" onClick={onCancel} className="btn-ghost btn-sm">
          Cancelar
        </button>
      </div>
    </div>
  );
}
