import type { Metadata } from "next";
import { Fraunces, Geist, Geist_Mono } from "next/font/google";
import { AppShell } from "@/components/AppShell";
import { BrandingProvider } from "@/components/BrandingProvider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Fonte de exibição (wordmark da marca e números grandes de KPI) — um
// serifado com personalidade de rótulo/craft, contrastando com o grotesco
// neutro (Geist) usado no resto da interface.
const fraunces = Fraunces({
  variable: "--font-display-raw",
  subsets: ["latin"],
  weight: ["500", "600"],
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  title: "Painel de gestão",
  description: "ERP para adega/mercearia",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      className={`${geistSans.variable} ${geistMono.variable} ${fraunces.variable} h-full antialiased`}
    >
      {/* Deliberately not flex here: with mx-auto + max-w on each page's
          <main>, a flex row parent causes auto-margin centering to shrink
          the element to its content width instead of stretching it first
          (every page's header row lost its justify-between gap because of
          this). Plain block body avoids the interaction entirely. */}
      <body className="min-h-full">
        <BrandingProvider>
          <AppShell>{children}</AppShell>
        </BrandingProvider>
      </body>
    </html>
  );
}
