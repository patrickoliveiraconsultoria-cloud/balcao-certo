const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

function authHeaders() {
  const token = typeof window !== "undefined" ? localStorage.getItem("accessToken") : null;
  return token ? { Authorization: `Bearer ${token}` } : undefined;
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { headers: authHeaders() });
  if (res.status === 401 && typeof window !== "undefined") {
    localStorage.removeItem("accessToken");
    window.location.href = "/login";
    throw new Error("Sessão expirada");
  }
  if (!res.ok) throw new Error(`Erro ao carregar ${path} (${res.status})`);
  return res.json();
}

export interface PeriodKpi {
  total: number;
  previousTotal: number;
  changePercent: number | null;
}

export interface DashboardSummary {
  today: PeriodKpi;
  thisWeek: PeriodKpi;
  thisMonth: PeriodKpi;
}

export interface SalesByDayPoint {
  day: string;
  total: number;
}

export interface TopProduct {
  name: string;
  total: number;
  quantity: number;
}

export interface SalesByMethod {
  method: string;
  total: number;
}

export interface LowStockItem {
  name: string;
  stock: number;
  stockMin: number;
}

export interface CashDiscrepancy {
  id: string;
  createdAt: string;
  terminalLabel: string;
  closedBy: string | null;
  openedBy: string | null;
  note: string | null;
  totalDifference: number;
  lines: { method: string; cardBrand: string | null; expectedAmount: number; countedAmount: number; difference: number }[];
}

export interface NegativeStockItem {
  id: string;
  name: string;
  /** Estoque atual no sistema (negativo). */
  stock: number;
  /** Quantidade vendida no período do alerta. */
  soldQty: number;
  lastSaleAt: string;
  lastAdjustAt: string | null;
  lastPurchaseAt: string | null;
}

export interface IncompleteProducts {
  totals: { products: number; noPrice: number; noCost: number; noBarcode: number };
  items: {
    id: string;
    name: string;
    categoryName: string | null;
    priceSale: number;
    costLast: number;
    missing: ("price" | "cost" | "barcode")[];
  }[];
}

export const getIncompleteProducts = (limit = 12) => get<IncompleteProducts>(`/dashboard/incomplete-products?limit=${limit}`);
export const getNegativeStock = (days = 30) => get<NegativeStockItem[]>(`/dashboard/negative-stock?days=${days}`);
export const getCashDiscrepancies = (days = 30) => get<CashDiscrepancy[]>(`/dashboard/cash-discrepancies?days=${days}`);
export const getSummary = () => get<DashboardSummary>("/dashboard/summary");
export const getSalesByDay = (days = 14) => get<SalesByDayPoint[]>(`/dashboard/sales-by-day?days=${days}`);
export const getTopProducts = (days = 30, limit = 6) => get<TopProduct[]>(`/dashboard/top-products?days=${days}&limit=${limit}`);
export const getSalesByMethod = (days = 30) => get<SalesByMethod[]>(`/dashboard/sales-by-method?days=${days}`);
export const getLowStock = (limit = 10) => get<LowStockItem[]>(`/dashboard/low-stock?limit=${limit}`);
