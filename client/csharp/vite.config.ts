import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const BASE = "/playground/csharp/";

// Blocking input needs shared memory between the page and the .NET worker.
// Browsers only offer it to cross-origin isolated pages. In production, the
// same headers are set in nginx.conf.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: BASE,
  build: {
    outDir: "../dist/csharp",
    emptyOutDir: true,
  },
  server: {
    port: 5174,
    headers,
    fs: { allow: ["..", "../../exercises_cs"] },
  },
  preview: { port: 5174, headers },
  plugins: [
    {
      // Both playgrounds have the same Agent tab, so the markup exists only once.
      name: "agent-tab",
      transformIndexHtml: {
        order: "pre",
        handler(html) {
          const page = readFileSync(new URL("../index.html", import.meta.url), "utf-8");
          const agent = page.match(/<section id="agent"[^]*?<\/section>/)?.[0];
          if (!agent) throw new Error("The Agent tab was not found in index.html.");
          return html.replace(/<!-- The Agent tab [^]*?-->/, () => agent);
        },
      },
    },
    {
      // The themes belong to the TypeScript client, which is not running here.
      // The exercises come from GitHub in production.
      name: "shared-files",
      configureServer(server) {
        server.middlewares.use((request, _response, next) => {
          for (const [path, folder] of [
            ["/playground/themes/", "../public/themes/"],
            ["/playground/exercises_cs/", "../../exercises_cs/"],
          ]) {
            if (request.url?.startsWith(path)) {
              const directory = fileURLToPath(new URL(folder, import.meta.url));
              request.url = request.url.replace(path, `${BASE}@fs${directory}`);
            }
          }
          next();
        });
      },
    },
  ],
});
