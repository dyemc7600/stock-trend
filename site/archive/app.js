import { KINDS, findUrls, parseUrl, textWithoutUrls, cleanItem, tiktokEmbed } from "./parse.js";

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/* ---------- 저장소 (IndexedDB) ---------- */
const db = await new Promise((ok, no) => {
  const r = indexedDB.open("moadum", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("items", { keyPath: "key" });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
}).catch(() => null);
const tx = (mode, work) => new Promise((ok, no) => {
  if (!db) return no(new Error("no db"));
  const t = db.transaction("items", mode), r = work(t.objectStore("items"));
  t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error);
});
const channel = "BroadcastChannel" in window ? new BroadcastChannel("moadum") : null;
async function put(...list) {
  try {
    await tx("readwrite", s => { for (const x of list) s.put(x); });
    channel?.postMessage(1);
    return true;
  } catch { toast("저장하지 못했습니다. 기기의 저장 공간을 확인해 주세요."); return false; }
}
const pref = { get: k => { try { return localStorage.getItem("moadum." + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem("moadum." + k, v); } catch {} } };

const items = new Map();
async function load() {
  const all = db ? await tx("readonly", s => s.getAll()) : [];
  items.clear();
  for (const x of all) items.set(x.key, x);
}

/* ---------- 목록 ---------- */
const view = { kind: "", folder: "", fav: false, q: "", sort: pref.get("sort") || "new" };
const day = t => new Date(t).toLocaleDateString("ko-KR", { month: "long", day: "numeric", ...(new Date(t).getFullYear() !== new Date().getFullYear() && { year: "numeric" }) });
const nameOf = x => x.title || x.memo.split("\n")[0].trim() || (p => p.kind === "blog" || p.kind === "link" ? p.url.replace(/^https?:\/\/(www\.)?/, "") : `${day(x.at)}에 저장한 ${KINDS[p.kind]}`)(parseUrl(x.url));

function cover(x, p, big) {
  const box = el("span", "cover " + p.kind);
  if (!big) box.append(el("span", "plate", nameOf(x)));
  const srcs = [x.thumb, ...(p.thumbs || [])].filter(Boolean);
  if (srcs.length) {
    const img = el("img"); img.alt = ""; img.loading = big ? "eager" : "lazy"; img.referrerPolicy = "no-referrer";
    const next = () => {
      if (srcs.length) return void (img.src = srcs.shift());
      img.remove();
      // 틱톡 등의 사진 주소는 며칠 뒤 만료된다. 한 번만 새로 받는다.
      if (x.thumb && !x.thumb.startsWith("data:")) fetchMeta(x, true);
    };
    img.onerror = next;
    // 유튜브는 없는 크기를 달라고 하면 120px 회색 그림을 준다
    img.onload = () => { if (img.src.includes("i.ytimg.com") && img.naturalWidth <= 120) next(); };
    next(); box.append(img);
  }
  return box;
}

function render() {
  const all = [...items.values()].map(x => ({ x, p: parseUrl(x.url) })).filter(o => o.p);
  const folders = [...new Set(all.map(o => o.x.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
  if (view.folder && !folders.includes(view.folder)) view.folder = "";
  const words = view.q.toLowerCase().split(/\s+/).filter(Boolean);
  const base = all.filter(({ x, p }) => (!view.folder || x.folder === view.folder) && (!view.fav || x.fav) &&
    words.every(w => [x.title, x.memo, x.folder, x.author, x.url, p.site, KINDS[p.kind]].join(" ").toLowerCase().includes(w)));
  const count = {}, exists = new Set(all.map(o => o.p.kind));
  for (const o of base) count[o.p.kind] = (count[o.p.kind] || 0) + 1;
  if (view.kind && !exists.has(view.kind)) view.kind = "";

  const chip = (k, label, n) => { const b = el("button", "", label); b.append(el("span", "", n)); b.dataset.k = k; b.setAttribute("aria-pressed", view.kind === k); return b; };
  const focused = document.activeElement?.dataset?.k;
  $("kinds").replaceChildren(chip("", "전체", base.length), ...Object.keys(KINDS).filter(k => exists.has(k)).map(k => chip(k, KINDS[k], count[k] || 0)));
  if (focused != null) $("kinds").querySelector(`[data-k="${focused}"]`)?.focus();
  $("kinds").hidden = $("tools").hidden = !all.length;

  const opt = (v, t) => { const o = el("option", "", t); o.value = v; return o; };
  $("folder").replaceChildren(opt("", "모든 폴더"), ...folders.map(f => opt(f, f))); $("folder").value = view.folder;
  $("folders").replaceChildren(...folders.map(f => opt(f, f)));
  $("fav").setAttribute("aria-pressed", view.fav); $("sort").value = view.sort;

  const list = base.filter(o => !view.kind || o.p.kind === view.kind);
  list.sort((a, b) => view.sort === "title" ? nameOf(a.x).localeCompare(nameOf(b.x), "ko") : (view.sort === "old" ? 1 : -1) * (a.x.at - b.x.at));
  $("grid").replaceChildren(...list.map(({ x, p }) => {
    const b = el("button", "card"), c = cover(x, p); b.dataset.key = x.key;
    c.append(el("span", "kind", KINDS[p.kind])); if (x.fav) c.append(el("span", "star", "즐겨찾기"));
    b.append(c, el("span", "name", nameOf(x)), el("span", "meta", [x.folder, x.author || p.site, day(x.at)].filter(Boolean).join(" · ")));
    return b;
  }));
  const e = $("empty"); e.hidden = list.length > 0;
  if (!list.length) e.replaceChildren(...(all.length
    ? [el("h2", "", "맞는 항목이 없습니다"), el("p", "", "검색어나 필터를 바꿔 보세요.")]
    : [el("h2", "", "첫 링크를 저장해 보세요"), el("p", "", "쇼츠, 릴스, 틱톡, 블로그 주소를 복사한 뒤 아래 붙여넣기를 누르세요. 여러 개를 한꺼번에 붙여넣어도 됩니다.")]));
  $("ask").hidden = pref.get("lookup") != null || !all.some(needsLookup);
}
const needsLookup = ({ x, p }) => !x.title && !["shorts", "youtube", "tiktok"].includes(p.kind);

/* ---------- 제목과 사진 가져오기 ---------- */
const tried = new Set();
async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), referrerPolicy: "no-referrer", credentials: "omit" });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
async function fetchMeta(x, again) {
  const tag = x.key + (again ? "!" : ""); if (tried.has(tag)) return; tried.add(tag);
  const p = parseUrl(x.url), q = encodeURIComponent(p.url), got = {};
  try {
    if (p.kind === "shorts" || p.kind === "youtube" && p.embed) {
      const j = await getJson(`https://www.youtube.com/oembed?format=json&url=${q}`);
      Object.assign(got, { title: j.title, author: j.author_name });
    } else if (p.kind === "tiktok") {
      const j = await getJson(`https://www.tiktok.com/oembed?url=${q}`);
      Object.assign(got, { title: j.title, author: j.author_name, thumb: j.thumbnail_url, videoId: String(j.embed_product_id || String(j.html).match(/data-video-id="(\d+)"/)?.[1] || "") });
    } else if (pref.get("lookup") === "on") {
      // 네이버 블로그의 PC 주소는 빈 틀만 있어서 모바일 주소로 물어본다
      const target = encodeURIComponent(p.url.replace("//blog.naver.com/", "//m.blog.naver.com/"));
      const { data: d = {} } = await getJson(`https://api.microlink.io/?url=${target}`);
      if (!/^(instagram|login\b.*|로그인.*)$/i.test((d.title || "").trim())) Object.assign(got, { title: d.title, author: d.publisher, thumb: d.image?.url });
    } else return;
  } catch { return; } // 제목을 못 가져와도 링크는 이미 저장돼 있다
  const now = items.get(x.key); if (!now) return; // 그사이 지웠을 수 있다
  const own = now.thumb.startsWith("data:");
  const clean = cleanItem({ ...now, title: now.title || got.title, author: got.author || now.author, thumb: own ? now.thumb : got.thumb || now.thumb, videoId: got.videoId || now.videoId });
  Object.assign(now, clean);
  await put(now); render();
  if (open === now && document.activeElement !== $("dTitle")) $("dTitle").value = now.title;
}
async function fetchMissing() { for (const x of [...items.values()]) if (!x.title) await fetchMeta(x); }

/* ---------- 저장 ---------- */
async function saveText(text, title = "") {
  const found = findUrls(text);
  if (!found.length) { toast("링크를 찾지 못했습니다. 주소를 복사했는지 확인해 주세요."); return null; }
  title = title || (found.length === 1 ? textWithoutUrls(text) : "");
  if (found.length === 1 && title === text.trim()) title = ""; // https:// 없이 주소만 붙여넣은 경우
  const fresh = found.filter(p => !items.has(p.key)).map((p, i) => cleanItem({ url: p.url, title, at: Date.now() - i, folder: view.folder }));
  if (!fresh.length) { const old = items.get(found[0].key); toast("이미 저장한 링크입니다.", "보기", () => show(old)); return old; }
  if (!await put(...fresh)) return null;
  for (const x of fresh) items.set(x.key, x);
  Object.assign(view, { kind: "", fav: false, q: "" }); $("q").value = ""; render(); scrollTo(0, 0);
  const dup = found.length - fresh.length;
  toast((fresh.length > 1 ? `링크 ${fresh.length}개를 저장했습니다.` : `${KINDS[found.find(p => p.key === fresh[0].key).kind]} 링크를 저장했습니다.`) + (dup ? ` ${dup}개는 이미 있습니다.` : ""),
    fresh.length === 1 ? "폴더, 메모" : "", () => show(fresh[0], false));
  navigator.storage?.persist?.();
  (async () => { for (const x of fresh) await fetchMeta(x); })();
  return fresh[0];
}
const syncButton = () => $("save").textContent = $("link").value.trim() ? "저장" : "붙여넣기";
$("link").oninput = syncButton;
$("add").onsubmit = async e => {
  e.preventDefault();
  let t = $("link").value.trim();
  if (!t) {
    try { t = await navigator.clipboard.readText(); }
    catch { $("link").focus(); return toast("입력 칸을 길게 눌러 링크를 붙여넣어 주세요."); }
  }
  if (await saveText(t)) { $("link").value = ""; syncButton(); }
};
document.addEventListener("paste", e => {
  const t = e.clipboardData?.getData("text") || "", field = e.target.closest?.("input,textarea");
  // 입력 칸은 줄바꿈을 지우므로 여러 줄을 붙여넣으면 바로 저장한다
  if (document.querySelector("dialog[open]") || field && !(field.id === "link" && findUrls(t).length > 1)) return;
  e.preventDefault(); saveText(t);
});

/* ---------- 창 열고 닫기: 휴대폰 뒤로 가기로도 닫힌다 ---------- */
function openDialog(d) { if (d.open) return; d.showModal(); d.scrollTop = 0; history.pushState({ dialog: 1 }, ""); }
const closeDialog = () => history.state?.dialog ? history.back() : shut();
function shut() { for (const d of document.querySelectorAll("dialog[open]")) d.close(); $("stage").replaceChildren(); open = null; render(); }
addEventListener("popstate", shut);
for (const d of document.querySelectorAll("dialog")) {
  d.addEventListener("cancel", e => { if (e.target !== d) return; e.preventDefault(); closeDialog(); });
  d.addEventListener("click", e => { if (e.target === d && e.offsetY < 0 || e.target.closest("[data-close]")) closeDialog(); });
}

/* ---------- 자세히 ---------- */
let open = null;
function show(x, play = true) {
  open = x; const p = parseUrl(x.url), stage = $("stage");
  $("dHead").textContent = KINDS[p.kind]; $("dOpen").href = p.url;
  $("dTitle").value = x.title; $("dFolder").value = x.folder; $("dMemo").value = x.memo;
  $("dFav").setAttribute("aria-pressed", x.fav);
  const embed = p.embed || (p.kind === "tiktok" && x.videoId ? tiktokEmbed(x.videoId) : "");
  stage.className = "stage" + (p.kind === "youtube" ? " wide" : ""); stage.replaceChildren();
  if (play && embed && navigator.onLine) {
    const f = el("iframe"); f.title = nameOf(x); f.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture"; f.allowFullscreen = true;
    f.referrerPolicy = "strict-origin-when-cross-origin"; f.src = embed; stage.append(f);
  } else { const img = cover(x, p, true).querySelector("img"); if (img) stage.append(img); }
  openDialog($("detail"));
}
$("grid").onclick = e => { const b = e.target.closest(".card"); if (b) show(items.get(b.dataset.key)); };
for (const [id, k] of [["dTitle", "title"], ["dFolder", "folder"], ["dMemo", "memo"]])
  $(id).oninput = () => { if (open) { open[k] = k === "memo" ? $(id).value : $(id).value.trim(); put(open); } };
$("dFav").onclick = () => { open.fav = !open.fav; $("dFav").setAttribute("aria-pressed", open.fav); put(open); };
$("dShare").onclick = async () => {
  const d = { title: nameOf(open), url: open.url };
  try { if (navigator.share) await navigator.share(d); else { await navigator.clipboard.writeText(d.url); toast("주소를 복사했습니다."); } }
  catch (e) { if (e.name !== "AbortError") toast("공유하지 못했습니다."); }
};
$("dDel").onclick = async () => {
  const x = open;
  try { await tx("readwrite", s => s.delete(x.key)); } catch { return toast("삭제하지 못했습니다."); }
  items.delete(x.key); channel?.postMessage(1); closeDialog();
  toast("삭제했습니다.", "되돌리기", async () => { if (await put(x)) { items.set(x.key, x); render(); } });
};
$("dThumb").onchange = async e => {
  const file = e.target.files[0], x = open; e.target.value = ""; if (!file) return;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 480 / bmp.width, 854 / bmp.height), c = el("canvas");
    c.width = Math.max(1, bmp.width * k); c.height = Math.max(1, bmp.height * k); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    x.thumb = c.toDataURL("image/jpeg", .8);
    if (await put(x)) toast("표지 사진을 바꿨습니다.");
  } catch { toast("이 사진은 열 수 없습니다. 다른 사진을 골라 주세요."); }
};

