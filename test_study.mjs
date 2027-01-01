// 실행: node --test test_study.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { addDays, daysTo, choiceOrder, mark, cardNext, drawMock, grade, cleanExam } from "./site/study/logic.js";
import logistics from "./site/study/data-logistics.js";
import realtor from "./site/study/data-realtor.js";
import architect from "./site/study/data-architect.js";
import cl from "./site/study/concepts-logistics.js";
import cr from "./site/study/concepts-realtor.js";
import ca from "./site/study/concepts-architect.js";

test("문제 자료의 모양", () => {
  for (const [x, n] of [[logistics, 5], [realtor, 5], [architect, 4]]) {
    const seen = new Set();
    for (const s of x.subjects) {
      for (const [q, a, e] of s.q) {
        assert.equal(a.length, n, q); assert.equal(new Set(a).size, n, q);
        assert.ok(e.length > 10, q); assert.ok(!seen.has(q), q); seen.add(q);
      }
      for (const c of s.c) assert.ok(c.length === 2 && c[0] && c[1], s.name);
    }
    for (const m of x.mocks) for (const d of drawMock(m, x.subjects)) { assert.equal(d.length, 10); assert.equal(new Set(d).size, 10); }
  }
});
test("모든 문제에 짝이 되는 개념이 하나씩 있다", () => {
  for (const [x, con] of [[logistics, cl], [realtor, cr], [architect, ca]]) {
    assert.deepEqual(Object.keys(con), x.subjects.map(s => s.id));
    for (const s of x.subjects) {
      for (const c of con[s.id]) assert.ok(c.t && c.d.length > 30 && c.p.length > 1 && c.q.length, s.name + c.t);
      assert.deepEqual(con[s.id].flatMap(c => c.q).sort((a, b) => a - b), s.q.map((_, i) => i), s.name);
    }
  }
});
test("보기 순서", () => {
  assert.deepEqual(choiceOrder(["80%", "20%", "75%"]), [1, 2, 0]);
  assert.deepEqual(choiceOrder(["1,100개", "90개"]), [1, 0]);
  assert.deepEqual(choiceOrder(["가", "나", "다"]).sort(), [0, 1, 2]);
});
test("오답은 두 번 연속 맞혀야 빠진다", () => {
  let r = mark(undefined, true); assert.equal(r.w, 0);
  r = mark(r, false); assert.equal(r.w, 2);
  r = mark(r, true); assert.equal(r.w, 1);
  r = mark(r, false); assert.equal(r.w, 2);
  r = mark(mark(r, true), true); assert.equal(r.w, 0); assert.equal(r.n, 6);
  assert.equal(mark({ star: 1 }, true).star, 1);
});
test("카드 복습일과 날짜", () => {
  assert.equal(addDays("2027-02-27", 3), "2027-03-02");
  assert.equal(daysTo("2027-02-12", "2027-01-01"), 42);
  assert.deepEqual(cardNext(undefined, true, "2027-01-01"), { box: 1, due: "2027-01-02" });
  assert.deepEqual(cardNext({ box: 5 }, true, "2027-01-01"), { box: 5, due: "2027-01-31" });
  assert.deepEqual(cardNext({ box: 4 }, false, "2027-01-01"), { box: 0, due: "2027-01-01" });
});
test("과락과 합격", () => {
  const p = n => Array.from({ length: 10 }, (_, i) => i < n);
  assert.equal(grade([p(4), p(8)]).pass, true);
  const g = grade([p(3), p(10)]); assert.equal(g.fail, true); assert.equal(g.pass, false);
  assert.equal(grade([p(5), p(6)]).pass, false);
});
test("깨진 백업은 걸러 낸다", () => {
  const c = cleanExam({ q: { "lm-1": { n: "x", w: 1 }, "<b>": {} }, c: { "lm-0": { due: "bad" } }, hist: [null, { day: "2027-01-01", scores: [1] }], mine: [{ id: '"><img', q: "a", a: ["1", "2"] }, null], date: 3 });
  assert.deepEqual(Object.keys(c.q), ["lm-1"]); assert.equal(c.q["lm-1"].n, 0);
  assert.deepEqual([Object.keys(c.c).length, c.hist.length, c.mine.length, c.date], [0, 1, 0, undefined]);
  assert.deepEqual(cleanExam(null), { q: {}, c: {}, r: {}, hist: [], mine: [] });
});
