import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { CARD_BRANDS, METHOD_LABELS, paymentLabel } from "../components/PaymentPanel";
import type { CardBrand, CashSummary, CloseRegisterResult, MoneyAccountOption, PaymentInput, UserSession } from "../types";
import { brl } from "../format";
import { IconCheck, IconClose, IconLock } from "../components/Icons";

interface Row {
  method: PaymentInput["method"];
  cardBrand: CardBrand | null;
  expectedAmount: number;
  /** Vazio até o atendente contar — contagem cega, sem o esperado pré-preenchido. */
  countedAmount: string;
  /** Linha adicionada à mão (forma que o sistema não esperava). */
  manual?: boolean;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const parseAmount = (v: string) => Number(v.replace(",", "."));

function diffText(diff: number) {
  if (Math.abs(diff) < 0.005) return "bateu";
  return diff < 0 ? `falta ${brl(Math.abs(diff))}` : `sobra ${brl(diff)}`;
}

function diffColor(diff: number) {
  if (Math.abs(diff) < 0.005) return "var(--success)";
  return "var(--danger)";
}

export function CashClosingScreen({ session, onClosed }: { session: UserSession | null; onClosed?: () => void }) {
  const [summary, setSummary] = useState<CashSummary | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [addMethod, setAddMethod] = useState<PaymentInput["method"]>("cash");
  const [addBrand, setAddBrand] = useState<CardBrand | "">("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<CloseRegisterResult | null>(null);
  const [closing, setClosing] = useState(false);
  // Contagem cega em duas etapas: "count" = o operador só digita o que contou,
  // sem ver esperado nem diferença; "review" = contagem travada, aí sim
  // aparecem o esperado, as diferenças e a justificativa.
  const [stage, setStage] = useState<"count" | "review">("count");
  // Comandas ainda abertas: o fechamento pede o motivo de ficarem pendentes.
  const [openTabs, setOpenTabs] = useState<{ id: string; tabLabel: string | null; runningTotal: number }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [movementType, setMovementType] = useState<"deposit" | "withdrawal">("deposit");
  const [movementAmount, setMovementAmount] = useState("");
  const [movementDescription, setMovementDescription] = useState("");
  const [movementSaving, setMovementSaving] = useState(false);
  const [movementError, setMovementError] = useState<string | null>(null);
  const [movementDone, setMovementDone] = useState<string | null>(null);
  // Retirada: "expense" = pagar uma despesa (vira conta paga); "transfer" = entregar o dinheiro a outra conta.
  const [withdrawalPurpose, setWithdrawalPurpose] = useState<"expense" | "transfer">("expense");
  const [accounts, setAccounts] = useState<MoneyAccountOption[]>([]);
  const [counterpartAccountId, setCounterpartAccountId] = useState("");

  async function refresh(keepCounted = false) {
    invoke<{ id: string; tabLabel: string | null; runningTotal: number }[]>("list_open_sales")
      .then(setOpenTabs)
      .catch(() => setOpenTabs([]));
    try {
      const s = await invoke<CashSummary>("get_cash_summary");
      setSummary(s);
      setRows((prev) => {
        const counted = (m: string, b: CardBrand | null) =>
          keepCounted ? prev.find((r) => r.method === m && r.cardBrand === b)?.countedAmount ?? "" : "";
        const expected: Row[] = s.lines.map((l) => ({ ...l, countedAmount: counted(l.method, l.cardBrand) }));
        const manual = keepCounted ? prev.filter((r) => r.manual && !expected.some((e) => e.method === r.method && e.cardBrand === r.cardBrand)) : [];
        return [...expected, ...manual];
      });
      setError(null);
    } catch (err) {
      setError(typeof err === "string" ? err : "Erro ao carregar resumo do caixa");
    }
  }

  useEffect(() => {
    refresh();
    invoke<MoneyAccountOption[]>("list_money_accounts")
      .then((list) => {
        setAccounts(list);
        setCounterpartAccountId(list[0]?.id ?? "");
      })
      .catch(() => setAccounts([]));
  }, []);

  const isTransfer = movementType === "deposit" || withdrawalPurpose === "transfer";
  const counterpartName = accounts.find((a) => a.id === counterpartAccountId)?.name ?? "Dinheiro com o dono";

  function updateCounted(index: number, value: string) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, countedAmount: value } : r)));
  }

  function addRow() {
    const cardBrand = addMethod === "debit" || addMethod === "credit" ? (addBrand || "outra") : null;
    if (rows.some((r) => r.method === addMethod && r.cardBrand === cardBrand)) return;
    setRows((prev) => [
      ...prev,
      { method: addMethod, cardBrand: cardBrand as CardBrand | null, expectedAmount: 0, countedAmount: "", manual: true },
    ]);
    setAddBrand("");
  }

  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, i) => i !== index));
  }

  const allCounted = rows.length > 0 && rows.every((r) => r.countedAmount.trim() !== "" && Number.isFinite(parseAmount(r.countedAmount)));
  const totalExpected = rows.reduce((sum, r) => sum + r.expectedAmount, 0);
  const totalCounted = rows.reduce((sum, r) => sum + (parseAmount(r.countedAmount) || 0), 0);
  const hasDifference = allCounted && rows.some((r) => Math.abs(parseAmount(r.countedAmount) - r.expectedAmount) >= 0.005);
  const needsNote = hasDifference || openTabs.length > 0;
  const canClose = allCounted && (!needsNote || note.trim().length > 0) && !closing;

  async function handleMovementSubmit() {
    const amount = parseAmount(movementAmount);
    if (!amount || amount <= 0) {
      setMovementError("Informe um valor maior que zero");
      return;
    }
    if (movementType === "withdrawal" && withdrawalPurpose === "expense" && !movementDescription.trim()) {
      setMovementError("Pagamento de despesa precisa de uma descrição (ex.: fornecedor gelo) — ela entra direto como despesa no financeiro");
      return;
    }
    setMovementSaving(true);
    setMovementError(null);
    try {
      await invoke("create_cash_movement", {
        input: {
          employeeId: session?.id ?? null,
          type: movementType,
          amount,
          description: movementDescription.trim() || null,
          counterpartAccountId: isTransfer ? counterpartAccountId || null : null,
          purpose: movementType === "withdrawal" ? withdrawalPurpose : "transfer",
        },
      });
      setMovementDone(
        movementType === "deposit"
          ? `Aporte de ${brl(amount)} registrado (veio de: ${counterpartName}).`
          : withdrawalPurpose === "expense"
            ? `Retirada de ${brl(amount)} registrada e lançada no financeiro como despesa paga.`
            : `Retirada de ${brl(amount)} registrada (entregue para: ${counterpartName}).`,
      );
      setMovementAmount("");
      setMovementDescription("");
      setStage("count");
      await refresh(true);
    } catch (err) {
      setMovementError(typeof err === "string" ? err : "Erro ao registrar movimento de caixa");
    } finally {
      setMovementSaving(false);
    }
  }

  async function handleClose() {
    setClosing(true);
    setError(null);
    try {
      const closeResult = await invoke<CloseRegisterResult>("close_register", {
        input: {
          employeeId: session?.id ?? null,
          note: note.trim() || null,
          lines: rows.map((r) => ({
            method: r.method,
            cardBrand: r.cardBrand,
            countedAmount: parseAmount(r.countedAmount) || 0,
          })),
        },
      });
      await refresh();
      setNote("");
      setStage("count");
      setResult(closeResult);
      onClosed?.();
    } catch (err) {
      setError(typeof err === "string" ? err : "Erro ao fechar o caixa");
    } finally {
      setClosing(false);
    }
  }

  const b = summary?.cashBreakdown;

  return (
    <div style={{ padding: 20, maxWidth: 820 }} className="stack">
      <h2>Fechamento de caixa</h2>
      {summary && (
        <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", margin: 0 }}>
          Período: {new Date(summary.periodStart).toLocaleString("pt-BR")} até {new Date(summary.periodEnd).toLocaleString("pt-BR")}
        </p>
      )}

      {result && (
        <div className="card" style={{ borderColor: "var(--brand-accent)" }}>
          <p className="row" style={{ fontWeight: 700, margin: 0, gap: 6 }}>
            <IconCheck /> Caixa fechado
          </p>
          <div className="stack" style={{ gap: 4, marginTop: 8 }}>
            {result.lines.map((l, i) => (
              <div key={i} className="row" style={{ justifyContent: "space-between" }}>
                <span>{paymentLabel(l)}</span>
                <span style={{ color: diffColor(l.difference), fontWeight: 600 }}>{diffText(l.difference)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && <p style={{ color: "var(--danger)" }}>{error}</p>}

      {/* Como o dinheiro esperado na gaveta foi composto — só depois da contagem travada */}
      {b && stage === "review" && (
        <div className="card stack" style={{ gap: 6 }}>
          <h3 style={{ margin: 0 }}>Dinheiro esperado na gaveta</h3>
          <BreakdownLine label="Troco inicial (abertura)" value={b.opening} />
          <BreakdownLine label="Vendas em dinheiro" value={b.cashSales} sign="+" />
          <BreakdownLine label="Aportes" value={b.deposits} sign="+" />
          <BreakdownLine label="Retiradas" value={b.withdrawals} sign="−" />
          <div className="row" style={{ justifyContent: "space-between", borderTop: "1px solid var(--border)", paddingTop: 6, fontWeight: 700 }}>
            <span>Esperado em dinheiro</span>
            <span>{brl(b.opening + b.cashSales + b.deposits - b.withdrawals)}</span>
          </div>
        </div>
      )}

      {/* Aportes e retiradas do turno, um por um, + lançar novo (só enquanto conta) */}
      {stage === "count" && (
      <div className="card stack" style={{ gap: 10 }}>
        <h3 style={{ margin: 0 }}>Aportes e retiradas do turno</h3>
        {summary && summary.movements.length === 0 && (
          <p style={{ margin: 0, color: "var(--text-muted)" }}>Nenhum aporte ou retirada neste turno.</p>
        )}
        {summary && summary.movements.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Hora</th>
                <th>Tipo</th>
                <th>Descrição</th>
                <th>Por</th>
                <th className="num">Valor</th>
              </tr>
            </thead>
            <tbody>
              {summary.movements.map((m, i) => (
                <tr key={i}>
                  <td>{time(m.createdAt)}</td>
                  <td>{m.type === "deposit" ? "Aporte" : "Retirada"}</td>
                  <td>{m.description ?? "—"}</td>
                  <td>{m.employeeName ?? "—"}</td>
                  <td className="num" style={{ fontWeight: 600 }}>
                    {m.type === "deposit" ? "+" : "−"} {brl(m.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="row" style={{ gap: 8 }}>
          {(["deposit", "withdrawal"] as const).map((t) => (
            <button
              key={t}
              className={movementType === t ? "btn-primary" : "btn-ghost"}
              onClick={() => {
                setMovementType(t);
                setMovementDone(null);
                setMovementError(null);
              }}
            >
              {t === "deposit" ? "Aporte" : "Retirada"}
            </button>
          ))}
        </div>
        {movementType === "withdrawal" && (
          <div className="row" style={{ gap: 8 }}>
            {(["expense", "transfer"] as const).map((p) => (
              <button
                key={p}
                className={withdrawalPurpose === p ? "btn-primary" : "btn-ghost"}
                onClick={() => {
                  setWithdrawalPurpose(p);
                  setMovementError(null);
                }}
              >
                {p === "expense" ? "Pagar despesa" : "Entregar para..."}
              </button>
            ))}
          </div>
        )}
        {isTransfer && accounts.length > 0 && (
          <label className="row" style={{ gap: 8 }}>
            <span style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
              {movementType === "deposit" ? "Veio de" : "Entregue para"}
            </span>
            <select value={counterpartAccountId} onChange={(e) => setCounterpartAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
          <input
            type="number"
            step="0.01"
            placeholder="Valor"
            value={movementAmount}
            onChange={(e) => setMovementAmount(e.target.value)}
            style={{ width: 120 }}
          />
          <input
            type="text"
            placeholder={
              movementType === "withdrawal" && withdrawalPurpose === "expense"
                ? "Descrição (ex.: pagamento fornecedor gelo)"
                : "Descrição (opcional)"
            }
            value={movementDescription}
            onChange={(e) => setMovementDescription(e.target.value)}
            style={{ flex: 1, minWidth: 220 }}
          />
          <button onClick={handleMovementSubmit} disabled={movementSaving}>
            {movementSaving ? "Salvando..." : movementType === "deposit" ? "Lançar aporte" : "Lançar retirada"}
          </button>
        </div>
        {movementType === "withdrawal" && withdrawalPurpose === "expense" && (
          <p style={{ color: "var(--text-muted)", fontSize: "0.8rem", margin: 0 }}>
            Essa descrição vira a despesa no financeiro — já entra como paga, sem precisar lançar de novo.
          </p>
        )}
        {movementType === "withdrawal" && withdrawalPurpose === "transfer" && (
          <p style={{ color: "var(--text-muted)", fontSize: "0.8rem", margin: 0 }}>
            O dinheiro sai da gaveta e fica registrado na conta escolhida (não é despesa).
          </p>
        )}
        {movementError && <p style={{ color: "var(--danger)", margin: 0 }}>{movementError}</p>}
        {movementDone && <p style={{ color: "var(--success)", margin: 0 }}>{movementDone}</p>}
      </div>
      )}

      {/* Conferência — contagem cega */}
      <div className="card stack" style={{ gap: 10 }}>
        <h3 style={{ margin: 0 }}>{stage === "count" ? "1. Conte a gaveta" : "2. Conferência"}</h3>
        <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.85rem" }}>
          {stage === "count"
            ? "Conte o dinheiro da gaveta e some os comprovantes da maquininha por forma e bandeira. Digite o que contou: o sistema só mostra quanto deveria ter depois que você confirmar a contagem."
            : "Contagem confirmada e travada. Agora aparecem o que o sistema esperava e as diferenças."}
        </p>
        <div style={{ overflow: "hidden", border: "1px solid var(--border)", borderRadius: "var(--radius)" }}>
          <table>
            <thead>
              <tr>
                <th>Forma</th>
                {stage === "review" && <th className="num">Esperado</th>}
                <th className={stage === "review" ? "num" : undefined}>Contado</th>
                {stage === "review" && <th>Diferença</th>}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ textAlign: "center", color: "var(--text-muted)", padding: 24 }}>
                    Nada a conferir neste turno ainda.
                  </td>
                </tr>
              )}
              {rows.map((r, i) => {
                const filled = r.countedAmount.trim() !== "";
                const diff = (parseAmount(r.countedAmount) || 0) - r.expectedAmount;
                return (
                  <tr key={`${r.method}-${r.cardBrand ?? ""}`}>
                    <td>
                      {paymentLabel(r)}
                      {r.manual && <small style={{ display: "block", color: "var(--text-muted)" }}>adicionada à mão</small>}
                    </td>
                    {stage === "review" && <td className="num">{brl(r.expectedAmount)}</td>}
                    <td className={stage === "review" ? "num" : undefined}>
                      {stage === "count" ? (
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="0,00"
                          aria-label={`Valor contado em ${paymentLabel(r)}`}
                          value={r.countedAmount}
                          onChange={(e) => updateCounted(i, e.target.value)}
                          style={{ width: 120 }}
                        />
                      ) : (
                        <strong>{brl(parseAmount(r.countedAmount) || 0)}</strong>
                      )}
                    </td>
                    {stage === "review" && (
                      <td style={{ fontWeight: 700, color: filled ? diffColor(diff) : "var(--text-muted)" }}>
                        {filled ? diffText(diff) : "—"}
                      </td>
                    )}
                    <td>
                      {r.manual && stage === "count" && (
                        <button className="btn-ghost" onClick={() => removeRow(i)} title="Remover linha adicionada" aria-label="Remover linha adicionada">
                          <IconClose />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {allCounted && stage === "review" && (
              <tfoot>
                <tr style={{ fontWeight: 700 }}>
                  <td>Total</td>
                  <td className="num">{brl(totalExpected)}</td>
                  <td className="num">{brl(totalCounted)}</td>
                  <td style={{ color: diffColor(totalCounted - totalExpected) }}>{diffText(totalCounted - totalExpected)}</td>
                  <td></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {stage === "count" && (
        <details>
          <summary style={{ cursor: "pointer", color: "var(--text-muted)", fontSize: "0.85rem" }}>
            Contei uma forma que não está na lista
          </summary>
          <p style={{ color: "var(--text-muted)", fontSize: "0.8rem", margin: "6px 0" }}>
            Use quando a maquininha mostra um valor numa forma/bandeira que o sistema não esperava (ex.: venda lançada
            como Visa, mas passou como Elo). O esperado dela é R$ 0,00 — a diferença fica registrada.
          </p>
          <div className="row">
            <select value={addMethod} onChange={(e) => setAddMethod(e.target.value as PaymentInput["method"])}>
              {(Object.keys(METHOD_LABELS) as PaymentInput["method"][])
                .filter((m) => m !== "on_account")
                .map((m) => (
                  <option key={m} value={m}>
                    {METHOD_LABELS[m]}
                  </option>
                ))}
            </select>
            {(addMethod === "debit" || addMethod === "credit") && (
              <select value={addBrand} onChange={(e) => setAddBrand(e.target.value as CardBrand)}>
                <option value="">Bandeira...</option>
                {CARD_BRANDS.map((brand) => (
                  <option key={brand.value} value={brand.value}>
                    {brand.label}
                  </option>
                ))}
              </select>
            )}
            <button onClick={addRow}>+ Adicionar linha</button>
          </div>
        </details>
        )}

        {summary && summary.onAccountTotal > 0 && (
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-muted)" }}>
            Fiado lançado no turno: <strong>{brl(summary.onAccountTotal)}</strong> — não entra na conferência (não é
            dinheiro na gaveta); fica no saldo de cada cliente.
          </p>
        )}
      </div>

      {openTabs.length > 0 && (
        <div className="card stack" style={{ gap: 4, borderColor: "var(--danger)" }} role="alert">
          <strong>
            {openTabs.length === 1 ? "1 comanda ainda está aberta" : `${openTabs.length} comandas ainda estão abertas`}
          </strong>
          <span>
            {openTabs.map((t) => `${t.tabLabel ?? "Comanda"} (${brl(t.runningTotal)})`).join(" · ")}
          </span>
          <span style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
            Feche ou exclua na tela Comandas. Se o cliente vai pagar depois, ela fica pendente: escreva o motivo abaixo
            (vai para o painel).
          </span>
        </div>
      )}

      {stage === "review" && needsNote && (
        <div className="card stack" style={{ gap: 6, borderColor: "var(--danger)" }}>
          <label htmlFor="closing-note" style={{ fontWeight: 600 }}>
            {hasDifference && openTabs.length > 0
              ? "O caixa tem diferença e comanda aberta — explique (obrigatório)"
              : hasDifference
                ? "O caixa tem diferença — explique o que aconteceu (obrigatório)"
                : "Por que a comanda ficou aberta? (obrigatório)"}
          </label>
          <textarea
            id="closing-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ex.: dei troco a mais de R$ 5,00 numa venda das 14h; venda no Elo foi registrada como Visa"
            style={{ width: "100%", fontFamily: "inherit", fontSize: "0.95rem", padding: 8 }}
          />
          <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            A justificativa vai junto com o fechamento pro painel (alerta de quebra de caixa).
          </span>
        </div>
      )}

      {stage === "count" ? (
        <div className="stack" style={{ gap: 6 }}>
          <button className="btn-primary" onClick={() => setStage("review")} disabled={!allCounted}>
            <IconLock /> {allCounted ? "Confirmar contagem" : "Preencha o contado de todas as linhas"}
          </button>
          <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            Depois de confirmar, os valores contados não podem mais ser alterados. Se errar a digitação, explique na
            justificativa.
          </span>
        </div>
      ) : (
        <button className="btn-primary" onClick={handleClose} disabled={!canClose}>
          {closing ? "Fechando..." : needsNote && !note.trim() ? "Escreva a justificativa" : "Fechar caixa"}
        </button>
      )}
    </div>
  );
}

function BreakdownLine({ label, value, sign }: { label: string; value: number; sign?: "+" | "−" }) {
  return (
    <div className="row" style={{ justifyContent: "space-between" }}>
      <span style={{ color: "var(--text-muted)" }}>{label}</span>
      <span style={{ fontVariantNumeric: "tabular-nums" }}>
        {sign ?? ""} {brl(value)}
      </span>
    </div>
  );
}
