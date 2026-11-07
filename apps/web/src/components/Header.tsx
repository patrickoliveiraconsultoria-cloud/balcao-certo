"use client";

import { LayoutDashboard, Monitor, Package, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useBranding } from "./BrandingProvider";

const NAV_ITEMS = [
  { href: "/", label: "Início", icon: LayoutDashboard },
  { href: "/products", label: "Produtos", icon: Package },
  { href: "/terminals", label: "Terminais", icon: Monitor },
  { href: "/employees", label: "Funcionários", icon: Users },
];

export function Header() {
  const { branding, logoSrc } = useBranding();
  const pathname = usePathname();

  return (
    <div
      className="card mb-6 flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
      style={{ background: "var(--color-brand-primary)", borderColor: "var(--color-brand-primary)" }}
    >
      <Link href="/" className="flex items-center gap-3">
        {logoSrc && (
          // eslint-disable-next-line @next/next/no-img-element -- external, store-configurable URL
          <img src={logoSrc} alt={branding?.name ?? "Logo"} width={36} height={36} className="rounded object-contain" />
        )}
        <span className="text-lg font-semibold text-white">{branding?.name ?? "Painel"}</span>
      </Link>
      <nav className="-mx-1 flex gap-1 overflow-x-auto text-sm">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 font-medium transition-colors"
              style={
                active
                  ? { background: "var(--color-brand-accent)", color: "var(--color-brand-primary)" }
                  : { color: "rgba(255,255,255,0.85)" }
              }
            >
              <Icon size={15} />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
