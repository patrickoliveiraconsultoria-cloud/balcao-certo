import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Product, UserSession } from "../types";
import { brl } from "../format";

const REASONS = ["Quebrou", "Furou / vazou", "Venceu", "Estragou", "Consumo da casa", "Outro"];

interface LossEntry {
  id: string;
  productName: string;
  quantity: number;
  reason: string;
  createdAt: string;
}

function qtyText(n: number) {
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

export function StockScreen({ session }: { session: UserSession }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[]>([]);
  const [lossFor, setLossFor] = useState<Product | null>(null);
  const [recent, setRecent] = useState<LossEntry[]>([]);
  const [done, setDone] = useState<string | null>(null);

  const loadRecent = useCallback(() => {
    invoke<LossEntry[]>("list_recent_losses", { days: 7 })
      .then(setRecent)
      .catch(() => {});
  }, []);

  useEffect(loadRecent, [loadRecent]);

  async function handleSearch(value: string) {
    setQuery(value);
    setResults(value.trim().length >= 1 ? await invoke<Product[]>("search_products", { query: value, includeHidden: true }) : []);
  }

  async function handleSaved(message: string) {
    setLossFor(null);
    setDone(message);
    loadRecent();
    await handleSearch(query);
  }

  return (
    <div style={{ padding: 20, maxWidth: 820 }} className="stack">
      <div>
        <h2 style={{ margin: 0 }}>Estoque</h2>
        <p style={{ margin: "4px 0 0", color: "var(--text-muted)" }}>
          Consulte o estoque. Quebrou, furou ou venceu algo? Procure o produto e toque em <strong>Avaria</strong>.
        </p>
      </div>
      <input
        placeholder="Bipe o código de barras ou digite o nome..."
        value={query}
        onChange={(e) => handleSearch(e.target.value)}
        style={{ width: "100%", fontSize: "1.05rem" }}
        autoFocus
      />
      {done && <p style={{ margin: 0, color: "var(--success)", fontWeight: 600 }}>{done}</p>}

      {results.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <table>
            <thead>
              <tr>
                <th>Produto</th>
                <th>Custo médio</th>
                <th>Preço de venda</th>
                <th>Estoque</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {results.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{brl(p.costAvg)}</td>
                  <td>{brl(p.priceSale)}</td>
                  <td style={{ color: p.stockQty <= 0 ? "var(--danger)" : undefined, fontWeight: 600 }}>{qtyText(p.stockQty)}</td>
                  <td style={{ textAlign: "right" }}>
                    {!p.isCombo && (
                      <button
                        onClick={() => {
                          setDone(null);
                          setLossFor(p);
                        }}
                        style={{ padding: "6px 12px", color: "var(--danger)", borderColor: "var(--danger)" }}
                      >
                        Avaria
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card" style={{ padding: 16 }}>
        <h3 style={{ margin: "0 0 8px" }}>Avarias registradas neste caixa (últimos 7 dias)</h3>
        {recent.length === 0 ? (
          <p style={{ margin: 0, color: "var(--text-muted)" }}>Nenhuma.</p>
        ) : (
          <table>
            <tbody>
              {recent.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: "nowrap", color: "var(--text-muted)" }}>
                    {new Date(r.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                  </td>
                  <td>{r.productName}</td>
                  <td style={{ fontWeight: 600 }}>{qtyText(r.quantity)}</td>
                  <td style={{ color: "var(--text-muted)" }}>{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p style={{ margin: "8px 0 0", fontSize: "0.85rem", color: "var(--text-muted)" }}>
          Lançou errado? Avise o gerente: ele desfaz no painel, em Avarias e perdas.
        </p>
      </div>

      {lossFor && <LossModal product={lossFor} session={session} onClose={() => setLossFor(null)} onSaved={handleSaved} />}
    </div>
  );
}

function LossModal({
  product,
  session,
  onClose,
  onSaved,
}: {
  product: Product;
  session: UserSession;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState(REASONS[0]);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const qtyRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    qtyRef.current?.select();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const qty = Number(quantity.replace(",", "."));
    if (!(qty > 0)) return setError("Informe a quantidade.");
    if (reason === "Outro" && !note.trim()) return setError("Conte o que aconteceu na observação.");
    setSaving(true);
    setError(null);
    try {
      const name = await invoke<string>("register_loss", {
        productId: product.id,
        quantity: qty,
        reason,
        note: note.trim() || null,
        employeeId: session.id,
        employeeName: session.name,
      });
      onSaved(`Avaria registrada: ${qtyText(qty)} de ${name} (${reason}). Já saiu do estoque.`);
    } catch (err) {
      setError(String(err));
      setSaving(false);
    }
  }

  return (
    <div
      onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}
    >
      <form onClick={(e) => e.stopPropagation()} onSubmit={submit} className="card stack" style={{ width: 480, maxWidth: "92vw" }}>
        <div>
          <h3 style={{ margin: 0 }}>Registrar avaria</h3>
          <p style={{ margin: "4px 0 0", color: "var(--text-muted)" }}>
            {product.name} · estoque agora {qtyText(product.stockQty)}
          </p>
        </div>

        <label className="stack" style={{ gap: 4 }}>
          Quantidade
          <input ref={qtyRef} value={quantity} onChange={(e) => setQuantity(e.target.value)} inputMode="decimal" style={{ fontSize: "1.2rem", width: 140 }} />
        </label>

        <div className="stack" style={{ gap: 4 }}>
          Motivo
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                style={
                  reason === r
                    ? { background: "var(--brand-primary)", color: "#fff", borderColor: "var(--brand-primary)" }
                    : undefined
                }
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        <label className="stack" style={{ gap: 4 }}>
          Observação {reason === "Outro" ? "*" : "(opcional)"}
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: caiu da prateleira, veio furado do fornecedor..." maxLength={300} />
        </label>

        {error && <p style={{ margin: 0, color: "var(--danger)" }}>{error}</p>}

        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? "Registrando..." : "Registrar e tirar do estoque"}
          </button>
        </div>
      </form>
    </div>
  );
}
