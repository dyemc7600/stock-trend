"""추세 분석 엔진: 전 종목 일봉 -> 지표 -> 점수 -> 판단. (행=날짜, 열=종목코드)"""
import numpy as np
import pandas as pd

HORIZON = 20            # 검증 때 보는 보유 기간(거래일)
MIN_AMOUNT = 1e9        # 추천 대상 최소 20일 평균 거래대금(원)
MIN_PRICE = 1000
GRADES = [(75, "강한 상승"), (60, "상승"), (40, "중립"), (25, "하락"), (0, "강한 하락")]


def adjust(px, after_missing=()):
    """원본 종가를 바로잡고 수정주가로 바꾼다.

    KRX 기준가(종가-대비)는 전일 '확정' 종가다. 전일 파일의 종가와 다르면 이유는 셋 중 하나다.
      1) 전일 파일이 마감 전에 수집됨: 그날 종목 대부분이 어긋난다 -> 전일 종가를 기준가로 교체
      2) 사이에 빠진 날이 있음(after_missing): 정상 등락이므로 그대로 둔다
      3) 권리락/분할/병합: 해당 종목만 어긋난다 -> 과거 가격에 배율을 곱한다
    """
    close, high, low = px["close"].copy(), px["high"].copy(), px["low"].copy()
    base = close - px["change"]
    prev = close.ffill().shift(1)
    seen = (prev > 0) & (base > 0)
    ratio = (base / prev).where(seen, 1.0)
    small = (ratio - 1).abs() <= 0.31                  # 하루 가격제한폭 안의 차이
    after = pd.Series(close.index.isin(list(after_missing)), index=close.index)
    stale = ((ratio != 1.0).sum(axis=1) > 0.2 * seen.sum(axis=1)) & ~after
    for t in np.flatnonzero(stale):
        fix = (small.iloc[t] & seen.iloc[t] & close.iloc[t - 1].notna()).to_numpy()
        close.iloc[t - 1] = np.where(fix, base.iloc[t], close.iloc[t - 1])
    ratio = ratio.where(~(small.mul(stale | after, axis=0)).astype(bool), 1.0)
    ratio = ratio.where((ratio - 1).abs() > 0.002, 1.0)
    # t일의 배율은 t일 이전 가격 전부에 곱한다
    factor = ratio[::-1].cumprod()[::-1].shift(-1).fillna(1.0)
    # 거래정지일은 시가/고가/저가가 0으로 온다
    o = px["open"].where(px["open"] > 0, close)
    high = np.maximum(high.where(high > 0, close), close)
    low = np.minimum(low.where(low > 0, close), close)
    return dict(open=o * factor, high=high * factor, low=low * factor, close=close * factor,
                volume=px["volume"] / factor, amount=px["amount"])


def indicators(p):
    c, h, l = p["close"], p["high"], p["low"]
    ma = {n: c.rolling(n).mean() for n in (5, 20, 60, 120)}
    d = c.diff()
    up = d.clip(lower=0).ewm(alpha=1 / 14, min_periods=14).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / 14, min_periods=14).mean()
    rsi = (100 * up / (up + dn)).where(up + dn > 0, 50).where(up.notna())
    macd = c.ewm(span=12, min_periods=26).mean() - c.ewm(span=26, min_periods=26).mean()
    hist = macd - macd.ewm(span=9, min_periods=9).mean()
    pc = c.shift(1)
    tr = np.maximum(h - l, np.maximum((h - pc).abs(), (l - pc).abs()))
    return dict(
        ma=ma, rsi=rsi, hist=hist, atr=tr.rolling(14).mean(),
        r5=c / c.shift(5) - 1, r20=c / c.shift(20) - 1, r60=c / c.shift(60) - 1,
        slope=ma[20] / ma[20].shift(5) - 1,
        high=h.rolling(120, min_periods=60).max(), low20=l.rolling(20).min(),
        amt20=p["amount"].rolling(20).mean(), amt60=p["amount"].rolling(60).mean(),
        volx=p["volume"] / p["volume"].shift(1).rolling(20).mean(),
    )


