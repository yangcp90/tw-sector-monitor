#!/usr/bin/env python3
"""
Fetch 3-year daily adjusted-close historical data for TW & US markets
from Yahoo Finance v8 Chart API (zero third-party dependencies).
Outputs compact JSON files into public/data/{market}_market.json.
"""

import concurrent.futures
import datetime
import json
import math
import os
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT_DIR / "config" / "sectors.json"
OUTPUT_DIR = ROOT_DIR / "public" / "data"

SSL_CONTEXT = (
    ssl.create_default_context(cafile="/etc/ssl/cert.pem")
    if os.path.exists("/etc/ssl/cert.pem")
    else ssl.create_default_context()
)

USER_AGENTS = [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
]


YAHOO_HOSTS = [
    "https://query1.finance.yahoo.com",
    "https://query2.finance.yahoo.com",
]


def fetch_yahoo_chart(ticker: str, range_str: str = "3y", retries: int = 4):
    """Fetch daily OHLC + AdjClose series for a ticker from Yahoo Finance v8 API."""
    encoded = urllib.parse.quote(ticker, safe="")
    last_err = None
    for attempt in range(retries):
        host = YAHOO_HOSTS[attempt % len(YAHOO_HOSTS)]
        url = (
            f"{host}/v8/finance/chart/{encoded}"
            f"?range={range_str}&interval=1d&includeAdjustedClose=true"
        )
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENTS[attempt % len(USER_AGENTS)],
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=15, context=SSL_CONTEXT) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
            chart = payload.get("chart", {})
            if chart.get("error"):
                raise RuntimeError(f"Yahoo API error: {chart['error']}")
            results = chart.get("result") or []
            if not results:
                raise RuntimeError("Empty chart result")
            res = results[0]
            meta = res.get("meta", {})
            timestamps = res.get("timestamp") or []
            indicators = res.get("indicators", {})
            quotes = (indicators.get("quote") or [{}])[0]
            closes = quotes.get("close") or []
            adj_list = indicators.get("adjclose") or []
            adjcloses = (adj_list[0].get("adjclose") if adj_list else None) or closes

            tz_name = meta.get("exchangeTimezoneName") or (
                "Asia/Taipei" if ticker.endswith((".TW", ".TWO")) or ticker in ("^TWII", "^TWOII") else "America/New_York"
            )
            tz = ZoneInfo(tz_name)

            date_map = {}
            latest_raw_close = None
            for idx, ts in enumerate(timestamps):
                if ts is None:
                    continue
                adj = adjcloses[idx] if idx < len(adjcloses) else None
                raw = closes[idx] if idx < len(closes) else None
                val = adj if (adj is not None and not math.isnan(adj) and adj > 0) else raw
                if val is None or (isinstance(val, float) and (math.isnan(val) or math.isinf(val))) or val <= 0:
                    continue
                dt = datetime.datetime.fromtimestamp(ts, tz=tz)
                date_str = dt.strftime("%Y-%m-%d")
                date_map[date_str] = round(float(val), 4)
                if raw is not None and not math.isnan(raw) and raw > 0:
                    latest_raw_close = round(float(raw), 2)

            if not date_map:
                raise RuntimeError("No valid price points")

            return {
                "ticker": ticker,
                "resolvedTicker": ticker,
                "dateMap": date_map,
                "latestClose": latest_raw_close,
                "currency": meta.get("currency"),
                "exchange": meta.get("exchangeName"),
            }
        except Exception as exc:
            last_err = exc
            if attempt < retries - 1:
                delay = 1.5 * (attempt + 1) if "429" in str(exc) else 0.6 * (attempt + 1)
                time.sleep(delay)

    raise RuntimeError(f"Failed to fetch {ticker}: {last_err}")


def fetch_finmind_index(ticker: str, finmind_id: str, years: int = 3):
    """Fetch official Taiwan index daily series (e.g. TPEx OTC Index) from FinMind open API."""
    start_date = (datetime.date.today() - datetime.timedelta(days=365 * years + 15)).isoformat()
    url = (
        f"https://api.finmindtrade.com/api/v4/data"
        f"?dataset=TaiwanStockPrice&data_id={urllib.parse.quote(finmind_id)}&start_date={start_date}"
    )
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENTS[0], "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=20, context=SSL_CONTEXT) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    rows = payload.get("data") or []
    date_map = {}
    latest_close = None
    for row in rows:
        d = row.get("date")
        c = row.get("close")
        if d and c is not None and float(c) > 0:
            date_map[d] = round(float(c), 4)
            latest_close = round(float(c), 2)
    if not date_map:
        raise RuntimeError(f"Empty FinMind data for {finmind_id}")
    return {
        "ticker": ticker,
        "resolvedTicker": f"FINMIND:{finmind_id}",
        "dateMap": date_map,
        "latestClose": latest_close,
        "currency": "TWD",
        "exchange": "TPEx",
    }


def fetch_with_tw_fallback(ticker: str, range_str: str = "3y"):
    """Try fetching ticker; route ^TWOII to FinMind TPEx and auto-fallback .TW <-> .TWO."""
    if ticker == "^TWOII":
        try:
            return fetch_finmind_index(ticker, "TPEx", years=3)
        except Exception as exc:
            return {"ticker": ticker, "error": str(exc)}
    try:
        return fetch_yahoo_chart(ticker, range_str=range_str)
    except Exception as first_err:
        alt = None
        if ticker.endswith(".TW"):
            alt = ticker[:-3] + ".TWO"
        elif ticker.endswith(".TWO"):
            alt = ticker[:-4] + ".TW"
        if alt:
            try:
                res = fetch_yahoo_chart(alt, range_str=range_str)
                res["ticker"] = ticker
                res["resolvedTicker"] = alt
                print(f"  [fallback] {ticker} -> {alt}")
                return res
            except Exception:
                pass
        return {"ticker": ticker, "error": str(first_err)}


