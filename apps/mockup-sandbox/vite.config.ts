import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mockupPreviewPlugin } from "./mockupPreviewPlugin";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [mockupPreviewPlugin(), react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(root, "src") } },
  root,
  build: { outDir: path.resolve(root, "dist"), emptyOutDir: true },
  server: { host: "0.0.0.0", port: Number(process.env.PORT ?? 5174), strictPort: true },
  preview: { host: "0.0.0.0", port: Number(process.env.PORT ?? 4174), strictPort: true },
});
