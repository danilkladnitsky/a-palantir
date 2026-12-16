import { test, expect } from "@playwright/test";
const password = process.env.E2E_ADMIN_SECRET ?? "e2e-local-password";
test("Record → late Live → mutations / scroll / cursor → Stop → archive; privacy and routes", async ({
  browser,
}) => {
  const demoContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    }),
    adminContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
  const demo = await demoContext.newPage(),
    admin = await adminContext.newPage();
  const telemetry: string[] = [];
  demo.on("request", (req) => {
    if (req.url().includes("/events")) telemetry.push(req.postData() ?? "");
  });
  const errors: string[] = [];
  demo.on("pageerror", (e) => errors.push(e.message));
  admin.on("pageerror", (e) => errors.push(e.message));
  await demo.goto("/demo/");
  await expect(demo.getByRole("link", { name: "Alfa People" })).toBeVisible();
  await expect
    .poll(
      async () =>
        await adminContext.request
          .get("http://localhost:5173/api/sessions")
          .then((r) => r.status()),
    )
    .toBe(401);
  await demo.waitForFunction(() => window.demoRecorder.getState().active);
  await expect(demo.getByText("Идёт запись сессии")).toBeVisible();
  await expect(demo.getByText("Идёт запись сессии")).toBeVisible();
  const id = await demo.evaluate(() => window.demoRecorder.getState().id);
  await demo.getByRole("link", { name: /Мои рекомендации/ }).click();
  await demo
    .getByRole("link", { name: "Посмотреть", exact: true })
    .first()
    .click();
  await expect(demo).toHaveURL(/recommendations\/thank-you/);
  await admin.goto("/admin/sessions/" + id);
  await admin.getByLabel("Пароль администратора").fill(password);
  await admin.getByRole("button", { name: /Войти в/ }).click();
  await expect(admin.getByText("Прямой эфир", { exact: true })).toBeVisible();
  const replay = admin.frameLocator(".replay-root iframe");
  await expect(replay.getByRole("dialog")).toBeVisible();
  await expect(
    replay.getByRole("heading", { name: "Поблагодарите коллегу за открытку" }),
  ).toBeVisible();
  await demo.getByRole("button", { name: /Сказать спасибо/ }).click();
  await expect(replay.getByRole("dialog")).toHaveCount(0);
  await expect(replay.getByText("ВЫПОЛНЕНО 2/4")).toBeVisible();
  await demo.getByRole("button", { name: "Лаборатория демо" }).click();
  await demo
    .getByTestId("private-input")
    .fill("PRIVATE-SECRET-NEVER-RECORD-931");
  await demo.mouse.move(550, 420);
  await expect(admin.getByTestId("replay-cursor")).toBeVisible();
  await demo.evaluate(() => window.scrollTo(0, 500));
  await expect
    .poll(() =>
      replay
        .locator("html")
        .evaluate((el) => el.ownerDocument.defaultView!.scrollY),
    )
    .toBeGreaterThan(0);
  await demo
    .getByRole("button", { name: "Выполнить действие", exact: true })
    .click();
  await expect(demo.getByRole("alert")).toBeVisible();
  await expect(
    admin.getByRole("button").filter({ hasText: "/api/demo/action" }),
  ).toHaveCount(1);
  await demo.getByLabel("Вернуть ошибку 500").uncheck();
  await demo
    .getByRole("button", { name: "Повторить запрос", exact: true })
    .click();
  await expect(demo.getByText("Действие успешно выполнено ✓")).toBeVisible();
  await demo.evaluate(() => window.demoRecorder.stop());
  await demo.waitForFunction(() => !window.demoRecorder.getState().active && !window.demoRecorder.getState().stopping);
  await expect(admin.getByText("Архив", { exact: true })).toBeVisible();
  await expect(
    admin.getByRole("button", { name: "Воспроизвести", exact: true }),
  ).toBeEnabled();
  await admin.getByRole("button", { name: "С начала" }).click();
  await expect(
    replay.getByText("Пусть месяц будет щедрым на хорошие новости"),
  ).toBeVisible();
  await admin
    .getByRole("button", { name: "Воспроизвести", exact: true })
    .click();
  await expect(replay.getByText("ВЫПОЛНЕНО 2/4")).toBeVisible({
    timeout: 30000,
  });
  await admin.getByRole("button", { name: "Пауза" }).click();
  const meta = await (
    await adminContext.request.get("http://localhost:5173/api/sessions/" + id)
  ).json();
  let all = "";
  for (const cp of meta.checkpoints) {
    const chunk = await (
      await adminContext.request.get(
        "http://localhost:5173/api/sessions/" + id + "/chunk?atMs=" + cp.tMs,
      )
    ).json();
    all += JSON.stringify(chunk);
  }
  expect(all).not.toContain("PRIVATE-SECRET");
  expect(telemetry.join("")).not.toContain("PRIVATE-SECRET");
  expect(await admin.evaluate(() => typeof (window as any).SessionReplay)).toBe(
    "undefined",
  );
  expect(errors).toEqual([]);
  await demo.goto("/demo/product/history");
  await expect(
    demo.getByRole("heading", { name: "История баллов" }),
  ).toBeVisible();
  await demo.reload();
  await expect(
    demo.getByRole("heading", { name: "История баллов" }),
  ).toBeVisible();
  await admin.reload();
  await expect(admin.getByText("Архив", { exact: true })).toBeVisible();
  expect(
    (
      await adminContext.request.get("http://localhost:5173/does-not-exist.js")
    ).status(),
  ).toBe(404);
  await demo.screenshot({ path: "test-results/history.png", fullPage: true });
  await admin.screenshot({ path: "test-results/archive.png", fullPage: true });
  await demoContext.close();
  await adminContext.close();
});
test("automatic start, one observer, direct recommendation, modal refusal, responsive home", async ({
  page,
}) => {
  await page.goto("/demo/product/recommendations/change-scene");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForFunction(() => window.demoRecorder.getState().active);
  await expect(page.getByRole("button",{name:/^(Start|Stop)$/})).toHaveCount(0);
  await page.getByRole("button", { name: "Отказаться" }).click();
  await expect(page).toHaveURL("/demo/product");
  await page.waitForFunction(() => window.demoRecorder.getState().active);
  await expect(page.getByText("Идёт запись сессии")).toBeVisible();
  const id = await page.evaluate(() => window.demoRecorder.getState().id);
  await page.evaluate(() => window.demoRecorder.start());
  expect(await page.evaluate(() => window.demoRecorder.getState().id)).toBe(id);
  await page.reload();
  await expect(page.getByText("Идёт запись сессии")).toBeVisible();
  expect(await page.evaluate(() => window.demoRecorder.getState().id)).toBe(id);
  await page.evaluate(() => window.demoRecorder.stop());
  await page.goto("/demo/");
  await page.screenshot({ path: "test-results/home.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/mobile.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("P1: real 30-second checkpoint cadence, seek cache 73→81→64→90, deep link and cursor state", async ({
  browser,
}) => {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const demo = await ctx.newPage();
  await demo.clock.install();
  await demo.goto("/demo/product");
  await demo.waitForFunction(() => window.demoRecorder.getState().active);
  await expect(demo.getByText("Идёт запись сессии")).toBeVisible();
  const id = await demo.evaluate(() => window.demoRecorder.getState().id);
  await demo.mouse.move(300, 220);
  await demo.clock.runFor(30500);
  await expect
    .poll(() => demo.evaluate(() => window.demoRecorder.getState().lastSeq))
    .toBeGreaterThan(4);
  await demo.getByRole("button", { name: "Лаборатория демо" }).click();
  await demo.clock.runFor(30000);
  await demo.mouse.move(600, 350);
  await demo.clock.runFor(30000);
  await demo.clock.runFor(5000);
  await demo.evaluate(() => window.demoRecorder.stop());
  await demo.waitForFunction(() => !window.demoRecorder.getState().active && !window.demoRecorder.getState().stopping);
  const admin = await browser.newPage();
  await admin.goto("/admin/sessions/" + id + "?atMs=73000");
  await admin.getByLabel("Пароль администратора").fill(password);
  await admin.getByRole("button", { name: /Войти в/ }).click();
  await expect(admin.locator(".checkpoint")).toHaveCount(4);
  await expect(admin.locator(".player-loading")).toHaveCount(0);
  const frame = admin.frameLocator(".replay-root iframe");
  await expect(
    frame.getByRole("button", { name: "Лаборатория демо" }),
  ).toHaveAttribute("aria-expanded", "true");
  let chunkRequests = 0;
  let bytes = 0;
  admin.on("response", async (response) => {
    if (response.url().includes("/chunk?")) {
      chunkRequests++;
      bytes += (await response.body()).length;
    }
  });
  const slider = admin.getByRole("slider", { name: "Перемотка" });
  async function move(at: number) {
    await slider.fill(String(at));
    await expect(admin).toHaveURL(new RegExp("atMs=" + at + "$"));
    await expect(admin.locator(".player-loading")).toHaveCount(0);
  }
  await move(81000);
  await move(64000);
  expect(chunkRequests).toBe(0);
  await expect(admin.getByTestId("replay-cursor")).toHaveCSS("left", "600px");
  await move(90050);
  expect(chunkRequests).toBe(1);
  await expect(admin.locator(".replayer-mouse")).toBeHidden();
  const gradient = await frame
    .locator("linearGradient stop")
    .first()
    .getAttribute("stop-color");
  expect(gradient).toBe("#8470ff");
  await admin.screenshot({ path: "test-results/seek.png", fullPage: true });
  console.log(
    "Seek cache: 73 → 81 → 64: 0 additional requests; 90: " +
      chunkRequests +
      " request, " +
      bytes +
      " bytes",
  );
  await ctx.close();
  await admin.close();
});

test("P1 network: parallel completion order, fetch abort and timeout, XHR, checkpoint pending state", async ({
  browser,
}) => {
  const page = await browser.newPage();
  await page.goto("/demo/product");
  await page.waitForFunction(() => window.demoRecorder.getState().active);
  await expect(page.getByText("Идёт запись сессии")).toBeVisible();
  const id = await page.evaluate(() => window.demoRecorder.getState().id);
  await page.evaluate(async () => {
    const post = (delay: number, extra: RequestInit = {}) =>
      fetch("/api/demo/action?ignored=secret#private", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delay }),
        ...extra,
      });
    await Promise.all([post(400), post(50)]);
    const controller = new AbortController();
    const aborted = post(1000, { signal: controller.signal }).catch(() => {});
    setTimeout(() => controller.abort(), 30);
    await aborted;
    await post(1000, { signal: AbortSignal.timeout(30) }).catch(() => {});
    await new Promise<void>((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/demo/action");
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.onloadend = () => resolve();
      xhr.send(JSON.stringify({ delay: 20 }));
    });
  });
  await page.evaluate(() => window.demoRecorder.stop());
  await page.waitForFunction(() => !window.demoRecorder.getState().active && !window.demoRecorder.getState().stopping);
  const api = page.context().request;
  await api.post("http://localhost:5173/api/admin/login", {
    data: { secret: password },
  });
  const data = await (
    await api.get("http://localhost:5173/api/sessions/" + id + "/network")
  ).json();
  const starts = data.events.filter((e: any) => e.kind === "request_start");
  const ends = data.events.filter((e: any) => e.kind === "request_end");
  expect(starts).toHaveLength(5);
  expect(ends).toHaveLength(5);
  expect(ends[0].event.requestId).toBe(starts[1].event.requestId);
  expect(ends.map((e: any) => e.event.outcome)).toContain("aborted");
  expect(ends.map((e: any) => e.event.outcome)).toContain("timeout");
  expect(JSON.stringify(data)).not.toContain("ignored");
  await page.close();
});

