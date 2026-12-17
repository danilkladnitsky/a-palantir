import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { mkdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { ProjectSourceTool } from "../apps/api/analysis/project-source.tool";
import { createApi } from "../apps/api/server";
const path = resolve("data/dist-check.sqlite"),
  secret = "dist-only-validation";
let api = createApi({ path, secret });
const listen = () =>
  new Promise<void>((r) => api.server.listen(3000, "127.0.0.1", r));
await listen();
const frontend = spawn(process.execPath, ["scripts/serve-dist.mjs"], {
  stdio: "pipe",
});
frontend.stderr.on("data", (data) => process.stderr.write(data));
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  for (let i = 0; i < 50; i++) {
    try {
      await fetch("http://localhost:5173/demo/");
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  browser = await chromium.launch();
  const demo = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const admin = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  for (const route of [
    "/demo/",
    "/demo/product",
    "/demo/product/history",
    "/demo/product/recommendations/thank-you",
    "/admin/",
    "/admin/sessions/00000000-0000-0000-0000-000000000000",
  ]) {
    const response = await fetch("http://localhost:5173" + route);
    assert.equal(response.status, 200, route);
    assert.match(response.headers.get("content-type")!, /text\/html/);
  }
  assert.equal((await fetch("http://localhost:5173/missing.js")).status, 404);
  assert.equal(
    (await fetch("http://localhost:5173/admin/missing.css")).status,
    404,
  );
  const bad = await fetch("http://localhost:5173/api/no-such-route");
  assert.equal(bad.status, 404);
  assert.match(bad.headers.get("content-type")!, /application\/json/);
  await demo.goto("http://localhost:5173/demo/");
  await demo.waitForFunction(() => window.demoRecorder.getState().active);
  await demo.getByText("Идёт запись сессии").waitFor();
  const id = await demo.evaluate(() => window.demoRecorder.getState().id);
  await demo.getByRole("link", { name: /Мои рекомендации/ }).click();
  await demo.getByRole("button", { name: "Лаборатория демо" }).click();
  await demo.getByTestId("private-input").fill("DIST-PRIVATE-SENTINEL-8273");
  await demo
    .getByRole("link", { name: "Посмотреть", exact: true })
    .first()
    .click();
  await admin.goto("http://localhost:5173/admin/sessions/" + id);
  await admin.getByLabel("Пароль администратора").fill(secret);
  await admin.getByRole("button", { name: /Войти в/ }).click();
  await admin.getByText("Прямой эфир", { exact: true }).waitFor();
  await admin.frameLocator(".replay-root iframe").getByRole("dialog").waitFor();
  mkdirSync("test-results", { recursive: true });
  await demo.screenshot({ path: "test-results/product-modal.png" });
  await admin.screenshot({
    path: "test-results/dist-live.png",
    fullPage: true,
  });
  await demo.getByRole("button", { name: /Сказать спасибо/ }).click();
  await demo.getByRole("button",{name:"Симулировать ошибку загрузки «Колец»"}).click();
  await demo.getByRole("heading",{name:"Не удалось загрузить"}).waitFor();
  await demo.getByRole("button",{name:"Попробовать ещё раз",exact:true}).click();
  await demo.getByRole("heading",{name:"Кольца",exact:true}).waitFor();
  await demo.evaluate(() => window.demoRecorder.stop());
  await admin.getByText("Архив", { exact: true }).waitFor();
  await api.close();
  api = createApi({ path, secret });
  await listen();
  await admin.reload();
  // The server-side administrator session now persists across API restarts.
  await admin.getByText("Архив", { exact: true }).waitFor();
  await admin.getByRole("button", { name: "С начала" }).click();
  await admin
    .getByRole("button", { name: "Воспроизвести", exact: true })
    .click();
  await admin
    .frameLocator(".replay-root iframe")
    .getByText("ВЫПОЛНЕНО 2/4")
    .waitFor({ timeout: 20000 });
  const s = api.repo.session(id);
  const events = api.repo.events(id, 1, s.lastSeq);
  assert(!JSON.stringify(events).includes("DIST-PRIVATE-SENTINEL"));
  const ringRequest=events.find(e=>e.kind==='request_start'&&e.event.path==='/api/demo/rings');
  const source=new ProjectSourceTool(),matches=source.stack(ringRequest?.event.stackTrace??'');
  assert(matches.some(m=>m.method==='source_map'&&m.filePath.endsWith('demo/src/main.tsx')),'Real minified stack did not map to TSX');
  assert(events.some(e=>e.kind==='request_end'&&e.event.status===503));
  const asset=/src="([^"]+\.js)"/.exec(readFileSync('dist/demo/index.html','utf8'))![1];
  assert.equal((await fetch('http://localhost:5173'+asset+'.map')).status,404,'Source map was exposed publicly');
  assert.equal(s.status, "ended");
  assert.equal(new Set(events.map((e) => e.seq)).size, events.length);
  for (let i = 0; i < events.length; i++) assert.equal(events[i].seq, i + 1);
  assert(!readFileSync(path).includes(Buffer.from("DIST-PRIVATE-SENTINEL")));
  console.log(
    "PASS dist: deep routes, asset 404, SSE proxy, late Live, Stop, real API restart, same UUID archived replay, private field absent in SQLite. UUID:",
    id,
  );
} finally {
  await browser?.close();
  frontend.kill("SIGTERM");
  await api.close();
}
