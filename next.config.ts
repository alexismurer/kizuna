import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { routing } from "./src/i18n/routing";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// Link prefetches skip the proxy (see its matcher), so the proxy's language rewrite is done
// here for them, from the language cookie. Rewrites run in the router: no function, no CPU.
const PREFETCH = { type: "header", key: "next-router-prefetch" } as const;
const PAGES = "/:path((?!api/|_next/|_vercel/|auth(?:/|$)).*)";
const LOCALES = routing.locales.join("|");

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // always put metadata in <head>: link unfurlers (Discord sends a Firefox UA) skip tags streamed into <body>
  htmlLimitedBots: /.*/,
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: PAGES,
          has: [PREFETCH, { type: "cookie", key: "NEXT_LOCALE", value: `(?<locale>${LOCALES})` }],
          destination: "/:locale/:path",
        },
        {
          source: PAGES,
          has: [PREFETCH],
          missing: [{ type: "cookie", key: "NEXT_LOCALE", value: `(${LOCALES})` }],
          destination: `/${routing.defaultLocale}/:path`,
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withNextIntl(nextConfig);