test("P1 reconnect: SSE interruption, in-flight mutation, new tab isolation and inactivity stop", async ({
  browser,
}) => {
  const demoContext = await browser.newContext(),
    adminContext = await browser.newContext();
  const demo = await demoContext.newPage(),
    admin = await adminContext.newPage();
  await demo.goto("/demo/product");
  await demo.waitForFunction(() => window.demoRecorder.getState().active);
  await expect(demo.getByText("Идёт запись сессии")).toBeVisible();
  const id = await demo.evaluate(() => window.demoRecorder.getState().id);
  await admin.goto("/admin/sessions/" + id);
  await admin.getByLabel("Пароль администратора").fill(password);
  await admin.getByRole("button", { name: /Войти в/ }).click();
  await expect(admin.getByText("Прямой эфир", { exact: true })).toBeVisible();
  await adminContext.setOffline(true);
  await demo
    .getByRole("link", { name: "Посмотреть", exact: true })
    .first()
    .click();
  await demo.getByRole("button", { name: /Сказать спасибо/ }).click();
  await adminContext.setOffline(false);
  await expect(
    admin.frameLocator(".replay-root iframe").getByText("ВЫПОЛНЕНО 2/4"),
  ).toBeVisible({ timeout: 20000 });
  const [newTab] = await Promise.all([
    demoContext.waitForEvent("page"),
    demo.evaluate(() => {
      window.open("/demo/product", "_blank");
    }),
  ]);
  await newTab.waitForLoadState();
  expect(
    await newTab.evaluate(() => window.demoRecorder.getState().active),
  ).toBe(false);
  await newTab.waitForFunction(() => window.demoRecorder.getState().active);
  await expect(newTab.getByText("Идёт запись сессии")).toBeVisible();
  expect(
    await newTab.evaluate(() => window.demoRecorder.getState().id),
  ).not.toBe(id);
  await newTab.evaluate(() => window.demoRecorder.stop());
  await demo.evaluate(() => window.demoRecorder.stop());
  await demoContext.close();
  await adminContext.close();
  const idle = await browser.newPage();
  await idle.clock.install();
  await idle.goto("/demo/product");
  await idle.waitForFunction(() => window.demoRecorder.getState().active);
  await expect(idle.getByText("Идёт запись сессии")).toBeVisible();
  await idle.clock.fastForward(1810000);
  await idle.waitForFunction(() => !window.demoRecorder.getState().active && !window.demoRecorder.getState().stopping);
  expect(await idle.evaluate(() => window.demoRecorder.getState().active)).toBe(
    false,
  );
  await idle.close();
});

