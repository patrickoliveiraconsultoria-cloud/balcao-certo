import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { PaymentPanel } from "../components/PaymentPanel";
import { ReceiptModal, type ReceiptData } from "../components/Receipt";
import { useToast } from "../components/Toast";
import type { CartLine, CustomerSummary, PaymentInput, Product, SaleSummary, UserSession } from "../types";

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
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    inputRef.current?.focus();
    invoke<Product[]>("list_quick_products").then(setQuickProducts);
  }, []);

  const total = cart.reduce((sum, line) => sum + line.quantity * line.unitPrice - line.discount, 0);
  const paid = payments.reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(0, total - paid);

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

    if (e.key !== "Enter" || query.trim().length === 0) return;

    if (results.length > 0) {
      addToCart(results[highlightedIndex] ?? results[0]);
      return;
    }

    const found = await invoke<Product[]>("search_products", { query });
    if (found.length > 0) {
      addToCart(found[0]);
    } else {
      setMessage(`Nenhum produto encontrado para "${query}"`);
    }
    setQuery("");
    setResults([]);
  }

  // Quantidade digitada ao lado da busca vale só pro próximo produto
  // adicionado (bipado, buscado ou tocado na grade) — depois volta pra 1,
  // pra não grudar sem querer no próximo item.
  function addToCart(product: Product) {
    const qty = Number(quantityInput.replace(",", ".")) || 1;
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
        toast(`Comanda aberta (#${summary.saleId.slice(0, 8)}) — total parcial R$ ${summary.total.toFixed(2)}`, "success");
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
        toast(`Venda finalizada — total R$ ${summary.total.toFixed(2)}`, "success");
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
                      R$ {p.priceSale.toFixed(2)} · estoque {p.stockQty}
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
                <span className="price">R$ {p.priceSale.toFixed(2)}</span>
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
                  <td>R$ {line.unitPrice.toFixed(2)}</td>
                  <td style={{ fontWeight: 600 }}>R$ {(line.quantity * line.unitPrice - line.discount).toFixed(2)}</td>
                  <td>
                    <button className="btn-ghost" onClick={() => removeLine(line.product.id)}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ color: "var(--text-muted)", fontWeight: 600 }}>Total</span>
          <span style={{ fontSize: "1.8rem", fontWeight: 700, color: "var(--brand-primary)" }}>
            R$ {total.toFixed(2)}
          </span>
        </div>
      </div>

      <div style={{ flex: 1, minWidth: 340 }} className="card stack">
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
          />
        )}

        <button
          className="btn-primary"
          onClick={finalizeSale}
          disabled={cart.length === 0 || (saleType === "avulsa" && remaining > 0)}
          style={{ marginTop: "auto" }}
        >
          {saleType === "comanda" ? "Abrir / lançar na comanda" : "Finalizar venda"}
        </button>

        {message && <p style={{ color: "var(--brand-primary)", fontWeight: 500 }}>{message}</p>}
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
