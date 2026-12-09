/// <reference types="vitest/config" />
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// The bench tester runs on 5300 (5200 belongs to the app). strictPort so the bring-up guide's link stays valid.
const port = Number(process.env.PORT ?? 5300);

/**
 * Serves the committed firmware image (firmware/image: manifest.json and the parts it names) at /firmware/, so
 * the Flash firmware button (esp-web-tools) needs no toolchain. Dev and preview read the folder live; a build
 * copies it into dist/firmware/.
 */
function firmwareImage(): Plugin {
  const dir = fileURLToPath(new URL("../../firmware/image", import.meta.url));
  const files = () => readdirSync(dir).filter((f) => /\.(bin|json)$/.test(f) && statSync(join(dir, f)).isFile());
  const serve = (req: { url?: string }, res: import("node:http").ServerResponse, next: () => void) => {
    const m = /^\/firmware\/([A-Za-z0-9._-]+)(?:\?.*)?$/.exec(req.url ?? "");
    if (!m || !files().includes(m[1])) return next();
    const body = readFileSync(join(dir, m[1]));
    res.setHeader("Content-Type", m[1].endsWith(".json") ? "application/json" : "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    res.end(body);
  };
  return {
    name: "pm-firmware-image",
    configureServer: (server) => void server.middlewares.use(serve),
    configurePreviewServer: (server) => void server.middlewares.use(serve),
    generateBundle() {
      for (const f of files()) this.emitFile({ type: "asset", fileName: `firmware/${f}`, source: readFileSync(join(dir, f)) });
    },
  };
}

export default defineConfig({
  plugins: [react(), firmwareImage()],
  server: { port, strictPort: true },
  preview: { port, strictPort: true },
  resolve: { dedupe: ["react", "react-dom", "zustand"] },
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
