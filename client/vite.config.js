import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("@xyflow") || id.includes("dagre") || id.includes("graphlib")) {
              return "vendor-flow";
            }
            if (id.includes("recharts")) {
              return "vendor-charts";
            }
            if (id.includes("d3-") || id.includes("victory-vendor")) {
              return "vendor-d3";
            }
            if (id.includes("lucide-react")) {
              return "vendor-icons";
            }
            if (id.includes("marked") || id.includes("dompurify")) {
              return "vendor-markdown";
            }
            if (id.includes("axios") || id.includes("socket.io-client") || id.includes("engine.io-client")) {
              return "vendor-network";
            }
            if (
              id.includes("react-dom") ||
              id.includes("react-router") ||
              id.includes("@tanstack/react-query") ||
              id.includes("/react/")
            ) {
              return "vendor-react";
            }
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5050",
        changeOrigin: true,
      },
      "/socket.io": {
        target: "http://127.0.0.1:5050",
        ws: true,
      },
    },
  },
});
