import { cpSync, mkdirSync } from "node:fs";

import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

// The browser downloads the same circuit files the tests use.
mkdirSync("public/circuit", { recursive: true });
for (const file of ["claim.wasm", "claim.zkey"]) {
  cpSync(`../circuits/setup/${file}`, `public/circuit/${file}`);
}

export default defineConfig({
  // Relative paths, so the site also works from a subfolder like GitHub Pages.
  base: "./",
  plugins: [svelte(), tailwindcss()],
  build: { target: "es2022", chunkSizeWarningLimit: 2500 },
  test: { include: ["tests/unit/**/*.test.ts"], testTimeout: 60_000 }
});
