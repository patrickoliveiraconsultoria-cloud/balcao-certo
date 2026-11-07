"use client";

import { useEffect, useState } from "react";
import { Header } from "@/components/Header";

interface Employee {
  id: string;
  name: string;
  login: string;
  roleName: string;
  active: boolean;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

function authHeaders() {
  const token = typeof window !== "undefined" ? localStorage.getItem("accessToken") : null;
  return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [name, setName] = useState("");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const res = await fetch(`${API_URL}/users`, { headers: authHeaders() });
    if (res.ok) setEmployees(await res.json());
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch(`${API_URL}/users`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ name, login, password, pin: pin || undefined, roleName: "Admin" }),
      });
      if (!res.ok) throw new Error((await res.json())?.message ?? "Erro ao cadastrar funcionário");
      setName("");
      setLogin("");
      setPassword("");
      setPin("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro");
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <Header />
      <h1 className="text-xl font-semibold">Funcionários</h1>

      <form onSubmit={handleCreate} className="card grid grid-cols-2 gap-3 p-5">
        <input placeholder="Nome" value={name} onChange={(e) => setName(e.target.value)} className="rounded border px-3 py-2" required />
        <input placeholder="Login" value={login} onChange={(e) => setLogin(e.target.value)} className="rounded border px-3 py-2" required />
        <input
          placeholder="Senha (painel web)"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="rounded border px-3 py-2"
          required
        />
        <input
          placeholder="PIN do PDV (4-6 dígitos, opcional)"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          className="rounded border px-3 py-2"
        />
        <button type="submit" className="btn-brand col-span-2">
          Cadastrar funcionário
        </button>
      </form>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="card overflow-hidden p-0">
        <table className="w-full">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Nome</th>
              <th className="px-3 py-2">Login</th>
              <th className="px-3 py-2">Papel</th>
            </tr>
          </thead>
          <tbody>
            {employees.map((e) => (
              <tr key={e.id} className="border-b last:border-0">
                <td className="px-3 py-2">{e.name}</td>
                <td className="px-3 py-2">{e.login}</td>
                <td className="px-3 py-2">{e.roleName}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
