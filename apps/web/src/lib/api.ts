import type {
  AccountPayableReceivable,
  AccountTransaction,
  Acquirer,
  AcquirerFeeRule,
  AcquirerMatchCandidate,
  AcquirerSettlementImportResult,
  AcquirerSettlementLine,
  BankClassificationRule,
  ClassifyBankLineInput,
  ResolveAcquirerLineInput,
  BankImportResult,
  ChartOfAccount,
  CnpjLookupResult,
  ComboItem,
  ConfirmImportInput,
  ConfirmPurchaseResult,
  CreateAccountInput,
  CreateAcquirerFeeRuleInput,
  CreateAcquirerInput,
  CreateChartOfAccountInput,
  CreateCustomerInput,
  CreateExpenseFromLineInput,
  CreateLedgerEntryInput,
  CreateProductCategoryInput,
  CreateProductInput,
  CreatePromotionInput,
  CreatePurchaseInput,
  CreateRecurringExpenseInput,
  CreateSupplierInput,
  CreateUserInput,
  Customer,
  CustomerLedgerEntry,
  ImportPreviewResult,
  InventoryAdjustment,
  InventoryCount,
  InventoryCountItem,
  PayAccountInput,
  Product,
  ProductCategory,
  Promotion,
  PurchaseImportPreview,
  RecurringExpense,
  SetComboItemsInput,
  SetComboInput,
  ComboDefinition,
  SetCountedItemInput,
  StockAdjustmentInput,
  StockAdjustmentResult,
  Supplier,
  UpdateChartOfAccountInput,
  UpdateCustomerInput,
  UpdateProductInput,
  UpdateSupplierInput,
} from "@pata-beer/shared-types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

/** Formats a date-only string ("2026-11-07") as pt-BR without the UTC/local-timezone shift `new Date(str)` introduces. */
export function formatDateOnly(dateOnly: string): string {
  const [year, month, day] = dateOnly.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

export async function login(loginValue: string, password: string): Promise<{ accessToken: string; mustChangePassword?: boolean }> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ login: loginValue, password }),
  });

  if (!res.ok) {
    throw new Error("Login ou senha inválidos");
  }

  return res.json();
}

async function authedFetch(path: string, options: RequestInit = {}) {
  const token = typeof window !== "undefined" ? localStorage.getItem("accessToken") : null;
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (res.status === 401 && typeof window !== "undefined") {
    localStorage.removeItem("accessToken");
    window.location.href = "/login";
    throw new Error("Sessão expirada");
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message ?? `Erro na requisição (${res.status})`);
  }

  return res.json();
}

export interface PriceHistoryEntry {
  id: string;
  field: "cost" | "price";
  oldValue: number | null;
  newValue: number;
  source: "manual" | "purchase" | "create" | "derived";
  referenceId: string | null;
  userName: string | null;
  createdAt: string;
}

export function getPriceHistory(productId: string): Promise<PriceHistoryEntry[]> {
  return authedFetch(`/products/${productId}/price-history`);
}

export function findProductByBarcode(barcode: string): Promise<Product> {
  return authedFetch(`/products/by-barcode/${encodeURIComponent(barcode)}`);
}

export function listProducts(search?: string): Promise<Product[]> {
  const query = search ? `?search=${encodeURIComponent(search)}` : "";
  return authedFetch(`/products${query}`);
}

export function createProduct(input: CreateProductInput): Promise<Product> {
  return authedFetch("/products", { method: "POST", body: JSON.stringify(input) });
}

