// 試合の前の遊び方の3行（KJ-151・画面）。数え下げの前に rules の intro.sec 秒出る・とばせる・合言葉の部屋では始まりがそろう。AudioContext は偽物。
// kj_claims は page.route の偽物。Playwright の Chromium がないと skip になる。skip は「通った」ではない。KJ_SHOT_HOWTO=<フォルダ> で画像を書く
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

// 主キーの先着をまねる kj_claims の偽物（tests/browser.test.mjs の合言葉の部屋と同じ形）
function fakeClaims() {
  const store = new Map();
  const pk = (r) => [r.match_id, r.kind, r.key].join("\u0000");
  let tick = Date.now();
  return async (route) => {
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
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) });
  };
}


// 偽物の AudioContext：予約された音（いつ・どれを・どの速さで）を window.__audio に残す。currentTime は画面の時計 clock()（performance.now()/1000）と同じ目盛り
const FAKE = () => {
  window.__KJ_COUNT_FORCE = true;
  const log = (window.__audio = { ev: [], ctxs: 0 });
  const kind = (n) => (n > 500000 ? "song" : n > 100000 ? "noise" : "needle");
  class Param { constructor(v) { this.value = v; } setValueAtTime(v, t) { log.ev.push({ type: "param", v, t, owner: this.owner }); } linearRampToValueAtTime(v, t) { log.ev.push({ type: "ramp", v, t, owner: this.owner }); } cancelScheduledValues() {} }
  window.AudioContext = class {
    constructor() { this.state = "running"; log.ctxs++; }
    get currentTime() { return performance.now() / 1000; }
    get destination() { return {}; }
    resume() { return Promise.resolve(); }
    createGain() { const g = { gain: new Param(1), connect() {} }; g.gain.owner = "gain"; return g; }
    createBufferSource() {
      const s = { buffer: null, loop: false, loopStart: 0, loopEnd: 0, connect() {}, playbackRate: new Param(1),
        start(when, offset) { log.ev.push({ type: "start", kind: this.buffer && this.buffer.kind, loop: this.loop, when: when === undefined ? performance.now() / 1000 : when, offset: offset || 0, at: performance.now() / 1000 }); },
        stop(t) { log.ev.push({ type: "stop", kind: this.buffer && this.buffer.kind, t, at: performance.now() / 1000 }); } };
      s.playbackRate.owner = "rate";
      return s;
    }
    decodeAudioData(ab, ok) { const b = { kind: kind(ab.byteLength), duration: { song: 172.04, noise: 6, needle: 4.36 }[kind(ab.byteLength)] }; if (ok) ok(b); return Promise.resolve(b); }
  };
};

async function open(browser, url, { pre = null, tutorial = true, handler = null, vp = { width: 375, height: 667 }, bgm = null, fake = true } = {}) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript(([tut, bgm]) => {
    try { if (tut) localStorage.setItem("kj-tutorial", "1"); if (bgm !== null) localStorage.setItem("kj-bgm", bgm); } catch (e) { /* 読めない端末 */ }
    window.supabase = { createClient: () => ({ channel: () => { const ch = { on: () => ch, subscribe: (cb) => { setTimeout(() => cb("CHANNEL_ERROR"), 0); return ch; }, unsubscribe: () => {} }; return ch; }, removeChannel: () => {} }) };
  }, [tutorial, bgm]);
  if (fake) await ctx.addInitScript(FAKE);
  if (pre) await ctx.addInitScript(pre);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  if (handler) await page.route("https://ysxrdhzybzvucxwdqchw.supabase.co/rest/v1/kj_claims**", handler);
  await page.goto(url);
  await page.waitForFunction(() => document.getElementById("setupInfo").textContent.length > 3);
  return { ctx, page, errors };
}
const SHOTS = process.env.KJ_SHOT_HOWTO;
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + ".png") }); };
const visible = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none"; }, sel);
const lines = (page) => page.evaluate(() => [...document.querySelectorAll("#introLines li")].map((li) => li.textContent));

