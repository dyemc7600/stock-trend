import logistics from "./data-logistics.js";
import realtor from "./data-realtor.js";
import architect from "./data-architect.js";
import cLogistics from "./concepts-logistics.js";
import cRealtor from "./concepts-realtor.js";
import cArchitect from "./concepts-architect.js";
import { dayOf, daysTo, shuffle, choiceOrder, mark, cardNext, drawMock, grade, cleanExam } from "./logic.js";

const EXAMS = { logistics, realtor, architect };
const CONCEPTS = { logistics: cLogistics, realtor: cRealtor, architect: cArchitect };
const KEY = "jagyeok-1";
const VIEWS = { "": "문제", learn: "개념", cards: "카드", wrong: "오답", mine: "내 문제" };
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const top = $("#top"), main = $("#main");

// ---------- 저장 ----------
let store = {}, saveFailed = false;
function load() {
  let raw = {};
  try { raw = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* 비었거나 읽을 수 없음 */ }
  store = { exam: EXAMS[raw.exam] ? raw.exam : "logistics", s: {}, run: raw.run || {}, draft: raw.draft || {} };
  for (const k in EXAMS) store.s[k] = cleanExam(raw.s?.[k]);
  for (const k in store.run) if (!EXAMS[k] || !store.run[k]?.items?.every?.(it => it.id.startsWith("mine-") ? store.s[k].mine.some(m => `mine-${m.id}` === it.id) : EXAMS[k].subjects.some(s => it.id.startsWith(s.id + "-") && s.q[it.id.split("-")[1]]))) delete store.run[k];
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(store)); saveFailed = false; }
  catch { if (!saveFailed) say("이 브라우저에 기록을 저장하지 못했습니다."); saveFailed = true; }
}
let sayT;
function say(t) { $("#say").textContent = t; clearTimeout(sayT); sayT = setTimeout(() => $("#say").textContent = "", 2600); }

// ---------- 지금 보는 시험 ----------
let ex, E, S, view, spot = [];
function findQ(id) {
  const [sid, i] = id.split("-");
  if (sid === "mine") { const m = S.mine.find(m => m.id === i); return m && { id, sid: m.sid, q: m.q, a: m.a, e: m.e }; }
  const q = E.subjects.find(s => s.id === sid)?.q[i];
  return q && { id, sid, q: q[0], a: q[1], e: q[2] };
}
const subj = sid => E.subjects.find(s => s.id === sid);
const idsOf = sid => [...(subj(sid)?.q.map((_, i) => `${sid}-${i}`) ?? []), ...S.mine.filter(m => m.sid === sid).map(m => `mine-${m.id}`)];
const allIds = () => E.subjects.flatMap(s => idsOf(s.id));
const stat = sid => { const ids = idsOf(sid), seen = ids.filter(i => S.q[i]?.n); return { all: ids.length, seen: seen.length, acc: pct(seen.filter(i => S.q[i].last).length, seen.length) }; };
const wrongIds = () => allIds().filter(i => S.q[i]?.w > 0);
const starIds = () => allIds().filter(i => S.q[i]?.star);
const dueCards = sid => E.subjects.filter(s => !sid || s.id === sid).flatMap(s => s.c.map((_, i) => `${s.id}-${i}`)).filter(id => !S.c[id] || S.c[id].due <= dayOf());

// 문제와 짝이 되는 개념의 주소. 직접 추가한 문제에는 없다.
function conceptOf(id) {
  const [sid, i] = id.split("-"), n = CONCEPTS[ex][sid]?.findIndex(c => c.q.includes(+i)) ?? -1;
  return n < 0 ? "" : `<p><a class="more" href="#${ex}-learn-${sid}-${n}">개념 보기: ${CONCEPTS[ex][sid][n].t}</a></p>`;
}
const readN = sid => CONCEPTS[ex][sid].filter((_, i) => S.r[`${sid}-${i}`]).length;
const go = v => { const h = "#" + ex + (v ? "-" + v : ""); if (location.hash === h) render(); else location.hash = h; };
function route() {
  const [e, v = "", ...rest] = location.hash.slice(1).split("-");
  ex = EXAMS[e] ? e : store.exam; E = EXAMS[ex]; S = store.s[ex];
  spot = rest;
  view = v in VIEWS || v === "quiz" ? v : "";
  if (view === "quiz" && !store.run[ex]) view = "";
  if (store.exam !== ex) { store.exam = ex; save(); }
  document.body.dataset.exam = ex;
  $("meta[name=theme-color]").content = getComputedStyle(top).backgroundColor;
  render(); scrollTo(0, 0);
  if (view === "learn" && spot[1]) document.getElementById(`c-${spot[1]}`)?.scrollIntoView();
}

