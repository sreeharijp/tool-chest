/**
 * CSV Studio — Application Controller
 * Connects UI controls, drag-and-drop CSV import, demo presets, series/axis
 * configuration, interactive crosshair/pinning/zooming, and high-DPI exports.
 */

import {
  parseTimeSeriesCSV,
  autoAssignAxes,
  buildDefaultAxes,
  computeStats,
} from './csv-parser.js';
import { DEMO_DATASETS, getDemoById } from './demo-data.js';
import {
  renderChartToCanvas,
  renderOverviewToCanvas,
  exportChartPNG,
  exportChartSVG,
  findNearestIndex,
  formatTimestamp,
  formatDuration,
  formatValue,
  getSlopeScale,
  getActiveAxisIds,
  buildPinSummaryTable,
  sliceIndexRange,
} from './chart-engine.js';
import { mountHubChrome, setHubState, getHubState } from '../../../assets/hub.js';

const AXIS_LABELS = {
  y0: 'Y1 (Left)',
  y1: 'Y2 (Right 1)',
  y2: 'Y3 (Right 2)',
  y3: 'Y4 (Right 3)',
};

const AXIS_SHORT = {
  y0: 'Y1',
  y1: 'Y2',
  y2: 'Y3',
  y3: 'Y4',
};

const state = {
  dataset: null,
  view: {
    xStart: NaN,
    xEnd: NaN,
    windowDuration: 1800 * 1000, // null => All
  },
  pins: [], // up to 2 dataset indices [idxA, idxB]
  options: {
    title: 'DC Energy Meter — Voltage, Current & Power',
    subtitle: '',
    xLabel: '',
    theme: 'light',
    layoutMode: 'unified', // 'unified' | 'stacked'
    legendPosition: 'top', // 'top' | 'bottom' | 'hidden'
    fontScale: 1.0,
    lineWidthScale: 1.0,
    showGrid: true,
    showMinorGrid: true,
    bridgeGaps: false,
    showZeroLines: false,
    showAllMarkers: false,
    showSubtitle: true,
    includePinSummary: false,
    includePinSummaryInExport: true,
  },
  hover: {
    active: false,
    dsIdx: -1,
    dragBox: null,
  },
  lastMeta: null,
  rafId: null,
  dragStartPx: null,
  didDrag: false,
};

// DOM References
const el = {
  canvas: document.getElementById('chartCanvas'),
  overviewCanvas: document.getElementById('overviewCanvas'),
  canvasWrap: document.getElementById('canvasWrap'),
  dropOverlay: document.getElementById('dropOverlay'),
  csvFileInput: document.getElementById('csvFileInput'),
  presetFileInput: document.getElementById('presetFileInput'),
  openCsvBtn: document.getElementById('openCsvBtn'),
  pasteCsvBtn: document.getElementById('pasteCsvBtn'),
  demoSelect: document.getElementById('demoSelect'),
  exportDpiSelect: document.getElementById('exportDpiSelect'),
  exportPngBtn: document.getElementById('exportPngBtn'),
  exportSvgBtn: document.getElementById('exportSvgBtn'),
  quickThemeSelect: document.getElementById('quickThemeSelect'),
  toggleSidebarBtn: document.getElementById('toggleSidebarBtn'),
  sidebar: document.getElementById('sidebar'),
  workspace: document.getElementById('workspace'),

  timePresetSelect: document.getElementById('timePresetSelect'),
  customHoursInput: document.getElementById('customHoursInput'),
  panLeftBtn: document.getElementById('panLeftBtn'),
  panRightBtn: document.getElementById('panRightBtn'),
  panSlider: document.getElementById('panSlider'),
  jumpLatestBtn: document.getElementById('jumpLatestBtn'),
  layoutUnifiedBtn: document.getElementById('layoutUnifiedBtn'),
  layoutStackedBtn: document.getElementById('layoutStackedBtn'),
  quickGridChk: document.getElementById('quickGridChk'),
  quickMarkersChk: document.getElementById('quickMarkersChk'),
  clearPinsBtn: document.getElementById('clearPinsBtn'),
  resetViewBtn: document.getElementById('resetViewBtn'),

  scalingBar: document.getElementById('scalingBar'),
  inspectBar: document.getElementById('inspectBar'),
  statsBar: document.getElementById('statsBar'),
  statsDrawerBody: document.getElementById('statsDrawerBody'),

  seriesList: document.getElementById('seriesList'),
  showAllSeriesBtn: document.getElementById('showAllSeriesBtn'),
  hideAllSeriesBtn: document.getElementById('hideAllSeriesBtn'),
  autoAxesBtn: document.getElementById('autoAxesBtn'),

  xColSelect: document.getElementById('xColSelect'),
  xModeSelect: document.getElementById('xModeSelect'),
  delimiterSelect: document.getElementById('delimiterSelect'),
  reparseBtn: document.getElementById('reparseBtn'),
  axesConfigList: document.getElementById('axesConfigList'),

  chartTitleInput: document.getElementById('chartTitleInput'),
  chartSubtitleInput: document.getElementById('chartSubtitleInput'),
  xLabelInput: document.getElementById('xLabelInput'),
  chartThemeSelect: document.getElementById('chartThemeSelect'),
  legendPosSelect: document.getElementById('legendPosSelect'),
  fontScaleRange: document.getElementById('fontScaleRange'),
  fontScaleVal: document.getElementById('fontScaleVal'),
  lineWeightRange: document.getElementById('lineWeightRange'),
  lineWeightVal: document.getElementById('lineWeightVal'),
  minorGridChk: document.getElementById('minorGridChk'),
  bridgeGapsChk: document.getElementById('bridgeGapsChk'),
  showZeroLinesChk: document.getElementById('showZeroLinesChk'),
  showSubtitleChk: document.getElementById('showSubtitleChk'),
  includePinSummaryChk: document.getElementById('includePinSummaryChk'),

  exportPngSideBtn: document.getElementById('exportPngSideBtn'),
  exportSvgSideBtn: document.getElementById('exportSvgSideBtn'),
  copyImageBtn: document.getElementById('copyImageBtn'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  savePresetBtn: document.getElementById('savePresetBtn'),
  loadPresetBtn: document.getElementById('loadPresetBtn'),

  pasteModal: document.getElementById('pasteModal'),
  pasteCsvTextarea: document.getElementById('pasteCsvTextarea'),
  closePasteModalBtn: document.getElementById('closePasteModalBtn'),
  cancelPasteBtn: document.getElementById('cancelPasteBtn'),
  submitPasteBtn: document.getElementById('submitPasteBtn'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;
function showToast(msg, isError = false) {
  el.toast.textContent = msg;
  el.toast.className = `toast ${isError ? 'toast-error' : ''}`;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 3200);
}

function scheduleRender() {
  if (state.rafId !== null) return;
  state.rafId = requestAnimationFrame(() => {
    state.rafId = null;
    drawNow();
  });
}

function drawNow() {
  state.lastMeta = renderChartToCanvas(el.canvas, state, state.hover);
  renderOverviewToCanvas(el.overviewCanvas, state);
  updateStatusBars();
  syncScalingBarValues();
}

function applyTheme(themeId) {
  const valid = ['light', 'dark', 'paper', 'slate'].includes(themeId) ? themeId : 'light';
  document.documentElement.setAttribute('data-ui-theme', valid);
  document.documentElement.setAttribute('data-hub-theme', valid);
  state.options.theme = valid;
  el.quickThemeSelect.value = valid;
  el.chartThemeSelect.value = valid;
  const hubSel = document.getElementById('hubThemeSelect');
  if (hubSel) hubSel.value = valid;
  setHubState({ theme: valid });
  scheduleRender();
}

function getDataSpan() {
  const ds = state.dataset;
  if (!ds || ds.rowCount === 0) return { start: 0, end: 1, span: 1 };
  const start = ds.xValues[0];
  const end = ds.xValues[ds.rowCount - 1];
  return { start, end, span: Math.max(1e-9, end - start) };
}

function applyDataset(ds, options = {}) {
  state.dataset = ds;
  state.pins = [];
  state.hover = { active: false, dsIdx: -1, dragBox: null };

  state.options.title = options.title || `${ds.sourceName} — Time-Series Plot`;
  el.chartTitleInput.value = state.options.title;
  el.xLabelInput.value = '';
  state.options.xLabel = '';

  const { start, end, span } = getDataSpan();
  const isDate = ds.xMode === 'datetime';

  if (isDate && options.defaultWindowSec && options.defaultWindowSec * 1000 < span) {
    state.view.windowDuration = options.defaultWindowSec * 1000;
    state.view.xEnd = end;
    state.view.xStart = end - state.view.windowDuration;
    el.timePresetSelect.value = String(options.defaultWindowSec);
    el.customHoursInput.value = String(+(options.defaultWindowSec / 3600).toFixed(2));
  } else {
    state.view.windowDuration = null;
    state.view.xStart = start;
    state.view.xEnd = end > start ? end : start + 1;
    el.timePresetSelect.value = 'all';
    if (isDate) {
      el.customHoursInput.value = String(+(span / 3600000).toFixed(2));
    }
  }

  syncPanSlider();
  populateXColumnSelect();
  renderSeriesPanel();
  renderAxesConfigPanel();
  renderScalingBar();
  drawNow();
}

function loadDemo(demoId) {
  const demo = getDemoById(demoId);
  try {
    const csv = demo.build();
    const ds = parseTimeSeriesCSV(csv, `${demo.shortName}.csv`);
    if (demo.axisAssignments) {
      ds.series.forEach((s) => {
        if (demo.axisAssignments[s.rawName]) {
          s.axisId = demo.axisAssignments[s.rawName];
        }
      });
      const distinctColors = ['#4f46e5', '#e11d48', '#0d9488', '#d97706'];
      const distinctStyles = ['solid', 'dashed', 'dashdot', 'dotted'];
      ds.series.forEach((s, idx) => {
        s.color = distinctColors[idx % distinctColors.length];
        s.lineStyle = distinctStyles[idx % distinctStyles.length];
      });
      ds.axes = buildDefaultAxes(ds.series);
      ['y0', 'y1', 'y2', 'y3'].forEach((axId, idx) => {
        if (ds.axes[axId]) ds.axes[axId].color = distinctColors[idx % distinctColors.length];
      });
    }
    applyDataset(ds, {
      title: demo.defaultTitle,
      defaultWindowSec: demo.defaultWindowSec,
    });
    el.demoSelect.value = demo.id;
    showToast(`Loaded demo: ${demo.name} (${ds.rowCount.toLocaleString()} samples)`);
  } catch (err) {
    showToast(err.message || 'Could not load demo dataset.', true);
  }
}

function loadCSVText(text, sourceName, parseOpts = {}) {
  try {
    const ds = parseTimeSeriesCSV(text, sourceName, parseOpts);
    applyDataset(ds, {
      title: `${sourceName.replace(/\.(csv|tsv|txt)$/i, '')} — Time-Series Plot`,
      defaultWindowSec: null,
    });
    const skippedNote = ds.skippedRows > 0 ? ` (${ds.skippedRows} skipped)` : '';
    showToast(`Plotted ${ds.rowCount.toLocaleString()} rows × ${ds.series.length} series${skippedNote}`);
  } catch (err) {
    showToast(err.message || 'Failed to parse CSV file.', true);
  }
}

function loadCSVFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    loadCSVText(String(reader.result || ''), file.name);
  };
  reader.onerror = () => showToast('Could not read the selected file.', true);
  reader.readAsText(file);
}

