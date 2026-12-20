/**
 * High-DPI Multi-Axis Time-Series Charting Engine (HTML5 Canvas + Vector SVG)
 * Supports unified multi-axis overlays (up to 4 independent Y-axes),
 * stacked subplot mode, linear/log scales, moving average overlays,
 * hover crosshair snapping, A/B delta pinning, axis-specific wheel zoom,
 * and publication-grade PNG / SVG export with embedded pin summary table.
 */

export const THEMES = {
  light: {
    name: 'Clean Light',
    canvasBg: '#ffffff',
    plotBg: '#ffffff',
    titleColor: '#1f3b57',
    subtitleColor: '#5d6b79',
    textColor: '#1b2631',
    mutedColor: '#5d6b79',
    gridMajor: '#dfe5ec',
    gridMinor: '#f1f4f8',
    spineColor: '#cbd5e1',
    crosshairColor: '#475569',
    tooltipBg: 'rgba(255, 255, 255, 0.96)',
    tooltipBorder: '#1f3b57',
    summaryBg: '#f8fafc',
    summaryBorder: '#cfd6de',
    pinA: '#7c3aed',
    pinB: '#be185d',
  },
  paper: {
    name: 'Publication White',
    canvasBg: '#ffffff',
    plotBg: '#ffffff',
    titleColor: '#111827',
    subtitleColor: '#4b5563',
    textColor: '#111827',
    mutedColor: '#6b7280',
    gridMajor: '#e5e7eb',
    gridMinor: '#f3f4f6',
    spineColor: '#9ca3af',
    crosshairColor: '#374151',
    tooltipBg: 'rgba(255, 255, 255, 0.97)',
    tooltipBorder: '#111827',
    summaryBg: '#f9fafb',
    summaryBorder: '#d1d5db',
    pinA: '#6d28d9',
    pinB: '#9d174d',
  },
  dark: {
    name: 'Midnight Dark',
    canvasBg: '#0f172a',
    plotBg: '#131c31',
    titleColor: '#f1f5f9',
    subtitleColor: '#94a3b8',
    textColor: '#e2e8f0',
    mutedColor: '#94a3b8',
    gridMajor: '#24324a',
    gridMinor: '#1b273c',
    spineColor: '#3b4d6b',
    crosshairColor: '#94a3b8',
    tooltipBg: 'rgba(15, 23, 42, 0.95)',
    tooltipBorder: '#38bdf8',
    summaryBg: '#172136',
    summaryBorder: '#334155',
    pinA: '#a78bfa',
    pinB: '#f472b6',
  },
  slate: {
    name: 'Nordic Slate',
    canvasBg: '#f1f5f9',
    plotBg: '#f8fafc',
    titleColor: '#0f2336',
    subtitleColor: '#475569',
    textColor: '#1e293b',
    mutedColor: '#64748b',
    gridMajor: '#d5dde7',
    gridMinor: '#e7edf4',
    spineColor: '#94a3b8',
    crosshairColor: '#334155',
    tooltipBg: 'rgba(248, 250, 252, 0.96)',
    tooltipBorder: '#0f2336',
    summaryBg: '#e2e8f0',
    summaryBorder: '#cbd5e1',
    pinA: '#7c3aed',
    pinB: '#be185d',
  },
};

export const FONT_STACK = '"Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif';
export const MONO_STACK = '"Cascadia Mono", Consolas, "SF Mono", Menlo, "DejaVu Sans Mono", monospace';

const DASH_PATTERNS = {
  solid: [],
  dashed: [7, 4],
  dotted: [2, 3.5],
  dashdot: [8, 3.5, 2, 3.5],
};

const SVG_DASH_PATTERNS = {
  solid: '',
  dashed: '7 4',
  dotted: '2 3.5',
  dashdot: '8 3.5 2 3.5',
};

const AXIS_OUTWARD_STEP = 68;
const LEFT_AXIS_WIDTH = 74;

/**
 * Binary search for leftmost index where arr[i] >= target.
 */
export function lowerBound(arr, target, lo = 0, hi = arr.length) {
  let l = lo;
  let r = hi;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (arr[mid] < target) l = mid + 1;
    else r = mid;
  }
  return l;
}

/**
 * Binary search for nearest sample index to targetX within [startIdx, endIdx).
 */
export function findNearestIndex(xValues, targetX, startIdx = 0, endIdx = xValues.length) {
  if (!xValues || endIdx <= startIdx) return -1;
  const pos = lowerBound(xValues, targetX, startIdx, endIdx);
  if (pos <= startIdx) return startIdx;
  if (pos >= endIdx) return endIdx - 1;
  return Math.abs(targetX - xValues[pos - 1]) <= Math.abs(xValues[pos] - targetX) ? pos - 1 : pos;
}

/**
 * Binary search for leftmost index where arr[i] > target.
 */
export function upperBound(arr, target, lo = 0, hi = arr.length) {
  let l = lo;
  let r = hi;
  while (l < r) {
    const mid = (l + r) >>> 1;
    if (arr[mid] <= target) l = mid + 1;
    else r = mid;
  }
  return l;
}

/**
 * Slice dataset index range [startIdx, endIdx) covering [xStart, xEnd] inclusive.
 */
export function sliceIndexRange(xValues, xStart, xEnd) {
  if (!xValues || xValues.length === 0) return [0, 0];
  const startIdx = Math.max(0, lowerBound(xValues, xStart));
  const endIdx = Math.min(xValues.length, upperBound(xValues, xEnd));
  return [startIdx, Math.max(startIdx, endIdx)];
}

/**
 * Compute nice linear ticks using 1-2-5 progression.
 */
export function computeNiceTicks(min, max, targetCount = 6) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) return [min - 1, min, min + 1];
  const span = Math.abs(max - min);
  const rawStep = span / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let step;
  if (norm < 1.5) step = 1 * mag;
  else if (norm < 3) step = 2 * mag;
  else if (norm < 7) step = 5 * mag;
  else step = 10 * mag;

  const first = Math.ceil(min / step) * step;
  const ticks = [];
  for (let v = first; v <= max + step * 1e-7; v += step) {
    // Eliminate -0.0 and tiny floating artifacts
    const cleaned = Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12));
    ticks.push(cleaned);
    if (ticks.length > 50) break;
  }
  return ticks;
}

/**
 * Compute nice ticks for a logarithmic axis (base 10).
 */
export function computeLogTicks(min, max) {
  const safeMin = Math.max(1e-12, min);
  const safeMax = Math.max(safeMin * 10, max);
  const pMin = Math.floor(Math.log10(safeMin));
  const pMax = Math.ceil(Math.log10(safeMax));
  const ticks = [];
  for (let p = pMin; p <= pMax; p++) {
    const v = Math.pow(10, p);
    if (v >= safeMin * 0.999 && v <= safeMax * 1.001) ticks.push(v);
  }
  if (ticks.length < 2) {
    ticks.push(safeMin, safeMax);
  }
  return ticks;
}

/**
 * Format a numeric value cleanly for ticks or tooltips.
 */
export function formatValue(val, decimals = null) {
  if (!Number.isFinite(val)) return 'NaN';
  if (decimals !== null) return val.toFixed(decimals);
  const abs = Math.abs(val);
  if (abs === 0) return '0';
  if (abs >= 1e6 || (abs < 1e-3 && abs > 0)) return val.toExponential(2);
  if (abs >= 1000) return val.toFixed(1);
  if (abs >= 100) return val.toFixed(1);
  if (abs >= 10) return val.toFixed(2);
  if (abs >= 1) return val.toFixed(2);
  return val.toFixed(3);
}

/**
 * Format axis tick value compactly.
 */
