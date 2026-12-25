import { cpSync, mkdirSync } from "node:fs";

import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

// The browser downloads the same circuit files the tests use.
mkdirSync("public/circuit", { recursive: true });
for (const file of ["claim.wasm", "claim.zkey", "shares.wasm", "shares.zkey"]) {
  cpSync(`../circuits/setup/${file}`, `public/circuit/${file}`);
}

/**
 * Limits what the page can load and contact, so injected code couldn't send
 * anyone's key away. Only in builds, because the dev server needs more freedom.
 */
const contentPolicy: Plugin = {
  name: "content-policy",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      injectTo: "head-prepend",
      attrs: {
        "http-equiv": "Content-Security-Policy",
        content: [
          "default-src 'none'",
          // snarkjs compiles WebAssembly, and runs it in workers made from blobs.
          "script-src 'self' 'wasm-unsafe-eval'",
          "worker-src blob:",
          "connect-src 'self' https://soroban-testnet.stellar.org https://friendbot.stellar.org",
          "style-src 'self' 'unsafe-inline'",
          "font-src 'self' data:",
          "img-src 'self' data:",
          "base-uri 'none'",
          "form-action 'none'"
        ].join("; ")
      }
    }
  ]
};

export default defineConfig({
  // Relative paths, so the site also works from a subfolder like GitHub Pages.
  base: "./",
  plugins: [svelte(), tailwindcss(), contentPolicy],
  // The verification key is outside this folder.
  server: { fs: { allow: [".."] } },
  build: { target: "es2022", chunkSizeWarningLimit: 2500 },
  test: { include: ["tests/unit/**/*.test.ts"], testTimeout: 60_000 }
});
