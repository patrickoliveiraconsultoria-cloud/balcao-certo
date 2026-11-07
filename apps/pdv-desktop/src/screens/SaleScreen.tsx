import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import type { CartLine, PaymentInput, Product, SaleSummary, UserSession } from "../types";

const PAYMENT_METHODS: { value: PaymentInput["method"]; label: string }[] = [
  { value: "cash", label: "Dinheiro" },
  { value: "debit", label: "Débito" },
  { value: "credit", label: "Crédito" },
  { value: "pix", label: "Pix" },
];

export function SaleScreen({ session }: { session: UserSession }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [saleType, setSaleType] = useState<"avulsa" | "comanda">("avulsa");
  const [tabLabel, setTabLabel] = useState("");
  const [payments, setPayments] = useState<PaymentInput[]>([]);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentInput["method"]>("cash");
  const [message, setMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const total = cart.reduce((sum, line) => sum + line.quantity * line.unitPrice - line.discount, 0);
  const paid = payments.reduce((sum, p) => sum + p.amount, 0);

  async function handleSearchChange(value: string) {
    setQuery(value);
    if (value.trim().length < 2) {
      setResults([]);
      return;
    }
    const found = await invoke<Product[]>("search_products", { query: value });
    setResults(found);
  }

  // A USB/HID barcode scanner just types the code fast and sends Enter —
  // this handles both that and manually typing + pressing Enter.
  async function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || query.trim().length === 0) return;
    const found = await invoke<Product[]>("search_products", { query });
    if (found.length > 0) {
      addToCart(found[0]);
    } else {
      setMessage(`Nenhum produto encontrado para "${query}"`);
    }
    setQuery("");
    setResults([]);
  }

  function addToCart(product: Product) {
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === product.id);
      if (existing) {
        return prev.map((l) => (l.product.id === product.id ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [...prev, { product, quantity: 1, unitPrice: product.priceSale, discount: 0 }];
    });
    setQuery("");
    setResults([]);
    inputRef.current?.focus();
  }

  function updateQuantity(productId: string, quantity: number) {
    setCart((prev) => prev.map((l) => (l.product.id === productId ? { ...l, quantity } : l)));
  }

  function removeLine(productId: string) {
    setCart((prev) => prev.filter((l) => l.product.id !== productId));
  }

  function addPayment() {
    const amount = Number(paymentAmount);
    if (!amount || amount <= 0) return;
    setPayments((prev) => [...prev, { method: paymentMethod, amount }]);
    setPaymentAmount("");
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
        setMessage(`Comanda aberta (#${summary.saleId.slice(0, 8)}) — total parcial R$ ${summary.total.toFixed(2)}`);
      } else {
        if (paid < total) {
          setMessage("O total pago é menor que o valor da venda.");
          return;
        }
        const summary = await invoke<SaleSummary>("create_sale", {
          request: {
            employeeId: session.id,
            customerId: null,
            type: "avulsa",
            tabLabel: null,
            items: cart.map(toItemInput),
            payments,
            closeNow: true,
          },
        });
        setMessage(`Venda finalizada — total R$ ${summary.total.toFixed(2)}`);
      }
      setCart([]);
      setPayments([]);
      setTabLabel("");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Erro ao finalizar venda");
    } finally {
      inputRef.current?.focus();
    }
  }

  return (
    <div style={{ display: "flex", gap: 20, padding: 20 }}>
      <div style={{ flex: 2 }} className="stack">
        <div style={{ position: "relative" }}>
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
              {results.map((p) => (
                <button
                  key={p.id}
                  className="btn-ghost"
                  onClick={() => addToCart(p)}
                  style={{ width: "100%", textAlign: "left", display: "flex", justifyContent: "space-between" }}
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
                    Carrinho vazio — bipe um produto pra começar.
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

      <div style={{ flex: 1 }} className="card stack">
        <div className="row" style={{ gap: 16 }}>
          <label style={{ margin: 0, display: "flex", alignItems: "center", gap: 6, fontWeight: 500, color: "var(--text)" }}>
            <input type="radio" checked={saleType === "avulsa"} onChange={() => setSaleType("avulsa")} /> Venda avulsa
          </label>
          <label style={{ margin: 0, display: "flex", alignItems: "center", gap: 6, fontWeight: 500, color: "var(--text)" }}>
            <input type="radio" checked={saleType === "comanda"} onChange={() => setSaleType("comanda")} /> Comanda
          </label>
        </div>

        {saleType === "comanda" ? (
          <input
            placeholder="Nome do cliente / mesa"
            value={tabLabel}
            onChange={(e) => setTabLabel(e.target.value)}
            style={{ width: "100%" }}
          />
        ) : (
          <div className="stack">
            <h3>Pagamento</h3>
            <div className="row">
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentInput["method"])}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <input
                type="number"
                placeholder="Valor"
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.target.value)}
                style={{ width: 110 }}
              />
              <button onClick={addPayment}>Adicionar</button>
            </div>
            {payments.length > 0 && (
              <div className="stack" style={{ gap: 4 }}>
                {payments.map((p, i) => (
                  <div key={i} className="row" style={{ justifyContent: "space-between" }}>
                    <span>{PAYMENT_METHODS.find((m) => m.value === p.method)?.label}</span>
                    <span style={{ fontWeight: 600 }}>R$ {p.amount.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="row" style={{ justifyContent: "space-between", color: "var(--text-muted)" }}>
              <span>Pago: R$ {paid.toFixed(2)}</span>
              <span>Falta: R$ {Math.max(0, total - paid).toFixed(2)}</span>
            </div>
          </div>
        )}

        <button className="btn-primary" onClick={finalizeSale} disabled={cart.length === 0} style={{ marginTop: "auto" }}>
          {saleType === "comanda" ? "Abrir / lançar na comanda" : "Finalizar venda"}
        </button>

        {message && <p style={{ color: "var(--brand-primary)", fontWeight: 500 }}>{message}</p>}
      </div>
    </div>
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
