import { BRAND } from "../theme";
import type { CardBrand, CartLine, PaymentInput } from "../types";
import { brl } from "../format";

const CARD_BRAND_LABEL: Record<CardBrand, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  elo: "Elo",
  amex: "Amex",
  hipercard: "Hipercard",
  outra: "Outra",
};

const METHOD_LABEL: Record<PaymentInput["method"], string> = {
  cash: "Dinheiro",
  pix: "Pix",
  debit: "Débito",
  credit: "Crédito",
  on_account: "Fiado",
};

export interface ReceiptData {
  saleId: string;
  closedAt: string;
  employeeName: string;
  items: CartLine[];
  payments: PaymentInput[];
  total: number;
}

/** Recibo pra impressora térmica 80mm — exibido num modal (não imprime nada ainda) e impresso quando o atendente clica "Imprimir". */
export function ReceiptModal({ sale, onClose }: { sale: ReceiptData; onClose: () => void }) {
  return (
    <div className="receipt-overlay no-print" onClick={onClose}>
      <div className="receipt-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="receipt-print">
          <Receipt sale={sale} />
        </div>
        <div className="row no-print" style={{ marginTop: 12, justifyContent: "center", gap: 8 }}>
          <button className="btn-primary" onClick={() => window.print()}>
            Imprimir recibo
          </button>
          <button className="btn-ghost" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

function Receipt({ sale }: { sale: ReceiptData }) {
  return (
    <div style={{ fontFamily: "monospace", fontSize: 12, width: "80mm", padding: "4mm", color: "#000", background: "#fff" }}>
      <p style={{ textAlign: "center", fontWeight: 700, margin: 0 }}>{BRAND.name}</p>
      <p style={{ textAlign: "center", margin: "2px 0" }}>{new Date(sale.closedAt).toLocaleString("pt-BR")}</p>
      <hr />
      {sale.items.map((line) => (
        <div key={line.product.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span>
            {line.quantity}x {line.product.name}
          </span>
          <span>{brl((line.quantity * line.unitPrice - line.discount))}</span>
        </div>
      ))}
      <hr />
      <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
        <span>TOTAL</span>
        <span>{brl(sale.total)}</span>
      </div>
      <hr />
      {sale.payments.map((p, i) => (
        <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span>
            {METHOD_LABEL[p.method]}
            {p.cardBrand ? ` (${CARD_BRAND_LABEL[p.cardBrand]})` : ""}
          </span>
          <span>{brl(p.amount)}</span>
        </div>
      ))}
      <hr />
      <p style={{ margin: "2px 0" }}>Atendente: {sale.employeeName}</p>
      <p style={{ margin: "2px 0", fontSize: 10 }}>Venda #{sale.saleId.slice(0, 8)}</p>
      <p style={{ textAlign: "center", marginTop: 8 }}>Obrigado pela preferência!</p>
    </div>
  );
}
