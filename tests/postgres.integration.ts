import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PostgresRepository } from "../apps/api/postgres-repository";
import { createApi } from "../apps/api/server";
import type { RecordedEvent } from "../packages/protocol/index";
const url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) throw new Error("TEST_DATABASE_URL is required");
const repo = new PostgresRepository(url, {
    ssl: process.env.PGSSL !== "disable",
  }),
  id = randomUUID();
const point = (seq: number, tMs: number): RecordedEvent[] => [
  {
    seq,
    tMs,
    kind: "rrweb",
    event: {
      type: 4,
      data: { width: 1440, height: 900, href: "/demo/product" },
      timestamp: 1,
    },
  },
  {
    seq: seq + 1,
    tMs,
    kind: "rrweb",
    event: {
      type: 2,
      data: {
        node: { type: 0, id: 1, childNodes: [] },
        initialOffset: { top: 0, left: 0 },
      },
      timestamp: 1,
    },
  },
];
try {
  await repo.create(id, Date.now(), "synthetic-writer-hash");
  await repo.append(id, point(1, 0));
  await Promise.all([
    repo.append(id, point(1, 0)),
    repo.append(id, point(1, 0)),
  ]);
  assert.equal((await repo.session(id)).lastSeq, 2);
  await assert.rejects(
    () => repo.append(id, point(4, 1)),
    (e: any) => e.status === 409,
  );
  await assert.rejects(
    () =>
      repo.append(id, [
        {
          seq: 3,
          tMs: 1,
          kind: "cursor",
          event: { x: 4, y: 5, width: 1440, height: 900, visible: true },
        },
        point(4, 30000)[0],
      ]),
    (e: any) => e.status === 400,
  );
  assert.equal((await repo.session(id)).lastSeq, 2);
  await repo.append(id, [
    {
      seq: 3,
      tMs: 1,
      kind: "request_start",
      event: {
        requestId: "synthetic-request",
        method: "POST",
        path: "/api/demo/action",
      },
    },
    ...point(4, 30000),
  ]);
  assert.equal((await repo.chunk(id, 30000))!.sideState.requests.length, 1);
  await repo.end(id, 35000);
  const token = randomUUID();
  await repo.createAdmin(token, Date.now() + 60000);
  assert((await repo.adminExpires(token)) > Date.now());
  await repo.deleteAdmin(token);
  assert.equal(await repo.adminExpires(token), 0);
  // Cloud API uses persistence-backed auth and polling streams across independent server instances.
  const first = createApi({
    repository: repo,
    secret: "synthetic-api-password",
    cloud: true,
  });
  await new Promise<void>((r) => first.server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + (first.server.address() as any).port;
  const login = await fetch(base + "/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: "synthetic-api-password" }),
  });
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const secondRepo = new PostgresRepository(url, {
    ssl: process.env.PGSSL !== "disable",
  });
  const second = createApi({
    repository: secondRepo,
    secret: "synthetic-api-password",
    cloud: true,
  });
  await new Promise<void>((r) => second.server.listen(0, "127.0.0.1", r));
  try {
    const url2 = "http://127.0.0.1:" + (second.server.address() as any).port;
    const session = await fetch(url2 + "/api/sessions/" + id, {
      headers: { Cookie: cookie },
    });
    assert.equal(session.status, 200);
    assert.equal((await session.json()).lastSeq, 5);
    const stream = await fetch(url2 + "/api/sessions/" + id + "/live", {
      headers: { Cookie: cookie },
    });
    const text = await stream.text();
    assert.match(text, /event: restore/);
    assert.match(text, /event: ready/);
    assert.match(text, /event: end/);
    assert.match(text, /"seq":4/);
    assert.equal((await fetch(url2 + "/api/sessions")).status, 401);
    await fetch(base + "/api/admin/logout", {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.equal(
      (await fetch(url2 + "/api/sessions", { headers: { Cookie: cookie } }))
        .status,
      401,
    );
  } finally {
    await second.close();
    first.server.closeAllConnections();
    await new Promise<void>((r) => first.server.close(() => r()));
  }
  const replay = new PostgresRepository(url, {
    ssl: process.env.PGSSL !== "disable",
  });
  assert.equal((await replay.session(id)).status, "ended");
  assert.equal((await replay.events(id, 1, 100)).length, 5);
  await replay.close();
  console.log(
    "PASS PostgreSQL: transaction rollback, concurrent duplicate ACK, checkpoint side state, independent-instance admin auth, cloud SSE and reopened persistence. UUID:",
    id,
  );
} finally {
  await repo.close();
}
