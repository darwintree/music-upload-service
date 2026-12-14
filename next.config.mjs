/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["node:sqlite", "sharp"],
  transpilePackages: ["imas-music-metadata"],
}

export default nextConfig
