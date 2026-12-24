/**
 * Pure calculation engine for sector equal-weight / median returns,
 * normalized cumulative series, and relative strength (Alpha) vs benchmark.
 */

export function computeReturn(series, startIdx, endIdx) {
  if (!series || startIdx < 0 || endIdx >= series.length || startIdx > endIdx) {
    return null;
  }
  const p0 = series[startIdx];
  const p1 = series[endIdx];
  if (p0 == null || p1 == null || p0 <= 0) {
    return null;
  }
  return ((p1 - p0) / p0) * 100;
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function mean(values) {
  if (!values.length) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

/**
 * Compute cumulative return (%) curve for a single price series from startIdx..endIdx.
 * Anchored at 0.0% on startIdx.
 */
export function computeCumulativeCurve(series, startIdx, endIdx) {
  const len = endIdx - startIdx + 1;
  const curve = new Array(len).fill(null);
  if (!series || startIdx < 0 || endIdx >= series.length) return curve;
  const base = series[startIdx];
  if (base == null || base <= 0) return curve;
  for (let i = 0; i < len; i++) {
    const val = series[startIdx + i];
    curve[i] = val != null && val > 0 ? ((val - base) / base) * 100 : null;
  }
  return curve;
}

/**
 * Compute metrics for all sectors and their constituents over [startIdx, endIdx].
 */
export function evaluateMarketWindow(marketData, benchmarkTicker, startIdx, endIdx, aggMode = "equal") {
  if (!marketData || !marketData.dates || !marketData.dates.length) {
    return {
      benchmarkReturn: null,
      benchmarkCurve: [],
      sectors: [],
      beatCount: 0,
      totalValid: 0,
    };
  }

  const prices = marketData.prices || {};
  const meta = marketData.meta || {};
  const groupsById = Object.fromEntries((marketData.groups || []).map((g) => [g.id, g]));

  // Map every ticker to all sector names it belongs to (for overlap detection)
  const tickerSectors = new Map();
  for (const sec of marketData.sectors || []) {
    for (const st of sec.stocks || []) {
      if (!tickerSectors.has(st.ticker)) tickerSectors.set(st.ticker, []);
      tickerSectors.get(st.ticker).push(sec.name);
    }
  }

  const bmSeries = prices[benchmarkTicker];
  const benchmarkReturn = computeReturn(bmSeries, startIdx, endIdx);
  const benchmarkCurve = computeCumulativeCurve(bmSeries, startIdx, endIdx);

  const sectorResults = (marketData.sectors || []).map((sector) => {
    const groupMeta = groupsById[sector.group] || { id: sector.group, name: sector.group, isTech: true };

    const stocks = sector.stocks.map((st) => {
      const series = prices[st.ticker];
      const stMeta = meta[st.ticker] || {};
      const ret = computeReturn(series, startIdx, endIdx);
      const alpha = ret != null && benchmarkReturn != null ? ret - benchmarkReturn : null;
      const startPrice = series ? series[startIdx] : null;
      const endPrice = series ? series[endIdx] : null;
      const missingStart = series && startPrice == null && endPrice != null;
      const otherSectors = (tickerSectors.get(st.ticker) || []).filter((n) => n !== sector.name);
      return {
        ...st,
        latestClose: stMeta.latestClose ?? endPrice,
        firstDate: stMeta.firstDate || null,
        startPrice,
        endPrice,
        ret,
        alpha,
        missingStart,
        otherSectors,
      };
    });

    const validStocks = stocks.filter((s) => s.ret != null);
    const validReturns = validStocks.map((s) => s.ret);
    const eqRet = mean(validReturns);
    const medRet = median(validReturns);
    const ret = aggMode === "median" ? medRet : eqRet;
    const alpha = ret != null && benchmarkReturn != null ? ret - benchmarkReturn : null;

    // Leader & laggard among valid constituents
    let leader = null;
    let laggard = null;
    if (validStocks.length) {
      const sorted = [...validStocks].sort((a, b) => b.ret - a.ret);
      leader = sorted[0];
      laggard = sorted[sorted.length - 1];
    }

    const partialCount = stocks.filter((s) => s.missingStart).length;

    return {
      ...sector,
      groupName: groupMeta.name,
      isTech: groupMeta.isTech,
      stocks,
      validCount: validStocks.length,
      totalCount: stocks.length,
      partialCount,
      eqRet,
      medRet,
      ret,
      alpha,
      leader,
      laggard,
    };
  });

  const validSectors = sectorResults.filter((s) => s.ret != null);
  const beatCount = validSectors.filter((s) => s.alpha != null && s.alpha > 0).length;

  return {
    benchmarkReturn,
    benchmarkCurve,
    sectors: sectorResults,
    beatCount,
    totalValid: validSectors.length,
  };
}

/**
 * Compute daily cumulative return curve for a sector over [startIdx, endIdx].
 * Uses stocks that have a valid base price at startIdx so the series starts cleanly at 0.0%.
 */
export function computeSectorCurve(marketData, sector, startIdx, endIdx, aggMode = "equal") {
  const len = endIdx - startIdx + 1;
  const curve = new Array(len).fill(null);
  const prices = marketData.prices || {};

  const stockCurves = [];
  for (const st of sector.stocks) {
    const series = prices[st.ticker];
    if (!series || series[startIdx] == null || series[startIdx] <= 0) continue;
    stockCurves.push(computeCumulativeCurve(series, startIdx, endIdx));
  }
  if (!stockCurves.length) return curve;

  for (let i = 0; i < len; i++) {
    const vals = [];
    for (let j = 0; j < stockCurves.length; j++) {
      const v = stockCurves[j][i];
      if (v != null) vals.push(v);
    }
    curve[i] = vals.length ? (aggMode === "median" ? median(vals) : mean(vals)) : null;
  }
  return curve;
}

/**
 * Find index in sorted YYYY-MM-DD array closest to targetDate (<= targetDate if preferBefore, else >=).
 */
export function findDateIndex(dates, targetDate, preferBefore = true) {
  if (!dates.length) return 0;
  if (targetDate <= dates[0]) return 0;
  if (targetDate >= dates[dates.length - 1]) return dates.length - 1;

  let lo = 0;
  let hi = dates.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] === targetDate) return mid;
    if (dates[mid] < targetDate) lo = mid + 1;
    else hi = mid - 1;
  }
  return preferBefore ? Math.max(0, hi) : Math.min(dates.length - 1, lo);
}