// ---------- 화면 ----------
function render() {
  clearInterval(tick);
  const nav = `<nav aria-label="시험 선택">${Object.entries(EXAMS).map(([k, x]) => `<a href="#${k}"${k === ex ? ' aria-current="true"' : ""}>${x.name}</a>`).join("")}</nav>`;
  if (view === "quiz") { top.innerHTML = nav; return quiz(); }
  const d = daysTo(S.date || E.date, dayOf());
  const subs = E.subjects.filter(s => s.part !== "참고");
  const hero = view ? "" : `<div class="hero"><div><h1>${E.name}</h1><p>${E.format}</p><p class="dday">${d > 0 ? "D-" + d : d === 0 ? "D-day" : "D+" + -d}</p><p>${S.date ? "내가 정한 시험일" : E.dateNote}<br>${(S.date || E.date).replace(/-/g, ".")} <a href="#${ex}-mine" style="color:inherit">시험일 바꾸기</a></p></div>
    <div><h3>과목별 정답률</h3><div class="chart"><div class="cut" aria-hidden="true"><span style="left:40%">과락 40</span><span style="left:60%">합격 60</span></div>${subs.map(s => { const t = stat(s.id); return `<div class="bar"><span>${s.name}</span><div class="track"><i style="width:${t.acc}%"></i></div><b>${t.seen ? t.acc + "%" : "–"}</b></div>`; }).join("")}</div></div></div>`;
  top.innerHTML = nav + hero + `<nav class="tabs" aria-label="공부 방법">${Object.entries(VIEWS).map(([k, n]) => `<a href="#${ex}${k ? "-" + k : ""}"${k === view ? ' aria-current="page"' : ""}>${n}${k === "wrong" && wrongIds().length ? " " + wrongIds().length : ""}</a>`).join("")}</nav>`;
  ({ "": home, learn, cards, wrong, mine })[view]();
}

function home() {
  const run = store.run[ex];
  main.innerHTML = `${run && !run.done ? `<section><h2>풀던 문제가 있습니다</h2><div class="row"><span class="grow">${esc(run.title)}, ${run.a.filter(a => a != null).length}/${run.items.length}문항</span><button class="main" data-do="resume">이어서 풀기</button><button data-do="drop">그만두기</button></div></section>` : ""}
  <section><div class="row"><h2 class="grow">과목별로 풀기</h2><button class="main" data-do="mix">전 과목 섞어 20문항</button></div><div class="list">${E.subjects.map(s => { const t = stat(s.id); return `<div><div class="grow"><h3>${s.part ? s.part + " " : ""}${s.name}</h3><small>${t.seen}/${t.all}문항 풀이${s.note ? `<br>${s.note}` : ""}</small></div><button data-do="sub" data-sid="${s.id}">${t.seen && t.seen < t.all ? "이어서 풀기" : t.seen ? "다시 풀기" : "풀기"}</button></div>`; }).join("")}</div></section>
  <section><h2>모의고사</h2><p class="soft">실제 시험보다 짧은 축소판입니다. 문항당 시간은 실제 시험에 맞췄고, 과목별 40점 이상과 평균 60점 이상이면 합격입니다.</p><div class="cards">${E.mocks.map((m, i) => { const n = m.papers.length * 10; return `<div><div><h3>${m.name} 모의고사</h3><small>${n}문항, ${Math.round(n * m.perQ / 60)}분</small></div><button class="main" data-do="mock" data-i="${i}">시작하기</button></div>`; }).join("")}</div>
  ${S.hist.length ? `<div class="list">${S.hist.slice(-5).reverse().map(h => `<div><span class="grow">${h.day.replace(/-/g, ".")} ${esc(h.name)}</span><span>평균 ${h.avg}점</span><em class="${h.pass ? "good" : "bad"}">${h.pass ? "합격" : "불합격"}</em></div>`).join("")}</div>` : ""}</section>
  <section><p class="soft">문제와 해설은 시험 범위에 맞춰 새로 만든 연습용이며 기출문제가 아닙니다. 법령은 바뀔 수 있으니 시험 전에 <a href="https://www.law.go.kr" style="color:inherit">국가법령정보센터</a>에서, 일정과 출제기준은 <a href="https://www.q-net.or.kr" style="color:inherit">큐넷</a>에서 확인하세요.</p></section>`;
}

