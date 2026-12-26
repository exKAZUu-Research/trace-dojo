import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  experimental: {
    optimizePackageImports: ['@chakra-ui/react', 'supertokens-auth-react'],
    // Scope hoisting leaves the Java worker holding partially initialized exports from builtinStreamSupport.
    turbopackScopeHoisting: false,
    turbopackFileSystemCacheForDev: true,
  },
  productionBrowserSourceMaps: true,
  reactCompiler: true,
  reactStrictMode: true,
  serverExternalPackages: ['pino'],
  typescript: {
    ignoreBuildErrors: true,
  },
};

export default nextConfig;
