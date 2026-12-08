import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import type { OpenablePack, OpenResult, UserSession } from "../types";
import { useToast } from "./Toast";

function fmt(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ",");
}

/** Texto do aviso depois de abrir: "Abriu 1 EIGHT BOX: +20 em EIGHT SOLTO". */
export function openedMessage(r: OpenResult) {
  const lb = r.leftoverBefore ?? 0;
  const extra =
    lb >= 1
      ? ` (o sistema ainda achava que sobravam ${fmt(lb)} do anterior — anotado como diferença)`
      : lb <= -1
        ? ` (o sistema estava em ${fmt(lb)}: vendas sem estoque registrado — zerado)`
        : "";
  return `Abriu 1 ${r.productName}: +${fmt(r.added)} em ${r.childName.replace(/ — ABERTA \(ml\)$/, " aberta (ml)")}${extra}`;
}

/**
 * Botão "Abrir" do caixa: o operador abriu um maço/pacote/garrafa na prateleira
 * e registra aqui — sai 1 fechado do estoque e entram os soltos (ou os ml).
 */
export function OpenPackModal({ session, onClose }: { session: UserSession; onClose: (opened: boolean) => void }) {
  const [items, setItems] = useState<OpenablePack[]>([]);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  function load() {
    invoke<OpenablePack[]>("list_openable").then(setItems);
  }
  useEffect(() => {
    load();
    inputRef.current?.focus();
  }, []);

  const shown = items.filter((i) => {
    const words = filter.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/\s+/).filter(Boolean);
    const hay = `${i.name} ${i.childName}`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    return words.every((w) => hay.includes(w));
  });

  async function open(item: OpenablePack) {
    setBusy(item.productId);
    try {
      const r = await invoke<OpenResult>("open_package", { productId: item.productId, employeeName: session.name });
      toast(openedMessage(r), "success");
      setOpened(true);
      load();
    } catch (err) {
      toast(String(err), "error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="receipt-overlay no-print" onClick={() => onClose(opened)}>
      <div
        className="receipt-dialog stack"
        role="dialog"
        aria-label="Abrir maço, pacote ou garrafa"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose(opened);
        }}
        style={{ width: 620, maxWidth: "95vw" }}
      >
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0 }}>Abrir maço, pacote ou garrafa</h2>
          <button className="btn-ghost" onClick={() => onClose(opened)}>
            Fechar <span className="shortcut">Esc</span>
          </button>
        </div>
        <p style={{ margin: 0, color: "var(--text-muted)" }}>
          Use quando o aberto anterior ACABOU e você abriu um novo: sai 1 fechado do estoque, o que sobrava no sistema é
          zerado e entram as unidades soltas (ou os ml da garrafa).
        </p>
        <input
          ref={inputRef}
          placeholder="Filtrar pelo nome..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ fontSize: "1.05rem", padding: "10px 12px" }}
        />
        {items.length === 0 ? (
          <p style={{ color: "var(--text-muted)" }}>
            Nenhum produto configurado para abrir. No painel, entre em "Abrir e doses" e marque o que vira solto.
          </p>
        ) : (
          <div style={{ maxHeight: "55vh", overflowY: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th>Fechado</th>
                  <th>Vira</th>
                  <th style={{ textAlign: "right" }}>Estoque</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => (
                  <tr key={i.productId}>
                    <td style={{ fontWeight: 600 }}>{i.name}</td>
                    <td>
                      {fmt(i.childQty)} × {i.childName.replace(/ — ABERTA \(ml\)$/, " (ml)")}
                    </td>
                    <td style={{ textAlign: "right", color: i.stockQty <= 0 ? "var(--danger, #b91c1c)" : undefined }}>
                      {fmt(i.stockQty)} fech. · {fmt(i.childStock)} {i.childName.endsWith("(ml)") ? "ml" : "soltos"}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <button className="btn-primary" disabled={busy !== null} onClick={() => open(i)}>
                        {busy === i.productId ? "Abrindo..." : "Abrir 1"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