// ---------------------------------------------------------------------------
// Time Window & Panning
// ---------------------------------------------------------------------------
function syncPanSlider() {
  const ds = state.dataset;
  if (!ds || ds.rowCount < 2) {
    el.panSlider.disabled = true;
    el.panSlider.min = '0';
    el.panSlider.max = '1';
    el.panSlider.value = '0';
    return;
  }
  const { start, end, span } = getDataSpan();
  const winDur = state.view.windowDuration;
  if (winDur === null || winDur >= span) {
    el.panSlider.disabled = true;
    el.panSlider.min = '0';
    el.panSlider.max = '1';
    el.panSlider.value = '1';
    return;
  }
  el.panSlider.disabled = false;
  const maxOffset = Math.max(0, span - winDur);
  el.panSlider.min = '0';
  el.panSlider.max = String(maxOffset);
  el.panSlider.step = String(Math.max(1e-4, maxOffset / 1000));
  const curOffset = Math.max(0, Math.min(maxOffset, state.view.xStart - start));
  el.panSlider.value = String(curOffset);
}

function setWindowDuration(durationMs, anchorEnd = true) {
  const ds = state.dataset;
  if (!ds) return;
  const { start, end, span } = getDataSpan();
  if (durationMs === null || durationMs >= span) {
    state.view.windowDuration = null;
    state.view.xStart = start;
    state.view.xEnd = end;
  } else {
    state.view.windowDuration = Math.max(ds.xMode === 'datetime' ? 5000 : 1e-6, durationMs);
    if (anchorEnd) {
      state.view.xEnd = end;
      state.view.xStart = Math.max(start, end - state.view.windowDuration);
    } else {
      const mid = 0.5 * (state.view.xStart + state.view.xEnd);
      let s = mid - state.view.windowDuration / 2;
      s = Math.max(start, Math.min(end - state.view.windowDuration, s));
      state.view.xStart = s;
      state.view.xEnd = s + state.view.windowDuration;
    }
  }
  syncPanSlider();
  scheduleRender();
}

function panWindow(fraction) {
  const ds = state.dataset;
  if (!ds || state.view.windowDuration === null) return;
  const { start, end } = getDataSpan();
  const dur = state.view.windowDuration;
  const step = dur * fraction;
  let newStart = state.view.xStart + step;
  newStart = Math.max(start, Math.min(end - dur, newStart));
  state.view.xStart = newStart;
  state.view.xEnd = newStart + dur;
  syncPanSlider();
  scheduleRender();
}

function resetView() {
  const ds = state.dataset;
  if (!ds) return;
  const { start, end } = getDataSpan();
  state.view.windowDuration = null;
  state.view.xStart = start;
  state.view.xEnd = end > start ? end : start + 1;
  el.timePresetSelect.value = 'all';
  if (ds.xMode === 'datetime') {
    el.customHoursInput.value = String(+((end - start) / 3600000).toFixed(2));
  }
  Object.values(ds.axes).forEach((ax) => {
    ax.auto = true;
    ax.min = null;
    ax.max = null;
  });
  syncPanSlider();
  renderScalingBar();
  renderAxesConfigPanel();
  scheduleRender();
}

function zoomYAxis(axisId, factor) {
  const ds = state.dataset;
  if (!ds || !ds.axes[axisId] || !state.lastMeta) return;
  const bounds = state.lastMeta.axisBounds[axisId];
  if (!bounds) return;
  const ax = ds.axes[axisId];
  const [lo, hi] = bounds;
  if (ax.logScale) {
    const l0 = Math.log10(Math.max(1e-12, lo));
    const l1 = Math.log10(Math.max(1e-11, hi));
    const mid = 0.5 * (l0 + l1);
    const half = Math.max(0.05, 0.5 * (l1 - l0) * factor);
    ax.auto = false;
    ax.min = Math.pow(10, mid - half);
    ax.max = Math.pow(10, mid + half);
  } else {
    const mid = 0.5 * (lo + hi);
    const half = Math.max(1e-9, 0.5 * (hi - lo) * factor);
    ax.auto = false;
    ax.min = mid - half;
    ax.max = mid + half;
  }
  renderScalingBar();
  renderAxesConfigPanel();
  scheduleRender();
}

