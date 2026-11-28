// 合言葉の部屋の再戦を待っているあいだに、相手が黙って閉じたら気づく（KJ-158）：
// ページを閉じる・離れるとき（pagehide）に leave の行を fetch の keepalive で送る／ping が25秒届かなければ「相手が抜けた」／抜けたあとは「もう一度」で始まらない。
// kj_claims は page.route で Node の中の偽物に回し、Realtime は差し替え。本物の Supabase には出さない。Playwright の Chromium がないと skip になる。skip は「通った」ではない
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

const TYPES = { ".css": "text/css; charset=utf-8", ".otf": "font/otf", ".woff": "font/woff", ".woff2": "font/woff2", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".mp3": "audio/mpeg", ".wav": "audio/wav" };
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
function fakeClaims() {
  const store = new Map();
  const pk = (r) => [r.match_id, r.kind, r.key].join("\u0000");
  let tick = Date.now();
  const handler = async (route) => {
    const req = route.request(), u = new URL(req.url());
    if (req.method() === "POST") {
      const row = JSON.parse(req.postData());
      if (store.has(pk(row))) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ code: "23505" }) });
      tick += 10;
      const r = { ...row, created_at: new Date(Math.max(tick, Date.now())).toISOString().replace("Z", "+00:00") };
      store.set(pk(r), r);
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify([r]) });
    }
    const eq = (k) => { const v = u.searchParams.get(k); return v === null ? null : v.replace(/^eq\./, ""); };
    const since = u.searchParams.get("created_at");
    let rows = [...store.values()].filter((r) => r.match_id === eq("match_id") && (eq("kind") === null || r.kind === eq("kind")) && (eq("key") === null || r.key === eq("key")));
    if (since) rows = rows.filter((r) => Date.parse(r.created_at) >= Date.parse(since.replace(/^gte\./, "")));
    rows.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) });
  };
  return { store, handler };
}