export function formatTick(val, span = 1) {
  if (!Number.isFinite(val)) return '';
  if (Math.abs(val) === 0) return '0';
  const abs = Math.abs(val);
  if (abs >= 1e6 || (abs < 1e-4 && abs > 0)) return val.toExponential(1);
  if (span >= 100) return val.toFixed(0);
  if (span >= 10) return Math.abs(val % 1) < 1e-6 ? val.toFixed(0) : val.toFixed(1);
  if (span >= 1) return Math.abs(val % 1) < 1e-6 ? val.toFixed(0) : val.toFixed(2);
  return val.toPrecision(3);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatTimestamp(ms, mode = 'full') {
  const dt = new Date(ms);
  const y = dt.getFullYear();
  const mo = pad2(dt.getMonth() + 1);
  const d = pad2(dt.getDate());
  const h = pad2(dt.getHours());
  const mi = pad2(dt.getMinutes());
  const s = pad2(dt.getSeconds());
  if (mode === 'hms') return `${h}:${mi}:${s}`;
  if (mode === 'hm') return `${h}:${mi}`;
  if (mode === 'mdhm') return `${mo}-${d} ${h}:${mi}`;
  if (mode === 'md') return `${mo}-${d}`;
  if (mode === 'ymd') return `${y}-${mo}-${d}`;
  return `${y}-${mo}-${d} ${h}:${mi}:${s}`;
}

export function formatDuration(ms) {
  const sign = ms < 0 ? '−' : '+';
  const absSec = Math.abs(ms) / 1000;
  if (absSec < 60) return `${sign}${absSec.toFixed(1)} s`;
  if (absSec < 3600) return `${sign}${absSec.toFixed(1)} s (${(absSec / 60).toFixed(2)} m)`;
  if (absSec < 86400 * 2) return `${sign}${(absSec / 3600).toFixed(2)} h (${(absSec / 60).toFixed(1)} m)`;
  return `${sign}${(absSec / 86400).toFixed(2)} d (${(absSec / 3600).toFixed(1)} h)`;
}

/**
 * Compute nice datetime ticks matching visible span (inspired by _configure_time_axis).
 */
export function computeTimeTicks(startMs, endMs, targetMajor = 7) {
  const spanSec = Math.max(1, (endMs - startMs) / 1000);
  // Candidate major intervals in seconds
  const steps = [
    1, 2, 5, 10, 15, 30,
    60, 120, 300, 600, 900, 1800,
    3600, 7200, 10800, 21600, 43200,
    86400, 172800, 604800, 2592000,
  ];
  let stepSec = steps[steps.length - 1];
  for (const s of steps) {
    if (spanSec / s <= targetMajor + 1.5) {
      stepSec = s;
      break;
    }
  }

  let minorDiv = 1;
  if (stepSec === 300) minorDiv = 5;       // 5m -> 1m minor
  else if (stepSec === 900) minorDiv = 3;  // 15m -> 5m minor
  else if (stepSec === 1800) minorDiv = 3; // 30m -> 10m minor
  else if (stepSec === 3600) minorDiv = 4; // 1h -> 15m minor
  else if (stepSec === 60) minorDiv = 4;   // 1m -> 15s minor
  else if (stepSec === 86400) minorDiv = 4;

  let fmt = 'hm';
  if (spanSec <= 180 || stepSec < 60) fmt = 'hms';
  else if (spanSec <= 86400 * 1.1) fmt = 'hm';
  else if (spanSec <= 86400 * 14) fmt = 'mdhm';
  else if (spanSec <= 86400 * 180) fmt = 'md';
  else fmt = 'ymd';

  // Align ticks to local time boundaries (so 00:00, 00:05, etc. line up cleanly)
  const stepMs = stepSec * 1000;
  const tzOffsetMs = new Date(startMs).getTimezoneOffset() * 60000;
  const localStart = startMs - tzOffsetMs;
  const firstLocal = Math.ceil(localStart / stepMs) * stepMs;
  const first = firstLocal + tzOffsetMs;

  const major = [];
  for (let t = first; t <= endMs + 1; t += stepMs) {
    major.push({ value: t, label: formatTimestamp(t, fmt) });
    if (major.length > 30) break;
  }

  const minor = [];
  if (minorDiv > 1) {
    const minorStep = stepMs / minorDiv;
    const firstMinor = Math.ceil((startMs - tzOffsetMs) / minorStep) * minorStep + tzOffsetMs;
    for (let t = firstMinor; t <= endMs + 1; t += minorStep) {
      minor.push(t);
      if (minor.length > 120) break;
    }
  }

  return { major, minor, fmt, stepSec };
}

/**
 * Simple Moving Average calculation for a slice.
 */
function computeSMA(values, windowSize, startIdx, endIdx) {
  const n = Math.max(2, Math.floor(windowSize));
  const out = new Float64Array(endIdx - startIdx);
  let sum = 0;
  let count = 0;

  // Prime buffer before startIdx
  const primeStart = Math.max(0, startIdx - n + 1);
  for (let i = primeStart; i < startIdx; i++) {
    const v = values[i];
    if (Number.isFinite(v)) {
      sum += v;
      count++;
    }
  }

  for (let i = startIdx; i < endIdx; i++) {
    const v = values[i];
    if (Number.isFinite(v)) {
      sum += v;
      count++;
    }
    const dropIdx = i - n;
    if (dropIdx >= 0 && Number.isFinite(values[dropIdx])) {
      sum -= values[dropIdx];
      count--;
    }
    out[i - startIdx] = count > 0 ? sum / count : NaN;
  }
  return out;
}

export function formatAxisTitle(cfg) {
  const base = (cfg.label || '').trim() || 'Axis';
  const unit = (cfg.unit || '').trim();
  let title = base;
  if (unit && !base.toLowerCase().includes(`(${unit.toLowerCase()})`) && !base.toLowerCase().includes(`[${unit.toLowerCase()}]`)) {
    title = `${base} (${unit})`;
  }
  return cfg.logScale ? `${title} [log10]` : title;
}

/**
 * Compute smart rate unit and denominator divisor for datetime slopes.
 */
export function getSlopeScale(dx, isDate) {
  if (!isDate) return { divisor: 1, suffix: '/x' };
  const absSec = Math.abs(dx) / 1000;
  if (absSec < 120) return { divisor: 1000, suffix: '/s' };
  if (absSec < 7200) return { divisor: 60000, suffix: '/min' };
  if (absSec < 172800) return { divisor: 3600000, suffix: '/h' };
  return { divisor: 86400000, suffix: '/d' };
}

/**
 * Format A / B pin comparison table as structured lines for rendering in exports & UI.
 * Includes Point A, Point B, Δ (B − A), and Slope / Rate of change.
 */
export function buildPinSummaryTable(dataset, visibleSeries, pins) {
  if (!dataset || !pins || pins.length === 0) return null;
  const validPins = pins.slice(0, 2).filter((i) => i >= 0 && i < dataset.rowCount);
  if (validPins.length === 0) return null;

  const isDate = dataset.xMode === 'datetime';
  const fmtX = (x) => (isDate ? formatTimestamp(x, 'full') : formatValue(x));

  const headers = ['Point', isDate ? 'Time / Span' : `${dataset.xLabel} / Δ`];
  for (const s of visibleSeries) {
    headers.push(s.unit ? `${s.label} (${s.unit})` : s.label);
  }

  const rows = [];
  const idxA = validPins[0];
  const rowA = ['A', fmtX(dataset.xValues[idxA])];
  for (const s of visibleSeries) rowA.push(formatValue(s.values[idxA]));
  rows.push(rowA);

  if (validPins.length >= 2) {
    const idxB = validPins[1];
    const rowB = ['B', fmtX(dataset.xValues[idxB])];
    for (const s of visibleSeries) rowB.push(formatValue(s.values[idxB]));
    rows.push(rowB);

    const dx = dataset.xValues[idxB] - dataset.xValues[idxA];
    const rowD = ['Δ (B − A)', isDate ? formatDuration(dx) : `${dx >= 0 ? '+' : ''}${formatValue(dx)}`];
    for (const s of visibleSeries) {
      const va = s.values[idxA];
      const vb = s.values[idxB];
      if (Number.isFinite(va) && Number.isFinite(vb)) {
        const d = vb - va;
        rowD.push(`${d >= 0 ? '+' : ''}${formatValue(d)}`);
      } else {
        rowD.push('NaN');
      }
    }
    rows.push(rowD);

    // Slope / rate of change row
    const { divisor, suffix } = getSlopeScale(dx, isDate);
    const dxScaled = dx / divisor;
    const rowSlope = [isDate ? `Rate (${suffix})` : 'Slope (ΔY/ΔX)', Math.abs(dxScaled) > 1e-12 ? `per ${isDate ? suffix.slice(1) : 'unit'}` : 'ΔX = 0'];
    for (const s of visibleSeries) {
      const va = s.values[idxA];
      const vb = s.values[idxB];
      if (Math.abs(dxScaled) > 1e-12 && Number.isFinite(va) && Number.isFinite(vb)) {
        const slope = (vb - va) / dxScaled;
        rowSlope.push(`${slope >= 0 ? '+' : ''}${formatValue(slope)}${isDate ? suffix : ''}`);
      } else {
        rowSlope.push('—');
      }
    }
    rows.push(rowSlope);
  }

  return { headers, rows };
}

/**
 * Resolve effective Y bounds for an axis given visible series in the index window.
 */
function resolveAxisBounds(axisCfg, members, startIdx, endIdx, smaCache) {
  let lo = Infinity;
  let hi = -Infinity;

  for (const s of members) {
    const vals = s.values;
    for (let i = startIdx; i < endIdx; i++) {
      const v = vals[i];
      if (!Number.isFinite(v)) continue;
      if (axisCfg.logScale && v <= 0) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (s.movingAvgWindow > 1 && smaCache && smaCache.has(s.id)) {
      const sma = smaCache.get(s.id);
      for (let i = 0; i < sma.length; i++) {
        const v = sma[i];
        if (!Number.isFinite(v)) continue;
        if (axisCfg.logScale && v <= 0) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
  }

  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = axisCfg.logScale ? 1 : 0;
    hi = axisCfg.logScale ? 10 : 1;
  } else if (lo === hi) {
    const pad = Math.abs(lo) > 0 ? Math.abs(lo) * 0.15 : 1;
    lo = axisCfg.logScale ? Math.max(1e-9, lo / 2) : lo - pad;
    hi = axisCfg.logScale ? hi * 2 : hi + pad;
  } else if (axisCfg.logScale) {
    lo = Math.max(1e-9, lo * 0.85);
    hi = hi * 1.15;
  } else {
    const pad = (hi - lo) * 0.06;
    lo -= pad;
    hi += pad;
  }

  if (!axisCfg.auto) {
    const manualLo = axisCfg.min !== null && Number.isFinite(axisCfg.min) ? axisCfg.min : lo;
    const manualHi = axisCfg.max !== null && Number.isFinite(axisCfg.max) ? axisCfg.max : hi;
    if (axisCfg.logScale) {
      lo = Math.max(1e-9, manualLo);
      hi = Math.max(lo * 1.1, manualHi);
    } else if (manualLo >= manualHi) {
      lo = manualLo;
      hi = manualLo + 1;
    } else {
      lo = manualLo;
      hi = manualHi;
    }
  }

  return [lo, hi];
}

/**
 * Downsample series points within a pixel bucket using min-max preservation
 * when rendering very large datasets (> 2x pixel width).
 */
function buildPixelPolyline(xValues, yValues, startIdx, endIdx, mapX, mapY, plotWidth, logScale, bridgeGaps = false) {
  const count = endIdx - startIdx;
  if (count <= 0) return [];

  // Direct path if count is reasonable
  if (count <= Math.max(1200, plotWidth * 2.2)) {
    const segs = [];
    let current = [];
    for (let i = startIdx; i < endIdx; i++) {
      const yv = yValues[i];
      if (!Number.isFinite(yv) || (logScale && yv <= 0)) {
        if (!bridgeGaps && current.length > 0) {
          segs.push(current);
          current = [];
        }
        continue;
      }
      current.push([mapX(xValues[i]), mapY(yv), xValues[i], yv]);
    }
    if (current.length > 0) segs.push(current);
    return segs;
  }

  // Min-max per pixel column preserves visual spikes accurately and stays fast at 50k–200k+ points
  const buckets = Math.max(200, Math.floor(plotWidth * 1.5));
  const segs = [];
  let current = [];
  const step = count / buckets;

  for (let b = 0; b < buckets; b++) {
    const bi0 = startIdx + Math.floor(b * step);
    const bi1 = Math.min(endIdx, startIdx + Math.floor((b + 1) * step));
    if (bi1 <= bi0) continue;

    let minV = Infinity;
    let maxV = -Infinity;
    let minIdx = -1;
    let maxIdx = -1;

    for (let i = bi0; i < bi1; i++) {
      const yv = yValues[i];
      if (!Number.isFinite(yv) || (logScale && yv <= 0)) {
        continue;
      }
      if (yv < minV) { minV = yv; minIdx = i; }
      if (yv > maxV) { maxV = yv; maxIdx = i; }
    }

    if (minIdx === -1) {
      if (!bridgeGaps && current.length > 0) {
        segs.push(current);
        current = [];
      }
      continue;
    }

    if (minIdx === maxIdx) {
      current.push([mapX(xValues[minIdx]), mapY(minV), xValues[minIdx], minV]);
    } else if (minIdx < maxIdx) {
      current.push([mapX(xValues[minIdx]), mapY(minV), xValues[minIdx], minV]);
      current.push([mapX(xValues[maxIdx]), mapY(maxV), xValues[maxIdx], maxV]);
    } else {
      current.push([mapX(xValues[maxIdx]), mapY(maxV), xValues[maxIdx], maxV]);
      current.push([mapX(xValues[minIdx]), mapY(minV), xValues[minIdx], minV]);
    }
  }
  if (current.length > 0) segs.push(current);
  return segs;
}

/**
 * Compute layout geometry for a canvas/SVG of (width x height).
 */
function computeLayout(dataset, activeAxes, opts, width, height, pinTable) {
  const fontScale = opts.fontScale || 1.0;
  const visibleSeries = dataset ? dataset.series.filter((s) => s.visible) : [];
  const stacked = opts.layoutMode === 'stacked' && activeAxes.length > 1;

  const titleH = (opts.title ? 28 : 0) + (opts.showSubtitle !== false ? 20 : 0);
  const topPad = 14 + titleH;

  // Legend sizing
  let legendRows = 0;
  let legendHeight = 0;
  if (opts.legendPosition !== 'hidden' && visibleSeries.length > 0) {
    const estItemWidth = 155;
    const availW = Math.max(200, width - 140);
    const cols = Math.max(1, Math.min(visibleSeries.length, Math.floor(availW / estItemWidth)));
    legendRows = Math.ceil(visibleSeries.length / cols);
    legendHeight = legendRows * (18 * fontScale) + 12;
  }

  let summaryHeight = 0;
  if (opts.includePinSummary && pinTable) {
    summaryHeight = 28 + pinTable.rows.length * 19 + 14;
  }

  const xAxisLabelH = 40;
  const leftMargin = LEFT_AXIS_WIDTH;

  let rightMargin = 24;
  if (!stacked) {
    const rightAxesCount = Math.max(0, activeAxes.length - 1);
    if (rightAxesCount === 1) rightMargin = 76;
    else if (rightAxesCount >= 2) rightMargin = 76 + (rightAxesCount - 1) * AXIS_OUTWARD_STEP;
  }

  const legendTopH = opts.legendPosition === 'top' ? legendHeight : 0;
  const legendBottomH = opts.legendPosition === 'bottom' ? legendHeight : 0;

  const plotTop = topPad + legendTopH + 6;
  const bottomMargin = xAxisLabelH + legendBottomH + summaryHeight + 10;
  const plotLeft = leftMargin;
  const plotRight = Math.max(plotLeft + 120, width - rightMargin);
  const plotBottom = Math.max(plotTop + 120, height - bottomMargin);
  const plotWidth = plotRight - plotLeft;
  const plotHeight = plotBottom - plotTop;

  // Compute panels (1 panel for unified, N panels for stacked)
  const panels = [];
  if (stacked) {
    const gap = 22;
    const totalGap = gap * (activeAxes.length - 1);
    const eachH = Math.max(60, (plotHeight - totalGap) / activeAxes.length);
    activeAxes.forEach((axId, idx) => {
      const top = plotTop + idx * (eachH + gap);
      panels.push({
        top,
        bottom: top + eachH,
        height: eachH,
        axisIds: [axId],
      });
    });
  } else {
    panels.push({
      top: plotTop,
      bottom: plotBottom,
      height: plotHeight,
      axisIds: activeAxes.length > 0 ? activeAxes : ['y0'],
    });
  }

  return {
    width,
    height,
    fontScale,
    stacked,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    plotWidth,
    plotHeight,
    panels,
    legendY:
      opts.legendPosition === 'top'
        ? topPad + 8
        : plotBottom + xAxisLabelH + 8,
    summaryY: height - summaryHeight - 6,
    summaryHeight,
    titleY: 16,
  };
}

/**
 * Helper to resolve active axis IDs from visible series.
 */
export function getActiveAxisIds(dataset) {
  if (!dataset) return ['y0'];
  const ids = new Set();
  for (const s of dataset.series) {
    if (s.visible) ids.add(s.axisId);
  }
  const ordered = ['y0', 'y1', 'y2', 'y3'].filter((id) => ids.has(id));
  return ordered.length > 0 ? ordered : ['y0'];
}

/**
 * Compute full render metadata & render onto a 2D canvas context.
 */
export function renderChartToCanvas(canvas, state, hoverState = null, dprOverride = null, explicitSize = null) {
  const rect = explicitSize || canvas.getBoundingClientRect();
  const width = Math.max(320, Math.floor(rect.width));
  const height = Math.max(260, Math.floor(rect.height));
  const dpr = dprOverride || window.devicePixelRatio || 1;

  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const { dataset, view, options, pins } = state;
  const theme = THEMES[options.theme] || THEMES.light;
  const activeAxes = getActiveAxisIds(dataset);
  const visibleSeries = dataset ? dataset.series.filter((s) => s.visible) : [];
  const pinTable = options.includePinSummary ? buildPinSummaryTable(dataset, visibleSeries, pins) : null;

  const layout = computeLayout(dataset, activeAxes, options, width, height, pinTable);
  const fs = layout.fontScale;

  // Background fill
  ctx.fillStyle = theme.canvasBg;
  ctx.fillRect(0, 0, width, height);

  // Title & Subtitle
  const titleText = (options.title || '').trim() || (dataset ? dataset.sourceName : 'CSV Studio');
  if (options.title !== '' || dataset) {
    ctx.fillStyle = theme.titleColor;
    ctx.font = `700 ${Math.round(14.5 * fs)}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(titleText, width / 2, layout.titleY, width - 32);
  }

  // Empty state
  if (!dataset || dataset.rowCount === 0) {
    drawPanelBg(ctx, layout.plotLeft, layout.plotTop, layout.plotWidth, layout.plotHeight, theme);
    ctx.fillStyle = theme.mutedColor;
    ctx.font = `500 ${Math.round(13 * fs)}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      'Drop a CSV file here, click "Open CSV", or choose a Demo dataset to start plotting',
      layout.plotLeft + layout.plotWidth / 2,
      layout.plotTop + layout.plotHeight / 2
    );
    return { layout, axisBounds: {}, axisPositions: [], startIdx: 0, endIdx: 0, xStart: 0, xEnd: 1 };
  }

  // Determine X bounds
  const dataStart = dataset.xValues[0];
  const dataEnd = dataset.xValues[dataset.rowCount - 1];
  let xStart = view.xStart;
  let xEnd = view.xEnd;
  if (!Number.isFinite(xStart) || !Number.isFinite(xEnd) || xEnd <= xStart) {
    xStart = dataStart;
    xEnd = dataEnd > dataStart ? dataEnd : dataStart + 1;
  }

  const [startIdx, endIdx] = sliceIndexRange(dataset.xValues, xStart, xEnd);
  const sampleCount = endIdx - startIdx;

  // Subtitle
  if (options.showSubtitle !== false) {
    let subText = options.subtitle && options.subtitle.trim();
    if (!subText) {
      if (dataset.xMode === 'datetime') {
        const spanSec = Math.max(0, (xEnd - xStart) / 1000);
        const spanStr = spanSec >= 86400
          ? `${(spanSec / 86400).toFixed(2)} d`
          : spanSec >= 3600
            ? `${(spanSec / 3600).toFixed(2)} h (${(spanSec / 60).toFixed(1)} min)`
            : `${(spanSec / 60).toFixed(1)} min`;
        subText = `${formatTimestamp(xStart, 'full')}  →  ${formatTimestamp(xEnd, 'full')}   |   Span: ${spanStr}   |   Samples: ${sampleCount.toLocaleString()}`;
      } else {
        subText = `${dataset.xLabel}: ${formatValue(xStart)}  →  ${formatValue(xEnd)}   |   Samples: ${sampleCount.toLocaleString()}`;
      }
    }
    ctx.fillStyle = theme.subtitleColor;
    ctx.font = `400 ${Math.round(11 * fs)}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(subText, width / 2, layout.titleY + 24 * fs, width - 32);
  }

  const mapX = (xv) => layout.plotLeft + ((xv - xStart) / (xEnd - xStart)) * layout.plotWidth;

  // Precompute SMA overlays for visible series
  const smaCache = new Map();
  for (const s of visibleSeries) {
    if (s.movingAvgWindow > 1 && sampleCount > 1) {
      smaCache.set(s.id, computeSMA(s.values, s.movingAvgWindow, startIdx, endIdx));
    }
  }

  // Compute Y bounds per active axis
  const axisBounds = {};
  for (const axId of activeAxes) {
    const axisCfg = dataset.axes[axId];
    const members = visibleSeries.filter((s) => s.axisId === axId);
    axisBounds[axId] = resolveAxisBounds(axisCfg, members, startIdx, endIdx, smaCache);
  }

  // Build X ticks
  const targetXTicks = Math.max(4, Math.min(11, Math.floor(layout.plotWidth / 115)));
  const xTickData =
    dataset.xMode === 'datetime'
      ? computeTimeTicks(xStart, xEnd, targetXTicks)
      : {
          major: computeNiceTicks(xStart, xEnd, targetXTicks).map((v) => ({
            value: v,
            label: formatTick(v, xEnd - xStart),
          })),
          minor: [],
        };

  // Track axis screen positions for mouse-wheel hit testing
  const axisPositions = [];

  // Render each panel
  layout.panels.forEach((panel, panelIdx) => {
    drawPanelBg(ctx, layout.plotLeft, panel.top, layout.plotWidth, panel.height, theme);

    // Primary Y-axis for horizontal gridlines
    const primaryAxId = panel.axisIds[0];
    const primaryAxisCfg = dataset.axes[primaryAxId];
    const [pLo, pHi] = axisBounds[primaryAxId];
    const mapYFor = (axId) => {
      const cfg = dataset.axes[axId];
      const [lo, hi] = axisBounds[axId];
      if (cfg.logScale) {
        const l0 = Math.log10(lo);
        const l1 = Math.log10(hi);
        return (v) => panel.bottom - ((Math.log10(Math.max(1e-12, v)) - l0) / (l1 - l0)) * panel.height;
      }
      return (v) => panel.bottom - ((v - lo) / (hi - lo)) * panel.height;
    };

    // Gridlines
    if (options.showGrid) {
      // Minor vertical grid
      if (options.showMinorGrid && xTickData.minor.length) {
        ctx.strokeStyle = theme.gridMinor;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        for (const t of xTickData.minor) {
          const px = mapX(t);
          if (px > layout.plotLeft && px < layout.plotRight) {
            ctx.moveTo(px, panel.top);
            ctx.lineTo(px, panel.bottom);
          }
        }
        ctx.stroke();
      }
      // Major vertical grid
      ctx.strokeStyle = theme.gridMajor;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (const t of xTickData.major) {
        const px = mapX(t.value);
        if (px >= layout.plotLeft && px <= layout.plotRight) {
          ctx.moveTo(px, panel.top);
          ctx.lineTo(px, panel.bottom);
        }
      }
      ctx.stroke();

      // Major horizontal grid (from primary axis)
      const gridTicks = primaryAxisCfg.logScale
        ? computeLogTicks(pLo, pHi)
        : computeNiceTicks(pLo, pHi, Math.max(3, Math.floor(panel.height / 52)));
      const pMapY = mapYFor(primaryAxId);
      ctx.beginPath();
      for (const v of gridTicks) {
        const py = pMapY(v);
        if (py >= panel.top && py <= panel.bottom) {
          ctx.moveTo(layout.plotLeft, py);
          ctx.lineTo(layout.plotRight, py);
        }
      }
      ctx.stroke();
    }

    // Clip to plot area for series & zero lines
    ctx.save();
    ctx.beginPath();
    ctx.rect(layout.plotLeft, panel.top, layout.plotWidth, panel.height);
    ctx.clip();

    // Zero lines
    for (const axId of panel.axisIds) {
      const cfg = dataset.axes[axId];
      const [lo, hi] = axisBounds[axId];
      if ((cfg.showZeroLine || options.showZeroLines) && !cfg.logScale && lo < 0 && hi > 0) {
        const py = mapYFor(axId)(0);
        ctx.save();
        ctx.strokeStyle = cfg.color;
        ctx.globalAlpha = 0.3;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(layout.plotLeft, py);
        ctx.lineTo(layout.plotRight, py);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Draw series assigned to this panel
    const panelSeries = visibleSeries.filter((s) => panel.axisIds.includes(s.axisId));
    if (sampleCount === 0) {
      ctx.fillStyle = theme.mutedColor;
      ctx.font = `500 ${Math.round(11.5 * fs)}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No samples in this time window', layout.plotLeft + layout.plotWidth / 2, panel.top + panel.height / 2);
    }

    for (const s of panelSeries) {
      const cfg = dataset.axes[s.axisId];
      const [lo, hi] = axisBounds[s.axisId];
      const my = mapYFor(s.axisId);
      const lw = Math.max(0.75, (s.lineWidth || 2) * (options.lineWidthScale || 1));
      const dash = DASH_PATTERNS[s.lineStyle] || [];

      if (s.chartType === 'scatter') {
        ctx.fillStyle = s.color;
        const r = Math.max(1.8, (s.markerSize || 3.5));
        const stride = sampleCount > 4000 ? Math.ceil(sampleCount / 4000) : 1;
        for (let i = startIdx; i < endIdx; i += stride) {
          const yv = s.values[i];
          if (!Number.isFinite(yv) || (cfg.logScale && yv <= 0)) continue;
          ctx.beginPath();
          ctx.arc(mapX(dataset.xValues[i]), my(yv), r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const segs = buildPixelPolyline(
          dataset.xValues, s.values, startIdx, endIdx, mapX, my, layout.plotWidth, cfg.logScale, !!options.bridgeGaps
        );

        // Area fill
        if (s.chartType === 'area') {
          const baseY = cfg.logScale
            ? panel.bottom
            : Math.min(panel.bottom, Math.max(panel.top, my(0)));
          ctx.save();
          ctx.fillStyle = s.color;
          ctx.globalAlpha = s.fillOpacity != null ? s.fillOpacity : 0.16;
          for (const seg of segs) {
            if (seg.length < 2) continue;
            ctx.beginPath();
            ctx.moveTo(seg[0][0], baseY);
            ctx.lineTo(seg[0][0], seg[0][1]);
            for (let k = 1; k < seg.length; k++) {
              ctx.lineTo(seg[k][0], seg[k][1]);
            }
            ctx.lineTo(seg[seg.length - 1][0], baseY);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }

        // Stroke path
        ctx.save();
        ctx.strokeStyle = s.color;
        ctx.lineWidth = lw;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.setLineDash(dash);

        for (const seg of segs) {
          if (seg.length === 0) continue;
          ctx.beginPath();
          ctx.moveTo(seg[0][0], seg[0][1]);
          if (s.chartType === 'step') {
            for (let k = 1; k < seg.length; k++) {
              ctx.lineTo(seg[k][0], seg[k - 1][1]);
              ctx.lineTo(seg[k][0], seg[k][1]);
            }
          } else {
            for (let k = 1; k < seg.length; k++) {
              ctx.lineTo(seg[k][0], seg[k][1]);
            }
          }
          ctx.stroke();
        }
        ctx.restore();

        // Optional markers
        if (s.showMarkers || options.showAllMarkers) {
          const maxDots = 600;
          if (sampleCount <= maxDots) {
            ctx.fillStyle = s.color;
            ctx.strokeStyle = theme.plotBg;
            ctx.lineWidth = 1;
            const mr = Math.max(2.2, s.markerSize || 3.5);
            for (let i = startIdx; i < endIdx; i++) {
              const yv = s.values[i];
              if (!Number.isFinite(yv) || (cfg.logScale && yv <= 0)) continue;
              ctx.beginPath();
              ctx.arc(mapX(dataset.xValues[i]), my(yv), mr, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          }
        }
      }

      // Optional Moving Average Overlay
      if (s.movingAvgWindow > 1 && smaCache.has(s.id)) {
        const sma = smaCache.get(s.id);
        ctx.save();
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = 0.92;
        ctx.lineWidth = lw + 0.9;
        ctx.setLineDash([]);
        let inSeg = false;
        ctx.beginPath();
        const stride = sampleCount > 2500 ? Math.ceil(sampleCount / 2500) : 1;
        for (let k = 0; k < sma.length; k += stride) {
          const yv = sma[k];
          if (!Number.isFinite(yv) || (cfg.logScale && yv <= 0)) {
            inSeg = false;
            continue;
          }
          const px = mapX(dataset.xValues[startIdx + k]);
          const py = my(yv);
          if (!inSeg) { ctx.moveTo(px, py); inSeg = true; }
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // Draw Pinned Markers (A / B) inside clip
    if (pins && pins.length > 0 && sampleCount > 0) {
      const pinCols = [theme.pinA, theme.pinB];
      const pinLabels = ['A', 'B'];
      pins.slice(0, 2).forEach((dsIdx, pos) => {
        if (dsIdx < 0 || dsIdx >= dataset.rowCount) return;
        const pxVal = dataset.xValues[dsIdx];
        if (pxVal < xStart || pxVal > xEnd) return;
        const px = mapX(pxVal);
        const pCol = pinCols[pos];

        ctx.save();
        ctx.strokeStyle = pCol;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(px, panel.top);
        ctx.lineTo(px, panel.bottom);
        ctx.stroke();
        ctx.restore();

        // Diamond markers on each visible series in this panel
        for (const s of panelSeries) {
          const yv = s.values[dsIdx];
          const cfg = dataset.axes[s.axisId];
          if (!Number.isFinite(yv) || (cfg.logScale && yv <= 0)) continue;
          const py = mapYFor(s.axisId)(yv);
          drawDiamond(ctx, px, py, 5.5, pCol, theme.plotBg);
        }

        // Badge label on top panel
        if (panelIdx === 0) {
          const bw = 20;
          const bh = 17;
          const bx = Math.max(layout.plotLeft + 2, Math.min(layout.plotRight - bw - 2, px - bw / 2));
          const by = panel.top + 5;
          roundRect(ctx, bx, by, bw, bh, 4);
          ctx.fillStyle = pCol;
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${Math.round(10 * fs)}px ${FONT_STACK}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(pinLabels[pos], bx + bw / 2, by + bh / 2 + 0.5);
        }
      });
    }

    ctx.restore(); // End plot clip

    // Draw Y-axes for this panel
    panel.axisIds.forEach((axId, localIdx) => {
      const cfg = dataset.axes[axId];
      const [lo, hi] = axisBounds[axId];
      const ticks = cfg.logScale
        ? computeLogTicks(lo, hi)
        : computeNiceTicks(lo, hi, Math.max(3, Math.floor(panel.height / 48)));
      const my = mapYFor(axId);
      const isLeft = localIdx === 0;
      const offset = localIdx >= 2 ? (localIdx - 1) * AXIS_OUTWARD_STEP : 0;
      const spineX = isLeft ? layout.plotLeft : layout.plotRight + offset;

      // Track hit box for mouse wheel zoom on this axis
      axisPositions.push({
        axisId: axId,
        panelTop: panel.top,
        panelBottom: panel.bottom,
        xMin: isLeft ? 0 : spineX - 8,
        xMax: isLeft ? layout.plotLeft + 4 : spineX + AXIS_OUTWARD_STEP - 8,
      });

      // Spine line
      ctx.strokeStyle = cfg.color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(spineX, panel.top);
      ctx.lineTo(spineX, panel.bottom);
      ctx.stroke();

      // Tick marks and labels
      ctx.fillStyle = cfg.color;
      ctx.font = `500 ${Math.round(10 * fs)}px ${MONO_STACK}`;
      ctx.textAlign = isLeft ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      for (const v of ticks) {
        const py = my(v);
        if (py < panel.top - 2 || py > panel.bottom + 2) continue;
        ctx.beginPath();
        ctx.moveTo(spineX, py);
        ctx.lineTo(spineX + (isLeft ? -5 : 5), py);
        ctx.stroke();
        const label = formatTick(v, hi - lo);
        ctx.fillText(label, spineX + (isLeft ? -8 : 8), py);
      }

      // Rotated axis title
      ctx.save();
      const labelX = isLeft ? spineX - 58 : spineX + 54;
      const labelY = panel.top + panel.height / 2;
      ctx.translate(labelX, labelY);
      ctx.rotate(isLeft ? -Math.PI / 2 : Math.PI / 2);
      ctx.fillStyle = cfg.color;
      ctx.font = `700 ${Math.round(10.5 * fs)}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const axTitle = formatAxisTitle(cfg);
      ctx.fillText(axTitle, 0, 0, panel.height - 6);
      ctx.restore();
    });

    // Bottom X spine on each panel
    ctx.strokeStyle = theme.spineColor;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(layout.plotLeft, panel.bottom);
    ctx.lineTo(layout.plotRight, panel.bottom);
    ctx.stroke();

    // Draw X tick labels on bottom panel only
    if (panelIdx === layout.panels.length - 1) {
      ctx.fillStyle = theme.textColor;
      ctx.font = `500 ${Math.round(10 * fs)}px ${MONO_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const t of xTickData.major) {
        const px = mapX(t.value);
        if (px < layout.plotLeft - 2 || px > layout.plotRight + 2) continue;
        ctx.strokeStyle = theme.spineColor;
        ctx.beginPath();
        ctx.moveTo(px, panel.bottom);
        ctx.lineTo(px, panel.bottom + 5);
        ctx.stroke();
        ctx.fillText(t.label, px, panel.bottom + 8);
      }

      // X axis label
      ctx.fillStyle = theme.textColor;
      ctx.font = `600 ${Math.round(11 * fs)}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(
        dataset.xMode === 'datetime' ? (options.xLabel || 'Time') : (options.xLabel || dataset.xLabel),
        layout.plotLeft + layout.plotWidth / 2,
        panel.bottom + 24
      );
    }
  });

  // Legend
  if (options.legendPosition !== 'hidden' && visibleSeries.length > 0) {
    drawLegend(ctx, visibleSeries, layout, theme, fs);
  }

  // Embedded A/B Pin Summary Table (used in PNG export & optional toggle)
  if (pinTable) {
    drawPinSummaryBox(ctx, pinTable, layout, theme, fs);
  }

  // Hover crosshair, snap dots & smart tooltip
  if (hoverState && hoverState.active && sampleCount > 0 && hoverState.dsIdx >= 0) {
    drawHoverOverlay(ctx, dataset, visibleSeries, hoverState.dsIdx, xStart, xEnd, mapX, axisBounds, layout, theme, fs);
  }

  // Drag-to-zoom selection overlay
  if (hoverState && hoverState.dragBox) {
    const { x0, x1 } = hoverState.dragBox;
    const left = Math.max(layout.plotLeft, Math.min(x0, x1));
    const right = Math.min(layout.plotRight, Math.max(x0, x1));
    if (right - left > 4) {
      ctx.save();
      ctx.fillStyle = 'rgba(2, 132, 199, 0.14)';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.2;
      ctx.fillRect(left, layout.plotTop, right - left, layout.plotHeight);
      ctx.strokeRect(left, layout.plotTop, right - left, layout.plotHeight);
      ctx.restore();
    }
  }

  return {
    layout,
    axisBounds,
    axisPositions,
    startIdx,
    endIdx,
    sampleCount,
    xStart,
    xEnd,
    visibleSeries,
  };
}

function drawPanelBg(ctx, x, y, w, h, theme) {
  ctx.fillStyle = theme.plotBg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = theme.spineColor;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 0.8;
  ctx.strokeRect(x, y, w, h);
  ctx.globalAlpha = 1;
}

function drawDiamond(ctx, x, y, r, fill, stroke) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawLegend(ctx, visibleSeries, layout, theme, fs) {
  ctx.save();
  ctx.font = `500 ${Math.round(10.5 * fs)}px ${FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const items = visibleSeries.map((s) => {
    const label = s.unit ? `${s.label} (${s.unit})` : s.label;
    const width = ctx.measureText(label).width + 38;
    return { s, label, width };
  });

  const maxRowW = layout.width - 80;
  const rows = [];
  let curRow = [];
  let curW = 0;

  for (const it of items) {
    if (curRow.length > 0 && curW + it.width > maxRowW) {
      rows.push({ items: curRow, width: curW });
      curRow = [];
      curW = 0;
    }
    curRow.push(it);
    curW += it.width;
  }
  if (curRow.length > 0) rows.push({ items: curRow, width: curW });

  rows.forEach((row, rIdx) => {
    let x = (layout.width - row.width) / 2 + 8;
    const y = layout.legendY + rIdx * (18 * fs) + 4;
    for (const it of row.items) {
      // Sample line / dot
      if (it.s.chartType === 'scatter') {
        ctx.fillStyle = it.s.color;
        ctx.beginPath();
        ctx.arc(x + 9, y, 4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.save();
        ctx.strokeStyle = it.s.color;
        ctx.lineWidth = Math.max(2, it.s.lineWidth || 2);
        ctx.setLineDash(DASH_PATTERNS[it.s.lineStyle] || []);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 20, y);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = theme.textColor;
      ctx.fillText(it.label, x + 26, y + 0.5);
      x += it.width;
    }
  });
  ctx.restore();
}

function drawPinSummaryBox(ctx, pinTable, layout, theme, fs) {
  ctx.save();
  ctx.font = `600 ${Math.round(9.8 * fs)}px ${MONO_STACK}`;

  const colWidths = pinTable.headers.map((h, ci) => {
    let maxW = ctx.measureText(h).width;
    for (const row of pinTable.rows) {
      maxW = Math.max(maxW, ctx.measureText(row[ci]).width);
    }
    return maxW + 22;
  });

  const totalW = Math.min(layout.width - 28, colWidths.reduce((a, b) => a + b, 0) + 18);
  const scale = Math.min(1, (totalW - 18) / Math.max(1, colWidths.reduce((a, b) => a + b, 0)));
  const scaledW = colWidths.map((w) => w * scale);
  const boxH = 26 + pinTable.rows.length * 18 + 8;
  const x0 = (layout.width - totalW) / 2;
  const y0 = layout.height - boxH - 8;

  roundRect(ctx, x0, y0, totalW, boxH, 7);
  ctx.fillStyle = theme.summaryBg;
  ctx.fill();
  ctx.strokeStyle = theme.summaryBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  let cx = x0 + 9;
  const hy = y0 + 14;
  ctx.textBaseline = 'middle';
  pinTable.headers.forEach((h, ci) => {
    ctx.fillStyle = theme.mutedColor;
    ctx.font = `700 ${Math.round(9.2 * fs)}px ${MONO_STACK}`;
    ctx.textAlign = ci < 2 ? 'left' : 'right';
    const tx = ci < 2 ? cx + 4 : cx + scaledW[ci] - 4;
    ctx.fillText(h, tx, hy, scaledW[ci] - 6);
    cx += scaledW[ci];
  });

  ctx.strokeStyle = theme.summaryBorder;
  ctx.beginPath();
  ctx.moveTo(x0 + 8, y0 + 23);
  ctx.lineTo(x0 + totalW - 8, y0 + 23);
  ctx.stroke();

  pinTable.rows.forEach((row, ri) => {
    let rx = x0 + 9;
    const ry = y0 + 34 + ri * 18;
    const isDelta = ri === 2;
    row.forEach((cell, ci) => {
      ctx.fillStyle = isDelta ? theme.titleColor : theme.textColor;
      ctx.font = `${isDelta || ci === 0 ? '700' : '400'} ${Math.round(9.5 * fs)}px ${MONO_STACK}`;
      ctx.textAlign = ci < 2 ? 'left' : 'right';
      const tx = ci < 2 ? rx + 4 : rx + scaledW[ci] - 4;
      ctx.fillText(cell, tx, ry, scaledW[ci] - 6);
      rx += scaledW[ci];
    });
  });
  ctx.restore();
}

function drawHoverOverlay(ctx, dataset, visibleSeries, dsIdx, xStart, xEnd, mapX, axisBounds, layout, theme, fs) {
  const xv = dataset.xValues[dsIdx];
  if (xv < xStart || xv > xEnd) return;
  const px = mapX(xv);

  // Crosshair line across all panels
  ctx.save();
  ctx.strokeStyle = theme.crosshairColor;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(px, layout.plotTop);
  ctx.lineTo(px, layout.plotBottom);
  ctx.stroke();
  ctx.restore();

  // Snap dots on every visible series
  let anchorY = layout.plotTop + layout.plotHeight / 2;
  let anchorFound = false;
  for (const s of visibleSeries) {
    const yv = s.values[dsIdx];
    const cfg = dataset.axes[s.axisId];
    if (!Number.isFinite(yv) || (cfg.logScale && yv <= 0)) continue;
    const panel = layout.panels.find((p) => p.axisIds.includes(s.axisId));
    if (!panel) continue;
    const [lo, hi] = axisBounds[s.axisId];
    const py = cfg.logScale
      ? panel.bottom - ((Math.log10(yv) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * panel.height
      : panel.bottom - ((yv - lo) / (hi - lo)) * panel.height;
    if (py < panel.top - 4 || py > panel.bottom + 4) continue;
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fillStyle = s.color;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = theme.plotBg;
    ctx.stroke();
    if (!anchorFound) { anchorY = py; anchorFound = true; }
  }

  // Tooltip box
  const lines = [];
  lines.push({
    text: dataset.xMode === 'datetime' ? formatTimestamp(xv, 'full') : `${dataset.xLabel}: ${formatValue(xv)}`,
    color: theme.titleColor,
    bold: true,
    swatch: null,
  });
  for (const s of visibleSeries) {
    const yv = s.values[dsIdx];
    const valStr = Number.isFinite(yv) ? formatValue(yv) : 'NaN';
    const unitStr = s.unit ? ` ${s.unit}` : '';
    lines.push({
      text: `${s.label}: ${valStr}${unitStr}`,
      color: theme.textColor,
      bold: false,
      swatch: s.color,
    });
  }

  ctx.save();
  ctx.font = `500 ${Math.round(10 * fs)}px ${MONO_STACK}`;
  let maxTextW = 0;
  for (const ln of lines) {
    const w = ctx.measureText(ln.text).width + (ln.swatch ? 16 : 0);
    if (w > maxTextW) maxTextW = w;
  }
  const lineH = 15.5 * fs;
  const boxW = maxTextW + 22;
  const boxH = lines.length * lineH + 14;

  let tx = px + 14;
  if (tx + boxW > layout.plotRight - 4) tx = px - boxW - 14;
  tx = Math.max(layout.plotLeft + 4, tx);

  let ty = anchorY - boxH / 2;
  ty = Math.max(layout.plotTop + 4, Math.min(layout.plotBottom - boxH - 4, ty));

  // Soft shadow
  ctx.shadowColor = 'rgba(15, 23, 42, 0.14)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  roundRect(ctx, tx, ty, boxW, boxH, 7);
  ctx.fillStyle = theme.tooltipBg;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = theme.tooltipBorder;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  lines.forEach((ln, idx) => {
    const ly = ty + 11 + idx * lineH + lineH * 0.2;
    let lx = tx + 10;
    if (ln.swatch) {
      ctx.fillStyle = ln.swatch;
      ctx.beginPath();
      ctx.arc(lx + 4, ly, 3.8, 0, Math.PI * 2);
      ctx.fill();
      lx += 13;
    }
    ctx.fillStyle = ln.color;
    ctx.font = `${ln.bold ? '700' : '500'} ${Math.round(9.8 * fs)}px ${MONO_STACK}`;
    ctx.fillText(ln.text, lx, ly);
  });
  ctx.restore();
}

/**
 * Render chart directly to an offscreen high-DPI canvas and return PNG Blob.
 */
export async function exportChartPNG(state, width = 1400, height = 820, scaleFactor = 2) {
  const offscreen = document.createElement('canvas');
  const exportState = {
    ...state,
    options: {
      ...state.options,
      includePinSummary: state.options.includePinSummaryInExport !== false,
    },
  };
  renderChartToCanvas(offscreen, exportState, null, scaleFactor, { width, height });
  return new Promise((resolve, reject) => {
    offscreen.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to generate PNG image.'));
    }, 'image/png');
  });
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Export the current chart view as clean vector SVG markup.
 */
export function exportChartSVG(state, width = 1280, height = 740) {
  const { dataset, view, options, pins } = state;
  if (!dataset || dataset.rowCount === 0) return '';

  const theme = THEMES[options.theme] || THEMES.light;
  const activeAxes = getActiveAxisIds(dataset);
  const visibleSeries = dataset.series.filter((s) => s.visible);
  const includeSummary = options.includePinSummaryInExport !== false;
  const pinTable = includeSummary ? buildPinSummaryTable(dataset, visibleSeries, pins) : null;
  const layout = computeLayout(dataset, activeAxes, { ...options, includePinSummary: includeSummary }, width, height, pinTable);
  const fs = layout.fontScale;

  const dataStart = dataset.xValues[0];
  const dataEnd = dataset.xValues[dataset.rowCount - 1];
  const xStart = Number.isFinite(view.xStart) ? view.xStart : dataStart;
  const xEnd = Number.isFinite(view.xEnd) && view.xEnd > xStart ? view.xEnd : (dataEnd > xStart ? dataEnd : xStart + 1);
  const [startIdx, endIdx] = sliceIndexRange(dataset.xValues, xStart, xEnd);
  const mapX = (xv) => layout.plotLeft + ((xv - xStart) / (xEnd - xStart)) * layout.plotWidth;

  const smaCache = new Map();
  for (const s of visibleSeries) {
    if (s.movingAvgWindow > 1 && endIdx - startIdx > 1) {
      smaCache.set(s.id, computeSMA(s.values, s.movingAvgWindow, startIdx, endIdx));
    }
  }
  const axisBounds = {};
  for (const axId of activeAxes) {
    const members = visibleSeries.filter((s) => s.axisId === axId);
    axisBounds[axId] = resolveAxisBounds(dataset.axes[axId], members, startIdx, endIdx, smaCache);
  }

  const targetXTicks = Math.max(4, Math.min(11, Math.floor(layout.plotWidth / 115)));
  const xTickData =
    dataset.xMode === 'datetime'
      ? computeTimeTicks(xStart, xEnd, targetXTicks)
      : {
          major: computeNiceTicks(xStart, xEnd, targetXTicks).map((v) => ({
            value: v,
            label: formatTick(v, xEnd - xStart),
          })),
          minor: [],
        };

  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`);
  out.push(`<rect width="${width}" height="${height}" fill="${theme.canvasBg}"/>`);

  // Title & subtitle
  const titleText = (options.title || '').trim() || dataset.sourceName;
  out.push(`<text x="${width / 2}" y="${layout.titleY + 12}" text-anchor="middle" font-family="${escapeXml(FONT_STACK)}" font-size="${14.5 * fs}" font-weight="700" fill="${theme.titleColor}">${escapeXml(titleText)}</text>`);
  if (options.showSubtitle !== false) {
    const subText = dataset.xMode === 'datetime'
      ? `${formatTimestamp(xStart, 'full')} → ${formatTimestamp(xEnd, 'full')}  |  Samples: ${(endIdx - startIdx).toLocaleString()}`
      : `${dataset.xLabel}: ${formatValue(xStart)} → ${formatValue(xEnd)}  |  Samples: ${(endIdx - startIdx).toLocaleString()}`;
    out.push(`<text x="${width / 2}" y="${layout.titleY + 34}" text-anchor="middle" font-family="${escapeXml(FONT_STACK)}" font-size="${11 * fs}" fill="${theme.subtitleColor}">${escapeXml(subText)}</text>`);
  }

  // Panels
  layout.panels.forEach((panel, panelIdx) => {
    const clipId = `clip_p_${panelIdx}`;
    out.push(`<defs><clipPath id="${clipId}"><rect x="${layout.plotLeft}" y="${panel.top}" width="${layout.plotWidth}" height="${panel.height}"/></clipPath></defs>`);
    out.push(`<rect x="${layout.plotLeft}" y="${panel.top}" width="${layout.plotWidth}" height="${panel.height}" fill="${theme.plotBg}" stroke="${theme.spineColor}" stroke-opacity="0.35"/>`);

    const primaryAxId = panel.axisIds[0];
    const [pLo, pHi] = axisBounds[primaryAxId];
    const mapYFor = (axId) => {
      const cfg = dataset.axes[axId];
      const [lo, hi] = axisBounds[axId];
      if (cfg.logScale) {
        const l0 = Math.log10(lo);
        const l1 = Math.log10(hi);
        return (v) => panel.bottom - ((Math.log10(Math.max(1e-12, v)) - l0) / (l1 - l0)) * panel.height;
      }
      return (v) => panel.bottom - ((v - lo) / (hi - lo)) * panel.height;
    };

    if (options.showGrid) {
      for (const t of xTickData.major) {
        const px = mapX(t.value);
        if (px >= layout.plotLeft && px <= layout.plotRight) {
          out.push(`<line x1="${px.toFixed(1)}" y1="${panel.top}" x2="${px.toFixed(1)}" y2="${panel.bottom}" stroke="${theme.gridMajor}" stroke-width="0.9"/>`);
        }
      }
      const gridTicks = dataset.axes[primaryAxId].logScale
        ? computeLogTicks(pLo, pHi)
        : computeNiceTicks(pLo, pHi, Math.max(3, Math.floor(panel.height / 52)));
      const pMapY = mapYFor(primaryAxId);
      for (const v of gridTicks) {
        const py = pMapY(v);
        if (py >= panel.top && py <= panel.bottom) {
          out.push(`<line x1="${layout.plotLeft}" y1="${py.toFixed(1)}" x2="${layout.plotRight}" y2="${py.toFixed(1)}" stroke="${theme.gridMajor}" stroke-width="0.9"/>`);
        }
      }
    }

    out.push(`<g clip-path="url(#${clipId})">`);
    const panelSeries = visibleSeries.filter((s) => panel.axisIds.includes(s.axisId));
    for (const s of panelSeries) {
      const cfg = dataset.axes[s.axisId];
      const my = mapYFor(s.axisId);
      const lw = Math.max(0.75, (s.lineWidth || 2) * (options.lineWidthScale || 1));
      const dashAttr = SVG_DASH_PATTERNS[s.lineStyle] ? ` stroke-dasharray="${SVG_DASH_PATTERNS[s.lineStyle]}"` : '';

      if (s.chartType === 'scatter') {
        for (let i = startIdx; i < endIdx; i++) {
          const yv = s.values[i];
          if (!Number.isFinite(yv) || (cfg.logScale && yv <= 0)) continue;
          out.push(`<circle cx="${mapX(dataset.xValues[i]).toFixed(1)}" cy="${my(yv).toFixed(1)}" r="${s.markerSize || 3}" fill="${s.color}"/>`);
        }
      } else {
        const segs = buildPixelPolyline(dataset.xValues, s.values, startIdx, endIdx, mapX, my, layout.plotWidth, cfg.logScale, !!options.bridgeGaps);
        for (const seg of segs) {
          if (seg.length === 0) continue;
          const pts = [];
          pts.push(`M${seg[0][0].toFixed(1)},${seg[0][1].toFixed(1)}`);
          for (let k = 1; k < seg.length; k++) {
            if (s.chartType === 'step') pts.push(`L${seg[k][0].toFixed(1)},${seg[k - 1][1].toFixed(1)}`);
            pts.push(`L${seg[k][0].toFixed(1)},${seg[k][1].toFixed(1)}`);
          }
          if (s.chartType === 'area' && seg.length > 1) {
            const baseY = cfg.logScale ? panel.bottom : Math.min(panel.bottom, Math.max(panel.top, my(0)));
            const areaD = `${pts.join(' ')} L${seg[seg.length - 1][0].toFixed(1)},${baseY.toFixed(1)} L${seg[0][0].toFixed(1)},${baseY.toFixed(1)} Z`;
            out.push(`<path d="${areaD}" fill="${s.color}" fill-opacity="${s.fillOpacity != null ? s.fillOpacity : 0.16}"/>`);
          }
          out.push(`<path d="${pts.join(' ')}" fill="none" stroke="${s.color}" stroke-width="${lw}" stroke-linejoin="round" stroke-linecap="round"${dashAttr}/>`);
        }
      }
    }

    // Pins in SVG
    if (pins && pins.length > 0) {
      const pinCols = [theme.pinA, theme.pinB];
      pins.slice(0, 2).forEach((dsIdx, pos) => {
        if (dsIdx < 0 || dsIdx >= dataset.rowCount) return;
        const pxVal = dataset.xValues[dsIdx];
        if (pxVal < xStart || pxVal > xEnd) return;
        const px = mapX(pxVal);
        out.push(`<line x1="${px.toFixed(1)}" y1="${panel.top}" x2="${px.toFixed(1)}" y2="${panel.bottom}" stroke="${pinCols[pos]}" stroke-width="1.5" stroke-dasharray="3 3"/>`);
      });
    }
    out.push(`</g>`);

    // Axes
    panel.axisIds.forEach((axId, localIdx) => {
      const cfg = dataset.axes[axId];
      const [lo, hi] = axisBounds[axId];
      const ticks = cfg.logScale ? computeLogTicks(lo, hi) : computeNiceTicks(lo, hi, Math.max(3, Math.floor(panel.height / 48)));
      const my = mapYFor(axId);
      const isLeft = localIdx === 0;
      const offset = localIdx >= 2 ? (localIdx - 1) * AXIS_OUTWARD_STEP : 0;
      const spineX = isLeft ? layout.plotLeft : layout.plotRight + offset;
      out.push(`<line x1="${spineX}" y1="${panel.top}" x2="${spineX}" y2="${panel.bottom}" stroke="${cfg.color}" stroke-width="1.25"/>`);
      for (const v of ticks) {
        const py = my(v);
        if (py < panel.top - 2 || py > panel.bottom + 2) continue;
        const tx = spineX + (isLeft ? -8 : 8);
        out.push(`<text x="${tx}" y="${(py + 3.5).toFixed(1)}" text-anchor="${isLeft ? 'end' : 'start'}" font-family="${escapeXml(MONO_STACK)}" font-size="${10 * fs}" fill="${cfg.color}">${escapeXml(formatTick(v, hi - lo))}</text>`);
      }
      const lx = isLeft ? spineX - 58 : spineX + 54;
      const ly = panel.top + panel.height / 2;
      out.push(`<text transform="translate(${lx},${ly}) rotate(${isLeft ? -90 : 90})" text-anchor="middle" font-family="${escapeXml(FONT_STACK)}" font-size="${10.5 * fs}" font-weight="700" fill="${cfg.color}">${escapeXml(formatAxisTitle(cfg))}</text>`);
    });

    out.push(`<line x1="${layout.plotLeft}" y1="${panel.bottom}" x2="${layout.plotRight}" y2="${panel.bottom}" stroke="${theme.spineColor}" stroke-width="1.1"/>`);
    if (panelIdx === layout.panels.length - 1) {
      for (const t of xTickData.major) {
        const px = mapX(t.value);
        if (px < layout.plotLeft - 2 || px > layout.plotRight + 2) continue;
        out.push(`<text x="${px.toFixed(1)}" y="${panel.bottom + 18}" text-anchor="middle" font-family="${escapeXml(MONO_STACK)}" font-size="${10 * fs}" fill="${theme.textColor}">${escapeXml(t.label)}</text>`);
      }
      out.push(`<text x="${layout.plotLeft + layout.plotWidth / 2}" y="${panel.bottom + 34}" text-anchor="middle" font-family="${escapeXml(FONT_STACK)}" font-size="${11 * fs}" font-weight="600" fill="${theme.textColor}">${escapeXml(dataset.xMode === 'datetime' ? 'Time' : dataset.xLabel)}</text>`);
    }
  });

  // Simple legend row in SVG
  if (options.legendPosition !== 'hidden' && visibleSeries.length > 0) {
    const step = Math.min(180, (width - 80) / visibleSeries.length);
    const startX = width / 2 - (step * visibleSeries.length) / 2 + 12;
    visibleSeries.forEach((s, idx) => {
      const lx = startX + idx * step;
      const ly = layout.legendY + 4;
      const dashAttr = SVG_DASH_PATTERNS[s.lineStyle] ? ` stroke-dasharray="${SVG_DASH_PATTERNS[s.lineStyle]}"` : '';
      out.push(`<line x1="${lx}" y1="${ly}" x2="${lx + 20}" y2="${ly}" stroke="${s.color}" stroke-width="2.2"${dashAttr}/>`);
      out.push(`<text x="${lx + 26}" y="${ly + 3.5}" font-family="${escapeXml(FONT_STACK)}" font-size="${10.5 * fs}" fill="${theme.textColor}">${escapeXml(s.unit ? `${s.label} (${s.unit})` : s.label)}</text>`);
    });
  }

  // Embedded A/B Pin Summary Table in SVG
  if (pinTable) {
    const totalCols = pinTable.headers.length;
    const padX = 14;
    const boxW = Math.min(width - 40, Math.max(460, totalCols * 140));
    const colW = (boxW - 2 * padX) / totalCols;
    const boxH = 26 + pinTable.rows.length * 18 + 8;
    const x0 = (width - boxW) / 2;
    const y0 = height - boxH - 8;
    out.push(`<rect x="${x0}" y="${y0}" width="${boxW}" height="${boxH}" rx="7" fill="${theme.summaryBg}" stroke="${theme.summaryBorder}" stroke-width="1"/>`);
    pinTable.headers.forEach((h, ci) => {
      const anchor = ci < 2 ? 'start' : 'end';
      const tx = ci < 2 ? x0 + padX + ci * colW : x0 + padX + (ci + 1) * colW - 4;
      out.push(`<text x="${tx.toFixed(1)}" y="${(y0 + 16).toFixed(1)}" text-anchor="${anchor}" font-family="${escapeXml(MONO_STACK)}" font-size="${9.2 * fs}" font-weight="700" fill="${theme.mutedColor}">${escapeXml(h)}</text>`);
    });
    out.push(`<line x1="${x0 + 8}" y1="${y0 + 23}" x2="${x0 + boxW - 8}" y2="${y0 + 23}" stroke="${theme.summaryBorder}" stroke-width="1"/>`);
    pinTable.rows.forEach((row, ri) => {
      const ry = y0 + 37 + ri * 18;
      const isDelta = ri === 2;
      row.forEach((cell, ci) => {
        const anchor = ci < 2 ? 'start' : 'end';
        const tx = ci < 2 ? x0 + padX + ci * colW : x0 + padX + (ci + 1) * colW - 4;
        const fill = isDelta ? theme.titleColor : theme.textColor;
        const weight = isDelta || ci === 0 ? '700' : '400';
        out.push(`<text x="${tx.toFixed(1)}" y="${ry.toFixed(1)}" text-anchor="${anchor}" font-family="${escapeXml(MONO_STACK)}" font-size="${9.4 * fs}" font-weight="${weight}" fill="${fill}">${escapeXml(cell)}</text>`);
      });
    });
  }

  out.push(`</svg>`);
  return out.join('\n');
}

/**
 * Render compact interactive sparkline overview scrollbar showing the entire
 * dataset span with a highlighted active viewport window.
 */
export function renderOverviewToCanvas(canvas, state) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(200, Math.floor(rect.width));
  const height = Math.max(32, Math.floor(rect.height));
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const theme = THEMES[state.options.theme] || THEMES.light;
  ctx.fillStyle = theme.plotBg;
  ctx.fillRect(0, 0, width, height);

  const ds = state.dataset;
  if (!ds || ds.rowCount < 2) return;

  const dataStart = ds.xValues[0];
  const dataEnd = ds.xValues[ds.rowCount - 1];
  const span = Math.max(1e-9, dataEnd - dataStart);
  const padY = 4;
  const innerH = height - padY * 2;
  const mapX = (xv) => ((xv - dataStart) / span) * width;

  // Draw up to 3 visible series sparklines
  const visible = ds.series.filter((s) => s.visible).slice(0, 3);
  for (const s of visible) {
    let lo = Infinity;
    let hi = -Infinity;
    const stride = Math.max(1, Math.floor(ds.rowCount / width));
    for (let i = 0; i < ds.rowCount; i += stride) {
      const v = s.values[i];
      if (!Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue;
    const ySpan = hi === lo ? 1 : hi - lo;
    const mapY = (v) => padY + innerH - ((v - lo) / ySpan) * innerH;

    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < ds.rowCount; i += stride) {
      const v = s.values[i];
      if (!Number.isFinite(v)) {
        if (!state.options.bridgeGaps) started = false;
        continue;
      }
      const px = mapX(ds.xValues[i]);
      const py = mapY(v);
      if (!started) { ctx.moveTo(px, py); started = true; }
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Highlight active window box
  const xStart = Number.isFinite(state.view.xStart) ? Math.max(dataStart, state.view.xStart) : dataStart;
  const xEnd = Number.isFinite(state.view.xEnd) ? Math.min(dataEnd, state.view.xEnd) : dataEnd;
  const vx0 = mapX(xStart);
  const vx1 = Math.max(vx0 + 6, mapX(xEnd));

  ctx.fillStyle = state.options.theme === 'dark' ? 'rgba(15, 23, 42, 0.58)' : 'rgba(15, 23, 42, 0.14)';
  ctx.fillRect(0, 0, vx0, height);
  ctx.fillRect(vx1, 0, Math.max(0, width - vx1), height);

  ctx.strokeStyle = state.options.theme === 'dark' ? '#38bdf8' : '#0284c7';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(vx0 + 0.5, 1, Math.max(4, vx1 - vx0 - 1), height - 2);
}
