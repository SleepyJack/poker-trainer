/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base so the built site works from any path, including
// https://<user>.github.io/poker-trainer/ on GitHub Pages.
export default defineConfig({
  base: "./",
  plugins: [react()],
  worker: { format: "es" },
  test: { environment: "node" },
});
