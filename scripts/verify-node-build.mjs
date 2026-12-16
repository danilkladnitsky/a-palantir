// Execute the same emitted ESM graph used by Node serverless, without a TS loader.
import { createServer } from "node:http";
import assert from "node:assert/strict";
process.env.DATABASE_URL = "postgresql://build_check@127.0.0.1:1/unused";
process.env.ADMIN_SECRET = "synthetic-build-check";
const { default: handler } = await import("../dist-api/api/index.js");
const server = createServer(handler);
await new Promise((r) => server.listen(0, "127.0.0.1", r));
try {
  const port = server.address().port;
  const response = await fetch(
    `http://127.0.0.1:${port}/api/index?__replay_path=health`,
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
  console.log("PASS emitted Node ESM API + Vercel rewrite adapter");
} finally {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
