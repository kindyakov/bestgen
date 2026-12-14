import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    const port = process.env.BESTGEN_API_PORT ?? "4310";
    return [{ source: "/api/bestgen/:path*", destination: `http://127.0.0.1:${port}/:path*` }];
  },
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    turbopackPluginRuntimeStrategy: "forceWorkerThreads",
    proxyTimeout: 310_000,
    // The API accepts media files up to 50 MiB, plus multipart fields and headers.
    proxyClientMaxBodySize: 52 * 1024 * 1024,
  },
  turbopack: {
    resolveAlias:
      process.env.NODE_ENV === "production"
        ? {
            "@/features/agent-chat/interactive-dev/stand":
              "./src/features/agent-chat/interactive-dev/disabled.tsx",
          }
        : {},
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
