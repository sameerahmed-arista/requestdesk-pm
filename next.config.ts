import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Screenshots pasted into Capture can be a few MB.
      bodySizeLimit: "10mb",
    },
  },
};

export default nextConfig;
