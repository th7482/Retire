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

if __name__ == "__main__":
    unittest.main()
