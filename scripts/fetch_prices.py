#!/usr/bin/env python3
"""抓取每日收盤價，寫入 prices.json（僅用標準函式庫）。"""
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TWSE_URL = "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL"
TPEX_URL = "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes"
YAHOO_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{code}{suffix}?range=5d&interval=1d"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")


def parse_number(v):
    """'1,234.5' -> 1234.5；'+0.12' -> 0.12；'X0.00'、'--'、空值 -> None。"""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(",", "")
    s = re.sub(r"^[Xx]", "", s)
    if s in ("", "-", "--", "---", "N/A"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_date(v):
    """民國 '1151201'、西元 '20261201'、ISO '2026-12-01' 皆轉成 YYYY-MM-DD；失敗回傳 None。"""
    if v is None:
        return None
    s = str(v).strip().replace("/", "-")
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if m:
        y, mo, d = map(int, m.groups())
    else:
        digits = re.sub(r"\D", "", s)
        if len(digits) == 8:
            y, mo, d = int(digits[:4]), int(digits[4:6]), int(digits[6:])
        elif len(digits) == 7:
            y, mo, d = int(digits[:3]) + 1911, int(digits[3:5]), int(digits[5:])
        else:
            return None
    try:
        return datetime(y, mo, d).strftime("%Y-%m-%d")
    except ValueError:
        return None


def _quote(name, close, change, date, source):
    if close is None or date is None:
        return None
    return {"name": name or "", "close": close, "change": change, "date": date, "source": source}


def parse_twse(rows, code):
    for r in rows if isinstance(rows, list) else []:
        if str(r.get("Code", "")).strip().upper() == code:
            return _quote(r.get("Name"), parse_number(r.get("ClosingPrice")),
                          parse_number(r.get("Change")), parse_date(r.get("Date")), "twse")
    return None


def parse_tpex(rows, code):
    for r in rows if isinstance(rows, list) else []:
        if str(r.get("SecuritiesCompanyCode", "")).strip().upper() == code:
            return _quote(r.get("CompanyName"), parse_number(r.get("Close")),
                          parse_number(r.get("Change")), parse_date(r.get("Date")), "tpex")
    return None


def parse_yahoo(payload, code):
    try:
        meta = payload["chart"]["result"][0]["meta"]
        price = parse_number(meta.get("regularMarketPrice"))
        prev = parse_number(meta.get("chartPreviousClose", meta.get("previousClose")))
        ts = meta.get("regularMarketTime")
        date = None
        # 台北時間 = UTC+8
        if ts:
            date = datetime.fromtimestamp(int(ts) + 8 * 3600, timezone.utc).strftime("%Y-%m-%d")
    except (KeyError, IndexError, TypeError, ValueError):
        return None
    if price is None:
        return None
    change = round(price - prev, 4) if prev is not None else None
    return _quote(meta.get("shortName") or meta.get("longName") or code, price, change, date, "yahoo")


def http_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8-sig"))


class Fetcher:
    """每個來源網址最多抓一次（大表快取，失敗也快取）。"""

    def __init__(self, getter=http_json):
        self.getter = getter
        self.cache = {}

    def get(self, url):
        if url not in self.cache:
            try:
                self.cache[url] = self.getter(url)
            except Exception as e:  # noqa: BLE001
                print(f"警告：無法取得 {url}：{e}", file=sys.stderr)
                self.cache[url] = None
        return self.cache[url]

    def quote(self, code):
        q = parse_twse(self.get(TWSE_URL), code)
        if q:
            return q
        q = parse_tpex(self.get(TPEX_URL), code)
        if q:
            return q
        for suffix in (".TW", ".TWO"):
            q = parse_yahoo(self.get(YAHOO_URL.format(code=code, suffix=suffix)), code)
            if q:
                return q
        return None


def run(codes, previous, fetcher):
    quotes, failed = {}, []
    for code in codes:
        q = fetcher.quote(code)
        if q:
            quotes[code] = q
        elif code in previous:
            print(f"警告：{code} 抓取失敗，沿用舊資料", file=sys.stderr)
            quotes[code] = previous[code]
        else:
            print(f"警告：{code} 抓取失敗且無舊資料", file=sys.stderr)
            failed.append(code)
    return quotes, failed


def main():
    codes = [str(c).strip().upper() for c in json.loads((ROOT / "tickers.json").read_text("utf-8"))]
    path = ROOT / "prices.json"
    try:
        previous = json.loads(path.read_text("utf-8")).get("quotes", {})
    except (OSError, ValueError):
        previous = {}
    quotes, failed = run(codes, previous, Fetcher())
    if not quotes:
        print("錯誤：所有代號皆失敗且無舊資料", file=sys.stderr)
        return 1
    if previous and quotes == previous and path.exists():
        print("收盤價無變動，不重寫 prices.json")
        return 0
    out = {"updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "quotes": quotes}
    path.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(f"已更新 {len(quotes)} 檔，失敗 {len(failed)} 檔")
    return 0


if __name__ == "__main__":
    sys.exit(main())
