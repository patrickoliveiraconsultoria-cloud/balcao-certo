"use client";

import { Menu } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useBranding } from "./BrandingProvider";
import { Sidebar } from "./Sidebar";
import { UpdateBanner } from "./UpdateBanner";

const COLLAPSE_KEY = "sidebar-collapsed";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { branding } = useBranding();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Começa sempre expandido no servidor (evita mismatch de hidratação) — a
  // preferência salva só é aplicada depois de montar no cliente.
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(COLLAPSE_KEY) === "1") setCollapsed(true);
    } catch {
      /* localStorage indisponível (ex: aba privada) — segue expandido, sem problema */
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        /* preferência não persiste nesse navegador — só afeta essa sessão */
      }
      return next;
    });
  }

  // Senha provisória: enquanto não trocar, qualquer página leva pra "Trocar minha senha".
  useEffect(() => {
    try {
      if (localStorage.getItem("mustChangePassword") === "1" && pathname !== "/my-password" && pathname !== "/login") {
        router.replace("/my-password");
      }
    } catch {
      /* sem localStorage: segue */
    }
  }, [pathname, router]);

  // Fecha o menu mobile sempre que a rota muda (navegar já implica "fechar").
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  if (pathname === "/login") return <>{children}</>;

  return (
    <div className="flex min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden md:block">
        <Sidebar collapsed={collapsed} onToggleCollapse={toggleCollapsed} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0">
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className={`flex min-h-screen min-w-0 flex-1 flex-col transition-[padding] duration-200 ${collapsed ? "md:pl-16" : "md:pl-64"}`}>
        <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-black/5 bg-[var(--surface-page)] px-4 py-3 md:hidden">
          <button
            onClick={() => setMobileOpen(true)}
            className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100"
            aria-label="Abrir menu"
          >
            <Menu size={20} />
          </button>
          <span className="font-display text-base">{branding?.name ?? "Painel"}</span>
        </div>

        <main className="min-w-0 flex-1">{children}</main>
        <UpdateBanner />
      </div>
    </div>
  );
}
