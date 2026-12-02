import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_prices as f

TWSE = [{"Code": "009826", "Name": "測試ETF", "ClosingPrice": "11.25", "Change": "+0.08", "Date": "1151201"}]
TPEX = [{"SecuritiesCompanyCode": "00865B", "CompanyName": "美債", "Close": "1,047.10", "Change": "-0.05", "Date": "1151201"}]
YAHOO = {"chart": {"result": [{"meta": {"regularMarketPrice": 47.1, "chartPreviousClose": 47.15,
         "regularMarketTime": 1796112000, "shortName": "X"}}]}}

class T(unittest.TestCase):
    def test_numbers(self):
        self.assertEqual(f.parse_number("+0.12"), 0.12)
        self.assertEqual(f.parse_number("-0.12"), -0.12)
        self.assertEqual(f.parse_number("1,234.5"), 1234.5)
        self.assertEqual(f.parse_number("X0.00"), 0.0)
        self.assertIsNone(f.parse_number("--"))
        self.assertIsNone(f.parse_number(""))
    def test_dates(self):
        for s in ("1151201", "20261201", "2026-12-01", "2026/12/01"):
            self.assertEqual(f.parse_date(s), "2026-12-01")
        self.assertIsNone(f.parse_date("abc"))
    def test_parsers(self):
        q = f.parse_twse(TWSE, "009826")
        self.assertEqual((q["close"], q["change"], q["date"], q["source"]), (11.25, 0.08, "2026-12-01", "twse"))
        self.assertIsNone(f.parse_twse(TWSE, "0000"))
        q = f.parse_tpex(TPEX, "00865B")
        self.assertEqual((q["close"], q["change"], q["source"]), (1047.10, -0.05, "tpex"))
        q = f.parse_yahoo(YAHOO, "00865B")
        self.assertEqual(q["close"], 47.1); self.assertAlmostEqual(q["change"], -0.05); self.assertEqual(q["source"], "yahoo")
        self.assertIsNone(f.parse_yahoo({}, "x"))
    def test_fallback_and_cache(self):
        calls = []
        def getter(url):
            calls.append(url)
            if url == f.TWSE_URL: return TWSE
            if url == f.TPEX_URL: return TPEX
            raise OSError("no net")
        fe = f.Fetcher(getter)
        quotes, failed = f.run(["009826", "00865B", "9999"], {"9999": {"close": 1}}, fe)
        self.assertEqual(quotes["009826"]["source"], "twse")
        self.assertEqual(quotes["00865B"]["source"], "tpex")
        self.assertEqual(quotes["9999"], {"close": 1})
        self.assertEqual(failed, [])
        self.assertEqual(len(calls), len(set(calls)))
        quotes, failed = f.run(["8888"], {}, fe)
        self.assertEqual(failed, ["8888"])

SD = {"fields": ["日期", "成交股數", "成交金額", "開盤價", "最高價", "最低價", "收盤價", "漲跌價差", "成交筆數"],
      "data": [["115/11/03", "1", "1", "9", "9", "9", "9.77", "+0.1", "1"],
               ["115/11/04", "1", "1", "9", "9", "9", "1,009.50", "+0.1", "1"],
               ["115/11/05", "0", "0", "--", "--", "--", "--", "0", "0"],
               ["bad"]]}

class H(unittest.TestCase):
    def test_stock_day(self):
        self.assertEqual(f.parse_stock_day(SD), {"2026-11-03": 9.77, "2026-11-04": 1009.5})
        self.assertEqual(f.parse_stock_day({"stat": "很抱歉，沒有符合條件的資料!"}), {})
        self.assertEqual(f.parse_stock_day(None), {})
    def test_months(self):
        import datetime as dt
        self.assertEqual(f.recent_months(dt.date(2026, 1, 15)), ["202510", "202511", "202512", "202601"])
    def test_merge(self):
        h = {"updated": None, "prices": {"A": {"2026-11-30": 1.0}}}
        q = {"A": {"close": 2.0, "date": "2026-11-30"}, "B": {"close": 5.0, "date": "2026-12-01"}, "C": {"close": None, "date": "x"}}
        self.assertTrue(f.merge_history(h, q))
        self.assertEqual(h["prices"], {"A": {"2026-11-30": 2.0}, "B": {"2026-12-01": 5.0}})
        self.assertFalse(f.merge_history(h, q))
    def test_backfill(self):
        import datetime as dt
        urls = []
        def getter(u):
            urls.append(u)
            if "stockNo=BAD" in u: raise OSError("x")
            return SD
        sl = []
        h = {"prices": {"A": {}, "BAD": {}, "FULL": {f"2026-01-{i:02d}": 1 for i in range(1, 29)} | {f"2026-02-{i:02d}": 1 for i in range(1, 29)} | {f"2026-03-{i:02d}": 1 for i in range(1, 5)}}}
        self.assertTrue(f.backfill(h, ["A", "BAD", "FULL"], getter, dt.date(2026, 12, 1), sl.append))
        self.assertEqual(h["prices"]["A"]["2026-11-03"], 9.77)
        self.assertEqual(h["prices"]["BAD"], {})
        # A、BAD 各回補 4 個月；FULL 資料已足夠，只抓本月
        self.assertEqual(len(urls), 9)
        self.assertEqual([u for u in urls if "FULL" in u], [f.STOCK_DAY_URL.format(ym="202612", code="FULL")])
        self.assertTrue(urls[0].endswith("date=20260901&stockNo=A"))
        self.assertEqual(sl, [3] * 8)

    def test_newest_from_history(self):
        q = {"A": {"name": "a", "close": 9.85, "change": 0.08, "date": "2026-11-30", "source": "twse"}}
        h = {"prices": {"A": {"2026-11-30": 9.85, "2026-12-01": 9.91}}}
        out = f.newest_from_history(q, h)["A"]
        self.assertEqual((out["close"], out["date"], out["change"]), (9.91, "2026-12-01", 0.06))
        self.assertEqual(f.newest_from_history(q, {"prices": {"A": {"2026-11-30": 9.85}}})["A"], q["A"])

if __name__ == "__main__":
    unittest.main()
