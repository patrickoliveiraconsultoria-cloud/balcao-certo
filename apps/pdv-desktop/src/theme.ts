// Branding baked into this build at packaging time — unlike the web panel
// (which fetches /branding from the backend at runtime, see
// apps/web/src/components/BrandingProvider.tsx), the PDV is a separate
// executable built per store, so swapping a client's look means rebuilding
// with their own logo.jpg + colors here, not a runtime fetch.
export const BRAND = {
  name: "Pata Beer",
  primaryColor: "#141414",
  accentColor: "#F3B500",
};
