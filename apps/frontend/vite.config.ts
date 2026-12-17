import { defineConfig } from "vite";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  root,
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": { target: "http://127.0.0.1:3000", changeOrigin: false } },
  },
  plugins: [
    {
      name: "routes",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const p = req.url?.split("?")[0] || "";
          if (p === "/") {
            res.writeHead(302, { Location: "/demo/" });
            res.end();
            return;
          }
          if (!p.split("/").at(-1)?.includes(".")) {
            if (p.startsWith("/admin")) req.url = "/admin/index.html";
            else if (p.startsWith("/demo")) req.url = "/demo/index.html";
          }
          next();
        });
      },
    },
  ],
  build: {
    sourcemap: "hidden",
    outDir: resolve(root, "../../dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        demo: resolve(root, "demo/index.html"),
        admin: resolve(root, "admin/index.html"),
      },
    },
  },
});
