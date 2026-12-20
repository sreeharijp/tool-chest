/**
 * Generic RFC-4180 CSV/TSV/semicolon/pipe parser with flexible timestamp
 * detection, numeric X-axis fallback, unit inference, and smart axis grouping.
 */

export const SERIES_PALETTE = [
  '#1f3b57', // Deep Slate Navy (Voltage style from reference)
  '#0284c7', // Sky Blue
  '#d97706', // Amber
  '#16a34a', // Emerald
  '#dc2626', // Crimson
  '#7c3aed', // Violet
  '#0d9488', // Teal
  '#be185d', // Magenta
  '#2563eb', // Royal Blue
  '#b45309', // Burnt Ochre
  '#059669', // Forest Green
  '#9333ea', // Purple
];

export const AXIS_DEFAULT_COLORS = {
  y0: '#1f3b57', // Left Y
  y1: '#0369a1', // Right Y1
  y2: '#c2410c', // Right Y2 (outer)
  y3: '#15803d', // Right Y3 (outer 2)
};

export const TIME_COLUMN_HINTS = [
  'timestamp', 'datetime', 'date_time', 'time', 'date',
  'logged_at', 'recorded_at', 'created_at', 'sample_time',
  'epoch', 'unix', 'unix_ts', 'utc', 'ts',
];

export const NUMERIC_X_HINTS = [
  'elapsed', 'elapsed_s', 'elapsed_sec', 'seconds', 'sec', 'ms', 't', 'index', 'step', 'x', 'sample',
];

/**
 * Auto-detect CSV delimiter from the first few non-empty, non-comment lines.
 */
export function detectDelimiter(text) {
  const candidates = [',', ';', '\t', '|'];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'))
    .slice(0, 12);

  if (lines.length === 0) return ',';

  let bestDelim = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = lines.map((line) => countUnquoted(line, delim));
    const nonZero = counts.filter((c) => c > 0);
    if (nonZero.length === 0) continue;
    const avg = nonZero.reduce((a, b) => a + b, 0) / lines.length;
    const first = counts[0];
    const consistency = counts.filter((c) => c === first).length / counts.length;
    const score = avg * (0.4 + 0.6 * consistency);
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }
  return bestDelim;
}

function countUnquoted(line, delim) {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (ch === delim && !inQuotes) {
      count++;
    }
  }
  return count;
}

/**
 * State-machine CSV parser supporting quoted fields, escaped quotes, CRLF/LF.
 */
export function parseDelimitedRows(rawText, delimiter = null) {
  const text = rawText.replace(/^\uFEFF/, '');
  const delim = delimiter || detectDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const len = text.length;

  while (i < len) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      i++;
      continue;
    }

    if (ch === delim) {
      row.push(field);
      field = '';
      i++;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '') && !row[0].trim().startsWith('#')) {
        rows.push(row);
      }
      row = [];
      if (ch === '\r' && i + 1 < len && text[i + 1] === '\n') i += 2;
      else i++;
      continue;
    }

    field += ch;
    i++;
  }

  // Trailing row
  row.push(field);
  if (row.some((cell) => cell.trim() !== '') && !row[0].trim().startsWith('#')) {
    rows.push(row);
  }

  return { rows, delimiter: delim };
}

/**
 * Parse a numeric cell value cleanly. Returns NaN if empty/invalid.
 */
export function parseNumeric(raw) {
  if (raw == null) return NaN;
  const text = String(raw).trim();
  if (!text) return NaN;
  const lower = text.toLowerCase();
  if (lower === 'nan' || lower === 'none' || lower === 'null' || lower === 'n/a' || lower === '-' || lower === '–' || lower === 'na') {
    return NaN;
  }
  // Support European decimal comma only when unambiguously numeric (e.g. "12,34")
  const normalized = /^-?\d+,\d+$/.test(text) ? text.replace(',', '.') : text.replace(/,/g, '');
  const val = Number(normalized);
  return Number.isFinite(val) ? val : NaN;
}

