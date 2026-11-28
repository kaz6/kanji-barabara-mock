// 合言葉の部屋の再戦と何勝何敗（KJ-141）：K.createRematch・K.tallyNew／tallyAdd／tallyLine・ログの頭の「この相手と ○戦目」。
// つなぎは偽物（K.memoryClaims）。本物の Supabase には出さない。表・列は増やさない（'event' 行だけ）
const test = require("node:test");
const assert = require("node:assert/strict");
const { K, D, T } = require("./helpers");

const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
// 終わった部屋の二人。go が届いたら starts に { next, createdAt } を残す
function duo(opts = {}) {
  const claims = opts.claims || K.memoryClaims({ now: () => 7000 });
  const starts = { host: [], guest: [] }, changes = { host: 0, guest: 0 };
  const mk = (role) => K.createRematch(claims, { matchId: "m-aaaaaaaaaaaaaaaa", role, rand: K.seededRand(role === "host" ? 7 : 8), timeoutSec: 0.2,
    onGo: (x) => starts[role].push(x), onChange: () => { changes[role]++; } });
  return { claims, starts, changes, A: mk("host"), B: mk("guest") };
}
const events = (claims, type) => claims.rows().filter((r) => r.kind === "event" && r.payload.type === type);

test("KJ-141 二人とも「もう一度」を押したら、作った側が go を1つ入れ、二人で同じ次の match_id から始まる", async () => {
  const { claims, starts, A, B } = duo();
  await A.again(); await settle();
  assert.equal(A.pressed, true);
  assert.deepEqual(starts, { host: [], guest: [] }, "片方だけでは始まらない");
  assert.equal(events(claims, "go").length, 0);
  await B.again(); await settle();
  const go = events(claims, "go");
  assert.equal(go.length, 1, "go は1つ");
  assert.deepEqual([go[0].key, go[0].player], ["host-go", "host"]);
  assert.match(go[0].payload.next, /^m-[0-9a-z]{16}$/);
  assert.notEqual(go[0].payload.next, "m-aaaaaaaaaaaaaaaa", "次の試合は別の match_id（場の列も手札も新しくなる）");
  assert.equal(starts.host.length, 1); assert.equal(starts.guest.length, 1);
  assert.equal(starts.host[0].next, go[0].payload.next);
  assert.equal(starts.guest[0].next, go[0].payload.next);
  assert.equal(starts.host[0].createdAt, 7000, "始まりの時刻は go 行の created_at（二人で同じ）");
  assert.equal(starts.guest[0].createdAt, 7000);
  assert.deepEqual(claims.rows().map((r) => r.kind).sort(), ["event", "event", "event"], "again×2＋go。表に新しい kind は無い");
});

test("KJ-141 入る側が先に押しても、作った側が押した時点で始まる（押す順は問わない）", async () => {
  const { claims, starts, A, B } = duo();
  await B.again(); await settle();
  assert.equal(A.oppAgain, true, "相手が押したことが届く");
  assert.equal(starts.host.length + starts.guest.length, 0);
  await A.again(); await settle();
  assert.equal(events(claims, "go").length, 1);
  assert.equal(starts.host.length, 1); assert.equal(starts.guest.length, 1);
});

test("KJ-141 片方だけ押したあいだは待つ。同じ側が何度押しても again は1つ・二重に始まらない", async () => {
  const { claims, starts, A, B } = duo();
  await A.again(); await A.again(); await A.again(); await settle();
  assert.equal(events(claims, "again").length, 1);
  await B.again(); await B.again(); await settle();
  assert.equal(events(claims, "again").length, 2);
  assert.equal(events(claims, "go").length, 1);
  assert.equal(starts.host.length, 1); assert.equal(starts.guest.length, 1, "始まるのは1回");
});

test("KJ-141 相手が抜けたら知らせる。抜けたあとに押しても始まらず、押した again も入れない", async () => {
  const { claims, starts, changes, A, B } = duo();
  await B.leave(); await settle();
  assert.equal(A.oppLeft, true);
  assert.ok(changes.host >= 1, "画面へ知らせる");
  await A.again(); await settle();
  assert.equal(A.pressed, true);
  assert.equal(events(claims, "again").length, 0, "抜けた相手には again を入れない");
  assert.equal(events(claims, "go").length, 0);
  assert.deepEqual(starts, { host: [], guest: [] });
});

