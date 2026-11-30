import type { NextConfig } from "next";

// RALPH is a fully static app (GitHub Pages). All trusted logic lives in Postgres.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "/ralph";

const nextConfig: NextConfig = {
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
};

export default nextConfig;
