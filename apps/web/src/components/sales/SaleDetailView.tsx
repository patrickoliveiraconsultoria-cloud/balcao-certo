"use client";
import type { SaleDetail } from "@/lib/api";
import { brl } from "@/lib/format";

export const PAYMENT_LABEL: Record<string, string> = {
  cash: "Dinheiro",
  debit: "Débito",
  credit: "Crédito",
  pix: "Pix",
  on_account: "Fiado",
};

export function paymentText(p: SaleDetail["payments"][number]) {
  const base = PAYMENT_LABEL[p.method] ?? p.method;
  const brand = p.cardBrand ? ` ${p.cardBrand}` : "";
  const parc = p.installments && p.installments > 1 ? ` ${p.installments}x` : "";
  return `${base}${brand}${parc}`;
}

/** Itens e pagamentos de uma venda, para abrir dentro de uma lista. */
export function SaleDetailView({ sale }: { sale: SaleDetail }) {
  const paid = sale.payments.reduce((t, p) => t + p.amount, 0);
  return (
    <div className="space-y-3 rounded border bg-zinc-50 p-3 text-sm">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-zinc-600">
        <span>
          Vendido por <strong>{sale.employeeName}</strong>
        </span>
        {sale.terminalLabel && <span>Caixa: {sale.terminalLabel}</span>}
        <span>
          {sale.type === "comanda" ? `Comanda${sale.tabLabel ? ` "${sale.tabLabel}"` : ""}` : "Venda avulsa"}
          {sale.type === "comanda" && ` · aberta ${new Date(sale.openedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`}
        </span>
        {sale.customerName && <span>Cliente: {sale.customerName}</span>}
        {sale.status === "cancelled" && <span className="font-medium text-red-700">VENDA CANCELADA</span>}
      </div>
      <table className="w-full">
        <thead>
          <tr className="text-left text-xs text-zinc-500">
            <th className="py-1 pr-3 font-medium">Produto</th>
            <th className="py-1 pr-3 text-right font-medium">Qtd</th>
            <th className="py-1 pr-3 text-right font-medium">Preço</th>
            <th className="py-1 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody>
          {sale.items.map((i, idx) => (
            <tr key={idx} className="border-t">
              <td className="py-1 pr-3">
                {i.name}
                {i.choicesLabel && <span className="block text-xs text-zinc-500">{i.choicesLabel}</span>}
              </td>
              <td className="py-1 pr-3 text-right tabular-nums">{i.quantity.toLocaleString("pt-BR")}</td>
              <td className="py-1 pr-3 text-right tabular-nums">
                {brl(i.unitPrice)}
                {i.discount > 0 && <span className="block text-xs text-amber-700">desconto {brl(i.discount)}</span>}
              </td>
              <td className="py-1 text-right tabular-nums">{brl(i.total)}</td>
            </tr>
          ))}
          <tr className="border-t font-medium">
            <td className="py-1 pr-3" colSpan={3}>
              Total
            </td>
            <td className="py-1 text-right tabular-nums">{brl(sale.total)}</td>
          </tr>
        </tbody>
      </table>
      <div>
        <span className="text-xs text-zinc-500">Pagamento:</span>{" "}
        {sale.payments.length === 0
          ? "—"
          : sale.payments.map((p, idx) => (
              <span key={idx} className="mr-3 inline-block">
                {paymentText(p)} <strong>{brl(p.amount)}</strong>
              </span>
            ))}
        {sale.payments.length > 0 && paid - sale.total > 0.009 && (
          <span className="text-xs text-zinc-500">(troco {brl(paid - sale.total)})</span>
        )}
      </div>
    </div>
  );
}
