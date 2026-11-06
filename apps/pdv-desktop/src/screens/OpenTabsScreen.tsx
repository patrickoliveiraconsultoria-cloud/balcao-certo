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
    if (value.trim().length < 2) {
      setResults([]);
      return;
    }
    setResults(await invoke<Product[]>("search_products", { query: value }));
  }

  async function addItem(product: Product) {
    if (!selected) return;
    await invoke("add_item_to_sale", {
      saleId: selected.id,
      item: { productId: product.id, quantity: 1, unitPrice: product.priceSale, discount: 0 },
    });
    setQuery("");
    setResults([]);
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
    <div style={{ display: "flex", gap: 16, padding: 16 }}>
      <div style={{ flex: 1 }}>
        <h2>Comandas abertas</h2>
        <ul style={{ listStyle: "none", padding: 0 }}>
          {sales.map((s) => (
            <li key={s.id}>
              <button
                onClick={() => setSelected(s)}
                style={{ width: "100%", textAlign: "left", padding: 8, fontWeight: selected?.id === s.id ? "bold" : "normal" }}
              >
                {s.tabLabel ?? "Comanda"} — R$ {s.runningTotal.toFixed(2)}
              </button>
            </li>
          ))}
          {sales.length === 0 && <p>Nenhuma comanda aberta.</p>}
        </ul>
      </div>

      {selected && (
        <div style={{ flex: 2, borderLeft: "1px solid #ccc", paddingLeft: 16 }}>
          <h2>{selected.tabLabel ?? "Comanda"}</h2>
          <p>Total parcial: R$ {selected.runningTotal.toFixed(2)}</p>

          <input
            placeholder="Bipe o código de barras ou digite o nome..."
            value={query}
            onChange={(e) => handleSearch(e.target.value)}
            style={{ width: "100%", padding: 8 }}
          />
          {results.length > 0 && (
            <ul style={{ border: "1px solid #ccc", margin: 0, padding: 0, listStyle: "none" }}>
              {results.map((p) => (
                <li key={p.id}>
                  <button onClick={() => addItem(p)} style={{ width: "100%", textAlign: "left", padding: 8 }}>
                    {p.name} — R$ {p.priceSale.toFixed(2)}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div style={{ marginTop: 16 }}>
            <input
              type="number"
              placeholder={`Valor recebido (padrão R$ ${selected.runningTotal.toFixed(2)})`}
              value={paymentAmount}
              onChange={(e) => setPaymentAmount(e.target.value)}
            />
            <button onClick={closeTab} style={{ marginLeft: 8 }}>
              Fechar comanda e pagar
            </button>
          </div>
        </div>
      )}

      {message && <p>{message}</p>}
    </div>
  );
}
