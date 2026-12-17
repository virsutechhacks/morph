import type { NextConfig } from "next";

// Static export only (LOCK.md): no server actions, route handlers, middleware or image optimization.
const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
};

export default config;
