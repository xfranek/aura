import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": {
        target:
          process.env.BERKSHIRE_DEMO_API_PROXY_TARGET ?? "http://localhost:4100",
        changeOrigin: true,
      },
    },
  },
});
