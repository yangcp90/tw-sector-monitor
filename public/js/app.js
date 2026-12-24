import {
  computeCumulativeCurve,
  computeSectorCurve,
  evaluateMarketWindow,
  formatPct,
  getPresetRange,
} from "./metrics.js";
import { LINE_PALETTE, RankingBarChart, TrendOverlayChart } from "./charts.js";
import {
  DrilldownPanel,
  SectorEditorModal,
  SectorLeaderboard,
  TimelineScrubber,
  valClass,
} from "./components.js";

const React = window.React;
const ReactDOM = window.ReactDOM;
const htm = window.htm;
const html = htm.bind(React.createElement);

function App() {
  const [marketKey, setMarketKey] = React.useState("tw");
  const [marketCache, setMarketCache] = React.useState({});
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState("");

  const [benchmarkTicker, setBenchmarkTicker] = React.useState("0050.TW");
  const [colorMode, setColorMode] = React.useState("tw"); // 'tw' (紅漲綠跌) | 'us' (綠漲紅跌)
  const [aggMode, setAggMode] = React.useState("equal"); // 'equal' | 'median'

  const [startIdx, setStartIdx] = React.useState(0);
  const [endIdx, setEndIdx] = React.useState(0);
  const [activePreset, setActivePreset] = React.useState("10D");

  // Filters & sorting
  const [universeFilter, setUniverseFilter] = React.useState("all"); // 'all' | 'tech' | 'non_tech' | 'hot'
  const [groupFilter, setGroupFilter] = React.useState("all");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [sortBy, setSortBy] = React.useState("ret");
  const [sortDir, setSortDir] = React.useState("desc");

  // Interactive selection & overlay chart
  const [selectedSectorId, setSelectedSectorId] = React.useState(null);
  const [pinnedIds, setPinnedIds] = React.useState([]);
  const [overlayMode, setOverlayMode] = React.useState("auto_extremes"); // 'auto_extremes' | 'top5' | 'bottom5' | 'manual'
  const [showStocksOnChart, setShowStocksOnChart] = React.useState(false);

  // Modal & refresh toast
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [toastMsg, setToastMsg] = React.useState("");
  const [hasLocalApi, setHasLocalApi] = React.useState(false);

  React.useEffect(() => {
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setHasLocalApi(Boolean(d && d.ok)))
      .catch(() => setHasLocalApi(false));
  }, []);

  const showToast = React.useCallback((msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((cur) => (cur === msg ? "" : cur)), 3800);
  }, []);

  React.useEffect(() => {
    document.body.classList.toggle("color-us", colorMode === "us");
  }, [colorMode]);

  const loadMarket = React.useCallback(async (mKey, forceReload = false) => {
    setLoading(true);
    setLoadError("");
    try {
      const bust = forceReload ? `?t=${Date.now()}` : "";
      const res = await fetch(`./data/${mKey}_market.json${bust}`);
      if (!res.ok) throw new Error(`無法載入 ${mKey}_market.json（HTTP ${res.status}）`);
      const data = await res.json();
      setMarketCache((prev) => ({ ...prev, [mKey]: data }));
      setBenchmarkTicker(data.defaultBenchmark);
      const [s, e] = getPresetRange(data.dates, "10D");
      setStartIdx(s);
      setEndIdx(e);
      setActivePreset("10D");
      setUniverseFilter("all");
      setGroupFilter("all");
      setSearchQuery("");
      setOverlayMode("auto_extremes");
      setPinnedIds([]);
      setShowStocksOnChart(false);
      setSelectedSectorId(data.sectors?.[0]?.id || null);
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (marketCache[marketKey]) {
      const data = marketCache[marketKey];
      setBenchmarkTicker(data.defaultBenchmark);
      const [s, e] = getPresetRange(data.dates, "10D");
      setStartIdx(s);
      setEndIdx(e);
      setActivePreset("10D");
      setUniverseFilter("all");
      setGroupFilter("all");
      setSearchQuery("");
      setOverlayMode("auto_extremes");
      setPinnedIds([]);
      setShowStocksOnChart(false);
      setSelectedSectorId(data.sectors?.[0]?.id || null);
    } else {
      loadMarket(marketKey);
    }
  }, [marketKey]);

  const marketData = marketCache[marketKey];

  const benchmarkMeta = React.useMemo(() => {
    if (!marketData) return { code: "", name: "" };
    return (
      marketData.benchmarks.find((b) => b.ticker === benchmarkTicker) ||
      marketData.benchmarks[0]
    );
  }, [marketData, benchmarkTicker]);

  // Single-day mode: when startIdx === endIdx (e.g. 12/23 -> 12/23), anchor to previous trading day's close
  const isSingleDay = startIdx === endIdx;
  const baseIdx = isSingleDay ? Math.max(0, startIdx - 1) : startIdx;

  // Evaluate metrics across the selected date window
  const evaluated = React.useMemo(() => {
    if (!marketData) return null;
    return evaluateMarketWindow(marketData, benchmarkTicker, baseIdx, endIdx, aggMode);
  }, [marketData, benchmarkTicker, baseIdx, endIdx, aggMode]);

  // Filter & sort sectors
  const filteredSectors = React.useMemo(() => {
    if (!evaluated) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = evaluated.sectors.filter((s) => {
      if (universeFilter === "tech" && !s.isTech) return false;
      if (universeFilter === "non_tech" && s.isTech) return false;
      if (universeFilter === "hot" && !s.hot) return false;
      if (groupFilter !== "all" && s.group !== groupFilter) return false;
      if (q) {
        const hitSector =
          s.name.toLowerCase().includes(q) ||
          (s.description || "").toLowerCase().includes(q) ||
          s.groupName.toLowerCase().includes(q);
        const hitStock = s.stocks.some(
          (st) =>
            st.name.toLowerCase().includes(q) ||
            st.code.toLowerCase().includes(q) ||
            st.ticker.toLowerCase().includes(q)
        );
        if (!hitSector && !hitStock) return false;
      }
      return true;
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortBy === "name") return dir * a.name.localeCompare(b.name, "zh-Hant");
      if (sortBy === "group") return dir * a.groupName.localeCompare(b.groupName, "zh-Hant");
      if (sortBy === "alpha") {
        const av = a.alpha ?? -99999;
        const bv = b.alpha ?? -99999;
        return dir * (av - bv);
      }
      const av = a.ret ?? -99999;
      const bv = b.ret ?? -99999;
      return dir * (av - bv);
    });
  }, [evaluated, universeFilter, groupFilter, searchQuery, sortBy, sortDir]);

  // Keep selected sector valid inside evaluated list
  const selectedSector = React.useMemo(() => {
    if (!evaluated) return null;
    return (
      evaluated.sectors.find((s) => s.id === selectedSectorId) ||
      filteredSectors[0] ||
      evaluated.sectors[0] ||
      null
    );
  }, [evaluated, selectedSectorId, filteredSectors]);

  // Summary KPIs over currently filtered sectors
  const kpis = React.useMemo(() => {
    const valid = filteredSectors.filter((s) => s.ret != null);
    if (!valid.length) return { best: null, worst: null, beatCount: 0, total: 0 };
    const sorted = [...valid].sort((a, b) => b.ret - a.ret);
    const beatCount = valid.filter((s) => s.alpha != null && s.alpha > 0).length;
    return {
      best: sorted[0],
      worst: sorted[sorted.length - 1],
      beatCount,
      total: valid.length,
    };
  }, [filteredSectors]);

  // Determine which sectors appear on the normalized trend overlay chart
  const activeOverlaySectorIds = React.useMemo(() => {
    if (overlayMode === "manual") return pinnedIds;
    const valid = [...filteredSectors]
      .filter((s) => s.ret != null)
      .sort((a, b) => b.ret - a.ret);
    if (!valid.length) return [];
    if (overlayMode === "top5") return valid.slice(0, 5).map((s) => s.id);
    if (overlayMode === "bottom5") return valid.slice(-5).reverse().map((s) => s.id);
    // auto_extremes: top 3 + bottom 2
    const picks = [];
    for (const s of valid.slice(0, 3)) picks.push(s.id);
    for (const s of valid.slice(-2).reverse()) {
      if (!picks.includes(s.id)) picks.push(s.id);
    }
    return picks;
  }, [overlayMode, pinnedIds, filteredSectors]);

  const windowDates = React.useMemo(() => {
    if (!marketData) return [];
    return marketData.dates.slice(baseIdx, endIdx + 1);
  }, [marketData, baseIdx, endIdx]);

  // Build trend chart series (either selected sectors OR individual stocks of selectedSector)
  const trendSeriesItems = React.useMemo(() => {
    if (!marketData || !evaluated) return [];

    if (showStocksOnChart && selectedSector) {
      return selectedSector.stocks.map((st, idx) => ({
        id: st.ticker,
        name: `${st.name} (${st.code})`,
        color: LINE_PALETTE[idx % LINE_PALETTE.length],
        curve: computeCumulativeCurve(marketData.prices[st.ticker], baseIdx, endIdx),
        highlight: true,
      }));
    }

    const byId = Object.fromEntries(evaluated.sectors.map((s) => [s.id, s]));
    return activeOverlaySectorIds
      .map((id, idx) => {
        const sec = byId[id];
        if (!sec) return null;
        return {
          id: sec.id,
          name: sec.name,
          color: LINE_PALETTE[idx % LINE_PALETTE.length],
          curve: computeSectorCurve(marketData, sec, baseIdx, endIdx, aggMode),
          highlight: sec.id === selectedSector?.id,
        };
      })
      .filter(Boolean);
  }, [
    marketData,
    evaluated,
    showStocksOnChart,
    selectedSector,
    activeOverlaySectorIds,
    baseIdx,
    endIdx,
    aggMode,
  ]);

  const handleChangeRange = React.useCallback((s, e, preset) => {
    setStartIdx(s);
    setEndIdx(e);
    setActivePreset(preset);
  }, []);

  const handleSelectPreset = React.useCallback(
    (preset) => {
      if (!marketData) return;
      const [s, e] = getPresetRange(marketData.dates, preset);
      setStartIdx(s);
      setEndIdx(e);
      setActivePreset(preset);
    },
    [marketData]
  );

  const handleTogglePin = React.useCallback(
    (sectorId) => {
      setShowStocksOnChart(false);
      setOverlayMode("manual");
      setPinnedIds((prev) => {
        const base = overlayMode === "manual" ? prev : activeOverlaySectorIds;
        if (base.includes(sectorId)) {
          return base.filter((id) => id !== sectorId);
        }
        return [...base.slice(-7), sectorId];
      });
    },
    [overlayMode, activeOverlaySectorIds]
  );

  const handleSort = React.useCallback(
    (col) => {
      if (sortBy === col) {
        setSortDir((d) => (d === "desc" ? "asc" : "desc"));
      } else {
        setSortBy(col);
        setSortDir(col === "name" || col === "group" ? "asc" : "desc");
      }
    },
    [sortBy]
  );

  const handleRefreshData = React.useCallback(async () => {
    setRefreshing(true);
    showToast(`正在抓取 ${marketKey === "tw" ? "台股" : "美股"} 最新 3 年盤後還原資料...`);
    try {
      const res = await fetch("/api/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ market: marketKey }),
      });
      const out = await res.json();
      if (!res.ok || !out.ok) {
        throw new Error(out.error || out.stderr || "資料更新失敗");
      }
      await loadMarket(marketKey, true);
      showToast("已更新至最新盤後資料！");
    } catch (err) {
      showToast(`更新失敗：${err.message}`);
    } finally {
      setRefreshing(false);
    }
  }, [marketKey, loadMarket, showToast]);

  return html`
    <div>
      <header class="app-header">
        <div class="header-inner">
          <div class="brand">
            <div class="brand-mark">RS</div>
            <div>
              <div class="brand-title">台美股產業相對強弱監控台</div>
              <div class="brand-sub num">
                ${marketData
                  ? `資料更新：${marketData.updatedAt} ｜ 涵蓋 ${marketData.dateRange.start} ~ ${marketData.dateRange.end}（還原權息）`
                  : "載入市場資料中..."}
              </div>
            </div>
          </div>

          <div class="header-controls">
            <div class="segmented" role="group" aria-label="市場切換">
              <button
                class=${`seg-btn ${marketKey === "tw" ? "active-accent" : ""}`}
                onClick=${() => setMarketKey("tw")}
              >
                🇹🇼 台股 TW
              </button>
              <button
                class=${`seg-btn ${marketKey === "us" ? "active-accent" : ""}`}
                onClick=${() => setMarketKey("us")}
              >
                🇺🇸 美股 US
              </button>
            </div>

            ${marketData &&
            html`
              <div class="segmented" role="group" aria-label="比較基準">
                ${marketData.benchmarks.map(
                  (bm) => html`
                    <button
                      key=${bm.ticker}
                      class=${`seg-btn ${benchmarkTicker === bm.ticker ? "active" : ""}`}
                      onClick=${() => setBenchmarkTicker(bm.ticker)}
                      title=${bm.name}
                    >
                      基準: ${bm.code}
                    </button>
                  `
                )}
              </div>
            `}

            <div class="segmented" role="group" aria-label="族群計算方式">
              <button
                class=${`seg-btn ${aggMode === "equal" ? "active" : ""}`}
                onClick=${() => setAggMode("equal")}
                title="每檔成分股權重相同"
              >
                等權重
              </button>
              <button
                class=${`seg-btn ${aggMode === "median" ? "active" : ""}`}
                onClick=${() => setAggMode("median")}
                title="取中位數排除單檔極端值"
              >
                中位數
              </button>
            </div>

            <button
              class="action-btn"
              onClick=${() => setColorMode((m) => (m === "tw" ? "us" : "tw"))}
              title="切換漲跌顏色習慣"
            >
              ${colorMode === "tw" ? "🔴 紅漲綠跌" : "🟢 綠漲紅跌"}
            </button>

            <button class="action-btn" onClick=${() => setEditorOpen(true)}>
              ${hasLocalApi ? "⚙ 族群管理" : "📋 族群清單"}
            </button>

            ${hasLocalApi &&
            html`
              <button
                class="action-btn primary"
                disabled=${refreshing}
                onClick=${handleRefreshData}
              >
                ${refreshing ? "更新中..." : "↻ 更新資料"}
              </button>
            `}
          </div>
        </div>
      </header>

      <main class="app-main">
        ${loadError &&
        html`
          <div class="panel" style=${{ borderColor: "#f43f5e", color: "#fda4af" }}>
            載入錯誤：${loadError}。請先執行 <code>python3 scripts/fetch_data.py</code> 生成市場資料。
          </div>
        `}

        ${loading && !marketData &&
        html`<div class="panel" style=${{ textAlign: "center", padding: "48px", color: "#94a3b8" }}>
          正在載入 3 年歷史還原權息資料...
        </div>`}

        ${marketData &&
        evaluated &&
        html`
          <!-- Timeline Scrubber & KPI Hero -->
          <section class="panel">
            <${TimelineScrubber}
              dates=${marketData.dates}
              benchmarkSeries=${marketData.prices[benchmarkTicker]}
              benchmarkLabel=${benchmarkMeta.code}
              startIdx=${startIdx}
              endIdx=${endIdx}
              activePreset=${activePreset}
              onChangeRange=${handleChangeRange}
              onSelectPreset=${handleSelectPreset}
            />

            <div class="kpi-grid">
              <div class="kpi-card">
                <div class="kpi-label">
                  <span>基準表現（${benchmarkMeta.name}）</span>
                  <span style=${{ color: "#f59e0b", fontWeight: 700 }}>基準線</span>
                </div>
                <div class=${`kpi-value num ${valClass(evaluated.benchmarkReturn)}`}>
                  ${formatPct(evaluated.benchmarkReturn)}
                </div>
                <div class="kpi-sub num">
                  ${isSingleDay
                    ? `${marketData.dates[endIdx]} 單日（對比前收 ${marketData.dates[baseIdx]}）`
                    : `${marketData.dates[startIdx]} → ${marketData.dates[endIdx]}`}
                </div>
              </div>

              <div class="kpi-card">
                <div class="kpi-label">
                  <span>跑贏 ${benchmarkMeta.code} 族群數</span>
                  <span class="num">${kpis.total ? Math.round((kpis.beatCount / kpis.total) * 100) : 0}%</span>
                </div>
                <div class="kpi-value num" style=${{ color: "#38bdf8" }}>
                  ${kpis.beatCount} <span style=${{ fontSize: "14px", color: "#64748b", fontWeight: 600 }}>/ ${kpis.total} 族群</span>
                </div>
                <div class="kpi-sub">
                  ${kpis.beatCount > kpis.total / 2
                    ? "多數細分族群表現強於大盤基準（資金擴散）"
                    : "多數族群落後基準（資金集中權值或輪動偏弱）"}
                </div>
              </div>

              <div
                class="kpi-card clickable"
                onClick=${() => kpis.best && setSelectedSectorId(kpis.best.id)}
              >
                <div class="kpi-label">
                  <span>區間最強族群</span>
                  <span class="num" style=${{ color: "#94a3b8" }}>
                    vs ${benchmarkMeta.code}: ${formatPct(kpis.best?.alpha)}
                  </span>
                </div>
                <div class=${`kpi-value num ${valClass(kpis.best?.ret)}`}>
                  ${formatPct(kpis.best?.ret)}
                </div>
                <div class="kpi-sub">
                  ${kpis.best ? `${kpis.best.name}（領漲：${kpis.best.leader?.name || "—"}）` : "—"}
                </div>
              </div>

              <div
                class="kpi-card clickable"
                onClick=${() => kpis.worst && setSelectedSectorId(kpis.worst.id)}
              >
                <div class="kpi-label">
                  <span>區間最弱族群</span>
                  <span class="num" style=${{ color: "#94a3b8" }}>
                    vs ${benchmarkMeta.code}: ${formatPct(kpis.worst?.alpha)}
                  </span>
                </div>
                <div class=${`kpi-value num ${valClass(kpis.worst?.ret)}`}>
                  ${formatPct(kpis.worst?.ret)}
                </div>
                <div class="kpi-sub">
                  ${kpis.worst ? `${kpis.worst.name}（最弱：${kpis.worst.laggard?.name || "—"}）` : "—"}
                </div>
              </div>
            </div>
          </section>

          <!-- Filter Strip -->
          <section class="panel filter-bar">
            <div class="filter-pills">
              <button
                class=${`pill ${universeFilter === "all" && groupFilter === "all" ? "active" : ""}`}
                onClick=${() => {
                  setUniverseFilter("all");
                  setGroupFilter("all");
                }}
              >
                全部族群
              </button>
              <button
                class=${`pill ${universeFilter === "tech" ? "active" : ""}`}
                onClick=${() => {
                  setUniverseFilter("tech");
                  setGroupFilter("all");
                }}
              >
                僅看電子/科技
              </button>
              <button
                class=${`pill ${universeFilter === "non_tech" ? "active" : ""}`}
                onClick=${() => {
                  setUniverseFilter("non_tech");
                  setGroupFilter("all");
                }}
              >
                非電輪動池
              </button>
              <button
                class=${`pill ${universeFilter === "hot" ? "active" : ""}`}
                onClick=${() => {
                  setUniverseFilter("hot");
                  setGroupFilter("all");
                }}
              >
                🔥 熱門題材
              </button>

              <span style=${{ color: "#2d3e5e", margin: "0 2px" }}>|</span>

              ${marketData.groups.map(
                (g) => html`
                  <button
                    key=${g.id}
                    class=${`pill ${groupFilter === g.id ? "active" : ""}`}
                    onClick=${() => {
                      setUniverseFilter("all");
                      setGroupFilter((cur) => (cur === g.id ? "all" : g.id));
                    }}
                  >
                    ${g.name}
                  </button>
                `
              )}
            </div>

            <input
              type="search"
              class="search-input"
              placeholder=${marketKey === "tw" ? "搜尋族群或個股（廠務 / 2404）" : "搜尋族群或個股（光通訊 / NVDA）"}
              value=${searchQuery}
              onInput=${(e) => setSearchQuery(e.target.value)}
            />
          </section>

          <!-- Main Analytical Workspace -->
          <section class="workspace-grid">
            <!-- Left: Horizontal Relative Strength Bar Chart -->
            <div class="panel">
              <div class="panel-header">
                <div>
                  <div class="panel-title">
                    <span>族群強弱排行（vs ${benchmarkMeta.code}）</span>
                    <span class="badge-neutral num">${filteredSectors.length} 類</span>
                  </div>
                  <div class="panel-subtitle">
                    橘色虛線為 ${benchmarkMeta.code} 區間表現（${formatPct(evaluated.benchmarkReturn)}）；括號內為超額報酬 Alpha，點擊長條看成分股
                  </div>
                </div>
              </div>

              <${RankingBarChart}
                sectors=${filteredSectors}
                benchmarkReturn=${evaluated.benchmarkReturn}
                benchmarkLabel=${benchmarkMeta.code}
                selectedSectorId=${selectedSector?.id}
                pinnedIds=${activeOverlaySectorIds}
                colorMode=${colorMode}
                onSelectSector=${(id) => setSelectedSectorId(id)}
              />
            </div>

            <!-- Right Stack: Normalized Multi-Line Trend + Constituent Drill-down -->
            <div class="right-stack">
              <div class="panel">
                <div class="panel-header">
                  <div>
                    <div class="panel-title">
                      <span>
                        ${showStocksOnChart && selectedSector
                          ? `${selectedSector.name} 成分股累積報酬走勢`
                          : "多族群累積報酬走勢疊圖（起點歸 0%）"}
                      </span>
                    </div>
                    <div class="panel-subtitle">
                      以 ${marketData.dates[baseIdx]} 收盤為 0%，追蹤各族群與 ${benchmarkMeta.code} 的${isSingleDay ? "單日強弱變化" : "波段分歧點"}
                    </div>
                  </div>

                  <div style=${{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                    <button
                      class=${`preset-btn ${!showStocksOnChart && overlayMode === "auto_extremes" ? "active" : ""}`}
                      onClick=${() => {
                        setShowStocksOnChart(false);
                        setOverlayMode("auto_extremes");
                      }}
                    >
                      強3 + 弱2
                    </button>
                    <button
                      class=${`preset-btn ${!showStocksOnChart && overlayMode === "top5" ? "active" : ""}`}
                      onClick=${() => {
                        setShowStocksOnChart(false);
                        setOverlayMode("top5");
                      }}
                    >
                      Top 5 強勢
                    </button>
                    <button
                      class=${`preset-btn ${!showStocksOnChart && overlayMode === "bottom5" ? "active" : ""}`}
                      onClick=${() => {
                        setShowStocksOnChart(false);
                        setOverlayMode("bottom5");
                      }}
                    >
                      Bottom 5 弱勢
                    </button>
                    ${showStocksOnChart &&
                    html`
                      <button
                        class="preset-btn active"
                        onClick=${() => setShowStocksOnChart(false)}
                      >
                        ← 回到族群疊圖
                      </button>
                    `}
                  </div>
                </div>

                <div class="chip-row">
                  <span class="sector-chip" style=${{ borderColor: "rgba(245,158,11,0.55)" }}>
                    <span class="dot" style=${{ background: "#f59e0b" }}></span>
                    <span>${benchmarkMeta.code} (基準)</span>
                  </span>
                  ${trendSeriesItems.map(
                    (item) => html`
                      <span
                        key=${item.id}
                        class="sector-chip"
                        onClick=${() => {
                          if (!showStocksOnChart) handleTogglePin(item.id);
                        }}
                        title=${showStocksOnChart ? item.name : "點擊移除此條折線"}
                      >
                        <span class="dot" style=${{ background: item.color }}></span>
                        <span>${item.name}</span>
                        ${!showStocksOnChart && html`<span class="close-x">×</span>`}
                      </span>
                    `
                  )}
                </div>

                <${TrendOverlayChart}
                  dates=${windowDates}
                  benchmarkLabel=${benchmarkMeta.code}
                  benchmarkCurve=${evaluated.benchmarkCurve}
                  seriesItems=${trendSeriesItems}
                  colorMode=${colorMode}
                />
              </div>

              <${DrilldownPanel}
                sector=${selectedSector}
                benchmarkLabel=${benchmarkMeta.code}
                benchmarkReturn=${evaluated.benchmarkReturn}
                currency=${marketData.currency}
                isPinned=${selectedSector ? activeOverlaySectorIds.includes(selectedSector.id) : false}
                showStocksOnChart=${showStocksOnChart}
                onTogglePin=${handleTogglePin}
                onToggleShowStocks=${() => setShowStocksOnChart((v) => !v)}
              />
            </div>
          </section>

          <!-- Full Expandable Leaderboard Table -->
          <${SectorLeaderboard}
            sectors=${filteredSectors}
            benchmarkLabel=${benchmarkMeta.code}
            selectedSectorId=${selectedSector?.id}
            pinnedIds=${activeOverlaySectorIds}
            sortBy=${sortBy}
            sortDir=${sortDir}
            onSort=${handleSort}
            onSelectSector=${(id) => setSelectedSectorId(id)}
            onTogglePin=${handleTogglePin}
          />
        `}
      </main>

      <${SectorEditorModal}
        isOpen=${editorOpen}
        hasLocalApi=${hasLocalApi}
        marketData=${marketData}
        onClose=${() => setEditorOpen(false)}
        onSaved=${(andRefresh) => {
          showToast("族群設定已儲存至 config/sectors.json");
          if (andRefresh) handleRefreshData();
        }}
      />

      ${toastMsg && html`<div class="toast">${toastMsg}</div>`}
    </div>
  `;
}

ReactDOM.createRoot(document.getElementById("root")).render(html`<${App} />`);
