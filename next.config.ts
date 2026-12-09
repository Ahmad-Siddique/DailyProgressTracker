import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    // Reuse the last rendered screen from the browser router cache, so a
    // repeat switch does not go back to the server.
    staleTimes: { dynamic: 60, static: 300 },
  },
};

export default nextConfig;