function learn() {
  const sid = CONCEPTS[ex][spot[0]] ? spot[0] : "", run = store.run[ex];
  const back = run && !run.done ? `<div class="row"><span class="grow soft">풀던 문제: ${esc(run.title)}</span><button class="main" data-do="resume">문제로 돌아가기</button></div>` : "";
  if (!sid) {
    main.innerHTML = `<section>${back}<h2>과목별 개념 설명</h2><p class="soft">먼저 읽고 관련 문제로 확인해 보세요.</p><div class="list">${E.subjects.map(s => { const all = CONCEPTS[ex][s.id].length, n = readN(s.id); return `<div><div class="grow"><h3>${s.part ? s.part + " " : ""}${s.name}</h3><small>${n}/${all}개 읽음</small></div><a class="btn" href="#${ex}-learn-${s.id}">${n && n < all ? "이어 읽기" : "읽기"}</a></div>`; }).join("")}</div></section>`;
    return;
  }
  const list = CONCEPTS[ex][sid], k = E.subjects.findIndex(s => s.id === sid), nextS = E.subjects[k + 1];
  main.innerHTML = `<section class="quiz">${back}<div class="row"><a class="btn" href="#${ex}-learn">과목 목록</a><span class="soft" id="readn">${readN(sid)}/${list.length}개 읽음</span></div><h2>${subj(sid).name}</h2>
  <ol class="toc">${list.map((c, i) => `<li><a href="#${ex}-learn-${sid}-${i}">${esc(c.t)}</a></li>`).join("")}</ol>
  ${list.map((c, i) => `<article id="c-${i}"><h3>${esc(c.t)}</h3><p>${esc(c.d)}</p><ul>${c.p.map(x => `<li>${esc(x)}</li>`).join("")}</ul>${c.x ? `<p class="why"><b>예시</b><span>${esc(c.x)}</span></p>` : ""}${c.k ? `<p class="why"><b>헷갈리기 쉬운 점</b><span>${esc(c.k)}</span></p>` : ""}
  <div class="row"><button data-do="read" data-id="${sid}-${i}" aria-pressed="${!!S.r[`${sid}-${i}`]}">${S.r[`${sid}-${i}`] ? "✓ 읽음" : "읽음으로 표시"}</button><button class="main" data-do="drill" data-sid="${sid}" data-i="${i}">관련 문제 ${c.q.length}개 풀기</button></div></article>`).join("")}
  ${nextS ? `<a class="btn" href="#${ex}-learn-${nextS.id}">다음 과목: ${nextS.name}</a>` : ""}</section>`;
}

