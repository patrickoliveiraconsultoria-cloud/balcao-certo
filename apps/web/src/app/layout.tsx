import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { AppShell } from "@/components/AppShell";
import { BrandingProvider } from "@/components/BrandingProvider";
import "./globals.css";

// Uma família só, Archivo: largura normal no texto, larga e pesada nos
// títulos e números (cara de etiqueta de engradado e placa de preço — ver
// DESIGN.md). Substituiu Geist + Fraunces, o par padrão de app gerado.
const archivo = Archivo({
  variable: "--font-display-raw",
  subsets: ["latin"],
  axes: ["wdth"],
});

export const metadata: Metadata = {
  title: "Painel · Balcão Certo",
  description: "Painel de gestão da loja: vendas, caixa, estoque e financeiro",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      className={`${archivo.variable} h-full antialiased`}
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
