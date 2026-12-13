import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: [],
      workbox: {
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024
      },
      manifest: {
        name: "Pocketly",
        short_name: "Pocketly",
        description: "Bilingual personal expense tracker",
        theme_color: "#21143b",
        background_color: "#171027",
        display: "standalone",
        start_url: "/",
        icons: [
          {
            src: "/icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any maskable"
          }
        ]
      }
    })
  ],
  server: {
    proxy: { "/api": "http://localhost:4000" },
    watch: {
      ignored: ["**/public/tesseract/**"]
    }
  }
});