"use client";

import { useEffect, useState } from "react";
import { ErrorState } from "@/components/ui/States";
import { changeOwnPassword } from "@/lib/api";

const MIN_LENGTH = 8;

export default function MyPasswordPage() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [forced, setForced] = useState(false);
  useEffect(() => {
    try {
      setForced(localStorage.getItem("mustChangePassword") === "1");
    } catch {
      /* ok */
    }
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (next.length < MIN_LENGTH) return setError(`A senha nova precisa ter pelo menos ${MIN_LENGTH} caracteres.`);
    if (next !== confirm) return setError("A senha nova e a confirmação estão diferentes.");
    setSaving(true);
    try {
      await changeOwnPassword(current, next);
      try {
        localStorage.removeItem("mustChangePassword");
        setForced(false);
      } catch {
        /* ok */
      }
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível trocar a senha.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <h1 className="page-title">Trocar minha senha</h1>
      {forced && !done && (
        <p className="card max-w-md p-4 text-sm" style={{ borderColor: "var(--warning)" }}>
          Você entrou com uma senha provisória. Crie a sua senha agora para continuar: na &quot;senha atual&quot;, digite a
          provisória que recebeu.
        </p>
      )}

      <form onSubmit={handleSubmit} className="card flex max-w-md flex-col gap-4 p-5">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Senha atual
          <input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            className="rounded border px-3 py-2 font-normal"
            required
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Senha nova
          <input
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            className="rounded border px-3 py-2 font-normal"
            minLength={MIN_LENGTH}
            required
          />
          <span className="text-xs font-normal text-zinc-500">Pelo menos {MIN_LENGTH} caracteres. Misture letras e números.</span>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Repita a senha nova
          <input
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className="rounded border px-3 py-2 font-normal"
            required
          />
        </label>
        <button type="submit" className="btn-brand" disabled={saving}>
          {saving ? "Salvando…" : "Trocar senha"}
        </button>
        {done && (
          <p role="status" className="text-sm font-medium text-emerald-700">
            Senha trocada. Use a senha nova no próximo login.
          </p>
        )}
      </form>

      {error && <ErrorState message={error} compact />}
    </div>
  );
}
