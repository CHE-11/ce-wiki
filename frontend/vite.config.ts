import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, defineConfig, type Plugin } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const host = process.env.TAURI_DEV_HOST;

// An opaque-origin iframe cannot import modules from the app. Inline a standalone
// React runtime so vault components work offline in both dev and packaged builds.
function componentRuntime(): Plugin {
  const entry = path.join(rootDir, "src/components/Wiki/component-runtime.ts");
  return {
    name: "wiki-component-runtime",
    resolveId(id) {
      if (id === "virtual:wiki-runtime") return "\0" + id;
    },
    async load(id) {
      if (id !== "\0virtual:wiki-runtime") return;
      this.addWatchFile(entry);
      const result = await build({
        configFile: false, root: rootDir, publicDir: false, logLevel: "error",
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        build: { write: false, lib: { entry, formats: ["iife"], name: "WikiRuntime" } },
      });
      const bundle = Array.isArray(result) ? result[0] : result;
      if (!("output" in bundle)) throw new Error("Could not bundle the Wiki component runtime");
      return "export default " + JSON.stringify(bundle.output[0].code);
    },
  };
}

// Both native dev tasks own this server. A reused window shares its timer.
const cacheMaintenance: Plugin = {
  name: "ce-wiki-cache-maintenance",
  configureServer(server) {
    if (process.env.CE_WIKI_AUTO_CLEAN !== "1" || !server.httpServer) return;
    const args = ["run", "--quiet", "--locked", "--offline", "--manifest-path", "scripts/cache-maintenance/Cargo.toml", "--", "auto"];
    let closed = false;
    function check() {
      execFile("cargo", args, { cwd: path.dirname(rootDir), windowsHide: true }, (error, output) => {
        if (error) server.config.logger.warn(`Cache maintenance failed: ${error.message}`);
        else if (output.trim()) server.config.logger.info(`Cache maintenance: ${output.trim()}`);
        // The helper remembers successful daily sweeps across dev restarts.
        if (!closed) timer = setTimeout(check, 60 * 60_000);
      });
    }
    let timer = setTimeout(check, 60_000);
    server.httpServer.once("close", () => {
      closed = true;
      clearTimeout(timer);
    });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), componentRuntime(), cacheMaintenance],
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: {
      "@": path.resolve(rootDir, "src"),
    },
  },
  clearScreen: false,
  server: {
    port: 1435,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1435,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
