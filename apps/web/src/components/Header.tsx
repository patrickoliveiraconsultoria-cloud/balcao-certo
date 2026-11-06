"use client";

import Link from "next/link";
import { useBranding } from "./BrandingProvider";

export function Header() {
  const { branding, logoSrc } = useBranding();

  return (
    <div className="mb-6 flex items-center justify-between border-b pb-4">
      <div className="flex items-center gap-3">
        {logoSrc && (
          // eslint-disable-next-line @next/next/no-img-element -- external, store-configurable URL
          <img src={logoSrc} alt={branding?.name ?? "Logo"} width={40} height={40} className="object-contain" />
        )}
        <Link href="/" className="text-xl font-semibold">
          {branding?.name ?? "Painel"}
        </Link>
      </div>
      <nav className="flex gap-4 text-sm underline">
        <Link href="/products">Produtos</Link>
        <Link href="/terminals">Terminais</Link>
        <Link href="/employees">Funcionários</Link>
      </nav>
    </div>
  );
}