/**
 * Parse flexible timestamp strings into epoch milliseconds.
 * Returns NaN if the string cannot be interpreted as a valid timestamp.
 *
 * @param {string} raw
 * @param {boolean} preferMDY - If true, interpret ambiguous XX/YY/YYYY as MM/DD/YYYY
 * @param {number|null} baseDayMs - Midnight local ms used when parsing time-only strings (HH:MM:SS)
 */
export function parseTimestampMs(raw, preferMDY = false, baseDayMs = null) {
  if (raw == null) return NaN;
  const text = String(raw).trim();
  if (!text) return NaN;

  // Numeric Unix epoch check (seconds / ms / µs)
  if (/^\d{9,17}(\.\d+)?$/.test(text)) {
    const num = Number(text);
    if (num >= 1e15) return num / 1000; // microseconds -> ms
    if (num >= 1e12) return num;        // milliseconds
    if (num >= 1e9) return num * 1000;  // seconds -> ms
  }

  // Time-only: HH:MM:SS(.fff) or HH:MM
  let m = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/);
  if (m) {
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    const ss = m[3] ? Number(m[3]) : 0;
    const ms = m[4] ? Number((m[4] + '000').slice(0, 3)) : 0;
    if (hh < 24 && mm < 60 && ss < 60) {
      const base = baseDayMs != null ? new Date(baseDayMs) : new Date();
      base.setHours(hh, mm, ss, ms);
      return base.getTime();
    }
  }

  // YYYY-MM-DD[ T]HH:MM:SS(.fff) or YYYY/MM/DD ...
  m = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:?\d{2})?)?$/);
  if (m) {
    const tz = m[8];
    if (tz) {
      const iso = `${m[1]}-${pad2(m[2])}-${pad2(m[3])}T${pad2(m[4] || 0)}:${pad2(m[5] || 0)}:${pad2(m[6] || 0)}.${((m[7] || '') + '000').slice(0, 3)}${tz}`;
      const t = Date.parse(iso);
      if (Number.isFinite(t)) return t;
    }
    const year = Number(m[1]);
    const mon = Number(m[2]);
    const day = Number(m[3]);
    const hh = m[4] ? Number(m[4]) : 0;
    const mm = m[5] ? Number(m[5]) : 0;
    const ss = m[6] ? Number(m[6]) : 0;
    const ms = m[7] ? Number((m[7] + '000').slice(0, 3)) : 0;
    const dt = new Date(year, mon - 1, day, hh, mm, ss, ms);
    if (dt.getFullYear() === year && dt.getMonth() === mon - 1 && dt.getDate() === day) {
      return dt.getTime();
    }
  }

  // DD-MM-YYYY / DD/MM/YYYY / MM/DD/YYYY [HH:MM:SS(.fff)]
  m = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = Number(m[3]);
    let day = a;
    let mon = b;
    if (a > 12 && b <= 12) { day = a; mon = b; }
    else if (b > 12 && a <= 12) { day = b; mon = a; }
    else if (preferMDY) { mon = a; day = b; }
    const hh = m[4] ? Number(m[4]) : 0;
    const mm = m[5] ? Number(m[5]) : 0;
    const ss = m[6] ? Number(m[6]) : 0;
    const ms = m[7] ? Number((m[7] + '000').slice(0, 3)) : 0;
    const dt = new Date(year, mon - 1, day, hh, mm, ss, ms);
    if (dt.getFullYear() === year && dt.getMonth() === mon - 1 && dt.getDate() === day) {
      return dt.getTime();
    }
  }

  // Fallback to native Date.parse (handles RFC 2822, "Dec 20, 2026 10:00", etc.)
  const fallback = Date.parse(text);
  return Number.isFinite(fallback) ? fallback : NaN;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Infer a friendly display label and unit from a CSV column name.
 */
