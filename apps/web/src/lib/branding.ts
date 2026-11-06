const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export interface Branding {
  name: string;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
}

/**
 * Public endpoint (no auth) — the login page needs the logo/colors before
 * anyone has a token. Branding lives on the `store` row in the database,
 * not in code, so pointing this at another client's store later is a data
 * change, not a redeploy (see docs/ARCHITECTURE.md).
 */
export async function getBranding(): Promise<Branding | null> {
  try {
    const res = await fetch(`${API_URL}/branding`);
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export function logoUrl(branding: Branding | null): string | null {
  if (!branding?.logoUrl) return null;
  return branding.logoUrl.startsWith("http") ? branding.logoUrl : `${API_URL}${branding.logoUrl}`;
}
