import { findDateIndex, formatPct, formatPrice } from "./metrics.js";

const React = window.React;
const htm = window.htm;
const html = htm.bind(React.createElement);

export function valClass(v) {
  if (v == null || Math.abs(v) < 0.005) return "txt-flat";
  return v > 0 ? "txt-up" : "txt-down";
}

export function badgeClass(v) {
  if (v == null || Math.abs(v) < 0.005) return "badge-neutral";
  return v > 0 ? "badge-up" : "badge-down";
}

/**
 * Interactive Dual-Handle Timeline Scrubber with Embedded 3-Year Benchmark Sparkline.
 * Supports dragging left handle, right handle, sliding the entire window, or clicking/dragging to paint a range.
 */
export function TimelineScrubber({
  dates,
  benchmarkSeries,
  benchmarkLabel,
  startIdx,
  endIdx,
  activePreset,
  onChangeRange,
  onSelectPreset,
}) {
  const wrapRef = React.useRef(null);
  const [dragMode, setDragMode] = React.useState(null); // 'left' | 'right' | 'window' | 'brush'
  const dragOriginRef = React.useRef(null);

  const n = dates.length;
  const maxIdx = Math.max(1, n - 1);
  const isSingleDay = startIdx === endIdx;
  const effectiveBaseIdx = isSingleDay ? Math.max(0, startIdx - 1) : startIdx;

  const leftPct = (effectiveBaseIdx / maxIdx) * 100;
  const rightPct = (endIdx / maxIdx) * 100;

  // Build normalized SVG polyline for benchmark price history
  const svgPath = React.useMemo(() => {
    if (!benchmarkSeries || !benchmarkSeries.length) return { line: "", area: "" };
    let minV = Infinity;
    let maxV = -Infinity;
    for (const v of benchmarkSeries) {
      if (v != null) {
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
    if (!Number.isFinite(minV) || maxV === minV) return { line: "", area: "" };

    const W = 1000;
    const H = 76;
    const padY = 8;
    const pts = [];
    for (let i = 0; i < benchmarkSeries.length; i++) {
      const v = benchmarkSeries[i];
      if (v == null) continue;
      const x = (i / maxIdx) * W;
      const y = H - padY - ((v - minV) / (maxV - minV)) * (H - padY * 2);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    if (!pts.length) return { line: "", area: "" };
    const line = `M ${pts.join(" L ")}`;
    const firstX = pts[0].split(",")[0];
    const lastX = pts[pts.length - 1].split(",")[0];
    const area = `${line} L ${lastX},${H} L ${firstX},${H} Z`;
    return { line, area };
  }, [benchmarkSeries, maxIdx]);

  const clientXToIdx = React.useCallback(
    (clientX) => {
      const el = wrapRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return Math.round(ratio * maxIdx);
    },
    [maxIdx]
  );

  React.useEffect(() => {
    if (!dragMode) return;

    const handleMove = (e) => {
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const idx = clientXToIdx(clientX);
      const origin = dragOriginRef.current;
      if (!origin) return;

      if (dragMode === "left") {
        const nextStart = Math.min(idx, origin.endIdx);
        onChangeRange(Math.max(0, nextStart), origin.endIdx, null);
      } else if (dragMode === "right") {
        const nextEnd = Math.max(idx, origin.startIdx);
        onChangeRange(origin.startIdx, Math.min(maxIdx, nextEnd), null);
      } else if (dragMode === "window") {
        const delta = idx - origin.anchorIdx;
        const span = origin.endIdx - origin.startIdx;
        let nextStart = origin.startIdx + delta;
        let nextEnd = nextStart + span;
        const minStart = span === 0 ? 1 : 0;
        if (nextStart < minStart) {
          nextStart = minStart;
          nextEnd = nextStart + span;
        }
        if (nextEnd > maxIdx) {
          nextEnd = maxIdx;
          nextStart = Math.max(minStart, maxIdx - span);
        }
        onChangeRange(nextStart, nextEnd, null);
      } else if (dragMode === "brush") {
        const a = Math.min(origin.anchorIdx, idx);
        const b = Math.max(origin.anchorIdx, idx);
        if (b >= a) onChangeRange(b === a ? Math.max(1, a) : a, Math.max(1, b), null);
      }
    };

    const handleUp = () => {
      setDragMode(null);
      dragOriginRef.current = null;
    };

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
    window.addEventListener("touchmove", handleMove, { passive: false });
    window.addEventListener("touchend", handleUp);
    return () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
      window.removeEventListener("touchmove", handleMove);
      window.removeEventListener("touchend", handleUp);
    };
  }, [dragMode, clientXToIdx, maxIdx, onChangeRange]);

  const startDrag = (mode, e) => {
    e.stopPropagation();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    dragOriginRef.current = {
      startIdx,
      endIdx,
      anchorIdx: clientXToIdx(clientX),
    };
    setDragMode(mode);
  };

  const presets = ["1D", "2D", "3D", "5D", "10D", "20D", "60D", "120D", "MTD", "YTD", "1Y", "3Y"];
  const startDate = dates[startIdx] || "";
  const endDate = dates[endIdx] || "";
  const prevCloseDate = dates[effectiveBaseIdx] || "";
  const tradingDays = endIdx - effectiveBaseIdx;

  const shiftWindow = (delta) => {
    const span = endIdx - startIdx;
    const minStart = span === 0 ? 1 : 0;
    let nextStart = startIdx + delta;
    let nextEnd = endIdx + delta;
    if (nextStart < minStart) {
      nextStart = minStart;
      nextEnd = nextStart + span;
    }
    if (nextEnd > maxIdx) {
      nextEnd = maxIdx;
      nextStart = Math.max(minStart, nextEnd - span);
    }
    onChangeRange(nextStart, nextEnd, null);
  };

  // Axis ticks along the 3-year scrubber
  const axisLabels = React.useMemo(() => {
    if (n < 5) return [];
    const count = 6;
    const out = [];
    for (let i = 0; i <= count; i++) {
      const idx = Math.round((i / count) * maxIdx);
      out.push(dates[idx]?.slice(0, 7) || "");
    }
    return out;
  }, [dates, n, maxIdx]);

  return html`
    <div>
      <div class="timeline-top">
        <div class="date-inputs">
          <span style=${{ fontSize: "12.5px", color: "#94a3b8", fontWeight: 600 }}>自訂區間</span>
          <input
            type="date"
            class="date-picker num"
            aria-label="起始日期"
            min=${dates[0] || ""}
            max=${dates[n - 1] || ""}
            value=${startDate}
            onChange=${(e) => {
              if (!e.target.value) return;
              const idx = findDateIndex(dates, e.target.value, true);
              if (idx >= endIdx) {
                const single = Math.max(1, idx);
                onChangeRange(single, single, null);
              } else {
                onChangeRange(idx, endIdx, null);
              }
            }}
          />
          <span style=${{ color: "#64748b", fontWeight: 700 }}>→</span>
          <input
            type="date"
            class="date-picker num"
            aria-label="結束日期"
            min=${dates[0] || ""}
            max=${dates[n - 1] || ""}
            value=${endDate}
            onChange=${(e) => {
              if (!e.target.value) return;
              const idx = findDateIndex(dates, e.target.value, true);
              if (idx <= startIdx) {
                const single = Math.max(1, idx);
                onChangeRange(single, single, null);
              } else {
                onChangeRange(startIdx, idx, null);
              }
            }}
          />
          <div class="step-group" role="group" aria-label="逐日平移區間">
            <button
              class="step-btn"
              disabled=${startIdx <= (isSingleDay ? 1 : 0)}
              onClick=${() => shiftWindow(-1)}
              title="區間往前移動 1 個交易日"
            >
              ◀
            </button>
            <button
              class="step-btn"
              disabled=${endIdx >= maxIdx}
              onClick=${() => shiftWindow(1)}
              title="區間往後移動 1 個交易日"
            >
              ▶
            </button>
          </div>
          <span class="days-pill num">
            ${isSingleDay
              ? `單日（對比前收 ${prevCloseDate.slice(5)}）`
              : `${tradingDays} 個交易日`}
          </span>
          <span class="timeline-hint" style=${{ fontSize: "11.5px", color: "#64748b" }}>
            （起訖選同一天即可看單日漲跌；點 ◀ ▶ 逐日切換）
          </span>
        </div>

        <div class="preset-group">
          ${presets.map(
            (p) => html`
              <button
                key=${p}
                class=${`preset-btn ${activePreset === p ? "active" : ""}`}
                onClick=${() => onSelectPreset(p)}
              >
                ${p}
              </button>
            `
          )}
        </div>
      </div>

      <div
        ref=${wrapRef}
        class="scrubber-wrap"
        onMouseDown=${(e) => startDrag("brush", e)}
        onTouchStart=${(e) => startDrag("brush", e)}
      >
        <svg class="scrubber-svg" viewBox="0 0 1000 76" preserveAspectRatio="none">
          <defs>
            <linearGradient id="bmFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.32" />
              <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.02" />
            </linearGradient>
          </defs>
          ${svgPath.area && html`<path d=${svgPath.area} fill="url(#bmFill)" />`}
          ${svgPath.line &&
          html`<path d=${svgPath.line} fill="none" stroke="#f59e0b" stroke-width="1.6" />`}
        </svg>

        <div class="scrubber-mask-left" style=${{ left: 0, width: `${leftPct}%` }}></div>
        <div
          class="scrubber-mask-right"
          style=${{ left: `${rightPct}%`, right: 0 }}
        ></div>

        <div
          class="scrubber-window"
          style=${{
            left: `${leftPct}%`,
            width: `${Math.max(0.5, rightPct - leftPct)}%`,
            minWidth: "6px",
          }}
          onMouseDown=${(e) => startDrag("window", e)}
          onTouchStart=${(e) => startDrag("window", e)}
          title="拖動整個區間平移時間軸"
        ></div>

        <div
          class=${`scrubber-handle ${dragMode === "left" ? "dragging" : ""}`}
          style=${{ left: `${leftPct}%` }}
          onMouseDown=${(e) => startDrag("left", e)}
          onTouchStart=${(e) => startDrag("left", e)}
          title=${`起點：${startDate}`}
        ></div>

        <div
          class=${`scrubber-handle ${dragMode === "right" ? "dragging" : ""}`}
          style=${{ left: `${rightPct}%` }}
          onMouseDown=${(e) => startDrag("right", e)}
          onTouchStart=${(e) => startDrag("right", e)}
          title=${`終點：${endDate}`}
        ></div>
      </div>

      <div class="scrubber-axis num">
        ${axisLabels.map((lbl, idx) => html`<span key=${idx}>${lbl}</span>`)}
      </div>
    </div>
  `;
}

/**
 * Drill-down Panel for the Selected Sector's Key Players.
 */
export function DrilldownPanel({
  sector,
  benchmarkLabel,
  benchmarkReturn,
  currency,
  isPinned,
  showStocksOnChart,
  onTogglePin,
  onToggleShowStocks,
}) {
  if (!sector) {
    return html`
      <div class="panel">
        <div class="panel-title">成分股明細</div>
        <div style=${{ color: "#64748b", padding: "24px 0", textAlign: "center" }}>
          點擊左側任一族群長條或下方表格列，即可檢視該族群的 Key Players 個別漲跌貢獻。
        </div>
      </div>
    `;
  }

  const sortedStocks = [...sector.stocks].sort((a, b) => (b.ret ?? -9999) - (a.ret ?? -9999));
  const maxAbs = Math.max(
    3,
    ...sortedStocks.map((s) => (s.ret != null ? Math.abs(s.ret) : 0))
  );

  return html`
    <div class="panel">
      <div class="panel-header">
        <div>
          <div class="panel-title">
            <span>${sector.name}</span>
            <span class="badge-neutral">${sector.groupName}</span>
            ${sector.hot && html`<span class="badge-hot">熱門</span>`}
          </div>
          <div class="panel-subtitle" style=${{ marginTop: "3px" }}>
            ${sector.description || ""}
          </div>
        </div>

        <div style=${{ display: "flex", gap: "6px", alignItems: "center" }}>
          <button
            class=${`action-btn ${showStocksOnChart ? "primary" : ""}`}
            onClick=${onToggleShowStocks}
            title="將此族群的 3-4 家成分股直接畫在上方走勢圖上比較"
          >
            ${showStocksOnChart ? "✓ 走勢圖顯示成分股" : "走勢圖展開成分股"}
          </button>
          <button
            class=${`action-btn ${isPinned ? "primary" : ""}`}
            onClick=${() => onTogglePin(sector.id)}
          >
            ${isPinned ? "✓ 已疊圖" : "+ 加入疊圖"}
          </button>
        </div>
      </div>

      <div
        style=${{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: "8px",
          marginBottom: "12px",
        }}
      >
        <div class="kpi-card">
          <div class="kpi-label">等權重平均</div>
          <div class=${`kpi-value num ${valClass(sector.eqRet)}`} style=${{ fontSize: "17px" }}>
            ${formatPct(sector.eqRet)}
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">中位數報酬</div>
          <div class=${`kpi-value num ${valClass(sector.medRet)}`} style=${{ fontSize: "17px" }}>
            ${formatPct(sector.medRet)}
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">相對 ${benchmarkLabel}</div>
          <div class=${`kpi-value num ${valClass(sector.alpha)}`} style=${{ fontSize: "17px" }}>
            ${formatPct(sector.alpha)}
          </div>
        </div>
      </div>

      ${sector.partialCount > 0 &&
      html`
        <div
          style=${{
            fontSize: "11.5px",
            color: "#fbbf24",
            background: "rgba(245,158,11,0.1)",
            border: "1px solid rgba(245,158,11,0.28)",
            borderRadius: "7px",
            padding: "6px 10px",
            marginBottom: "10px",
          }}
        >
          提示：此區間起點早於部分新上市／分拆成分股的掛牌日，族群均值已自動排除未掛牌標的避免失真。
        </div>
      `}

      <div class="stock-list">
        ${sortedStocks.map((st) => {
          const pctWidth = st.ret != null ? Math.min(50, (Math.abs(st.ret) / maxAbs) * 50) : 0;
          const barLeft = st.ret != null && st.ret >= 0 ? 50 : 50 - pctWidth;
          const barColor =
            st.ret == null
              ? "#475569"
              : st.ret >= 0
              ? "var(--up-color)"
              : "var(--down-color)";

          return html`
            <div key=${st.ticker} class="stock-row">
              <div>
                <div class="stock-name">
                  <span>${st.name}</span>
                  <span class="stock-code num">${st.code}</span>
                  ${st.otherSectors?.length > 0 &&
                  html`<span
                    class="badge-overlap"
                    title=${`此成分股同時歸屬：${st.otherSectors.join("、")}（留意重複訊號）`}
                  >
                    跨: ${st.otherSectors.join(" / ")}
                  </span>`}
                  ${st.missingStart &&
                  html`<span class="badge-hot" title=${`首筆資料：${st.firstDate || ""}`}>
                    晚於起點上市
                  </span>`}
                </div>
                <div style=${{ fontSize: "11.5px", color: "#64748b" }} class="num">
                  最新收盤：${currency === "USD" ? "$" : ""}${formatPrice(st.latestClose)}
                </div>
              </div>

              <div class="text-right num">
                <span class=${badgeClass(st.ret)}>${formatPct(st.ret)}</span>
              </div>

              <div class="stock-row-bar">
                <div class="mini-bar-track">
                  <div class="mini-bar-zero"></div>
                  ${st.ret != null &&
                  html`
                    <div
                      class="mini-bar-fill"
                      style=${{
                        left: `${barLeft}%`,
                        width: `${Math.max(1.5, pctWidth)}%`,
                        background: barColor,
                      }}
                    ></div>
                  `}
                </div>
              </div>

              <div class="text-right num stock-row-alpha" style=${{ fontSize: "12px" }}>
                <span style=${{ color: "#64748b", marginRight: "4px" }}>vs ${benchmarkLabel}</span>
                <span class=${valClass(st.alpha)} style=${{ fontWeight: 700 }}>
                  ${formatPct(st.alpha)}
                </span>
              </div>
            </div>
          `;
        })}
      </div>
    </div>
  `;
}

/**
 * Full Sortable Leaderboard Table.
 */
export function SectorLeaderboard({
  sectors,
  benchmarkLabel,
  selectedSectorId,
  pinnedIds,
  sortBy,
  sortDir,
  onSort,
  onSelectSector,
  onTogglePin,
}) {
  const arrow = (key) => (sortBy === key ? (sortDir === "desc" ? " ↓" : " ↑") : "");

  return html`
    <div class="panel">
      <div class="panel-header">
        <div class="panel-title">
          <span>完整族群強弱明細表</span>
          <span class="badge-neutral num">${sectors.length} 個細分族群</span>
        </div>
        <div class="panel-subtitle">點擊任意列展開成分股；勾選左側核取方塊加入走勢疊圖</div>
      </div>

      <div class="table-wrap">
        <table class="leaderboard">
          <thead>
            <tr>
              <th style=${{ width: "42px" }}>#</th>
              <th style=${{ width: "54px" }}>疊圖</th>
              <th onClick=${() => onSort("name")}>細分族群${arrow("name")}</th>
              <th onClick=${() => onSort("group")}>大類${arrow("group")}</th>
              <th class="text-right" onClick=${() => onSort("ret")}>
                區間漲跌幅${arrow("ret")}
              </th>
              <th class="text-right" onClick=${() => onSort("alpha")}>
                相對 ${benchmarkLabel}${arrow("alpha")}
              </th>
              <th>領漲 / 最弱 Key Player</th>
              <th>成分股一覽</th>
            </tr>
          </thead>
          <tbody>
            ${sectors.map((s, idx) => {
              const isSelected = s.id === selectedSectorId;
              const isPinned = pinnedIds.includes(s.id);
              return html`
                <tr
                  key=${s.id}
                  class=${isSelected ? "selected-row" : ""}
                  onClick=${() => onSelectSector(s.id)}
                >
                  <td class="num" style=${{ color: "#64748b", fontWeight: 600 }}>${idx + 1}</td>
                  <td
                    onClick=${(e) => {
                      e.stopPropagation();
                      onTogglePin(s.id);
                    }}
                  >
                    <input
                      type="checkbox"
                      checked=${isPinned}
                      onChange=${() => {}}
                      style=${{ accentColor: "#38bdf8", cursor: "pointer" }}
                    />
                  </td>
                  <td style=${{ whiteSpace: "nowrap" }}>
                    <div style=${{ fontWeight: 700, display: "flex", alignItems: "center", gap: "6px" }}>
                      <span>${s.name}</span>
                      ${s.hot && html`<span class="badge-hot">熱門</span>`}
                    </div>
                  </td>
                  <td><span class="badge-neutral">${s.groupName}</span></td>
                  <td class="text-right num">
                    <span class=${badgeClass(s.ret)}>${formatPct(s.ret)}</span>
                  </td>
                  <td
                    class=${`text-right num ${valClass(s.alpha)}`}
                    style=${{ fontWeight: 700 }}
                  >
                    ${formatPct(s.alpha)}
                  </td>
                  <td class="num" style=${{ fontSize: "12px", whiteSpace: "nowrap" }}>
                    ${s.leader
                      ? html`
                          <span class=${valClass(s.leader.ret)} style=${{ fontWeight: 700 }}>
                            ▲ ${s.leader.name} ${formatPct(s.leader.ret)}
                          </span>
                        `
                      : "—"}
                    ${s.laggard && s.laggard.ticker !== s.leader?.ticker
                      ? html`
                          <span style=${{ color: "#475569", margin: "0 6px" }}>/</span>
                          <span class=${valClass(s.laggard.ret)}>
                            ▼ ${s.laggard.name} ${formatPct(s.laggard.ret)}
                          </span>
                        `
                      : ""}
                  </td>
                  <td>
                    <div class="stock-tags">
                      ${s.stocks.map(
                        (st) => html`
                          <span
                            key=${st.ticker}
                            class=${`stock-mini-tag num ${st.otherSectors?.length ? "overlap" : ""}`}
                            title=${st.otherSectors?.length ? `跨族群重複股，同時屬於：${st.otherSectors.join("、")}` : ""}
                          >
                            <span>${st.name}</span>
                            ${st.otherSectors?.length > 0 && html`<span class="overlap-dot">跨</span>`}
                            <span class=${valClass(st.ret)} style=${{ fontWeight: 700 }}>
                              ${formatPct(st.ret)}
                            </span>
                          </span>
                        `
                      )}
                    </div>
                  </td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/**
 * Sector Config Editor Modal (view/edit config/sectors.json and persist via /api/sectors).
 */
export function SectorEditorModal({ isOpen, hasLocalApi, marketData, onClose, onSaved }) {
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!isOpen) return;
    setError("");
    if (!hasLocalApi) return;
    fetch("/api/config")
      .then((r) => {
        if (!r.ok) throw new Error("需透過本機 server.py 執行才支援線上編輯儲存");
        return r.json();
      })
      .then((cfg) => setText(JSON.stringify(cfg, null, 2)))
      .catch((err) => setError(err.message));
  }, [isOpen, hasLocalApi]);

  if (!isOpen) return null;

  if (!hasLocalApi && marketData) {
    const groupsById = Object.fromEntries((marketData.groups || []).map((g) => [g.id, g.name]));
    return html`
      <div class="modal-backdrop" onClick=${onClose}>
        <div class="modal-card" onClick=${(e) => e.stopPropagation()}>
          <div class="modal-head">
            <div>
              <div style=${{ fontWeight: 700, fontSize: "15px" }}>
                ${marketData.label} 細分族群與 Key Players 清單（共 ${marketData.sectors.length} 類）
              </div>
              <div style=${{ fontSize: "12px", color: "#94a3b8", marginTop: "2px" }}>
                雲端靜態版每日收盤後由 GitHub Actions 自動更新；若要調整族群，直接在 GitHub 編輯 config/sectors.json 即可自動重新部署。
              </div>
            </div>
            <button class="action-btn" onClick=${onClose}>關閉</button>
          </div>
          <div class="modal-body">
            ${marketData.sectors.map(
              (sec) => html`
                <div
                  key=${sec.id}
                  style=${{
                    background: "#0c1322",
                    border: "1px solid #1f2b42",
                    borderRadius: "8px",
                    padding: "9px 12px",
                  }}
                >
                  <div style=${{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span style=${{ fontWeight: 700 }}>${sec.name}</span>
                    <span class="badge-neutral">${groupsById[sec.group] || sec.group}</span>
                    <span style=${{ fontSize: "12px", color: "#94a3b8" }}>${sec.description || ""}</span>
                  </div>
                  <div class="stock-tags" style=${{ marginTop: "6px" }}>
                    ${sec.stocks.map(
                      (st) => html`
                        <span key=${st.ticker} class="stock-mini-tag num">
                          <span>${st.name}</span>
                          <span style=${{ color: "#64748b" }}>${st.code}</span>
                        </span>
                      `
                    )}
                  </div>
                </div>
              `
            )}
          </div>
        </div>
      </div>
    `;
  }

  const handleSave = async (andRefresh) => {
    setError("");
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      setError(`JSON 格式錯誤：${e.message}`);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/sectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const out = await res.json();
      if (!res.ok || !out.ok) throw new Error(out.error || "儲存失敗");
      onSaved(andRefresh);
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return html`
    <div class="modal-backdrop" onClick=${onClose}>
      <div class="modal-card" onClick=${(e) => e.stopPropagation()}>
        <div class="modal-head">
          <div>
            <div style=${{ fontWeight: 700, fontSize: "15px" }}>族群與成分股設定檔（config/sectors.json）</div>
            <div style=${{ fontSize: "12px", color: "#94a3b8", marginTop: "2px" }}>
              可自由增刪細分族群、調整 Key Players（上市加 .TW、上櫃加 .TWO、美股直接填代號），儲存後更新資料即生效。
            </div>
          </div>
          <button class="action-btn" onClick=${onClose}>關閉</button>
        </div>

        <div class="modal-body">
          ${error &&
          html`<div
            style=${{
              color: "#fda4af",
              background: "rgba(244,63,94,0.12)",
              border: "1px solid rgba(244,63,94,0.35)",
              padding: "8px 12px",
              borderRadius: "8px",
              fontSize: "12.5px",
            }}
          >
            ${error}
          </div>`}
          <textarea
            class="json-editor"
            value=${text}
            onChange=${(e) => setText(e.target.value)}
            spellcheck="false"
          ></textarea>
        </div>

        <div class="modal-foot">
          <span style=${{ fontSize: "12px", color: "#64748b" }}>
            若新增了新股票代號，請點選「儲存並重新抓取資料」
          </span>
          <div style=${{ display: "flex", gap: "8px" }}>
            <button class="action-btn" disabled=${saving} onClick=${() => handleSave(false)}>
              僅儲存設定
            </button>
            <button
              class="action-btn primary"
              disabled=${saving}
              onClick=${() => handleSave(true)}
            >
              ${saving ? "儲存中..." : "儲存並重新抓取資料"}
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}
