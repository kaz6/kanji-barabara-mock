// 號外の見出し（KJ-156）：試合のあいだ卓の上に語を1つ出し、放った人は点が2倍。放たれる・120秒たつと次の語に替わる。
// 数は data/rules.json の headline（仮）。選びの乱数は札の乱数とは別（env.headlineRand）。つなぎは偽物（KJ.memoryClaims）
const test = require("node:test");
const assert = require("node:assert/strict");
const { K, D, T, T4, newGame, setHand, takeAll } = require("./helpers");
const STR = require("../js/strings.js");

const R = D.rules, H = R.headline;
const len = (w) => [...w].length;
const mk = (seed = 1, opponent = "normal", level = "N5") => newGame(seed, opponent, level, { headline: true });
// 札の ids を、その字を持つ札で作る（放てる形にする）
const give = (g, p, w) => setHand(g, p, w);

test("決まり：数値は rules の headline の1か所（倍 2・120秒・3〜4字。仮）", () => {
  assert.deepEqual(H, { mult: 2, sec: 120, min_len: 3, max_len: 4 });
});

test("見出し：試合のはじめに1つ出る（ひとり・CPU 戦）。3〜4字・よく使う語・字はどれも手に持てる字", () => {
  for (const [op, lv] of [["solo", "N5"], ["normal", "N5"], ["weak", "N4"]]) {
    for (let seed = 1; seed <= 20; seed++) {
      const g = mk(seed, op, lv);
      const h = g.headline;
      assert.ok(h && h.word, `${op}/${lv}/${seed}：見出しがある`);
      const n = len(h.word);
      assert.ok(n >= H.min_len && n <= H.max_len, `${h.word} は3〜4字`);
      const t = lv === "N4" ? T4 : T;
      assert.ok(t.COMMON_WORDS.some((w) => w.w === h.word), `${h.word} はよく使う語`);
      assert.ok([...h.word].every((c) => t.HOLD.has(c)), `${h.word} の字は手に持てる字`);
      assert.ok(!g.used.has(h.word));
    }
  }
});

test("見出し：手がかりが1字以上ある（場の札か、二人の上の段）。片方の手札だけで今すぐ放てる語は選ばない（条件を満たす語があるとき）", () => {
  let tier0 = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const g = mk(seed, "normal", "N5");
    const clue = new Set([...g.field, ...g.me.cards.filter((x) => !x.tray), ...g.cpu.cards.filter((x) => !x.tray)].map((x) => x.c));
    if (g.headlineTier === 0) {
      tier0++;
      assert.ok([...g.headline.word].some((c) => clue.has(c)), `${g.headline.word} は手がかりがある`);
      for (const p of [g.me, g.cpu]) {
        const have = p.cards.map((x) => x.c);
        const left = have.slice();
        const ok = [...g.headline.word].every((ch) => { const i = left.indexOf(ch); if (i < 0) return false; left.splice(i, 1); return true; });
        assert.equal(ok, false, `${g.headline.word} は ${p.name} の手札だけでは今すぐ放てない`);
      }
    }
  }
  assert.ok(tier0 >= 30, `条件をゆるめずに選べる試合がほとんど（${tier0}/40）`);
});

test("見出しを放つと点が2倍（普通の語は変わらない）。放ったあと取りきると、見出しは次の語に替わる・同じ語は出ない", () => {
  const g = mk(3, "solo");
  const w = g.headline.word, n0 = g.headline.n;
  const base = K.scoreOf(D, T, w).pts;
  assert.equal(g.scoreFor(w).pts, base * H.mult);
  const ids = give(g, g.me, w);
  const pre = g.canRelease(g.me, ids);
  assert.equal(pre.pts, base * H.mult, "放つ前の点も倍");
  const r = g.release(g.me, ids);
  assert.equal(r.ok, true);
  assert.equal(r.pts, base * H.mult);
  assert.equal(g.me.score, base * H.mult);
  assert.ok(/號外×2/.test(g.log.filter((e) => e.op === "放つ").pop().note), "ログに號外×2");
  assert.ok(g.headline && g.headline.word !== w && g.headline.n === n0 + 1, "すぐ次の見出しに替わる");
  assert.ok(!g.used.has(g.headline.word), "前に放った語は出ない");
  takeAll(g, g.me);
  // 普通の語は倍にならない
  const other = [...T.COMMON_WORDS].find((x) => len(x.w) >= 3 && x.w !== g.headline.word && !g.used.has(x.w) && [...x.w].every((c) => T.CHARS.has(c))).w;
  const ids2 = give(g, g.me, other);
  assert.equal(g.release(g.me, ids2).pts, K.scoreOf(D, T, other).pts);
});

