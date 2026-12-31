// 주소를 알아보고 정리하는 순수 함수들. 화면과 무관해서 test_archive.mjs로 검사한다.
export const KINDS = {
  shorts: "쇼츠", reels: "릴스", tiktok: "틱톡", youtube: "유튜브",
  insta: "인스타", blog: "블로그", link: "링크",
};
const TRACKING = /^(utm_\w+|fbclid|gclid|igsh|igshid|mibextid|_branch_match_id)$/i;
const BLOG_HOST = /(^|\.)(tistory\.com|brunch\.co\.kr|velog\.io|medium\.com|wordpress\.com|blogspot\.com|substack\.com|post\.naver\.com|blog\.me)$|^blog\./;
const isHost = (h, d) => h === d || h.endsWith("." + d);

/** 글 속의 주소를 모두 찾는다. 공유 문구에 섞여 있거나 https://가 빠져 있어도 된다. */
export function findUrls(text) {
  text = String(text || "");
  let found = text.match(/https?:\/\/[^\s<>"'`]+/gi) || [];
  if (!found.length)
    found = text.split(/\s+/).filter(w => /^([a-z0-9-]+\.)+[a-z]{2,}([/?#]\S*)?$/i.test(w)).map(w => "https://" + w);
  const seen = new Set(), out = [];
  for (let u of found) {
    u = u.replace(/[.,!?;:…)\]}」』”’]+$/u, m => m.startsWith(")") && u.includes("(") ? ")" : "");
    const p = parseUrl(u);
    if (p && !seen.has(p.key)) { seen.add(p.key); out.push(p); }
  }
  return out;
}

/** 공유 문구에서 주소를 뺀 나머지. 제목으로 쓴다. */
export const textWithoutUrls = t => String(t || "").replace(/https?:\/\/\S+/gi, " ").replace(/\s+/g, " ").trim();

/** 주소 → {url, key, kind, site, embed?, thumbs?}. http(s)가 아니면 null. */
export function parseUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".") || u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, "");
  const seg = u.pathname.split("/").filter(Boolean);

  if (isHost(host, "youtube.com") || host === "youtu.be" || host === "youtube-nocookie.com") {
    const short = seg[0] === "shorts";
    const id = ((host === "youtu.be" ? seg[0] : ["shorts", "embed", "live", "v"].includes(seg[0]) ? seg[1] : u.searchParams.get("v")) || "")
      .match(/^[\w-]{11}/)?.[0];
    if (id) return {
      url: short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
      key: "yt:" + id, kind: short ? "shorts" : "youtube", site: "YouTube",
      embed: `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0`,
      thumbs: [...(short ? ["oardefault"] : []), "hq720", "hqdefault"].map(n => `https://i.ytimg.com/vi/${id}/${n}.jpg`),
    };
    u.searchParams.delete("si");
    return plain(u, "youtube", "YouTube");
  }
  if (isHost(host, "instagram.com")) {
    // /reel/코드, /p/코드, /사용자/reel/코드
    const i = seg.findIndex(s => ["reel", "reels", "p", "tv"].includes(s));
    const code = seg[0] !== "share" && i >= 0 && i < 2 && /^[\w-]{5,}$/.test(seg[i + 1] || "") ? seg[i + 1] : "";
    if (code && seg[i + 1] !== "audio") {
      const type = seg[i] === "reels" ? "reel" : seg[i];
      return {
        url: `https://www.instagram.com/${type}/${code}/`, key: "ig:" + code,
        kind: type === "p" ? "insta" : "reels", site: "Instagram",
        embed: `https://www.instagram.com/${type}/${code}/embed/`,
      };
    }
    return plain(u, i >= 0 && seg[i].startsWith("reel") ? "reels" : "insta", "Instagram");
  }
  if (isHost(host, "tiktok.com")) {
    const id = u.pathname.match(/\/(?:video|v|photo)\/(\d{8,})/)?.[1];
    u.search = ""; u.hash = "";
    const p = plain(u, "tiktok", "TikTok");
    return id ? { ...p, key: "tt:" + id, embed: tiktokEmbed(id) } : p;
  }
  if (host === "blog.naver.com") {
    const id = u.searchParams.get("blogId") || seg[0], no = u.searchParams.get("logNo") || seg[1];
    if (/^[\w-]+$/.test(id || "") && /^\d+$/.test(no || "")) {
      const url = `https://blog.naver.com/${id}/${no}`;
      return { url, key: url, kind: "blog", site: "네이버 블로그" };
    }
    return plain(u, "blog", "네이버 블로그");
  }
  return plain(u, BLOG_HOST.test(host) ? "blog" : "link", host);
}
export const tiktokEmbed = id => `https://www.tiktok.com/player/v1/${id}?rel=0`;

function plain(u, kind, site) {
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  const url = u.href;
  return { url, key: url.replace(/^https?:\/\/(www\.|m\.)?/, "").replace(/#(?![!/]).*$/, "").replace(/\/$/, ""), kind, site };
}

/** 백업 파일의 한 항목을 검사한다. 주소에서 나오는 값은 파일을 믿지 않고 다시 만든다. */
export function cleanItem(x) {
  const p = x && typeof x === "object" && parseUrl(x.url);
  if (!p) return null;
  const str = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
  const at = Number(x.at);
  const ttId = /^\d{8,}$/.test(x.videoId) ? String(x.videoId) : "";
  return {
    key: p.key, url: p.url, title: str(x.title, 300), author: str(x.author, 100), memo: str(x.memo, 5000),
    folder: str(x.folder, 40).trim(), fav: x.fav === true,
    at: at > 0 && at < 4e12 ? at : Date.now(), videoId: ttId,
    thumb: /^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/.test(x.thumb || "") ? str(x.thumb, 400000) : "",
  };
}
