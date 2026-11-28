// 同音のヒントの続き（KJ-155）：ヒント段2が「同音」のとき、Same reading の一覧に出る狙いの字だけ金で光る（ほかの選び肢は光らない。段1・別の札・一覧を閉じたあとは光らない）
// Playwright の Chromium がないと skip になる。KJ_SHOT_FLIPHINT=<フォルダ> を付けると 375×667 の画像を書く
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
let chromium = null;
try { ({ chromium } = require("./pwja.cjs")); } catch { /* 入っていない */ }
const skip = chromium ? false : "Playwright が入っていない";
const TYPES = { ".css": "text/css; charset=utf-8", ".otf": "font/otf", ".woff": "font/woff", ".woff2": "font/woff2", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8" };
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const p = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
      const f = p.endsWith("/") ? path.join(p, "index.html") : p;
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" });
      fs.createReadStream(f).pipe(res);
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}
async function open(browser, url, { init = {}, blockStorage = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 800 }, reducedMotion: "reduce" });
  await ctx.addInitScript(([st, block]) => {
    try {
      if (!sessionStorage.getItem("kjInit")) { sessionStorage.setItem("kjInit", "1"); localStorage.setItem("kj-tutorial", "1"); for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v); }
    } catch (e) { /* 読めない端末 */ }
    if (block) { try { Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } }); } catch (e) { /* */ } }
  }, [init, blockStorage]);
  await ctx.addInitScript(() => { window.__shiftSec = 0; window.__shift = (G) => { window.__shiftSec += __KJ.data.rules.hint.timed_sec; G.tick(); }; const pn = performance.now.bind(performance); performance.now = () => pn() + window.__shiftSec * 1000; }); // 時限のヒントを待たずに出す（tests/browser.test.mjs と同じ）
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => document.getElementById("setupInfo").textContent.startsWith("字 "));
  return { ctx, page, errors };
}
async function play(page) {
  await page.check('#opp input[value="cpu"]');
  await page.check('#pow input[value="weak"]');
  await page.click("#start");
}
const TILES = (page, chars) => page.evaluate((chars) => {
  const G = __KJ.game; G.cpuTurn = () => null; G.hint = null;
  G.me.cards = [...chars].map((c, i) => ({ id: 9300 + i, c, t: 0, fresh: false }));
  G.field = [..."山川玉"].map((c, i) => ({ id: 9500 + i, c, t: 0, fresh: false }));
  window.__shift(G); __KJ.render();
}, chars);
const lit = (page) => page.evaluate(() => [...document.querySelectorAll("#choices button")].filter((b) => b.classList.contains("hint")).map((b) => b.textContent));
const all = (page) => page.evaluate(() => [...document.querySelectorAll("#choices button")].map((b) => b.textContent));
const pickTile = (page, ch) => page.evaluate((ch) => { const G = __KJ.game; const id = G.me.cards.find((x) => x.c === ch).id; document.querySelector(`#meHand [data-id="${id}"], #meTray [data-id="${id}"]`).click(); }, ch);

test("同音のヒント：一覧を開くと狙いの字（借→代）だけ金で光る・別の札では光らない・閉じると消える・段1では光らない", { skip }, async () => {
  const srv = await serve(); const browser = await chromium.launch();
  try {
    const { ctx, page, errors } = await open(browser, `http://127.0.0.1:${srv.address().port}/index.html`);
    await play(page);
    await page.setViewportSize({ width: 375, height: 667 });
    await TILES(page, "借十");
    const h = await page.evaluate(() => { const x = __KJ.game.hintActive(); return { tier: x.tier, op: x.op, from: x.from, pick: x.pick, btn: x.button }; });
    assert.deepEqual(h, { tier: 2, op: "同音", from: "借", pick: "代", btn: "bHomo" });
    // ヒントの札（借）を選んで Same reading：一覧が出る
    await pickTile(page, "借");
    await page.click("#bHomo");
    const shown = await all(page);
    assert.ok(shown.includes("代") && shown.includes("貸") && shown.length > 3, `一覧に選び肢がいくつもある ${shown}`);
    assert.deepEqual(await lit(page), ["代"], "光るのは狙いの 代 だけ（同じ字が別の組にあっても、光るのは狙いの字）");
    // 金（ヒント・案内。D-122）の縁
    const ring = await page.evaluate(() => { const b = [...document.querySelectorAll("#choices button")].find((x) => x.textContent === "代"); return getComputedStyle(b).boxShadow; });
    assert.match(ring, /rgb\(217, 154, 0\)/);
    // 画面の描き直しのあとも残る
    await page.evaluate(() => __KJ.render());
    assert.deepEqual(await lit(page), ["代"]);
    if (process.env.KJ_SHOT_FLIPHINT) { fs.mkdirSync(process.env.KJ_SHOT_FLIPHINT, { recursive: true }); await page.screenshot({ path: path.join(process.env.KJ_SHOT_FLIPHINT, "fliphint-375.png") }); }
    // 閉じる（もう一度 Same reading）：一覧ごと消える。ヒントの札はそのまま
    await page.click("#bHomo");
    assert.equal(await page.evaluate(() => document.getElementById("choices").classList.contains("on")), false);
    assert.equal(await page.evaluate(() => !!__KJ.game.hintActive()), true, "ヒント自体は10秒残る");
    // ヒントの札でない 十 の一覧：光らない
    await page.click("#bBack");
    await pickTile(page, "十");
    await page.click("#bHomo");
    assert.ok((await all(page)).length > 0);
    assert.deepEqual(await lit(page), [], "ヒントの札でない字の一覧は光らない");
    await page.click("#bBack");
    // 段1（放つ）：一覧に光りは無い
    await TILES(page, "国書");
    assert.equal(await page.evaluate(() => __KJ.game.hintActive().tier), 1);
    await pickTile(page, "国");
    await page.click("#bHomo");
    assert.ok((await all(page)).length > 0);
    assert.deepEqual(await lit(page), [], "段1 では一覧の光りは無い");
    // 320px でもはみ出さない
    await page.setViewportSize({ width: 320, height: 667 });
    assert.equal(await page.evaluate(() => { const r = document.getElementById("choices").getBoundingClientRect(); return r.left >= 0 && r.right <= 320; }), true, "一覧は 320px に収まる");
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await browser.close(); srv.close(); }
});
