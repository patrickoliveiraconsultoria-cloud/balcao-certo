import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { PaymentPanel } from "../components/PaymentPanel";
import { ReceiptModal, type ReceiptData } from "../components/Receipt";
import { useToast } from "../components/Toast";
import type { CartLine, CustomerSummary, PaymentInput, Product, SaleSummary, UserSession } from "../types";
import { brl } from "../format";
import { IconCheck, IconClose } from "../components/Icons";

export function SaleScreen({ session }: { session: UserSession }) {
  const [query, setQuery] = useState("");
  const [quantityInput, setQuantityInput] = useState("1");
  const [results, setResults] = useState<Product[]>([]);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [quickProducts, setQuickProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [saleType, setSaleType] = useState<"avulsa" | "comanda">("avulsa");
  const [tabLabel, setTabLabel] = useState("");
  const [payments, setPayments] = useState<PaymentInput[]>([]);

  const [fiadoCustomer, setFiadoCustomer] = useState<CustomerSummary | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [lastSale, setLastSale] = useState<ReceiptData | null>(null);
  const [showReceipt, setShowReceipt] = useState(false);
  // Troco da venda em andamento (vem do painel de pagamento) e o resultado da
  // última venda: o troco fica em destaque até o próximo item ser passado —
  // antes ele sumia no exato momento em que o operador ia contar o dinheiro.
  const [changeDue, setChangeDue] = useState<number | null>(null);
  const [finished, setFinished] = useState<{ total: number; change: number | null } | null>(null);
  // Ref além do state: o atalho F10 roda um handler registrado antes do troco
  // ser calculado; lendo da ref ele sempre vê o valor atual.
  const changeDueRef = useRef<number | null>(null);
  function handleChangeDue(change: number | null) {
    changeDueRef.current = change;
    setChangeDue(change);
  }
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    inputRef.current?.focus();
    invoke<Product[]>("list_quick_products").then(setQuickProducts);
  }, []);

  const total = cart.reduce((sum, line) => sum + line.quantity * line.unitPrice - line.discount, 0);
  const paid = payments.reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(0, total - paid);
  const canFinalize = cart.length > 0 && (saleType === "comanda" || remaining <= 0.005) && cart.every((l) => l.quantity > 0);

  // F10 finaliza de qualquer lugar da tela; Enter com a busca vazia também
  // (o leitor de código manda Enter com texto, então não confunde).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "F10") {
        e.preventDefault();
        if (canFinalize) finalizeSale();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canFinalize, cart, payments, saleType, tabLabel, fiadoCustomer, changeDue]);

  async function handleSearchChange(value: string) {
    setQuery(value);
    setHighlightedIndex(0);
    if (value.trim().length < 2) {
      setResults([]);
      return;
    }
    const found = await invoke<Product[]>("search_products", { query: value });
    setResults(found);
  }

  // A USB/HID barcode scanner just types the code fast and sends Enter —
  // this handles that, manually typing + Enter (pega a opção destacada,
  // não só a primeira), e navegação por seta ↑/↓ na lista de resultados.
  async function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (results.length > 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setHighlightedIndex((prev) => {
        const next = e.key === "ArrowDown" ? prev + 1 : prev - 1;
        return Math.max(0, Math.min(results.length - 1, next));
      });
      return;
    }

    if (e.key === "Escape") {
      setQuery("");
      setResults([]);
      return;
    }
    if (e.key === "Enter" && query.trim().length === 0) {
      e.preventDefault();
      if (canFinalize) finalizeSale();
      return;
    }
    if (e.key !== "Enter") return;

    if (results.length > 0) {
      addToCart(results[highlightedIndex] ?? results[0]);
      return;
    }

    const found = await invoke<Product[]>("search_products", { query });
    if (found.length > 0) {
      addToCart(found[0]);
    } else {
      setMessage(`Nenhum produto com o código ou nome "${query}". Confira o código ou busque pelo nome.`);
    }
    setQuery("");
    setResults([]);
  }

  // Quantidade digitada ao lado da busca vale só pro próximo produto
  // adicionado (bipado, buscado ou tocado na grade) — depois volta pra 1,
  // pra não grudar sem querer no próximo item.
  function addToCart(product: Product) {
    const qty = Number(quantityInput.replace(",", ".")) || 1;
    setFinished(null);
    setMessage(null);
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        return prev.map((l) => (l.product.id === product.id ? { ...l, quantity: l.quantity + qty } : l));
      }
      return [...prev, { product, quantity: qty, unitPrice: product.priceSale, discount: 0 }];
    });
    setQuery("");
    setResults([]);
    setHighlightedIndex(0);
    setQuantityInput("1");
    inputRef.current?.focus();
  }

  function updateQuantity(productId: string, quantity: number) {
    if (!Number.isFinite(quantity) || quantity < 0) return;
    setCart((prev) => prev.map((l) => (l.product.id === productId ? { ...l, quantity } : l)));
  }

  function removeLine(productId: string) {
    setCart((prev) => prev.filter((l) => l.product.id !== productId));
  }

  async function finalizeSale() {
    setMessage(null);
    try {
      if (saleType === "comanda") {
        const summary = await invoke<SaleSummary>("create_sale", {
          request: {
            employeeId: session.id,
            customerId: null,
            type: "comanda",
            tabLabel: tabLabel || "Comanda",
            items: cart.map(toItemInput),
            payments: [],
            closeNow: false,
          },
        });
        toast(`Comanda "${tabLabel || "Comanda"}" aberta: total parcial ${brl(summary.total)}`, "success");
      } else {
        if (paid < total) {
          setMessage("O total pago é menor que o valor da venda.");
          return;
        }
        const summary = await invoke<SaleSummary>("create_sale", {
          request: {
            employeeId: session.id,
            customerId: fiadoCustomer?.id ?? null,
            type: "avulsa",
            tabLabel: null,
            items: cart.map(toItemInput),
            payments,
            closeNow: true,
          },
        });
        const change = changeDueRef.current;
        toast(change ? `Venda finalizada: troco de ${brl(change)}` : `Venda finalizada: ${brl(summary.total)}`, "success");
        setFinished({ total: summary.total, change });
        setLastSale({
          saleId: summary.saleId,
          closedAt: new Date().toISOString(),
          employeeName: session.name,
          items: cart,
          payments,
          total,
        });
      }
      setCart([]);
      setPayments([]);
      setFiadoCustomer(null);
      setTabLabel("");
      setShowReceipt(false);
    } catch (err) {
      // Comandos Tauri com Result<T, String> rejeitam com a string crua, não
      // um Error — "err instanceof Error" nunca é true aqui, e por isso a
      // mensagem real do erro nunca aparecia (sempre caía no texto genérico).
      const text = typeof err === "string" ? err : err instanceof Error ? err.message : "Erro ao finalizar venda";
      setMessage(text);
      toast(text, "error");
    } finally {
      inputRef.current?.focus();
    }
  }

  const justFinished = cart.length === 0 && lastSale !== null;

  return (
    <>
      {showReceipt && lastSale && <ReceiptModal sale={lastSale} onClose={() => setShowReceipt(false)} />}
      <div style={{ display: "flex", gap: 20, padding: 20 }}>
      <div style={{ flex: 2 }} className="stack">
        <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
          <input
            type="number"
            min={1}
            step={1}
            value={quantityInput}
            onChange={(e) => setQuantityInput(e.target.value)}
            title="Quantidade do próximo produto"
            style={{ width: 70, fontSize: "1.1rem", padding: "14px 10px", textAlign: "center" }}
          />
          <div style={{ position: "relative", flex: 1 }}>
            <input
              ref={inputRef}
              placeholder="Bipe o código de barras ou digite o nome..."
              value={query}
              onChange={(e) => handleSearchChange(e.target.value)}
              onKeyDown={handleKeyDown}
              style={{ width: "100%", fontSize: "1.1rem", padding: "14px 16px" }}
              autoFocus
            />
            {results.length > 0 && (
              <div
                className="card"
                style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 10, padding: 6, marginTop: 4 }}
              >
                {results.map((p, i) => (
                  <button
                    key={p.id}
                    className="btn-ghost"
                    onClick={() => addToCart(p)}
                    onMouseEnter={() => setHighlightedIndex(i)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      display: "flex",
                      justifyContent: "space-between",
                      background: i === highlightedIndex ? "var(--surface-muted)" : undefined,
                      borderColor: i === highlightedIndex ? "var(--brand-accent)" : undefined,
                    }}
                  >
                    <span>{p.name}</span>
                    <span style={{ color: "var(--text-muted)" }}>
                      {brl(p.priceSale)} · estoque {p.stockQty}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {quickProducts.length > 0 && (
          <div className="product-grid">
            {quickProducts.map((p) => (
              <button key={p.id} className="product-tile" onClick={() => addToCart(p)}>
                <span className="name">{p.name}</span>
                <span className="price">{brl(p.priceSale)}</span>
              </button>
            ))}
          </div>
        )}

        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <table>
            <thead>
              <tr>
                <th>Produto</th>
                <th>Qtd</th>
                <th>Unitário</th>
                <th>Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {cart.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: 24 }}>
                    Carrinho vazio — bipe ou toque um produto pra começar.
                  </td>
                </tr>
              )}
              {cart.map((line) => (
                <tr key={line.product.id}>
                  <td>{line.product.name}</td>
                  <td>
                    <input
                      type="number"
                      min={0.001}
                      step={1}
                      value={line.quantity}
                      onChange={(e) => updateQuantity(line.product.id, Number(e.target.value))}
                      style={{ width: 64 }}
                    />
                  </td>
                  <td>{brl(line.unitPrice)}</td>
                  <td style={{ fontWeight: 600 }}>{brl((line.quantity * line.unitPrice - line.discount))}</td>
                  <td>
                    <button className="btn-ghost" onClick={() => removeLine(line.product.id)} aria-label={`Tirar ${line.product.name} da venda`} title="Tirar da venda">
                      <IconClose />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      </div>

      <div style={{ flex: 1, minWidth: 340 }} className="card stack">
        {finished && cart.length === 0 ? (
          <div className="sale-display sale-display--done" role="status" aria-live="polite">
            <span className="sale-display__label">
              <IconCheck /> {finished.change ? "Troco" : "Venda concluída"}
            </span>
            <strong className="sale-display__value">{brl(finished.change ?? finished.total)}</strong>
            <span className="sale-display__hint">{finished.change ? `Venda de ${brl(finished.total)}` : "Sem troco"}. Passe o próximo item para começar outra venda.</span>
          </div>
        ) : (
          <div className="sale-display" aria-live="polite">
            <span className="sale-display__label">{saleType === "avulsa" && paid > 0 && remaining > 0.005 ? "Falta pagar" : "Total"}</span>
            <strong className="sale-display__value">{brl(saleType === "avulsa" && paid > 0 && remaining > 0.005 ? remaining : total)}</strong>
            {saleType === "avulsa" && paid > 0 && remaining > 0.005 && <span className="sale-display__hint">de {brl(total)}</span>}
          </div>
        )}
        <div className="row" style={{ gap: 16 }}>
          <label style={{ margin: 0, display: "flex", alignItems: "center", gap: 6, fontWeight: 500, color: "var(--text)" }}>
            <input type="radio" checked={saleType === "avulsa"} onChange={() => setSaleType("avulsa")} /> Venda avulsa
          </label>
          <label style={{ margin: 0, display: "flex", alignItems: "center", gap: 6, fontWeight: 500, color: "var(--text)" }}>
            <input type="radio" checked={saleType === "comanda"} onChange={() => setSaleType("comanda")} /> Comanda
          </label>
        </div>

        {justFinished && (
          <div className="card row" style={{ justifyContent: "space-between", background: "var(--surface-muted)" }}>
            <span style={{ color: "var(--text-muted)" }}>Venda anterior concluída</span>
            <button className="btn-ghost" onClick={() => setShowReceipt(true)}>
              Gerar recibo
            </button>
          </div>
        )}

        {saleType === "comanda" ? (
          <input
            placeholder="Nome do cliente / mesa"
            value={tabLabel}
            onChange={(e) => setTabLabel(e.target.value)}
            style={{ width: "100%" }}
          />
        ) : (
          <PaymentPanel
            total={total}
            payments={payments}
            onPaymentsChange={setPayments}
            fiadoCustomer={fiadoCustomer}
            onFiadoCustomerChange={setFiadoCustomer}
            onChangeDue={handleChangeDue}
          />
        )}

        <button
          className="btn-primary"
          onClick={finalizeSale}
          disabled={!canFinalize}
          style={{ marginTop: "auto" }}
        >
          {saleType === "comanda" ? "Abrir / lançar na comanda" : "Finalizar venda"}
          <span className="shortcut">F10</span>
        </button>

        {message && (
          <p role="alert" style={{ color: "var(--danger)", fontWeight: 600, margin: 0 }}>
            {message}
          </p>
        )}
      </div>
      </div>
    </>
  );
}

function toItemInput(line: CartLine) {
  return {
    productId: line.product.id,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discount: line.discount,
  };
}