test("見出しは、特別な語の倍・四字熟語の倍と重ねる", () => {
  const g = mk(4, "solo", "N4");
  const sp = [...T4.SPECIAL.keys()].find((w) => len(w) >= 2 && [...w].every((c) => T4.CHARS.has(c)));
  assert.ok(sp);
  g.headline = { word: sp, n: 9, at: g.now() };
  assert.equal(g.scoreFor(sp).pts, K.scoreOf(D, T4, sp).pts * H.mult);
  assert.ok(/特別な語×2.*號外×2/.test(g.scoreFor(sp).how));
});

test("見出しは120秒たつと替わる（放たれなくても）。前の見出しは二度出ない・番号が進む", () => {
  const g = mk(5, "solo");
  const seen = new Set([g.headline.word]);
  let n = g.headline.n;
  for (let i = 0; i < 4; i++) { // 制限時間（10分）の中
    g.clock.t += H.sec - 1;
    g.tick();
    assert.equal(g.headline.n, n, "まだ替わらない");
    g.clock.t += 1;
    g.tick();
    assert.equal(g.headline.n, n + 1, "120秒で替わる");
    assert.ok(!seen.has(g.headline.word), "同じ語を二度出さない");
    seen.add(g.headline.word);
    n = g.headline.n;
  }
  assert.ok(g.headlineFrac() >= 0.99, "替わった直後はゲージが満ちている");
  g.clock.t += H.sec / 2;
  assert.ok(Math.abs(g.headlineFrac() - 0.5) < 0.01, "半分");
});

test("放った語・使った語は見出しにならない（一度放った言葉は二度と使えない）", () => {
  const g = mk(6, "solo");
  for (const w of T.COMMON_WORDS.filter((x) => len(x.w) >= 3 && len(x.w) <= 4)) g.used.add(w.w); // 候補を全部使った扱い
  g.clock.t += H.sec;
  g.tick();
  assert.equal(g.headline, null, "出せる語が無ければ空（落ちない）");
  g.used.clear();
  g.clock.t += 5;
  g.tick();
  assert.ok(g.headline, "また選べるようになれば出る");
});

test("CPU が見出しを放っても2倍になる。見出しは次へ（CPU 戦）", () => {
  const g = mk(7, "normal");
  const w = g.headline.word;
  const ids = give(g, g.cpu, w);
  const r = g.release(g.cpu, ids);
  assert.equal(r.ok, true);
  assert.equal(r.pts, K.scoreOf(D, T, w).pts * H.mult);
  assert.equal(g.cpu.score, r.pts);
  assert.notEqual(g.headline.word, w);
});

test("戦況：見出しを放った行は「號外！○○ヲ放ツ（倍）」。普通の行は今のまま", () => {
  const g = mk(8, "solo");
  const w = g.headline.word;
  g.release(g.me, give(g, g.me, w));
  takeAll(g, g.me);
  const other = [...T.COMMON_WORDS].find((x) => len(x.w) >= 3 && !g.used.has(x.w) && x.w !== g.headline.word && [...x.w].every((c) => T.CHARS.has(c))).w;
  g.release(g.me, give(g, g.me, other));
  const ls = K.senkyoLines(g.log, { me: g.me.name, tpl: STR.SENKYO, kana: () => "" });
  assert.equal(ls.length, 2);
  assert.ok(ls[1].text.startsWith(`號外！${w}ヲ放ツ（倍）。`), ls[1].text);
  assert.ok(!/號外/.test(ls[0].text), "普通の行に 號外 は付かない");
  assert.ok(/ニテ/.test(ls[1].text), "点・字数の文は続く");
});