// ---------------------------------------------------------------------------
// Dynamic UI Builders
// ---------------------------------------------------------------------------
function renderScalingBar() {
  const ds = state.dataset;
  if (!ds) {
    el.scalingBar.innerHTML = '';
    return;
  }
  const activeIds = getActiveAxisIds(ds);
  const frag = document.createDocumentFragment();

  activeIds.forEach((axId) => {
    const ax = ds.axes[axId];
    const grp = document.createElement('div');
    grp.className = 'scale-group';
    grp.dataset.axisId = axId;

    const dot = document.createElement('span');
    dot.className = 'axis-dot';
    dot.style.background = ax.color;
    grp.appendChild(dot);

    const name = document.createElement('span');
    name.className = 'scale-label';
    name.textContent = ax.label;
    name.title = `${AXIS_LABELS[axId]} — Scroll over this axis on the chart to zoom`;
    grp.appendChild(name);

    const autoLbl = document.createElement('label');
    autoLbl.className = 'tb-check';
    const autoChk = document.createElement('input');
    autoChk.type = 'checkbox';
    autoChk.checked = ax.auto;
    autoChk.addEventListener('change', () => {
      ax.auto = autoChk.checked;
      if (!ax.auto && state.lastMeta && state.lastMeta.axisBounds[axId]) {
        const [lo, hi] = state.lastMeta.axisBounds[axId];
        ax.min = Number(lo.toPrecision(5));
        ax.max = Number(hi.toPrecision(5));
      }
      renderScalingBar();
      renderAxesConfigPanel();
      scheduleRender();
    });
    autoLbl.appendChild(autoChk);
    autoLbl.appendChild(document.createTextNode('Auto'));
    grp.appendChild(autoLbl);

    const minInp = document.createElement('input');
    minInp.type = 'number';
    minInp.step = 'any';
    minInp.className = 'control-input input-scale';
    minInp.placeholder = 'Min';
    minInp.dataset.role = 'min';
    if (!ax.auto && ax.min !== null) minInp.value = formatCompactNum(ax.min);
    minInp.addEventListener('change', () => {
      const val = parseFloat(minInp.value);
      if (Number.isFinite(val)) {
        ax.auto = false;
        ax.min = val;
        if (ax.max === null && state.lastMeta && state.lastMeta.axisBounds[axId]) {
          ax.max = state.lastMeta.axisBounds[axId][1];
        }
        autoChk.checked = false;
        scheduleRender();
      }
    });
    grp.appendChild(minInp);

    const maxInp = document.createElement('input');
    maxInp.type = 'number';
    maxInp.step = 'any';
    maxInp.className = 'control-input input-scale';
    maxInp.placeholder = 'Max';
    maxInp.dataset.role = 'max';
    if (!ax.auto && ax.max !== null) maxInp.value = formatCompactNum(ax.max);
    maxInp.addEventListener('change', () => {
      const val = parseFloat(maxInp.value);
      if (Number.isFinite(val)) {
        ax.auto = false;
        ax.max = val;
        if (ax.min === null && state.lastMeta && state.lastMeta.axisBounds[axId]) {
          ax.min = state.lastMeta.axisBounds[axId][0];
        }
        autoChk.checked = false;
        scheduleRender();
      }
    });
    grp.appendChild(maxInp);

    const zoomOut = document.createElement('button');
    zoomOut.type = 'button';
    zoomOut.className = 'btn btn-xs';
    zoomOut.textContent = '−';
    zoomOut.title = 'Zoom out Y-axis';
    zoomOut.addEventListener('click', () => zoomYAxis(axId, 1.25));
    grp.appendChild(zoomOut);

    const zoomIn = document.createElement('button');
    zoomIn.type = 'button';
    zoomIn.className = 'btn btn-xs';
    zoomIn.textContent = '+';
    zoomIn.title = 'Zoom in Y-axis';
    zoomIn.addEventListener('click', () => zoomYAxis(axId, 0.8));
    grp.appendChild(zoomIn);

    frag.appendChild(grp);
  });

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'btn btn-xs scale-reset-btn';
  resetBtn.textContent = 'Reset Scales';
  resetBtn.addEventListener('click', resetView);
  frag.appendChild(resetBtn);

  el.scalingBar.innerHTML = '';
  el.scalingBar.appendChild(frag);
}

function syncScalingBarValues() {
  if (!state.dataset || !state.lastMeta) return;
  const groups = el.scalingBar.querySelectorAll('.scale-group');
  groups.forEach((grp) => {
    const axId = grp.dataset.axisId;
    const ax = state.dataset.axes[axId];
    const bounds = state.lastMeta.axisBounds[axId];
    if (!ax || !bounds) return;
    const minInp = grp.querySelector('input[data-role="min"]');
    const maxInp = grp.querySelector('input[data-role="max"]');
    if (ax.auto && document.activeElement !== minInp && document.activeElement !== maxInp) {
      minInp.value = formatCompactNum(bounds[0]);
      maxInp.value = formatCompactNum(bounds[1]);
    }
  });
}

function formatCompactNum(n) {
  if (!Number.isFinite(n)) return '';
  if (Math.abs(n) >= 1000) return String(Math.round(n * 10) / 10);
  if (Math.abs(n) >= 10) return String(Math.round(n * 100) / 100);
  return String(Number(n.toPrecision(4)));
}

function renderSeriesPanel() {
  const ds = state.dataset;
  if (!ds) {
    el.seriesList.innerHTML = '<p class="empty-hint">Load a CSV to choose and configure plots.</p>';
    return;
  }

  const frag = document.createDocumentFragment();
  ds.series.forEach((s) => {
    const card = document.createElement('div');
    card.className = `series-card ${s.visible ? '' : 'is-hidden'}`;

    // Header row: checkbox, color picker, label, expand settings button
    const head = document.createElement('div');
    head.className = 'series-card-head';

    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = s.visible;
    chk.title = `Show/hide ${s.label}`;
    chk.addEventListener('change', () => {
      s.visible = chk.checked;
      card.classList.toggle('is-hidden', !s.visible);
      renderScalingBar();
      renderAxesConfigPanel();
      scheduleRender();
    });

    const colorInp = document.createElement('input');
    colorInp.type = 'color';
    colorInp.value = s.color;
    colorInp.className = 'color-swatch';
    colorInp.title = `Pick color for ${s.label}`;
    colorInp.addEventListener('input', () => {
      s.color = colorInp.value;
      scheduleRender();
    });

    const nameWrap = document.createElement('div');
    nameWrap.className = 'series-name-wrap';
    const nameEl = document.createElement('span');
    nameEl.className = 'series-name';
    nameEl.textContent = s.label;
    nameEl.title = `Column: ${s.rawName}`;
    const metaEl = document.createElement('span');
    metaEl.className = 'series-meta';
    metaEl.textContent = `${AXIS_LABELS[s.axisId]}${s.unit ? ` • ${s.unit}` : ''}`;
    nameWrap.appendChild(nameEl);
    nameWrap.appendChild(metaEl);

    const axisQuick = document.createElement('select');
    axisQuick.className = 'control-select control-select-xs';
    axisQuick.title = 'Assign Y-axis';
    ['y0', 'y1', 'y2', 'y3'].forEach((id) => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = AXIS_SHORT[id];
      if (s.axisId === id) opt.selected = true;
      axisQuick.appendChild(opt);
    });
    axisQuick.addEventListener('change', () => {
      s.axisId = axisQuick.value;
      metaEl.textContent = `${AXIS_LABELS[s.axisId]}${s.unit ? ` • ${s.unit}` : ''}`;
      renderScalingBar();
      renderAxesConfigPanel();
      scheduleRender();
    });

    head.appendChild(chk);
    head.appendChild(colorInp);
    head.appendChild(nameWrap);
    head.appendChild(axisQuick);
    card.appendChild(head);

    // Collapsible details for full per-series styling
    const details = document.createElement('details');
    details.className = 'series-details';
    const summary = document.createElement('summary');
    summary.textContent = 'Style, Label & Smoothing';
    details.appendChild(summary);

    const body = document.createElement('div');
    body.className = 'series-details-body';

    // Label & Unit
    const rowLabel = makeMiniGrid([
      makeLabeledInput('Label', s.label, 'text', (v) => {
        s.label = v || s.rawName;
        nameEl.textContent = s.label;
        scheduleRender();
      }),
      makeLabeledInput('Unit', s.unit, 'text', (v) => {
        s.unit = v;
        metaEl.textContent = `${AXIS_LABELS[s.axisId]}${s.unit ? ` • ${s.unit}` : ''}`;
        scheduleRender();
      }),
    ]);
    body.appendChild(rowLabel);

    // Chart type & line style
    const rowStyle = makeMiniGrid([
      makeLabeledSelect('Type', [
        ['line', 'Line'],
        ['area', 'Area'],
        ['step', 'Step'],
        ['scatter', 'Scatter'],
      ], s.chartType, (v) => {
        s.chartType = v;
        scheduleRender();
      }),
      makeLabeledSelect('Dash', [
        ['solid', 'Solid'],
        ['dashed', 'Dashed'],
        ['dotted', 'Dotted'],
        ['dashdot', 'Dash-dot'],
      ], s.lineStyle, (v) => {
        s.lineStyle = v;
        scheduleRender();
      }),
    ]);
    body.appendChild(rowStyle);

    // Width & Moving Avg
    const rowNum = makeMiniGrid([
      makeLabeledNumber('Width', s.lineWidth, 0.5, 6, 0.5, (v) => {
        s.lineWidth = v;
        scheduleRender();
      }),
      makeLabeledNumber('SMA (pts)', s.movingAvgWindow, 0, 500, 1, (v) => {
        s.movingAvgWindow = Math.max(0, Math.round(v));
        scheduleRender();
      }),
    ]);
    body.appendChild(rowNum);

    // Markers & Fill opacity
    const rowMisc = document.createElement('div');
    rowMisc.className = 'mini-row';
    const mkLbl = document.createElement('label');
    mkLbl.className = 'check-row';
    const mkChk = document.createElement('input');
    mkChk.type = 'checkbox';
    mkChk.checked = s.showMarkers;
    mkChk.addEventListener('change', () => {
      s.showMarkers = mkChk.checked;
      scheduleRender();
    });
    mkLbl.appendChild(mkChk);
    mkLbl.appendChild(document.createTextNode('Markers'));
    rowMisc.appendChild(mkLbl);

    const opLbl = document.createElement('label');
    opLbl.className = 'mini-inline';
    opLbl.textContent = 'Fill ';
    const opInp = document.createElement('input');
    opInp.type = 'range';
    opInp.min = '0.05';
    opInp.max = '0.6';
    opInp.step = '0.05';
    opInp.value = String(s.fillOpacity);
    opInp.addEventListener('input', () => {
      s.fillOpacity = parseFloat(opInp.value);
      scheduleRender();
    });
    opLbl.appendChild(opInp);
    rowMisc.appendChild(opLbl);
    body.appendChild(rowMisc);

    details.appendChild(body);
    card.appendChild(details);
    frag.appendChild(card);
  });

  el.seriesList.innerHTML = '';
  el.seriesList.appendChild(frag);
}