export function inferLabelAndUnit(header) {
  const raw = String(header || '').trim();
  // Match parenthetical or bracketed unit: "Voltage (V)" or "Temp [°C]"
  let m = raw.match(/^(.+?)\s*[\(\[]([^\)\]]{1,12})[\)\]]\s*$/);
  if (m) {
    return { label: m[1].trim(), unit: m[2].trim() };
  }
  // Match common suffix patterns like _v, _a, _w, _kw, _c, _f, _pct, _ms, _hz, _hpa, _mbps, _gb
  const lower = raw.toLowerCase();
  const suffixMap = [
    [/_(?:degc|deg_c|celsius|temp_c|_c)$|_c$/, '°C'],
    [/_(?:degf|deg_f|fahrenheit|temp_f)$|_f$/, '°F'],
    [/_(?:pct|percent|rh)$/, '%'],
    [/_(?:kv)$/, 'kV'],
    [/_(?:mv)$/, 'mV'],
    [/_(?:v|volt|volts)$/, 'V'],
    [/_(?:ma)$/, 'mA'],
    [/_(?:a|amp|amps)$/, 'A'],
    [/_(?:kwh)$/, 'kWh'],
    [/_(?:wh)$/, 'Wh'],
    [/_(?:kw)$/, 'kW'],
    [/_(?:mw)$/, 'MW'],
    [/_(?:w|watt|watts)$/, 'W'],
    [/_(?:hz)$/, 'Hz'],
    [/_(?:hpa)$/, 'hPa'],
    [/_(?:bar)$/, 'bar'],
    [/_(?:psi)$/, 'psi'],
    [/_(?:ms)$/, 'ms'],
    [/_(?:mbps)$/, 'Mbps'],
    [/_(?:gb|gib)$/, 'GB'],
    [/_(?:mb|mib)$/, 'MB'],
    [/_(?:rpm)$/, 'RPM'],
    [/_(?:usd)$/, '$'],
    [/_(?:dbm)$/, 'dBm'],
    [/_(?:db)$/, 'dB'],
    [/_(?:ppm)$/, 'ppm'],
    [/_(?:lux)$/, 'lux'],
    [/_(?:iops)$/, 'IOPS'],
    [/_(?:s|sec)$/, 's'],
  ];
  for (const [re, unit] of suffixMap) {
    if (re.test(lower)) {
      const cleaned = raw.replace(re, '').replace(/[_-]+/g, ' ').trim();
      return {
        label: cleaned ? titleCasePreserveCaps(cleaned) : raw,
        unit,
      };
    }
  }
  return {
    label: titleCasePreserveCaps(raw.replace(/[_-]+/g, ' ').trim() || raw),
    unit: '',
  };
}

function titleCasePreserveCaps(str) {
  return str.split(/\s+/).map((w) => {
    if (/^(ch\d+|dc|ac|cpu|ram|gpu|io|ph|co2|pm2\.?5|aqi|rpm|soc|soh|url|api|dns|usd|eur|vwap)$/i.test(w)) {
      return w.toUpperCase();
    }
    if (w.length <= 2 && /^[A-Z]+$/.test(w)) return w;
    return w.charAt(0).toUpperCase() + w.slice(1);
  }).join(' ');
}

/**
 * Inspect columns and decide whether date strings prefer MM/DD/YYYY.
 */
function detectMDYPreference(rows, colIdx) {
  let seenFirstGt12 = false;
  let seenSecondGt12 = false;
  const limit = Math.min(rows.length, 200);
  for (let r = 0; r < limit; r++) {
    const val = (rows[r][colIdx] || '').trim();
    const m = val.match(/^(\d{1,2})[-/](\d{1,2})[-/]\d{4}/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 12 && b <= 12) seenFirstGt12 = true;
    if (b > 12 && a <= 12) seenSecondGt12 = true;
  }
  return seenSecondGt12 && !seenFirstGt12;
}

