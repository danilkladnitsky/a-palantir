import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PostgresRepository } from "../apps/api/postgres-repository";
import { SearchRepository } from "../apps/api/search/search.repository";
import { createApi } from "../apps/api/server";
import type { RecordedEvent } from "../packages/protocol/index";
const url = process.env.TEST_DATABASE_URL;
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
  const hasVector = (await repo.sql`SELECT 1 FROM pg_extension WHERE extname='vector'`).length > 0;
  if (process.env.REQUIRE_PGVECTOR === "true") assert(hasVector, "CI must exercise real pgvector");
  if (hasVector) {
    // Exercise the actual repository under the restricted role, not the test superuser.
    // Roll back the test index row while keeping the existing session fixture.
    const rollback = new Error("rollback vector permission test");
    await assert.rejects(repo.sql.begin(async (sql) => {
      await sql.unsafe("SET LOCAL ROLE replay_backend");
      const [rights] = await sql.unsafe("SELECT has_schema_privilege(current_user,'extensions','USAGE') AS usage, has_schema_privilege(current_user,'extensions','CREATE') AS create");
      assert.equal(rights.usage, true);
      assert.equal(rights.create, false);
      const search = new SearchRepository({sql} as any);
      const vector = Array.from({length:1536}, (_,i) => i === 0 ? 1 : 0);
      await search.save(id, 1, "Проверка pgvector", "Права роли приложения", "synthetic", vector, "synthetic-vector", ["energy"], true, 1);
      await search.save(id, 2, "Обновлённый визит", "Повторная индексация", "synthetic", vector, "synthetic-vector", ["energy"], true, 1);
      const hits = await search.search(vector, {query:"synthetic", ring:"energy", hasError:true}, "synthetic-vector");
      assert.equal(hits.length, 1);
      assert.equal(hits[0].session_id, id);
      assert.equal(hits[0].title, "Обновлённый визит");
      assert(Math.abs(Number(hits[0].score) - 1) < 0.0001);
      throw rollback;
    }), (error) => error === rollback);
    assert.equal(Number((await repo.sql`SELECT count(*) AS count FROM replay.session_search_documents WHERE session_id=${id}`)[0].count), 0);
  }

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
