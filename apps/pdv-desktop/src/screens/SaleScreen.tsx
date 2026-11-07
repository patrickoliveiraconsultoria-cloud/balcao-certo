import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { IconCard, IconCash, IconPix } from "../components/Icons";
import { useToast } from "../components/Toast";
import type { CardBrand, CartLine, PaymentInput, Product, SaleSummary, UserSession } from "../types";

const PAYMENT_METHODS: {
  value: PaymentInput["method"];
  label: string;
  shortcut: string;
  key: string;
  icon: (p: { className?: string }) => React.ReactElement;
}[] = [
  { value: "cash", label: "Dinheiro", shortcut: "F1", key: "F1", icon: IconCash },
  { value: "pix", label: "Pix", shortcut: "F2", key: "F2", icon: IconPix },
  { value: "debit", label: "Débito", shortcut: "F3", key: "F3", icon: IconCard },
  { value: "credit", label: "Crédito", shortcut: "F4", key: "F4", icon: IconCard },
];

const CARD_BRANDS: { value: CardBrand; label: string }[] = [
  { value: "visa", label: "Visa" },
  { value: "mastercard", label: "Mastercard" },
  { value: "elo", label: "Elo" },
  { value: "amex", label: "Amex" },
  { value: "hipercard", label: "Hipercard" },
  { value: "outra", label: "Outra" },
];

const METHOD_LABELS: Record<PaymentInput["method"], string> = {
  cash: "Dinheiro",
  pix: "Pix",
  debit: "Débito",
  credit: "Crédito",
  on_account: "Fiado",
};

export function SaleScreen({ session }: { session: UserSession }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [quickProducts, setQuickProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [saleType, setSaleType] = useState<"avulsa" | "comanda">("avulsa");
  const [tabLabel, setTabLabel] = useState("");
  const [payments, setPayments] = useState<PaymentInput[]>([]);
  const [pendingCardMethod, setPendingCardMethod] = useState<"debit" | "credit" | null>(null);
  const [manualMethod, setManualMethod] = useState<PaymentInput["method"]>("cash");
  const [manualAmount, setManualAmount] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    inputRef.current?.focus();
    invoke<Product[]>("list_quick_products").then(setQuickProducts);
  }, []);

  const total = cart.reduce((sum, line) => sum + line.quantity * line.unitPrice - line.discount, 0);
  const paid = payments.reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(0, total - paid);

  // Atalhos de teclado pro atendimento rápido: F1-F4 escolhem a forma de
  // pagamento direto, sem precisar tirar a mão do teclado/leitor.
  useEffect(() => {
    if (saleType !== "avulsa") return;
    function handler(e: KeyboardEvent) {
      const method = PAYMENT_METHODS.find((m) => m.key === e.key);
      if (!method) return;
      e.preventDefault();
      selectMethod(method.value);
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saleType, remaining]);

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
    setHighlightedIndex(0);
    inputRef.current?.focus();
  }

  function updateQuantity(productId: string, quantity: number) {
    setCart((prev) => prev.map((l) => (l.product.id === productId ? { ...l, quantity } : l)));
  }

  function removeLine(productId: string) {
    setCart((prev) => prev.filter((l) => l.product.id !== productId));
  }

  // Botão/atalho de forma de pagamento: dinheiro e pix lançam na hora o
  // valor que falta (o caso mais comum — um único pagamento fecha a
  // venda); débito/crédito pedem a bandeira antes de lançar.
  function selectMethod(method: PaymentInput["method"]) {
    if (remaining <= 0) return;
    if (method === "debit" || method === "credit") {
      setPendingCardMethod(method);
      return;
    }
    addPaymentEntry({ method, amount: remaining });
  }

  function selectBrand(brand: CardBrand) {
    if (!pendingCardMethod) return;
    addPaymentEntry({ method: pendingCardMethod, amount: remaining, cardBrand: brand });
    setPendingCardMethod(null);
  }

  function addPaymentEntry(payment: PaymentInput) {
    setPayments((prev) => [...prev, payment]);
  }

  function addManualPayment() {
    const amount = Number(manualAmount);
    if (!amount || amount <= 0) return;
    addPaymentEntry({ method: manualMethod, amount });
    setManualAmount("");
  }

  function removePayment(index: number) {
    setPayments((prev) => prev.filter((_, i) => i !== index));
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
            customerId: null,
            type: "avulsa",
            tabLabel: null,
            items: cart.map(toItemInput),
            payments,
            closeNow: true,
          },
        });
        toast(`Venda finalizada — total R$ ${summary.total.toFixed(2)}`, "success");
      }
      setCart([]);
      setPayments([]);
      setPendingCardMethod(null);
      setTabLabel("");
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

        {saleType === "comanda" ? (
          <input
            placeholder="Nome do cliente / mesa"
            value={tabLabel}
            onChange={(e) => setTabLabel(e.target.value)}
            style={{ width: "100%" }}
          />
        ) : (
          <div className="stack">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h3>Pagamento</h3>
              <span style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Falta: R$ {remaining.toFixed(2)}</span>
            </div>

            {pendingCardMethod ? (
              <div className="stack">
                <p style={{ margin: 0, fontWeight: 600 }}>
                  Bandeira — {pendingCardMethod === "debit" ? "Débito" : "Crédito"}
                </p>
                <div className="row" style={{ flexWrap: "wrap" }}>
                  {CARD_BRANDS.map((b) => (
                    <button key={b.value} className="brand-chip" onClick={() => selectBrand(b.value)}>
                      {b.label}
                    </button>
                  ))}
                </div>
                <button className="btn-ghost" onClick={() => setPendingCardMethod(null)}>
                  ← Cancelar
                </button>
              </div>
            ) : (
              <div className="method-grid">
                {PAYMENT_METHODS.map((m) => (
                  <button
                    key={m.value}
                    className="method-btn"
                    disabled={remaining <= 0}
                    onClick={() => selectMethod(m.value)}
                  >
                    <m.icon className="icon" />
                    <span>{m.label}</span>
                    <span className="shortcut">{m.shortcut}</span>
                  </button>
                ))}
              </div>
            )}

            {payments.length > 0 && (
              <div className="stack" style={{ gap: 4 }}>
                {payments.map((p, i) => (
                  <div key={i} className="row" style={{ justifyContent: "space-between" }}>
                    <span>
                      {METHOD_LABELS[p.method]}
                      {p.cardBrand ? ` · ${CARD_BRANDS.find((b) => b.value === p.cardBrand)?.label}` : ""}
                    </span>
                    <span className="row" style={{ gap: 8 }}>
                      <span style={{ fontWeight: 600 }}>R$ {p.amount.toFixed(2)}</span>
                      <button className="btn-ghost" onClick={() => removePayment(i)}>
                        ✕
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}

            <details>
              <summary style={{ cursor: "pointer", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                Pagamento parcial / valor diferente
              </summary>
              <div className="row" style={{ marginTop: 8 }}>
                <select value={manualMethod} onChange={(e) => setManualMethod(e.target.value as PaymentInput["method"])}>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  placeholder="Valor"
                  value={manualAmount}
                  onChange={(e) => setManualAmount(e.target.value)}
                  style={{ width: 100 }}
                />
                <button onClick={addManualPayment}>Adicionar</button>
              </div>
            </details>
          </div>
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
