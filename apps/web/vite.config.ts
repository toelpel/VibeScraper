import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [vue()],
  // Relative asset URLs: the same build runs from a GitHub Pages subpath
  // (/VibeScraper/) and from the desktop app's local origin.
  base: "./",
  server: {
    port: 5173,
  },
  build: {
    target: "es2022",
  },
});
