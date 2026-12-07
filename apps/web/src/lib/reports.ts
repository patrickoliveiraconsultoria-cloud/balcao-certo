const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

function authHeaders() {
  const token = typeof window !== "undefined" ? localStorage.getItem("accessToken") : null;
  return token ? { Authorization: `Bearer ${token}` } : undefined;
}

async function get<T>(path: string, params: object): Promise<T> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params as Record<string, string | undefined>)) {
    if (value) query.set(key, value);
  }
  const qs = query.toString();
  const res = await fetch(`${API_URL}${path}${qs ? `?${qs}` : ""}`, { headers: authHeaders() });
  if (res.status === 401 && typeof window !== "undefined") {
    localStorage.removeItem("accessToken");
    window.location.href = "/login";
    throw new Error("Sessão expirada");
  }
  if (!res.ok) throw new Error(`Erro ao carregar ${path} (${res.status})`);
  return res.json();
}

export interface ReportPeriod {
  from?: string;
  to?: string;
}

export interface SalesSummary {
  total: number;
  saleCount: number;
  averageTicket: number;
  previousTotal: number;
  changePercent: number | null;
}

export interface SalesByEmployee {
  name: string;
  total: number;
  saleCount: number;
}

export interface SalesByHour {
  hour: number;
  total: number;
  saleCount: number;
}

export interface SalesByWeekday {
  weekday: number;
  total: number;
  saleCount: number;
}

export interface AbcCurveRow {
  name: string;
  total: number;
  quantity: number;
  cumulativePercent: number;
  abcClass: "A" | "B" | "C";
}

export interface PaymentMethodReportRow {
  method: string;
  cardBrand: string | null;
  total: number;
}

export interface AcquirerFeeRow {
  acquirerName: string | null;
  gross: number;
  net: number;
  fee: number;
  feePercent: number;
  transactionCount: number;
}

export interface SupplierPaymentRow {
  paidAt: string;
  supplierName: string | null;
  amount: number;
  method: string | null;
  dueDate: string;
}

export interface CashClosingLine {
  method: string;
  cardBrand: string | null;
  expectedAmount: number;
  countedAmount: number;
  difference: number;
}

export interface CashClosingHistoryRow {
  id: string;
  terminalLabel: string;
  /** Quem fechou. */
  employeeName: string | null;
  /** Abertura do turno (null em fechamentos anteriores à abertura de caixa). */
  openedByName: string | null;
  openedAt: string | null;
  openingAmount: number | null;
  /** Justificativa escrita no PDV quando o fechamento teve diferença. */
  note: string | null;
  periodStart: string;
  periodEnd: string;
  createdAt: string;
  lines: CashClosingLine[];
}

export const getSalesSummaryReport = (p: ReportPeriod) => get<SalesSummary>("/reports/sales-summary", p);
export const getSalesByEmployee = (p: ReportPeriod) => get<SalesByEmployee[]>("/reports/sales-by-employee", p);
export const getSalesByHour = (p: ReportPeriod) => get<SalesByHour[]>("/reports/sales-by-hour", p);
export const getSalesByWeekday = (p: ReportPeriod) => get<SalesByWeekday[]>("/reports/sales-by-weekday", p);
export const getAbcCurve = (p: ReportPeriod) => get<AbcCurveRow[]>("/reports/abc-curve", p);
export const getPaymentMethodsReport = (p: ReportPeriod) => get<PaymentMethodReportRow[]>("/reports/payment-methods", p);
export const getAcquirerFees = (p: ReportPeriod) => get<AcquirerFeeRow[]>("/reports/acquirer-fees", p);
export const getSupplierPayments = (p: ReportPeriod & { supplierId?: string }) =>
  get<SupplierPaymentRow[]>("/reports/supplier-payments", p);
export const getCashClosingHistory = (p: ReportPeriod) => get<CashClosingHistoryRow[]>("/reports/cash-closing-history", p);

export interface SalesByCategory {
  categoryName: string | null;
  total: number;
  quantity: number;
}

export interface PurchaseSuggestion {
  productId: string;
  productName: string;
  currentStock: number;
  quantitySold: number;
  dailyVelocity: number;
  /** Média de venda por ciclo de compra (total do período ÷ nº de ciclos no período). */
  perCycle: number;
  cycleDays: number;
  daysOfStockRemaining: number | null;
  suggestedOrderQty: number;
  lastSupplierId: string | null;
  lastSupplierName: string | null;
  isDeadStock: boolean;
}

export interface TurnoverMarginRow {
  productId: string;
  productName: string;
  quantity: number;
  total: number;
  marginPercent: number;
  quadrant: "attraction" | "core" | "promote" | "review";
}

export const getSalesByCategory = (p: ReportPeriod) => get<SalesByCategory[]>("/reports/sales-by-category", p);
export const getPurchaseSuggestions = (days: number, filters?: { supplierId?: string; productId?: string; categoryId?: string }) =>
  get<PurchaseSuggestion[]>("/reports/purchase-suggestions", { days: String(days), ...filters });
export const getTurnoverMargin = (p: ReportPeriod) => get<TurnoverMarginRow[]>("/reports/turnover-margin", p);

export interface StockValueRow {
  productId: string;
  productName: string;
  categoryId: string | null;
  categoryName: string;
  /** Categoria principal (a "mãe", quando a categoria do produto é uma subcategoria). */
  groupName: string;
  quantity: number;
  unitCost: number;
  unitPrice: number;
  /** Estoque negativo conta como zero nas somas. */
  costTotal: number;
  saleTotal: number;
}

export const getStockValue = () => get<StockValueRow[]>("/reports/stock-value", {});

export interface StockValueGroup {
  name: string;
  costTotal: number;
  saleTotal: number;
  products: number;
}

/** Soma por categoria principal, da maior para a menor (em custo). */
export function groupStockValue(rows: StockValueRow[]): StockValueGroup[] {
  const map = new Map<string, StockValueGroup>();
  for (const r of rows) {
    const g = map.get(r.groupName) ?? { name: r.groupName, costTotal: 0, saleTotal: 0, products: 0 };
    g.costTotal += r.costTotal;
    g.saleTotal += r.saleTotal;
    if (r.quantity > 0) g.products += 1;
    map.set(r.groupName, g);
  }
  return [...map.values()].sort((a, b) => b.costTotal - a.costTotal || b.saleTotal - a.saleTotal);
}