test("P1 delivery: lost ACK retries identical batch; pending requests survive checkpoint", async ({
  browser,
}) => {
  const page = await browser.newPage();
  await page.clock.install();
  let lost = false;
  const batches: string[] = [];
  await page.route("**/api/sessions/*/events", async (route) => {
    batches.push(route.request().postData()!);
    if (!lost) {
      lost = true;
      await route.fetch();
      await route.fulfill({
        status: 503,
        json: { error: "Synthetic lost ACK" },
      });
    } else await route.continue();
  });
  await page.goto("/demo/product");
  await page.waitForFunction(() => window.demoRecorder.getState().active);
  await expect(page.getByText("Идёт запись сессии")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.demoRecorder.getState().lastSeq))
    .toBeGreaterThan(0);
  expect(batches[0]).toBe(batches[1]);
  const id = await page.evaluate(() => window.demoRecorder.getState().id);
  await page.evaluate(() => {
    (window as any).pendingDemo = fetch("/api/demo/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delay: 3000 }),
    });
  });
  await page.clock.runFor(30500);
  await expect
    .poll(() => page.evaluate(() => window.demoRecorder.getState().lastSeq))
    .toBeGreaterThan(4);
  const api = page.context().request;
  await api.post("http://localhost:5173/api/admin/login", {
    data: { secret: password },
  });
  const meta = await (
    await api.get("http://localhost:5173/api/sessions/" + id)
  ).json();
  expect(meta.checkpoints).toHaveLength(2);
  const cp = meta.checkpoints[1];
  const chunk = await (
    await api.get(
      "http://localhost:5173/api/sessions/" + id + "/chunk?atMs=" + cp.tMs,
    )
  ).json();
  expect(chunk.sideState.requests).toHaveLength(1);
  await page.evaluate(() => (window as any).pendingDemo);
  await page.evaluate(() => window.demoRecorder.stop());
  await page.waitForFunction(() => !window.demoRecorder.getState().active && !window.demoRecorder.getState().stopping);
  await page.close();
});

