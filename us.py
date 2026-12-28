"""미국 종목 목록과 일봉(야후 파이낸스)."""
import io, json, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd

SP500 = "https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv"
KO = dict(x.split(":") for x in """AAPL:애플 MSFT:마이크로소프트 NVDA:엔비디아 AMZN:아마존 GOOGL:알파벳A GOOG:알파벳C META:메타 TSLA:테슬라 AVGO:브로드컴
BRK-B:버크셔해서웨이B LLY:일라이릴리 JPM:JP모건 V:비자 MA:마스터카드 UNH:유나이티드헬스 XOM:엑슨모빌 COST:코스트코 WMT:월마트 HD:홈디포 PG:P&G JNJ:존슨앤드존슨
NFLX:넷플릭스 ORCL:오라클 BAC:뱅크오브아메리카 CRM:세일즈포스 AMD:AMD KO:코카콜라 PEP:펩시코 ADBE:어도비 CVX:셰브론 MRK:머크 ABBV:애브비 TMO:써모피셔 CSCO:시스코
ACN:액센츄어 MCD:맥도날드 ABT:애보트 IBM:IBM GE:GE에어로스페이스 INTU:인튜이트 QCOM:퀄컴 TXN:텍사스인스트루먼트 AMAT:어플라이드머티어리얼즈 MU:마이크론 LRCX:램리서치
KLAC:KLA INTC:인텔 PLTR:팔란티어 NOW:서비스나우 UBER:우버 BKNG:부킹홀딩스 DIS:디즈니 PFE:화이자 NKE:나이키 SBUX:스타벅스 BA:보잉 CAT:캐터필러 GS:골드만삭스 MS:모건스탠리
WFC:웰스파고 C:씨티그룹 AXP:아메리칸익스프레스 BLK:블랙록 LMT:록히드마틴 RTX:RTX HON:허니웰 UPS:UPS FDX:페덱스 T:AT&T VZ:버라이즌 TMUS:T모바일 PYPL:페이팔 ABNB:에어비앤비
PANW:팔로알토네트웍스 CRWD:크라우드스트라이크 FTNT:포티넷 ANET:아리스타네트웍스 DELL:델 SMCI:슈퍼마이크로컴퓨터 COIN:코인베이스 HOOD:로빈후드 F:포드 GM:GM MRNA:모더나 AMGN:암젠 GILD:길리어드
ISRG:인튜이티브서지컬 WDC:웨스턴디지털 STX:씨게이트 VST:비스트라 CEG:컨스텔레이션에너지 NEE:넥스트에라에너지 MO:알트리아 PM:필립모리스 TGT:타깃 LOW:로우스 CMG:치폴레 APP:앱러빈
TSM:TSMC ASML:ASML ARM:ARM MSTR:스트래티지 IONQ:아이온큐 RKLB:로켓랩 SOFI:소파이 NVO:노보노디스크 BABA:알리바바 PDD:핀둬둬 MRVL:마벨 SHOP:쇼피파이 SNOW:스노우플레이크 NBIS:네비우스
CRWV:코어위브 IREN:아이렌 RGTI:리게티컴퓨팅 JOBY:조비에비에이션 OKLO:오클로 SMR:뉴스케일파워 RIVN:리비안 LCID:루시드 CPNG:쿠팡 SPOT:스포티파이 NET:클라우드플레어 TEM:템퍼스AI HIMS:힘스앤허즈 ALAB:아스테라랩스 BE:블룸에너지 MP:MP머티리얼스""".split())
EXTRA = [t for t in KO if t in """TSM ASML ARM MSTR IONQ RKLB SOFI NVO BABA PDD MRVL SHOP SNOW NBIS CRWV IREN RGTI JOBY OKLO SMR RIVN LCID CPNG SPOT NET TEM HIMS ALAB BE MP""".split()]
ETF = dict(SPY="S&P 500", VOO="S&P 500", QQQ="나스닥 100", DIA="다우존스 30", IWM="러셀 2000", SCHD="배당주", SOXX="반도체", SMH="반도체",
           XLK="기술 업종", XLF="금융 업종", XLE="에너지 업종", XLV="헬스케어 업종", XLU="유틸리티 업종", TLT="장기 국채", GLD="금", SLV="은",
           IBIT="비트코인", TQQQ="나스닥 100 3배", SQQQ="나스닥 100 하락 3배", SOXL="반도체 3배", SOXS="반도체 하락 3배")