test("チュートリアルでは出ない。env.headline=false でも出ない", () => {
  const tut = K.createTutorial(D, T, { now: () => 1000, rand: () => 0.5 });
  assert.equal(tut.g.headlineOn, false);
  assert.equal(tut.g.headline, null);
  const g = K.createGame(D, T, { now: () => 1000, rand: () => 0.5, opponent: "solo", headline: false });
  assert.equal(g.headline, null);
  assert.equal(g.tickHeadline(), false);
  assert.equal(g.scoreFor("日本").pts, K.scoreOf(D, T, "日本").pts);
});

test("見出しを選ぶ乱数は札の乱数とは別（山・手札・CPU の動きを変えない）", () => {
  const a = K.createGame(D, T, { now: () => 1000, rand: () => 0.31, opponent: "solo", headline: true });
  const b = K.createGame(D, T, { now: () => 1000, rand: () => 0.31, opponent: "solo", headline: false });
  assert.deepEqual(a.me.cards.map((x) => x.c), b.me.cards.map((x) => x.c));
  assert.deepEqual(a.field.map((x) => x.c), b.field.map((x) => x.c));
  assert.deepEqual(a.deck, b.deck);
});

// ---------- 合言葉の部屋 ----------
const flush = () => new Promise((r) => setTimeout(r, 5)); // tick は見出しを待たずに送る（回線が悪くても止めない）。届くのを少し待つ
function pair(id = "m-hl-1") {
  const clock = { t: 5000 };
  const now = () => clock.t;
  const claims = K.memoryClaims({ now });
  const mkp = (role) => {
    const g = K.createGame(D, T, { now, date: () => new Date(2026, 10, 29, 4, 0, 0), match: { id, role, startAt: clock.t }, startStock: true, headline: true });
    const c = K.createMatchClient(g, claims, { nonce: role + "x" });
    return { g, c };
  };
  return { clock, claims, A: mkp("host"), B: mkp("guest") };
}

test("部屋：見出しを選ぶのは host。guest は届くまで空で、届くと二人に同じ見出し", async () => {
  const { A, B } = pair();
  assert.ok(A.g.headline && A.g.headline.word, "host はすぐ決める");
  assert.equal(B.g.headline, null, "guest は届くまで空");
  await A.c.tick(); await flush();
  assert.equal(B.g.headline && B.g.headline.word, A.g.headline.word, "二人に同じ見出し");
  assert.equal(B.g.headline.n, A.g.headline.n);
  assert.equal(A.g.headlineOut, null, "送れたら保留は消える");
});

test("部屋：host が見出しを放つと host は2倍。相手（guest）の画面の点・見出しも同じに替わる", async () => {
  const { A, B } = pair("m-hl-2");
  await A.c.tick(); await flush();
  const w = A.g.headline.word, n0 = A.g.headline.n;
  const ids = setHand(A.g, A.g.me, w);
  const r = await A.c.release(ids);
  assert.equal(r.ok, true);
  assert.equal(r.pts, K.scoreOf(D, T, w).pts * H.mult);
  assert.equal(A.g.me.score, r.pts);
  assert.equal(B.g.cpu.score, r.pts, "相手の画面の点も倍");
  assert.ok(B.g.used.has(w));
  assert.equal(B.g.headline, null, "guest は放たれたあと、次が届くまで空");
  assert.equal(A.g.headline.n, n0 + 1, "host は次を決める");
  await A.c.tick(); await flush();
  assert.equal(B.g.headline.word, A.g.headline.word);
  assert.notEqual(B.g.headline.word, w);
});

test("部屋：guest が見出しを放つと guest が2倍。host の見出しも次へ替わる", async () => {
  const { A, B } = pair("m-hl-3");
  await A.c.tick(); await flush();
  const w = B.g.headline.word;
  const r = await B.c.release(setHand(B.g, B.g.me, w));
  assert.equal(r.ok, true);
  assert.equal(r.pts, K.scoreOf(D, T, w).pts * H.mult);
  assert.equal(A.g.cpu.score, r.pts, "host の画面の相手の点も倍");
  assert.notEqual(A.g.headline.word, w, "host の見出しが次へ");
  await A.c.tick(); await flush();
  assert.equal(B.g.headline.word, A.g.headline.word);
});

