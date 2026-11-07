export interface Product {
  id: string;
  sku: string | null;
  name: string;
  unit: string;
  costAvg: number;
  priceSale: number;
  isCombo: boolean;
  stockQty: number;
}

export interface UserSession {
  id: string;
  name: string;
  roleName: string | null;
}

export interface CartLine {
  product: Product;
  quantity: number;
  unitPrice: number;
  discount: number;
}

export type CardBrand = "visa" | "mastercard" | "elo" | "amex" | "hipercard" | "outra";

export interface PaymentInput {
  method: "cash" | "debit" | "credit" | "pix" | "on_account";
  amount: number;
  acquirerId?: string | null;
  cardBrand?: CardBrand | null;
  installments?: number | null;
  grossAmount?: number | null;
  feePercentSnapshot?: number | null;
  netAmount?: number | null;
}

export interface SaleSummary {
  saleId: string;
  total: number;
}

export interface TodaySummary {
  total: number;
  salesCount: number;
}

export interface CashLine {
  method: PaymentInput["method"];
  cardBrand: CardBrand | null;
  expectedAmount: number;
}

export interface CashSummary {
  periodStart: string;
  periodEnd: string;
  lines: CashLine[];
}

export interface CashClosingLineResult extends CashLine {
  countedAmount: number;
  difference: number;
}

export interface CloseRegisterResult {
  id: string;
  periodStart: string;
  periodEnd: string;
  lines: CashClosingLineResult[];
}