SECTOR = {"Industrials": "산업재", "Health Care": "헬스케어", "Information Technology": "정보기술", "Utilities": "유틸리티", "Financials": "금융",
          "Materials": "소재", "Consumer Discretionary": "경기소비재", "Real Estate": "부동산", "Communication Services": "커뮤니케이션",
          "Consumer Staples": "필수소비재", "Energy": "에너지"}


def get(url, tries=4):
    for n in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=25) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (400, 404):
                return None
            err = e
        except OSError as e:
            err = e
        time.sleep(2 ** n * 1.5)
    raise OSError(f"{url}: {err}")


def chart(sym):
    """2년 일봉. 야후 값은 주식분할이 이미 반영되어 있다."""
    try:
        body = get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym.replace('^', '%5E')}?range=2y&interval=1d")
        r = json.loads(body)["chart"]["result"][0]
        ix = pd.to_datetime(np.array(r["timestamp"]) + r["meta"]["gmtoffset"], unit="s").normalize()
        d = pd.DataFrame(r["indicators"]["quote"][0], index=ix)[["open", "high", "low", "close", "volume"]].astype(float)
        d = d[~d.index.duplicated(keep="last")]
        return sym, r["meta"], d[d.close > 0]
    except (OSError, ValueError, KeyError, TypeError, IndexError):
        return sym, None, None


def load():
    sp = pd.read_csv(io.BytesIO(get(SP500)))
    sp["Symbol"] = sp["Symbol"].str.replace(".", "-")
    info = {r.Symbol: dict(name=KO.get(r.Symbol, r.Security), en=r.Security, sector=SECTOR.get(r._3, r._3)) for r in sp.itertuples()}
    for t in EXTRA:
        info.setdefault(t, dict(name=KO[t], en="", sector=None))
    for t, d in ETF.items():
        info[t] = dict(name=t, en=d, sector="ETF · " + d)
    print(f"미국 {len(info)}종목 일봉 받는 중 ...")
    with ThreadPoolExecutor(8) as ex:
        got = {s: (m, d) for s, m, d in ex.map(chart, [*info, "^GSPC", "^IXIC"]) if d is not None and len(d)}
    if "^GSPC" not in got or "^IXIC" not in got or len(got) < 0.8 * len(info):
        raise OSError(f"미국 시세를 {len(got)}개만 받았습니다")
    lost = [s for s in info if s not in got]
    if lost:
        print("  시세 없음:", ", ".join(lost))
    days = got["^GSPC"][1].index
    codes = [s for s in info if s in got and got[s][1].index[-1] == days[-1]]      # 마지막 날 거래가 없으면 상장폐지·변경으로 본다
    px = {k: pd.DataFrame({s: got[s][1][k] for s in codes}).reindex(days) for k in ("open", "high", "low", "close", "volume")}
    px["amount"] = px["close"] * px["volume"]
    for s in codes:
        info[s]["exchange"] = "NASDAQ" if "nasdaq" in got[s][0].get("fullExchangeName", "").lower() else "NYSE"
        if not info[s]["en"]:
            info[s]["en"] = got[s][0].get("longName") or s
    m = got["^GSPC"][0]
    t = m["currentTradingPeriod"]["regular"]
    live = t["start"] <= time.time() < t["end"]
    seen = pd.Timestamp(m["regularMarketTime"], unit="s", tz="America/New_York").strftime("%Y-%m-%d %H:%M")
    return px, {s: info[s] for s in codes}, got["^GSPC"][1].close, got["^IXIC"][1].close, seen, live
