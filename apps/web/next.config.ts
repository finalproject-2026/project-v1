import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    const catalog = process.env.CATALOG_API_ORIGIN ?? "http://127.0.0.1:3001";
    return [
      { source: "/api/v1/spots/:path*", destination: `${catalog}/api/v1/spots/:path*` },
      { source: "/api/v1/nearby", destination: `${catalog}/api/v1/nearby` },
      { source: "/api/v1/plan/:path*", destination: `${catalog}/api/v1/plan/:path*` },
    ];
  },
};

export default config;