test("3行：はじめると数え下げの前に3行が出て、intro.sec 秒で数え下げへ進む（CPU戦）", { skip }, async (t) => {
  const srv = await serve(); const base = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch();
  try {
    await t.test("日本語：3行・とばす・押せない紙の地。6秒たつと 参 が出て、数え終えて試合が始まる", async () => {
      const A = await open(browser, base);
      assert.equal(await A.page.evaluate(() => __KJ.data.rules.intro.sec), 6);
      assert.equal(await visible(A.page, "#intro"), false);
      await A.page.click("#start");
      const t0 = Date.now();
      await A.page.waitForSelector("#intro:not([hidden])");
      const ls = await lines(A.page);
      assert.equal(ls.length, 3);
      assert.ok(ls[0].includes("Play") && ls[1].includes("Split") && ls[1].includes("Redraw") && ls[2].includes("50"), ls.join("/"));
      assert.equal(await A.page.evaluate(() => document.getElementById("introSkip").textContent), "とばす");
      assert.equal(await visible(A.page, "#count"), false, "3行のあいだは数え下げを出さない");
      assert.equal(await A.page.evaluate(() => __KJ.game), null, "3行のあいだは試合が無い（時計は動かない）");
      const cover = await A.page.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight - 20); return !!e.closest("#intro"); });
      assert.equal(cover, true, "画面の下のボタンも覆われて押せない");
      await shot(A.page, "intro-ja");
      await A.page.waitForSelector("#count:not([hidden])", { timeout: 9000 });
      const dt = (Date.now() - t0) / 1000;
      assert.ok(dt > 5.5 && dt < 7.5, `3行は約6秒（${dt}）`);
      assert.equal(await visible(A.page, "#intro"), false);
      await A.page.waitForFunction(() => __KJ.game && document.getElementById("count").hidden, null, { timeout: 6000 });
      assert.deepEqual(A.errors, []);
      await A.ctx.close();
    });

    await t.test("とばす：すぐ数え下げ（参）に進み、3行は消える。押したあとの「はじめる」は無視（二重に始まらない）", async () => {
      const A = await open(browser, base);
      await A.page.click("#start");
      await A.page.waitForSelector("#intro:not([hidden])");
      await A.page.click("#introSkip");
      assert.equal(await visible(A.page, "#intro"), false);
      assert.equal(await A.page.evaluate(() => document.getElementById("countChar").textContent), "参");
      await A.page.waitForFunction(() => __KJ.game, null, { timeout: 6000 });
      const el = await A.page.evaluate(() => __KJ.game.elapsed());
      assert.ok(el < 0.6, `とばしてから数え下げの3秒で始まる（経過 ${el}）`);
      await A.ctx.close();
    });

    await t.test("音：3行のあいだは針の音も曲も鳴らさずノイズの輪を止めない。とばすと「参」で針の音と曲が予約される", async () => {
      const A = await open(browser, base);
      await A.page.click("#setupInfo"); await A.page.waitForTimeout(600); // 画面を触って音を読み込ませる
      await A.page.click("#start");
      await A.page.waitForSelector("#intro:not([hidden])");
      await A.page.waitForTimeout(800);
      const ev1 = await A.page.evaluate(() => window.__audio.ev);
      assert.equal(ev1.filter((e) => e.type === "start" && (e.kind === "needle" || e.kind === "song")).length, 0, "3行のあいだは針の音も曲も無い");
      assert.equal(ev1.filter((e) => e.type === "stop" && e.kind === "noise").length, 0, "ノイズの輪は止めない");
      await A.page.click("#introSkip");
      await A.page.waitForTimeout(300);
      const ev2 = await A.page.evaluate(() => window.__audio.ev.filter((e) => e.type === "start" && e.kind !== "noise").map((e) => e.kind));
      assert.deepEqual(ev2, ["needle", "song"]);
      await A.ctx.close();
    });

    await t.test("3行のあいだの「はじめる」は無視／毎回出る（もう一度）", async () => {
      const A = await open(browser, base);
      await A.ctx.route("**/data/rules.json", async (route) => { const r = await route.fetch(); const j = await r.json(); j.intro.sec = 1.5; await route.fulfill({ response: r, json: j }); });
      await A.page.reload(); await A.page.waitForFunction(() => document.getElementById("setupInfo").textContent.length > 3);
      await A.page.click("#start");
      await A.page.waitForSelector("#intro:not([hidden])");
      await A.page.evaluate(() => document.getElementById("start").click()); // 3行のあいだの押し直し
      assert.equal(await visible(A.page, "#count"), false);
      await A.page.waitForFunction(() => __KJ.game && document.getElementById("count").hidden, null, { timeout: 8000 });
      await A.page.evaluate(() => __KJ.game.over = true);
      await A.page.waitForSelector("#again", { state: "visible", timeout: 3000 }).catch(() => {});
      await A.page.evaluate(() => document.getElementById("again").click());
      await A.page.waitForSelector("#intro:not([hidden])", { timeout: 3000 });
      await A.ctx.close();
    });

    await t.test("English：3行は English。375×667 と 320px で画面に収まり、とばすが押せる", async () => {
      for (const vp of [{ width: 375, height: 667 }, { width: 320, height: 640 }]) {
        const A = await open(browser, base, { vp, pre: 'try{localStorage.setItem("kj-lang","en")}catch(e){}' });
        await A.page.click("#start");
        await A.page.waitForSelector("#intro:not([hidden])");
        const ls = await lines(A.page);
        assert.ok(ls[0].startsWith("Line up") && ls[2].includes("First to 50"), ls.join("/"));
        assert.equal(await A.page.evaluate(() => document.getElementById("introSkip").textContent), "Skip");
        assert.equal(await A.page.evaluate(() => document.getElementById("intro").getAttribute("aria-label")), "How to play");
        await shot(A.page, `intro-en-${vp.width}`);
        const fit = await A.page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const o = r("#introLines"), b = r("#introSkip"); return { ol: o.left >= 0 && o.right <= innerWidth && o.top >= 0, btn: b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, noXScroll: document.documentElement.scrollWidth <= innerWidth }; });
        assert.deepEqual(fit, { ol: true, btn: true, noXScroll: true });
        await A.ctx.close();
      }
      for (const vp of [{ width: 375, height: 667 }, { width: 320, height: 640 }]) {
        const A = await open(browser, base, { vp });
        await A.page.click("#start");
        await A.page.waitForSelector("#intro:not([hidden])");
        const fit = await A.page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const o = r("#introLines"), b = r("#introSkip"); return { ol: o.left >= 0 && o.right <= innerWidth && o.top >= 0, btn: b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, noXScroll: document.documentElement.scrollWidth <= innerWidth }; });
        assert.deepEqual(fit, { ol: true, btn: true, noXScroll: true });
        await shot(A.page, `intro-ja-${vp.width}`);
        await A.ctx.close();
      }
    });

    await t.test("チュートリアルでは出さない（数え下げも無い）", async () => {
      const A = await open(browser, base, { tutorial: false });
      await A.page.click("#start");
      await A.page.waitForSelector("#game:not([hidden])");
      assert.equal(await visible(A.page, "#intro"), false);
      assert.ok(await A.page.evaluate(() => !!__KJ.tut));
      await A.ctx.close();
    });
  } finally { await browser.close(); srv.close(); }
});

