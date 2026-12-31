// 실행: node --test test_archive.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { findUrls, parseUrl, cleanItem } from "./site/archive/parse.js";

const is = (url, kind, out) => { const p = parseUrl(url); assert.equal(p.kind, kind, url); if (out) assert.equal(p.url, out); return p; };

test("영상 주소를 알아본다", () => {
  is("https://youtube.com/shorts/abcDEF12345?si=x", "shorts", "https://www.youtube.com/shorts/abcDEF12345");
  is("https://youtu.be/abcDEF12345?si=x", "youtube", "https://www.youtube.com/watch?v=abcDEF12345");
  is("https://www.instagram.com/reel/DAbc_12-x/?igsh=zz", "reels", "https://www.instagram.com/reel/DAbc_12-x/");
  is("https://www.instagram.com/someone/reel/DAbc_12-x/", "reels", "https://www.instagram.com/reel/DAbc_12-x/");
  is("https://www.instagram.com/p/DAbc_12-x/?img_index=1", "insta");
  assert.equal(is("https://www.instagram.com/share/reel/BAabcdef/", "reels").embed, undefined);
  assert.equal(is("https://www.tiktok.com/@a.b/video/7301234567890123456?_r=1", "tiktok").key, "tt:7301234567890123456");
  assert.equal(is("https://vt.tiktok.com/ZSabc123/", "tiktok").embed, undefined);
  is("https://youtube.com.evil.com/shorts/abcDEF12345", "link");
});
test("블로그와 일반 주소", () => {
  const url = "https://blog.naver.com/my_id/223456789012";
  for (const u of [url, "https://m.blog.naver.com/my_id/223456789012?x=1", "https://blog.naver.com/PostView.naver?blogId=my_id&logNo=223456789012"]) is(u, "blog", url);
  is("https://foo.tistory.com/12", "blog");
  is("https://example.com/a?id=3&utm_source=k", "link", "https://example.com/a?id=3");
  assert.equal(parseUrl("https://www.example.com/a/").key, parseUrl("http://example.com/a#top").key);
  assert.notEqual(parseUrl("https://a.com/#/x").key, parseUrl("https://a.com/#/y").key);
});
test("글 속에서 찾고 중복은 하나로", () => {
  assert.deepEqual(findUrls("이거 봐 https://youtu.be/abcDEF12345! (https://youtube.com/shorts/abcDEF12345)\nhttps://a.com/x.").map(p => p.key), ["yt:abcDEF12345", "a.com/x"]);
  assert.equal(findUrls("https://ko.wikipedia.org/wiki/A_(b)")[0].url, "https://ko.wikipedia.org/wiki/A_(b)");
  assert.equal(findUrls("example.com/a")[0].url, "https://example.com/a");
  assert.equal(findUrls("그냥 글").length, 0);
});
test("위험하거나 깨진 백업 항목을 막는다", () => {
  for (const x of [null, 3, {}, { url: "javascript:alert(1)" }, { url: "data:text/html,x" }]) assert.equal(cleanItem(x), null);
  const x = cleanItem({ url: "https://a.com", key: "가짜", title: 5, thumb: "javascript:1", videoId: "../x", at: "x", fav: "yes" });
  assert.deepEqual([x.key, x.title, x.thumb, x.videoId, x.fav], ["a.com", "", "", "", false]);
  assert.ok(x.at > 0);
});
