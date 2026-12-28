"""python -m unittest"""
import unittest
import numpy as np
import pandas as pd
import trend


def frame(close, change):
    ix = pd.date_range("2026-01-01", periods=len(close))
    c = pd.DataFrame(close, index=ix, dtype=float)
    return dict(open=c.copy(), high=c.copy(), low=c.copy(), close=c, volume=c * 0 + 100, amount=c * 0 + 1,
                change=pd.DataFrame(change, index=ix, dtype=float))


class Adjust(unittest.TestCase):
    def test_split_scales_history(self):
        # 10종목 중 0번만 5:1 분할: 1000 -> 기준가 200, 종가 210
        p = trend.adjust(frame([[1000] * 10, [210] + [1000] * 9], [[0] * 10, [10] + [0] * 9]))
        self.assertEqual(p["close"][0].tolist(), [200, 210])
        self.assertEqual(p["volume"][0].tolist(), [500, 100])
        self.assertEqual(p["close"][1].tolist(), [1000, 1000])

    def test_intraday_snapshot_is_repaired(self):
        # 전 종목의 기준가가 1050: 전날 파일의 1000은 마감 전 가격
        p = trend.adjust(frame([[900] * 5, [1000] * 5, [1100] * 5], [[0] * 5, [100] * 5, [50] * 5]))
        self.assertEqual(p["close"][0].tolist(), [900, 1050, 1100])
        self.assertEqual(p["high"][0].tolist(), [900, 1050, 1100])

    def test_missing_day_keeps_prices(self):
        f = frame([[1000] * 5, [1100] * 5], [[0] * 5, [50] * 5])
        p = trend.adjust(f, [f["close"].index[1]])
        self.assertEqual(p["close"][0].tolist(), [1000, 1100])


class Score(unittest.TestCase):
    def test_uptrend_beats_downtrend_and_no_lookahead(self):
        n = 160
        rng = np.random.default_rng(1)
        c = pd.DataFrame({"up": 1000 * 1.004 ** np.arange(n), "down": 1000 * 0.996 ** np.arange(n)},
                         index=pd.date_range("2026-01-01", periods=n)) * (1 + rng.normal(0, .005, (n, 2)))
        p = dict(open=c, high=c * 1.01, low=c * .99, close=c, volume=c * 0 + 100, amount=c * 0 + 1e10)
        full, _ = trend.score(p, trend.indicators(p))
        self.assertGreater(full["up"].iloc[-1], 75)
        self.assertLess(full["down"].iloc[-1], 25)
        cut = {k: v.iloc[:130] for k, v in p.items()}
        part, _ = trend.score(cut, trend.indicators(cut))
        pd.testing.assert_series_equal(part.iloc[-1], full.iloc[129])


if __name__ == "__main__":
    unittest.main()
