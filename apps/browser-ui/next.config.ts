import type { NextConfig } from "next";

// Static export only (LOCK.md): no server actions, route handlers, middleware or image optimization.
const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  // Dependency upgrades need orchestrator approval (AGENTS.md); no agent upgrade reminders.
  experimental: { agentUpgrade: false },
};

export default config;