function makeMiniGrid(children) {
  const div = document.createElement('div');
  div.className = 'mini-grid';
  children.forEach((c) => div.appendChild(c));
  return div;
}

function makeLabeledInput(label, val, type, onChange) {
  const wrap = document.createElement('label');
  wrap.className = 'field-col';
  const span = document.createElement('span');
  span.textContent = label;
  const inp = document.createElement('input');
  inp.type = type;
  inp.value = val;
  inp.className = 'control-input control-input-sm';
  inp.addEventListener('input', () => onChange(inp.value));
  wrap.appendChild(span);
  wrap.appendChild(inp);
  return wrap;
}

function makeLabeledNumber(label, val, min, max, step, onChange) {
  const wrap = document.createElement('label');
  wrap.className = 'field-col';
  const span = document.createElement('span');
  span.textContent = label;
  const inp = document.createElement('input');
  inp.type = 'number';
  inp.min = String(min);
  inp.max = String(max);
  inp.step = String(step);
  inp.value = String(val);
  inp.className = 'control-input control-input-sm';
  inp.addEventListener('change', () => {
    const num = parseFloat(inp.value);
    if (Number.isFinite(num)) onChange(num);
  });
  wrap.appendChild(span);
  wrap.appendChild(inp);
  return wrap;
}

function makeLabeledSelect(label, options, value, onChange) {
  const wrap = document.createElement('label');
  wrap.className = 'field-col';
  const span = document.createElement('span');
  span.textContent = label;
  const sel = document.createElement('select');
  sel.className = 'control-select control-select-sm';
  options.forEach(([val, text]) => {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = text;
    if (val === value) opt.selected = true;
    sel.appendChild(opt);
  });
  sel.addEventListener('change', () => onChange(sel.value));
  wrap.appendChild(span);
  wrap.appendChild(sel);
  return wrap;
}

function populateXColumnSelect() {
  const ds = state.dataset;
  if (!ds) return;
  el.xColSelect.innerHTML = '';
  const rowOpt = document.createElement('option');
  rowOpt.value = '-1';
  rowOpt.textContent = '(Row Index)';
  if (ds.xColIndex === -1) rowOpt.selected = true;
  el.xColSelect.appendChild(rowOpt);

  ds.rawHeaders.forEach((h, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = h;
    if (idx === ds.xColIndex) opt.selected = true;
    el.xColSelect.appendChild(opt);
  });
  el.xModeSelect.value = ds.xMode;
  el.delimiterSelect.value = ds.delimiter || '';
}

function renderAxesConfigPanel() {
  const ds = state.dataset;
  if (!ds) {
    el.axesConfigList.innerHTML = '';
    return;
  }
  const activeIds = getActiveAxisIds(ds);
  const frag = document.createDocumentFragment();

  activeIds.forEach((axId) => {
    const ax = ds.axes[axId];
    const card = document.createElement('div');
    card.className = 'config-card';

    const head = document.createElement('div');
    head.className = 'axis-card-head';
    const title = document.createElement('h3');
    title.className = 'card-heading';
    title.style.margin = '0';
    title.textContent = AXIS_LABELS[axId];

    const colInp = document.createElement('input');
    colInp.type = 'color';
    colInp.className = 'color-swatch';
    colInp.value = ax.color;
    colInp.title = `Axis color for ${AXIS_LABELS[axId]}`;
    colInp.addEventListener('input', () => {
      ax.color = colInp.value;
      renderScalingBar();
      scheduleRender();
    });
    head.appendChild(title);
    head.appendChild(colInp);
    card.appendChild(head);

    card.appendChild(makeMiniGrid([
      makeLabeledInput('Axis Title', ax.label, 'text', (v) => {
        ax.label = v;
        renderScalingBar();
        scheduleRender();
      }),
      makeLabeledInput('Unit', ax.unit || '', 'text', (v) => {
        ax.unit = v;
        renderScalingBar();
        scheduleRender();
      }),
    ]));

    const autoFitBtn = document.createElement('button');
    autoFitBtn.type = 'button';
    autoFitBtn.className = 'btn btn-xs btn-block';
    autoFitBtn.style.marginTop = '7px';
    autoFitBtn.textContent = 'Auto-fit Axis Bounds';
    autoFitBtn.addEventListener('click', () => {
      ax.auto = true;
      ax.min = null;
      ax.max = null;
      renderScalingBar();
      renderAxesConfigPanel();
      scheduleRender();
    });
    card.appendChild(autoFitBtn);

    const toggles = document.createElement('div');
    toggles.className = 'mini-row';
    toggles.style.marginTop = '8px';

    const autoLbl = document.createElement('label');
    autoLbl.className = 'check-row';
    const autoChk = document.createElement('input');
    autoChk.type = 'checkbox';
    autoChk.checked = ax.auto;
    autoChk.addEventListener('change', () => {
      ax.auto = autoChk.checked;
      renderScalingBar();
      scheduleRender();
    });
    autoLbl.appendChild(autoChk);
    autoLbl.appendChild(document.createTextNode('Auto scale'));

    const logLbl = document.createElement('label');
    logLbl.className = 'check-row';
    const logChk = document.createElement('input');
    logChk.type = 'checkbox';
    logChk.checked = ax.logScale;
    logChk.addEventListener('change', () => {
      ax.logScale = logChk.checked;
      scheduleRender();
    });
    logLbl.appendChild(logChk);
    logLbl.appendChild(document.createTextNode('Log10'));

    const zeroLbl = document.createElement('label');
    zeroLbl.className = 'check-row';
    const zeroChk = document.createElement('input');
    zeroChk.type = 'checkbox';
    zeroChk.checked = ax.showZeroLine;
    zeroChk.addEventListener('change', () => {
      ax.showZeroLine = zeroChk.checked;
      scheduleRender();
    });
    zeroLbl.appendChild(zeroChk);
    zeroLbl.appendChild(document.createTextNode('Zero line'));

    toggles.appendChild(autoLbl);
    toggles.appendChild(logLbl);
    toggles.appendChild(zeroLbl);
    card.appendChild(toggles);

    frag.appendChild(card);
  });

  el.axesConfigList.innerHTML = '';
  el.axesConfigList.appendChild(frag);
}

