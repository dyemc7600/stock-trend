#!/usr/bin/env python3
"""추세 종목판 실행 프로그램.

  python app.py            최신 시세를 받아 분석하고 브라우저로 연다
  python app.py --build    분석 파일만 새로 만든다
  python app.py --serve    받아 둔 결과를 바로 연다
"""
import argparse, functools, http.server, json, math, random, subprocess, tempfile, threading, time, webbrowser
import urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

import trend
import us

ROOT = Path(__file__).resolve().parent
CACHE, SITE = ROOT / "cache", ROOT / "site"
SRC = "https://raw.githubusercontent.com/FinanceData/fdr_krx_data_cache/master/data/"
FIRST_DAY = date(2026, 3, 9)      # 원본 저장소가 시작된 날
KEEP = 260                        # 분석에 쓰는 최근 거래일 수
CHUNKS = 24
US_CHUNKS = 8


def fetch(rel, refresh=False):
    """원본 파일을 받아 캐시한다. 없는 날짜(404)는 None."""
    f = CACHE / rel
    if f.exists() and not refresh:
        return f
    for attempt in range(8):
        try:
            with urllib.request.urlopen(SRC + rel, timeout=30) as r:
                body = r.read()
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(body)
            return f
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            err = e
        except OSError as e:
            err = e
        time.sleep(min(2 ** attempt, 15) * (0.5 + random.random()))
    if f.exists():
        print(f"  경고: {rel} 갱신 실패, 이전 파일을 사용합니다 ({err})")
        return f
    raise SystemExit(f"시세를 받지 못했습니다: {rel} ({err})")


def load_index(name):
    frames = []
    for y in range(FIRST_DAY.year, date.today().year + 1):
        f = fetch(f"index/year_{name}/{y}.csv", refresh=y >= date.today().year - (date.today().month == 1))
        if f:
            frames.append(pd.read_csv(f, encoding="utf-8-sig", parse_dates=["Date"]))
    d = pd.concat(frames).drop_duplicates("Date").set_index("Date").sort_index()
    return d[d.index >= pd.Timestamp(FIRST_DAY)]


def load():
    ks, kq = load_index("ks11"), load_index("kq11")
    days = ks.index.intersection(kq.index)[-KEEP:]      # 지수가 있는 날 = 실제 개장일
    print(f"시세 {len(days)}거래일 확인 중 ...")
    with ThreadPoolExecutor(5) as ex:
        recent = set(days[-7:])                         # 최근 파일은 마감 뒤 다시 올라오므로 새로 받는다
        files = list(ex.map(lambda d: fetch(f"listing/krx/{d.date()}.csv", refresh=d in recent), days))
    use = {"Code": str, "Name": str, "Market": str, "Dept": str}
    cols = dict(open="Open", high="High", low="Low", close="Close", volume="Volume", amount="Amount", change="Changes")
    frames = []
    for d, f in zip(days, files):
        if f is None:
            print(f"  {d.date()} 시세 없음, 건너뜀")
            continue
        x = pd.read_csv(f, dtype=use, encoding="utf-8-sig")
        x = x[x.Market != "KONEX"].drop_duplicates("Code")
        for v in cols.values():                      # 원본에 '-'만 들어온 날이 있다
            x[v] = pd.to_numeric(x[v], errors="coerce")
        if x.Close.notna().mean() < 0.5:
            print(f"  {d.date()} 시세가 비어 있음, 건너뜀")
            continue
        x = x[x.Close.notna()]
        if x.Volume[x.Market == "KOSPI"].sum() > 1.05 * ks.Volume[d]:
            print(f"  {d.date()} 다른 날짜의 시세가 들어 있음, 건너뜀")
            continue
        frames.append(x.assign(Date=d))
    allx = pd.concat(frames)
    px = {k: allx.pivot(index="Date", columns="Code", values=v) for k, v in cols.items()}
    last = frames[-1].set_index("Code")
    px = {k: v.reindex(columns=last.index) for k, v in px.items()}
    sector = pd.Series(dtype=str)
    for back in range(15):
        f = fetch(f"listing/desc/{(px['close'].index[-1] - timedelta(days=back)).date()}.csv")
        if f:
            s = pd.read_csv(f, dtype={"Code": str}, encoding="utf-8-sig")
            if len(s) > 1000:
                sector = s.drop_duplicates("Code").set_index("Code")["Industry"]
                break
    have = px["close"].index
    after = [d for a, d in zip(days, days[1:]) if d in have and a not in have]
    return px, last, sector, ks, kq, after


