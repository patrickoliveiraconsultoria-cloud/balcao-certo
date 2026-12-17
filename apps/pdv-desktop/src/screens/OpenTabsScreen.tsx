import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { PaymentPanel } from "../components/PaymentPanel";
import { useToast } from "../components/Toast";
import type { ChoiceGroup, ChosenCombo, CustomerSummary, PaymentInput, Product, SaleItemDetail, SaleSummary } from "../types";
import { brl } from "../format";
import { IconClose } from "../components/Icons";
import { ComboChoiceModal } from "../components/ComboChoiceModal";

interface OpenSale {
  id: string;
  tabLabel: string | null;
  openedAt: string;
  runningTotal: number;
}

export function OpenTabsScreen() {
  const [sales, setSales] = useState<OpenSale[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [choicePrompt, setChoicePrompt] = useState<{ product: Product; groups: ChoiceGroup[] } | null>(null);
  const [items, setItems] = useState<SaleItemDetail[]>([]);
  // Pagamento completou o total: fecha a comanda sozinho (Enter/F10 no valor).
  const autoCloseRef = useRef(false);
  // Troco do dinheiro: a comanda fecha sozinha ao completar o pagamento, então
  // o troco fica em destaque aqui até a próxima comanda ser aberta.
  const changeRef = useRef<number | null>(null);
  const [lastClosed, setLastClosed] = useState<{ label: string; total: number; change: number | null } | null>(null);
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
    setLastClosed(null);
    changeRef.current = null;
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

  async function addItem(product: Product, choice?: ChosenCombo) {
    if (!selected) return;
    // Copão/combo com escolha (sabor do gelo...): pergunta antes de lançar.
    if (product.isCombo && !choice) {
      const groups = await invoke<ChoiceGroup[]>("get_combo_choices", { productId: product.id }).catch(() => []);
      if (groups.length > 0) {
        setQuery("");
        setResults([]);
        setChoicePrompt({ product, groups });
        return;
      }
    }
    try {
      await invoke("add_item_to_sale", {
        saleId: selected.id,
        item: {
          productId: product.id,
          quantity: 1,
          unitPrice: Math.max(Math.round((product.priceSale + (choice?.priceDelta ?? 0)) * 100) / 100, 0),
          discount: 0,
          choices: choice?.choices ?? null,
          choicesLabel: choice?.label ?? null,
        },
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

  // Corrigir item já lançado: muda a quantidade (0 = tirar da comanda).
  async function setItemQuantity(it: SaleItemDetail, quantity: number) {
    if (!selected || !Number.isFinite(quantity) || quantity < 0 || quantity === it.quantity) return;
    if (quantity === 0 && !window.confirm(`Tirar ${it.productName} da comanda?`)) return;
    try {
      await invoke("set_sale_item_quantity", { saleId: selected.id, productId: it.productId, choices: it.choices ?? null, quantity });
      setPayments([]);
      setFiadoCustomer(null);
      toast(quantity === 0 ? `${it.productName} tirado da comanda` : `${it.productName}: quantidade ${quantity}`, "success");
    } catch (err) {
      toast(typeof err === "string" ? err : "Erro ao corrigir item", "error");
    }
    await Promise.all([refresh(), loadItems(selected.id)]);
  }

  useEffect(() => {
    if (!autoCloseRef.current) return;
    autoCloseRef.current = false;
    closeTab();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payments, fiadoCustomer]);

  async function cancelTab() {
    if (!selected) return;
    const label = selected.tabLabel ?? "Comanda";
    if (!window.confirm(`Excluir a comanda "${label}"? Os itens voltam para o estoque e ela não conta como venda.`)) return;
    try {
      await invoke("cancel_sale", { saleId: selected.id });
      toast(`Comanda "${label}" excluída`, "success");
      setSelectedId(null);
      setItems([]);
      setPayments([]);
      setFiadoCustomer(null);
      await refresh();
    } catch (err) {
      toast(typeof err === "string" ? err : "Erro ao excluir a comanda", "error");
    }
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
      const change = changeRef.current && changeRef.current > 0.005 ? changeRef.current : null;
      setLastClosed({ label: selected.tabLabel ?? "Comanda", total: summary.total, change });
      changeRef.current = null;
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
      {choicePrompt && (
        <ComboChoiceModal
          product={choicePrompt.product}
          groups={choicePrompt.groups}
          onCancel={() => setChoicePrompt(null)}
          onConfirm={(choice) => {
            const { product } = choicePrompt;
            setChoicePrompt(null);
            addItem(product, choice);
          }}
        />
      )}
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

      {!selected && lastClosed && (
        <div style={{ flex: 3 }} className="card stack">
          <div className="sale-display sale-display--done" role="status" aria-live="polite">
            <span className="sale-display__label">{lastClosed.change ? "Troco" : "Comanda fechada"}</span>
            <strong className="sale-display__value">{brl(lastClosed.change ?? lastClosed.total)}</strong>
            <span className="sale-display__hint">
              {lastClosed.label} · total {brl(lastClosed.total)}
              {lastClosed.change ? "" : " · sem troco"}
            </span>
          </div>
          <button className="btn-ghost" onClick={() => setLastClosed(null)}>
            Ok, entreguei
          </button>
        </div>
      )}

      {selected && (
        <>
          <div style={{ flex: 2 }} className="stack">
            <div className="card row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>{selected.tabLabel ?? "Comanda"}</h2>
              <span className="row" style={{ gap: 12, alignItems: "center" }}>
                <span style={{ fontSize: "1.4rem", fontWeight: 700, color: "var(--brand-primary)" }}>{brl(total)}</span>
                <button className="btn-ghost" onClick={cancelTab} title="Lançou errado? Exclui a comanda e devolve os itens ao estoque">
                  Excluir comanda
                </button>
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
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: 24 }}>
                        Nenhum item lançado ainda.
                      </td>
                    </tr>
                  )}
                  {items.map((it) => (
                    <tr key={`${it.productId}|${it.choices ?? ""}`}>
                      <td>{it.productName}</td>
                      <td>
                        <div className="row" style={{ gap: 4, alignItems: "center", flexWrap: "nowrap" }}>
                          <button
                            className="btn-ghost"
                            aria-label={`Diminuir ${it.productName}`}
                            title="Diminuir 1"
                            onClick={() => setItemQuantity(it, Math.max(0, it.quantity - 1))}
                            style={{ padding: "4px 10px" }}
                          >
                            −
                          </button>
                          <input
                            key={`${it.productId}|${it.choices ?? ""}-${it.quantity}`}
                            type="number"
                            min={0}
                            step={1}
                            defaultValue={it.quantity}
                            aria-label={`Quantidade de ${it.productName}`}
                            onBlur={(e) => setItemQuantity(it, Number(e.target.value.replace(",", ".")))}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                            }}
                            style={{ width: 60, textAlign: "center" }}
                          />
                          <button
                            className="btn-ghost"
                            aria-label={`Aumentar ${it.productName}`}
                            title="Aumentar 1"
                            onClick={() => setItemQuantity(it, it.quantity + 1)}
                            style={{ padding: "4px 10px" }}
                          >
                            +
                          </button>
                        </div>
                      </td>
                      <td>{brl(it.unitPrice)}</td>
                      <td style={{ fontWeight: 600 }}>{brl(it.total)}</td>
                      <td>
                        <button
                          className="btn-ghost"
                          onClick={() => setItemQuantity(it, 0)}
                          aria-label={`Tirar ${it.productName} da comanda`}
                          title="Tirar da comanda"
                        >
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
            <PaymentPanel
              total={total}
              payments={payments}
              onPaymentsChange={setPayments}
              fiadoCustomer={fiadoCustomer}
              onFiadoCustomerChange={setFiadoCustomer}
              onChangeDue={(c) => {
                changeRef.current = c;
              }}
              onPaid={() => {
                autoCloseRef.current = true;
              }}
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