test("部屋：見出しを同時に放つと先に入れた方だけ。負けた方は点も見出しも動かさない", async () => {
  const { A, B } = pair("m-hl-4");
  await A.c.tick(); await flush();
  const w = A.g.headline.word;
  const ia = setHand(A.g, A.g.me, w), ib = setHand(B.g, B.g.me, w);
  const [ra, rb] = await Promise.all([A.c.release(ia), B.c.release(ib)]);
  assert.equal(ra.ok, true);
  assert.equal(rb.ok, false);
  assert.equal(B.g.me.score, 0);
  assert.equal(A.g.me.score, K.scoreOf(D, T, w).pts * H.mult);
});

test("部屋：120秒で host が次へ替え、guest にも届く。送れなかった見出しは次の tick で送り直す", async () => {
  const { A, B, clock } = pair("m-hl-5");
  await A.c.tick(); await flush();
  const n0 = A.g.headline.n;
  clock.t += H.sec;
  await A.c.tick(); await flush();
  assert.equal(A.g.headline.n, n0 + 1);
  assert.equal(B.g.headline.n, n0 + 1, "guest も替わる");
  // 送れない通信：保留が残り、つながれば送る
  A.g.headlineOut = { n: 99, w: "日本人" };
  A.g.headline = { word: "日本人", n: 99, at: clock.t };
  await A.c.sendHeadline();
  assert.equal(A.g.headlineOut, null, "送れたら消える");
  assert.equal(B.g.headline.n, 99);
});

test("部屋：行の形が合わないもの（番号・語）は捨てる。古い番号は受けない", () => {
  const { A, B } = pair("m-hl-6");
  assert.equal(B.g.remoteHeadline(0, "日本人"), true);
  assert.equal(B.g.remoteHeadline(0, "学生"), false, "同じ番号は二度受けない");
  assert.equal(B.g.remoteHeadline(-1, "学生"), false);
  assert.equal(B.g.remoteHeadline(1, 5), false);
  assert.equal(A.g.remoteHeadline(5, "日本人"), false, "host は受けない");
  const ok = (p) => B.c.onRow({ match_id: "m-hl-6", player: "host", kind: "event", key: "host-hx-" + Math.random(), payload: p });
  assert.equal(ok({ type: "headline", n: 3, w: "x".repeat(40) }), false);
  assert.equal(ok({ type: "headline", n: "a", w: "日本人" }), false);
  assert.equal(ok({ type: "headline", n: 4, w: "日本人" }), true);
  assert.equal(B.g.headline.n, 4);
  // guest からの見出しは host が受けない
  const bad = A.c.onRow({ match_id: "m-hl-6", player: "guest", kind: "event", key: "guest-gx-1", payload: { type: "headline", n: 50, w: "日本人" } });
  assert.equal(bad, false);
  assert.notEqual(A.g.headline.n, 50);
});

test("部屋：ping に今の見出しを添える（行が落ちても guest が追いつく）", async () => {
  const { A, B, clock } = pair("m-hl-7");
  // 見出しの行を送らずに、ping だけを届ける
  A.g.headlineOut = null;
  assert.equal(B.g.headline, null);
  await A.c.ping();
  assert.equal(B.g.headline && B.g.headline.word, A.g.headline.word);
  void clock;
});

test("出ている見出しが放てなくなったら（数＋助数詞は一度きり）、次の tick で替わる", () => {
  const g = mk(9, "solo");
  g.headline = { word: "三十日", n: 7, at: g.now() };
  g.used.add("二十日"); // 日 はもう使った
  assert.equal(g.isUsed("三十日"), true);
  assert.equal(g.tickHeadline(), true);
  assert.notEqual(g.headline.word, "三十日");
  assert.equal(g.headline.n, 1, "次の番号（はじめの見出しが 0）");
});

