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

export interface PaymentInput {
  method: "cash" | "debit" | "credit" | "pix" | "on_account";
  amount: number;
  acquirerId?: string | null;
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
