import { writeFileSync } from "node:fs";
import type { NextConfig } from "next";

// Versão do painel: a página aberta compara a dela com /version.json e avisa
// quando sair uma nova (aba aberta há dias continua com o código antigo).
const BUILD_ID = process.env.VERCEL_GIT_COMMIT_SHA ?? "dev";
try {
  writeFileSync("public/version.json", JSON.stringify({ buildId: BUILD_ID }));
} catch {
  // sem permissão de escrita: o aviso de versão só não aparece
}

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
  /* config options here */
  // Disabled: with this admin panel's plain client-fetched pages (no "use
  // cache" directives), these experimental flags caused the previous
  // page's DOM to stay mounted underneath the new one after router.push
  // (e.g. the login form stayed rendered behind the dashboard).
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