/**
 * Auto-detect best X-axis column index and mode ('datetime' | 'numeric' | 'row').
 */
export function detectXColumn(headers, dataRows) {
  const sampleRows = dataRows.slice(0, 60);
  const normHeaders = headers.map((h) => h.trim().toLowerCase());

  // 1) Look for explicitly named timestamp column that parses cleanly
  for (const hint of TIME_COLUMN_HINTS) {
    const idx = normHeaders.findIndex((h) => h === hint || h.includes(hint));
    if (idx >= 0) {
      const preferMDY = detectMDYPreference(dataRows, idx);
      const valid = sampleRows.filter((r) => Number.isFinite(parseTimestampMs(r[idx], preferMDY))).length;
      if (valid >= Math.max(1, sampleRows.length * 0.6)) {
        return { xColIndex: idx, xMode: 'datetime', preferMDY };
      }
      // Could be numeric epoch/elapsed time
      const numValid = sampleRows.filter((r) => Number.isFinite(parseNumeric(r[idx]))).length;
      if (numValid >= Math.max(1, sampleRows.length * 0.7)) {
        return { xColIndex: idx, xMode: 'numeric', preferMDY: false };
      }
    }
  }

  // 2) Scan any column for timestamp parseability
  for (let idx = 0; idx < headers.length; idx++) {
    const preferMDY = detectMDYPreference(dataRows, idx);
    let tsValid = 0;
    for (const r of sampleRows) {
      const cell = (r[idx] || '').trim();
      // Ignore plain small numbers (avoid mistaking measurement columns for timestamps)
      if (/^-?\d+(\.\d+)?$/.test(cell) && Number(cell) < 1e9) continue;
      if (Number.isFinite(parseTimestampMs(cell, preferMDY))) tsValid++;
    }
    if (tsValid >= Math.max(2, sampleRows.length * 0.65)) {
      return { xColIndex: idx, xMode: 'datetime', preferMDY };
    }
  }

  // 3) Look for explicit numeric X column
  for (const hint of NUMERIC_X_HINTS) {
    const idx = normHeaders.findIndex((h) => h === hint);
    if (idx >= 0) {
      const numValid = sampleRows.filter((r) => Number.isFinite(parseNumeric(r[idx]))).length;
      if (numValid >= Math.max(1, sampleRows.length * 0.7)) {
        return { xColIndex: idx, xMode: 'numeric', preferMDY: false };
      }
    }
  }

  // 4) Fallback to row index
  return { xColIndex: -1, xMode: 'row', preferMDY: false };
}

/**
 * Compute summary statistics for an array of numbers.
 */
export function computeStats(values, startIdx = 0, endIdx = values.length) {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  let first = NaN;
  let last = NaN;

  const end = Math.min(values.length, endIdx);
  for (let i = Math.max(0, startIdx); i < end; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (count === 0) first = v;
    last = v;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    sumSq += v * v;
    count++;
  }

  if (count === 0) return null;
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  return {
    min,
    max,
    mean,
    std: Math.sqrt(variance),
    count,
    first,
    last,
    delta: last - first,
  };
}

/**
 * Automatically assign series to up to 3 independent Y-axes (y0, y1, y2)
 * based on unit similarity and value magnitude so multi-unit datasets look crisp right away.
 */