test("KJ-141 試合の途中で抜けた行（type leave）も、あとから作った再戦の受け付けが読む（入り直した側の取りこぼし）", async () => {
  const claims = K.memoryClaims({ now: () => 7000 });
  await claims.insert({ match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "guest-x-leave", player: "guest", payload: { type: "leave" } });
  const A = K.createRematch(claims, { matchId: "m-aaaaaaaaaaaaaaaa", role: "host" });
  // memoryClaims は後から subscribe した側へ昔の行を配らないので、画面の LINK がするのと同じに、読み直した行を渡す
  const r = await claims.select("m-aaaaaaaaaaaaaaaa", "event");
  for (const row of r.rows) A.onRow(row);
  assert.equal(A.oppLeft, true);
});

test("KJ-141 先に届いた again は取りこぼさない（相手が先に押していて、あとから受け付けを作る）", async () => {
  const claims = K.memoryClaims({ now: () => 7000 });
  const starts = [];
  const B = K.createRematch(claims, { matchId: "m-aaaaaaaaaaaaaaaa", role: "guest", onGo: (x) => starts.push(x) });
  await B.again(); await settle();
  const r = await claims.select("m-aaaaaaaaaaaaaaaa", "event");
  const A = K.createRematch(claims, { matchId: "m-aaaaaaaaaaaaaaaa", role: "host", onGo: (x) => starts.push(x) });
  for (const row of r.rows) A.onRow(row); // 届いていた again を渡す
  assert.equal(A.oppAgain, true);
  await A.again(); await settle();
  assert.equal(events(claims, "go").length, 1);
  assert.equal(starts.length, 2);
});

test("KJ-141 送れなかった again は、間をあけて送り直せる（つながらないあいだは進まず、つながれば進む）", async () => {
  let t = 100;
  const claims = K.memoryClaims({ now: () => t });
  const starts = [];
  const mk = (role) => K.createRematch(claims, { matchId: "m-aaaaaaaaaaaaaaaa", role, now: () => t, timeoutSec: 0.2, onGo: (x) => starts.push(role) });
  const A = mk("host"), B = mk("guest");
  claims.setDown(true);
  await A.again(); await settle();
  assert.equal(events(claims, "again").length, 0);
  claims.setDown(false);
  await A.pump(false); await settle();
  assert.equal(events(claims, "again").length, 0, "送り直しは REMATCH_RETRY_SEC あけてから");
  t += 3;
  await A.pump(false); await settle();
  assert.equal(events(claims, "again").length, 1);
  await B.again(); await settle();
  assert.equal(events(claims, "go").length, 1);
  assert.deepEqual(starts.sort(), ["guest", "host"]);
});

test("KJ-141 壊れた行・別の部屋の行・自分の役の again・知らない type は無視して落ちない", async () => {
  const { claims, starts, A } = duo();
  for (const bad of [null, 3, {}, { match_id: "m-bbbbbbbbbbbbbbbb", kind: "event", key: "guest-again", player: "guest", payload: { type: "again" } },
    { match_id: "m-aaaaaaaaaaaaaaaa", kind: "word", key: "学生", player: "guest", payload: {} },
    { match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "x", player: "guest", payload: [] },
    { match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "x", player: "nobody", payload: { type: "again" } },
    { match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "x", player: "guest", payload: { type: "ふしぎ" } }]) {
    assert.equal(A.onRow(bad), false);
  }
  assert.equal(A.oppAgain, false);
  // 入る側が、作っていない側の go（next が壊れている）では始まらない
  const B = K.createRematch(claims, { matchId: "m-aaaaaaaaaaaaaaaa", role: "guest", onGo: (x) => starts.guest.push(x) });
  await B.again(); await settle();
  assert.equal(B.onRow({ match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "host-go", player: "host", payload: { type: "go", next: "あ" }, created_at: 1 }), false);
  assert.equal(B.onRow({ match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "x", player: "guest", payload: { type: "go", next: "m-cccccccccccccccc" }, created_at: 1 }), false, "go は作った側の行だけ");
  assert.equal(starts.guest.length, 0);
});

test("KJ-141 stop したあとは何も起きない（部屋を出た）", async () => {
  const { claims, starts, A, B } = duo();
  A.stop();
  await A.again(); await B.again(); await settle();
  assert.equal(events(claims, "go").length, 0, "止めた側は again を入れない・go を作らない");
  assert.equal(starts.host.length, 0);
});

