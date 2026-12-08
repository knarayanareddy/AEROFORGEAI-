import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import type { ProxyOptions } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Same-origin dev proxy for the local loopback job harness. The bearer token is
// injected server-side from the operator's environment; it is never exported to
// the browser bundle and no VITE_-prefixed token variable is read.
const apiTarget = process.env.AEROFORGE_API_TARGET ?? "http://127.0.0.1:8000";
const apiToken = process.env.AEROFORGE_API_TOKEN ?? "";
const apiProxy: Record<string, ProxyOptions> = {
  "/v1": {
    target: apiTarget,
    changeOrigin: true,
    configure: (proxy) => {
      if (!apiToken) {
        proxy.on("proxyReq", (_proxyReq, _req, res) => {
          if (!res.headersSent) {
            res.writeHead(503, { "Content-Type": "application/json" });
            res.end(JSON.stringify({
              error: { status: "runner_unconfigured", detail: "AEROFORGE_API_TOKEN is not set" },
            }));
          }
        });
        return;
      }
      proxy.on("proxyReq", (proxyReq) => {
        proxyReq.setHeader("Authorization", `Bearer ${apiToken}`);
      });
    },
  },
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  server: {
    host: true,
    allowedHosts: true,
    proxy: apiProxy,
  },
  preview: {
    host: true,
    allowedHosts: true,
    proxy: apiProxy,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