export function autoAssignAxes(seriesList) {
  const groups = []; // [{ key: 'y0', unit: 'V', scale: 50 }]
  const maxAxes = 3;

  for (const s of seriesList) {
    if (s.nonZero === false && seriesList.some((other) => other.nonZero)) {
      s.axisId = 'y1';
      continue;
    }
    const unitKey = (s.unit || '').toLowerCase();
    const absMax = s.stats ? Math.max(Math.abs(s.stats.min), Math.abs(s.stats.max), 1e-9) : 1;

    // 1) Match exact unit if non-empty
    let matched = unitKey ? groups.find((g) => g.unit === unitKey) : null;

    // 2) Match similar magnitude if no unit match
    if (!matched) {
      matched = groups.find((g) => {
        if (unitKey && g.unit && g.unit !== unitKey) return false;
        const ratio = Math.max(absMax, g.absMax) / Math.max(1e-9, Math.min(absMax, g.absMax));
        return ratio <= 4.5;
      });
    }

    if (matched) {
      s.axisId = matched.axisId;
      matched.absMax = Math.max(matched.absMax, absMax);
    } else if (groups.length < maxAxes) {
      const axisId = `y${groups.length}`;
      groups.push({ axisId, unit: unitKey, absMax });
      s.axisId = axisId;
    } else {
      // Closest magnitude axis among existing
      let best = groups[0];
      let bestLogDiff = Infinity;
      for (const g of groups) {
        const diff = Math.abs(Math.log10(absMax) - Math.log10(g.absMax));
        if (diff < bestLogDiff) {
          bestLogDiff = diff;
          best = g;
        }
      }
      s.axisId = best.axisId;
    }
  }
}

/**
 * Build axis metadata map from series assignments.
 */
export function buildDefaultAxes(seriesList) {
  const usedIds = ['y0', 'y1', 'y2', 'y3'];
  const axes = {};
  for (let i = 0; i < usedIds.length; i++) {
    const id = usedIds[i];
    const members = seriesList.filter((s) => s.axisId === id);
    const units = [...new Set(members.map((s) => s.unit).filter(Boolean))];
    let label = `Y${i + 1}`;
    let unit = units.length === 1 ? units[0] : '';
    if (members.length === 1) {
      label = members[0].label;
      unit = members[0].unit || '';
    } else if (units.length === 1) {
      const firstWord = members[0].label.split(' ')[0];
      const samePrefix = members.every((m) => m.label.split(' ')[0] === firstWord);
      label = samePrefix ? firstWord : `Y${i + 1}`;
      unit = units[0];
    } else if (units.length > 1) {
      label = `Y${i + 1}`;
      unit = units.join(' / ');
    }
    axes[id] = {
      id,
      label,
      unit,
      color: AXIS_DEFAULT_COLORS[id] || '#475569',
      auto: true,
      min: null,
      max: null,
      logScale: false,
      showZeroLine: false,
    };
  }
  return axes;
}

/**
 * Parse raw CSV text into a structured dataset ready for charting.
 * Optionally accepts column overrides for re-parsing with a different X column or delimiter.
 */
