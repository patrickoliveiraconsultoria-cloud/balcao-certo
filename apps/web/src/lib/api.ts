import type {
  ConfirmImportInput,
  CreateProductCategoryInput,
  CreateProductInput,
  CreateUserInput,
  ImportPreviewResult,
  Product,
  ProductCategory,
  UpdateProductInput,
} from "@pata-beer/shared-types";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export async function login(loginValue: string, password: string): Promise<{ accessToken: string }> {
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
}

export function listEmployees(): Promise<Employee[]> {
  return authedFetch("/users");
}

export function createEmployee(input: CreateUserInput): Promise<{ id: string; name: string; login: string }> {
  return authedFetch("/users", { method: "POST", body: JSON.stringify(input) });
}
