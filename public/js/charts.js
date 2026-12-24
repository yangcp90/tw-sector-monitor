import { formatPct } from "./metrics.js";

const React = window.React;
const htm = window.htm;
const html = htm.bind(React.createElement);
const echarts = window.echarts;

export const LINE_PALETTE = [
  "#38bdf8", // sky
  "#f472b6", // pink
  "#a78bfa", // violet
  "#fb923c", // orange
  "#2dd4bf", // teal
  "#facc15", // yellow
  "#60a5fa", // blue
  "#c084fc", // purple
];

function getColors(colorMode) {
  const isUS = colorMode === "us";
  return {
    up: isUS ? "#22c55e" : "#f43f5e",
    down: isUS ? "#f43f5e" : "#22c55e",
    upSoft: isUS ? "rgba(34,197,94,0.85)" : "rgba(244,63,94,0.85)",
    downSoft: isUS ? "rgba(244,63,94,0.85)" : "rgba(34,197,94,0.85)",
  };
}

/**
 * Horizontal Bar Chart showing every filtered sector's return vs Benchmark vertical line.
 */
export function RankingBarChart({
  sectors,
  benchmarkReturn,
  benchmarkLabel,
  selectedSectorId,
  pinnedIds,
  colorMode,
  onSelectSector,
}) {
  const containerRef = React.useRef(null);
  const chartRef = React.useRef(null);
  const [isCompact, setIsCompact] = React.useState(
    typeof window !== "undefined" ? window.innerWidth < 640 : false
  );

  const validSectors = React.useMemo(
    () => sectors.filter((s) => s.ret != null),
    [sectors]
  );

  // Reverse so strongest appears at top of horizontal bar chart
  const ordered = React.useMemo(() => [...validSectors].reverse(), [validSectors]);
  const chartHeight = Math.max(320, ordered.length * (isCompact ? 27 : 29) + 64);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || !echarts) return;
    if (!chartRef.current) {
      chartRef.current = echarts.init(el, null, { renderer: "canvas" });
    }

    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width || el.clientWidth;
      setIsCompact(w < 540);
      if (chartRef.current) chartRef.current.resize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
    };
  }, []);

  React.useEffect(() => {
    return () => {
      if (chartRef.current) {
        chartRef.current.dispose();
        chartRef.current = null;
      }
    };
  }, []);

  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.resize();

    const palette = getColors(colorMode);
    const categories = ordered.map((s) => s.name);

    const data = ordered.map((s) => {
      const isSelected = s.id === selectedSectorId;
      const isPinned = pinnedIds.includes(s.id);
      const isBeat = benchmarkReturn != null ? s.ret >= benchmarkReturn : s.ret >= 0;
      const baseColor = s.ret >= 0 ? palette.upSoft : palette.downSoft;
      return {
        value: Number(s.ret.toFixed(2)),
        sectorId: s.id,
        sector: s,
        itemStyle: {
          color: baseColor,
          opacity: isSelected ? 1 : isPinned ? 0.92 : isBeat ? 0.84 : 0.72,
          borderColor: isSelected ? "#38bdf8" : isPinned ? "#e2e8f0" : "transparent",
          borderWidth: isSelected ? 2 : isPinned ? 1 : 0,
          borderRadius: s.ret >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4],
        },
      };
    });

    // Determine nice x-axis bounds so labels and benchmark line always have breathing room
    const vals = ordered.map((s) => s.ret);
    if (benchmarkReturn != null) vals.push(benchmarkReturn);
    const minV = vals.length ? Math.min(0, ...vals) : -5;
    const maxV = vals.length ? Math.max(0, ...vals) : 5;
    const span = Math.max(2, maxV - minV);
    const pad = span * 0.22;

    const option = {
      animationDuration: 220,
      animationEasing: "cubicOut",
      grid: {
        left: isCompact ? 114 : 152,
        right: isCompact ? 58 : 92,
        top: 34,
        bottom: 24,
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow", shadowStyle: { color: "rgba(56,189,248,0.06)" } },
        backgroundColor: "#0e1627",
        borderColor: "#2d3e5e",
        borderWidth: 1,
        textStyle: { color: "#f1f5f9", fontSize: 12.5 },
        formatter: (params) => {
          const item = params[0]?.data;
          if (!item || !item.sector) return "";
          const s = item.sector;
          const retColor = s.ret >= 0 ? palette.up : palette.down;
          const alphaColor = s.alpha != null ? (s.alpha >= 0 ? palette.up : palette.down) : "#94a3b8";
          const stockLines = s.stocks
            .map((st) => {
              const c = st.ret == null ? "#64748b" : st.ret >= 0 ? palette.up : palette.down;
              const overlapTag =
                st.otherSectors && st.otherSectors.length
                  ? ` <span style="color:#a78bfa;font-size:10.5px">[跨]</span>`
                  : "";
              return `<div style="display:flex;justify-content:space-between;gap:16px;font-size:12px;">
                <span style="color:#cbd5e1">${st.name} <span style="color:#64748b">${st.code}</span>${overlapTag}</span>
                <span style="color:${c};font-weight:700;font-variant-numeric:tabular-nums">${formatPct(st.ret)}</span>
              </div>`;
            })
            .join("");
          return `<div style="min-width:210px">
            <div style="font-weight:700;font-size:13.5px;margin-bottom:4px">${s.name} <span style="font-size:11px;color:#94a3b8;font-weight:500">${s.groupName}</span></div>
            <div style="display:flex;justify-content:space-between;gap:14px;margin-bottom:2px">
              <span style="color:#94a3b8">族群漲跌</span>
              <span style="color:${retColor};font-weight:800">${formatPct(s.ret)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;gap:14px;margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid #1f2b42">
              <span style="color:#94a3b8">相對 ${benchmarkLabel}</span>
              <span style="color:${alphaColor};font-weight:700">${formatPct(s.alpha)}</span>
            </div>
            ${stockLines}
            <div style="margin-top:6px;font-size:11px;color:#64748b">點擊長條檢視成分股明細</div>
          </div>`;
        },
      },
      xAxis: {
        type: "value",
        min: Number((minV - pad).toFixed(1)),
        max: Number((maxV + pad).toFixed(1)),
        axisLabel: {
          color: "#64748b",
          fontSize: 11,
          formatter: (v) => `${v > 0 ? "+" : ""}${v}%`,
        },
        splitLine: {
          lineStyle: { color: "rgba(31,43,66,0.7)", type: "dashed" },
        },
        axisLine: { show: false },
      },
      yAxis: {
        type: "category",
        data: categories,
        axisLine: { lineStyle: { color: "#1f2b42" } },
        axisTick: { show: false },
        axisLabel: {
          color: (val) => {
            const match = ordered.find((s) => s.name === val);
            if (match && match.id === selectedSectorId) return "#38bdf8";
            return "#cbd5e1";
          },
          fontWeight: (val) => {
            const match = ordered.find((s) => s.name === val);
            return match && match.id === selectedSectorId ? "bold" : "normal";
          },
          fontSize: isCompact ? 11 : 12,
          width: isCompact ? 106 : 142,
          overflow: "truncate",
        },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: isCompact ? 15 : 18,
          data,
          label: {
            show: true,
            position: "right",
            distance: 5,
            fontSize: isCompact ? 10.5 : 11.5,
            fontWeight: 600,
            color: "#cbd5e1",
            formatter: (params) => {
              const s = params.data.sector;
              if (isCompact) return formatPct(s.ret);
              const alphaStr = s.alpha != null ? ` (${formatPct(s.alpha)})` : "";
              return `${formatPct(s.ret)}${alphaStr}`;
            },
          },
          markLine:
            benchmarkReturn != null
              ? {
                  symbol: ["none", "none"],
                  silent: true,
                  animation: false,
                  lineStyle: {
                    color: "#f59e0b",
                    width: 2,
                    type: "dashed",
                  },
                  label: {
                    show: true,
                    position: "end",
                    formatter: `${benchmarkLabel} ${formatPct(benchmarkReturn)}`,
                    backgroundColor: "rgba(245, 158, 11, 0.16)",
                    borderColor: "rgba(245, 158, 11, 0.55)",
                    borderWidth: 1,
                    borderRadius: 4,
                    padding: [3, 7],
                    color: "#fbbf24",
                    fontSize: 11.5,
                    fontWeight: 700,
                    distance: 6,
                  },
                  data: [{ xAxis: Number(benchmarkReturn.toFixed(2)) }],
                }
              : undefined,
        },
      ],
    };

    chart.setOption(option, true);
    chart.off("click");
    chart.on("click", (params) => {
      if (params?.data?.sectorId) {
        onSelectSector(params.data.sectorId);
      }
    });
  }, [ordered, benchmarkReturn, benchmarkLabel, selectedSectorId, pinnedIds, colorMode, isCompact, onSelectSector]);

  return html`<div
    ref=${containerRef}
    class="chart-box"
    style=${{ height: `${chartHeight}px` }}
  ></div>`;
}

