import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Dockerfile copies `.next/standalone`; without this that directory is never emitted.
  output: "standalone",
};

export default nextConfig;
