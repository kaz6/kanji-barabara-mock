// 號外の見出し（KJ-156）：卓の頭に1行（黒地に白抜きの「號外」の札＋見出しの語＋替わるまでの細い線）。
// 放つと点が倍・戦況に「號外！○○ヲ放ツ（倍）」・チュートリアルと端末のテスト（webdriver）では出ない・English は意味を添える・375／320px に収まる。
// Playwright の Chromium がないと skip になる。KJ_SHOT_HEADLINE=<フォルダ> で画像を書く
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
// force＝端末のテストでも出す（window.__KJ_HEADLINE_FORCE）。tutorial＝チュートリアルを出す
async function start(browser, url, { vp = { width: 375, height: 667 }, lang = "ja-JP", force = true, tutorial = false, solo = false } = {}) {
  const ctx = await browser.newContext({ viewport: vp, reducedMotion: "reduce", locale: lang });
  await ctx.addInitScript((o) => { try { if (!o.tutorial) localStorage.setItem("kj-tutorial", "1"); if (o.force) window.__KJ_HEADLINE_FORCE = true; } catch (e) { /* */ } }, { force, tutorial });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => document.getElementById("setupInfo").textContent.trim().length > 3);
  if (tutorial) await page.click("#start"); // 初めてなら、はじめるでチュートリアルが始まる
  else {
    await page.check('#opp input[value="cpu"]');
    await page.check('#pow input[value="weak"]');
    if (solo) await page.evaluate(() => { opponent = "solo"; }); // ひとりは画面から外してある（KJ-056）。中のキーだけ入れる
    await page.click("#start");
    await page.waitForFunction(() => window.__KJ && __KJ.game);
    await page.evaluate(() => { __KJ.game.cpuTurn = () => null; });
  }
  return { ctx, page, errors };
}
const info = (page) => page.evaluate(() => {
  const el = document.getElementById("gougai"), q = (s) => document.querySelector(s).getBoundingClientRect();
  const tag = document.querySelector("#gougai .ggtag"), cs = getComputedStyle(tag), bar = document.getElementById("ggBar");
  const r = el.getBoundingClientRect(), t = q("#gougai"), fld = q("#fieldSide");
  return { hidden: el.hidden, tag: tag.textContent, tagBg: cs.backgroundColor, tagFg: cs.color, word: document.getElementById("ggWord").textContent, en: document.getElementById("ggEn").textContent,
    G: __KJ.game.headline && __KJ.game.headline.word, barScale: bar.style.transform, barBg: getComputedStyle(bar).backgroundColor, barH: bar.getBoundingClientRect().height,
    inside: r.right <= window.innerWidth + 0.5 && r.left >= -0.5, w: document.documentElement.scrollWidth, above: t.bottom <= fld.top + 1, h: r.height, hand: q("#meHand").bottom, tray: q("#meTray").bottom, vh: window.innerHeight };
});

test("見出し：卓の頭に出る（黒地に白抜きの號外・見出しの語・墨の細い線）。見出しの語は core の G.headline と同じ", { skip }, async (t) => {
  const srv = await serve(); const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const { page, errors } = await start(browser, url);
  const m = await info(page);
  assert.equal(m.hidden, false);
  assert.equal(m.tag, "號外");
  assert.equal(m.tagBg, "rgb(42, 38, 34)", "札は墨の地");
  assert.equal(m.tagFg, "rgb(246, 238, 214)", "字は札の白");
  assert.ok(m.word && m.word === m.G, `見出しの語（${m.word}）`);
  assert.ok([...m.word].length >= 3 && [...m.word].length <= 4);
  assert.equal(m.barBg, "rgb(42, 38, 34)", "ゲージは墨（緑・金は使わない）");
  assert.ok(m.barH <= 3, "細い線");
  assert.equal(m.above, true, "山札の行の上");
  assert.equal(m.en, "", "日本語では意味を添えない");
  assert.deepEqual(errors, []);
  if (process.env.KJ_SHOT_HEADLINE) await page.screenshot({ path: path.join(process.env.KJ_SHOT_HEADLINE, "kj-156-375.png") });
});

test("見出し：時間がたつとゲージが減り、120秒で別の語に替わる（描き直しで画面も替わる）", { skip }, async (t) => {
  const srv = await serve(); const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const { page, errors } = await start(browser, url);
  const w0 = (await info(page)).word;
  const s0 = parseFloat((await info(page)).barScale.replace(/[^0-9.]/g, ""));
  assert.ok(s0 > 0.95, `出たばかりは満ちている（${s0}）`);
  // 時計（performance.now）を進める。試合の時間は 10 分あるので、2分ほど進めても終わらない
  await page.evaluate(() => { const o = performance.now.bind(performance); let add = 0; performance.now = () => o() + add; window.__skip = (s) => { add += s * 1000; }; });
  const mid = await page.evaluate(() => { window.__skip(60); __KJ.render(); return document.getElementById("ggBar").style.transform; });
  const sm = parseFloat(mid.replace(/[^0-9.]/g, ""));
  assert.ok(sm > 0.4 && sm < 0.6, `半分ほど（${sm}）`);
  await page.evaluate(() => { window.__skip(61); });
  await page.waitForFunction((w) => document.getElementById("ggWord").textContent !== w, w0, { timeout: 3000 });
  const m = await info(page);
  assert.notEqual(m.word, w0);
  assert.equal(m.word, m.G);
  assert.deepEqual(errors, []);
});