test("部屋：見出しの行の返事だけ落ちても、送り直しで保留が消え、毎 tick 送り続けない", async () => {
  const clock = { t: 5000 }, now = () => clock.t;
  const claims = K.memoryClaims({ now });
  let hl = 0, dropFirst = true;
  const ins = claims.insert.bind(claims);
  claims.insert = async (row) => {
    const isHl = row.kind === "event" && row.payload && row.payload.type === "headline";
    if (isHl) hl++;
    const r = await ins(row);
    if (isHl && dropFirst) { dropFirst = false; return { ok: false, error: "時間切れ" }; } // 表には入ったが返事が落ちた
    return r;
  };
  const g = K.createGame(D, T, { now, match: { id: "m-hl-9", role: "host", startAt: clock.t }, startStock: true, headline: true });
  const c = K.createMatchClient(g, claims, { nonce: "hx" });
  for (let i = 0; i < 6; i++) { await c.tick(); await flush(); }
  assert.equal(g.headlineOut, null, "保留が消える");
  assert.ok(hl <= 2, `見出しの行は多くて2回（${hl}）`);
});

// KJ-161：見出しの候補から、日付・数の語を外す（作者 2026-11-29 10:11）。放つのは今まで通りできる
test("KJ-161 外す語：数＋助数詞と、数の字・日月年時分週だけの語（十一日・二十日・十円・五月・三年）。ふつうの語は外さない", () => {
  for (const w of ["十一日", "二十日", "十円", "五月", "三年", "三十一日", "一時", "百円"]) assert.equal(K.headlineSkipped(T, w), true, w);
  for (const w of ["一人前", "一年生", "一日中", "下水道", "大学生"]) assert.equal(K.headlineSkipped(T, w), false, w);
});

test("KJ-161 見出しの候補（N5・N4・全部の段）に、日付・数の語が1つも無い。外したあとも候補は残る", () => {
  for (const [lv, t] of [["N5", T], ["N4", T4]]) {
    const g = mk(1, "normal", lv);
    const tiers = g.headlineCandidates();
    for (const [i, tier] of tiers.entries()) {
      assert.ok(tier.length > 0 || i < 3, `${lv} 段${i}：候補がある（最後の段は空でない）`);
      for (const w of tier) assert.equal(K.headlineSkipped(t, w.w), false, `${lv}：${w.w} は候補にしない`);
    }
    assert.ok(tiers[3].length >= 30, `${lv}：外したあとの候補（${tiers[3].length}）`);
  }
});

test("KJ-161 見出しに出ない語でも、放つのは今まで通り（点は普通・倍にならない）", () => {
  const g = mk(5, "solo");
  const w = "十一日";
  assert.ok(g.headline.word !== w);
  assert.equal(g.scoreFor(w).pts, K.scoreOf(D, T, w).pts);
});

test("KJ-161 見出しは何度替えても日付・数の語にならない（20試合×10回）", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const g = mk(seed, "solo", seed % 2 ? "N5" : "N4");
    const t = seed % 2 ? T : T4;
    for (let i = 0; i < 10; i++) { assert.ok(g.headline); assert.equal(K.headlineSkipped(t, g.headline.word), false, g.headline.word); g.nextHeadline(); }
  }
});

test("KJ-161 逃げ道：手がかりの条件で選べないとき（段0〜2が空）も、条件をゆるめた段から日付・数の語でない語が選ばれる", () => {
  for (const [lv, t] of [["N5", T], ["N4", T4]]) {
    for (const empty of [[0], [0, 1], [0, 1, 2]]) {
      const g = mk(2, "normal", lv);
      const real = g.headlineCandidates();
      g.headlineCandidates = () => real.map((a, i) => (empty.includes(i) ? [] : a));
      assert.ok(g.nextHeadline(), `${lv}：選べる`);
      assert.equal(g.headlineTier, empty.length, `${lv}：段${empty.length}まで下がる`);
      assert.equal(K.headlineSkipped(t, g.headline.word), false, g.headline.word);
    }
  }
});