/**
 * Compute quick preset [startIdx, endIdx] for trading calendar.
 */
export function getPresetRange(dates, preset) {
  const n = dates.length;
  if (n === 0) return [0, 0];
  const endIdx = n - 1;
  const lastDate = dates[endIdx];
  const [y, m] = lastDate.split("-");

  switch (preset) {
    case "1D":
      return [endIdx, endIdx];
    case "2D":
      return [Math.max(0, endIdx - 2), endIdx];
    case "3D":
      return [Math.max(0, endIdx - 3), endIdx];
    case "5D":
      return [Math.max(0, endIdx - 5), endIdx];
    case "10D":
      return [Math.max(0, endIdx - 10), endIdx];
    case "20D":
      return [Math.max(0, endIdx - 20), endIdx];
    case "60D":
      return [Math.max(0, endIdx - 60), endIdx];
    case "120D":
      return [Math.max(0, endIdx - 120), endIdx];
    case "MTD": {
      const monthStart = `${y}-${m}-01`;
      // Anchor to last trading day BEFORE monthStart so MTD measures full month return
      const firstOfMonth = findDateIndex(dates, monthStart, false);
      return [Math.max(0, firstOfMonth - 1), endIdx];
    }
    case "YTD": {
      const yearStart = `${y}-01-01`;
      const firstOfYear = findDateIndex(dates, yearStart, false);
      return [Math.max(0, firstOfYear - 1), endIdx];
    }
    case "1Y": {
      const prevYear = `${Number(y) - 1}-${lastDate.slice(5)}`;
      return [findDateIndex(dates, prevYear, true), endIdx];
    }
    case "3Y":
      return [0, endIdx];
    default:
      return [Math.max(0, endIdx - 10), endIdx];
  }
}

export function formatPct(val, showPlus = true) {
  if (val == null || Number.isNaN(val)) return "—";
  const sign = val > 0 && showPlus ? "+" : "";
  return `${sign}${val.toFixed(2)}%`;
}

export function formatPrice(val) {
  if (val == null || Number.isNaN(val)) return "—";
  return val >= 1000
    ? val.toLocaleString("en-US", { maximumFractionDigits: 1 })
    : val.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}
