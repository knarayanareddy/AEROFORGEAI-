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
  // Only the non-secret profile flag is exposed to the browser. Tokens remain
  // server-side in the local proxy and are never prefixed with VITE_.
  define: {
    'import.meta.env.AEROFORGE_PROFILE': JSON.stringify(process.env.AEROFORGE_PROFILE ?? 'demo'),
  },
  plugins: [react(), tailwindcss(), viteSingleFile()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@aeroforge-app": path.resolve(
        __dirname,
        process.env.AEROFORGE_PROFILE === 'production'
          ? 'src/App.production.tsx'
          : 'src/App.tsx',
      ),
      "@aeroforge-demo-sections": path.resolve(
        __dirname,
        process.env.AEROFORGE_PROFILE === 'production'
          ? 'src/components/layout/DemoSectionRenderer.production.tsx'
          : 'src/components/layout/DemoSectionRenderer.tsx',
      ),
      "@aeroforge-profile-banner": path.resolve(
        __dirname,
        process.env.AEROFORGE_PROFILE === 'production'
          ? 'src/components/common/ProductionProfileBanner.tsx'
          : 'src/components/common/DemoProfileBanner.tsx',
      ),
      "@aeroforge-provenance": path.resolve(
        __dirname,
        process.env.AEROFORGE_PROFILE === 'production'
          ? 'src/components/common/Provenance.production.tsx'
          : 'src/components/common/Provenance.tsx',
      ),
      "@aeroforge-navbar": path.resolve(
        __dirname,
        process.env.AEROFORGE_PROFILE === 'production'
          ? 'src/components/layout/AeroForgeNavbar.production.tsx'
          : 'src/components/layout/AeroForgeNavbar.tsx',
      ),
      "@aeroforge-sidebar": path.resolve(
        __dirname,
        process.env.AEROFORGE_PROFILE === 'production'
          ? 'src/components/layout/AeroForgeSidebar.production.tsx'
          : 'src/components/layout/AeroForgeSidebar.tsx',
      ),
      "@aeroforge-dashboard": path.resolve(
        __dirname,
        process.env.AEROFORGE_PROFILE === 'production'
          ? 'src/components/dashboard/MissionControlDashboard.production.tsx'
          : 'src/components/dashboard/MissionControlDashboard.tsx',
      ),
      "@aeroforge-wedge": path.resolve(
        __dirname,
        process.env.AEROFORGE_PROFILE === 'production'
          ? 'src/components/phase1/WedgeVerificationPanel.production.tsx'
          : 'src/components/phase1/WedgeVerificationPanel.tsx',
      ),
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
