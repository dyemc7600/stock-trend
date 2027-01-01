// 화면과 무관한 계산. test_study.mjs가 검사한다.
export const GAPS = [0, 1, 3, 7, 15, 30];   // 암기 카드 단계별 다음 복습까지의 날수

export const dayOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (day, n) => { const [y, m, d] = day.split("-").map(Number); return dayOf(new Date(y, m - 1, d + n)); };
export const daysTo = (day, today) => { const u = s => Date.UTC(...s.split("-").map((v, i) => i === 1 ? v - 1 : +v)); return Math.round((u(day) - u(today)) / 864e5); };

export function shuffle(list, rnd = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// 보기 순서. 0번이 정답이다. 모두 숫자로 시작하면 시험지처럼 작은 수부터 놓는다.
export function choiceOrder(choices, rnd = Math.random) {
  const ids = choices.map((_, i) => i);
  const nums = choices.map(c => /^[\d,.]+(%|배|개|매|일|년|m|km|kg|lx|W|kW|MPa|mm|㎡|kN·m|㎥\/h|차| TEU|개월)?( 이상| 이하)?$/.test(c) ? parseFloat(c.replace(/,/g, "")) : NaN);
  return nums.some(Number.isNaN) ? shuffle(ids, rnd) : ids.sort((a, b) => nums[a] - nums[b]);
}
// 한 문제의 기록. w는 오답 노트에서 빠지기까지 남은 연속 정답 수.
export function mark(rec, ok) {
  const r = { n: 0, ok: 0, w: 0, ...rec };
  return { ...r, n: r.n + 1, ok: r.ok + (ok ? 1 : 0), last: ok ? 1 : 0, w: ok ? Math.max(0, r.w - 1) : 2 };
}
export function cardNext(rec, knew, today) {
  const box = knew ? Math.min((rec?.box ?? 0) + 1, GAPS.length - 1) : 0;
  return { box, due: addDays(today, GAPS[box]) };
}
// 모의고사 문제 뽑기. 결과는 과목별 문제 id 목록.
export function drawMock(mock, subjects, rnd = Math.random) {
  return mock.papers.map(p => Object.entries(p.from).flatMap(([sid, n]) =>
    shuffle(subjects.find(s => s.id === sid).q.map((_, i) => `${sid}-${i}`), rnd).slice(0, n)));
}
// papers: [[맞음 여부...], ...]. 과목 40점 이상, 평균 60점 이상이면 합격.
export function grade(papers) {
  const scores = papers.map(p => Math.round(p.filter(Boolean).length / p.length * 1000) / 10);
  const avg = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length * 10) / 10;
  return { scores, avg, fail: scores.some(s => s < 40), pass: avg >= 60 && scores.every(s => s >= 40) };
}
// 저장본이나 백업을 읽을 때 모양이 맞는 것만 남긴다.
const obj = v => v && typeof v === "object" && !Array.isArray(v) ? v : {};
const num = v => Number.isFinite(v) && v >= 0 ? v : 0;
export function cleanExam(raw) {
  const r = obj(raw), day = /^\d{4}-\d\d-\d\d$/;
  const q = {}, c = {}, read = {};
  for (const [k, v] of Object.entries(obj(r.q))) if (/^[a-z]+-\w+$/.test(k)) q[k] = { n: num(v?.n), ok: num(v?.ok), w: num(v?.w), last: v?.last ? 1 : 0, ...(v?.star ? { star: 1 } : {}) };
  for (const [k, v] of Object.entries(obj(r.c))) if (/^[a-z]+-\d+$/.test(k) && day.test(v?.due)) c[k] = { box: Math.min(num(v.box), GAPS.length - 1), due: v.due };
  for (const [k, v] of Object.entries(obj(r.r))) if (v && /^[a-z]+-\d+$/.test(k)) read[k] = 1;
  const hist = (Array.isArray(r.hist) ? r.hist : []).filter(h => day.test(h?.day) && Array.isArray(h.scores)).map(h => ({ day: h.day, name: String(h.name), avg: num(h.avg), pass: !!h.pass, scores: h.scores.map(num) })).slice(-30);
  const mine = (Array.isArray(r.mine) ? r.mine : []).filter(m => typeof m?.id === "string" && /^\w+$/.test(m.id) && typeof m.q === "string" && Array.isArray(m.a) && m.a.length > 1 && m.a.length < 7).map(m => ({ id: m.id, sid: String(m.sid), q: m.q, a: m.a.map(String), e: String(m.e ?? "") }));
  return { q, c, r: read, hist, mine, ...(day.test(r.date) ? { date: r.date } : {}) };
}
