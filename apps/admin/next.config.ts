import type { NextConfig } from "next";

const config: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@sparkytalk/shared"],
  // The phone app's web version (public/m, made by apps/mobile/scripts/build-web.mjs) finds its
  // own pages: any address under /m that isn't a file gets its index.html.
  rewrites: async () => [
    { source: "/m", destination: "/m/index.html" },
    { source: "/m/:path*", destination: "/m/index.html" },
  ],
};

export default config;
