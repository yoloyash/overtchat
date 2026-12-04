import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    // Hoisted React Query and the renderer must share one React instance.
    dedupe: ["react", "react-dom"],
    alias: {
      "@": path.resolve(__dirname, "."),
      react: path.resolve(__dirname, "../../node_modules/react"),
      "react-dom": path.resolve(__dirname, "../../node_modules/react-dom"),
    },
  },
  test: {
    environment: "node",
    // The renderer installs under this workspace, where Node would hand it the
    // workspace's own React; inlined, it takes the aliased one like everything else.
    server: { deps: { inline: ["streamdown"] } },
    include: [
      "app/**/*.test.ts",
      "app/**/*.test.tsx",
      "components/**/*.test.ts",
      "lib/**/*.test.ts",
      "lib/**/*.test.tsx",
      "proxy.test.ts",
    ],
  },
});