def align_to_calendar(date_map: dict, calendar: list[str]):
    """
    Align a stock's date->price map to the master trading calendar.
    - Before IPO / first trading day: None (so frontend never invents pre-IPO returns)
    - Missing single day after IPO (e.g. halt): forward-fill previous valid price
    """
    if not date_map:
        return [None] * len(calendar), None

    first_stock_date = min(date_map.keys())
    series = []
    last_val = None
    first_valid_idx = None

    # If the stock started slightly before the calendar, seed last_val from the latest date <= calendar[0]
    pre_dates = [d for d in date_map.keys() if d <= calendar[0]]
    if pre_dates:
        last_val = date_map[max(pre_dates)]

    for i, d in enumerate(calendar):
        if d in date_map:
            last_val = date_map[d]
            if first_valid_idx is None:
                first_valid_idx = i
            series.append(last_val)
        elif d >= first_stock_date and last_val is not None:
            if first_valid_idx is None:
                first_valid_idx = i
            series.append(last_val)
        else:
            series.append(None)

    first_valid_date = calendar[first_valid_idx] if first_valid_idx is not None else None
    return series, first_valid_date


def fetch_market(market_key: str, market_cfg: dict, range_str: str = "3y"):
    print(f"\n=== Fetching market: {market_key.upper()} ({market_cfg['label']}) ===")

    # Collect unique tickers across benchmarks and sectors
    tickers = []
    seen = set()
    for bm in market_cfg["benchmarks"]:
        if bm["ticker"] not in seen:
            tickers.append(bm["ticker"])
            seen.add(bm["ticker"])
    for sector in market_cfg["sectors"]:
        for stock in sector["stocks"]:
            if stock["ticker"] not in seen:
                tickers.append(stock["ticker"])
                seen.add(stock["ticker"])

    print(f"Total unique tickers to fetch: {len(tickers)}")

    results = {}
    errors = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as executor:
        future_map = {executor.submit(fetch_with_tw_fallback, t, range_str): t for t in tickers}
        done_count = 0
        for fut in concurrent.futures.as_completed(future_map):
            t = future_map[fut]
            res = fut.result()
            done_count += 1
            if "error" in res:
                errors.append((t, res["error"]))
                print(f"  [ERROR] {t}: {res['error']}")
            else:
                results[t] = res
            if done_count % 25 == 0 or done_count == len(tickers):
                print(f"  Progress: {done_count}/{len(tickers)}")

    # Build master trading calendar from default benchmark (fallback to union of benchmarks)
    default_bm = market_cfg["defaultBenchmark"]
    if default_bm in results:
        calendar = sorted(results[default_bm]["dateMap"].keys())
    else:
        all_dates = set()
        for bm in market_cfg["benchmarks"]:
            if bm["ticker"] in results:
                all_dates.update(results[bm["ticker"]]["dateMap"].keys())
        calendar = sorted(all_dates)

    if not calendar:
        raise RuntimeError(f"Could not build trading calendar for market {market_key}")

    prices = {}
    meta_out = {}
    for t, res in results.items():
        series, first_valid_date = align_to_calendar(res["dateMap"], calendar)
        prices[t] = series
        meta_out[t] = {
            "latestClose": res.get("latestClose"),
            "firstDate": first_valid_date,
            "resolvedTicker": res.get("resolvedTicker", t),
        }

    now_str = datetime.datetime.now(ZoneInfo("Asia/Taipei")).strftime("%Y-%m-%d %H:%M:%S CST")
    output = {
        "market": market_key,
        "label": market_cfg["label"],
        "currency": market_cfg["currency"],
        "defaultColorMode": market_cfg.get("defaultColorMode", "tw"),
        "defaultBenchmark": default_bm,
        "updatedAt": now_str,
        "dateRange": {"start": calendar[0], "end": calendar[-1], "tradingDays": len(calendar)},
        "dates": calendar,
        "benchmarks": market_cfg["benchmarks"],
        "groups": market_cfg["groups"],
        "sectors": market_cfg["sectors"],
        "prices": prices,
        "meta": meta_out,
        "errors": [{"ticker": t, "error": e} for t, e in errors],
    }

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    out_file = OUTPUT_DIR / f"{market_key}_market.json"
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, separators=(",", ":"))

    size_kb = out_file.stat().st_size / 1024
    print(
        f"Saved {out_file.name}: {len(calendar)} trading days ({calendar[0]} ~ {calendar[-1]}), "
        f"{len(prices)}/{len(tickers)} tickers OK, {len(errors)} errors, {size_kb:.1f} KB"
    )
    return output, errors


def main():
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        config = json.load(f)

    target_markets = sys.argv[1:] if len(sys.argv) > 1 else list(config["markets"].keys())
    all_errors = {}
    for m in target_markets:
        if m not in config["markets"]:
            print(f"Unknown market: {m}", file=sys.stderr)
            continue
        _, errs = fetch_market(m, config["markets"][m], range_str="3y")
        if errs:
            all_errors[m] = errs

    if all_errors:
        print("\n=== Summary of Ticker Errors ===")
        for m, errs in all_errors.items():
            for t, e in errs:
                print(f"  [{m}] {t}: {e}")
    else:
        print("\nAll tickers fetched cleanly with 0 errors!")


if __name__ == "__main__":
    main()
