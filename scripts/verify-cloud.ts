import { chromium, expect, type BrowserContext } from "@playwright/test";
import assert from "node:assert/strict";
const access = process.env.BASE_URL ?? process.env.ACCESS_URL,
  secret = process.env.ADMIN_SECRET;
if (!access || !secret)
  throw new Error("BASE_URL and ADMIN_SECRET are required");
const origin = new URL(access);
if (origin.protocol !== "https:")
  throw new Error("Expected verified HTTPS deployment");
const browser = await chromium.launch();
try {
  async function context() {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    const response = await context.request.get(access!, { maxRedirects: 0 });
    const redirect = response.headers().location;
    if (redirect) assert.equal(new URL(redirect, origin).origin, origin.origin);
    assert(response.status() < 400, "Share access was rejected");
    return context;
  }
  const dc = await context(),
    ac = await context();
  const base = origin.origin;
  assert.equal((await dc.request.get(base + "/api/health")).status(), 200);
  assert.equal((await dc.request.get(base + "/api/sessions")).status(), 401);
  assert.equal((await dc.request.get(base + "/no-such-file.js")).status(), 404);
  const demo = await dc.newPage(),
    admin = await ac.newPage();
  const errors: string[] = [];
  demo.on("pageerror", (e) => errors.push(e.message));
  admin.on("pageerror", (e) => errors.push(e.message));
  await demo.goto(base + "/demo/");
  await expect(
    demo.getByRole("heading", { name: /Пусть месяц/ }),
  ).toBeVisible();
  await demo.getByRole("button", { name: "Start", exact: true }).click();
  await expect(demo.getByText("Идёт запись сессии")).toBeVisible();
  const id = await demo.evaluate(() => window.demoRecorder.getState().id);
  await demo.getByRole("link", { name: /Мои рекомендации/ }).click();
  await demo
    .getByRole("link", { name: "Посмотреть", exact: true })
    .first()
    .click();
  await admin.goto(base + "/admin/sessions/" + id);
  await admin.getByLabel("Пароль администратора").fill(secret);
  await admin.getByRole("button", { name: /Войти в/ }).click();
  await expect(admin.getByText("Прямой эфир", { exact: true })).toBeVisible({
    timeout: 30000,
  });
  const frame = admin.frameLocator(".replay-root iframe");
  await expect(frame.getByRole("dialog")).toBeVisible();
  await demo.getByRole("button", { name: /Сказать спасибо/ }).click();
  await expect(frame.getByText("ВЫПОЛНЕНО 2/4")).toBeVisible({
    timeout: 20000,
  });
  await demo.mouse.move(500, 400);
  await expect(admin.getByTestId("replay-cursor")).toBeVisible();
  await demo.getByRole("button", { name: "Лаборатория демо" }).click();
  await demo.getByTestId("private-input").fill("CLOUD-PRIVATE-SENTINEL-823");
  await demo
    .getByRole("button", { name: "Выполнить действие", exact: true })
    .click();
  await expect(demo.getByRole("alert")).toBeVisible();
  await expect(admin.locator(".request")).toHaveCount(1, { timeout: 20000 });
  await demo.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(
    demo.getByRole("button", { name: "Start", exact: true }),
  ).toBeEnabled({ timeout: 30000 });
  assert(!(await demo.evaluate(() => window.demoRecorder.getState())).error);
  await expect(admin.getByText("Архив", { exact: true })).toBeVisible({
    timeout: 30000,
  });
  await admin.reload();
  await expect(admin.getByText("Архив", { exact: true })).toBeVisible();
  await admin.getByRole("button", { name: "С начала" }).click();
  await admin
    .getByRole("button", { name: "Воспроизвести", exact: true })
    .click();
  await expect(frame.getByText("ВЫПОЛНЕНО 2/4")).toBeVisible({
    timeout: 30000,
  });
  const meta = await (
    await ac.request.get(base + "/api/sessions/" + id)
  ).json();
  for (const cp of meta.checkpoints) {
    const chunk = await (
      await ac.request.get(
        base + "/api/sessions/" + id + "/chunk?atMs=" + cp.tMs,
      )
    ).json();
    assert(!JSON.stringify(chunk).includes("CLOUD-PRIVATE-SENTINEL"));
  }
  await demo.goto(base + "/demo/product/history");
  await demo.reload();
  await expect(
    demo.getByRole("heading", { name: "История баллов" }),
  ).toBeVisible();
  if (process.env.DIAGNOSTIC_SESSION_ID) {
    await admin.goto(
      base + "/admin/sessions/" + process.env.DIAGNOSTIC_SESSION_ID,
    );
    await expect(
      admin.getByText(/В этой записи нет снимка страницы/),
    ).toBeVisible();
    await expect(
      admin.getByRole("button", { name: "Воспроизвести", exact: true }),
    ).toBeDisabled();
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS Vercel + Supabase: auth, late Live, mutations, cursor, network, Stop, archived replay after reload, nested routes, asset 404 and privacy. UUID:",
    id,
  );
} finally {
  await browser.close();
}
