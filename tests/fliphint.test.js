// KJ-155：Flip の待ち時間 5 秒・同音のヒント（段2）が「一覧で光らせる字」を持つ
const test = require("node:test");
const assert = require("node:assert/strict");
const { D, newGame, setHand, hintNow } = require("./helpers");

test("KJ-155 Flip の待ち時間は 5 秒（割ると同じ）。直後は反転できず、5 秒で戻る。割る・巡り・同音は変えない", () => {
  assert.equal(D.rules.cooldown_sec.invert, 5);
  assert.equal(D.rules.cooldown_sec.invert, D.rules.cooldown_sec.split);
  assert.equal(D.rules.cooldown_sec.cycle, 1);
  assert.equal(D.rules.cooldown_sec.homophone, 20);
  const g = newGame(1, "weak", "N5");
  let [id] = setHand(g, g.me, "上");
  assert.ok(g.invert(g.me, [id]).ok);
  [id] = setHand(g, g.me, "上");
  g.clock.t += 4.9;
  assert.equal(g.invert(g.me, [id]).why, "待ち時間", "4.9 秒後はまだ反転できない");
  g.clock.t += 0.2;
  assert.ok(g.invert(g.me, [id]).ok, "5 秒たつと反転できる");
});

test("KJ-155 ヒント段2が同音のとき、狙いの字（pick）と一覧を開く札の字（from）を持つ。語は持ち出さない形のまま", () => {
  const g = newGame(1, "weak", "N4");
  setHand(g, g.me, "借十");
  hintNow(g);
  const h = g.hintActive();
  assert.equal(h.tier, 2);
  assert.equal(h.op, "同音");
  assert.equal(h.from, "借");
  assert.equal(h.pick, "代", "借を 代 に（借りる・代わる の訓「か」）");
  assert.equal(h.word, "十代");
});

test("KJ-155 同音以外の段2（巡り・反転・割る）と段1・段3 には pick が無い", () => {
  for (const [hand, op] of [["日年", "巡り"], ["日男", "反転"], ["日分", "割る"]]) {
    const g = newGame(1, "weak", "N5");
    setHand(g, g.me, hand);
    hintNow(g);
    const h = g.hintActive();
    assert.equal(h.op, op);
    assert.equal(h.pick, null, hand);
  }
  const g1 = newGame(1, "weak", "N5");
  setHand(g1, g1.me, "国書");
  hintNow(g1);
  assert.equal(g1.hintActive().tier, 1);
  assert.ok(!g1.hintActive().pick);
});

test("KJ-155 同音のヒントの pick は、その札の同音の一覧（T.HOMO）に実際に出る字", () => {
  const { T } = require("./helpers");
  const g = newGame(1, "weak", "N5");
  setHand(g, g.me, "日国");
  hintNow(g);
  const h = g.hintActive();
  assert.equal(h.op, "同音");
  const chars = (T.HOMO.get(h.from) || []).flatMap((x) => x.chars);
  assert.ok(chars.includes(h.pick), `${h.from} の一覧に ${h.pick} がある`);
});
