import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/mcp-server.ts"],
  format: "esm",
  dts: true,
  clean: true,
  shims: true,
});