// ---------------------------------------------------------------------------
// Status, Pin Readout & Window Statistics
// ---------------------------------------------------------------------------
function updateStatusBars() {
  const ds = state.dataset;
  const meta = state.lastMeta;
  if (!ds || !meta) {
    el.statsBar.textContent = 'Ready — open any CSV file or choose a demo dataset.';
    return;
  }

  const visibleSeries = meta.visibleSeries || [];
  const isDate = ds.xMode === 'datetime';

  // Inspect bar (Cursor + Pin A + Pin B + Delta)
  const parts = [];
  if (state.hover.active && state.hover.dsIdx >= 0 && state.hover.dsIdx < ds.rowCount) {
    const i = state.hover.dsIdx;
    const xStr = isDate ? formatTimestamp(ds.xValues[i], 'hms') : formatValue(ds.xValues[i]);
    const vals = visibleSeries.slice(0, 4).map((s) => `${s.label}=${formatValue(s.values[i])}${s.unit ? s.unit : ''}`).join(', ');
    parts.push(`Cursor @ ${xStr}: ${vals}`);
  }
  if (state.pins.length >= 1) {
    const ia = state.pins[0];
    const xa = isDate ? formatTimestamp(ds.xValues[ia], 'hms') : formatValue(ds.xValues[ia]);
    parts.push(`Pin A @ ${xa}`);
  }
  if (state.pins.length >= 2) {
    const ia = state.pins[0];
    const ib = state.pins[1];
    const xb = isDate ? formatTimestamp(ds.xValues[ib], 'hms') : formatValue(ds.xValues[ib]);
    const dx = ds.xValues[ib] - ds.xValues[ia];
    const dxStr = isDate ? formatDuration(dx) : `${dx >= 0 ? '+' : ''}${formatValue(dx)}`;
    const { divisor, suffix } = getSlopeScale(dx, isDate);
    const dxScaled = dx / divisor;
    const deltas = visibleSeries.slice(0, 3).map((s) => {
      const va = s.values[ia];
      const vb = s.values[ib];
      if (!Number.isFinite(va) || !Number.isFinite(vb)) return `Δ${s.label}=NaN`;
      const d = vb - va;
      const slopePart = Math.abs(dxScaled) > 1e-12
        ? ` (${d / dxScaled >= 0 ? '+' : ''}${formatValue(d / dxScaled)}${suffix})`
        : '';
      return `Δ${s.label}=${d >= 0 ? '+' : ''}${formatValue(d)}${s.unit || ''}${slopePart}`;
    }).join(', ');
    parts.push(`Pin B @ ${xb}  |  Δ(B−A): Δt=${dxStr}, ${deltas}`);
  }

  if (parts.length > 0) {
    el.inspectBar.textContent = parts.join('   ||   ');
  } else {
    el.inspectBar.textContent =
      'Point assist: Hover over graph to inspect nearest sample  |  Left-click to pin A/B for Δ  |  Drag to zoom X  |  Scroll over plot or any Y-axis to scale';
  }

  // Stats strip
  const statParts = [
    `File: ${ds.sourceName}`,
    `Samples: ${(meta.sampleCount || 0).toLocaleString()} / ${ds.rowCount.toLocaleString()}`,
  ];
  visibleSeries.slice(0, 3).forEach((s) => {
    const st = computeStats(s.values, meta.startIdx, meta.endIdx);
    if (st) {
      statParts.push(`${s.label}: min ${formatValue(st.min)} / avg ${formatValue(st.mean)} / max ${formatValue(st.max)}${s.unit ? ' ' + s.unit : ''}`);
    }
  });
  el.statsBar.textContent = statParts.join('  |  ');

  // Detailed drawer table
  renderStatsDrawer(ds, visibleSeries, meta);
}

