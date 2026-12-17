import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { PaymentPanel } from "../components/PaymentPanel";
import { ReceiptModal, type ReceiptData } from "../components/Receipt";
import { useToast } from "../components/Toast";
import type { CartLine, ChoiceGroup, ChosenCombo, CustomerSummary, OpenNeeded, OpenResult, PaymentInput, Product, SaleSummary, UserSession } from "../types";
import { brl } from "../format";
import { IconCheck, IconClose } from "../components/Icons";
import { OpenPackModal, openedMessage } from "../components/OpenPackModal";
import { ComboChoiceModal } from "../components/ComboChoiceModal";

/** Mesma linha do carrinho = mesmo produto e mesmas escolhas. */
function lineKey(p: Product) {
  return p.id + "|" + (p.choice?.key ?? "");
}

/** Produto com as escolhas aplicadas (nome mostra o resumo em todo lugar: carrinho, recibo). */
function withChoice(p: Product, choice: ChosenCombo): Product {
  // Opção com acréscimo/desconto (Red Bull à parte...) muda o preço do copão.
  const priceSale = Math.round((p.priceSale + (choice.priceDelta ?? 0)) * 100) / 100;
  return { ...p, name: `${p.name} (${choice.label})`, priceSale: Math.max(priceSale, 0), choice };
}

