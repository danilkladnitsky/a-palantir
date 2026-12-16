import { createServer, request } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname } from "node:path";
const root = resolve("dist");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};
createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path.startsWith("/api/")) {
    const upstream = request(
      {
        hostname: "127.0.0.1",
        port: 3000,
        path: req.url,
        method: req.method,
        headers: req.headers,
      },
      (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      },
    );
    upstream.on("error", () => {
      res.writeHead(502);
      res.end();
    });
    req.on("close", () => {
      if (!req.complete) upstream.destroy();
    });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
    return;
  }
  if (path === "/") {
    res.writeHead(302, { Location: "/demo/" });
    res.end();
    return;
  }
  let file = resolve(root, "." + path);
  if (!file.startsWith(root + "/")) {
    res.writeHead(404);
    res.end();
    return;
  }
  if (!extname(path)) {
    if (path.startsWith("/admin")) file = resolve(root, "admin/index.html");
    else if (path.startsWith("/demo")) file = resolve(root, "demo/index.html");
  }
  try {
    if (!(await stat(file)).isFile()) throw 0;
    res.setHeader(
      "Content-Type",
      mime[extname(file)] ?? "application/octet-stream",
    );
    res.end(await readFile(file));
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}).listen(5173, "127.0.0.1", () => console.log("dist http://localhost:5173"));
