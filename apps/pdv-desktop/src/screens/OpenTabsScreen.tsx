import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { PaymentInput, Product, SaleSummary } from "../types";

interface OpenSale {
  id: string;
  tabLabel: string | null;
  openedAt: string;
  runningTotal: number;
}

export function OpenTabsScreen() {
  const [sales, setSales] = useState<OpenSale[]>([]);
  const [selected, setSelected] = useState<OpenSale | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  async function refresh() {
    setSales(await invoke<OpenSale[]>("list_open_sales"));
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleSearch(value: string) {
    setQuery(value);
    setHighlightedIndex(0);
    if (value.trim().length < 2) {
      setResults([]);
      return;
    }
    setResults(await invoke<Product[]>("search_products", { query: value }));
  }

  // Mesma navegação por seta/Enter da tela de venda — ver SaleScreen.tsx.
  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (results.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) => {
        const next = e.key === "ArrowDown" ? prev + 1 : prev - 1;
        return Math.max(0, Math.min(results.length - 1, next));
      });
      return;
    }
    if (e.key === "Enter") {
      addItem(results[highlightedIndex] ?? results[0]);
    }
  }

  async function addItem(product: Product) {
    if (!selected) return;
    await invoke("add_item_to_sale", {
      saleId: selected.id,
      item: { productId: product.id, quantity: 1, unitPrice: product.priceSale, discount: 0 },
    });
    setQuery("");
    setResults([]);
    setHighlightedIndex(0);
    await refresh();
  }

  async function closeTab() {
    if (!selected) return;
    const amount = Number(paymentAmount) || selected.runningTotal;
    const payments: PaymentInput[] = [{ method: "cash", amount }];
    const summary = await invoke<SaleSummary>("close_sale", { saleId: selected.id, payments });
    setMessage(`Comanda fechada — total R$ ${summary.total.toFixed(2)}`);
    setSelected(null);
    setPaymentAmount("");
    await refresh();
  }

  return (
    <div style={{ display: "flex", gap: 20, padding: 20 }}>
      <div style={{ flex: 1 }} className="card stack">
        <h2>Comandas abertas</h2>
        {sales.length === 0 && <p style={{ color: "var(--text-muted)" }}>Nenhuma comanda aberta.</p>}
        {sales.map((s) => (
          <button
            key={s.id}
            onClick={() => setSelected(s)}
            className={selected?.id === s.id ? "btn-primary" : undefined}
            style={{ width: "100%", textAlign: "left", display: "flex", justifyContent: "space-between" }}
          >
            <span>{s.tabLabel ?? "Comanda"}</span>
            <span style={{ fontWeight: 700 }}>R$ {s.runningTotal.toFixed(2)}</span>
          </button>
        ))}
      </div>

      {selected && (
        <div style={{ flex: 2 }} className="card stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2>{selected.tabLabel ?? "Comanda"}</h2>
            <span style={{ fontSize: "1.4rem", fontWeight: 700, color: "var(--brand-primary)" }}>
              R$ {selected.runningTotal.toFixed(2)}
            </span>
          </div>

          <div style={{ position: "relative" }}>
            <input
              placeholder="Bipe o código de barras ou digite o nome..."
              value={query}
              onChange={(e) => handleSearch(e.target.value)}
              onKeyDown={handleKeyDown}
              style={{ width: "100%" }}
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
                    onClick={() => addItem(p)}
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
                    <span style={{ color: "var(--text-muted)" }}>R$ {p.priceSale.toFixed(2)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="row">
            <input
              type="number"
              placeholder={`Valor recebido (padrão R$ ${selected.runningTotal.toFixed(2)})`}
              value={paymentAmount}
              onChange={(e) => setPaymentAmount(e.target.value)}
              style={{ flex: 1 }}
            />
            <button className="btn-primary" onClick={closeTab}>
              Fechar comanda e pagar
            </button>
          </div>
        </div>
      )}

      {message && <p style={{ color: "var(--brand-primary)", fontWeight: 500 }}>{message}</p>}
    </div>
  );
}