function renderStatsDrawer(ds, visibleSeries, meta) {
  let html = '';
  const pinTable = buildPinSummaryTable(ds, visibleSeries, state.pins);
  if (pinTable) {
    html += `<div class="drawer-section"><h4>Pinned Comparison (A / B / Δ)</h4><div class="table-scroll"><table class="data-table"><thead><tr>`;
    pinTable.headers.forEach((h) => { html += `<th>${escapeHtml(h)}</th>`; });
    html += `</tr></thead><tbody>`;
    pinTable.rows.forEach((row, rIdx) => {
      const rowCls = rIdx === 2 ? 'delta-row' : (rIdx === 3 ? 'slope-row' : '');
      html += `<tr class="${rowCls}">`;
      row.forEach((cell) => { html += `<td>${escapeHtml(cell)}</td>`; });
      html += `</tr>`;
    });
    html += `</tbody></table></div></div>`;
  }

  html += `<div class="drawer-section"><h4>Visible Window Statistics</h4><div class="table-scroll"><table class="data-table"><thead><tr><th>Series</th><th>Axis</th><th>Count</th><th>Min</th><th>Mean</th><th>Max</th><th>Std Dev</th><th>Δ (Last − First)</th></tr></thead><tbody>`;
  visibleSeries.forEach((s) => {
    const st = computeStats(s.values, meta.startIdx, meta.endIdx);
    const u = s.unit ? ` ${escapeHtml(s.unit)}` : '';
    if (!st) {
      html += `<tr><td>${escapeHtml(s.label)}</td><td>${AXIS_LABELS[s.axisId]}</td><td>0</td><td colspan="5">—</td></tr>`;
      return;
    }
    html += `<tr>
      <td><span class="tbl-dot" style="background:${s.color}"></span>${escapeHtml(s.label)}</td>
      <td>${AXIS_LABELS[s.axisId]}</td>
      <td>${st.count.toLocaleString()}</td>
      <td>${formatValue(st.min)}${u}</td>
      <td>${formatValue(st.mean)}${u}</td>
      <td>${formatValue(st.max)}${u}</td>
      <td>${formatValue(st.std)}${u}</td>
      <td>${st.delta >= 0 ? '+' : ''}${formatValue(st.delta)}${u}</td>
    </tr>`;
  });
  html += `</tbody></table></div></div>`;
  el.statsDrawerBody.innerHTML = html;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Canvas Pointer & Wheel Interactions
// ---------------------------------------------------------------------------
function getCanvasLocalCoords(evt) {
  const rect = el.canvas.getBoundingClientRect();
  return {
    x: evt.clientX - rect.left,
    y: evt.clientY - rect.top,
    width: rect.width,
    height: rect.height,
  };
}

el.canvas.addEventListener('pointermove', (evt) => {
  const ds = state.dataset;
  const meta = state.lastMeta;
  if (!ds || !meta || !meta.layout) return;
  const { x, y } = getCanvasLocalCoords(evt);
  const { plotLeft, plotRight, plotTop, plotBottom, plotWidth } = meta.layout;

  // Handle drag-to-zoom box
  if (state.dragStartPx !== null) {
    if (Math.abs(x - state.dragStartPx) > 6) {
      state.didDrag = true;
      state.hover.dragBox = { x0: state.dragStartPx, x1: x };
      scheduleRender();
      return;
    }
  }

  if (x < plotLeft || x > plotRight || y < plotTop || y > plotBottom) {
    if (state.hover.active) {
      state.hover.active = false;
      state.hover.dsIdx = -1;
      scheduleRender();
    }
    return;
  }

  const frac = (x - plotLeft) / Math.max(1, plotWidth);
  const targetX = meta.xStart + frac * (meta.xEnd - meta.xStart);
  const dsIdx = findNearestIndex(ds.xValues, targetX, meta.startIdx, meta.endIdx);
  if (dsIdx !== state.hover.dsIdx || !state.hover.active) {
    state.hover.active = true;
    state.hover.dsIdx = dsIdx;
    scheduleRender();
  }
});

el.canvas.addEventListener('pointerleave', () => {
  state.dragStartPx = null;
  state.hover.dragBox = null;
  if (state.hover.active) {
    state.hover.active = false;
    state.hover.dsIdx = -1;
    scheduleRender();
  }
});

el.canvas.addEventListener('pointerdown', (evt) => {
  if (evt.button !== 0) return;
  const meta = state.lastMeta;
  if (!state.dataset || !meta || !meta.layout) return;
  const { x, y } = getCanvasLocalCoords(evt);
  const { plotLeft, plotRight, plotTop, plotBottom } = meta.layout;
  if (x >= plotLeft && x <= plotRight && y >= plotTop && y <= plotBottom) {
    state.dragStartPx = x;
    state.didDrag = false;
  }
});

el.canvas.addEventListener('pointerup', (evt) => {
  if (evt.button !== 0) return;
  const meta = state.lastMeta;
  const ds = state.dataset;
  if (!ds || !meta || !meta.layout) return;
  const { x, y } = getCanvasLocalCoords(evt);
  const { plotLeft, plotRight, plotTop, plotBottom, plotWidth } = meta.layout;

  if (state.didDrag && state.dragStartPx !== null) {
    const x0 = Math.max(plotLeft, Math.min(state.dragStartPx, x));
    const x1 = Math.min(plotRight, Math.max(state.dragStartPx, x));
    if (x1 - x0 > 12) {
      const f0 = (x0 - plotLeft) / plotWidth;
      const f1 = (x1 - plotLeft) / plotWidth;
      const newStart = meta.xStart + f0 * (meta.xEnd - meta.xStart);
      const newEnd = meta.xStart + f1 * (meta.xEnd - meta.xStart);
      state.view.xStart = newStart;
      state.view.xEnd = newEnd;
      state.view.windowDuration = newEnd - newStart;
      if (ds.xMode === 'datetime') {
        el.customHoursInput.value = String(+((newEnd - newStart) / 3600000).toFixed(3));
      }
      syncPanSlider();
    }
    state.dragStartPx = null;
    state.didDrag = false;
    state.hover.dragBox = null;
    scheduleRender();
    return;
  }

  state.dragStartPx = null;
  state.hover.dragBox = null;

  // Otherwise left-click pins A / B
  if (x >= plotLeft && x <= plotRight && y >= plotTop && y <= plotBottom) {
    const frac = (x - plotLeft) / Math.max(1, plotWidth);
    const targetX = meta.xStart + frac * (meta.xEnd - meta.xStart);
    const dsIdx = findNearestIndex(ds.xValues, targetX, meta.startIdx, meta.endIdx);
    if (dsIdx >= 0) {
      if (state.pins.length >= 2) state.pins = [dsIdx];
      else state.pins.push(dsIdx);
      scheduleRender();
    }
  }
});

el.canvas.addEventListener('contextmenu', (evt) => {
  if (state.pins.length > 0) {
    evt.preventDefault();
    state.pins = [];
    scheduleRender();
  }
});

el.canvas.addEventListener('dblclick', () => {
  if (state.dataset) resetView();
});

// Overview Sparkline Scrollbar scrubbing
let overviewDragging = false;
function scrubOverview(evt) {
  const ds = state.dataset;
  if (!ds || ds.rowCount < 2) return;
  const rect = el.overviewCanvas.getBoundingClientRect();
  const frac = Math.max(0, Math.min(1, (evt.clientX - rect.left) / Math.max(1, rect.width)));
  const { start, end, span } = getDataSpan();
  const dur = state.view.windowDuration !== null ? state.view.windowDuration : span;
  if (dur >= span * 0.999) return;
  const center = start + frac * span;
  let newStart = center - dur / 2;
  newStart = Math.max(start, Math.min(end - dur, newStart));
  state.view.xStart = newStart;
  state.view.xEnd = newStart + dur;
  syncPanSlider();
  scheduleRender();
}
el.overviewCanvas.addEventListener('pointerdown', (evt) => {
  if (evt.button !== 0 || !state.dataset) return;
  overviewDragging = true;
  el.overviewCanvas.setPointerCapture(evt.pointerId);
  scrubOverview(evt);
});
el.overviewCanvas.addEventListener('pointermove', (evt) => {
  if (overviewDragging) scrubOverview(evt);
});
el.overviewCanvas.addEventListener('pointerup', () => {
  overviewDragging = false;
});
el.overviewCanvas.addEventListener('pointercancel', () => {
  overviewDragging = false;
});

el.canvas.addEventListener('wheel', (evt) => {
  const ds = state.dataset;
  const meta = state.lastMeta;
  if (!ds || !meta || !meta.layout) return;
  evt.preventDefault();

  const { x, y } = getCanvasLocalCoords(evt);
  const factor = evt.deltaY < 0 ? 0.8 : 1.25;

  // Check if hovering over a Y-axis region -> zoom that Y-axis independently!
  const hitAxis = (meta.axisPositions || []).find(
    (ap) => x >= ap.xMin && x <= ap.xMax && y >= ap.panelTop && y <= ap.panelBottom
  );
  if (hitAxis) {
    zoomYAxis(hitAxis.axisId, factor);
    return;
  }

  // Otherwise zoom X time window anchored around cursor
  const { plotLeft, plotRight, plotWidth } = meta.layout;
  if (x < plotLeft || x > plotRight) return;
  const { start, end, span } = getDataSpan();
  const curDur = meta.xEnd - meta.xStart;
  const minDur = ds.xMode === 'datetime' ? Math.min(span, 15000) : Math.max(1e-9, span * 1e-4);
  const newDur = Math.max(minDur, Math.min(span, curDur * factor));

  if (newDur >= span * 0.999) {
    state.view.windowDuration = null;
    state.view.xStart = start;
    state.view.xEnd = end;
    el.timePresetSelect.value = 'all';
  } else {
    const frac = Math.max(0, Math.min(1, (x - plotLeft) / Math.max(1, plotWidth)));
    const anchorX = meta.xStart + frac * curDur;
    let newStart = anchorX - newDur * frac;
    newStart = Math.max(start, Math.min(end - newDur, newStart));
    state.view.windowDuration = newDur;
    state.view.xStart = newStart;
    state.view.xEnd = newStart + newDur;
  }
  if (ds.xMode === 'datetime') {
    el.customHoursInput.value = String(+(newDur / 3600000).toFixed(3));
  }
  syncPanSlider();
  scheduleRender();
}, { passive: false });

// ---------------------------------------------------------------------------
// Export & Preset Functions
// ---------------------------------------------------------------------------
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

function getSafeBasename() {
  const raw = (state.dataset ? state.dataset.sourceName : 'chart').replace(/\.[^.]+$/, '');
  return raw.replace(/[^a-z0-9_-]+/gi, '_').replace(/^_|_$/g, '') || 'timeseries_chart';
}

async function handleExportPNG() {
  if (!state.dataset) return showToast('Load a CSV before exporting.', true);
  try {
    const scale = parseFloat(el.exportDpiSelect.value) || 2;
    const blob = await exportChartPNG(state, 1380, 800, scale);
    const dpiLabel = `${Math.round(scale * 150)}dpi`;
    downloadBlob(blob, `${getSafeBasename()}_${dpiLabel}.png`);
    showToast(`Exported PNG (${Math.round(scale * 150)} DPI)`);
  } catch (err) {
    showToast(err.message || 'PNG export failed.', true);
  }
}

function handleExportSVG() {
  if (!state.dataset) return showToast('Load a CSV before exporting.', true);
  const svg = exportChartSVG(state, 1280, 740);
  if (!svg) return showToast('Nothing to export.', true);
  downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${getSafeBasename()}.svg`);
  showToast('Exported vector SVG');
}

async function handleCopyImage() {
  if (!state.dataset) return showToast('Load a CSV first.', true);
  if (!navigator.clipboard || !window.ClipboardItem) {
    return showToast('Clipboard image copy is not supported in this browser.', true);
  }
  try {
    const blob = await exportChartPNG(state, 1280, 740, 2);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    showToast('Chart copied to clipboard!');
  } catch {
    showToast('Could not copy image to clipboard.', true);
  }
}

function handleExportWindowCSV() {
  const ds = state.dataset;
  if (!ds || !state.lastMeta) return showToast('Load a CSV first.', true);
  const visible = ds.series.filter((s) => s.visible);
  const [i0, i1] = sliceIndexRange(ds.xValues, state.lastMeta.xStart, state.lastMeta.xEnd);
  const header = [ds.xLabel, ...visible.map((s) => (s.unit ? `${s.label} (${s.unit})` : s.label))].map(csvEscape).join(',');
  const lines = [header];
  for (let i = i0; i < i1; i++) {
    const xv = ds.xMode === 'datetime' ? formatTimestamp(ds.xValues[i], 'full') : String(ds.xValues[i]);
    const row = [xv, ...visible.map((s) => (Number.isFinite(s.values[i]) ? String(s.values[i]) : ''))];
    lines.push(row.map(csvEscape).join(','));
  }
  downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }), `${getSafeBasename()}_window.csv`);
  showToast(`Exported ${(i1 - i0).toLocaleString()} rows to CSV`);
}

function csvEscape(val) {
  const s = String(val ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function handleSavePreset() {
  const ds = state.dataset;
  const preset = {
    version: 1,
    options: state.options,
    seriesConfig: ds
      ? ds.series.map((s) => ({
          rawName: s.rawName,
          label: s.label,
          unit: s.unit,
          visible: s.visible,
          axisId: s.axisId,
          color: s.color,
          chartType: s.chartType,
          lineStyle: s.lineStyle,
          lineWidth: s.lineWidth,
          fillOpacity: s.fillOpacity,
          showMarkers: s.showMarkers,
          movingAvgWindow: s.movingAvgWindow,
        }))
      : [],
    axes: ds ? ds.axes : {},
  };
  downloadBlob(new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json' }), `${getSafeBasename()}_config.json`);
  showToast('Saved chart configuration preset');
}

function handleLoadPresetFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const preset = JSON.parse(String(reader.result || '{}'));
      if (preset.options) {
        Object.assign(state.options, preset.options);
        syncStyleControlsFromState();
      }
      if (state.dataset && Array.isArray(preset.seriesConfig)) {
        preset.seriesConfig.forEach((cfg) => {
          const match = state.dataset.series.find((s) => s.rawName === cfg.rawName);
          if (match) {
            Object.assign(match, {
              label: cfg.label ?? match.label,
              unit: cfg.unit ?? match.unit,
              visible: cfg.visible ?? match.visible,
              axisId: cfg.axisId ?? match.axisId,
              color: cfg.color ?? match.color,
              chartType: cfg.chartType ?? match.chartType,
              lineStyle: cfg.lineStyle ?? match.lineStyle,
              lineWidth: cfg.lineWidth ?? match.lineWidth,
              fillOpacity: cfg.fillOpacity ?? match.fillOpacity,
              showMarkers: cfg.showMarkers ?? match.showMarkers,
              movingAvgWindow: cfg.movingAvgWindow ?? match.movingAvgWindow,
            });
          }
        });
      }
      if (state.dataset && preset.axes) {
        Object.keys(preset.axes).forEach((id) => {
          if (state.dataset.axes[id]) Object.assign(state.dataset.axes[id], preset.axes[id]);
        });
      }
      renderSeriesPanel();
      renderAxesConfigPanel();
      renderScalingBar();
      scheduleRender();
      showToast('Loaded configuration preset');
    } catch {
      showToast('Invalid JSON preset file.', true);
    }
  };
  reader.readAsText(file);
}

function syncStyleControlsFromState() {
  el.chartTitleInput.value = state.options.title || '';
  el.chartSubtitleInput.value = state.options.subtitle || '';
  el.xLabelInput.value = state.options.xLabel || '';
  el.chartThemeSelect.value = state.options.theme;
  el.legendPosSelect.value = state.options.legendPosition;
  el.fontScaleRange.value = String(state.options.fontScale);
  el.fontScaleVal.textContent = `${state.options.fontScale.toFixed(2)}×`;
  el.lineWeightRange.value = String(state.options.lineWidthScale);
  el.lineWeightVal.textContent = `${state.options.lineWidthScale.toFixed(1)}×`;
  el.quickGridChk.checked = state.options.showGrid;
  el.minorGridChk.checked = state.options.showMinorGrid;
  el.bridgeGapsChk.checked = !!state.options.bridgeGaps;
  el.showZeroLinesChk.checked = state.options.showZeroLines;
  el.quickMarkersChk.checked = state.options.showAllMarkers;
  el.showSubtitleChk.checked = state.options.showSubtitle;
  el.includePinSummaryChk.checked = state.options.includePinSummaryInExport;
  el.quickThemeSelect.value = state.options.theme;
  el.layoutUnifiedBtn.classList.toggle('active', state.options.layoutMode === 'unified');
  el.layoutStackedBtn.classList.toggle('active', state.options.layoutMode === 'stacked');
  document.documentElement.setAttribute('data-ui-theme', state.options.theme);
}

// ---------------------------------------------------------------------------
// Event Wiring
// ---------------------------------------------------------------------------
function init() {
  // Populate demo selector
  DEMO_DATASETS.forEach((d) => {
    const opt = document.createElement('option');
    opt.value = d.id;
    opt.textContent = d.name;
    el.demoSelect.appendChild(opt);
  });

  // Mount shared Tool Chest navigation, Worker URL/API key bar, and footer
  mountHubChrome({
    root: '../..',
    active: 'timeseries-studio',
    includeApiBar: true,
    onThemeChange: (th) => applyTheme(th),
  });

  // Restore UI & chart theme preference (light / dark / paper / slate)
  const hubTheme = getHubState().theme;
  if (hubTheme && ['light', 'dark', 'paper', 'slate'].includes(hubTheme)) {
    document.documentElement.setAttribute('data-ui-theme', hubTheme);
    document.documentElement.setAttribute('data-hub-theme', hubTheme);
    state.options.theme = hubTheme;
    el.chartThemeSelect.value = hubTheme;
    el.quickThemeSelect.value = hubTheme;
  }

  // Open CSV
  el.openCsvBtn.addEventListener('click', () => el.csvFileInput.click());
  el.csvFileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      loadCSVFile(e.target.files[0]);
      e.target.value = '';
    }
  });

  // Demo switch
  el.demoSelect.addEventListener('change', () => {
    if (el.demoSelect.value) loadDemo(el.demoSelect.value);
  });

  // Paste CSV modal
  el.pasteCsvBtn.addEventListener('click', () => {
    el.pasteModal.hidden = false;
    el.pasteCsvTextarea.focus();
  });
  const closePaste = () => { el.pasteModal.hidden = true; };
  el.closePasteModalBtn.addEventListener('click', closePaste);
  el.cancelPasteBtn.addEventListener('click', closePaste);
  el.pasteModal.addEventListener('click', (e) => {
    if (e.target === el.pasteModal) closePaste();
  });
  el.submitPasteBtn.addEventListener('click', () => {
    const txt = el.pasteCsvTextarea.value.trim();
    if (!txt) return showToast('Please paste CSV data first.', true);
    loadCSVText(txt, 'pasted_data.csv');
    closePaste();
  });

  // Drag & Drop CSV anywhere on the window
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      dragDepth++;
      el.dropOverlay.hidden = false;
    }
  });
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
    }
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) el.dropOverlay.hidden = true;
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    el.dropOverlay.hidden = true;
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
      loadCSVFile(e.dataTransfer.files[0]);
    }
  });

  // Sidebar toggle & tabs
  el.toggleSidebarBtn.addEventListener('click', () => {
    const collapsed = el.workspace.classList.toggle('sidebar-collapsed');
    el.toggleSidebarBtn.setAttribute('aria-expanded', String(!collapsed));
    setTimeout(scheduleRender, 60);
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('.tab-panel').forEach((p) => {
        p.classList.toggle('active', p.id === `tab-${target}`);
      });
    });
  });

  // 4-theme switcher (applies to BOTH UI and exported chart images)
  el.quickThemeSelect.addEventListener('change', () => {
    applyTheme(el.quickThemeSelect.value);
  });

  // Window preset & pan controls
  el.timePresetSelect.addEventListener('change', () => {
    const val = el.timePresetSelect.value;
    if (val === 'all') {
      setWindowDuration(null);
    } else if (val.startsWith('pct:')) {
      const frac = parseFloat(val.slice(4));
      const { span } = getDataSpan();
      const dur = span * frac;
      if (state.dataset && state.dataset.xMode === 'datetime') {
        el.customHoursInput.value = String(+(dur / 3600000).toFixed(3));
      }
      setWindowDuration(dur, true);
    } else {
      const sec = Number(val);
      el.customHoursInput.value = String(+(sec / 3600).toFixed(3));
      setWindowDuration(sec * 1000, true);
    }
  });

  el.customHoursInput.addEventListener('change', () => {
    const hrs = parseFloat(el.customHoursInput.value);
    if (Number.isFinite(hrs) && hrs > 0) {
      setWindowDuration(hrs * 3600 * 1000, false);
    }
  });

  el.panSlider.addEventListener('input', () => {
    if (!state.dataset || state.view.windowDuration === null) return;
    const { start } = getDataSpan();
    const offset = parseFloat(el.panSlider.value) || 0;
    state.view.xStart = start + offset;
    state.view.xEnd = state.view.xStart + state.view.windowDuration;
    scheduleRender();
  });
  el.panLeftBtn.addEventListener('click', () => panWindow(-0.25));
  el.panRightBtn.addEventListener('click', () => panWindow(0.25));
  el.jumpLatestBtn.addEventListener('click', () => {
    if (!state.dataset || state.view.windowDuration === null) return;
    const { end } = getDataSpan();
    state.view.xEnd = end;
    state.view.xStart = end - state.view.windowDuration;
    syncPanSlider();
    scheduleRender();
  });

  // Layout mode toggle
  el.layoutUnifiedBtn.addEventListener('click', () => {
    state.options.layoutMode = 'unified';
    el.layoutUnifiedBtn.classList.add('active');
    el.layoutStackedBtn.classList.remove('active');
    scheduleRender();
  });
  el.layoutStackedBtn.addEventListener('click', () => {
    state.options.layoutMode = 'stacked';
    el.layoutStackedBtn.classList.add('active');
    el.layoutUnifiedBtn.classList.remove('active');
    scheduleRender();
  });

  // Quick toggles
  el.quickGridChk.addEventListener('change', () => {
    state.options.showGrid = el.quickGridChk.checked;
    scheduleRender();
  });
  el.quickMarkersChk.addEventListener('change', () => {
    state.options.showAllMarkers = el.quickMarkersChk.checked;
    scheduleRender();
  });
  el.clearPinsBtn.addEventListener('click', () => {
    state.pins = [];
    scheduleRender();
  });
  el.resetViewBtn.addEventListener('click', resetView);

  // Series bulk buttons
  el.showAllSeriesBtn.addEventListener('click', () => {
    if (!state.dataset) return;
    state.dataset.series.forEach((s) => { s.visible = true; });
    renderSeriesPanel();
    renderScalingBar();
    renderAxesConfigPanel();
    scheduleRender();
  });
  el.hideAllSeriesBtn.addEventListener('click', () => {
    if (!state.dataset) return;
    state.dataset.series.forEach((s) => { s.visible = false; });
    renderSeriesPanel();
    renderScalingBar();
    renderAxesConfigPanel();
    scheduleRender();
  });
  el.autoAxesBtn.addEventListener('click', () => {
    if (!state.dataset) return;
    autoAssignAxes(state.dataset.series);
    state.dataset.axes = buildDefaultAxes(state.dataset.series);
    renderSeriesPanel();
    renderScalingBar();
    renderAxesConfigPanel();
    scheduleRender();
    showToast('Re-grouped series onto independent Y-axes');
  });

  // Re-parse CSV with chosen X column / mode / delimiter
  el.reparseBtn.addEventListener('click', () => {
    if (!state.dataset || !state.dataset.rawText) return;
    loadCSVText(state.dataset.rawText, state.dataset.sourceName, {
      xColIndex: parseInt(el.xColSelect.value, 10),
      xMode: el.xModeSelect.value,
      delimiter: el.delimiterSelect.value || null,
    });
  });

  // Style controls
  el.chartTitleInput.addEventListener('input', () => {
    state.options.title = el.chartTitleInput.value;
    scheduleRender();
  });
  el.chartSubtitleInput.addEventListener('input', () => {
    state.options.subtitle = el.chartSubtitleInput.value;
    scheduleRender();
  });
  el.xLabelInput.addEventListener('input', () => {
    state.options.xLabel = el.xLabelInput.value;
    scheduleRender();
  });
  el.chartThemeSelect.addEventListener('change', () => {
    applyTheme(el.chartThemeSelect.value);
  });
  el.legendPosSelect.addEventListener('change', () => {
    state.options.legendPosition = el.legendPosSelect.value;
    scheduleRender();
  });
  el.fontScaleRange.addEventListener('input', () => {
    state.options.fontScale = parseFloat(el.fontScaleRange.value);
    el.fontScaleVal.textContent = `${state.options.fontScale.toFixed(2)}×`;
    scheduleRender();
  });
  el.lineWeightRange.addEventListener('input', () => {
    state.options.lineWidthScale = parseFloat(el.lineWeightRange.value);
    el.lineWeightVal.textContent = `${state.options.lineWidthScale.toFixed(1)}×`;
    scheduleRender();
  });
  el.minorGridChk.addEventListener('change', () => {
    state.options.showMinorGrid = el.minorGridChk.checked;
    scheduleRender();
  });
  el.bridgeGapsChk.addEventListener('change', () => {
    state.options.bridgeGaps = el.bridgeGapsChk.checked;
    scheduleRender();
  });
  el.showZeroLinesChk.addEventListener('change', () => {
    state.options.showZeroLines = el.showZeroLinesChk.checked;
    scheduleRender();
  });
  el.showSubtitleChk.addEventListener('change', () => {
    state.options.showSubtitle = el.showSubtitleChk.checked;
    scheduleRender();
  });
  el.includePinSummaryChk.addEventListener('change', () => {
    state.options.includePinSummaryInExport = el.includePinSummaryChk.checked;
    scheduleRender();
  });

  // Export buttons
  el.exportPngBtn.addEventListener('click', handleExportPNG);
  el.exportPngSideBtn.addEventListener('click', handleExportPNG);
  el.exportSvgBtn.addEventListener('click', handleExportSVG);
  el.exportSvgSideBtn.addEventListener('click', handleExportSVG);
  el.copyImageBtn.addEventListener('click', handleCopyImage);
  el.exportCsvBtn.addEventListener('click', handleExportWindowCSV);
  el.savePresetBtn.addEventListener('click', handleSavePreset);
  el.loadPresetBtn.addEventListener('click', () => el.presetFileInput.click());
  el.presetFileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      handleLoadPresetFile(e.target.files[0]);
      e.target.value = '';
    }
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === 'Escape') {
      if (!el.pasteModal.hidden) { closePaste(); return; }
      if (state.pins.length > 0) { state.pins = []; scheduleRender(); }
    } else if (e.key === 'a' || e.key === 'A') {
      if (state.pins.length >= 1) { state.pins.shift(); scheduleRender(); }
    } else if (e.key === 'b' || e.key === 'B') {
      if (state.pins.length >= 2) { state.pins.splice(1, 1); scheduleRender(); }
    } else if (e.key === 'g' || e.key === 'G') {
      state.options.showGrid = !state.options.showGrid;
      el.quickGridChk.checked = state.options.showGrid;
      scheduleRender();
    } else if (e.key === 'p' || e.key === 'P') {
      state.options.showAllMarkers = !state.options.showAllMarkers;
      el.quickMarkersChk.checked = state.options.showAllMarkers;
      scheduleRender();
    } else if (e.key === 'r' || e.key === 'R') {
      resetView();
    } else if (e.key === 'ArrowLeft') {
      panWindow(-0.15);
    } else if (e.key === 'ArrowRight') {
      panWindow(0.15);
    }
  });

  // Responsive canvas resize observer
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => scheduleRender());
    ro.observe(el.canvasWrap);
  } else {
    window.addEventListener('resize', scheduleRender);
  }

  // Toggle collapsible secondary controls (Pan, Grid, Points, Y-Scales)
  const toggleScalesBtn = document.getElementById('toggleScalesBtn');
  const secondaryControlsWrap = document.getElementById('secondaryControlsWrap');
  if (toggleScalesBtn && secondaryControlsWrap) {
    toggleScalesBtn.addEventListener('click', () => {
      const nextOpen = secondaryControlsWrap.hidden;
      secondaryControlsWrap.hidden = !nextOpen;
      toggleScalesBtn.setAttribute('aria-expanded', String(nextOpen));
      toggleScalesBtn.classList.toggle('is-active', nextOpen);
      setTimeout(scheduleRender, 40);
    });
  }

  // Load Correlation ≠ Causation demo on first visit!
  loadDemo('correlation');
}

init();