test("KJ-141 何勝何敗：数える・文の形（引き分けが無ければ分は出さない）・English", () => {
  let t = K.tallyNew();
  assert.deepEqual(t, { w: 0, l: 0, d: 0 });
  const ja = { pre: "この相手と ", w: "勝", l: "敗", d: "分", sep: "" }, en = { pre: "vs this player: ", w: "W", l: "L", d: "D", sep: " " };
  assert.equal(K.tallyLine(t, ja), "この相手と 0勝0敗");
  t = K.tallyAdd(t, "win"); t = K.tallyAdd(t, "win"); t = K.tallyAdd(t, "lose");
  assert.equal(K.tallyLine(t, ja), "この相手と 2勝1敗");
  assert.equal(K.tallyLine(K.tallyAdd(t, "draw"), ja), "この相手と 2勝1敗1分");
  assert.equal(K.tallyLine(K.tallyAdd(t, "draw"), en), "vs this player: 2W 1L 1D");
  assert.deepEqual(t, { w: 2, l: 1, d: 0 }, "もとの値は変えない");
  assert.equal(K.tallyLine(null, ja), "");
});

test("KJ-141 ログの頭に「この相手と ○戦目」（合言葉の部屋だけ。round が無ければ出さない）", () => {
  const mk = (match) => K.createGame(D, T, { now: () => 100, date: () => new Date(2026, 10, 28, 12, 0, 0), match });
  const head = (g) => g.logText().split("\n").slice(0, 3).join("\n");
  assert.match(head(mk({ id: "m-test-1", role: "host", startAt: 100, round: 2 })), /# この相手と 2戦目/);
  assert.match(head(mk({ id: "m-test-1", role: "host", startAt: 100, round: 1 })), /# この相手と 1戦目/);
  assert.doesNotMatch(mk({ id: "m-test-1", role: "host", startAt: 100 }).logText(), /この相手と/);
  assert.doesNotMatch(K.createGame(D, T, { now: () => 100, opponent: "weak" }).logText(), /この相手と/, "CPU 戦には出ない");
  assert.doesNotMatch(mk({ id: "m-test-1", role: "host", startAt: 100, round: 0 }).logText(), /この相手と/);
  assert.doesNotMatch(mk({ id: "m-test-1", role: "host", startAt: 100, round: 1.5 }).logText(), /この相手と/);
});

// ---------- KJ-158：待っているあいだの ping・黙って閉じた相手に気づく ----------
// 時計は差し替える（t は秒）。pingSec 8・goneSec 25 は試合中と同じ（K.MATCH_PING_SEC・K.MATCH_GONE_SEC）
function clocked(opts = {}) {
  const clock = { t: 1000 };
  const now = () => clock.t;
  const claims = K.memoryClaims({ now: () => 7000 });
  const starts = { host: [], guest: [] }, changes = { host: 0, guest: 0 };
  const mk = (role) => K.createRematch(claims, { matchId: "m-aaaaaaaaaaaaaaaa", role, rand: K.seededRand(role === "host" ? 7 : 8), timeoutSec: 0.2, now,
    onGo: (x) => starts[role].push(x), onChange: () => { changes[role]++; }, ...(opts[role] || {}) });
  return { clock, claims, starts, changes, A: mk("host"), B: mk("guest") };
}

test("KJ-158 数は試合中と同じ（ping 8秒・抜けた扱い 25秒）", () => {
  assert.equal(K.MATCH_PING_SEC, 8);
  assert.equal(K.MATCH_GONE_SEC, 25);
});

test("KJ-158 待っているあいだも ping を8秒ごとに送る（同じ秒の中では二度送らない・行は 'event' の type ping だけ）", async () => {
  const { clock, claims, A } = clocked();
  await A.pump(false); await settle();
  assert.equal(events(claims, "ping").length, 0, "始めてすぐは送らない");
  clock.t += 7.9; await A.pump(false); await settle();
  assert.equal(events(claims, "ping").length, 0);
  clock.t += 0.2; await A.pump(false); await A.pump(false); await settle();
  assert.equal(events(claims, "ping").length, 1, "8秒たったら1つ");
  clock.t += 8; await A.pump(false); await settle();
  const pings = events(claims, "ping");
  assert.equal(pings.length, 2);
  assert.equal(new Set(pings.map((r) => r.key)).size, 2, "行の key は毎回ちがう");
  assert.ok(pings.every((r) => r.player === "host" && r.kind === "event"));
});

test("KJ-158 相手の行が25秒届かなければ「相手が抜けた」と同じ扱い。届けば戻る", async () => {
  const { clock, changes, claims, A } = clocked();
  assert.equal(A.oppGone(), false);
  clock.t += 25; await A.pump(false);
  assert.equal(A.oppGone(), false, "25秒ちょうどはまだ（試合中の決まりと同じ：25秒を超えたら）");
  clock.t += 0.5; await A.pump(false);
  assert.equal(A.oppGone(), true);
  assert.equal(changes.host, 1, "画面へ知らせる（一度だけ）");
  await A.pump(false); assert.equal(changes.host, 1);
  claims.insert({ match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "guest-x-rp0", player: "guest", payload: { type: "ping" } });
  await settle();
  assert.equal(A.oppGone(), false, "ping が届けば戻る");
});

test("KJ-158 相手の ping が来ているあいだは抜けた扱いにならない", async () => {
  const { clock, A, B } = clocked();
  for (let i = 0; i < 6; i++) { clock.t += 10; await A.pump(false); await B.pump(false); await settle(); }
  assert.equal(A.oppGone(), false); assert.equal(B.oppGone(), false);
});

test("KJ-158 片方がもう一度を押して黙って閉じた→もう片方が押しても、25秒たっていれば始まらず again も入れない", async () => {
  const { clock, claims, starts, A, B } = clocked();
  await A.again(); await settle(); // 作った側が押して、そのまま閉じた（以後 pump も ping も無い）
  clock.t += 26; await B.pump(false);
  assert.equal(B.oppGone(), true);
  await B.again(); await settle();
  assert.equal(events(claims, "go").length, 0, "go は入らない");
  assert.equal(events(claims, "again").filter((r) => r.player === "guest").length, 0, "again も入れない");
  assert.deepEqual(starts, { host: [], guest: [] });
});

test("KJ-158 抜けた行のあとに go が来ても始めない（ping の途絶えだけでは捨てない）", async () => {
  const goRow = { match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "host-go", player: "host", payload: { type: "go", next: "m-bbbbbbbbbbbbbbbb" }, created_at: 7000 };
  { // 抜けた行のあと
    const { claims, starts, A, B } = clocked();
    await B.again(); await settle();
    claims.insert({ match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "host-leave2", player: "host", payload: { type: "leave" } }); await settle();
    assert.equal(B.oppLeft, true);
    assert.equal(B.onRow(goRow), false);
    assert.deepEqual(starts.guest, []);
  }
  { // ping が25秒途絶えていても、作った側の go が届けば始める（作った側だけ始まって入る側が取り残されないように）
    const { clock, starts, B } = clocked();
    await B.again(); await settle();
    clock.t += 30; await B.pump(false);
    assert.equal(B.oppGone(), true);
    assert.equal(B.onRow(goRow), true, "go は始める");
    assert.equal(starts.guest.length, 1);
  }
  { // 生きていれば今まで通り始まる
    const { starts, B } = clocked();
    await B.again(); await settle();
    assert.equal(B.onRow(goRow), true);
    assert.equal(starts.guest.length, 1);
  }
});

test("KJ-158 作った側も、相手が抜けた扱いなら go を入れない", async () => {
  const { clock, claims, A } = clocked();
  await A.again(); await settle();
  clock.t += 30; await A.pump(false);
  claims.insert({ match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "guest-again", player: "guest", payload: { type: "again" } }); await settle();
  // again の行は相手の行＝戻ってきたので go を入れてよい
  assert.equal(A.oppGone(), false);
  const B2 = clocked();
  await B2.A.again(); await settle();
  B2.clock.t += 30; await B2.A.pump(false);
  B2.A.oppAgain = true; await B2.A.pump(true); await settle();
  assert.equal(events(B2.claims, "go").length, 0, "抜けた扱いのあいだは go を入れない");
});

test("KJ-158 ページを閉じるときに送る行（leaveRow）は、leave の行と同じ形（key・player・payload）", () => {
  const { A, B } = clocked();
  assert.deepEqual(A.leaveRow(), { match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "host-leave2", player: "host", payload: { type: "leave" } });
  assert.equal(B.leaveRow().key, "guest-leave2");
});

test("KJ-158 試合中のつなぎの leaveRow も leave と同じ key・形（keepalive で送る用）", async () => {
  const claims = K.memoryClaims({ now: () => 7000 });
  const g = K.createGame(D, T, { now: () => 5000, date: () => new Date(2026, 10, 22, 21, 0, 0), match: { id: "m-aaaaaaaaaaaaaaaa", role: "host", startAt: 5000 }, headline: false });
  const c = K.createMatchClient(g, claims, { nonce: "hx" });
  assert.deepEqual(c.leaveRow(), { match_id: "m-aaaaaaaaaaaaaaaa", kind: "event", key: "host-hx-leave", player: "host", payload: { type: "leave" } });
});
