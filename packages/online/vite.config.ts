import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  root: resolve(import.meta.dirname, "src"),
  build: {
    outDir: resolve(import.meta.dirname, "../../dist/online"),
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: { input: resolve(import.meta.dirname, "src/entry.html") },
  },
});
