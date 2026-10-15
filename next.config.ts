import type { NextConfig } from "next";

const config: NextConfig = {
  // The platform reads module migration files from disk and uses `pg`; keep them out of the bundler.
  serverExternalPackages: ["pg"],
};

export default config;
