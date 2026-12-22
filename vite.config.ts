import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import pkg from "./package.json" with { type: "json" };

/**
 * "0.1.60 (fab4aca)": major.minor from package.json, the commit count as the
 * patch, then the commit itself. A shallow clone would undercount, so it, or no
 * git at all, keeps package.json's version rather than showing a wrong number.
 */
function appVersion(): string {
  const git = (args: string) => execSync(`git ${args}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  try {
    const sha = git("rev-parse --short HEAD");
    if (git("rev-parse --is-shallow-repository") === "true") return `${pkg.version} (${sha})`;
    const [major, minor] = pkg.version.split(".");
    return `${major}.${minor}.${git("rev-list --count HEAD")} (${sha})`;
  } catch {
    return pkg.version;
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
  resolve: {
    alias: {
      "@shared": fileURLToPath(new URL("./src/shared", import.meta.url)),
      "@client": fileURLToPath(new URL("./src/client", import.meta.url)),
    },
  },
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
  },
  server: {
    // `npm run dev` proxies API calls to `wrangler dev` so the SPA gets hot
    // reload while still talking to a real Worker + local D1.
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
});
