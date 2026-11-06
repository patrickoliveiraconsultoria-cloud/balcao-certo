"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useBranding } from "@/components/BrandingProvider";
import { login } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const { branding, logoSrc } = useBranding();
  const [loginValue, setLoginValue] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { accessToken } = await login(loginValue, password);
      localStorage.setItem("accessToken", accessToken);
      router.push("/");
    } catch {
      setError("Login ou senha inválidos.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      className="flex min-h-screen items-center justify-center p-6"
      style={{ backgroundColor: "var(--color-brand-primary, #18181b)" }}
    >
      <form onSubmit={handleSubmit} className="w-full max-w-sm space-y-4 rounded-lg bg-white p-8 shadow-lg">
        <div className="flex flex-col items-center gap-2">
          {logoSrc && (
            // eslint-disable-next-line @next/next/no-img-element -- external, store-configurable URL
            <img src={logoSrc} alt={branding?.name ?? "Logo"} width={140} height={100} className="object-contain" />
          )}
          <h1 className="text-lg font-semibold">{branding?.name ?? "Painel de gestão"}</h1>
        </div>

        <div className="space-y-1">
          <label htmlFor="login" className="text-sm font-medium">
            Usuário
          </label>
          <input
            id="login"
            value={loginValue}
            onChange={(e) => setLoginValue(e.target.value)}
            className="w-full rounded border px-3 py-2"
            autoComplete="username"
            required
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="password" className="text-sm font-medium">
            Senha
          </label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded border px-3 py-2"
            autoComplete="current-password"
            required
          />
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded px-3 py-2 font-medium text-white disabled:opacity-50"
          style={{ backgroundColor: "var(--color-brand-accent, #000)" }}
        >
          {loading ? "Entrando..." : "Entrar"}
        </button>
      </form>
    </main>
  );
}
