"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useBranding } from "./BrandingProvider";

const NAV_ITEMS = [
  { href: "/", label: "Início" },
  { href: "/products", label: "Produtos" },
  { href: "/terminals", label: "Terminais" },
  { href: "/employees", label: "Funcionários" },
];

export function Header() {
  const { branding, logoSrc } = useBranding();
  const pathname = usePathname();

  return (
    <div
      className="card mb-6 flex items-center justify-between px-5 py-3"
      style={{ background: "var(--color-brand-primary)", borderColor: "var(--color-brand-primary)" }}
    >
      <Link href="/" className="flex items-center gap-3">
        {logoSrc && (
          // eslint-disable-next-line @next/next/no-img-element -- external, store-configurable URL
          <img src={logoSrc} alt={branding?.name ?? "Logo"} width={36} height={36} className="rounded object-contain" />
        )}
        <span className="text-lg font-semibold text-white">{branding?.name ?? "Painel"}</span>
      </Link>
      <nav className="flex gap-1 text-sm">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-full px-3 py-1.5 font-medium transition-colors"
              style={
                active
                  ? { background: "var(--color-brand-accent)", color: "var(--color-brand-primary)" }
                  : { color: "rgba(255,255,255,0.85)" }
              }
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
