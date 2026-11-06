import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