let deck = null;
function cards() {
  if (deck && deck.ex === ex && deck.ids.length) {
    const id = deck.ids[0], [sid, i] = id.split("-"), c = subj(sid).c[i];
    main.innerHTML = `<section class="quiz"><div class="row"><span class="soft grow">${subj(sid).name}, 남은 카드 ${deck.ids.length}장</span><button data-do="deckend">그만하기</button></div>
    <button class="flip${deck.open ? " back" : ""}" data-do="flip">${esc(c[deck.open ? 1 : 0])}</button>
    ${deck.open ? `<div class="row"><button class="grow" data-do="again">다시 볼래요</button><button class="grow main" data-do="knew">외웠어요</button></div>` : `<p class="soft">뜻을 떠올려 본 뒤 카드를 누르세요.</p>`}</section>`;
    return;
  }
  deck = null;
  const due = dueCards().length;
  main.innerHTML = `<section><div class="row"><div class="grow"><h2>오늘 볼 카드 ${due}장</h2><p class="soft">외운 카드는 1일, 3일, 7일, 15일, 30일 뒤에 다시 나옵니다.</p></div>${due ? `<button class="main" data-do="deck">전체 시작</button>` : ""}</div>
  <div class="list">${E.subjects.map(s => { const n = dueCards(s.id).length; return `<div><h3 class="grow">${s.name}</h3><small>오늘 ${n} / 전체 ${s.c.length}</small><button data-do="deck" data-sid="${s.id}"${n ? "" : " disabled"}>보기</button></div>`; }).join("")}</div></section>
  <section><h2>요약으로 훑어보기</h2><div>${E.subjects.map(s => `<details><summary>${s.name}</summary>${s.c.map(c => `<p><b>${esc(c[0])}</b><br>${esc(c[1])}</p>`).join("")}</details>`).join("")}</div></section>`;
}

const qList = ids => `<div class="list">${ids.map(id => { const q = findQ(id); return `<details style="display:block"><summary>${esc(q.q)}</summary><p class="soft">${esc(subj(q.sid)?.name ?? "내 문제")}</p><p><b>정답: ${esc(q.a[0])}</b></p><p>${esc(q.e)}</p>${conceptOf(id)}</details>`; }).join("")}</div>`;
function wrong() {
  const w = wrongIds(), st = starIds();
  main.innerHTML = `<section><div class="row"><div class="grow"><h2>틀린 문제 ${w.length}개</h2><p class="soft">${w.length ? "두 번 연속 맞히면 목록에서 빠집니다." : "틀린 문제가 생기면 여기에 모입니다."}</p></div>${w.length ? `<button class="main" data-do="wrongs">오답 다시 풀기</button>` : ""}</div>${w.length ? qList(w) : ""}</section>
  <section><div class="row"><div class="grow"><h2>별표한 문제 ${st.length}개</h2>${st.length ? "" : `<p class="soft">문제를 풀다가 별표를 누르면 여기에 모입니다.</p>`}</div>${st.length ? `<button data-do="stars">별표 문제 풀기</button>` : ""}</div>${st.length ? qList(st) : ""}</section>`;
}

function mine() {
  const d = store.draft;
  main.innerHTML = `<section><h2>내 문제 추가</h2><p class="soft">교재나 기출에서 옮겨 적으면 해당 과목 연습에 함께 나옵니다.</p>
  <form id="add" style="display:grid;gap:14px"><label>과목<select id="m-sid">${E.subjects.map(s => `<option value="${s.id}"${d.sid === s.id ? " selected" : ""}>${s.name}</option>`).join("")}</select></label>
  <label>문제<textarea id="m-q" required>${esc(d.q || "")}</textarea></label>
  <label>보기<small>한 줄에 하나씩, 2~6개. 첫 줄에 정답을 쓰면 풀 때 섞어서 보여 줍니다.</small><textarea id="m-a" required>${esc(d.a || "")}</textarea></label>
  <label>해설<textarea id="m-e">${esc(d.e || "")}</textarea></label><div><button class="main">추가하기</button></div></form>
  ${S.mine.length ? `<div class="list">${S.mine.map(m => `<div><span class="grow">${esc(m.q)}<br><small>${esc(subj(m.sid)?.name ?? "")}</small></span><button data-do="del" data-id="${m.id}">삭제</button></div>`).join("")}</div>` : ""}</section>
  <section><h2>시험일</h2><div class="row"><input class="grow" style="flex:0 1 220px" type="date" id="date" aria-label="시험일" value="${S.date || E.date}"><button data-do="date">저장</button>${S.date ? `<button data-do="date0">예정일로 되돌리기</button>` : ""}</div></section>
  <section><h2>기록 옮기기</h2><p class="soft">기록은 이 브라우저에만 저장됩니다. 다른 기기로 옮기거나 브라우저 데이터를 지우기 전에 백업을 복사해 두세요. 세 시험의 기록이 모두 담깁니다.</p>
  <div class="row"><button data-do="copy">백업 복사</button></div><label>백업 붙여넣기<textarea id="bk"></textarea></label><div class="row"><button data-do="restore">불러오기</button><button data-do="reset">${E.name} 기록 지우기</button></div></section>`;
}