export function updateProduct(id: string, input: UpdateProductInput): Promise<Product> {
  return authedFetch(`/products/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function deleteProduct(id: string): Promise<Product> {
  return authedFetch(`/products/${id}`, { method: "DELETE" });
}

export function adjustStock(productId: string, input: StockAdjustmentInput): Promise<StockAdjustmentResult> {
  return authedFetch(`/products/${productId}/stock-adjustment`, { method: "POST", body: JSON.stringify(input) });
}

export function zeroNegativeStock(): Promise<StockAdjustmentResult[]> {
  return authedFetch("/products/zero-negative-stock", { method: "POST" });
}

export function zeroAllStock(): Promise<StockAdjustmentResult[]> {
  return authedFetch("/products/zero-all-stock", { method: "POST" });
}

export function listPromotions(includeInactive?: boolean): Promise<Promotion[]> {
  return authedFetch(`/promotions${includeInactive ? "?includeInactive=true" : ""}`);
}

export function createPromotion(input: CreatePromotionInput): Promise<Promotion> {
  return authedFetch("/promotions", { method: "POST", body: JSON.stringify(input) });
}

export function deactivatePromotion(id: string): Promise<Promotion> {
  return authedFetch(`/promotions/${id}`, { method: "DELETE" });
}

export async function importProductsFile(file: File): Promise<ImportPreviewResult> {
  const token = typeof window !== "undefined" ? localStorage.getItem("accessToken") : null;
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`${API_URL}/products/import`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: formData, // never set Content-Type by hand — the browser adds the multipart boundary
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message ?? `Erro ao importar (${res.status})`);
  }

  return res.json();
}

export function confirmProductsImport(input: ConfirmImportInput): Promise<{ created: number; updated: number }> {
  return authedFetch("/products/import/confirm", { method: "POST", body: JSON.stringify(input) });
}

export function listCategories(): Promise<ProductCategory[]> {
  return authedFetch("/categories");
}

export function createCategory(input: CreateProductCategoryInput): Promise<ProductCategory> {
  return authedFetch("/categories", { method: "POST", body: JSON.stringify(input) });
}

export interface Terminal {
  id: string;
  label: string;
  appVersion: string | null;
  lastSyncAt: string | null;
  lastPullAt?: string | null;
  lastPushAt?: string | null;
  lastPushError?: string | null;
  lastSaleAt?: string | null;
  lastClosingAt?: string | null;
  closings7d?: number;
  lastPushFailed?: number;
}

export interface CreatedTerminal {
  id: string;
  label: string;
  apiKey: string;
}

export function listTerminals(): Promise<Terminal[]> {
  return authedFetch("/terminals");
}

export function createTerminal(label: string): Promise<CreatedTerminal> {
  return authedFetch("/terminals", { method: "POST", body: JSON.stringify({ label }) });
}

export interface Employee {
  id: string;
  name: string;
  login: string;
  roleName: string;
  active: boolean;
  mustChangePassword?: boolean;
  hasPin?: boolean;
}

export function listRoles(): Promise<string[]> {
  return authedFetch("/users/roles");
}

export interface UpdateEmployeeInput {
  name?: string;
  login?: string;
  roleName?: string;
  active?: boolean;
  /** Senha provisória: a pessoa é obrigada a trocar no próximo acesso. */
  password?: string;
  /** null remove o PIN. */
  pin?: string | null;
}

export function updateEmployee(id: string, input: UpdateEmployeeInput): Promise<{ ok: boolean }> {
  return authedFetch(`/users/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function listEmployees(): Promise<Employee[]> {
  return authedFetch("/users");
}

export function createEmployee(input: CreateUserInput): Promise<{ id: string; name: string; login: string }> {
  return authedFetch("/users", { method: "POST", body: JSON.stringify(input) });
}

export function changeOwnPassword(currentPassword: string, newPassword: string): Promise<{ ok: true }> {
  return authedFetch("/users/me/password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export function listSuppliers(search?: string): Promise<Supplier[]> {
  const query = search ? `?search=${encodeURIComponent(search)}` : "";
  return authedFetch(`/suppliers${query}`);
}

export function createSupplier(input: CreateSupplierInput): Promise<Supplier> {
  return authedFetch("/suppliers", { method: "POST", body: JSON.stringify(input) });
}

export function lookupCnpj(cnpj: string): Promise<CnpjLookupResult> {
  return authedFetch(`/suppliers/lookup-cnpj/${encodeURIComponent(cnpj)}`);
}

export function updateSupplier(id: string, input: UpdateSupplierInput): Promise<Supplier> {
  return authedFetch(`/suppliers/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function deleteSupplier(id: string): Promise<{ id: string }> {
  return authedFetch(`/suppliers/${id}`, { method: "DELETE" });
}

export interface Purchase {
  id: string;
  supplierId: string | null;
  supplierName: string | null;
  purchaseDate: string;
  invoiceNumber: string | null;
  totalValue: number | null;
  status: string;
  source: string;
  imageUrl: string | null;
  createdAt: string;
}

export function listPurchases(filters?: {
  supplierId?: string;
  from?: string;
  to?: string;
  status?: string;
}): Promise<Purchase[]> {
  const params = new URLSearchParams();
  if (filters?.supplierId) params.set("supplierId", filters.supplierId);
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  if (filters?.status) params.set("status", filters.status);
  const query = params.toString();
  return authedFetch(`/purchases${query ? `?${query}` : ""}`);
}

export function createPurchase(input: CreatePurchaseInput): Promise<ConfirmPurchaseResult> {
  return authedFetch("/purchases", { method: "POST", body: JSON.stringify(input) });
}

export interface PurchaseDetail extends Purchase {
  items: import("@pata-beer/shared-types").PurchaseDetailItem[];
  payments: import("@pata-beer/shared-types").PurchaseDetailPayment[];
  openAmount: number;
  dueDate: string | null;
}

export function getPurchase(id: string): Promise<PurchaseDetail> {
  return authedFetch(`/purchases/${id}`);
}

export function updatePurchase(
  id: string,
  input: import("@pata-beer/shared-types").UpdatePurchaseInput,
): Promise<import("@pata-beer/shared-types").PurchaseChangeResult> {
  return authedFetch(`/purchases/${id}`, { method: "PUT", body: JSON.stringify(input) });
}

export function deletePurchase(id: string): Promise<import("@pata-beer/shared-types").PurchaseChangeResult> {
  return authedFetch(`/purchases/${id}`, { method: "DELETE" });
}

export interface CostMarginRow {
  productId: string;
  productName: string;
  stock: number;
  price: number;
  costLast: number;
  costAvg: number;
  minCost: number | null;
  maxCost: number | null;
  latestCost: number | null;
  previousCost: number | null;
  soldQty: number;
  revenue: number;
  cogs: number;
}

export interface CostDetail {
  purchases: { purchaseId: string; date: string; supplierName: string | null; quantity: number; unitCost: number }[];
  sales: { unitCost: number; quantity: number; revenue: number; firstDay: string; lastDay: string }[];
}

export interface StaleCost {
  id: string;
  name: string;
  current: number;
  expected: number;
}

export function getCostMargins(from: string, to: string): Promise<CostMarginRow[]> {
  return authedFetch(`/reports/cost-margins?from=${from}&to=${to}`);
}

export function getCostDetail(productId: string, from: string, to: string): Promise<CostDetail> {
  return authedFetch(`/reports/cost-margins/${productId}?from=${from}&to=${to}`);
}

export function getStaleCosts(): Promise<StaleCost[]> {
  return authedFetch("/reports/stale-costs");
}

export function refreshCosts(): Promise<{ changed: number }> {
  return authedFetch("/reports/stale-costs/refresh", { method: "POST" });
}

export function closeCashWithdrawal(id: string): Promise<{ ok: true }> {
  return authedFetch(`/purchases/cash-withdrawals/${id}/close`, { method: "POST" });
}

/** Retiradas do caixa (PDV) com saldo para compras (as mais perto da data primeiro). */
export function listCashWithdrawals(date: string, editingPurchaseId?: string): Promise<import("@pata-beer/shared-types").CashWithdrawalOption[]> {
  return authedFetch(`/purchases/cash-withdrawals?date=${encodeURIComponent(date)}${editingPurchaseId ? `&purchaseId=${editingPurchaseId}` : ""}`);
}

/**
 * Foto de celular costuma ter 4–12 MB, acima do que a IA aceita por imagem.
 * Reduz para no máximo 2000 px no lado maior e salva em JPG — continua
 * legível para a nota e fica com poucas centenas de KB. PDF passa direto.
 */
async function shrinkPhoto(file: File): Promise<File> {
  if (!file.type.startsWith("image/") && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const MAX = 2000;
    const scale = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 3 * 1024 * 1024 && /\.(jpe?g|png|webp)$/i.test(file.name)) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export async function importPurchaseFile(original: File): Promise<PurchaseImportPreview> {
  const token = typeof window !== "undefined" ? localStorage.getItem("accessToken") : null;
  const file = await shrinkPhoto(original);
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`${API_URL}/purchases/import`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: formData,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = Array.isArray(body?.message) ? body.message.join(" ") : body?.message;
    throw new Error(
      res.status >= 500 && (!msg || /internal server error/i.test(msg))
        ? "O servidor não conseguiu ler essa nota agora. Tente de novo; se continuar, avise o suporte."
        : (msg ?? `Erro ao importar nota (${res.status})`),
    );
  }

  return res.json();
}

export function listAccounts(filters?: {
  type?: string;
  status?: string;
  counterpartyId?: string;
  from?: string;
  to?: string;
}): Promise<AccountPayableReceivable[]> {
  const params = new URLSearchParams();
  if (filters?.type) params.set("type", filters.type);
  if (filters?.status) params.set("status", filters.status);
  if (filters?.counterpartyId) params.set("counterpartyId", filters.counterpartyId);
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  const query = params.toString();
  return authedFetch(`/accounts${query ? `?${query}` : ""}`);
}

export interface AccountsSummary {
  payable: { overdue: number; dueSoon: number };
  receivable: { overdue: number; dueSoon: number };
}

export function getAccountsSummary(): Promise<AccountsSummary> {
  return authedFetch("/accounts/summary");
}

export function createAccount(input: CreateAccountInput): Promise<AccountPayableReceivable> {
  return authedFetch("/accounts", { method: "POST", body: JSON.stringify(input) });
}

export function payAccount(id: string, input: PayAccountInput): Promise<AccountPayableReceivable> {
  return authedFetch(`/accounts/${id}/pay`, { method: "POST", body: JSON.stringify(input) });
}

export function deleteAccount(id: string): Promise<{ id: string }> {
  return authedFetch(`/accounts/${id}`, { method: "DELETE" });
}

export function listAccountTransactions(id: string): Promise<AccountTransaction[]> {
  return authedFetch(`/accounts/${id}/transactions`);
}

export function reverseAccountTransaction(transactionId: string): Promise<AccountPayableReceivable> {
  return authedFetch(`/accounts/transactions/${transactionId}/reverse`, { method: "POST" });
}

export function listCustomers(search?: string): Promise<Customer[]> {
  const query = search ? `?search=${encodeURIComponent(search)}` : "";
  return authedFetch(`/customers${query}`);
}

export function createCustomer(input: CreateCustomerInput): Promise<Customer> {
  return authedFetch("/customers", { method: "POST", body: JSON.stringify(input) });
}

export function updateCustomer(id: string, input: UpdateCustomerInput): Promise<Customer> {
  return authedFetch(`/customers/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function deleteCustomer(id: string): Promise<{ id: string }> {
  return authedFetch(`/customers/${id}`, { method: "DELETE" });
}

export function getCustomerLedger(id: string): Promise<CustomerLedgerEntry[]> {
  return authedFetch(`/customers/${id}/ledger`);
}

export function addCustomerLedgerEntry(id: string, input: CreateLedgerEntryInput): Promise<Customer> {
  return authedFetch(`/customers/${id}/ledger`, { method: "POST", body: JSON.stringify(input) });
}

export type { ComboDefinition };

/** Copão/combo completo: itens fixos + escolhas (sabor do gelo...). */
export function getCombo(productId: string): Promise<ComboDefinition> {
  return authedFetch(`/products/${productId}/combo`);
}

export function setCombo(productId: string, input: SetComboInput): Promise<ComboDefinition> {
  return authedFetch(`/products/${productId}/combo`, { method: "PUT", body: JSON.stringify(input) });
}

export function getComboItems(productId: string): Promise<ComboItem[]> {
  return authedFetch(`/products/${productId}/combo-items`);
}

export function setComboItems(productId: string, input: SetComboItemsInput): Promise<ComboItem[]> {
  return authedFetch(`/products/${productId}/combo-items`, { method: "POST", body: JSON.stringify(input) });
}

export function listInventoryCounts(): Promise<(InventoryCount & { itemCount: number })[]> {
  return authedFetch("/inventory-counts");
}

export function getInventoryCount(id: string): Promise<InventoryCount & { items: InventoryCountItem[] }> {
  return authedFetch(`/inventory-counts/${id}`);
}

export function startInventoryCount(): Promise<InventoryCount & { items: InventoryCountItem[] }> {
  return authedFetch("/inventory-counts", { method: "POST" });
}

export function setCountedItem(
  countId: string,
  input: SetCountedItemInput,
): Promise<InventoryCount & { items: InventoryCountItem[] }> {
  return authedFetch(`/inventory-counts/${countId}/items`, { method: "POST", body: JSON.stringify(input) });
}

export function finishInventoryCount(countId: string): Promise<{ adjustments: InventoryAdjustment[] }> {
  return authedFetch(`/inventory-counts/${countId}/finish`, { method: "POST" });
}

export function listRecurringExpenses(): Promise<RecurringExpense[]> {
  return authedFetch("/recurring-expenses");
}

export function createRecurringExpense(input: CreateRecurringExpenseInput): Promise<RecurringExpense> {
  return authedFetch("/recurring-expenses", { method: "POST", body: JSON.stringify(input) });
}

export function deactivateRecurringExpense(id: string): Promise<RecurringExpense> {
  return authedFetch(`/recurring-expenses/${id}`, { method: "DELETE" });
}

export interface BankImportHistoryItem {
  id: string;
  fileName: string | null;
  importedAt: string;
  lineCount: number;
  matchedCount: number;
}

export function listBankImports(): Promise<BankImportHistoryItem[]> {
  return authedFetch("/reconciliation/imports");
}

export function getBankImport(id: string): Promise<BankImportResult> {
  return authedFetch(`/reconciliation/imports/${id}`);
}

export async function importBankStatement(file: File): Promise<BankImportResult> {
  const token = typeof window !== "undefined" ? localStorage.getItem("accessToken") : null;
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`${API_URL}/reconciliation/import`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: formData,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message ?? `Erro ao importar extrato (${res.status})`);
  }

  return res.json();
}

export function createExpenseFromBankLine(
  lineId: string,
  input: CreateExpenseFromLineInput,
): Promise<{ accountId: string; transactionId: string }> {
  return authedFetch(`/reconciliation/lines/${lineId}/create-expense`, { method: "POST", body: JSON.stringify(input) });
}

export function classifyBankLine(lineId: string, input: ClassifyBankLineInput): Promise<{ ok: true }> {
  return authedFetch(`/reconciliation/lines/${lineId}/classify`, { method: "POST", body: JSON.stringify(input) });
}

/** Exclui uma importação do extrato desfazendo o que ela lançou. */
export function deleteBankImport(importId: string): Promise<{ matched: number }> {
  return authedFetch(`/reconciliation/imports/${importId}`, { method: "DELETE" });
}

/** Procura de novo o par das linhas pendentes (compra/conta lançada depois do extrato). */
export function rematchBankImport(importId: string): Promise<{ matched: number }> {
  return authedFetch(`/reconciliation/imports/${importId}/rematch`, { method: "POST" });
}

export interface BankLineCandidates {
  lineAmount: number;
  openAccounts: {
    id: string;
    name: string | null;
    description: string | null;
    invoice: string | null;
    dueDate: string;
    amount: number;
    remaining: number;
  }[];
  payments: { id: string; name: string | null; description: string | null; paidAt: string; amount: number }[];
}

export function getBankLineCandidates(lineId: string): Promise<BankLineCandidates> {
  return authedFetch(`/reconciliation/lines/${lineId}/candidates`);
}

export function linkBankLine(lineId: string, body: { accountId?: string; transactionId?: string }): Promise<{ ok: true }> {
  return authedFetch(`/reconciliation/lines/${lineId}/link`, { method: "POST", body: JSON.stringify(body) });
}

export function unclassifyBankLine(lineId: string): Promise<{ ok: true }> {
  return authedFetch(`/reconciliation/lines/${lineId}/unclassify`, { method: "POST" });
}

export function listBankRules(): Promise<BankClassificationRule[]> {
  return authedFetch("/reconciliation/rules");
}

export function deleteBankRule(id: string): Promise<{ ok: true }> {
  return authedFetch(`/reconciliation/rules/${id}`, { method: "DELETE" });
}

export interface AcquirerImportHistoryItem {
  id: string;
  fileName: string | null;
  importedAt: string;
  lineCount: number;
  matchedCount: number;
}

export type ReconIssueKind = "wrong_method" | "wrong_brand" | "wrong_amount" | "machine_only" | "machine_pending" | "system_only";

export interface ReconIssue {
  kind: ReconIssueKind;
  date: string;
  time: string | null;
  amount: number;
  machineMethod: string | null;
  machineBrand: string | null;
  systemMethod: string | null;
  systemBrand: string | null;
  systemAmount: number | null;
  employeeName: string;
  saleId: string | null;
  itemsLabel: string | null;
  note: string | null;
  likelyCash: boolean;
  shift: { closedAt: string; employeeName: string; terminalLabel: string; cashDifference: number | null } | null;
}

export interface ReconShift {
  closingId: string;
  closedAt: string;
  terminalLabel: string;
  employeeName: string;
  cashDifference: number | null;
  systemOnlyAmount: number;
  cardMarkedCash: number;
  expectedFromErrors: number;
  unexplained: number | null;
  issueCount: number;
}

export interface ReconErrorReport {
  days: string[];
  totals: {
    machineLines: number;
    ok: number;
    wrongMethod: number;
    wrongBrand: number;
    wrongAmount: number;
    machineOnly: number;
    machineOnlyAmount: number;
    machinePending: number;
    systemOnly: number;
    systemOnlyAmount: number;
    systemOnlyLikelyCash: number;
  };
  byEmployee: ({ employeeName: string } & Record<ReconIssueKind, number>)[];
  shifts: ReconShift[];
  issues: ReconIssue[];
}

export function getReconErrorReport(from: string, to: string): Promise<ReconErrorReport> {
  return authedFetch(`/acquirer-reconciliation/report?from=${from}&to=${to}`);
}

export function listAcquirerImports(): Promise<AcquirerImportHistoryItem[]> {
  return authedFetch("/acquirer-reconciliation/imports");
}

export function getAcquirerImport(id: string): Promise<AcquirerSettlementImportResult> {
  return authedFetch(`/acquirer-reconciliation/imports/${id}`);
}

export function getAcquirerLineCandidates(lineId: string): Promise<AcquirerMatchCandidate[]> {
  return authedFetch(`/acquirer-reconciliation/lines/${lineId}/candidates`);
}

export function resolveAcquirerLine(lineId: string, input: ResolveAcquirerLineInput): Promise<AcquirerSettlementLine> {
  return authedFetch(`/acquirer-reconciliation/lines/${lineId}/resolve`, { method: "POST", body: JSON.stringify(input) });
}

/** Grava nas vendas conferidas a taxa real da maquininha (DRE certo). */
export function fixAcquirerSaleFees(importId: string): Promise<{ fixed: number }> {
  return authedFetch(`/acquirer-reconciliation/imports/${importId}/fix-sale-fees`, { method: "POST" });
}

export function undoAcquirerLine(lineId: string): Promise<AcquirerSettlementLine> {
  return authedFetch(`/acquirer-reconciliation/lines/${lineId}/undo`, { method: "POST" });
}

export async function importAcquirerSettlement(file: File): Promise<AcquirerSettlementImportResult> {
  const token = typeof window !== "undefined" ? localStorage.getItem("accessToken") : null;
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`${API_URL}/acquirer-reconciliation/import`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: formData,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message ?? `Erro ao importar extrato (${res.status})`);
  }

  return res.json();
}

export function listChartOfAccounts(includeInactive?: boolean): Promise<ChartOfAccount[]> {
  return authedFetch(`/chart-of-accounts${includeInactive ? "?includeInactive=true" : ""}`);
}

export function createChartOfAccount(input: CreateChartOfAccountInput): Promise<ChartOfAccount> {
  return authedFetch("/chart-of-accounts", { method: "POST", body: JSON.stringify(input) });
}

export function updateChartOfAccount(id: string, input: UpdateChartOfAccountInput): Promise<ChartOfAccount> {
  return authedFetch(`/chart-of-accounts/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function listAcquirers(): Promise<Acquirer[]> {
  return authedFetch("/acquirers");
}

export function createAcquirer(input: CreateAcquirerInput): Promise<Acquirer> {
  return authedFetch("/acquirers", { method: "POST", body: JSON.stringify(input) });
}

export function listAcquirerFeeRules(acquirerId: string): Promise<AcquirerFeeRule[]> {
  return authedFetch(`/acquirers/${acquirerId}/fee-rules`);
}

export function createAcquirerFeeRule(acquirerId: string, input: CreateAcquirerFeeRuleInput): Promise<AcquirerFeeRule> {
  return authedFetch(`/acquirers/${acquirerId}/fee-rules`, { method: "POST", body: JSON.stringify(input) });
}

export interface DreResult {
  month: string;
  revenue: number;
  salesTax: number;
  netRevenue: number;
  cogs: number;
  grossProfit: number;
  fixedExpense: number;
  variableExpense: number;
  acquirerFee: number;
  operatingProfit: number;
  nonrecurringExpense: number;
  netProfit: number;
  /** Cada grupo aberto por categoria do plano de contas. */
  details: Record<string, { name: string; total: number }[]>;
  /** Uso pessoal do dono / pró-labore no mês — não é despesa, aparece abaixo do lucro. */
  ownerDraws: number;
  /** Parcelas de empréstimo pagas (ex.: retenção do Empréstimo Inteligente). */
  loanPayments: number;
  loanReceived: number;
  ownerContributions: number;
}

export function getDre(month?: string): Promise<DreResult> {
  return authedFetch(`/reports/dre${month ? `?month=${month}` : ""}`);
}

export interface ByChartOfAccountRow {
  name: string;
  dreGroup: string;
  total: number;
}

export function getByChartOfAccount(filters?: { from?: string; to?: string }): Promise<ByChartOfAccountRow[]> {
  const params = new URLSearchParams();
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  const query = params.toString();
  return authedFetch(`/reports/by-chart-of-account${query ? `?${query}` : ""}`);
}

export interface PurchasesBySupplierRow {
  supplierName: string | null;
  total: number;
  purchaseCount: number;
}

export function getPurchasesBySupplier(filters?: { from?: string; to?: string }): Promise<PurchasesBySupplierRow[]> {
  const params = new URLSearchParams();
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  const query = params.toString();
  return authedFetch(`/reports/purchases-by-supplier${query ? `?${query}` : ""}`);
}

// ---- E-mail automático do fechamento de caixa ----

export interface ClosingEmailSettings {
  recipients: string[];
  /** SMTP_HOST/USER/PASS presentes no .env do backend. */
  smtpConfigured: boolean;
  /** Fechamentos que esgotaram as tentativas de envio. */
  failedCount: number;
  lastError: string | null;
}

export const getClosingEmailSettings = (): Promise<ClosingEmailSettings> => authedFetch("/settings/closing-email");

export const updateClosingEmailRecipients = (recipients: string[]): Promise<ClosingEmailSettings> =>
  authedFetch("/settings/closing-email", { method: "PUT", body: JSON.stringify({ recipients }) });

export const sendClosingEmailTest = (): Promise<{ sentTo: string[] }> =>
  authedFetch("/settings/closing-email/test", { method: "POST" });

export const retryFailedClosingEmails = (): Promise<{ requeued: number }> =>
  authedFetch("/settings/closing-email/retry", { method: "POST" });

// ---- Contas financeiras (gaveta, cofre, banco, dinheiro com o dono) ----

export const listMoneyAccounts = (): Promise<import("@pata-beer/shared-types").MoneyAccount[]> => authedFetch("/money-accounts");

type MoneyAccountT = import("@pata-beer/shared-types").MoneyAccount;

export const createMoneyAccount = (input: import("@pata-beer/shared-types").CreateMoneyAccountInput): Promise<MoneyAccountT> =>
  authedFetch("/money-accounts", { method: "POST", body: JSON.stringify(input) });

export const updateMoneyAccount = (id: string, input: import("@pata-beer/shared-types").UpdateMoneyAccountInput): Promise<MoneyAccountT> =>
  authedFetch(`/money-accounts/${id}`, { method: "PATCH", body: JSON.stringify(input) });

export const getMoneyStatement = (id: string): Promise<import("@pata-beer/shared-types").MoneyMovement[]> =>
  authedFetch(`/money-accounts/${id}/statement`);

export const transferMoney = (input: import("@pata-beer/shared-types").TransferMoneyInput): Promise<{ transferId: string }> =>
  authedFetch("/money-accounts/transfer", { method: "POST", body: JSON.stringify(input) });

export const adjustMoney = (input: import("@pata-beer/shared-types").AdjustMoneyInput): Promise<MoneyAccountT> =>
  authedFetch("/money-accounts/adjust", { method: "POST", body: JSON.stringify(input) });

export const getOwnerSummary = (): Promise<import("@pata-beer/shared-types").OwnerSummary> => authedFetch("/money-accounts/owner-summary");

export const ownerDraw = (input: import("@pata-beer/shared-types").OwnerDrawInput): Promise<MoneyAccountT> =>
  authedFetch("/money-accounts/owner/draw", { method: "POST", body: JSON.stringify(input) });

export const ownerPayExpense = (input: import("@pata-beer/shared-types").OwnerPayExpenseInput): Promise<MoneyAccountT> =>
  authedFetch("/money-accounts/owner/pay-expense", { method: "POST", body: JSON.stringify(input) });

// ---- Ciclo de compra (sugestão de pedido) ----

export const getPurchaseCycle = (): Promise<{ cycleDays: number }> => authedFetch("/reports/purchase-cycle");

export const setPurchaseCycle = (cycleDays: number): Promise<{ cycleDays: number }> =>
  authedFetch("/reports/purchase-cycle", { method: "PUT", body: JSON.stringify({ cycleDays }) });

// ---- Análise de resultado da promoção (item #10) ----

export interface PromotionWindowTotals {
  days: number;
  qty: number;
  revenue: number;
  profit: number;
}

export interface PromotionAnalysis {
  promotion: Promotion;
  period: { days: number; beforeFrom: string; duringFrom: string; duringTo: string };
  before: PromotionWindowTotals;
  during: PromotionWindowTotals;
  daily: { day: number; before: number; during: number }[];
  verdict: "too_early" | "up" | "flat" | "down";
  qtyChangePct: number | null;
  revenueChangePct: number | null;
  profitChangePct: number | null;
  messages: string[];
}

export const getPromotionAnalysis = (id: string): Promise<PromotionAnalysis> => authedFetch(`/promotions/${id}/analysis`);

// ---- Busca de produto pelo código de barras (cadastro) ----

export interface BarcodeLookupResult {
  barcode: string;
  existing: { id: string; name: string } | null;
  found: { name: string; brand: string | null; quantity: string | null } | null;
  source: string | null;
}

export const lookupBarcode = (barcode: string): Promise<BarcodeLookupResult> =>
  authedFetch(`/products/barcode-lookup/${encodeURIComponent(barcode)}`);

// ---- Abrir maço/garrafa e doses ----
export interface PackSetup {
  packs: { productId: string; name: string; childProductId: string; childName: string; qty: number }[];
  doses: { doseId: string; doseName: string; ml: number; bottleId: string | null; bottleName: string; volumeMl: number | null }[];
  suggestions: {
    loose: { looseId: string; looseName: string; candidates: { productId: string; name: string; qty: number; checked: boolean }[] }[];
    doses: { doseId: string; doseName: string; ml: number; bottle: { id: string; name: string; volumeMl: number } | null }[];
  };
  products: { id: string; name: string }[];
  /** Soltos e garrafas abertas (ml) configurados — para informar o que já está aberto. */
  opened?: { productId: string; name: string; isBottle: boolean; stock: number; fullQty: number | null }[];
}

export interface ApplyPacksInput {
  packs?: { productId: string; childProductId: string | null; qty: number | null }[];
  doses?: { doseId: string; bottleId: string; ml: number; volumeMl: number }[];
  /** Garrafa que abre em ml (copão/combo) sem precisar de produto de dose. */
  bottles?: { bottleId: string; volumeMl: number }[];
}

export interface BottleReportRow {
  openProductId: string;
  name: string;
  volumeMl: number | null;
  openings: number;
  diffMl: number;
  soldMl: number;
  currentMl: number;
}

export interface PackReportRow {
  looseId: string;
  looseName: string;
  packName: string;
  packStock: number;
  unitsPerPack: number;
  looseStock: number;
  openings: number;
  diff: number;
  sold: number;
  lastOpenedAt: string | null;
  soldSinceLastOpen: number;
  lastSaleAt: string | null;
}

export function getPackReport(days = 30): Promise<PackReportRow[]> {
  return authedFetch(`/packs/pack-report?days=${days}`);
}

export interface SaleDetail {
  id: string;
  status: "closed" | "cancelled" | "open";
  type: "avulsa" | "comanda";
  tabLabel: string | null;
  openedAt: string;
  closedAt: string | null;
  employeeName: string;
  terminalLabel: string | null;
  customerName: string | null;
  total: number;
  itemCount: number;
  items: { name: string; quantity: number; unitPrice: number; discount: number; total: number; choicesLabel: string | null }[];
  payments: { method: string; cardBrand: string | null; amount: number; installments: number | null }[];
}

export function getSalesOfDay(date: string): Promise<SaleDetail[]> {
  return authedFetch(`/reports/sales-of-day?date=${encodeURIComponent(date)}`);
}

export function getSaleDetail(id: string): Promise<SaleDetail> {
  return authedFetch(`/reports/sales/${encodeURIComponent(id)}`);
}

export interface SurchargeSaleRow {
  saleId: string;
  closedAt: string;
  employeeName: string;
  terminalLabel: string | null;
  cigaretteQty: number;
  cigaretteNames: string | null;
  surchargeQty: number;
  missingQty: number;
  total: number;
  methods: string[];
}

export interface SurchargeCheck {
  surchargeProduct: { id: string; name: string; price: number } | null;
  surchargeCandidates: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  selectedCategoryIds: string[];
  products: { id: string; name: string; counted: boolean }[];
  totals: {
    expectedPacks: number;
    chargedPacks: number;
    missingPacks: number;
    missingSales: number;
    missingValue: number;
    unexpectedSales: number;
  } | null;
  byEmployee: { employeeName: string; expected: number; missing: number }[];
  missing: SurchargeSaleRow[];
  unexpected: SurchargeSaleRow[];
}

export function getSurchargeCheck(params: {
  from: string;
  to: string;
  productId?: string;
  categoryIds?: string[];
  excluded?: string[];
}): Promise<SurchargeCheck> {
  const qs = new URLSearchParams({ from: params.from, to: params.to });
  if (params.productId) qs.set("productId", params.productId);
  if (params.categoryIds?.length) qs.set("categoryIds", params.categoryIds.join(","));
  if (params.excluded) qs.set("excluded", params.excluded.join(","));
  return authedFetch(`/reports/surcharge-check?${qs.toString()}`);
}

export interface PackCheck {
  id: string;
  productId: string;
  name: string;
  isBottle: boolean;
  /** Positivo = tinha mais do que o sistema; negativo = tinha menos. */
  delta: number;
  reason: string | null;
  at: string;
  openedAt: string | null;
  openedQty: number | null;
  soldSince: number;
}

export function getPackChecks(days = 30): Promise<PackCheck[]> {
  return authedFetch(`/packs/checks?days=${days}`);
}

export function getPackSetup(): Promise<PackSetup> {
  return authedFetch("/packs/setup");
}

export function applyPacks(input: ApplyPacksInput): Promise<PackSetup> {
  return authedFetch("/packs/apply", { method: "POST", body: JSON.stringify(input) });
}

export function openPack(productId: string): Promise<{ productName: string; childName: string; added: number; leftoverBefore: number | null }> {
  return authedFetch(`/packs/${productId}/open`, { method: "POST" });
}

export function getBottleReport(from?: string, to?: string): Promise<BottleReportRow[]> {
  const qs = new URLSearchParams();
  if (from) qs.set("from", from);
  if (to) qs.set("to", to);
  const q = qs.toString();
  return authedFetch(`/packs/bottle-report${q ? `?${q}` : ""}`);
}

// ---- Avisos do Início: marcar como resolvido ----

export function getDismissedAlerts(): Promise<string[]> {
  return authedFetch("/alerts/dismissed");
}

export function dismissAlert(key: string): Promise<{ ok: boolean }> {
  return authedFetch("/alerts/dismiss", { method: "POST", body: JSON.stringify({ key }) });
}

export interface OpenTabAlert {
  id: string;
  tabLabel: string | null;
  openedAt: string;
  employeeName: string | null;
  terminalLabel: string | null;
  total: number;
}

export function getOpenTabAlerts(): Promise<OpenTabAlert[]> {
  return authedFetch("/alerts/open-tabs");
}

// ---- Avarias e perdas ------------------------------------------------------
export interface LossItem {
  id: string;
  at: string;
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  reason: string;
  note: string | null;
  unitCost: number;
  value: number;
  userName: string | null;
  /** Preenchido quando foi registrada no caixa (PDV). */
  terminalName: string | null;
}
export interface LossSummaryRow {
  name: string;
  quantity: number;
  value: number;
  count: number;
}
export interface LossReport {
  items: LossItem[];
  byReason: LossSummaryRow[];
  byProduct: LossSummaryRow[];
  totalValue: number;
  totalCount: number;
}

export function listLosses(from: string, to: string): Promise<LossReport> {
  return authedFetch(`/losses?from=${from}&to=${to}`);
}

export function createLoss(input: {
  productId: string;
  quantity: number;
  reason: string;
  note?: string;
}): Promise<{ id: string; productName: string; quantity: number; value: number }> {
  return authedFetch(`/losses`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function undoLoss(id: string): Promise<{ ok: boolean }> {
  return authedFetch(`/losses/${id}/undo`, { method: "POST" });
}
