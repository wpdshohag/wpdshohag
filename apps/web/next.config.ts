import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/** Production is a static export that Laravel serves from public/app on the same hostname. */
const config: NextConfig = isDev
  ? {
      async rewrites() {
        const api = process.env.API_URL ?? "http://localhost:8000";
        return [
          { source: "/api/:path*", destination: `${api}/api/:path*` },
          { source: "/sanctum/:path*", destination: `${api}/sanctum/:path*` },
        ];
      },
    }
  : { output: "export", assetPrefix: "/app" };

export default config;
