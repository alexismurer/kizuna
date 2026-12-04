import type { MetadataRoute } from "next";

// Crawlers may read the public pages only. Everything else needs a sign-in, so a crawl
// there just costs a proxy run that ends in a redirect to /login.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/$", "/login", "/join", "/rules", "/rarities", "/terms", "/privacy", "/api/og"],
      disallow: "/",
    },
  };
}