test("technical visit without HTML renders an empty state without crashing rrweb", async ({
  page,
}) => {
  const id = "00000000-0000-4000-8000-000000000007";
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const events = [
    {
      seq: 1,
      tMs: 0,
      kind: "rrweb",
      event: {
        type: 4,
        timestamp: 1000,
        data: { width: 1440, height: 900, href: "/demo/" },
      },
    },
    {
      seq: 2,
      tMs: 0,
      kind: "rrweb",
      event: {
        type: 2,
        timestamp: 1000,
        data: {
          node: { type: 0, id: 1, childNodes: [] },
          initialOffset: { top: 0, left: 0 },
        },
      },
    },
  ];
  await page.route("**/api/sessions**", (route) => {
    const url = new URL(route.request().url());
    const data =
      url.pathname === "/api/sessions"
        ? { items: [], nextCursor: null }
        : url.pathname.endsWith("/chunk")
          ? {
              startSeq: 1,
              startMs: 0,
              endSeqExclusive: null,
              endMsExclusive: null,
              throughSeq: 2,
              sideState: { cursor: null, requests: [] },
              events,
              nextAfterSeq: null,
            }
          : {
              id,
              startedAtMs: 1000,
              lastSeenAtMs: 1000,
              endedAtMs: 2000,
              lastSeq: 2,
              durationMs: 1000,
              status: "ended",
              checkpoints: [{ startSeq: 1, tMs: 0 }],
            };
    return route.fulfill({ json: data });
  });
  await page.goto("/admin/sessions/" + id);
  await expect(
    page.getByText(/В этой записи нет снимка страницы/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Воспроизвести", exact: true }),
  ).toBeDisabled();
  expect(errors).toEqual([]);
});
test('closing an automatically recorded visit ends the session without Start/Stop controls',async({browser})=>{const context=await browser.newContext();const page=await context.newPage();await page.goto('/demo/product');await page.waitForFunction(()=>window.demoRecorder.getState().active&&window.demoRecorder.getState().lastSeq>=2);const id=await page.evaluate(()=>window.demoRecorder.getState().id);await expect(page.getByRole('button',{name:/^(Start|Stop)$/})).toHaveCount(0);await context.request.post('http://localhost:5173/api/admin/login',{data:{secret:password}});await page.close();await expect.poll(async()=>{const r=await context.request.get('http://localhost:5173/api/sessions/'+id);return (await r.json()).status;},{timeout:25000,intervals:[500,1000]}).toBe('ended');await context.close();});