export function SaleScreen({ session }: { session: UserSession }) {
  const [query, setQuery] = useState("");
  const [quantityInput, setQuantityInput] = useState("1");
  const [results, setResults] = useState<Product[]>([]);
  // Produto escolhido pelo nome/grade esperando a quantidade (Enter confirma, Esc cancela).
  const [pendingProduct, setPendingProduct] = useState<Product | null>(null);
  // Copão/combo com escolha (sabor do gelo...): janela aberta antes da quantidade.
  const [choicePrompt, setChoicePrompt] = useState<{ product: Product; groups: ChoiceGroup[] } | null>(null);
  const [pendingQty, setPendingQty] = useState("1");
  const pendingQtyRef = useRef<HTMLInputElement>(null);
  // "Abrir": janela do botão e o aviso "acabou o solto — abriu um maço?" na hora de lançar.
  const [showOpen, setShowOpen] = useState(false);
  const [openPrompt, setOpenPrompt] = useState<{ product: Product; qty: number; need: OpenNeeded } | null>(null);
  const [openBusy, setOpenBusy] = useState(false);
  // "Ainda tenho aberto": quantos restam de verdade (solto ou ml).
  const [stillHave, setStillHave] = useState<string | null>(null);
  // Respondeu "só lançar" para um solto: não pergunta de novo até reabrir o caixa.
  const skipOpenAsk = useRef<Set<string>>(new Set());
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
  // Pagamento completou o total: finaliza depois que a tela atualizar os pagamentos.
  const autoFinalizeRef = useRef(false);
  function handleChangeDue(change: number | null) {
    changeDueRef.current = change;
    setChangeDue(change);
  }
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Botões rápidos: recarrega a cada 20 s e ao voltar para a janela — antes
  // carregavam só ao abrir a tela e, com o caixa aberto o dia todo, um preço
  // alterado no painel continuava o antigo no botão.
  useEffect(() => {
    const load = () => {
      invoke<Product[]>("list_quick_products")
        .then(setQuickProducts)
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 20_000);
    window.addEventListener("focus", load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, []);

  // Arredonda para centavos: soma de decimais no computador dá coisas como
  // 3 × 7,90 = 23,700000000000003, e aí o cartão de R$ 23,70 parecia "menor".
  const total = Math.round(cart.reduce((sum, line) => sum + line.quantity * line.unitPrice - line.discount, 0) * 100) / 100;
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

    // Código de barras (leitor): pula a lista de sugestões e vai direto para a
    // quantidade do produto daquele código.
    const isBarcode = /^\d{8,14}$/.test(query.trim());
    if (results.length > 0 && !isBarcode) {
      chooseProduct(results[highlightedIndex] ?? results[0]);
      return;
    }

    const found = await invoke<Product[]>("search_products", { query });
    if (found.length > 0) {
      chooseProduct(found[0]);
    } else {
      setMessage(`Nenhum produto com o código ou nome "${query}". Confira o código ou busque pelo nome.`);
    }
    setQuery("");
    setResults([]);
  }

  // Quantidade digitada ao lado da busca vale só pro próximo produto
  // adicionado (bipado, buscado ou tocado na grade) — depois volta pra 1,
  // pra não grudar sem querer no próximo item.
  // Escolheu pelo nome ou pela grade: pergunta a quantidade antes de lançar.
  async function chooseProduct(product: Product) {
    if (product.isCombo && !product.choice) {
      const groups = await invoke<ChoiceGroup[]>("get_combo_choices", { productId: product.id }).catch(() => []);
      if (groups.length > 0) {
        setQuery("");
        setResults([]);
        setHighlightedIndex(0);
        setMessage(null);
        setChoicePrompt({ product, groups });
        return;
      }
    }
    setPendingProduct(product);
    const preset = Number(quantityInput.replace(",", ".")) || 1;
    setPendingQty(String(preset));
    setQuery("");
    setResults([]);
    setHighlightedIndex(0);
    setMessage(null);
    setTimeout(() => pendingQtyRef.current?.select(), 0);
  }

  function confirmPending() {
    if (!pendingProduct) return;
    // Bipou outro produto com a quantidade aberta (o código caiu no campo):
    // lança o atual com 1 e já abre a quantidade do produto bipado.
    if (/^\d{8,14}$/.test(pendingQty.trim())) {
      const code = pendingQty.trim();
      addToCart(pendingProduct, 1);
      setPendingProduct(null);
      invoke<Product[]>("search_products", { query: code }).then((found) => {
        if (found.length > 0) chooseProduct(found[0]);
        else setMessage(`Nenhum produto com o código "${code}". Confira o código ou busque pelo nome.`);
      });
      return;
    }
    const qty = Number(pendingQty.replace(",", "."));
    if (!Number.isFinite(qty) || qty <= 0) {
      setMessage("Digite uma quantidade maior que zero.");
      pendingQtyRef.current?.select();
      return;
    }
    if (qty > 999) {
      setMessage(`Quantidade ${qty} parece engano (leitor bipou aqui?). Confira e digite de novo.`);
      pendingQtyRef.current?.select();
      return;
    }
    const product = pendingProduct;
    setPendingProduct(null);
    // Falta solto (ou ml na garrafa aberta) e há fechado configurado? Pergunta se abriu um.
    const inCart = cart.find((l) => lineKey(l.product) === lineKey(product))?.quantity ?? 0;
    invoke<OpenNeeded[]>("open_needed", { productId: product.id, quantity: inCart + qty, choices: product.choice?.choices ?? null })
      .then((needs) => {
        const ask = needs.filter((n) => !skipOpenAsk.current.has(n.sources[0]?.childId));
        if (ask.length > 0) setOpenPrompt({ product, qty, need: ask[0] });
        else addToCart(product, qty);
      })
      .catch(() => addToCart(product, qty));
  }

  async function answerStillHave() {
    if (!openPrompt || stillHave === null) return;
    const qty = Number(stillHave.replace(",", "."));
    if (!Number.isFinite(qty) || qty < 0) {
      toast("Digite quanto ainda tem (0 ou mais).", "error");
      return;
    }
    setOpenBusy(true);
    try {
      await invoke("report_open_count", {
        productId: openPrompt.need.sources[0].childId,
        quantity: qty,
        employeeName: session.name,
      });
      toast("Anotado: o painel vai mostrar essa diferença para conferir.", "info");
    } catch (err) {
      toast(String(err), "error");
    } finally {
      setOpenBusy(false);
    }
    const { product, qty: saleQty } = openPrompt;
    setOpenPrompt(null);
    setStillHave(null);
    addToCart(product, saleQty);
  }

  async function answerOpenPrompt(sourceId: string | null) {
    if (!openPrompt) return;
    const { product, qty } = openPrompt;
    if (!sourceId) skipOpenAsk.current.add(openPrompt.need.sources[0]?.childId);
    if (sourceId) {
      setOpenBusy(true);
      try {
        const r = await invoke<OpenResult>("open_package", { productId: sourceId, employeeName: session.name });
        toast(openedMessage(r), "success");
      } catch (err) {
        toast(String(err), "error");
      } finally {
        setOpenBusy(false);
      }
    }
    setOpenPrompt(null);
    setStillHave(null);
    addToCart(product, qty);
  }

  function cancelPending() {
    setPendingProduct(null);
    setMessage(null);
    inputRef.current?.focus();
  }

  function addToCart(product: Product, qtyOverride?: number) {
    const qty = qtyOverride ?? (Number(quantityInput.replace(",", ".")) || 1);
    setFinished(null);
    setMessage(null);
    setCart((prev) => {
      const existing = prev.find((l) => lineKey(l.product) === lineKey(product));
      if (existing) {
        return prev.map((l) => (lineKey(l.product) === lineKey(product) ? { ...l, quantity: l.quantity + qty } : l));
      }
      return [...prev, { product, quantity: qty, unitPrice: product.priceSale, discount: 0 }];
    });
    setQuery("");
    setResults([]);
    setHighlightedIndex(0);
    setQuantityInput("1");
    inputRef.current?.focus();
  }

  function updateQuantity(key: string, quantity: number) {
    if (!Number.isFinite(quantity) || quantity < 0) return;
    setCart((prev) => prev.map((l) => (lineKey(l.product) === key ? { ...l, quantity } : l)));
  }

  function removeLine(key: string) {
    setCart((prev) => prev.filter((l) => lineKey(l.product) !== key));
  }

  useEffect(() => {
    if (!autoFinalizeRef.current) return;
    autoFinalizeRef.current = false;
    if (canFinalize) finalizeSale();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payments, fiadoCustomer]);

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
        if (paid + 0.005 < total) {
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
      {choicePrompt && (
        <ComboChoiceModal
          product={choicePrompt.product}
          groups={choicePrompt.groups}
          onCancel={() => {
            setChoicePrompt(null);
            inputRef.current?.focus();
          }}
          onConfirm={(choice) => {
            const p = withChoice(choicePrompt.product, choice);
            setChoicePrompt(null);
            chooseProduct(p);
          }}
        />
      )}
      {showOpen && (
        <OpenPackModal
          session={session}
          onClose={() => {
            setShowOpen(false);
            inputRef.current?.focus();
          }}
        />
      )}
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
                    onClick={() => chooseProduct(p)}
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
          <button
            className="btn-ghost"
            onClick={() => setShowOpen(true)}
            title="Abriu um maço, pacote ou garrafa? Registre aqui"
            style={{ padding: "14px 14px", whiteSpace: "nowrap" }}
          >
            Abrir maço/garrafa
          </button>
        </div>

        {openPrompt && (
          <div
            className="card"
            role="dialog"
            aria-label="Abrir fechado"
            style={{ border: "2px solid var(--brand-accent)", display: "flex", flexDirection: "column", gap: 10 }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                answerOpenPrompt(null);
              }
            }}
          >
            <div style={{ fontWeight: 700, fontSize: "1.1rem" }}>
              {openPrompt.need.childName.endsWith("(ml)")
                ? `A garrafa aberta de ${openPrompt.need.childName.replace(/ — ABERTA \(ml\)$/, "")} está no fim (${Math.max(0, Math.round(openPrompt.need.available))} ml no sistema).`
                : `Acabou o ${openPrompt.need.childName} no sistema (${Math.max(0, openPrompt.need.available)} no estoque).`}{" "}
              Acabou e você abriu {openPrompt.need.childName.endsWith("(ml)") ? "uma garrafa nova" : "um novo"} agora?
            </div>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {openPrompt.need.sources.map((src, i) => (
                <button
                  key={src.productId}
                  className="btn-primary"
                  autoFocus={i === 0}
                  disabled={openBusy}
                  onClick={() => answerOpenPrompt(src.productId)}
                >
                  Sim, abri 1 {src.name} (+{src.childQty})
                </button>
              ))}
              <button className="btn-ghost" disabled={openBusy} onClick={() => setStillHave(stillHave === null ? "" : null)}>
                Ainda tenho aberto
              </button>
              <button className="btn-ghost" disabled={openBusy} onClick={() => answerOpenPrompt(null)}>
                Não, só lançar <span className="shortcut">Esc</span>
              </button>
            </div>
            {stillHave !== null && (
              <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <label style={{ margin: 0, fontWeight: 600, color: "var(--text)" }}>
                  Quanto ainda tem, sem contar esta venda?{" "}
                  <input
                    type="number"
                    min={0}
                    autoFocus
                    value={stillHave}
                    onChange={(e) => setStillHave(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        answerStillHave();
                      }
                    }}
                    style={{ width: 90, marginLeft: 6 }}
                  />{" "}
                  {openPrompt.need.childName.endsWith("(ml)") ? "ml" : "unidades"}
                </label>
                <button className="btn-primary" disabled={openBusy || stillHave === ""} onClick={answerStillHave}>
                  Confirmar e lançar
                </button>
              </div>
            )}
          </div>
        )}

        {pendingProduct && (
          <div
            className="card"
            role="dialog"
            aria-label={`Quantidade de ${pendingProduct.name}`}
            style={{ border: "2px solid var(--brand-accent)", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}
          >
            <div style={{ flex: 1, minWidth: 180 }}>
              <div style={{ fontWeight: 700, fontSize: "1.15rem" }}>{pendingProduct.name}</div>
              <div style={{ color: "var(--text-muted)" }}>
                {brl(pendingProduct.priceSale)} · estoque {pendingProduct.stockQty}
              </div>
            </div>
            <label style={{ margin: 0, display: "flex", alignItems: "center", gap: 8, fontWeight: 600, color: "var(--text)" }}>
              Quantidade
              <input
                ref={pendingQtyRef}
                type="number"
                min={1}
                step={1}
                autoFocus
                value={pendingQty}
                onChange={(e) => {
                  setPendingQty(e.target.value);
                  setMessage(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    confirmPending();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    cancelPending();
                  } else if (/^F([1-9]|10)$/.test(e.key)) {
                    // F1–F5/F10 aqui ainda não valem: o item não entrou no total.
                    // Lança o item; o operador aperta o atalho de novo.
                    e.preventDefault();
                    e.stopPropagation();
                    confirmPending();
                  }
                }}
                style={{ width: 90, fontSize: "1.4rem", padding: "10px", textAlign: "center" }}
              />
            </label>
            <div style={{ fontWeight: 700, fontSize: "1.15rem", minWidth: 100, textAlign: "right" }}>
              {brl((Number(pendingQty.replace(",", ".")) || 0) * pendingProduct.priceSale)}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn-primary" onClick={confirmPending}>
                Adicionar <span className="shortcut">Enter</span>
              </button>
              <button className="btn-ghost" onClick={cancelPending}>
                Cancelar <span className="shortcut">Esc</span>
              </button>
            </div>
            <div style={{ flexBasis: "100%", color: "var(--text-muted)", fontSize: "0.85rem" }}>
              Depois: busque o próximo produto ou escolha o pagamento (F1–F5).
            </div>
          </div>
        )}

        {quickProducts.length > 0 && (
          <div className="product-grid">
            {quickProducts.map((p) => (
              <button key={p.id} className="product-tile" onClick={() => chooseProduct(p)}>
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
                <tr key={lineKey(line.product)}>
                  <td>{line.product.name}</td>
                  <td>
                    <input
                      type="number"
                      min={0.001}
                      step={1}
                      value={line.quantity}
                      onChange={(e) => updateQuantity(lineKey(line.product), Number(e.target.value))}
                      style={{ width: 64 }}
                    />
                  </td>
                  <td>{brl(line.unitPrice)}</td>
                  <td style={{ fontWeight: 600 }}>{brl((line.quantity * line.unitPrice - line.discount))}</td>
                  <td>
                    <button className="btn-ghost" onClick={() => removeLine(lineKey(line.product))} aria-label={`Tirar ${line.product.name} da venda`} title="Tirar da venda">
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
            onPaid={() => {
              if (saleType === "avulsa") autoFinalizeRef.current = true;
            }}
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
    choices: line.product.choice?.choices ?? null,
    choicesLabel: line.product.choice?.label ?? null,
  };
}