test("KJ-158 再戦を待つあいだ、黙って閉じた相手に気づく（画面）", { skip, timeout: 120000 }, async (t) => {
  const srv = await serve();
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const { store, handler } = fakeClaims();
  const mk = async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error" && !/status of 409/.test(m.text())) errors.push(m.text()); });
    await page.route("https://ysxrdhzybzvucxwdqchw.supabase.co/rest/v1/kj_claims**", handler);
    await page.route("https://cdn.jsdelivr.net/**", (r) => { errors.push("CDN を読みに行った"); return r.abort(); });
    await page.addInitScript(() => {
      try { localStorage.setItem("kj-tutorial", "1"); } catch (e) { /* 読めない端末 */ }
      window.__KJ_POLL_MS = 150;
      window.supabase = { createClient: () => ({ channel: () => { const ch = { on: () => ch, subscribe: (cb) => { setTimeout(() => cb("CHANNEL_ERROR"), 0); return ch; }, unsubscribe: () => {} }; return ch; } }) };
      // 時計をずらせるように（25秒を待たずに試す）。fetch の keepalive の印も控える
      window.__off = 0; const real = Date.now.bind(Date); Date.now = () => real() + window.__off;
      window.__ka = []; const rf = window.fetch.bind(window); window.fetch = (u, o) => { if (o && o.keepalive) window.__ka.push({ u: String(u), body: o.body }); return rf(u, o); };
    });
    await page.goto(url);
    await page.waitForFunction(() => document.getElementById("setupInfo").textContent.startsWith("字 "));
    await page.check('#opp input[value="room"]');
    return { ctx, page, errors };
  };
  const click = (P, id) => P.page.evaluate((i) => document.getElementById(i).click(), id);
  const text = (P, id) => P.page.evaluate((i) => document.getElementById(i).textContent, id);
  const gameId = (P) => P.page.evaluate(() => __KJ.game.match.id);
  const rows = (type) => [...store.values()].filter((r) => r.payload && r.payload.type === type);
  async function toEnd(A, B) {
    await A.page.check('#act input[value="host"]');
    await A.page.waitForSelector("#roomShow:not([hidden])");
    const code = (await text(A, "roomShow")).trim();
    await B.page.check('#act input[value="enter"]');
    await B.page.fill("#roomCode", code);
    await B.page.click("#bEnter");
    for (const P of [A, B]) await P.page.waitForSelector("#game:not([hidden])", { timeout: 8000 });
    for (const P of [A, B]) await P.page.evaluate(() => { const G = __KJ.game; G.endsAt = G.now() - 0.1; });
    for (const P of [A, B]) await P.page.waitForFunction(() => __KJ.game.over, null, { timeout: 9000 });
  }

  await t.test("pagehide で leave が keepalive つきで送られる（visibilitychange の hidden では送らない）。相手の画面に「相手が抜けた」。もう一度を押すと、はじめる前の画面へ", async () => {
    const A = await mk(), B = await mk();
    await toEnd(A, B);
    const id1 = await gameId(A);
    await click(A, "again"); // A は押してから閉じる
    await A.page.waitForFunction(() => /相手を待っています$/.test(document.getElementById("msg").textContent));
    await A.page.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(rows("leave").length, 0, "hidden（タブを切り替えただけ）では送らない");
    assert.equal(await A.page.evaluate(() => window.__ka.length), 0);
    await A.page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await B.page.waitForFunction(() => /相手が抜けた$/.test(document.getElementById("msg").textContent), null, { timeout: 9000 });
    const ka = await A.page.evaluate(() => window.__ka);
    assert.equal(ka.length, 1, "keepalive の送りは1回");
    assert.deepEqual(JSON.parse(ka[0].body).payload, { type: "leave" });
    assert.equal(JSON.parse(ka[0].body).key, "host-leave2");
    assert.equal(rows("leave").length, 1);
    assert.equal(await text(B, "esRematch"), "相手が抜けた");
    await click(B, "again"); // 押しても相手のいない試合は始まらず、はじめる前の画面へ
    await B.page.waitForFunction(() => !document.getElementById("setup").hidden, null, { timeout: 6000 });
    assert.equal(rows("go").length, 0, "go は入らない");
    assert.equal(await gameId(A), id1);
    for (const P of [A, B]) assert.deepEqual(P.errors, []);
    await A.ctx.close(); await B.ctx.close();
  });

  await t.test("leave が届かなくても、ping が25秒来なければ「相手が抜けた」。そのあと押しても始まらず、again も入れない", async () => {
    const A = await mk(), B = await mk();
    await toEnd(A, B);
    const id1 = await gameId(A);
    await click(A, "again");
    await B.page.waitForFunction(() => __KJ.rematch.rem.oppAgain === true, null, { timeout: 9000 });
    // A が黙って閉じた（leave も ping も出ない）ことにする：A の受け付けを止める
    await A.page.evaluate(() => __KJ.rematch.rem.stop());
    assert.equal(await B.page.evaluate(() => __KJ.rematch.rem.oppGone()), false, "すぐには抜けた扱いにならない");
    await B.page.evaluate(() => { window.__off += 30000; }); // 30秒たった
    await B.page.waitForFunction(() => /相手が抜けた$/.test(document.getElementById("msg").textContent), null, { timeout: 6000 });
    const before = [...store.keys()].length;
    await click(B, "again");
    await B.page.waitForFunction(() => !document.getElementById("setup").hidden, null, { timeout: 6000 });
    assert.equal(rows("go").length, 0, "go は入らない");
    assert.equal([...store.values()].filter((r) => r.player === "guest" && r.payload.type === "again").length, 0, "B の again も入れない");
    assert.equal(await gameId(A), id1, "A も始まっていない");
    assert.ok([...store.keys()].length >= before);
    for (const P of [A, B]) assert.deepEqual(P.errors, []);
    await A.ctx.close(); await B.ctx.close();
  });

  await t.test("待っているあいだ、8秒ごとの ping が出る（時計をずらすと1つずつ増える）", async () => {
    const A = await mk(), B = await mk();
    await toEnd(A, B);
    const hostPings = () => rows("ping").filter((r) => r.player === "host" && /-rp\d+$/.test(r.key)).length;
    const n0 = hostPings();
    await A.page.evaluate(() => { window.__off += 9000; });
    for (let i = 0; i < 40 && hostPings() === n0; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(hostPings(), n0 + 1, "9秒たつと再戦の ping が1つ");
    await A.ctx.close(); await B.ctx.close();
  });
});