// ---------- 문제 풀이 ----------
let tick;
const order = id => ({ id, o: choiceOrder(findQ(id).a) });
function start(run) { store.run[ex] = { i: 0, a: run.items.map(() => null), ...run }; save(); go("quiz"); }
function practice(title, ids) { if (ids.length) start({ title, items: ids.map(order) }); }
function quiz() {
  const r = store.run[ex];
  if (r.done) return result(r);
  if (r.end) {
    if (Date.now() >= r.end) return submit();
    tick = setInterval(() => { if (Date.now() >= r.end) submit(); else clock(r); }, 500);
  }
  const it = r.items[r.i], q = findQ(it.id), picked = r.a[r.i], open = !r.end && picked != null, left = r.a.filter(a => a == null).length;
  main.innerHTML = `<section class="quiz"><div class="row"><span class="soft grow">${esc(r.end ? r.names[it.p] : subj(q.sid)?.name ?? "")}, ${r.i + 1} / ${r.items.length}</span><span class="timer" id="clock"></span><button data-do="star" aria-pressed="${!!S.q[q.id]?.star}">${S.q[q.id]?.star ? "★ 별표됨" : "☆ 별표"}</button></div>
  <h2 class="ask">${esc(q.q)}</h2>
  <div class="opts">${it.o.map((c, n) => { const cls = open ? c === 0 ? "right" : c === picked ? "wrong" : "" : c === picked ? "pick" : ""; return `<button data-do="pick" data-c="${c}" class="${cls}"${open ? " disabled" : ""}><span>${n + 1}</span><span>${esc(q.a[c])}</span><em>${cls === "right" ? "정답" : cls === "wrong" ? "내 답" : ""}</em></button>`; }).join("")}</div>
  ${open ? `<div class="why"><em class="${picked === 0 ? "good" : "bad"}">${picked === 0 ? "맞았습니다" : "틀렸습니다"}</em><p>${esc(q.e)}</p>${conceptOf(q.id)}</div>` : ""}
  <div class="row"><button data-do="prev"${r.i ? "" : " disabled"}>이전</button>${r.i < r.items.length - 1 ? `<button class="main grow" data-do="next"${r.end || open ? "" : " disabled"}>다음 문제</button>` : r.end ? "" : `<button class="main grow" data-do="finish"${left ? " disabled" : ""}>결과 보기</button>`}${r.end ? `<button data-do="submit">${r.sure ? `${left}문항이 비어 있습니다. 그래도 제출` : "제출하기"}</button>` : ""}</div>
  ${r.end ? `<div class="grid" aria-label="문항 이동">${r.items.map((_, i) => `<button data-do="jump" data-i="${i}" class="${i === r.i ? "now" : ""}${r.a[i] != null ? " done" : ""}" aria-label="${i + 1}번${r.a[i] != null ? " 답함" : ""}">${i + 1}</button>`).join("")}</div>` : ""}</section>`;
  if (r.end) clock(r);
}
function clock(r) { const s = Math.max(0, Math.ceil((r.end - Date.now()) / 1000)), el = $("#clock"); if (el) el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
function submit() {
  clearInterval(tick);
  const r = store.run[ex];
  if (r.done) return;
  r.items.forEach((it, i) => S.q[it.id] = mark(S.q[it.id], r.a[i] === 0));
  const g = grade(r.names.map((_, p) => r.items.flatMap((it, i) => it.p === p ? [r.a[i] === 0] : [])));
  r.done = g; S.hist = [...S.hist, { day: dayOf(), name: r.title, avg: g.avg, pass: g.pass, scores: g.scores }].slice(-30);
  save(); render(); scrollTo(0, 0);
}
function result(r) {
  const bad = r.items.filter((_, i) => r.a[i] !== 0).map(it => it.id), ok = r.items.length - bad.length;
  main.innerHTML = `<section class="quiz"><h2>${esc(r.title)} 결과</h2>${r.names ? `<p class="big">${r.done.avg}점</p><p><em class="${r.done.pass ? "good" : "bad"}">${r.done.pass ? "합격 기준을 넘었습니다." : r.done.fail ? "40점 미만 과목이 있어 불합격입니다." : "평균 60점에 미치지 못했습니다."}</em></p>
  <div class="list">${r.names.map((n, p) => `<div><span class="grow">${n}</span><em class="${r.done.scores[p] < 40 ? "bad" : ""}">${r.done.scores[p]}점${r.done.scores[p] < 40 ? " 과락" : ""}</em></div>`).join("")}</div>` : `<p class="big">${ok} / ${r.items.length}</p>`}
  <div class="row"><button class="main" data-do="close">마치기</button>${bad.length ? `<button data-do="retry">틀린 ${bad.length}문항 다시 풀기</button>` : ""}</div>
  ${bad.length ? `<h3>틀린 문제</h3>${qList(bad)}` : ""}</section>`;
}

// ---------- 동작 ----------
const armed = new WeakSet();   // 되돌릴 수 없는 버튼은 두 번 눌러야 한다
const twice = (b, text) => armed.has(b) || (armed.add(b), b.textContent = text, false);
const acts = {
  resume: () => go("quiz"), drop: b => { if (twice(b, "한 번 더 누르면 지웁니다")) { delete store.run[ex]; save(); render(); } },
  mix: () => practice("전 과목 섞어 풀기", shuffle(allIds().filter(i => subj(findQ(i).sid)?.part !== "참고")).slice(0, 20)),
  sub: b => { const ids = idsOf(b.dataset.sid), fresh = ids.filter(i => !S.q[i]?.n); practice(subj(b.dataset.sid).name, fresh.length ? fresh : shuffle(ids)); },
  wrongs: () => practice("오답 다시 풀기", shuffle(wrongIds())), stars: () => practice("별표 문제", shuffle(starIds())),
  mock: b => { const m = E.mocks[b.dataset.i], sets = drawMock(m, E.subjects); const items = sets.flatMap((ids, p) => ids.map(id => ({ ...order(id), p }))); start({ title: m.name + " 모의고사", names: m.papers.map(p => p.name), items, end: Date.now() + items.length * m.perQ * 1000 }); },
  pick: b => { const r = store.run[ex], c = +b.dataset.c, id = r.items[r.i].id; if (!r.end && r.a[r.i] != null) return; r.a[r.i] = c; if (!r.end) S.q[id] = mark(S.q[id], c === 0); r.sure = false; save(); quizAgain(); },
  prev: () => move(-1), next: () => move(1), jump: b => { store.run[ex].i = +b.dataset.i; save(); quizAgain(); },
  read: b => { const id = b.dataset.id; if (S.r[id]) delete S.r[id]; else S.r[id] = 1; save(); b.setAttribute("aria-pressed", !!S.r[id]); b.textContent = S.r[id] ? "✓ 읽음" : "읽음으로 표시"; const sid = id.split("-")[0]; $("#readn").textContent = `${readN(sid)}/${CONCEPTS[ex][sid].length}개 읽음`; },
  drill: b => { const { sid, i } = b.dataset, c = CONCEPTS[ex][sid][i]; practice(c.t, c.q.map(n => `${sid}-${n}`)); },
  submit: () => { const r = store.run[ex]; if (r.a.includes(null) && !r.sure) { r.sure = true; quizAgain(); } else submit(); },
  finish: () => { store.run[ex].done = true; save(); render(); },
  close: () => { delete store.run[ex]; save(); go(""); },
  retry: () => { const r = store.run[ex]; practice("틀린 문제 다시 풀기", r.items.filter((_, i) => r.a[i] !== 0).map(it => it.id)); },
  star: () => { const id = store.run[ex].items[store.run[ex].i].id, q = { n: 0, ok: 0, w: 0, last: 0, ...S.q[id] }; if (q.star) delete q.star; else q.star = 1; S.q[id] = q; save(); quizAgain(); },
  deck: b => { deck = { ex, ids: shuffle(dueCards(b.dataset.sid)), open: false }; render(); }, deckend: () => { deck = null; render(); },
  flip: () => { deck.open = !deck.open; render(); },
  again: () => card(false), knew: () => card(true),
  del: b => { if (!twice(b, "한 번 더 누르면 삭제")) return; const id = b.dataset.id; S.mine = S.mine.filter(m => m.id !== id); delete S.q["mine-" + id]; if (store.run[ex]?.items.some(i => i.id === "mine-" + id)) delete store.run[ex]; save(); render(); },
  date: () => { const v = $("#date").value; if (!v) return say("날짜를 골라 주세요."); S.date = v; save(); render(); say("시험일을 저장했습니다."); },
  date0: () => { delete S.date; save(); render(); },
  copy: async () => { const t = JSON.stringify({ app: KEY, s: store.s }); try { await navigator.clipboard.writeText(t); say("백업을 복사했습니다. 메모장 등에 붙여 두세요."); } catch { $("#bk").value = t; $("#bk").select(); say("아래 칸의 글을 직접 복사해 주세요."); } },
  restore: b => {
    let j; try { j = JSON.parse($("#bk").value); } catch { /* 아래에서 안내 */ }
    if (j?.app !== KEY || !j.s) return say("백업 내용이 올바르지 않습니다.");
    if (!twice(b, "지금 기록을 덮어씁니다. 한 번 더")) return;
    for (const k in EXAMS) store.s[k] = cleanExam(j.s[k]);
    store.run = {}; S = store.s[ex]; save(); render(); say("기록을 불러왔습니다.");
  },
  reset: b => { if (!twice(b, "내 문제까지 지웁니다. 한 번 더")) return; S = store.s[ex] = cleanExam({}); delete store.run[ex]; save(); render(); say("기록을 지웠습니다."); },
};
function quizAgain() { clearInterval(tick); quiz(); }
function move(n) { const r = store.run[ex]; r.i = Math.min(Math.max(r.i + n, 0), r.items.length - 1); save(); quizAgain(); scrollTo(0, 0); }
function card(knew) { const id = deck.ids.shift(); S.c[id] = cardNext(S.c[id], knew, dayOf()); if (!knew) deck.ids.push(id); deck.open = false; save(); render(); if (!deck) say("오늘 카드를 모두 봤습니다."); }

const STARTS = ["mix", "sub", "wrongs", "stars", "mock", "drill"];
document.addEventListener("click", e => {
  const b = e.target.closest("[data-do]"); if (!b || b.disabled) return;
  const r = store.run[ex];
  if (STARTS.includes(b.dataset.do) && r?.end && !r.done && !twice(b, "풀던 모의고사를 버리고 시작")) return;
  acts[b.dataset.do](b);
});
document.addEventListener("input", e => { if (e.target.closest("#add")) { store.draft = { sid: $("#m-sid").value, q: $("#m-q").value, a: $("#m-a").value, e: $("#m-e").value }; save(); } });
document.addEventListener("submit", e => {
  e.preventDefault();
  const a = $("#m-a").value.split("\n").map(s => s.trim()).filter(Boolean), q = $("#m-q").value.trim();
  if (!q || a.length < 2 || a.length > 6) return say("문제를 쓰고 보기를 한 줄에 하나씩 2~6개 적어 주세요.");
  S.mine.push({ id: Date.now().toString(36), sid: $("#m-sid").value, q, a, e: $("#m-e").value.trim() });
  store.draft = { sid: $("#m-sid").value }; save(); render(); say("문제를 추가했습니다.");
});
document.addEventListener("keydown", e => {
  if (view !== "quiz" || e.ctrlKey || e.metaKey || e.altKey || !store.run[ex] || store.run[ex].done) return;
  if (/^[1-6]$/.test(e.key)) main.querySelectorAll(".opts button")[e.key - 1]?.click();
  else if (e.key === "ArrowLeft") main.querySelector("[data-do=prev]").click();
  else if (e.key === "ArrowRight" || (e.key === "Enter" && e.target.tagName !== "BUTTON")) main.querySelector("[data-do=next],[data-do=finish]")?.click();
});
addEventListener("hashchange", route);
load(); route();
if ("serviceWorker" in navigator && /(^localhost|\.github\.io)$/.test(location.hostname)) navigator.serviceWorker.register("sw.js").catch(() => {});