def score(p, i):
    """0~100점. 항목별 배점을 그대로 화면에 보여준다. 사전에 정한 규칙이며 검증 결과에 맞춰 조정하지 않았다."""
    c, ma = p["close"], i["ma"]
    ok = ma[60].notna() & c.notna()
    # 1) 추세 40: 가격과 이동평균의 배열
    long_ok = (ma[60] > ma[120]).where(ma[120].notna(), ma[60] > ma[60].shift(10))
    trend = 10.0 * (c > ma[20]) + 10.0 * (ma[20] > ma[60]) + 10.0 * long_ok + 10.0 * (i["slope"] > 0)
    # 2) 상대강도 25: 같은 날 전 종목 중 수익률 순위
    rs = 10 * i["r20"].where(ok).rank(axis=1, pct=True) + 15 * i["r60"].where(ok).rank(axis=1, pct=True)
    # 3) 고점 근접도 15: 120일 고점 대비 -30%면 0점, 고점이면 만점
    near = 15 * ((c / i["high"] - 0.7) / 0.3).clip(0, 1)
    # 4) 수급 10: 최근 20일 거래대금이 60일 평균보다 늘었는가
    flow = 10 * ((i["amt20"] / i["amt60"] - 0.7) / 0.8).clip(0, 1)
    # 5) 과열·모멘텀 10: MACD가 개선 중이고 RSI가 과열이 아닐 때
    heat = 5.0 * (i["hist"] > 0) + 5.0 * ((i["rsi"] >= 45) & (i["rsi"] <= 70))
    parts = [x.where(ok) for x in (trend, rs.fillna(0), near.fillna(0), flow.fillna(0), heat)]
    return sum(parts), parts


def signals(p, i):
    c, ma, rsi = p["close"], i["ma"], i["rsi"]
    above = (ma[20] > ma[60]).where(ma[60].notna())
    crossed = (above == 1) & (above.shift(5) == 0)
    aligned = (c > ma[20]) & (ma[20] > ma[60]) & ((ma[60] > ma[120]) | ma[120].isna())
    return {
        "신고가": c >= p["close"].rolling(120, min_periods=60).max(),
        "골든크로스": crossed,
        "눌림목": (ma[20] > ma[60]) & (i["slope"] > 0) & ((c / ma[20] - 1).abs() < 0.03) & (i["r5"] < 0),
        "거래량 급증": (i["volx"] >= 3) & (c > c.shift(1)),
        "과매도 반등": (rsi > 30) & (rsi.shift(3) < 30),
        "정배열": aligned & ma[60].notna(),
    }


def grade(s):
    return next(name for cut, name in GRADES if s >= cut)


def backtest(p, i, total, eligible, min_amount=MIN_AMOUNT, min_price=MIN_PRICE):
    """점수 구간별로 '다음 날 시가 매수, 20거래일 뒤 종가'의 평균 수익률을 전체 평균과 비교."""
    entry = p["open"].shift(-1)
    fwd = p["close"].shift(-HORIZON) / entry - 1
    liquid = eligible & (i["amt20"] >= min_amount) & (p["close"] >= min_price) & (p["volume"] > 0)
    valid = liquid & total.notna() & fwd.notna() & i["ma"][120].notna()
    days = valid.index[valid.any(axis=1)]
    if len(days) == 0:
        return None
    market = fwd.where(valid).mean(axis=1)
    rows, hi = [], 101
    for lo, name in GRADES:
        m = valid & (total >= lo) & (total < hi)
        f = fwd.where(m)
        excess = f.sub(market, axis=0)
        n = int(m.sum().sum())
        if n:
            vals = f.stack().dropna()
            daily = excess.mean(axis=1).dropna()
            rows.append(dict(grade=name, n=n, ret=float(vals.mean()), median=float(vals.median()),
                             excess=float(excess.stack().mean()), win=float((vals > 0).mean()),
                             beat=float((daily > 0).mean())))
        hi = lo
    return dict(rows=rows, start=str(days[0].date()), end=str(days[-1].date()), days=len(days),
                horizon=HORIZON, market=float(fwd.where(valid).stack().mean()))
