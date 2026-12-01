import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Drivers nativos do Node: não empacotar, carregar direto do node_modules.
  serverExternalPackages: ["mssql", "tedious", "exceljs"],
};

export default nextConfig;
