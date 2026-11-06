import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import type { Product } from "../types";

export function StockScreen() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[]>([]);

  async function handleSearch(value: string) {
    setQuery(value);
    setResults(value.trim().length >= 1 ? await invoke<Product[]>("search_products", { query: value }) : []);
  }

  return (
    <div style={{ padding: 16 }}>
      <h2>Consulta de estoque</h2>
      <input
        placeholder="Bipe o código de barras ou digite o nome..."
        value={query}
        onChange={(e) => handleSearch(e.target.value)}
        style={{ width: "100%", padding: 8, fontSize: 16 }}
        autoFocus
      />
      <table style={{ width: "100%", marginTop: 16 }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left" }}>Produto</th>
            <th>Custo médio</th>
            <th>Preço de venda</th>
            <th>Estoque</th>
          </tr>
        </thead>
        <tbody>
          {results.map((p) => (
            <tr key={p.id} style={{ color: p.stockQty <= 0 ? "red" : undefined }}>
              <td>{p.name}</td>
              <td>R$ {p.costAvg.toFixed(2)}</td>
              <td>R$ {p.priceSale.toFixed(2)}</td>
              <td>{p.stockQty}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