test("3行：合言葉の部屋では、二人の始まりがそろう。とばしても始まりは早まらない（自分の画面が「相手を待っています」になるだけ）", { skip }, async () => {
  const srv = await serve(); const base = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch();
  try {
    const handler = fakeClaims();
    const A = await open(browser, base, { handler });
    await A.page.addInitScript(() => { window.__KJ_POLL_MS = 150; });
    await A.page.check('#opp input[value="room"]');
    await A.page.check('#act input[value="host"]');
    await A.page.waitForSelector("#roomShow:not([hidden])");
    const code = (await A.page.textContent("#roomShow")).trim();
    const B = await open(browser, base + "?room=" + code, { handler, pre: "window.__KJ_POLL_MS = 150;" });
    for (const P of [A, B]) await P.page.waitForSelector("#intro:not([hidden])", { timeout: 8000 });
    const t0 = Date.now();
    assert.equal(await visible(A.page, "#count"), false); assert.equal(await visible(B.page, "#count"), false);
    await shot(B.page, "room-intro");
    // B がすぐとばす：3行は消えて「相手を待っています」。数え下げは出ない
    const noiseStops = () => A.page.evaluate(() => window.__audio.ev.filter((e) => e.type === "stop" && e.kind === "noise").length);
    assert.ok((await A.page.evaluate(() => window.__audio.ev.filter((e) => e.type === "start" && e.kind === "noise").length)) >= 1, "作った側は画面を触ったのでノイズの輪が鳴っている");
    assert.equal(await noiseStops(), 0, "部屋の3行のあいだもノイズの輪を止めない");
    await A.page.click("#introLines"); // 画面を触っても止まらない
    await A.page.waitForTimeout(500);
    assert.equal(await noiseStops(), 0, "触っても止まらない");
    await A.page.click("#introSkip"); // とばしたあと（「相手を待っています」のあいだ）も止まらない
    await A.page.waitForTimeout(500);
    assert.equal(await noiseStops(), 0, "とばしても数え下げまで止まらない");
    await B.page.click("#introSkip");
    assert.equal(await visible(B.page, "#introLines"), false);
    assert.equal(await visible(B.page, "#introWait"), true);
    assert.equal(await B.page.evaluate(() => document.getElementById("introWait").textContent), "相手を待っています");
    await shot(B.page, "room-wait");
    await B.page.waitForTimeout(1500);
    assert.equal(await visible(B.page, "#count"), false, "とばしても数え下げは早まらない");
    assert.equal(await visible(A.page, "#intro"), true, "A は3行の画面のまま（とばして待っている）");
    for (const P of [A, B]) await P.page.waitForSelector("#count:not([hidden])", { timeout: 9000 });
    assert.equal(await noiseStops(), 1, "ノイズの輪は「参」の時刻に1度だけ消える");
    const needSong = (await A.page.evaluate(() => window.__audio.ev.filter((e) => e.type === "start" && e.kind !== "noise").map((e) => e.kind)));
    assert.deepEqual(needSong, ["needle", "song"], "「参」で針の音と曲");
    const dt = (Date.now() - t0) / 1000;
    assert.ok(dt > 3.5, `数え下げは3行のあと（${dt}）`);
    for (const P of [A, B]) await P.page.waitForSelector("#count", { state: "hidden", timeout: 8000 });
    const starts = [];
    for (const P of [A, B]) starts.push(await P.page.evaluate(() => Date.now() / 1000 - __KJ.game.elapsed()));
    assert.ok(Math.abs(starts[0] - starts[1]) < 0.35, `二人の試合の始まりのずれ ${(starts[0] - starts[1]).toFixed(3)} 秒`);
    for (const P of [A, B]) assert.equal(await visible(P.page, "#intro"), false);
    assert.deepEqual([...A.errors, ...B.errors].filter((e) => !/status of 409/.test(e)), []);
    await A.ctx.close(); await B.ctx.close();
  } finally { await browser.close(); srv.close(); }
});
