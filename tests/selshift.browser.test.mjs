// 選んだ札で手札の並びがずれない（KJ-153）：札を選ぶ前と後で、手札・ストックの各札の位置と幅が変わらない（375・320px）・選んだ札に弁柄の縁が見える（border は 1px のまま、内側の outline 1px）・
// 部品の札・取ったばかりの札・ヒントで光る札でも同じ。Playwright の Chromium がないと skip になる。KJ_SHOT_SELSHIFT=<フォルダ> で 375×667 の前後の画像を書く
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
const SHOTS = process.env.KJ_SHOT_SELSHIFT;
const rects = (page) => page.evaluate(() => [...document.querySelectorAll("#meHand .tile, #meTray .tile")].map((e, i) => { const r = e.getBoundingClientRect(); return [i, +r.left.toFixed(2), +r.top.toFixed(2), +r.width.toFixed(2), +r.height.toFixed(2)]; }));

for (const w of [375, 320]) {
  test(`選んだ札で手札・ストックの並びが動かない（${w}px）`, { skip }, async () => {
    const srv = await serve(); const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: w, height: 667 } });
      await ctx.addInitScript(() => { try { localStorage.setItem("kj-tutorial", "1"); } catch (e) { /* */ } });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`);
      await page.waitForFunction(() => document.getElementById("setupInfo").textContent.startsWith("字 "));
      await page.check('#opp input[value="cpu"]');
      await page.check('#pow input[value="weak"]');
      await page.click("#start");
      await page.evaluate(() => {
        const G = __KJ.game; G.cpuTurn = () => null;
        G.me.cards = [..."日本上下山川口木"].map((c, i) => ({ id: 9100 + i, c, t: 0, fresh: i === 6, hot: false }));
        __KJ.render();
      });
      const before = await rects(page);
      assert.ok(before.length >= 8, "手札が見える");
      if (SHOTS && w === 375) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, "before.png") }); }
      // 2枚選ぶ（取ったばかりの札 口 も選ぶ）
      await page.locator("#meHand .tile", { hasText: "日" }).first().click();
      await page.locator("#meHand .tile", { hasText: "口" }).first().click();
      const sel = await page.evaluate(() => [...document.querySelectorAll("#meHand .tile.sel")].map((e) => { const cs = getComputedStyle(e); return { c: e.textContent.replace(/[0-9]/g, "").trim(), bw: cs.borderTopWidth, bc: cs.borderTopColor, ow: cs.outlineWidth, os: cs.outlineStyle, oc: cs.outlineColor, oo: cs.outlineOffset, nw: e.classList.contains("new") }; }));
      assert.equal(sel.length, 2, "2枚選んだ");
      for (const s of sel) {
        assert.equal(s.bc, "rgb(156, 59, 46)", "選んだ札は弁柄の縁");
        if (!s.nw) { assert.equal(s.bw, "1px", "縁の太さはふだんのまま"); assert.equal(s.os, "solid"); assert.equal(s.ow, "1px"); assert.equal(s.oc, "rgb(156, 59, 46)"); assert.equal(s.oo, "-2px", "outline は札の内側"); }
      }
      const after = await rects(page);
      assert.deepEqual(after, before, `${w}px：選んだあとも手札・ストックの各札の位置と幅が同じ`);
      // ヒントで光る札・部品の札を選んでも動かない
      const more = await page.evaluate(() => {
        const t = document.querySelector("#meHand .tile:not(.sel)"); const before = t.getBoundingClientRect();
        t.classList.add("hint", "sel"); const a = t.getBoundingClientRect();
        t.classList.add("part"); const b = t.getBoundingClientRect();
        t.classList.remove("hint", "sel", "part");
        return [before.width, before.left, a.width, a.left, b.width, b.left];
      });
      assert.deepEqual([more[2], more[3]], [more[0], more[1]], "ヒントで光る札を選んでも動かない");
      assert.deepEqual([more[4], more[5]], [more[0], more[1]], "部品の札を選んでも動かない");
      // 右端の札：選ぶ前より右へ出ない（320px の手札は選ぶ前から右端が画面の外へ出る〔今まで通り。KJ-153 の外〕。選んでも増えない）
      const rightBefore = Math.max(...before.map((x) => x[1] + x[3])), rightAfter = Math.max(...after.map((x) => x[1] + x[3]));
      assert.equal(rightAfter, rightBefore, `${w}px：選んでも右端が動かない`);
      if (w === 375) assert.ok(rightAfter <= w, "375px：右端の札が画面からはみ出さない");
      if (SHOTS && w === 375) await page.screenshot({ path: path.join(SHOTS, "after.png") });
      assert.deepEqual(errors, []);
      await ctx.close();
    } finally { await browser.close(); srv.close(); }
  });
}
