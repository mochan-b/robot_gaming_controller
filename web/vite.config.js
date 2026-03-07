import { defineConfig } from "vite";

export default defineConfig({
  // Allow loading large WASM files
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  optimizeDeps: {
    exclude: ["mujoco-wasm"],
  },
  assetsInclude: ["**/*.wasm"],
});
