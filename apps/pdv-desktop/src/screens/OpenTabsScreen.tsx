import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { PaymentPanel } from "../components/PaymentPanel";
import { useToast } from "../components/Toast";
import type { CustomerSummary, PaymentInput, Product, SaleItemDetail, SaleSummary } from "../types";
import { brl } from "../format";

interface OpenSale {
  id: string;
  tabLabel: string | null;
  openedAt: string;
  runningTotal: number;
}

export function OpenTabsScreen() {
  const [sales, setSales] = useState<OpenSale[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [items, setItems] = useState<SaleItemDetail[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [payments, setPayments] = useState<PaymentInput[]>([]);
  const [fiadoCustomer, setFiadoCustomer] = useState<CustomerSummary | null>(null);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const selected = sales.find((s) => s.id === selectedId) ?? null;
  // Centavos: evita sobra tipo 0,000000001 que deixava o botão Fechar travado.
  const total = Math.round((selected?.runningTotal ?? 0) * 100) / 100;
  const paid = payments.reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(0, total - paid);

  async function refresh() {
    setSales(await invoke<OpenSale[]>("list_open_sales"));
  }

  async function loadItems(saleId: string) {
    setItems(await invoke<SaleItemDetail[]>("get_sale_items", { saleId }));
  }

  useEffect(() => {
    refresh();
  }, []);

  function selectTab(sale: OpenSale) {
    setSelectedId(sale.id);
    setPayments([]);
    setFiadoCustomer(null);
    setError(null);
    loadItems(sale.id);
  }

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
    try {
      await invoke("add_item_to_sale", {
        saleId: selected.id,
        item: { productId: product.id, quantity: 1, unitPrice: product.priceSale, discount: 0 },
      });
      // Total mudou: pagamentos já lançados podem não cobrir mais (ou
      // sobrar) — recomeça o pagamento pra não fechar com valor errado.
      setPayments([]);
      setFiadoCustomer(null);
    } catch (err) {
      toast(typeof err === "string" ? err : "Erro ao lançar item", "error");
    }
    setQuery("");
    setResults([]);
    setHighlightedIndex(0);
    await Promise.all([refresh(), loadItems(selected.id)]);
  }

  async function closeTab() {
    if (!selected) return;
    setClosing(true);
    setError(null);
    try {
      const summary = await invoke<SaleSummary>("close_sale", {
        saleId: selected.id,
        payments,
        customerId: fiadoCustomer?.id ?? null,
      });
      toast(`${selected.tabLabel ?? "Comanda"} fechada — total ${brl(summary.total)}`, "success");
      setSelectedId(null);
      setItems([]);
      setPayments([]);
      setFiadoCustomer(null);
      await refresh();
    } catch (err) {
      setError(typeof err === "string" ? err : "Erro ao fechar a comanda");
    } finally {
      setClosing(false);
    }
  }

  return (
    <div style={{ display: "flex", gap: 20, padding: 20, alignItems: "flex-start" }}>
      <div style={{ flex: 1, minWidth: 220 }} className="card stack">
        <h2>Comandas abertas</h2>
        {sales.length === 0 && <p style={{ color: "var(--text-muted)" }}>Nenhuma comanda aberta.</p>}
        {sales.map((s) => (
          <button
            key={s.id}
            onClick={() => selectTab(s)}
            className={selectedId === s.id ? "btn-primary" : undefined}
            style={{ width: "100%", textAlign: "left", display: "flex", justifyContent: "space-between" }}
          >
            <span>
              {s.tabLabel ?? "Comanda"}
              <small style={{ display: "block", opacity: 0.7 }}>
                desde {new Date(s.openedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
              </small>
            </span>
            <span style={{ fontWeight: 700 }}>{brl(s.runningTotal)}</span>
          </button>
        ))}
      </div>

      {selected && (
        <>
          <div style={{ flex: 2 }} className="stack">
            <div className="card row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>{selected.tabLabel ?? "Comanda"}</h2>
              <span style={{ fontSize: "1.4rem", fontWeight: 700, color: "var(--brand-primary)" }}>
                {brl(total)}
              </span>
            </div>

            <div style={{ position: "relative" }}>
              <input
                placeholder="Lançar mais um item: bipe o código ou digite o nome..."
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
                      <span style={{ color: "var(--text-muted)" }}>{brl(p.priceSale)}</span>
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
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 && (
                    <tr>
                      <td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)", padding: 24 }}>
                        Nenhum item lançado ainda.
                      </td>
                    </tr>
                  )}
                  {items.map((it, i) => (
                    <tr key={i}>
                      <td>{it.productName}</td>
                      <td>{it.quantity}</td>
                      <td>{brl(it.unitPrice)}</td>
                      <td style={{ fontWeight: 600 }}>{brl(it.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ flex: 1, minWidth: 340 }} className="card stack">
            <PaymentPanel
              total={total}
              payments={payments}
              onPaymentsChange={setPayments}
              fiadoCustomer={fiadoCustomer}
              onFiadoCustomerChange={setFiadoCustomer}
            />
            {error && <p style={{ color: "var(--danger)", margin: 0 }}>{error}</p>}
            <button
              className="btn-primary"
              onClick={closeTab}
              disabled={closing || total <= 0 || remaining > 0.005}
              style={{ marginTop: "auto" }}
            >
              {closing ? "Fechando..." : remaining > 0 ? `Falta lançar ${brl(remaining)}` : "Fechar comanda"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
