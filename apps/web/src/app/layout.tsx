import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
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

export const metadata: Metadata = {
  title: "Painel de gestão",
  description: "ERP para adega/mercearia",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      {/* Deliberately not flex here: with mx-auto + max-w on each page's
          <main>, a flex row parent causes auto-margin centering to shrink
          the element to its content width instead of stretching it first
          (every page's header row lost its justify-between gap because of
          this). Plain block body avoids the interaction entirely. */}
      <body className="min-h-full">
        <BrandingProvider>{children}</BrandingProvider>
      </body>
    </html>
  );
}