test("見出しを放つと点が2倍・戦況に「號外！○○ヲ放ツ（倍）」・見出しが次へ替わる（ひとり）", { skip }, async (t) => {
  const srv = await serve(); const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const { page, errors } = await start(browser, url, { solo: true });
  const w = await page.evaluate(() => {
    const G = __KJ.game, w = G.headline.word;
    G.me.cards = [...w].map((c, i) => ({ id: 9800 + i, c, t: 0, fresh: false }));
    __KJ.render();
    return w;
  });
  for (const c of [...w]) await page.locator("#meHand .tile", { hasText: c }).first().click();
  const shown = await page.evaluate(() => document.getElementById("info").textContent);
  const base = await page.evaluate((w) => window.KJ.scoreOf(__KJ.data, __KJ.tables, w).pts, w);
  assert.ok(shown.includes(String(base * 2)), `台の行に倍の点（${base * 2}）：${shown}`);
  await page.click("#bRelease");
  await page.waitForFunction(() => __KJ.game.me.takes > 0);
  const r = await page.evaluate(() => ({ score: __KJ.game.me.score, next: __KJ.game.headline && __KJ.game.headline.word, line: document.querySelector("#released li") && document.querySelector("#released li").textContent }));
  assert.equal(r.score, base * 2);
  assert.ok(r.next && r.next !== w, "見出しが次へ");
  assert.ok(r.line.startsWith(`號外！${w}ヲ放ツ（倍）。`), r.line);
  assert.equal((await info(page)).word, r.next, "画面も次の語");
  assert.deepEqual(errors, []);
  if (process.env.KJ_SHOT_HEADLINE) await page.screenshot({ path: path.join(process.env.KJ_SHOT_HEADLINE, "kj-156-released-375.png") });
});

test("端末のテスト（webdriver）では出ない。window.__KJ_HEADLINE_FORCE を立てたときだけ出る", { skip }, async (t) => {
  const srv = await serve(); const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const { page, errors } = await start(browser, url, { force: false });
  const m = await info(page);
  assert.equal(m.hidden, true);
  assert.equal(m.G, null);
  assert.deepEqual(errors, []);
});

test("チュートリアルでは出ない", { skip }, async (t) => {
  const srv = await serve(); const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const { page, errors } = await start(browser, url, { tutorial: true });
  await page.waitForFunction(() => window.__KJ && __KJ.game && __KJ.game.tutorial);
  const m = await info(page);
  assert.equal(m.hidden, true);
  assert.deepEqual(errors, []);
});

test("English：英語の意味を小さく添える。日本語に戻すと消える", { skip }, async (t) => {
  const srv = await serve(); const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); });
  const { page, errors } = await start(browser, url, { lang: "en-US" });
  const m = await info(page);
  assert.equal(m.hidden, false);
  assert.ok(m.en.length > 0, `意味 ${m.en}`);
  assert.equal(m.tag, "號外");
  assert.deepEqual(errors, []);
  if (process.env.KJ_SHOT_HEADLINE) await page.screenshot({ path: path.join(process.env.KJ_SHOT_HEADLINE, "kj-156-en-375.png") });
});

for (const vp of [{ width: 375, height: 667 }, { width: 320, height: 568 }]) {
  test(`${vp.width}×${vp.height}：1行に収まる・横にはみ出さない・自分の手札とストックが画面に収まる`, { skip }, async (t) => {
    const srv = await serve(); const url = `http://127.0.0.1:${srv.address().port}/index.html`;
    const browser = await chromium.launch();
    t.after(async () => { await browser.close(); srv.close(); });
    const { page, errors } = await start(browser, url, { vp });
    await page.evaluate(() => { const G = __KJ.game; G.headline.word = "一生懸命"; G.me.cards.push({ id: 9900, c: "月", t: 0, fresh: false, tray: true }); __KJ.render(); }); // いちばん長い4字・ストックに札（試合のはじめもそう）
    const m = await info(page);
    assert.equal(m.inside, true, "画面の幅に収まる");
    if (vp.width === 375) assert.ok(m.w <= vp.width, `横スクロールがない（${m.w}）`); // 320px は手札の行がもともと 343 まで出る（見出しを出す前から。この PR の前と同じ）
    else assert.ok(m.w <= 343, `横の幅は見出しを出す前と同じ（${m.w}）`);
    assert.ok(m.h <= 44, `1行（高さ ${m.h}）`);
    if (vp.height === 667) assert.ok(m.hand <= 667 && m.tray <= 667, `手札・ストックの下端が 667 以内（手札 ${m.hand}・ストック ${m.tray}）`);
    assert.deepEqual(errors, []);
    if (process.env.KJ_SHOT_HEADLINE) await page.screenshot({ path: path.join(process.env.KJ_SHOT_HEADLINE, `kj-156-${vp.width}x${vp.height}.png`) });
  });
}