export function parseTimeSeriesCSV(rawText, sourceName = 'dataset.csv', options = {}) {
  const { rows, delimiter } = parseDelimitedRows(rawText, options.delimiter || null);
  if (rows.length < 2) {
    throw new Error('CSV must include a header row and at least one data row.');
  }

  const rawHeaders = rows[0].map((h, idx) => h.trim() || `Column ${idx + 1}`);
  const dataRows = rows.slice(1);

  const detected = detectXColumn(rawHeaders, dataRows);
  const xColIndex = options.xColIndex !== undefined ? options.xColIndex : detected.xColIndex;
  const xMode = options.xMode && options.xMode !== 'auto' ? options.xMode : detected.xMode;
  const preferMDY = options.preferMDY !== undefined ? options.preferMDY : detected.preferMDY;

  const baseDay = new Date();
  baseDay.setHours(0, 0, 0, 0);
  const baseDayMs = baseDay.getTime();

  // Extract rows with X values
  const records = [];
  let skippedRows = 0;

  for (let r = 0; r < dataRows.length; r++) {
    const row = dataRows[r];
    let xVal;
    if (xMode === 'row' || xColIndex < 0) {
      xVal = r;
    } else if (xMode === 'datetime') {
      xVal = parseTimestampMs(row[xColIndex], preferMDY, baseDayMs);
    } else {
      xVal = parseNumeric(row[xColIndex]);
    }
    if (!Number.isFinite(xVal)) {
      skippedRows++;
      continue;
    }
    records.push({ xVal, row });
  }

  if (records.length === 0) {
    throw new Error(
      xMode === 'datetime'
        ? 'No valid timestamps found in the selected X column. Try switching X-axis mode to Numeric or Row Index.'
        : 'CSV contains no valid data rows for the selected X column.'
    );
  }

  // Sort ascending by X so time-window slicing & binary search hover work reliably
  let needsSort = false;
  for (let i = 1; i < records.length; i++) {
    if (records[i].xVal < records[i - 1].xVal) {
      needsSort = true;
      break;
    }
  }
  if (needsSort) {
    records.sort((a, b) => a.xVal - b.xVal);
  }

  const xValues = new Float64Array(records.length);
  for (let i = 0; i < records.length; i++) {
    xValues[i] = records[i].xVal;
  }

  // Build numeric series for every other column with >= 1 valid numeric cell
  const series = [];
  let colorCursor = 0;

  for (let c = 0; c < rawHeaders.length; c++) {
    if (c === xColIndex && xMode !== 'row') continue;
    const values = new Float64Array(records.length);
    let finiteCount = 0;
    let nonZero = false;

    for (let r = 0; r < records.length; r++) {
      const v = parseNumeric(records[r].row[c]);
      values[r] = v;
      if (Number.isFinite(v)) {
        finiteCount++;
        if (Math.abs(v) > 1e-12) nonZero = true;
      }
    }

    if (finiteCount === 0) continue;

    const { label, unit } = inferLabelAndUnit(rawHeaders[c]);
    const stats = computeStats(values);
    const color = SERIES_PALETTE[colorCursor % SERIES_PALETTE.length];
    colorCursor++;

    series.push({
      id: `col_${c}`,
      colIndex: c,
      rawName: rawHeaders[c],
      label,
      unit,
      values,
      stats,
      nonZero,
      // Configurable visual parameters
      visible: nonZero || series.length < 2,
      axisId: 'y0',
      color,
      chartType: 'line',      // 'line' | 'area' | 'step' | 'scatter'
      lineStyle: 'solid',     // 'solid' | 'dashed' | 'dotted' | 'dashdot'
      lineWidth: 2,
      fillOpacity: 0.16,
      showMarkers: false,
      markerSize: 3.5,
      movingAvgWindow: 0,     // 0 = off, >1 = N-point SMA overlay
    });
  }

  if (series.length === 0) {
    throw new Error('No numeric columns found to plot. Ensure your CSV has at least one column of numbers.');
  }

  // Apply smart axis grouping & line styles for multi-unit clarity
  autoAssignAxes(series);
  for (const s of series) {
    if (s.axisId === 'y1') s.lineStyle = 'dashed';
    else if (s.axisId === 'y2') s.lineStyle = 'dashdot';
  }

  // Keep initial visible count readable if CSV has >8 columns
  const visibleOnes = series.filter((s) => s.visible);
  if (visibleOnes.length > 6) {
    series.forEach((s, idx) => {
      s.visible = idx < 5;
    });
  }

  const axes = buildDefaultAxes(series);
  // Subtle zero line on secondary axes when series span positive and negative
  for (const id of Object.keys(axes)) {
    const members = series.filter((s) => s.axisId === id && s.visible);
    if (members.some((s) => s.stats && s.stats.min < 0 && s.stats.max > 0)) {
      axes[id].showZeroLine = true;
    }
  }

  const xLabel = xMode === 'row' || xColIndex < 0 ? 'Row Index' : rawHeaders[xColIndex];

  return {
    sourceName,
    rawHeaders,
    delimiter,
    rowCount: records.length,
    skippedRows,
    wasSorted: needsSort,
    xColIndex,
    xMode,
    xLabel,
    xValues,
    series,
    axes,
    rawText,
  };
}
