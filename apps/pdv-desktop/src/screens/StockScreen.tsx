import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import type { Product } from "../types";
import { brl } from "../format";

export function StockScreen() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[]>([]);

  async function handleSearch(value: string) {
    setQuery(value);
    setResults(value.trim().length >= 1 ? await invoke<Product[]>("search_products", { query: value, includeHidden: true }) : []);
  }

  return (
    <div style={{ padding: 20, maxWidth: 720 }}>
      <h2>Consulta de estoque</h2>
      <input
        placeholder="Bipe o código de barras ou digite o nome..."
        value={query}
        onChange={(e) => handleSearch(e.target.value)}
        style={{ width: "100%", fontSize: "1.05rem" }}
        autoFocus
      />
      {results.length > 0 && (
        <div className="card" style={{ marginTop: 16, padding: 0, overflow: "hidden" }}>
          <table>
            <thead>
              <tr>
                <th>Produto</th>
                <th>Custo médio</th>
                <th>Preço de venda</th>
                <th>Estoque</th>
              </tr>
            </thead>
            <tbody>
              {results.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{brl(p.costAvg)}</td>
                  <td>{brl(p.priceSale)}</td>
                  <td style={{ color: p.stockQty <= 0 ? "var(--danger)" : undefined, fontWeight: 600 }}>
                    {p.stockQty}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
