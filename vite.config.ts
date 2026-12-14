import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// La interfaz vive en web/ y se compila a web/dist, que sirve el programa (src/server.ts).
// En desarrollo: `npm start` en una terminal y `npm run dev:web` en otra.
export default defineConfig({
  root: "web",
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    proxy: {
      "/api": "http://localhost:8080",
      "/fotos": "http://localhost:8080",
    },
  },
});
