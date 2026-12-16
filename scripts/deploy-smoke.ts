import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
const base = process.env.BASE_URL;
if (!base) throw new Error("BASE_URL is required");
const origin = new URL(base);
if (origin.protocol !== "https:")
  throw new Error("Expected verified HTTPS deployment");
const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (bypass) {
    const response = await context.request.get(origin.origin, {
      headers: {
        "x-vercel-protection-bypass": bypass,
        "x-vercel-set-bypass-cookie": "true",
      },
      maxRedirects: 0,
    });
    assert(response.status() < 400, "Protection bypass failed");
    const redirect = response.headers().location;
    if (redirect) assert.equal(new URL(redirect, origin).origin, origin.origin);
    const cookies = await context.cookies(origin.origin);
    assert(
      cookies.some(
        (c) =>
          c.name === "_vercel_jwt" &&
          c.secure &&
          c.domain.replace(/^\./, "") === origin.hostname,
      ),
      "Missing scoped bypass cookie",
    );
  }
  const response = await context.request.get(origin.origin + "/api/health");
  assert.equal(response.status(), 200);
  assert.equal((await response.json()).ok, true);
  assert.equal(
    (await context.request.get(origin.origin + "/api/sessions")).status(),
    401,
  );
  assert.equal(
    (await context.request.get(origin.origin + "/missing-asset.js")).status(),
    404,
  );
  const page = await context.newPage();
  for (const [path, heading] of [
    ["/demo/", "Пусть месяц будет щедрым на хорошие новости"],
    ["/demo/product", "Кольца"],
    ["/demo/product/history", "История баллов"],
  ]) {
    await page.goto(origin.origin + path);
    await page.getByRole("heading", { name: heading, exact: false }).waitFor();
    await page.reload();
    await page.getByRole("heading", { name: heading, exact: false }).waitFor();
  }
  await page.goto(origin.origin + "/demo/product/recommendations/thank-you");
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "Закрыть рекомендацию" }).click();
  // One synthetic visit verifies the deployed recorder → API → Supabase chain without an admin password in CI.
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.getByText("Идёт запись сессии").waitFor();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page
    .getByRole("button", { name: "Start", exact: true })
    .waitFor({ state: "visible" });
  const state = await page.evaluate(() => window.demoRecorder.getState());
  assert(!state.error, state.error);
  assert(state.lastSeq >= 2);
  console.log(
    "PASS deployed smoke: routes/reloads, asset 404, protected API, synthetic recorder → Supabase → Stop.",
  );
} finally {
  await browser.close();
}
