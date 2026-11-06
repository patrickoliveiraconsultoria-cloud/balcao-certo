"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { getBranding, logoUrl, type Branding } from "@/lib/branding";

const BrandingContext = createContext<{ branding: Branding | null; logoSrc: string | null }>({
  branding: null,
  logoSrc: null,
});

export function useBranding() {
  return useContext(BrandingContext);
}

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const [branding, setBranding] = useState<Branding | null>(null);

  useEffect(() => {
    getBranding().then((b) => {
      if (!b) return;
      setBranding(b);
      // CSS custom properties, not hardcoded Tailwind colors — swapping to
      // another client's branding later only ever means changing the
      // `store` row these come from, never touching this component.
      document.documentElement.style.setProperty("--color-brand-primary", b.primaryColor);
      document.documentElement.style.setProperty("--color-brand-accent", b.accentColor);
    });
  }, []);

  return (
    <BrandingContext.Provider value={{ branding, logoSrc: logoUrl(branding) }}>{children}</BrandingContext.Provider>
  );
}
