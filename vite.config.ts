import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

function suppressDisabledHmrSocket(): Plugin {
  return {
    name: "suppress-disabled-hmr-socket",
    apply: "serve",
    transform(code, id) {
      if (id.includes("vite/dist/client/client.mjs")) {
        return {
          code: code.replace(
            "const createWebSocketModuleRunnerTransport = (options) => {",
            "const createWebSocketModuleRunnerTransport = () => ({ async connect() {}, disconnect() {}, send() {} });\nconst _unusedCreateWebSocketModuleRunnerTransport = (options) => {",
          ),
          map: null,
        };
      }
      return undefined;
    },
  };
}

export default defineConfig({
  plugins: [
    suppressDisabledHmrSocket(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "apple-touch-icon.png", "pwa-192x192.png", "pwa-512x512.png", "pwa-maskable-512x512.png"],
      manifest: {
        id: "/",
        name: "AUCTUM Field Instrument",
        short_name: "AUCTUM Field",
        description: "Offline-first field instrument for coffee origin: map plots with farmer consent, check them against EUDR, and seal the evidence on the phone.",
        theme_color: "#F1F2EA",
        background_color: "#F1F2EA",
        display: "standalone",
        orientation: "portrait-primary",
        start_url: "/",
        scope: "/",
        icons: [
          {
            src: "/pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ["**/*.{js,css,html,ico,png,jpg,svg,woff,woff2,ttf}"],
        // jsPDF's optional HTML/SVG renderers; the audit report never uses them.
        globIgnores: ["**/html2canvas*.js", "**/purify.es*.js", "**/index.es-*.js"],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-cache",
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "gstatic-fonts-cache",
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: "module",
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    hmr: false,
  },
  build: {
    outDir: "dist",
    target: "es2020",
  },
});