def collected_at(day):
    """최신 시세 파일이 올라온 시각(KST). 15:40 전이면 장중 가격이다. 확인하지 못하면 None."""
    url = ("https://api.github.com/repos/FinanceData/fdr_krx_data_cache/commits"
           f"?per_page=1&path=data/listing/krx/{day}.csv")
    try:
        with urllib.request.urlopen(url, timeout=20) as r:
            t = pd.Timestamp(json.load(r)[0]["commit"]["committer"]["date"]).tz_convert("Asia/Seoul")
        return t.strftime("%Y-%m-%d %H:%M")
    except (OSError, ValueError, KeyError, IndexError):
        pass
    # API가 막혔으면 저장소의 마지막 갱신 시각을 본다. 그날 마감 전이면 장중 가격이 확실하다.
    try:
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run(["git", "clone", "-q", "--bare", "--depth", "1", "--filter=tree:0",
                            "https://github.com/FinanceData/fdr_krx_data_cache", tmp], check=True, timeout=60, capture_output=True)
            s = subprocess.run(["git", "-C", tmp, "log", "-1", "--format=%cI"], check=True, capture_output=True, text=True).stdout
        t = pd.Timestamp(s.strip()).tz_convert("Asia/Seoul").strftime("%Y-%m-%d %H:%M")
        return t if t < f"{day} 15:40" else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def naver(path):
    req = urllib.request.Request("https://m.stock.naver.com/api/" + path, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def live_quotes():
    """네이버 증권 목록에서 전 종목 현재가를 받는다. 실패하면 None (공개 저장소 시세만으로 계속)."""
    try:
        page = lambda a: naver(f"stocks/marketValue/{a[0]}?page={a[1]}&pageSize=100")
        jobs, status = [], "CLOSE"
        for m in ("KOSPI", "KOSDAQ"):
            first = page((m, 1))
            status = first["marketStatus"] if first["marketStatus"] != "CLOSE" else status
            jobs += [(m, n) for n in range(1, math.ceil(first["totalCount"] / 100) + 1)]
        with ThreadPoolExecutor(5) as ex:
            rows = [s for d in ex.map(page, jobs) for s in d["stocks"]]
        q = pd.DataFrame([dict(code=s["itemCode"], close=s["closePriceRaw"], change=s["compareToPreviousClosePriceRaw"],
                               volume=s["accumulatedTradingVolumeRaw"], amount=s["accumulatedTradingValueRaw"],
                               pct=s["fluctuationsRatio"], cap=s["marketValueRaw"], at=s["localTradedAt"]) for s in rows])
        q = q.drop_duplicates("code").set_index("code")
        for k in ("close", "change", "volume", "amount", "pct", "cap"):
            q[k] = pd.to_numeric(q[k].astype(str).str.replace(",", ""), errors="coerce")
        q["day"] = q["at"].str[:10]
        idx = {}
        for m in ("KOSPI", "KOSDAQ"):
            d = naver(f"index/{m}/basic")
            idx[m] = (float(d["closePrice"].replace(",", "")), float(d["fluctuationsRatio"]))
        return dict(q=q[q.close > 0], day=q["day"].mode()[0], open=status != "CLOSE", index=idx)
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"  현재가를 받지 못해 저장소 시세만 씁니다 ({e})")
        return None


def overlay(raw, last, live):
    """마지막 날의 종가·거래량을 최신 값으로 바꾸거나, 새 거래일이면 한 줄을 덧붙인다."""
    day, q = pd.Timestamp(live["day"]), live["q"]
    q = q[q["day"] == live["day"]]
    codes = raw["close"].columns.intersection(q.index)
    end = raw["close"].index[-1]
    if day < end or len(codes) < 0.5 * raw["close"].shape[1]:
        return False
    if day > end:                                    # 목록에는 시가·고가·저가가 없어 종가로 대신한다
        for k in raw:
            raw[k].loc[day] = np.nan
        for k in ("open", "high", "low"):
            raw[k].loc[day, codes] = q.loc[codes, "close"]
    for k in ("close", "change", "volume", "amount"):
        raw[k].loc[day, codes] = q.loc[codes, k].astype(float)
    for col, k in (("Close", "close"), ("ChagesRatio", "pct"), ("Marcap", "cap")):
        last[col] = last[col].astype(float)
        last.loc[codes, col] = q.loc[codes, k].astype(float)
    return True


