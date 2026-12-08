"use client";
import { ErrorState } from "@/components/ui/States";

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
      const { accessToken, mustChangePassword } = await login(loginValue, password);
      localStorage.setItem("accessToken", accessToken);
      // Senha provisória (ex.: mudar123): troca obrigatória antes de usar o painel.
      if (mustChangePassword) {
        localStorage.setItem("mustChangePassword", "1");
        router.push("/my-password");
      } else {
        localStorage.removeItem("mustChangePassword");
        router.push("/");
      }
    } catch (err) {
      // Servidor fora do ar não é senha errada: o ErrorState mostra "Sem
      // conexão" quando a mensagem é de rede; o resto é credencial.
      const msg = err instanceof Error ? err.message : "";
      setError(
        /failed to fetch|networkerror|load failed|atendente/i.test(msg) ? msg : "Usuário ou senha incorretos. Confira e tente de novo.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      className="flex min-h-screen items-center justify-center p-6"
      style={{ backgroundColor: "var(--color-brand-primary, #18181b)" }}
    >
      <form onSubmit={handleSubmit} className="card-hero w-full max-w-sm space-y-4 p-8">
        <div className="flex flex-col items-center gap-3">
          {logoSrc && (
            // eslint-disable-next-line @next/next/no-img-element -- external, store-configurable URL
            <img src={logoSrc} alt={branding?.name ?? "Logo"} width={140} height={100} className="rounded-lg object-contain" />
          )}
          <h1 className="page-title text-2xl">{branding?.name ?? "Balcão Certo"}</h1>
          <p className="text-sm text-muted">Entre para ver as vendas, o caixa e o estoque da loja.</p>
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

        {error && <ErrorState message={error} compact />}

        <button type="submit" disabled={loading} className="btn-brand w-full">
          {loading ? "Entrando..." : "Entrar"}
        </button>
      </form>
    </main>
  );
}
