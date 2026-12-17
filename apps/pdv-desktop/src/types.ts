export interface Product {
  id: string;
  sku: string | null;
  name: string;
  unit: string;
  costAvg: number;
  priceSale: number;
  isCombo: boolean;
  stockQty: number;
  /** Copão/combo já com as escolhas feitas (sabor do gelo...). O nome já inclui o resumo. */
  choice?: ChosenCombo;
}

export interface ComboChoice {
  productId: string;
  name: string;
  /** Quanto sai do estoque por combo vendido. */
  qty: number;
}

export interface ChosenCombo {
  /** Igual pra escolhas iguais: junta na mesma linha. */
  key: string;
  label: string;
  choices: ComboChoice[];
  /** Soma dos acréscimos/descontos das opções escolhidas (Red Bull à parte...). */
  priceDelta: number;
}

export interface ChoiceGroup {
  id: string;
  name: string;
  picks: number;
  options: { productId: string; name: string; quantity: number; unit: string; stock: number; priceDelta: number }[];
}

export interface UserSession {
  id: string;
  name: string;
  roleName: string | null;
  /** Senha provisória: precisa criar a própria antes de usar o caixa. */
  mustChangePassword?: boolean;
}

export interface CustomerSummary {
  id: string;
  name: string;
  balanceCached: number;
  employeeUserId: string | null;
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

export interface AcquirerFeeInfo {
  acquirerId: string;
  feePercent: number;
}

export interface SaleSummary {
  saleId: string;
  total: number;
}

export interface TodaySummary {
  total: number;
  salesCount: number;
}

export interface TodayDashboard {
  total: number;
  salesCount: number;
  /** Ontem, do início do dia até este mesmo horário. */
  yesterdaySameTimeTotal: number;
  openTabsCount: number;
  openTabsTotal: number;
  byMethod: { method: string; total: number; count: number }[];
  byHour: { hour: number; total: number; count: number }[];
  topProducts: { name: string; quantity: number; total: number }[];
}

export interface SaleItemDetail {
  productId: string;
  /** Escolhas do copão/combo (chave da linha); null nos produtos comuns. */
  choices?: string | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface ClosedSale {
  id: string;
  type: "avulsa" | "comanda";
  tabLabel: string | null;
  openedAt: string;
  closedAt: string;
  employeeName: string | null;
  customerName: string | null;
  total: number;
  payments: { method: PaymentInput["method"]; cardBrand: CardBrand | null; amount: number }[];
  items: SaleItemDetail[];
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
  /** Troco inicial do turno aberto — já incluído no esperado da linha Dinheiro. */
  openingAmount: number;
  cashBreakdown: { opening: number; cashSales: number; deposits: number; withdrawals: number };
  movements: { type: "deposit" | "withdrawal"; amount: number; description: string | null; createdAt: string; employeeName: string | null }[];
  /** Fiado do turno — fora da conferência. */
  onAccountTotal: number;
}

/** Conta financeira do painel (cofre, banco, dinheiro com o dono) — sincronizada. */
export interface MoneyAccountOption {
  id: string;
  name: string;
  kind: "owner" | "safe" | "bank" | "other";
}

export interface CashOpening {
  id: string;
  employeeId: string | null;
  employeeName: string | null;
  amount: number;
  openedAt: string;
}

export interface CashSessionState {
  open: CashOpening | null;
  /** Dinheiro contado no último fechamento — sugestão pra próxima abertura. */
  suggestedAmount: number | null;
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

/** Produto fechado que vira soltos/ml ao abrir (maço → cigarro solto, garrafa → ml). */
export interface OpenablePack {
  productId: string;
  name: string;
  stockQty: number;
  childId: string;
  childName: string;
  childQty: number;
  childStock: number;
}

/** Na hora de lançar: faltou solto/ml no sistema e dá pra abrir um destes. */
export interface OpenNeeded {
  childName: string;
  needed: number;
  available: number;
  sources: OpenablePack[];
}

export interface OpenResult {
  productName: string;
  childName: string;
  added: number;
  leftoverBefore: number | null;
}