def num(x, n=0):
    x = float(x)
    if not math.isfinite(x):
        return None
    return int(round(x)) if n == 0 else round(x, n)


def write_rows(path, rows):
    path.write_text("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n]\n",
                    encoding="utf-8")


def clean(value, digits):
    return int(round(value)) if digits == 0 else round(float(value), digits)


def analyse(p, info, prefix, digits, chunks, min_amount, min_price, unit, meta):
    """점수를 계산해 site/data에 쓴다. info[code] = 이름·시장·업종·등락률·시총·주의 사항."""
    i = trend.indicators(p)
    total, parts = trend.score(p, i)
    sig = trend.signals(p, i)
    codes = p["close"].columns
    eligible = pd.Series([not info[c]["warn"] for c in codes], index=codes)
    t = p["close"].index[-1]
    row = lambda m: m.loc[t]
    c, amt, vol, now = row(p["close"]), row(i["amt20"]), row(p["volume"]), row(total)
    ma, flags, pt = {n: row(m) for n, m in i["ma"].items()}, {k: row(v) for k, v in sig.items()}, [row(x) for x in parts]
    r = {k: row(i[k]) for k in ("r5", "r20", "r60", "rsi", "volx", "hist", "slope", "atr", "high", "low20")}
    stocks = []
    for code in codes:
        m, s = info[code], now[code]
        warn = list(m["warn"])
        if not vol[code] > 0: warn.append("거래 없음(정지 가능)")
        if not amt[code] >= min_amount: warn.append("거래대금 부족")
        if c[code] < min_price: warn.append("저가주")
        if not np.isfinite(s): warn.append("상장 60거래일 미만")
        stocks.append(dict(
            code=code, name=m["name"], en=m.get("en"), market=m["market"], sector=m["sector"],
            price=num(c[code], digits), chg=num(m["chg"], 2), cap=num(m["cap"] / unit) if m.get("cap") else None,
            amt=num(np.nan_to_num(amt[code]) / unit, 1),
            score=num(s), grade=trend.grade(round(s)) if np.isfinite(s) else None,
            parts=[num(x[code], 1) for x in pt] if np.isfinite(s) else None,
            r5=num(r["r5"][code] * 100, 1), r20=num(r["r20"][code] * 100, 1), r60=num(r["r60"][code] * 100, 1),
            rsi=num(r["rsi"][code]), volx=num(r["volx"][code], 1), macd=bool(r["hist"][code] > 0),
            slope=num(r["slope"][code] * 100, 1), ma=[num(ma[n][code], digits) for n in (20, 60, 120)],
            atr=num(r["atr"][code], digits), high=num(r["high"][code], digits), low20=num(r["low20"][code], digits),
            tags=[k for k, v in flags.items() if v[code]], warn=warn))
    stocks.sort(key=lambda s: (bool(s["warn"]), -(s["score"] or 0), -s["amt"]))

    out = SITE / "data"
    out.mkdir(parents=True, exist_ok=True)
    write_rows(out / f"{prefix}stocks.json", stocks)
    dates = [str(d.date()) for d in p["close"].index[-KEEP:]]
    arr = {k: p[k].iloc[-KEEP:].to_numpy() for k in ("open", "high", "low", "close", "volume")}
    groups = [[] for _ in range(chunks)]
    for j, code in enumerate(codes):
        on = np.flatnonzero(np.isfinite(arr["close"][:, j]))
        rec = dict(code=code, i=on.tolist() if len(on) != len(dates) else None)
        for k in arr:
            rec[k[0]] = [clean(x, 0 if k == "volume" else digits) for x in np.nan_to_num(arr[k][on, j])]
        groups[sum(map(ord, code)) % chunks].append(rec)
    for n, rows in enumerate(groups):
        write_rows(out / f"{prefix}chart-{n:02d}.json", rows)
    up = (total >= 60).sum(axis=1) / total.notna().sum(axis=1)
    meta = dict(meta, date=dates[-1], dates=dates, chunks=chunks, breadth=[num(x * 100, 1) for x in up.iloc[-10:]],
                test=trend.backtest(p, i, total, eligible, min_amount, min_price))
    (out / f"{prefix}meta.json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    print(f"완료: {dates[-1]} 기준 {len(stocks)}종목")


def index(name, line, chg):
    line = line.dropna()
    return dict(name=name, close=round(float(line.iloc[-1]), 2), chg=round(float(chg), 2),
                gap=round(float(line.iloc[-1] / line.iloc[-60:].mean() - 1) * 100, 1))


def build_kr():
    raw, last, sector, ks, kq, after = load()
    print("현재가 받는 중 ...")
    live = live_quotes()
    if live and not overlay(raw, last, live):
        live = None
    if live:
        gap = np.busday_count(ks.index[-1].date(), raw["close"].index[-1].date())
        if gap > 1:                                  # 저장소가 며칠 밀렸다면 그 사이 등락은 권리락이 아니다
            after.append(raw["close"].index[-1])
    p = trend.adjust(raw, after)
    day = str(p["close"].index[-1].date())
    if live:
        seen, intraday = live["q"].loc[live["q"]["day"] == live["day"], "at"].max()[:16].replace("T", " "), live["open"]
    else:
        seen = collected_at(day)
        intraday = bool(seen and seen < day + " 15:40")

    info = {}
    for code, m in last.iterrows():
        dept, warn = m.Dept if isinstance(m.Dept, str) else "", []
        if "관리종목" in dept: warn.append("관리종목")
        if "환기종목" in dept: warn.append("투자주의 환기종목")
        if "SPAC" in dept: warn.append("SPAC")
        if not code.endswith("0"): warn.append("우선주·기타 종류주")
        s = sector.get(code)
        info[code] = dict(name=m.Name, market="KOSPI" if m.Market == "KOSPI" else "KOSDAQ", sector=s if isinstance(s, str) else None,
                          chg=m.ChagesRatio, cap=m.Marcap, warn=warn)
    idx = []
    for d, key, name in ((ks, "KOSPI", "코스피"), (kq, "KOSDAQ", "코스닥")):
        line, chg = d.Close.reindex(p["close"].index).ffill(), d.Change.iloc[-1] * 100
        if live:
            line.iloc[-1], chg = live["index"][key]
        idx.append(index(name, line, chg))
    skipped = int((ks.index >= p["close"].index[0]).sum() - p["close"].index.isin(ks.index).sum())
    analyse(p, info, "", 0, CHUNKS, trend.MIN_AMOUNT, trend.MIN_PRICE, 1e8,
            dict(collected=seen, intraday=intraday, index=idx, skipped=skipped))


def build_us():
    p, base, sp, nq, seen, intraday = us.load()
    chg = (p["close"].ffill().iloc[-1] / p["close"].ffill().iloc[-2] - 1) * 100
    info = {c: dict(name=m["name"], en=m["en"], market=m["exchange"], sector=m["sector"], chg=chg[c],
                    warn=["ETF"] if c in us.ETF else []) for c, m in base.items()}
    idx = [index(n, s, (s.iloc[-1] / s.iloc[-2] - 1) * 100) for n, s in (("S&P 500", sp), ("나스닥", nq))]
    analyse(p, info, "us-", 2, US_CHUNKS, 2e7, 5, 1e6, dict(collected=seen, intraday=intraday, index=idx, skipped=0))


def build(kr_only=False):
    """한쪽이 실패해도 다른 쪽은 갱신한다. 실패한 쪽은 이전 결과가 그대로 남는다."""
    failed = []
    jobs = [("한국", build_kr), ("미국", build_us)]
    if kr_only and (SITE / "data" / "us-stocks.json").exists():
        jobs = jobs[:1]
    for name, job in jobs:
        try:
            job()
        except (OSError, SystemExit) as e:
            failed.append(name)
            print(f"{name} 갱신 실패, 이전 결과를 유지합니다: {e}")
    return failed


def serve(port):
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(SITE))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), h)
    url = f"http://localhost:{port}/"
    print(f"열기: {url}  (끝내려면 Ctrl+C)")
    threading.Timer(0.5, webbrowser.open, [url]).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    a = argparse.ArgumentParser(description="추세 종목판")
    a.add_argument("--build", action="store_true")
    a.add_argument("--serve", action="store_true")
    a.add_argument("--kr", action="store_true", help="국내만 갱신 (미국은 이전 결과 유지)")
    a.add_argument("--port", type=int, default=8000)
    o = a.parse_args()
    if not o.serve:
        failed = build(o.kr)
        if failed and o.build:
            raise SystemExit(1)
    if not o.build:
        serve(o.port)
