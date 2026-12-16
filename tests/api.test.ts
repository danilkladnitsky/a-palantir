import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createApi } from "../apps/api/server";
import { Repository } from "../apps/api/repository";
import type { RecordedEvent } from "../packages/protocol/index";
const pair = (seq = 1, tMs = 0): RecordedEvent[] => [
  {
    seq,
    tMs,
    kind: "rrweb",
    event: {
      type: 4,
      data: { width: 1200, height: 800, href: "/demo/" },
      timestamp: 0,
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
      timestamp: 0,
    },
  },
];
test("SQLite: atomic checkpoints, idempotency, conflict, rollback, interval boundaries and restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "replay-"));
  const path = join(dir, "test.sqlite");
  let repo = new Repository(path);
  const id = randomUUID();
  try {
    repo.create(id, 1000, "writer");
    repo.append(id, pair());
    assert.equal(repo.session(id).lastSeq, 2);
    repo.append(id, pair());
    assert.equal(repo.session(id).lastSeq, 2);
    assert.throws(
      () =>
        repo.append(id, [
          { ...pair()[0], event: { type: 4, data: { width: 999 } } },
        ]),
      (e: any) => e.status === 409,
    );
    assert.throws(
      () => repo.append(id, pair(4, 20)),
      (e: any) => e.status === 409,
    );
    assert.throws(
      () =>
        repo.append(id, [
          {
            seq: 3,
            tMs: 10,
            kind: "cursor",
            event: { x: 3, y: 4, width: 1200, height: 800, visible: true },
          },
          pair(4, 30)[0],
        ]),
      (e: any) => e.status === 400,
    );
    assert.equal(repo.session(id).lastSeq, 2);
    assert.equal(repo.events(id, 1, 20).length, 2);
    repo.append(id, [
      {
        seq: 3,
        tMs: 20,
        kind: "cursor",
        event: { x: 40, y: 50, width: 1200, height: 800, visible: true },
      },
      ...pair(4, 30000),
      ...pair(6, 60000),
      ...pair(8, 90000),
    ]);
    assert.deepEqual(
      repo.chunk(id, 73000)!.events.map((e) => e.seq),
      [6, 7],
    );
    assert.equal(repo.chunk(id, 81000)!.startMs, 60000);
    assert.equal(repo.chunk(id, 64000)!.startMs, 60000);
    assert.equal(repo.chunk(id, 90000)!.startSeq, 8);
    assert.equal(repo.chunk(id, 30000)!.sideState.cursor?.x, 40);
    assert.throws(
      () => repo.chunk(id, 90001),
      (e: any) => e.status === 416,
    );
    repo.end(id, 95000);
    repo.end(id, 100000);
    repo.close();
    repo = new Repository(path);
    assert.equal(repo.session(id).durationMs, 95000);
    assert.equal(repo.chunk(id, 90000)!.events.length, 2);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("chunk pagination keeps snapshot pair and fixed throughSeq, pending network side state", () => {
  const repo = new Repository(":memory:");
  const id = randomUUID();
  repo.create(id, 0, "writer");
  repo.append(id, [
    ...pair(),
    {
      seq: 3,
      tMs: 1,
      kind: "request_start",
      event: { requestId: "one", method: "POST", path: "/api/demo/action" },
    },
    ...pair(4, 30000),
  ]);
  const events: RecordedEvent[] = Array.from({ length: 600 }, (_, i) => ({
    seq: 6 + i,
    tMs: 30001 + i,
    kind: "cursor",
    event: { x: i, y: 2, width: 100, height: 100, visible: true },
  }));
  repo.append(id, events);
  const c = repo.chunk(id, 30000)!;
  assert.equal(c.events.length, 500);
  assert.equal(c.sideState.requests[0].event.requestId, "one");
  assert.equal(c.nextAfterSeq, 503);
  const next = repo.chunk(id, 30000, c.nextAfterSeq!, c.throughSeq)!;
  assert.equal(next.events[0].seq, 504);
  assert.equal(next.events.at(-1)?.seq, 605);
  assert.equal(next.nextAfterSeq, null);
  repo.close();
});
test("HTTP: auth separation, validation, duplicate ACK, bounds, SSE order, network and persistence", async () => {
  const dir = mkdtempSync(join(tmpdir(), "replay-api-")),
    path = join(dir, "db.sqlite");
  let app = createApi({ path, secret: "local-test-password" });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  let base = "http://127.0.0.1:" + (app.server.address() as any).port;
  const id = randomUUID(),
    token = randomUUID() + randomUUID();
  const request = (route: string, body?: any, auth?: string, cookie?: string) =>
    fetch(base + "/api" + route, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...(auth ? { Authorization: "Bearer " + auth } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  try {
    assert.equal((await request("/sessions")).status, 401);
    assert.equal(
      (await request("/admin/login", { secret: "bad" })).status,
      401,
    );
    const login = await request("/admin/login", {
      secret: "local-test-password",
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    assert.match(cookie, /replay_admin=/);
    assert.match(login.headers.get("set-cookie")!, /HttpOnly/);
    assert.equal(
      (await request("/sessions", { id, startedAtMs: 1000 }, token)).status,
      200,
    );
    assert.equal(
      (await request("/sessions/" + id, undefined, token)).status,
      401,
    );
    assert.equal(
      (
        await request(
          "/sessions/" + id + "/events",
          { events: pair() },
          "wrong",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await request(
          "/sessions/" + id + "/chunk?atMs=0",
          undefined,
          undefined,
          cookie,
        )
      ).status,
      204,
    );
    assert.equal(
      (await request("/sessions/" + id + "/events", { events: pair() }, token))
        .status,
      200,
    );
    assert.equal(
      (await request("/sessions/" + id + "/events", { events: pair() }, token))
        .status,
      200,
    );
    assert.equal(
      (
        await request(
          "/sessions/" + id + "/events",
          { events: pair(5, 0) },
          token,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await request(
          "/sessions/" + id + "/chunk?atMs=-1",
          undefined,
          undefined,
          cookie,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await request(
          "/sessions/" + id + "/chunk?atMs=1",
          undefined,
          undefined,
          cookie,
        )
      ).status,
      416,
    );
    assert.equal(
      (await request("/sessions/" + randomUUID(), undefined, undefined, cookie))
        .status,
      404,
    );
    assert.equal(
      (await request("/missing", undefined, undefined, cookie)).headers.get(
        "content-type",
      ),
      "application/json; charset=utf-8",
    );
    const controller = new AbortController();
    const stream = await fetch(base + "/api/sessions/" + id + "/live", {
      headers: { Cookie: cookie },
      signal: controller.signal,
    });
    const reader = stream.body!.getReader();
    let text = "";
    while (!text.includes("event: ready"))
      text += new TextDecoder().decode((await reader.read()).value);
    assert.match(text, /event: restore/);
    assert.match(text, /"seq":1/);
    const batch: RecordedEvent[] = [
      {
        seq: 3,
        tMs: 50,
        kind: "request_start",
        event: { requestId: "a", method: "POST", path: "/api/demo/action" },
      },
      {
        seq: 4,
        tMs: 100,
        kind: "request_end",
        event: {
          requestId: "a",
          durationMs: 50,
          status: 200,
          outcome: "success",
        },
      },
    ];
    await request("/sessions/" + id + "/events", { events: batch }, token);
    const frame = new TextDecoder().decode((await reader.read()).value);
    assert.match(frame, /id: 4/);
    assert.match(frame, /"seq":3/);
    controller.abort();
    const net = await (
      await request(
        "/sessions/" + id + "/network?atMs=50",
        undefined,
        undefined,
        cookie,
      )
    ).json();
    assert.equal(net.events.length, 1);
    await request("/sessions/" + id + "/end", { durationMs: 150 }, token);
    await app.close();
    app = createApi({ path, secret: "local-test-password" });
    await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
    base = "http://127.0.0.1:" + (app.server.address() as any).port;
    const newLogin = await request("/admin/login", {
      secret: "local-test-password",
    });
    const newCookie = newLogin.headers.get("set-cookie")!.split(";")[0];
    const session = await (
      await request("/sessions/" + id, undefined, undefined, newCookie)
    ).json();
    assert.equal(session.status, "ended");
    assert.equal(session.lastSeq, 4);
    assert.equal(
      (
        await (
          await request(
            "/sessions/" + id + "/chunk",
            undefined,
            undefined,
            newCookie,
          )
        ).json()
      ).events.length,
      4,
    );
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