/* ---------- 거르기 ---------- */
$("kinds").onclick = e => { const b = e.target.closest("button"); if (b) { view.kind = b.dataset.k; render(); } };
$("q").oninput = () => { view.q = $("q").value; render(); };
$("folder").onchange = () => { view.folder = $("folder").value; render(); };
$("fav").onclick = () => { view.fav = !view.fav; render(); };
$("sort").onchange = () => { view.sort = $("sort").value; pref.set("sort", view.sort); render(); };

/* ---------- 설정 ---------- */
function setLookup(on) { pref.set("lookup", on ? "on" : "off"); $("lookup").checked = on; render(); if (on) { tried.clear(); fetchMissing(); } }
$("askYes").onclick = () => setLookup(true); $("askNo").onclick = () => setLookup(false);
$("lookup").checked = pref.get("lookup") === "on"; $("lookup").onchange = () => setLookup($("lookup").checked);
$("openSettings").onclick = () => openDialog($("settings"));
let installer = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installer = e; $("install").hidden = false; });
$("install").onclick = () => { installer?.prompt(); installer = null; $("install").hidden = true; };
$("export").onclick = () => {
  const a = el("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: "moadum", version: 1, items: [...items.values()] })], { type: "application/json" }));
  const d = new Date(), z = n => String(n).padStart(2, "0");
  a.download = `모아둠-백업-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
$("import").onchange = async e => {
  const file = e.target.files[0]; e.target.value = ""; if (!file) return;
  let list; try { list = JSON.parse(await file.text()).items; } catch {}
  if (!Array.isArray(list)) return toast("모아둠 백업 파일이 아닙니다.");
  // 이미 있는 항목은 이 기기의 것을 그대로 둔다
  const fresh = [...new Map(list.map(cleanItem).filter(x => x && !items.has(x.key)).map(x => [x.key, x])).values()];
  if (fresh.length && !await put(...fresh)) return;
  for (const x of fresh) items.set(x.key, x);
  render(); toast(fresh.length ? `${fresh.length}개를 불러왔습니다.` : "새로 불러올 항목이 없습니다.");
};

/* ---------- 알림 ---------- */
let toastTimer;
function toast(text, action = "", run) {
  const t = $("toast"), b = t.querySelector("button");
  t.querySelector("span").textContent = text; b.hidden = !action; b.textContent = action;
  b.onclick = () => { t.classList.remove("on"); run(); };
  // 열린 창 위에도 보이도록 창 안으로 옮긴다
  (document.querySelector("dialog[open]") || document.body).append(t);
  t.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), action ? 7000 : 4000);
}
for (const d of document.querySelectorAll("dialog")) d.addEventListener("close", () => document.body.append($("toast")));

/* ---------- 시작 ---------- */
await load(); render();
if (!db) toast("이 브라우저에서는 저장할 수 없습니다. 시크릿 모드라면 일반 창에서 열어 주세요.");
channel && (channel.onmessage = async () => { if (!open) { await load(); render(); } });
// 공유 메뉴에서 들어온 링크. 새로 고침해도 다시 저장되지 않게 주소창에서 지운다.
const inbox = new URLSearchParams(location.search);
if (["url", "text", "title"].some(k => inbox.get(k))) {
  history.replaceState(null, "", location.pathname);
  const text = [inbox.get("url"), inbox.get("text"), inbox.get("title")].find(t => findUrls(t).length) || "";
  await saveText(text, textWithoutUrls(inbox.get("text")) || textWithoutUrls(inbox.get("title")));
}
navigator.serviceWorker?.register("sw.js").catch(() => {});
