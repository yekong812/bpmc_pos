import type { NextConfig } from "next";

const allowedDevOrigins = [process.env.APP_URL, process.env.APP_ADDITIONAL_ORIGIN]
  .flatMap((value) => {
    if (!value) return [];
    const hostname = new URL(value).hostname;
    return hostname && !hostname.includes("*") ? [hostname] : [];
  });

const nextConfig: NextConfig = {
  allowedDevOrigins,
  output: "standalone",
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"] },
    },
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
        ],
      },
      {
        source: "/api/:path*",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
    ];
  },
};

export default nextConfig;
