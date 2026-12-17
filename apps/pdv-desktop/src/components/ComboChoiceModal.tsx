import { useEffect, useMemo, useRef, useState } from "react";
import { brl } from "../format";
import type { ChoiceGroup, ChosenCombo, Product } from "../types";

/** Tira o "— ABERTA (ml)" e palavras repetidas do nome do combo pra a escolha ficar curta. */
function shortName(name: string) {
  return name.replace(/ — ABERTA \(ml\)$/, "");
}

/**
 * Copão/combo com escolha: a atendente escolhe o sabor do gelo, o energético
 * etc. Teclado: números escolhem a opção do grupo atual, Backspace desfaz,
 * Enter confirma, Esc cancela.
 */
export function ComboChoiceModal({
  product,
  groups,
  onConfirm,
  onCancel,
}: {
  product: Product;
  groups: ChoiceGroup[];
  onConfirm: (choice: ChosenCombo) => void;
  onCancel: () => void;
}) {
  // picks[g] = lista de productIds escolhidos no grupo g (pode repetir).
  const [picks, setPicks] = useState<string[][]>(() => groups.map(() => []));
  const dialogRef = useRef<HTMLDivElement>(null);

  const current = picks.findIndex((p, i) => p.length < groups[i].picks);
  const complete = current === -1;

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  function pick(gi: number, productId: string) {
    setPicks((prev) =>
      prev.map((p, i) => {
        if (i !== gi) return p;
        if (groups[gi].picks === 1) return [productId]; // escolha única: troca
        return p.length < groups[gi].picks ? [...p, productId] : p;
      }),
    );
  }

  function unpick(gi: number, productId: string) {
    setPicks((prev) =>
      prev.map((p, i) => {
        if (i !== gi) return p;
        const idx = p.lastIndexOf(productId);
        return idx === -1 ? p : [...p.slice(0, idx), ...p.slice(idx + 1)];
      }),
    );
  }

  function undoLast() {
    for (let gi = picks.length - 1; gi >= 0; gi--) {
      if (picks[gi].length > 0) {
        const id = picks[gi][picks[gi].length - 1];
        unpick(gi, id);
        return;
      }
    }
  }

  const result = useMemo<ChosenCombo | null>(() => {
    if (!complete) return null;
    const totals = new Map<string, { name: string; qty: number }>();
    const labelParts: string[] = [];
    let priceDelta = 0;
    groups.forEach((g, gi) => {
      const counts = new Map<string, number>();
      for (const id of picks[gi]) counts.set(id, (counts.get(id) ?? 0) + 1);
      for (const [id, n] of counts) {
        const opt = g.options.find((o) => o.productId === id)!;
        const prev = totals.get(id);
        totals.set(id, { name: opt.name, qty: (prev?.qty ?? 0) + opt.quantity * n });
        const delta = (opt.priceDelta ?? 0) * n;
        priceDelta += delta;
        const extra = delta ? ` ${delta > 0 ? "+" : "−"}${brl(Math.abs(delta))}` : "";
        labelParts.push((n > 1 ? `${n}x ${shortName(opt.name)}` : shortName(opt.name)) + extra);
      }
    });
    const choices = [...totals.entries()]
      .map(([productId, v]) => ({ productId, name: v.name, qty: Math.round(v.qty * 1000) / 1000 }))
      .sort((a, b) => a.productId.localeCompare(b.productId));
    priceDelta = Math.round(priceDelta * 100) / 100;
    return {
      key: choices.map((c) => `${c.productId}:${c.qty}`).join(",") + (priceDelta ? `|${priceDelta}` : ""),
      label: labelParts.join(", "),
      choices,
      priceDelta,
    };
  }, [complete, groups, picks]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (result) onConfirm(result);
    } else if (e.key === "Backspace") {
      e.preventDefault();
      undoLast();
    } else if (/^[1-9]$/.test(e.key) && current !== -1) {
      const opt = groups[current].options[Number(e.key) - 1];
      if (opt) {
        e.preventDefault();
        pick(current, opt.productId);
      }
    }
  }

  return (
    <div className="receipt-overlay no-print" onClick={onCancel}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="receipt-dialog stack"
        role="dialog"
        aria-label={`Escolhas do ${product.name}`}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
        style={{ width: 680, maxWidth: "95vw", outline: "none" }}
      >
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0 }}>{product.name}</h2>
          <button className="btn-ghost" onClick={onCancel}>
            Cancelar <span className="shortcut">Esc</span>
          </button>
        </div>

        {groups.map((g, gi) => {
          const chosen = picks[gi];
          const active = gi === current;
          return (
            <div
              key={g.id}
              className="stack"
              style={{
                gap: 8,
                padding: 12,
                borderRadius: 10,
                border: `2px solid ${active ? "var(--brand-accent)" : "var(--border, #ddd)"}`,
              }}
            >
              <div className="row" style={{ justifyContent: "space-between" }}>
                <strong>
                  {g.name} {g.picks > 1 ? `— escolha ${g.picks}` : ""}
                </strong>
                <span style={{ color: chosen.length === g.picks ? "var(--success, green)" : "var(--text-muted)", fontWeight: 600 }}>
                  {chosen.length}/{g.picks}
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 8 }}>
                {g.options.map((o, oi) => {
                  const n = chosen.filter((id) => id === o.productId).length;
                  const out = o.stock <= 0;
                  return (
                    <div key={o.productId} className="row" style={{ gap: 4, alignItems: "stretch" }}>
                      <button
                        className={n > 0 ? "btn-primary" : "btn-ghost"}
                        onClick={() => pick(gi, o.productId)}
                        style={{ flex: 1, textAlign: "left", justifyContent: "flex-start", border: "1px solid var(--border, #ccc)" }}
                        title={out ? "O sistema diz que acabou (pode lançar mesmo assim)" : undefined}
                      >
                        {active && oi < 9 && <span className="shortcut" style={{ marginLeft: 0, marginRight: 6 }}>{oi + 1}</span>}
                        <span style={{ flex: 1 }}>
                          {shortName(o.name)}
                          {o.priceDelta ? (
                            <strong style={{ marginLeft: 6, color: o.priceDelta > 0 ? "var(--danger)" : "var(--success)" }}>
                              {o.priceDelta > 0 ? "+" : "−"}
                              {brl(Math.abs(o.priceDelta))}
                            </strong>
                          ) : null}
                          {out && <small style={{ display: "block", opacity: 0.7 }}>sem estoque no sistema</small>}
                        </span>
                        {n > 0 && <strong>{g.picks > 1 ? `${n}x` : "✓"}</strong>}
                      </button>
                      {n > 0 && g.picks > 1 && (
                        <button className="btn-ghost" onClick={() => unpick(gi, o.productId)} aria-label={`Tirar 1 ${o.name}`} title="Tirar 1">
                          −
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
            Números escolhem · Backspace desfaz · Enter confirma
          </span>
          <button className="btn-primary" disabled={!result} onClick={() => result && onConfirm(result)}>
            {complete ? "Confirmar" : `Falta escolher: ${groups[current].name}`} <span className="shortcut">Enter</span>
          </button>
        </div>
      </div>
    </div>
  );
}