/**
 * Multi-line Normalized Cumulative Return Overlay Chart (anchored to 0% at startDate).
 */
export function TrendOverlayChart({
  dates,
  benchmarkLabel,
  benchmarkCurve,
  seriesItems,
  colorMode,
}) {
  const containerRef = React.useRef(null);
  const chartRef = React.useRef(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || !echarts) return;
    if (!chartRef.current) {
      chartRef.current = echarts.init(el, null, { renderer: "canvas" });
    }
    const ro = new ResizeObserver(() => {
      if (chartRef.current) chartRef.current.resize();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, []);

  React.useEffect(() => {
    return () => {
      if (chartRef.current) {
        chartRef.current.dispose();
        chartRef.current = null;
      }
    };
  }, []);

  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const palette = getColors(colorMode);

    const series = [
      {
        name: `${benchmarkLabel} (基準)`,
        type: "line",
        data: benchmarkCurve.map((v) => (v == null ? null : Number(v.toFixed(2)))),
        showSymbol: false,
        smooth: false,
        z: 10,
        lineStyle: {
          color: "#f59e0b",
          width: 2.6,
          type: "dashed",
        },
        itemStyle: { color: "#f59e0b" },
      },
      ...seriesItems.map((item, idx) => ({
        name: item.name,
        type: "line",
        data: item.curve.map((v) => (v == null ? null : Number(v.toFixed(2)))),
        showSymbol: dates.length <= 25,
        symbolSize: 4,
        smooth: false,
        lineStyle: {
          color: item.color || LINE_PALETTE[idx % LINE_PALETTE.length],
          width: item.highlight ? 2.8 : 2,
        },
        itemStyle: {
          color: item.color || LINE_PALETTE[idx % LINE_PALETTE.length],
        },
      })),
    ];

    const option = {
      animationDuration: 220,
      grid: {
        left: 52,
        right: 20,
        top: 16,
        bottom: 30,
      },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#0e1627",
        borderColor: "#2d3e5e",
        borderWidth: 1,
        textStyle: { color: "#f1f5f9", fontSize: 12 },
        formatter: (params) => {
          if (!params || !params.length) return "";
          const date = params[0].axisValue;
          const sorted = [...params].sort((a, b) => (b.value ?? -9999) - (a.value ?? -9999));
          const rows = sorted
            .map((p) => {
              const v = p.value;
              const c = v == null ? "#64748b" : v >= 0 ? palette.up : palette.down;
              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;margin-top:3px">
                <span style="display:inline-flex;align-items:center;gap:6px">
                  <span style="width:8px;height:8px;border-radius:50%;background:${p.color};display:inline-block"></span>
                  <span>${p.seriesName}</span>
                </span>
                <span style="color:${c};font-weight:700;font-variant-numeric:tabular-nums">${formatPct(v)}</span>
              </div>`;
            })
            .join("");
          return `<div style="min-width:190px"><div style="font-weight:700;color:#94a3b8;margin-bottom:4px">${date}</div>${rows}</div>`;
        },
      },
      xAxis: {
        type: "category",
        data: dates,
        boundaryGap: false,
        axisLine: { lineStyle: { color: "#1f2b42" } },
        axisLabel: {
          color: "#64748b",
          fontSize: 11,
          formatter: (val) => val.slice(5),
        },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLabel: {
          color: "#64748b",
          fontSize: 11,
          formatter: (v) => `${v > 0 ? "+" : ""}${v}%`,
        },
        splitLine: {
          lineStyle: { color: "rgba(31,43,66,0.7)", type: "dashed" },
        },
      },
      series,
    };

    chart.setOption(option, true);
  }, [dates, benchmarkLabel, benchmarkCurve, seriesItems, colorMode]);

  return html`<div ref=${containerRef} class="chart-box" style=${{ height: "330px" }}></div>`;
}
