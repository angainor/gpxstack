// UI state and DOM wiring.

import { parseFileBuffer } from './parse.js';
import { normalizeActivity, isRunLike } from './model.js';
import { activityMetadataFromIndex, applyIndexNames } from './metadata.js';
import { makeDemoActivities } from './demo.js';
import { loadAthleteProfile, maxHrAt, saveLocalAthleteProfile } from './athlete-profile.js';
import { activityVo2max } from './vo2max.js';
import { cyclingVo2maxFromAverages, cyclingVo2maxWindows, estimateCyclingVo2max } from './cycling-vo2max.js';
import { buildVo2maxTrend } from './vo2max-trend.js';
import { loadSettings, normalizeSettings, persistSettings, vo2maxOptions } from './settings.js';
import {
  loadActivityOverrides,
  applyActivityOverride,
  activityOverride,
  clearActivityOverride,
  getActivityOverrides,
  persistActivityOverrides,
} from './activity-overrides.js';
import { deviceLabel } from './device.js';
import { OverlayChart, METRICS } from './chart.js';
import { buildSwimGroups, buildSwimSummary, isSwimActivity } from './swim.js';
import { buildRunCompareHtml } from './runcompare.js';
import { buildActivityCompareHtml } from './activitycompare.js';
import { buildSwimFocusHtml } from './swimcompare.js';
import { buildBikeCompareHtml } from './bikecompare.js';
import { buildMultisportFocusHtml } from './multisportcompare.js';
import { isBikeActivity } from './bike.js';
import { loadWorkoutData, saveWorkoutAttachment } from './workout-api.js';
import { initWorkoutEditor } from './workout-editor.js';
import {
  cacheActivityFile,
  deleteComparison,
  fetchActivityFile,
  fetchComparison,
  fetchComparisons,
  lookupActivityFiles,
  saveComparison,
} from './comparison-api.js';
import {
  activityKey,
  buildComparisonSnapshot,
  resolveComparisonSnapshot,
} from './comparison-state.js';
import { activityFromSummary, buildActivitySummary } from './activity-summary.js';
import { activityTypeKey, activityTypeLabel, isGenericActivityType, isMultisportActivity, isOpenWaterActivity } from './activity-type.js';
import { activityDuration, buildRunLaps, buildRunRoute } from './run.js';
import {
  fmtDuration,
  fmtDistance,
  fmtDistanceValue,
  fmtPaceValue,
  fmtSpeedValue,
  fmtElevationValue,
  fmtPaceOrSpeed,
  fmtDate,
  fmtDelta,
  fmtElevation,
  fmtSwimPace,
  displayCadence,
  escapeHtml,
} from './format.js';

const PALETTES = {
  dark: [
    { color: '#4DABF7', dash: [] },
    { color: '#FFD43B', dash: [7, 4] },
    { color: '#63E6BE', dash: [2, 3] },
    { color: '#FF8787', dash: [10, 4, 2, 4] },
    { color: '#B197FC', dash: [14, 5] },
    { color: '#F783AC', dash: [4, 3, 4, 3, 2, 3] },
  ],
  light: [
    { color: '#1D4ED8', dash: [] },
    { color: '#B45309', dash: [7, 4] },
    { color: '#047857', dash: [2, 3] },
    { color: '#B91C1C', dash: [10, 4, 2, 4] },
    { color: '#6D28D9', dash: [14, 5] },
    { color: '#BE185D', dash: [4, 3, 4, 3, 2, 3] },
  ],
};
const FOCUS_PALETTES = {
  dark: [
    { color: '#FF8787', dash: [] },
    { color: '#4DABF7', dash: [7, 4] },
    { color: '#63E6BE', dash: [2, 3] },
    { color: '#F783AC', dash: [10, 4, 2, 4] },
  ],
  light: [
    { color: '#B91C1C', dash: [] },
    { color: '#1D4ED8', dash: [7, 4] },
    { color: '#047857', dash: [2, 3] },
    { color: '#BE185D', dash: [10, 4, 2, 4] },
  ],
};
const THEME_KEY = 'overlay-theme';

function currentTheme() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function activePalette() {
  return PALETTES[currentTheme()];
}

function activeFocusPalette() {
  return FOCUS_PALETTES[currentTheme()];
}

function sunSvg() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<circle cx="12" cy="12" r="4"/>'
    + '<path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4'
    + 'M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
}

function moonSvg() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z"/></svg>';
}

const state = {
  activities: [],
  visible: new Set(),
  baselineId: null,
  filter: '',
  sportFilter: '',
  distanceMin: null,
  distanceMax: null,
  powerMin: null,
  powerMax: null,
  sortKey: 'date',
  sortDir: 'desc',
  compareSelection: new Set(),
  runSelection: new Set(),
  options: {
    xMode: 'distance',
    smoothing: 15,
    metrics: new Set(METRICS.map((metric) => metric.key)),
  },
  busy: false,
};

const rawActivityFiles = new Map();

const els = {
  fileInput: document.querySelector('#file-input'),
  folderInput: document.querySelector('#folder-input'),
  controlsSection: document.querySelector('#controls-section'),
  themeToggle: document.querySelector('#theme-toggle'),
  baseline: document.querySelector('#baseline'),
  comparisonControl: document.querySelector('#comparison-control'),
  comparisonName: document.querySelector('#comparison-name'),
  comparisonSelect: document.querySelector('#comparison-select'),
  comparisonSave: document.querySelector('#comparison-save'),
  comparisonLoad: document.querySelector('#comparison-load'),
  comparisonDelete: document.querySelector('#comparison-delete'),
  totalsSection: document.querySelector('#totals-section'),
  totalsCount: document.querySelector('#totals-count'),
  totalTime: document.querySelector('#total-time'),
  totalDistance: document.querySelector('#total-distance'),
  totalCalories: document.querySelector('#total-calories'),
  totalElevation: document.querySelector('#total-elevation'),
  totalActivities: document.querySelector('#total-activities'),
  totalsBody: document.querySelector('#totals-body'),
  totalsColumns: document.querySelector('#totals-columns'),
  activityFilter: document.querySelector('#activity-filter'),
  sportFilter: document.querySelector('#filter-sport'),
  distanceMin: document.querySelector('#distance-min'),
  distanceMax: document.querySelector('#distance-max'),
  powerMin: document.querySelector('#power-min'),
  powerMax: document.querySelector('#power-max'),
  filterCount: document.querySelector('#filter-count'),
  hideAll: document.querySelector('#hide-all'),
  chartSubtitle: document.querySelector('#chart-subtitle'),
  swimSection: document.querySelector('#swim-section'),
  swimHead: document.querySelector('#swim-head'),
  swimBody: document.querySelector('#swim-body'),
  swimStroke: document.querySelector('#swim-stroke'),
  swimA: document.querySelector('#swim-a'),
  swimB: document.querySelector('#swim-b'),
  swimCompare: document.querySelector('#swim-compare'),
  runSection: document.querySelector('#run-section'),
  runHead: document.querySelector('#run-head'),
  runBody: document.querySelector('#run-body'),
  runSelection: document.querySelector('#run-selection'),
  runCompare: document.querySelector('#run-compare'),
  compareSelection: document.querySelector('#compare-selection'),
  compareStrokeWrap: document.querySelector('#compare-stroke-wrap'),
  compareStroke: document.querySelector('#compare-stroke'),
  clearCompare: document.querySelector('#clear-compare'),
  compareSelected: document.querySelector('#compare-selected'),
  compareFab: document.querySelector('#compare-fab'),
  compareFabLabel: document.querySelector('#compare-fab-label'),
  metricToggles: document.querySelector('#metric-toggles'),
  xTime: document.querySelector('#x-time'),
  xDistance: document.querySelector('#x-distance'),
  smoothing: document.querySelector('#smoothing'),
  statsSection: document.querySelector('#stats-section'),
  statsHead: document.querySelector('#stats-columns'),
  statsBody: document.querySelector('#stats-body'),
  chartContainer: document.querySelector('#charts'),
  tooltip: document.querySelector('#chart-tooltip'),
  stage: document.querySelector('#chart-stage'),
  emptyState: document.querySelector('#empty-state'),
  clearBtn: document.querySelector('#clear-all'),
  dropOverlay: document.querySelector('#drop-overlay'),
  toast: document.querySelector('#toast'),
  progress: document.querySelector('#progress'),
};

const chart = new OverlayChart(els.chartContainer, { tooltip: els.tooltip });

function lineSvg(activity, width = 18, height = 8) {
  const dash = activity.dash && activity.dash.length
    ? ` stroke-dasharray="${activity.dash.join(' ')}"`
    : '';
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">`
    + `<line x1="1" y1="${height / 2}" x2="${width - 1}" y2="${height / 2}"`
    + ` stroke="${activity.color || '#4DABF7'}" stroke-width="2"${dash}/></svg>`;
}

function eyeSvg(visible) {
  if (visible) {
    return '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" '
      + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + '<path d="M1.8 10s3-5.3 8.2-5.3S18.2 10 18.2 10s-3 5.3-8.2 5.3S1.8 10 1.8 10Z"/>'
      + '<circle cx="10" cy="10" r="2.4"/></svg>';
  }
  return '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M3 3l14 14"/><path d="M8.2 4.9A8.6 8.6 0 0 1 10 4.7c5.2 0 8.2 5.3 8.2 5.3'
    + 'a15 15 0 0 1-2.6 3.2M5.1 6.4A15 15 0 0 0 1.8 10s3 5.3 8.2 5.3c1.1 0 2.1-.2 3-.7" opacity=".55"/></svg>';
}

function pencilSvg() {
  return '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M13.5 3.5l3 3L7 16H4v-3l9.5-9.5Z"/><path d="m11.5 5.5 3 3"/></svg>';
}

function assignColors(activities) {
  const palette = activePalette();
  const used = new Set(state.activities.map((activity) => activity.colorIndex));
  for (const activity of activities) {
    let index = palette.findIndex((_, slot) => !used.has(slot));
    if (index === -1) index = (state.activities.length + activities.indexOf(activity)) % palette.length;
    activity.colorIndex = index;
    activity.color = palette[index].color;
    activity.dash = [...palette[index].dash];
    used.add(index);
  }
}

function applyTheme(theme, { persist = true, recolor = true } = {}) {
  const normalized = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = normalized;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.setAttribute('content', normalized === 'dark' ? '#0b0f14' : '#f4f7fb');
  const templatesLink = document.querySelector('[data-templates-link]');
  if (templatesLink) templatesLink.href = `workouts.html?theme=${normalized}`;
  const athleteLink = document.querySelector('[data-athlete-link]');
  if (athleteLink) athleteLink.href = `athlete.html?theme=${normalized}`;
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, normalized);
    } catch {
      // localStorage may be unavailable for file:// pages.
    }
  }
  if (els.themeToggle) {
    const next = normalized === 'dark' ? 'light' : 'dark';
    els.themeToggle.innerHTML = normalized === 'dark' ? sunSvg() : moonSvg();
    els.themeToggle.setAttribute('aria-label', `Switch to ${next} mode`);
    els.themeToggle.title = `Switch to ${next} mode`;
  }
  if (recolor && state.activities.length) {
    const palette = activePalette();
    for (const activity of state.activities) {
      const entry = palette[activity.colorIndex % palette.length];
      activity.color = entry.color;
      activity.dash = [...entry.dash];
    }
    updateStats();
    chart.render();
    updateSwim();
    updateRun();
  }
}

function hasVisibleDistance() {
  return state.activities.some(
    (activity) => state.visible.has(activity.id) && activity.channels.distance,
  );
}

function updateXButtons() {
  const mode = state.options.xMode;
  els.xTime.classList.toggle('is-active', mode === 'time');
  els.xDistance.classList.toggle('is-active', mode === 'distance');
  els.xTime.setAttribute('aria-pressed', String(mode === 'time'));
  els.xDistance.setAttribute('aria-pressed', String(mode === 'distance'));
}

function setXMode(mode, { silent = false } = {}) {
  if (mode === state.options.xMode) {
    updateXButtons();
    return;
  }
  if (mode === 'distance' && !hasVisibleDistance()) {
    if (!silent) toast('No distance data for the visible activities', 'warn');
    return;
  }
  state.options.xMode = mode;
  updateXButtons();
  chart.setOptions({ xMode: mode });
}

function updateBaselineSelect() {
  if (!state.activities.length) {
    state.baselineId = null;
    els.baseline.innerHTML = '<option value="">No activities</option>';
    els.baseline.disabled = true;
    return;
  }
  const filtered = filteredActivities();
  if (!filtered.length) {
    els.baseline.innerHTML = '<option value="">No matching activities</option>';
    els.baseline.disabled = true;
    return;
  }
  els.baseline.disabled = false;
  const ids = new Set(filtered.map((activity) => activity.id));
  if (!ids.has(state.baselineId)) state.baselineId = filtered[0].id;
  els.baseline.innerHTML = filtered.map((activity) => (
    `<option value="${activity.id}">${escapeHtml(activity.name)} · ${escapeHtml(fmtDate(activity.date))}</option>`
  )).join('');
  els.baseline.value = state.baselineId;
}

function updateMetricAvailability() {
  const visible = state.activities.filter((activity) => state.visible.has(activity.id));
  for (const input of els.metricToggles.querySelectorAll('input[data-metric]')) {
    const available = visible.some((activity) => activity.channels[input.dataset.metric]);
    input.disabled = !available;
    input.closest('.metric-toggle').classList.toggle('is-disabled', !available);
  }

  const distanceAvailable = hasVisibleDistance();
  els.xDistance.disabled = !distanceAvailable;
  if (!distanceAvailable && state.options.xMode === 'distance' && state.visible.size > 0) {
    setXMode('time', { silent: true });
  }
}

function deltaCell(value, baselineValue, isBaseline) {
  if (isBaseline) return '';
  const text = fmtDelta(value, baselineValue);
  return text ? `<span class="stat-delta">${text}</span>` : '';
}

function hasActiveFilters() {
  return Boolean(state.filter.trim())
    || Boolean(state.sportFilter)
    || state.distanceMin !== null
    || state.distanceMax !== null
    || state.powerMin !== null
    || state.powerMax !== null;
}

function readFilterNumber(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? Math.max(0, number) : null;
}

function readRangeFilters() {
  state.distanceMin = readFilterNumber(els.distanceMin?.value);
  state.distanceMax = readFilterNumber(els.distanceMax?.value);
  state.powerMin = readFilterNumber(els.powerMin?.value);
  state.powerMax = readFilterNumber(els.powerMax?.value);
}

function resetFilters() {
  state.filter = '';
  state.sportFilter = '';
  state.distanceMin = null;
  state.distanceMax = null;
  state.powerMin = null;
  state.powerMax = null;
  if (els.activityFilter) els.activityFilter.value = '';
  if (els.sportFilter) els.sportFilter.value = '';
  for (const input of [els.distanceMin, els.distanceMax, els.powerMin, els.powerMax]) {
    if (input) input.value = '';
  }
}

function updateSportFilterOptions() {
  if (!els.sportFilter) return;
  const sports = new Map();
  for (const activity of state.activities) {
    if (isGenericActivityType(activity)) continue;
    const type = activityTypeKey(activity);
    if (!sports.has(type)) {
      sports.set(type, activityTypeLabel(activity));
    }
  }
  const entries = [...sports.entries()]
    .sort((a, b) => a[1].localeCompare(b[1], undefined, { sensitivity: 'base' }));
  els.sportFilter.innerHTML = '<option value="">All types</option>'
    + entries.map(([sport, label]) => (
      `<option value="${escapeHtml(sport)}">${escapeHtml(label)}</option>`
    )).join('');
  if (state.sportFilter && !sports.has(state.sportFilter)) {
    state.sportFilter = '';
  }
  els.sportFilter.value = state.sportFilter;
  els.sportFilter.disabled = entries.length === 0;
}

function activityDistance(activity) {
  if (activity.sport === 'swimming') {
    return buildSwimSummary(activity).distance ?? activity.stats?.distance;
  }
  return activity.stats?.distance;
}

function filteredActivities() {
  const query = state.filter.trim().toLowerCase();
  const distanceMin = Number.isFinite(state.distanceMin)
    ? state.distanceMin * 1000
    : null;
  const distanceMax = Number.isFinite(state.distanceMax)
    ? state.distanceMax * 1000
    : null;
  const powerMin = Number.isFinite(state.powerMin) ? state.powerMin : null;
  const powerMax = Number.isFinite(state.powerMax) ? state.powerMax : null;
  const powerActive = powerMin !== null || powerMax !== null;

  return state.activities
    .filter((activity) => {
      if (state.sportFilter && activityTypeKey(activity) !== state.sportFilter) {
        return false;
      }
      if (query && !activity.name.toLowerCase().includes(query)) return false;

      if (distanceMin !== null || distanceMax !== null) {
        const distance = activityDistance(activity);
        if (!Number.isFinite(distance)) return false;
        if (distanceMin !== null && distance < distanceMin) return false;
        if (distanceMax !== null && distance > distanceMax) return false;
      }

      if (powerActive) {
        const power = activity.stats?.avgPower;
        if (!Number.isFinite(power)) return false;
        if (powerMin !== null && power < powerMin) return false;
        if (powerMax !== null && power > powerMax) return false;
      }

      return true;
    })
    .sort((a, b) => {
      const dateDelta = (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0);
      return dateDelta || a.name.localeCompare(b.name);
    });
}

const TREND_DAY_MS = 86400000;

function trendDayFromDateValue(value) {
  if (!value) return NaN;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.floor(ms / TREND_DAY_MS) : NaN;
}

function trendDateLabel(day, span) {
  const date = new Date(day * TREND_DAY_MS);
  return date.toLocaleDateString(undefined, span > 365
    ? { month: 'short', year: 'numeric', timeZone: 'UTC' }
    : { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function trendLineMarkup(samples, step, className, xFor, yFor) {
  const parts = [];
  let current = [];
  const gapLimit = Math.max(1, step * 1.5);
  for (const sample of samples) {
    if (!Number.isFinite(sample.value)) {
      if (current.length > 1) parts.push(current);
      current = [];
      continue;
    }
    if (current.length && sample.day - current[current.length - 1].day > gapLimit) {
      if (current.length > 1) parts.push(current);
      current = [];
    }
    current.push(sample);
  }
  if (current.length > 1) parts.push(current);
  return parts.map((part) => `<polyline class="trend-line ${className}" points="`
    + part.map((sample) => `${xFor(sample.day).toFixed(1)},${yFor(sample.value).toFixed(1)}`)
      .join(' ')
    + '"></polyline>').join('');
}

const TREND_CARDS = {
  running: {
    stageId: 'vo2max-trend-stage',
    chartId: 'vo2max-trend',
    tooltipId: 'vo2max-trend-tooltip',
    dateMinId: 'vo2max-trend-date-min',
    dateMaxId: 'vo2max-trend-date-max',
    minId: 'vo2max-trend-min',
    maxId: 'vo2max-trend-max',
    sport: 'running',
    valueKey: 'vo2max',
    active: true,
    clipId: 'vo2max-trend-clip',
    ariaLabel: 'Running VO2max over time with dots and 30-day average',
    tooltipLabel: 'Run VO2max',
    legendNoun: 'runs',
    emptyNoValue: 'No running activities with a VO2max value match the table filters.',
    emptyNoActive: (active, total) => 'No active runs are visible in the selected filters'
      + ` (${active} active of ${total} runs).`,
  },
  cycling: {
    stageId: 'cycling-vo2max-trend-stage',
    chartId: 'cycling-vo2max-trend',
    tooltipId: 'cycling-vo2max-trend-tooltip',
    dateMinId: 'cycling-vo2max-trend-date-min',
    dateMaxId: 'cycling-vo2max-trend-date-max',
    minId: 'cycling-vo2max-trend-min',
    maxId: 'cycling-vo2max-trend-max',
    sport: 'cycling',
    valueKey: 'cyclingVo2max',
    active: true,
    clipId: 'cycling-vo2max-trend-clip',
    ariaLabel: 'Cycling VO2max over time with dots and 30-day average',
    tooltipLabel: 'Cycling VO2max',
    legendNoun: 'cycling activities',
    emptyNoValue: 'No cycling activities with a VO2max value match the table filters.',
    emptyNoActive: (active, total) => 'No active cycling activities are visible in the selected filters'
      + ` (${active} active of ${total} cycling activities).`,
  },
};

function renderVo2maxTrend(card) {
  if (!card || !card.stageId) {
    renderVo2maxTrend(TREND_CARDS.running);
    renderVo2maxTrend(TREND_CARDS.cycling);
    return;
  }
  const stage = document.querySelector(`#${card.stageId}`);
  const box = document.querySelector(`#${card.chartId}`);
  const tooltip = document.querySelector(`#${card.tooltipId}`);
  if (!stage || !box) return;
  if (tooltip) {
    tooltip.hidden = true;
    tooltip.innerHTML = '';
  }
  // A hidden card has no width, which leaves a freshly inserted SVG with a
  // zero used height in Firefox; lay the card out before replacing its content.
  const wasHidden = stage.hidden;
  stage.hidden = false;
  if (wasHidden) void stage.offsetWidth;
  const withValue = filteredActivities().filter((activity) => (
    activity.sport === card.sport
    && Number.isFinite(activity.stats?.[card.valueKey])
  ));
  const activities = card.active
    ? withValue.filter((activity) => activity.vo2maxActive !== false)
    : withValue;
  const data = buildVo2maxTrend(activities, {
    sport: card.sport,
    valueKey: card.valueKey,
  });
  if (!data.points.length) {
    const empty = withValue.length && card.active
      ? card.emptyNoActive(activities.length, withValue.length)
      : card.emptyNoValue;
    box.innerHTML = `<p class="trend-empty">${empty}`
      + (withValue.length
        ? ' <button class="btn btn-sm" type="button" data-clear-trend-range>Clear X/Y limits</button>'
        : '')
      + '</p>';
    box.querySelector('[data-clear-trend-range]')?.addEventListener('click', () => {
      for (const selector of [
        `#${card.dateMinId}`, `#${card.dateMaxId}`,
        `#${card.minId}`, `#${card.maxId}`,
      ]) {
        const input = document.querySelector(selector);
        if (input) input.value = '';
      }
      renderVo2maxTrend(card);
    });
    return;
  }

  const width = 1200;
  const height = 260;
  const left = 54;
  const right = 20;
  const top = 18;
  const bottom = 34;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const single = data.maxDay === data.minDay;
  const dateMinInput = document.querySelector(`#${card.dateMinId}`);
  const dateMaxInput = document.querySelector(`#${card.dateMaxId}`);
  const customDateMin = trendDayFromDateValue(dateMinInput?.value);
  const customDateMax = trendDayFromDateValue(dateMaxInput?.value);
  const hasDateMin = Number.isFinite(customDateMin);
  const hasDateMax = Number.isFinite(customDateMax);
  let domainMin = data.minDay - (single ? 15 : 0);
  let domainMax = data.maxDay + (single ? 15 : 0);
  if (hasDateMin) {
    domainMin = customDateMin;
    if (domainMax <= domainMin) domainMax = domainMin + 1;
  }
  if (hasDateMax) {
    domainMax = customDateMax;
    if (domainMin >= domainMax) domainMin = domainMax - 1;
  }
  const dateSpan = domainMax - domainMin;
  const xFor = (day) => left
    + ((day - domainMin) / Math.max(1, dateSpan)) * plotWidth;

  const inView = (point) => point.day >= domainMin && point.day <= domainMax;
  const dotValues = data.points.filter(inView).map((point) => point.value);
  const rollingValues = data.rolling
    .filter(inView)
    .map((point) => point.value)
    .filter(Number.isFinite);
  const values = dotValues.length || rollingValues.length
    ? [...dotValues, ...rollingValues]
    : data.points.map((point) => point.value);
  let yMin = Math.min(...values);
  let yMax = Math.max(...values);
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
    stage.hidden = true;
    box.innerHTML = '';
    return;
  }
  if (yMin === yMax) {
    yMin -= 1;
    yMax += 1;
  } else {
    const pad = Math.max(0.4, (yMax - yMin) * 0.08);
    yMin -= pad;
    yMax += pad;
  }

  const minInput = document.querySelector(`#${card.minId}`);
  const maxInput = document.querySelector(`#${card.maxId}`);
  const hasMin = Boolean(minInput && minInput.value.trim() !== '');
  const hasMax = Boolean(maxInput && maxInput.value.trim() !== '');
  const customMin = hasMin ? Number(minInput.value) : NaN;
  const customMax = hasMax ? Number(maxInput.value) : NaN;
  if (hasMin && hasMax && Number.isFinite(customMin) && Number.isFinite(customMax)
    && customMax > customMin) {
    yMin = customMin;
    yMax = customMax;
  } else {
    if (hasMin && Number.isFinite(customMin)) {
      yMin = customMin;
      if (yMax <= yMin) yMax = yMin + 1;
    }
    if (hasMax && Number.isFinite(customMax)) {
      yMax = customMax;
      if (yMin >= yMax) yMin = yMax - 1;
    }
  }
  const clipId = card.clipId;
  const yFor = (value) => top
    + ((yMax - value) / Math.max(0.001, yMax - yMin)) * plotHeight;

  const grid = [];
  const yTicks = 5;
  for (let index = 0; index < yTicks; index += 1) {
    const fraction = index / (yTicks - 1);
    const y = top + fraction * plotHeight;
    const value = yMax - fraction * (yMax - yMin);
    grid.push(`<line class="trend-grid-line" x1="${left}" y1="${y.toFixed(1)}"`
      + ` x2="${width - right}" y2="${y.toFixed(1)}"></line>`);
    grid.push(`<text class="trend-axis" x="${left - 8}" y="${(y + 3).toFixed(1)}"`
      + ` text-anchor="end">${value.toFixed(1)}</text>`);
  }
  const xTicks = single && !hasDateMin && !hasDateMax ? 1 : 5;
  for (let index = 0; index < xTicks; index += 1) {
    const fraction = xTicks === 1 ? 0.5 : index / (xTicks - 1);
    const day = domainMin + fraction * dateSpan;
    const x = left + fraction * plotWidth;
    grid.push(`<line class="trend-grid-line" x1="${x.toFixed(1)}" y1="${top}"`
      + ` x2="${x.toFixed(1)}" y2="${top + plotHeight}"></line>`);
    grid.push(`<text class="trend-axis" x="${x.toFixed(1)}"`
      + ` y="${height - 10}" text-anchor="${xTicks === 1 ? 'middle' : (index === 0 ? 'start' : (index === xTicks - 1 ? 'end' : 'middle'))}">`
      + `${trendDateLabel(day, dateSpan)}</text>`);
  }

  const dots = data.points.map((point) => (
    `<circle class="trend-dot" cx="${xFor(point.day).toFixed(1)}"`
    + ` cy="${yFor(point.value).toFixed(1)}" r="2.2"></circle>`
  )).join('');
  const rollingLine = trendLineMarkup(
    data.rolling,
    data.step,
    'trend-line-rolling',
    xFor,
    yFor,
  );
  const legendMarkup = '<div class="trend-legend">'
    + `<span><i class="trend-key trend-key-dot"></i>${data.points.length} ${card.legendNoun}</span>`
    + '<span><i class="trend-key trend-key-rolling"></i>30-day average</span>'
    + '</div>';

  box.innerHTML = `<svg class="trend-svg" width="${width}" height="${height}"`
    + ` viewBox="0 0 ${width} ${height}"`
    + ` role="img" aria-label="${card.ariaLabel}">`
    + `<defs><clipPath id="${clipId}"><rect x="${left}" y="${top}"`
    + ` width="${plotWidth}" height="${plotHeight}"></rect></clipPath></defs>`
    + `<g>${grid.join('')}</g>`
    + `<g clip-path="url(#${clipId})">${dots}${rollingLine}`
    + `<rect class="trend-brush" x="${left}" y="${top}" width="0" height="${plotHeight}" style="display:none"></rect>`
    + '</g>'
    + `<g class="trend-hover-layer" clip-path="url(#${clipId})" aria-hidden="true">`
    + `<line class="trend-guide-line" x1="0" y1="${top}" x2="0" y2="${top + plotHeight}"></line>`
    + '<circle class="trend-guide-dot" cx="0" cy="0" r="4.6"></circle>'
    + '</g></svg>'
    + legendMarkup;

  const svg = box.querySelector('.trend-svg');
  if (svg) {
    // Commit the new SVG frame now; Firefox can otherwise defer it until a
    // later reflow (a window resize) even though the markup is already there.
    void svg.getBoundingClientRect();
    const guideLine = svg.querySelector('.trend-guide-line');
    const guideDot = svg.querySelector('.trend-guide-dot');
    const brush = svg.querySelector('.trend-brush');
    let drag = null;
    const svgXAt = (event) => {
      const rect = svg.getBoundingClientRect();
      return (event.clientX - rect.left) * (width / rect.width);
    };
    const isoDay = (day) => new Date(day * TREND_DAY_MS).toISOString().slice(0, 10);
    const setRange = (startDay, endDay) => {
      const span = Math.max(2, Math.abs(endDay - startDay));
      const min = Math.min(startDay, endDay);
      if (dateMinInput) dateMinInput.value = isoDay(min);
      if (dateMaxInput) dateMaxInput.value = isoDay(min + span);
      renderVo2maxTrend(card);
    };
    const clearRange = () => {
      if (dateMinInput) dateMinInput.value = '';
      if (dateMaxInput) dateMaxInput.value = '';
      renderVo2maxTrend(card);
    };
    const hideGuide = () => {
      guideLine?.classList.remove('is-visible');
      guideDot?.classList.remove('is-visible');
      if (tooltip) tooltip.hidden = true;
    };
    svg.addEventListener('pointerleave', () => {
      if (!drag) hideGuide();
    });
    svg.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !brush) return;
      const startX = Math.max(left, Math.min(left + plotWidth, svgXAt(event)));
      drag = { startX, endX: startX, pointerId: event.pointerId };
      brush.setAttribute('x', startX.toFixed(1));
      brush.setAttribute('width', '0');
      brush.style.display = '';
      hideGuide();
      svg.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    });
    svg.addEventListener('pointerup', (event) => {
      if (!drag) return;
      const endX = Math.max(left, Math.min(left + plotWidth, svgXAt(event)));
      const { startX } = drag;
      brush.style.display = 'none';
      drag = null;
      if (Math.abs(endX - startX) < 4) return;
      const startDay = domainMin + ((Math.min(startX, endX) - left) / plotWidth) * dateSpan;
      const endDay = domainMin + ((Math.max(startX, endX) - left) / plotWidth) * dateSpan;
      setRange(startDay, endDay);
    });
    svg.addEventListener('pointercancel', () => {
      drag = null;
      if (brush) brush.style.display = 'none';
      hideGuide();
    });
    svg.addEventListener('dblclick', () => {
      clearRange();
    });
    svg.addEventListener('wheel', (event) => {
      const svgX = svgXAt(event);
      if (svgX < left || svgX > left + plotWidth) return;
      event.preventDefault();
      const anchor = domainMin + ((svgX - left) / plotWidth) * dateSpan;
      const factor = event.deltaY > 0 ? 1.25 : 0.8;
      const fullSpan = Math.max(2, data.maxDay - data.minDay);
      if (factor > 1 && dateSpan >= fullSpan - 0.01) {
        clearRange();
        return;
      }
      const nextSpan = Math.max(2, Math.min(fullSpan, dateSpan * factor));
      if (nextSpan === dateSpan) return;
      const ratio = (anchor - domainMin) / dateSpan;
      let start = anchor - ratio * nextSpan;
      let end = start + nextSpan;
      if (nextSpan >= fullSpan || (factor > 1 && (start <= data.minDay || end >= data.maxDay))) {
        clearRange();
        return;
      }
      if (start < data.minDay) {
        start = data.minDay;
        end = start + nextSpan;
      }
      if (end > data.maxDay) {
        end = data.maxDay;
        start = end - nextSpan;
      }
      setRange(start, end);
    }, { passive: false });
    svg.addEventListener('pointermove', (event) => {
      const svgX = svgXAt(event);
      if (drag) {
        const endX = Math.max(left, Math.min(left + plotWidth, svgX));
        drag.endX = endX;
        brush.setAttribute('x', Math.min(drag.startX, endX).toFixed(1));
        brush.setAttribute('width', Math.abs(endX - drag.startX).toFixed(1));
        hideGuide();
        return;
      }
      if (svgX < left || svgX > left + plotWidth) {
        hideGuide();
        return;
      }
      const day = domainMin + ((svgX - left) / plotWidth) * dateSpan;
      const visiblePoints = data.points.filter((point) => (
        point.day >= domainMin && point.day <= domainMax
      ));
      if (!visiblePoints.length) {
        hideGuide();
        return;
      }
      let point = visiblePoints[0];
      for (const candidate of visiblePoints) {
        if (Math.abs(candidate.day - day) < Math.abs(point.day - day)) {
          point = candidate;
        }
      }
      let rolling = null;
      for (const sample of data.rolling) {
        if (!Number.isFinite(sample.value) || sample.day < domainMin || sample.day > domainMax) {
          continue;
        }
        if (!rolling || Math.abs(sample.day - day) < Math.abs(rolling.day - day)) {
          rolling = sample;
        }
      }
      guideLine.setAttribute('x1', svgX.toFixed(1));
      guideLine.setAttribute('x2', svgX.toFixed(1));
      guideDot.setAttribute('cx', xFor(point.day).toFixed(1));
      guideDot.setAttribute('cy', yFor(point.value).toFixed(1));
      guideLine.classList.add('is-visible');
      guideDot.classList.add('is-visible');
      if (!tooltip) return;
      tooltip.innerHTML = `<div class="trend-tt-date">${escapeHtml(fmtDate(point.activity.date))}</div>`
        + `<div class="trend-tt-name">${escapeHtml(point.activity.name)}</div>`
        + `<div class="trend-tt-row"><span>${card.tooltipLabel}</span>`
        + `<b>${point.value.toFixed(1)}</b></div>`
        + '<div class="trend-tt-row"><span>30-day average</span>'
        + `<b>${Number.isFinite(rolling?.value) ? rolling.value.toFixed(1) : '—'}</b></div>`;
      tooltip.hidden = false;
      const stageRect = stage.getBoundingClientRect();
      const maxLeft = stage.clientWidth - tooltip.offsetWidth - 8;
      const maxTop = stage.clientHeight - tooltip.offsetHeight - 8;
      const leftPos = Math.max(8, Math.min(event.clientX - stageRect.left + 14, maxLeft));
      const topPos = Math.max(8, Math.min(event.clientY - stageRect.top + 14, maxTop));
      tooltip.style.left = `${leftPos}px`;
      tooltip.style.top = `${topPos}px`;
    });
  }
}

const STAT_LABELS = {
  activity: ['Activity'],
  date: ['Date'],
  time: ['Time'],
  distance: ['Distance', '[km]'],
  hr: ['Heart rate', '[bpm]'],
  power: ['Power', '[W]'],
  speed: ['Speed', '[km/h]'],
  pace: ['Pace', '[/km]'],
  vo2max: ['VO2max', '[mL/kg/min]'],
  paceSpeed: ['Speed / pace', ''],
  elevation: ['Elev. gain', '[m]'],
  cadence: ['Cadence', ''],
  calories: ['Calories', '[kcal]'],
  swimPace: ['Avg pace', '[/100 m]'],
  strokes: ['Strokes', ''],
  swolf: ['SWOLF', ''],
  strokeLength: ['Strokes/length', ''],
};

function statsSchema(activities) {
  if (!activities.length) return 'generic';
  if (activities.every((activity) => activity.sport === 'swimming')) return 'swim';
  if (activities.every((activity) => isRunLike(activity.sport))) return 'run';
  if (activities.every(
    (activity) => activity.sport === 'cycling' || activity.sport === 'e_biking',
  )) return 'bike';
  return 'generic';
}

function vo2maxDisplayValue(activity) {
  const stats = activity?.stats || {};
  if (Number.isFinite(stats.vo2max)) return stats.vo2max;
  if (Number.isFinite(stats.cyclingVo2max)) return stats.cyclingVo2max;
  return null;
}

function statsColumns(schema, activities) {
  const hasPower = activities.some((activity) => (
    activity.channels?.power
    || Number.isFinite(activity.stats?.avgPower)
    || Number.isFinite(activity.stats?.normalizedPower)
    || Number.isFinite(activity.stats?.maxPower)
  ));
  const hasRunning = activities.some((activity) => activity.sport === 'running');
  const hasCycling = activities.some((activity) => activity.sport === 'cycling');
  const columns = ['activity', 'date', 'time', 'distance'];

  if (schema === 'swim') {
    const hasPoolSwim = activities.some((activity) => (
      activity.sport === 'swimming' && !isOpenWaterActivity(activity)
    ));
    columns.push('swimPace', 'strokes');
    if (hasPoolSwim) columns.push('swolf');
    columns.push('strokeLength', 'hr');
  } else if (schema === 'run') {
    columns.push('hr');
    if (hasPower) columns.push('power');
    columns.push('pace');
    if (hasRunning) columns.push('vo2max');
    columns.push('elevation', 'cadence');
  } else if (schema === 'bike') {
    columns.push('hr');
    if (hasPower) columns.push('power');
    if (hasCycling) columns.push('vo2max');
    columns.push('speed', 'elevation', 'cadence');
  } else {
    columns.push('hr');
    if (hasPower) columns.push('power');
    columns.push('paceSpeed');
    if (hasRunning || hasCycling) columns.push('vo2max');
    columns.push('elevation', 'cadence');
  }

  columns.push('calories');
  return columns;
}

function paceSortValue(speed) {
  return Number.isFinite(speed) && speed > 0 ? 1000 / speed : NaN;
}

function sortValue(activity, key) {
  const stats = activity.stats || {};
  switch (key) {
    case 'activity':
      return activity.name || '';
    case 'date':
      return Date.parse(activity.date);
    case 'time':
      return stats.duration;
    case 'distance':
      return activityDistance(activity);
    case 'hr':
      return stats.avgHr;
    case 'power':
      return stats.avgPower;
    case 'speed':
      return stats.avgSpeed;
    case 'pace':
      return paceSortValue(stats.avgSpeed);
    case 'vo2max':
      return vo2maxDisplayValue(activity);
    case 'paceSpeed':
      if (activity.sport === 'swimming') {
        return buildSwimSummary(activity).avgPace;
      }
      return isRunLike(activity.sport)
        ? paceSortValue(stats.avgSpeed)
        : stats.avgSpeed;
    case 'elevation':
      return stats.elevationGain;
    case 'cadence':
      return displayCadence(stats.avgCadence, activity.sport);
    case 'calories':
      return stats.calories;
    case 'swimPace':
      return buildSwimSummary(activity).avgPace;
    case 'strokes':
      return buildSwimSummary(activity).totalStrokes;
    case 'swolf':
      return buildSwimSummary(activity).swolf;
    case 'strokeLength':
      return buildSwimSummary(activity).avgStrokePerLength;
    default:
      return NaN;
  }
}

function sortedActivities(activities) {
  const direction = state.sortDir === 'asc' ? 1 : -1;
  const values = new Map();
  const valueOf = (activity) => {
    if (!values.has(activity.id)) {
      values.set(activity.id, sortValue(activity, state.sortKey));
    }
    return values.get(activity.id);
  };

  return [...activities].sort((a, b) => {
    const aValue = valueOf(a);
    const bValue = valueOf(b);
    const aMissing = aValue === null || aValue === undefined
      || (typeof aValue === 'number' && !Number.isFinite(aValue));
    const bMissing = bValue === null || bValue === undefined
      || (typeof bValue === 'number' && !Number.isFinite(bValue));
    if (aMissing || bMissing) {
      if (aMissing && bMissing) return 0;
      return aMissing ? 1 : -1;
    }
    const delta = typeof aValue === 'string'
      ? aValue.localeCompare(String(bValue), undefined, { sensitivity: 'base' })
      : aValue - bValue;
    return delta * direction;
  });
}

function renderStatsHead(columns, schema, activities = []) {
  if (!els.statsHead) return;
  els.statsHead.innerHTML = `<tr>${columns.map((key) => {
    const [label, defaultSub = ''] = STAT_LABELS[key] || [key];
    let sub = defaultSub;
    if (key === 'cadence') {
      const units = new Set(activities.map((activity) => (
        activity.sport === 'swimming' || isRunLike(activity.sport) ? 'spm' : 'rpm'
      )));
      if (!units.size) {
        sub = schema === 'run' ? '[spm]' : (schema === 'bike' ? '[rpm]' : '[rpm / spm]');
      } else if (units.size === 1) {
        sub = `[${[...units][0]}]`;
      } else {
        sub = '[rpm / spm]';
      }
    }
    if (key === 'paceSpeed') {
      const units = [];
      if (activities.some((activity) => (
        activity.sport !== 'swimming' && !isRunLike(activity.sport)
      ))) units.push('km/h');
      if (activities.some((activity) => isRunLike(activity.sport))) units.push('/km');
      if (activities.some((activity) => activity.sport === 'swimming')) units.push('/100 m');
      sub = `[${units.join(' · ') || 'speed / pace'}]`;
    }
    const active = state.sortKey === key;
    const ariaSort = active
      ? (state.sortDir === 'asc' ? 'ascending' : 'descending')
      : 'none';
    const indicator = active
      ? (state.sortDir === 'asc' ? '↑' : '↓')
      : '↕';
    const subHtml = sub ? ` <span class="th-sub">${escapeHtml(sub)}</span>` : '';
    return `<th aria-sort="${ariaSort}">
      <button type="button" class="sort-btn${active ? ' is-sorted' : ''}"
        data-sort-key="${key}" title="Sort by ${escapeHtml(label)}">
        <span class="sort-label">${escapeHtml(label)}<span class="sort-indicator"
          aria-hidden="true">${indicator}</span></span>${subHtml}
      </button>
    </th>`;
  }).join('')}</tr>`;
}

function getCompareActivities() {
  return [...state.compareSelection]
    .map((id) => state.activities.find((activity) => activity.id === id))
    .filter(Boolean);
}

function isRunFocusActivity(activity) {
  return isRunLike(activity.sport) && !/walk|hike/i.test(activity.sport || '');
}

function isGenericFocusActivity(activity) {
  return !isBikeActivity(activity)
    && activity.sport !== 'swimming'
    && !/run/i.test(activity.sport || '')
    && !isMultisportActivity(activity);
}

function compareMode(selected) {
  if (selected.length >= 1 && selected.length <= 4
    && selected.every((activity) => isMultisportActivity(activity))) {
    return 'multisport';
  }
  if (selected.length >= 1 && selected.length <= 4
    && selected.every((activity) => isRunFocusActivity(activity))) {
    return 'runs';
  }
  if (selected.length >= 1 && selected.length <= 4
    && selected.every((activity) => activity.sport === 'swimming')) {
    return 'swims';
  }
  if (selected.length >= 1 && selected.length <= 4
    && selected.every((activity) => isBikeActivity(activity))) {
    return 'bikes';
  }
  if (selected.length >= 1 && selected.length <= 4
    && selected.every((activity) => isGenericFocusActivity(activity))) {
    return 'activities';
  }
  return null;
}

function syncCompareButton() {
  const selected = getCompareActivities();
  const mode = compareMode(selected);
  if (els.compareSelected) {
    els.compareSelected.disabled = !mode;
    if (selected.length === 1 && mode) {
      els.compareSelected.textContent = 'View selected';
    } else if (mode === 'runs') {
      els.compareSelected.textContent = `Compare ${selected.length} runs`;
    } else if (mode === 'swims') {
      els.compareSelected.textContent = `Compare ${selected.length} swims`;
    } else if (mode === 'bikes') {
      els.compareSelected.textContent = `Compare ${selected.length} bikes`;
    } else if (mode === 'activities') {
      els.compareSelected.textContent = `Compare ${selected.length} activities`;
    } else if (mode === 'multisport') {
      els.compareSelected.textContent = `Compare ${selected.length} multisport`;
    } else {
      els.compareSelected.textContent = 'Compare selected';
    }
  }
  if (els.compareSelection) {
    els.compareSelection.textContent = selected.length
      ? `${selected.length} selected · 1–4 activities`
      : 'Select 1–4 activities';
  }
  if (els.compareFab) {
    els.compareFab.hidden = !mode || selected.length === 0;
    if (els.compareFabLabel) {
      els.compareFabLabel.textContent = els.compareSelected?.textContent || 'Compare selected';
    }
    els.compareFab.setAttribute(
      'aria-label',
      els.compareFabLabel?.textContent || 'Compare selected',
    );
  }
  if (els.clearCompare) {
    els.clearCompare.disabled = selected.length === 0;
  }
  const showStroke = mode === 'swims';
  if (els.compareStrokeWrap) els.compareStrokeWrap.hidden = !showStroke;
  if (els.compareStroke) els.compareStroke.hidden = !showStroke;
}

function openSelectedCompare() {
  const selected = getCompareActivities();
  const mode = compareMode(selected);
  if (mode === 'runs') {
    openRunCompare();
  } else if (mode === 'swims') {
    openSwimCompare();
  } else if (mode === 'bikes') {
    openBikeCompare();
  } else if (mode === 'activities') {
    openActivityCompare();
  } else if (mode === 'multisport') {
    openMultisportCompare();
  } else {
    toast('Select 1–4 activities', 'warn');
  }
}

function updateStats() {
  if (!state.activities.length) {
    updateBaselineSelect();
    els.statsSection.hidden = true;
    if (els.statsHead) els.statsHead.innerHTML = '';
    els.statsBody.innerHTML = '';
    renderVo2maxTrend();
    return;
  }
  updateBaselineSelect();
  els.statsSection.hidden = false;

  const baseline = state.activities.find((activity) => activity.id === state.baselineId)
    || state.activities[0];
  const base = baseline.stats || {};
  const baseSwim = baseline.sport === 'swimming' ? buildSwimSummary(baseline) : null;

  const pair = (a, b) => {
    if (!Number.isFinite(a) && !Number.isFinite(b)) return '—';
    return `${Number.isFinite(a) ? Math.round(a) : '—'} <em>/</em> `
      + `${Number.isFinite(b) ? Math.round(b) : '—'}`;
  };
  const triple = (a, b, c) => {
    if (![a, b, c].some((value) => Number.isFinite(value))) return '—';
    return [a, b, c].map((value) => (Number.isFinite(value) ? Math.round(value) : '—'))
      .join(' <em>/</em> ');
  };
  const count = (value) => (
    Number.isFinite(value) ? Math.round(value).toLocaleString() : '—'
  );
  const decimal = (value) => (Number.isFinite(value) ? value.toFixed(1) : '—');
  const paceSpeedValue = (speed, sport) => {
    if (!Number.isFinite(speed) || speed <= 0.1) return '—';
    return isRunLike(sport) ? fmtPaceValue(speed) : fmtSpeedValue(speed);
  };

  const filtered = filteredActivities();
  const filteredIds = new Set(filtered.map((activity) => activity.id));
  for (const id of [...state.compareSelection]) {
    if (!filteredIds.has(id)) state.compareSelection.delete(id);
  }
  const compareLimit = state.compareSelection.size >= 4;
  const query = state.filter.trim();
  const schemaActivities = filtered.length ? filtered : state.activities;
  const schema = statsSchema(schemaActivities);
  const columns = statsColumns(schema, schemaActivities);
  if (!columns.includes(state.sortKey)) {
    state.sortKey = 'date';
    state.sortDir = 'desc';
  }
  renderStatsHead(columns, schema, schemaActivities);

  els.filterCount.textContent = `${filtered.length} of ${state.activities.length}`;
  syncCompareButton();

  if (!filtered.length) {
    const filterParts = [];
    if (state.sportFilter) {
      const label = els.sportFilter?.selectedOptions?.[0]?.textContent
        || state.sportFilter;
      filterParts.push(`type “${label}”`);
    }
    if (state.distanceMin !== null || state.distanceMax !== null) {
      filterParts.push('the distance filter');
    }
    if (state.powerMin !== null || state.powerMax !== null) {
      filterParts.push('the power filter');
    }
    let message;
    if (query && filterParts.length) {
      message = `No activities match “${escapeHtml(query)}” with `
        + `${filterParts.join(' and ')}.`;
    } else if (query) {
      message = `No activities match “${escapeHtml(query)}”.`;
    } else {
      message = `No activities match ${filterParts.join(' and ')}.`;
    }
    els.statsBody.innerHTML = `<tr class="no-matches"><td colspan="${columns.length}">`
      + `${message}</td></tr>`;
    renderVo2maxTrend();
    return;
  }

  const baseDistance = baseline.sport === 'swimming'
    ? (baseSwim?.distance ?? base.distance)
    : base.distance;
  const baseCadence = displayCadence(base.avgCadence, baseline.sport);
  const rows = sortedActivities(filtered);

  els.statsBody.innerHTML = rows.map((activity) => {
    const stats = activity.stats || {};
    const swim = activity.sport === 'swimming' ? buildSwimSummary(activity) : null;
    const isBaseline = activity.id === baseline.id;
    const hidden = !state.visible.has(activity.id);
    const distance = activity.sport === 'swimming'
      ? (swim?.distance ?? stats.distance)
      : stats.distance;
    const comparable = isRunLike(activity.sport)
      || activity.sport === 'swimming'
      || isBikeActivity(activity)
      || isGenericFocusActivity(activity)
      || isMultisportActivity(activity);
    const compareChecked = state.compareSelection.has(activity.id);
    const compareControl = comparable
      ? `<input type="checkbox" class="row-compare" data-compare-id="${activity.id}"
          ${compareChecked ? 'checked' : ''}${!compareChecked && compareLimit ? ' disabled' : ''}
          aria-label="Compare ${escapeHtml(activity.name)}">`
      : '<span class="row-compare-spacer" aria-hidden="true"></span>';

    const cells = columns.map((key) => {
      switch (key) {
        case 'activity':
          return `<td class="stat-activity">
            <span class="stat-line">
              ${compareControl}
              <button class="row-visibility" type="button" data-action="visibility"
                aria-pressed="${!hidden}" title="${hidden ? 'Show' : 'Hide'} ${escapeHtml(activity.name)}">
                ${eyeSvg(!hidden)}
              </button>
              ${lineSvg(activity)}
              <span class="stat-name" title="${escapeHtml(activity.name)}">${escapeHtml(activity.name)}</span>
              ${activity.sourceName && !String(activity.sourceKey || '').startsWith('demo-')
                ? '<button class="row-edit" type="button" data-action="edit"'
                  + ' aria-label="Edit ' + escapeHtml(activity.name) + ' override"'
                  + ' title="Edit ' + escapeHtml(activity.name) + ' override">'
                  + pencilSvg() + '</button>'
                : ''}
              <button class="row-remove" type="button" data-action="remove"
                aria-label="Remove ${escapeHtml(activity.name)}"
                title="Remove ${escapeHtml(activity.name)}">×</button>
            </span>
            <span class="stat-sport">${escapeHtml(activityTypeLabel(activity))}
              ${isBaseline ? '<span class="baseline-tag">baseline</span>' : ''}
              ${activityOverride(activity)
                ? '<span class="override-tag" title="VO2max or distance override">override</span>'
                : ''}
              ${hidden ? '<span class="hidden-tag">hidden</span>' : ''}
            </span>
          </td>`;
        case 'date':
          return `<td>${escapeHtml(fmtDate(activity.date))}</td>`;
        case 'time':
          return `<td>${escapeHtml(fmtDuration(stats.duration))}${deltaCell(stats.duration, base.duration, isBaseline)}</td>`;
        case 'distance':
          return `<td>${escapeHtml(fmtDistanceValue(distance))}${deltaCell(distance, baseDistance, isBaseline)}</td>`;
        case 'hr':
          return `<td>${pair(stats.avgHr, stats.maxHr)}${deltaCell(stats.avgHr, base.avgHr, isBaseline)}</td>`;
        case 'power':
          return `<td>${triple(stats.avgPower, stats.normalizedPower, stats.maxPower)}${deltaCell(stats.avgPower, base.avgPower, isBaseline)}</td>`;
        case 'speed':
        case 'pace':
          return `<td>${escapeHtml(paceSpeedValue(stats.avgSpeed, activity.sport))}${deltaCell(stats.avgSpeed, base.avgSpeed, isBaseline)}</td>`;
        case 'paceSpeed': {
          if (activity.sport === 'swimming' && swim) {
            return `<td>${escapeHtml(fmtSwimPace(swim.avgPace))}${deltaCell(swim.avgPace, baseSwim?.avgPace, isBaseline)}</td>`;
          }
          return `<td>${escapeHtml(paceSpeedValue(stats.avgSpeed, activity.sport))}${deltaCell(stats.avgSpeed, base.avgSpeed, isBaseline)}</td>`;
        }
        case 'vo2max':
          return `<td>${decimal(vo2maxDisplayValue(activity))}</td>`;
        case 'elevation':
          return `<td>${escapeHtml(fmtElevationValue(stats.elevationGain))}${deltaCell(stats.elevationGain, base.elevationGain, isBaseline)}</td>`;
        case 'cadence': {
          const cadence = displayCadence(stats.avgCadence, activity.sport);
          return `<td>${count(cadence)}${deltaCell(cadence, baseCadence, isBaseline)}</td>`;
        }
        case 'calories':
          return `<td>${count(stats.calories)}${deltaCell(stats.calories, base.calories, isBaseline)}</td>`;
        case 'swimPace':
          return `<td>${escapeHtml(fmtSwimPace(swim?.avgPace))}${deltaCell(swim?.avgPace, baseSwim?.avgPace, isBaseline)}</td>`;
        case 'strokes':
          return `<td>${count(swim?.totalStrokes)}${deltaCell(swim?.totalStrokes, baseSwim?.totalStrokes, isBaseline)}</td>`;
        case 'swolf':
          return `<td>${count(swim?.swolf)}${deltaCell(swim?.swolf, baseSwim?.swolf, isBaseline)}</td>`;
        case 'strokeLength':
          return `<td>${decimal(swim?.avgStrokePerLength)}${deltaCell(swim?.avgStrokePerLength, baseSwim?.avgStrokePerLength, isBaseline)}</td>`;
        default:
          return '<td>—</td>';
      }
    });

    const rowClasses = [
      isBaseline ? 'is-baseline' : '',
      hidden ? 'is-hidden' : '',
      comparable ? 'is-comparable' : '',
    ].filter(Boolean).join(' ');
    return `<tr class="${rowClasses}" data-id="${activity.id}">${cells.join('')}</tr>`;
  }).join('');
  syncCompareButton();
  renderVo2maxTrend();
}

function chartVisibleIds() {
  if (!hasActiveFilters()) return state.visible;
  const matching = new Set(filteredActivities().map((activity) => activity.id));
  return new Set([...state.visible].filter((id) => matching.has(id)));
}

function updateChartSubtitle(visibleCount) {
  if (!els.chartSubtitle) return;
  const smoothing = state.options.smoothing
    ? `${state.options.smoothing} s smoothing`
    : 'Raw';
  if (hasActiveFilters()) {
    const noun = visibleCount === 1 ? 'activity' : 'activities';
    els.chartSubtitle.textContent = `${smoothing} · showing ${visibleCount} matching `
      + `${noun}. Hover for values.`;
  } else {
    els.chartSubtitle.textContent = `${smoothing} · all activities share the x-axis. `
      + 'Hover for values.';
  }
}

function syncSpeedMetricLabel() {
  if (!els.metricToggles) return;
  const input = els.metricToggles.querySelector('input[data-metric="speed"]');
  if (!input) return;
  const spans = input.closest('.metric-toggle')?.querySelectorAll('span');
  if (spans?.[0]) spans[0].textContent = chart.paceMode ? 'Pace' : 'Speed';
  if (spans?.[1]) {
    spans[1].textContent = chart.speedUnit
      || (chart.paceMode ? '/km' : 'km/h');
  }
}

function syncCadenceMetricLabel() {
  if (!els.metricToggles) return;
  const input = els.metricToggles.querySelector('input[data-metric="cadence"]');
  if (!input) return;
  const spans = input.closest('.metric-toggle')?.querySelectorAll('span');
  if (spans?.[1]) spans[1].textContent = chart.cadenceUnit;
}

function applyChartVisibility({ resetView = false } = {}) {
  if (resetView) chart.resetView();
  const visible = chartVisibleIds();
  chart.setVisible(visible);
  syncSpeedMetricLabel();
  syncCadenceMetricLabel();
  updateChartSubtitle(visible.size);
}

function updateVisibilityToggle() {
  if (!els.hideAll) return;
  const total = state.activities.length;
  const allHidden = total > 0 && state.activities.every(
    (activity) => !state.visible.has(activity.id),
  );
  els.hideAll.disabled = total === 0 || state.busy;
  els.hideAll.textContent = allHidden ? 'Show all' : 'Hide all';
}

function updateSwim() {
  if (!els.swimSection) return;
  const visibleIds = chartVisibleIds();
  const stroke = els.swimStroke.value;
  const rows = state.activities
    .filter((activity) => visibleIds.has(activity.id) && isSwimActivity(activity))
    .map((activity) => ({
      activity,
      groups: buildSwimGroups(activity, stroke),
    }))
    .filter((row) => row.groups.length)
    .sort((a, b) => (
      (Date.parse(b.activity.date) || 0) - (Date.parse(a.activity.date) || 0)
    ));

  if (!rows.length) {
    els.swimSection.hidden = true;
    els.swimHead.innerHTML = '';
    els.swimBody.innerHTML = '';
    els.swimA.innerHTML = '';
    els.swimB.innerHTML = '';
    els.swimCompare.disabled = true;
    return;
  }

  const distances = [...new Set(rows.flatMap(
    (row) => row.groups.map((group) => group.distance),
  ))].sort((a, b) => a - b);

  els.swimSection.hidden = false;
  els.swimHead.innerHTML = `<tr><th>Swim</th>${distances
    .map((distance) => `<th>${distance} m</th>`).join('')}</tr>`;
  els.swimBody.innerHTML = rows.map(({ activity, groups }) => {
    const byDistance = new Map(groups.map((group) => [group.distance, group]));
    const cells = distances.map((distance) => {
      const group = byDistance.get(distance);
      if (!group) return '<td class="swim-na">—</td>';
      const hr = Number.isFinite(group.avgHr) ? Math.round(group.avgHr) : '—';
      return `<td title="Avg HR ${hr} bpm · ${group.count} reps">
        <span class="swim-cell">
          <strong>${group.count}×</strong>
          <span>best ${fmtSwimPace(group.best)}</span>
          <span>med ${fmtSwimPace(group.median)}</span>
        </span>
      </td>`;
    }).join('');
    const pool = Number.isFinite(activity.poolLength)
      ? ` · ${activity.poolLength} m pool`
      : '';
    return `<tr>
      <td class="swim-activity">
        <span class="stat-line">${lineSvg(activity)}<span class="stat-name"
          title="${escapeHtml(activity.name)}">${escapeHtml(activity.name)}</span></span>
        <span class="stat-sport">${escapeHtml(fmtDate(activity.date))}${pool}</span>
      </td>
      ${cells}
    </tr>`;
  }).join('');

  const options = rows.map(({ activity }) => (
    `<option value="${activity.id}">${escapeHtml(activity.name)} · ${escapeHtml(fmtDate(activity.date))}</option>`
  )).join('');
  const previousA = els.swimA.value;
  const previousB = els.swimB.value;
  els.swimA.innerHTML = options;
  els.swimB.innerHTML = options;
  const ids = new Set(rows.map((row) => row.activity.id));
  const defaultA = rows[0].activity.id;
  const defaultB = rows[1]?.activity.id || defaultA;
  els.swimA.value = ids.has(previousA) ? previousA : defaultA;
  els.swimB.value = ids.has(previousB) && previousB !== els.swimA.value
    ? previousB
    : defaultB;
  if (els.swimB.value === els.swimA.value && rows.length > 1) {
    els.swimB.value = rows.find(
      (row) => row.activity.id !== els.swimA.value,
    ).activity.id;
  }
  syncSwimCompareButton();
}

function updateRun() {
  if (!els.runSection) return;
  const visibleIds = chartVisibleIds();
  const rows = state.activities
    .filter((activity) => visibleIds.has(activity.id) && isRunLike(activity.sport))
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));

  const rowIds = new Set(rows.map((activity) => activity.id));
  for (const id of [...state.runSelection]) {
    if (!rowIds.has(id)) state.runSelection.delete(id);
  }

  if (!rows.length) {
    els.runSection.hidden = true;
    els.runHead.innerHTML = '';
    els.runBody.innerHTML = '';
    syncRunCompareButton();
    return;
  }

  const atLimit = state.runSelection.size >= 4;
  els.runSection.hidden = false;
  els.runHead.innerHTML = `<tr><th class="run-check-head">Compare</th>
    <th>Run</th><th>Distance</th><th>Time</th><th>Pace</th>
    <th>Avg HR</th><th>Elev. gain</th></tr>`;
  els.runBody.innerHTML = rows.map((activity) => {
    const stats = activity.stats || {};
    const selected = state.runSelection.has(activity.id);
    const disabled = !selected && atLimit ? ' disabled' : '';
    return `<tr>
      <td class="run-check"><input type="checkbox" data-run-id="${activity.id}"
        ${selected ? 'checked' : ''}${disabled}
        aria-label="Compare ${escapeHtml(activity.name)}"></td>
      <td class="swim-activity">
        <span class="stat-line">${lineSvg(activity)}<span class="stat-name"
          title="${escapeHtml(activity.name)}">${escapeHtml(activity.name)}</span></span>
        <span class="stat-sport">${escapeHtml(activityTypeLabel(activity))} ·
          ${escapeHtml(fmtDate(activity.date))}</span>
      </td>
      <td>${escapeHtml(fmtDistance(stats.distance))}</td>
      <td>${escapeHtml(fmtDuration(stats.duration))}</td>
      <td>${escapeHtml(fmtPaceOrSpeed(stats.avgSpeed, activity.sport))}</td>
      <td>${Number.isFinite(stats.avgHr) ? Math.round(stats.avgHr) : '—'}</td>
      <td>${escapeHtml(fmtElevation(stats.elevationGain))}</td>
    </tr>`;
  }).join('');
  syncRunCompareButton();
}

function syncRunCompareButton() {
  const count = state.runSelection.size;
  if (els.runCompare) {
    els.runCompare.disabled = count < 2 || count > 4;
    els.runCompare.textContent = count
      ? `Compare ${count} selected`
      : 'Compare selected';
  }
  if (els.runSelection) {
    els.runSelection.textContent = count
      ? `${count} of 4 selected`
      : 'Select 2–4 runs in the list';
  }
}

let runCompareState = null;

async function renderRunCompareWindow() {
  const context = runCompareState;
  if (!context || context.win.closed) return;
  const selected = context.ids
    .map((id) => state.activities.find((activity) => activity.id === id))
    .filter(Boolean);
  if (!selected.length) return;

  let workoutData = { templates: [], attachments: {} };
  try {
    workoutData = await loadWorkoutData();
  } catch (error) {
    console.warn('Workout data unavailable:', error.message);
  }
  let athleteProfile = null;
  try {
    athleteProfile = await loadAthleteProfile();
  } catch (error) {
    console.warn('Athlete profile unavailable:', error.message);
  }
  let vo2maxSettings = null;
  try {
    const { settings } = await loadSettings();
    vo2maxSettings = vo2maxOptions(settings);
  } catch (error) {
    console.warn('VO2max settings unavailable:', error.message);
  }
  context.win.document.open();
  context.win.document.write(buildRunCompareHtml(selected, {
    dark: currentTheme() === 'dark',
    palette: activeFocusPalette(),
    templates: workoutData.templates,
    attachments: workoutData.attachments,
    athleteProfile,
    vo2maxSettings,
  }));
  context.win.document.close();
}

async function openRunCompare() {
  let selected = getCompareActivities();
  if (compareMode(selected) !== 'runs') {
    toast('Choose 1–4 runs to compare', 'warn');
    return;
  }
  selected = await ensureFocusActivities(selected);
  if (!selected) return;

  const win = window.open('', '_blank', 'width=1500,height=950');
  if (!win) {
    toast('Allow pop-ups to open the run comparison window', 'error');
    return;
  }
  runCompareState = { ids: selected.map((activity) => activity.id), win };
  win.document.write(
    '<!doctype html><title>Run comparison</title>'
    + '<p style="font-family: sans-serif; padding: 24px">Loading workouts…</p>',
  );
  win.document.close();
  await renderRunCompareWindow();
  win.focus();
}

function syncSwimCompareButton() {
  if (!els.swimCompare) return;
  const first = els.swimA.value;
  const second = els.swimB.value;
  els.swimCompare.disabled = !(
    els.swimA.options.length >= 2 && first && second && first !== second
  );
}

let bikeCompareState = null;

async function renderBikeCompareWindow() {
  const context = bikeCompareState;
  if (!context || context.win.closed) return;
  const selected = context.ids
    .map((id) => state.activities.find((activity) => activity.id === id))
    .filter(Boolean);
  if (!selected.length) return;

  let workoutData = { templates: [], attachments: {} };
  try {
    workoutData = await loadWorkoutData();
  } catch (error) {
    console.warn('Workout templates unavailable', error);
  }
  const athleteProfile = await loadAthleteProfile().catch(() => null);
  const cyclingVo2max = new Map();
  for (const activity of selected) {
    const options = {
      weightKg: athleteProfile?.weightKg,
      restingHr: athleteProfile?.restingHr,
      maxHr: maxHrAt(athleteProfile, activity.date),
    };
    const estimate = estimateCyclingVo2max(activity, options);
    estimate.windows = cyclingVo2maxWindows(activity, options);
    cyclingVo2max.set(activity.id, estimate);
  }
  const win = context.win;
  win.document.open();
  win.document.write(buildBikeCompareHtml(selected, {
    dark: currentTheme() === 'dark',
    palette: activeFocusPalette(),
    templates: workoutData.templates,
    attachments: workoutData.attachments,
    cyclingVo2max,
  }));
  win.document.close();
  win.focus();
}

async function openBikeCompare() {
  let selected = getCompareActivities();
  if (compareMode(selected) !== 'bikes') {
    toast('Choose 1–4 bikes to compare', 'warn');
    return;
  }
  selected = await ensureFocusActivities(selected);
  if (!selected) return;

  const win = window.open('', '_blank', 'width=1500,height=950');
  if (!win) {
    toast('Allow pop-ups to open the bike comparison window', 'error');
    return;
  }
  bikeCompareState = { ids: selected.map((activity) => activity.id), win };
  win.document.write(
    '<!doctype html><title>Bike comparison</title>'
    + '<p style="font-family: sans-serif; padding: 24px">Loading workout templates…</p>',
  );
  win.document.close();
  await renderBikeCompareWindow();
}

let activityCompareState = null;

async function renderActivityCompareWindow() {
  const context = activityCompareState;
  if (!context || context.win.closed) return;
  const selected = context.ids
    .map((id) => state.activities.find((activity) => activity.id === id))
    .filter(Boolean);
  if (!selected.length) return;

  const win = context.win;
  win.document.open();
  win.document.write(buildActivityCompareHtml(selected, {
    dark: currentTheme() === 'dark',
    palette: activeFocusPalette(),
  }));
  win.document.close();
}

async function openActivityCompare() {
  let selected = getCompareActivities();
  if (compareMode(selected) !== 'activities') {
    toast('Choose 1–4 activities to compare', 'warn');
    return;
  }
  selected = await ensureFocusActivities(selected);
  if (!selected) return;

  const win = window.open('', '_blank', 'width=1500,height=950');
  if (!win) {
    toast('Allow pop-ups to open the activity window', 'error');
    return;
  }
  activityCompareState = { ids: selected.map((activity) => activity.id), win };
  win.document.write(
    '<!doctype html><title>Activity focus</title>'
    + '<p style="font-family: sans-serif; padding: 24px">Loading activity…</p>',
  );
  win.document.close();
  await renderActivityCompareWindow();
  win.focus();
}

let multisportCompareState = null;

async function renderMultisportCompareWindow() {
  const context = multisportCompareState;
  if (!context || context.win.closed) return;
  const selected = context.ids
    .map((id) => state.activities.find((activity) => activity.id === id))
    .filter(Boolean);
  if (!selected.length) return;

  context.win.document.open();
  context.win.document.write(buildMultisportFocusHtml(selected, {
    dark: currentTheme() === 'dark',
    athleteProfile: context.athleteProfile,
    vo2maxSettings: context.vo2maxSettings,
  }));
  context.win.document.close();
}

async function openMultisportCompare() {
  let selected = getCompareActivities();
  if (compareMode(selected) !== 'multisport') {
    toast('Choose 1–4 multisport activities', 'warn');
    return;
  }
  selected = await ensureFocusActivities(selected);
  if (!selected) return;
  const [athleteProfile, settingsData] = await Promise.all([
    loadAthleteProfile().catch(() => null),
    loadSettings().catch(() => ({ settings: null })),
  ]);
  const vo2maxSettings = settingsData?.settings
    ? vo2maxOptions(settingsData.settings) : null;

  const win = window.open('', '_blank', 'width=1500,height=950');
  if (!win) {
    toast('Allow pop-ups to open the multisport window', 'error');
    return;
  }
  multisportCompareState = {
    ids: selected.map((activity) => activity.id),
    win,
    athleteProfile,
    vo2maxSettings,
  };
  win.document.write(
    '<!doctype html><title>Multisport</title>'
    + '<p style="font-family: sans-serif; padding: 24px">Loading activity…</p>',
  );
  win.document.close();
  await renderMultisportCompareWindow();
  win.focus();
}

async function applyWorkoutTemplate(activityKey, slug, kind = 'bike') {
  try {
    await saveWorkoutAttachment(activityKey, slug);
    if (kind === 'run') await renderRunCompareWindow();
    else if (kind === 'swim') await renderSwimCompareWindow();
    else await renderBikeCompareWindow();
  } catch (error) {
    toast(error.message || 'Could not save workout template', 'error');
    if (kind === 'run') await renderRunCompareWindow();
    else if (kind === 'swim') await renderSwimCompareWindow();
    else await renderBikeCompareWindow();
  }
}

if (typeof window !== 'undefined') window.applyWorkoutTemplate = applyWorkoutTemplate;

let workoutsEditor = null;

function openWorkoutsEditor() {
  const modal = document.querySelector('#workouts-modal');
  if (!modal) return;
  modal.hidden = false;
  document.body.classList.add('is-workouts-open');
  if (!workoutsEditor) {
    workoutsEditor = initWorkoutEditor({ root: modal });
  } else {
    workoutsEditor.reload();
  }
}

function closeWorkoutsEditor() {
  const modal = document.querySelector('#workouts-modal');
  if (!modal) return;
  modal.hidden = true;
  document.body.classList.remove('is-workouts-open');
}

let settingsServer = false;

function settingsFields() {
  return {
    modal: document.querySelector('#settings-modal'),
    form: document.querySelector('#settings-form'),
    useElevation: document.querySelector('#settings-use-elevation'),
    positive: document.querySelector('#settings-positive'),
    negative: document.querySelector('#settings-negative'),
    factor: document.querySelector('#settings-factor'),
    status: document.querySelector('#settings-status'),
    note: document.querySelector('#settings-storage-note'),
  };
}

function setSettingsStatus(message, isError = false) {
  const { status } = settingsFields();
  if (!status) return;
  status.textContent = message || '';
  status.classList.toggle('is-error', Boolean(isError));
}

function fillSettingsForm(settings) {
  const fields = settingsFields();
  if (!fields.useElevation) return;
  fields.useElevation.checked = settings.vo2max.useElevationCorrection;
  fields.positive.value = settings.vo2max.positiveElevation;
  fields.negative.value = settings.vo2max.negativeElevation;
  fields.factor.value = settings.vo2max.correctionFactor;
}

async function openSettings() {
  const { modal, note } = settingsFields();
  if (!modal) return;
  const { settings, server } = await loadSettings();
  settingsServer = server;
  fillSettingsForm(settings);
  if (note) {
    note.textContent = server
      ? 'Saved in profile/settings.json on the local server.'
      : 'Saved in this browser.';
  }
  setSettingsStatus('');
  modal.hidden = false;
  document.body.classList.add('is-settings-open');
  document.querySelector('#settings-positive')?.focus();
}

function closeSettings() {
  const { modal } = settingsFields();
  if (!modal) return;
  modal.hidden = true;
  document.body.classList.remove('is-settings-open');
}

async function recalculateVo2max(settings) {
  const athleteProfile = await loadAthleteProfile().catch(() => null);
  const options = vo2maxOptions(settings);
  for (const activity of state.activities) {
    if (activity.sport !== 'running') continue;
    activity.stats = activity.stats || {};
    activity.stats.vo2max = activityVo2max(
      activity,
      maxHrAt(athleteProfile, activity.date),
      options,
    );
    if (activity.summary) activity.summary = buildActivitySummary(activity);
  }
  updateStats();
}

let editingActivity = null;

function activityEditorFields() {
  return {
    modal: document.querySelector('#activity-editor-modal'),
    form: document.querySelector('#activity-editor-form'),
    name: document.querySelector('#activity-editor-name'),
    vo2Row: document.querySelector('#activity-editor-vo2max-row'),
    vo2: document.querySelector('#activity-editor-vo2max'),
    vo2Note: document.querySelector('#activity-editor-vo2max-note'),
    distance: document.querySelector('#activity-editor-distance'),
    recorded: document.querySelector('#activity-editor-recorded'),
    clear: document.querySelector('#activity-editor-clear'),
    storageNote: document.querySelector('#activity-editor-storage-note'),
    status: document.querySelector('#activity-editor-status'),
  };
}

function setActivityEditorStatus(message, isError = false) {
  const { status } = activityEditorFields();
  if (!status) return;
  status.textContent = message || '';
  status.classList.toggle('is-error', Boolean(isError));
}

function editorKm(meters) {
  return (meters / 1000).toFixed(3).replace(/\.?0+$/, '');
}

function openActivityEditor(activity) {
  const fields = activityEditorFields();
  if (!fields.modal || !activity) return;
  editingActivity = activity;
  const stats = activity.stats || {};
  const recorded = Number.isFinite(activity.originalDistance)
    ? activity.originalDistance
    : stats.distance;
  const effective = Number.isFinite(stats.distance) ? stats.distance : recorded;
  const isVo2maxSport = activity.sport === 'running' || activity.sport === 'cycling';
  fields.name.textContent = `${activity.name} · ${activityTypeLabel(activity)} · ${fmtDate(activity.date)}`;
  fields.vo2Row.hidden = !isVo2maxSport;
  fields.vo2.checked = activity.vo2maxActive !== false;
  fields.vo2Note.textContent = isVo2maxSport
    ? 'The value stays in the table; unchecking keeps this activity out of the VO2max trend and averages.'
    : 'VO2max applies to running and cycling activities only. Only the distance can be overridden here.';
  fields.distance.value = Number.isFinite(effective)
    ? (effective / 1000).toFixed(3)
    : '';
  fields.recorded.textContent = Number.isFinite(recorded)
    ? `Recorded distance: ${editorKm(recorded)} km. Restore this value to remove a distance correction.`
    : 'No recorded distance.';
  fields.clear.hidden = !activityOverride(activity);
  if (fields.storageNote) {
    fields.storageNote.textContent = location.protocol === 'file:'
      ? 'Saved in this browser.'
      : 'Saved in data/activity-overrides.json on the local server.';
  }
  setActivityEditorStatus('');
  fields.modal.hidden = false;
  document.body.classList.add('is-activity-editor-open');
  fields.distance.focus();
  fields.distance.select();
}

function closeActivityEditor() {
  const { modal } = activityEditorFields();
  if (!modal) return;
  modal.hidden = true;
  document.body.classList.remove('is-activity-editor-open');
  editingActivity = null;
}

async function recalculateActivityVo2max(activity) {
  if (!activity || activity.sport !== 'running') return;
  const [athleteProfile, { settings }] = await Promise.all([
    loadAthleteProfile().catch(() => null),
    loadSettings(),
  ]);
  const value = activityVo2max(
    activity,
    maxHrAt(athleteProfile, activity.date),
    vo2maxOptions(settings),
  );
  if (Number.isFinite(value)) {
    activity.stats = activity.stats || {};
    activity.stats.vo2max = value;
  }
}

async function persistActivityEditorEntries(activity, entries, message) {
  try {
    await persistActivityOverrides(entries);
    clearActivityOverride(activity);
    applyActivityOverride(activity);
    await recalculateActivityVo2max(activity);
    if (activity.summary) activity.summary.stats = { ...activity.stats };
    closeActivityEditor();
    refresh({ resetChart: true });
    toast(`${message} Reopen focus windows to apply.`);
  } catch (error) {
    const apiMissing = /404/.test(error.message);
    setActivityEditorStatus(
      apiMissing
        ? 'Saving overrides needs the local GPXstack server (run.sh).'
        : error.message,
      true,
    );
  }
}

async function saveActivityEditor(event) {
  event.preventDefault();
  const activity = editingActivity;
  const fields = activityEditorFields();
  if (!activity) return;
  const distanceKm = Number(fields.distance.value);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 1000) {
    setActivityEditorStatus('Distance must be between 0 and 1000 km.', true);
    return;
  }
  if (!activity.sourceName) {
    setActivityEditorStatus('This activity has no file name to key an override by.', true);
    return;
  }
  const recorded = Number.isFinite(activity.originalDistance)
    ? activity.originalDistance
    : activity.stats?.distance;
  const distanceM = Math.round(distanceKm * 1000);
  const existing = activityOverride(activity) || {};
  const next = {};
  if (activity.sport === 'running' || activity.sport === 'cycling') {
    if (!fields.vo2.checked) next.vo2maxActive = false;
  } else if (existing.vo2maxActive === false) {
    next.vo2maxActive = false;
  }
  if (!Number.isFinite(recorded)
    || Math.abs(distanceM - Math.round(recorded)) > 1) {
    next.distanceM = distanceM;
  }
  const entries = { ...getActivityOverrides() };
  if (Object.keys(next).length) entries[activity.sourceName] = next;
  else delete entries[activity.sourceName];
  await persistActivityEditorEntries(activity, entries, 'Activity override saved.');
}

async function clearActivityEditorOverride() {
  const activity = editingActivity;
  if (!activity || !activity.sourceName) return;
  const entries = { ...getActivityOverrides() };
  delete entries[activity.sourceName];
  await persistActivityEditorEntries(activity, entries, 'Activity override cleared.');
}

function applyLoadedOverride(activity, athleteProfile, settings) {
  const applied = applyActivityOverride(activity);
  if (!applied) return false;
  if (activity.sport === 'running' && activity.distanceOverrideM != null) {
    activity.stats.vo2max = activityVo2max(
      activity,
      maxHrAt(athleteProfile, activity.date),
      vo2maxOptions(settings),
    );
    if (activity.summary) activity.summary = buildActivitySummary(activity);
  }
  return true;
}

function applyCyclingSummaryVo2max(activity, athleteProfile) {
  if (!activity || activity.sport !== 'cycling') return;
  const stats = activity.stats;
  if (!stats) return;
  const session = activity.session || {};
  const power = Number.isFinite(stats.avgPower)
    ? stats.avgPower
    : (Number.isFinite(session.avgPower) ? session.avgPower : null);
  const hr = Number.isFinite(stats.avgHr)
    ? stats.avgHr
    : (Number.isFinite(session.avgHr) ? session.avgHr : null);
  const value = cyclingVo2maxFromAverages({
    power,
    hr,
    weightKg: athleteProfile?.weightKg,
    restingHr: athleteProfile?.restingHr,
    maxHr: maxHrAt(athleteProfile, activity.date),
  });
  if (Number.isFinite(value)) stats.cyclingVo2max = value;
  else delete stats.cyclingVo2max;
}

async function applyAllActivityOverrides() {
  await loadActivityOverrides();
  const [athleteProfile, { settings }] = await Promise.all([
    loadAthleteProfile().catch(() => null),
    loadSettings(),
  ]);
  const options = vo2maxOptions(settings);
  for (const activity of state.activities) {
    applyLoadedOverride(activity, athleteProfile, settings);
    if (activity.sport === 'running') {
      const value = activityVo2max(
        activity,
        maxHrAt(athleteProfile, activity.date),
        options,
      );
      if (Number.isFinite(value)) {
        activity.stats = activity.stats || {};
        activity.stats.vo2max = value;
      }
    } else if (activity.sport === 'cycling') {
      applyCyclingSummaryVo2max(activity, athleteProfile);
    }
    if (activity.summary && (activity.sport === 'running' || activity.sport === 'cycling')) {
      activity.summary = buildActivitySummary(activity);
    }
  }
}

async function syncSharedAthleteProfile(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return;
  saveLocalAthleteProfile(profile);
  await applyAllActivityOverrides();
  refresh({ resetChart: true });
  toast('Athlete profile synced; VO2max recalculated.', 'success');
}

window.addEventListener('message', (event) => {
  if (event?.data?.type !== 'gpxstack-athlete-profile') return;
  syncSharedAthleteProfile(event.data.profile).catch((error) => {
    console.warn('Could not sync athlete profile', error);
  });
});

async function saveSettings(event) {
  event.preventDefault();
  const fields = settingsFields();
  if (!fields.form) return;
  const positive = Number(fields.positive.value);
  const negative = Number(fields.negative.value);
  const factor = Number(fields.factor.value);
  if (!Number.isFinite(positive) || positive < -20 || positive > 20) {
    setSettingsStatus('Ascent correction must be between -20 and 20 m/m', true);
    return;
  }
  if (!Number.isFinite(negative) || negative < -20 || negative > 20) {
    setSettingsStatus('Descent correction must be between -20 and 20 m/m', true);
    return;
  }
  if (!Number.isFinite(factor) || factor < 0.5 || factor > 2) {
    setSettingsStatus('Display factor must be between 0.5 and 2', true);
    return;
  }
  const settings = normalizeSettings({
    vo2max: {
      useElevationCorrection: fields.useElevation.checked,
      positiveElevation: positive,
      negativeElevation: negative,
      correctionFactor: factor,
    },
  });
  try {
    const result = await persistSettings(settings, { server: settingsServer });
    settingsServer = result.server;
    if (fields.note) {
      fields.note.textContent = result.server
        ? 'Saved in profile/settings.json on the local server.'
        : 'Saved in this browser.';
    }
    await recalculateVo2max(result.settings);
    setSettingsStatus('Settings saved. Loaded runs recalculated; reopen focus windows to apply.');
  } catch (error) {
    setSettingsStatus(`Could not save settings: ${error.message}`, true);
  }
}

let swimCompareState = null;

async function renderSwimCompareWindow() {
  const context = swimCompareState;
  if (!context || context.win.closed) return;
  const selected = context.ids
    .map((id) => state.activities.find((activity) => activity.id === id))
    .filter(Boolean);
  if (!selected.length) return;

  let workoutData = { templates: [], attachments: {} };
  try {
    workoutData = await loadWorkoutData();
  } catch (error) {
    console.warn('Workout data unavailable:', error.message);
  }

  context.win.document.open();
  context.win.document.write(buildSwimFocusHtml(selected, {
    stroke: context.stroke,
    dark: currentTheme() === 'dark',
    palette: activeFocusPalette(),
    templates: workoutData.templates,
    attachments: workoutData.attachments,
  }));
  context.win.document.close();
}

async function openSwimCompare() {
  let selected = getCompareActivities();
  if (compareMode(selected) !== 'swims') {
    toast('Choose 1–4 swims to compare', 'warn');
    return;
  }
  selected = await ensureFocusActivities(selected);
  if (!selected) return;
  const stroke = els.compareStroke?.value || '0';

  const win = window.open('', '_blank', 'width=1500,height=950');
  if (!win) {
    toast('Allow pop-ups to open the swim comparison window', 'error');
    return;
  }
  swimCompareState = { ids: selected.map((activity) => activity.id), win, stroke };
  win.document.write(
    '<!doctype html><title>Swim comparison</title>'
    + '<p style="font-family: sans-serif; padding: 24px">Loading workouts…</p>',
  );
  win.document.close();
  await renderSwimCompareWindow();
  win.focus();
}

function buildRunCompareHtmlLegacy(first, second) {
  const dark = currentTheme() === 'dark';
  const palette = activePalette();
  const firstColor = first.color
    || palette[(first.colorIndex ?? 0) % palette.length].color;
  const secondColor = second.color
    || palette[(second.colorIndex ?? 0) % palette.length].color;
  const colors = dark ? {
    bg: '#0b0f14',
    panel: '#131a23',
    panel2: '#0f151d',
    border: '#222c38',
    text: '#e6edf3',
    muted: '#8b949e',
  } : {
    bg: '#f4f7fb',
    panel: '#ffffff',
    panel2: '#f1f5f9',
    border: '#e2e8f0',
    text: '#0f172a',
    muted: '#64748b',
  };

  const firstLaps = buildRunLaps(first);
  const secondLaps = buildRunLaps(second);
  const firstDuration = activityDuration(first) ?? first.stats?.duration ?? 0;
  const secondDuration = activityDuration(second) ?? second.stats?.duration ?? 0;
  const maxTime = Math.max(firstDuration, secondDuration);
  const sliderMax = Math.max(1, Math.round(maxTime));
  const firstRoute = buildRunRoute(first);
  const secondRoute = buildRunRoute(second);
  const hasMap = firstRoute.length > 1 && secondRoute.length > 1;
  const sourceLabel = (result) => (
    result.source === 'recorded' ? 'recorded laps' : '1 km splits'
  );

  const lapCells = (lap) => {
    if (!lap) return '<td class="muted">—</td>'.repeat(4);
    return `<td>${escapeHtml(fmtDistance(lap.distance))}</td>
      <td>${escapeHtml(fmtDuration(lap.timer))}</td>
      <td>${escapeHtml(fmtPaceOrSpeed(lap.distance / lap.timer, 'running'))}</td>
      <td>${Number.isFinite(lap.avgHr) ? Math.round(lap.avgHr) : '—'}</td>`;
  };
  const maxLaps = Math.max(firstLaps.laps.length, secondLaps.laps.length);
  const lapRows = Array.from({ length: maxLaps }, (_, index) => (
    `<tr><th scope="row" class="lap-num">${index + 1}</th>
      ${lapCells(firstLaps.laps[index])}
      ${lapCells(secondLaps.laps[index])}
    </tr>`
  )).join('');

  const athleteCard = (activity, duration, color, laps) => `
    <section class="athlete" style="--accent:${color}">
      <h2>${escapeHtml(activity.name)}</h2>
      <p class="meta">${escapeHtml(fmtDate(activity.date))} · ${escapeHtml(sourceLabel(laps))}</p>
      <dl>
        <div><dt>Distance</dt><dd>${escapeHtml(fmtDistance(activity.stats?.distance))}</dd></div>
        <div><dt>Time</dt><dd>${escapeHtml(fmtDuration(duration))}</dd></div>
        <div><dt>Pace</dt><dd>${escapeHtml(fmtPaceOrSpeed(activity.stats?.avgSpeed, 'running'))}</dd></div>
        <div><dt>Avg HR</dt><dd>${Number.isFinite(activity.stats?.avgHr)
          ? `${Math.round(activity.stats.avgHr)} bpm` : '—'}</dd></div>
        <div><dt>Elev. gain</dt><dd>${escapeHtml(fmtElevation(activity.stats?.elevationGain))}</dd></div>
        <div><dt>Device</dt><dd>${escapeHtml(deviceLabel(activity.fileId))}</dd></div>
      </dl>
    </section>`;

  const mapSection = hasMap ? `
    <section class="panel">
      <h2>Route playback</h2>
      <p class="sub">Real elapsed time; the longer run sets the slider. A shorter run stays at its finish.</p>
      <div id="run-map" class="run-map"></div>
      <div class="playback">
        <div class="playback-head"><strong id="playback-time">0:00</strong>
          <span class="muted">longest run ${escapeHtml(fmtDuration(maxTime))}</span></div>
        <input id="time-slider" type="range" min="0" max="${sliderMax}"
          step="1" value="0" aria-label="Real elapsed time">
        <div class="readouts">
          <span><i class="dot" style="background:${firstColor}"></i>A
            <b id="readout-a">0:00</b></span>
          <span><i class="dot" style="background:${secondColor}"></i>B
            <b id="readout-b">0:00</b></span>
        </div>
      </div>
    </section>` : `
    <section class="panel">
      <h2>Route playback</h2>
      <p class="muted">Both runs need GPS points to show the route map.</p>
    </section>`;

  const lapSection = `
    <section class="panel">
      <h2>Auto laps</h2>
      <p class="sub"><span class="dot" style="background:${firstColor}"></span>
        A: ${escapeHtml(sourceLabel(firstLaps))} ·
        <span class="dot" style="background:${secondColor}"></span>
        B: ${escapeHtml(sourceLabel(secondLaps))}</p>
      ${maxLaps ? `<div class="table-wrap"><table class="lap-table">
        <thead>
          <tr><th>Lap</th><th colspan="4">A · ${escapeHtml(first.name)}</th>
            <th colspan="4">B · ${escapeHtml(second.name)}</th></tr>
          <tr><th></th><th>Dist</th><th>Time</th><th>Pace</th><th>HR</th>
            <th>Dist</th><th>Time</th><th>Pace</th><th>HR</th></tr>
        </thead>
        <tbody>${lapRows}</tbody>
      </table></div>` : '<p class="muted">No lap data.</p>'}
    </section>`;

  const mapData = {
    a: { route: firstRoute, duration: firstDuration, color: firstColor },
    b: { route: secondRoute, duration: secondDuration, color: secondColor },
  };
  const tileUrl = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
  const tileAttribution = 'Tiles &copy; Esri &mdash; Sources: Esri, HERE, Garmin, USGS, Intermap, INCREMENT P, NRCan, Esri Japan, METI, Esri China (Hong Kong), Esri Korea, Esri (Thailand), NGCC, &copy; OpenStreetMap contributors, and the GIS User Community';
  const mapScript = hasMap ? `
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
(() => {
  const data = ${JSON.stringify(mapData)};
  const slider = document.getElementById('time-slider');
  const clock = (seconds) => {
    const total = Math.max(0, Math.round(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    return hours
      ? hours + ':' + String(minutes).padStart(2, '0') + ':' + String(secs).padStart(2, '0')
      : minutes + ':' + String(secs).padStart(2, '0');
  };
  const positionAt = (route, seconds) => {
    if (seconds <= route[0].t) return route[0];
    if (seconds >= route[route.length - 1].t) return route[route.length - 1];
    let low = 0;
    let high = route.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (route[middle].t < seconds) low = middle + 1;
      else high = middle;
    }
    const after = route[low];
    const before = route[low - 1];
    const span = after.t - before.t;
    const fraction = span > 0 ? (seconds - before.t) / span : 0;
    return {
      lat: before.lat + fraction * (after.lat - before.lat),
      lon: before.lon + fraction * (after.lon - before.lon),
    };
  };

  let markers = null;
  if (window.L) {
    const map = L.map('run-map', { scrollWheelZoom: true });
    L.tileLayer(${JSON.stringify(tileUrl)}, {
      maxZoom: 18,
      attribution: ${JSON.stringify(tileAttribution)},
    }).addTo(map);
    for (const key of ['a', 'b']) {
      L.polyline(data[key].route.map((point) => [point.lat, point.lon]), {
        color: data[key].color,
        weight: 4,
        opacity: 0.9,
      }).addTo(map);
    }
    const allPoints = data.a.route.concat(data.b.route)
      .map((point) => [point.lat, point.lon]);
    map.fitBounds(L.latLngBounds(allPoints), { padding: [24, 24] });
    const marker = (route, color) => L.circleMarker(
      [route[0].lat, route[0].lon],
      { radius: 8, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 },
    ).addTo(map);
    markers = {
      a: marker(data.a.route, data.a.color),
      b: marker(data.b.route, data.b.color),
    };
  } else {
    document.getElementById('run-map').innerHTML =
      '<p class="map-error">Map unavailable: Leaflet/Esri basemap could not load (internet required).</p>';
  }

  const update = () => {
    const seconds = Number(slider.value);
    document.getElementById('playback-time').textContent = clock(seconds);
    for (const key of ['a', 'b']) {
      const item = data[key];
      const at = Math.min(seconds, item.duration);
      document.getElementById('readout-' + key).textContent =
        clock(at) + (seconds >= item.duration ? ' · finished' : '');
      if (markers) {
        const point = positionAt(item.route, at);
        markers[key].setLatLng([point.lat, point.lon]);
      }
    }
    document.dispatchEvent(new CustomEvent('focus-playback', { detail: { seconds } }));
  };
  slider.addEventListener('input', update);
  update();
})();
</script>` : '';

  const title = `Run comparison — ${first.name} vs ${second.name}`;
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
${hasMap ? '<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">' : ''}
<style>
:root { color-scheme: ${dark ? 'dark' : 'light'}; }
* { box-sizing: border-box; }
body { margin:0; background:${colors.bg}; color:${colors.text};
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  line-height:1.45; }
.wrap { max-width:1480px; margin:0 auto; padding:32px 24px 48px; }
header { padding-bottom:18px; border-bottom:1px solid ${colors.border}; margin-bottom:22px; }
.eyebrow { margin:0; color:${colors.muted}; font-size:10px; font-weight:650;
  letter-spacing:.12em; text-transform:uppercase; }
h1 { margin:6px 0 4px; font-size:26px; letter-spacing:-.02em; }
h1 em { color:${colors.muted}; font-style:normal; font-weight:400; }
.sub { margin:0; color:${colors.muted}; font-size:12px; }
.athletes { display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-bottom:22px; }
.athlete { background:${colors.panel}; border:1px solid ${colors.border};
  border-top:3px solid var(--accent); border-radius:12px; padding:16px; }
.athlete h2 { margin:0 0 3px; font-size:16px; }
.athlete .meta { margin:0; color:${colors.muted}; font-size:11px; }
dl { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin:14px 0 0; }
dt { margin:0; color:${colors.muted}; font-size:9px; text-transform:uppercase;
  letter-spacing:.06em; }
dd { margin:2px 0 0; font-size:13px; font-weight:600; font-variant-numeric:tabular-nums; }
.panel { margin-top:18px; padding:16px; background:${colors.panel};
  border:1px solid ${colors.border}; border-radius:12px; }
.panel h2 { margin:0 0 8px; color:${colors.muted}; font-size:12px;
  text-transform:uppercase; letter-spacing:.07em; }
.muted { color:${colors.muted}; }
.run-map { height:360px; margin:12px 0; border-radius:10px; overflow:hidden;
  background:${colors.panel2}; border:1px solid ${colors.border}; }
.map-error { margin:0; padding:24px; color:${colors.muted}; font-size:12px; }
.playback { display:flex; flex-direction:column; gap:8px; }
.playback-head { display:flex; justify-content:space-between; gap:12px;
  font-size:13px; }
.playback input[type="range"] { width:100%; accent-color:${firstColor}; }
.readouts { display:flex; gap:20px; flex-wrap:wrap; color:${colors.muted};
  font-size:11px; }
.readouts b { color:${colors.text}; font-variant-numeric:tabular-nums; }
.dot { display:inline-block; width:8px; height:8px; border-radius:50%;
  margin-right:4px; vertical-align:1px; }
.table-wrap { overflow-x:auto; }
.lap-table { width:100%; min-width:760px; border-collapse:collapse;
  font-size:11px; font-variant-numeric:tabular-nums; }
.lap-table th, .lap-table td { padding:7px 8px; border-bottom:1px solid ${colors.border};
  text-align:right; white-space:nowrap; }
.lap-table th:first-child, .lap-table td:first-child { text-align:left; }
.lap-table thead th { color:${colors.muted}; font-size:9px; text-transform:uppercase;
  letter-spacing:.05em; }
.lap-table .lap-num { font-weight:600; }
footer { margin-top:22px; color:${colors.muted}; font-size:10px; }
@media (max-width:720px) {
  .wrap { padding:20px 14px; }
  .athletes { grid-template-columns:1fr; }
}
</style></head>
<body><div class="wrap">
<header><p class="eyebrow">GPXstack · Run comparison</p>
<h1>${escapeHtml(first.name)} <em>vs</em> ${escapeHtml(second.name)}</h1>
<p class="sub">Auto-laps · real elapsed-time route playback · longest run sets the slider</p></header>
<div class="athletes">
  ${athleteCard(first, firstDuration, firstColor, firstLaps)}
  ${athleteCard(second, secondDuration, secondColor, secondLaps)}
</div>
${mapSection}
${lapSection}
<footer>Generated by GPXstack${hasMap ? ' · map tiles © Esri' : ''}</footer>
</div>
${mapScript}
</body></html>`;
}

function updateEmptyState() {
  const hasActivities = state.activities.length > 0;
  els.emptyState.hidden = hasActivities;
  els.controlsSection.hidden = !hasActivities;
  els.stage.hidden = !hasActivities;
  els.clearBtn.disabled = !hasActivities;
  if (!hasActivities) {
    els.statsSection.hidden = true;
    resetFilters();
  }
}

function activityTotals(activity) {
  const stats = activity.stats ?? {};
  let distance = stats.distance;
  if (activity.sport === 'swimming') {
    const swim = buildSwimSummary(activity);
    distance = swim?.distance ?? activity.summary?.swimSummary?.distance ?? distance;
  }
  return {
    duration: Number.isFinite(stats.duration) ? stats.duration : null,
    distance: Number.isFinite(distance) ? distance : null,
    calories: Number.isFinite(stats.calories) ? stats.calories : null,
    elevation: Number.isFinite(stats.elevationGain) ? stats.elevationGain : null,
  };
}

const totalsSort = { key: 'type', dir: 'asc' };

function totalsSortValue(group, key) {
  if (key === 'type') return group.label;
  if (key === 'count') return group.count;
  return group.seen[key] ? group[key] : null;
}

function compareTotalsGroups(a, b) {
  const aValue = totalsSortValue(a, totalsSort.key);
  const bValue = totalsSortValue(b, totalsSort.key);
  const aMissing = aValue === null || aValue === undefined;
  const bMissing = bValue === null || bValue === undefined;
  if (aMissing || bMissing) {
    if (aMissing && bMissing) return a.label.localeCompare(b.label);
    return aMissing ? 1 : -1;
  }
  const delta = typeof aValue === 'string'
    ? aValue.localeCompare(String(bValue), undefined, { sensitivity: 'base' })
    : aValue - bValue;
  if (delta === 0) return a.label.localeCompare(b.label);
  return delta * (totalsSort.dir === 'asc' ? 1 : -1);
}

function renderTotalsHead() {
  if (!els.totalsColumns) return;
  for (const th of els.totalsColumns.querySelectorAll('th[data-totals-column]')) {
    const key = th.dataset.totalsColumn;
    const active = totalsSort.key === key;
    th.setAttribute('aria-sort', active
      ? (totalsSort.dir === 'asc' ? 'ascending' : 'descending')
      : 'none');
    const button = th.querySelector('[data-totals-sort]');
    if (!button) continue;
    button.classList.toggle('is-sorted', active);
    const indicator = button.querySelector('.sort-indicator');
    if (indicator) {
      indicator.textContent = active
        ? (totalsSort.dir === 'asc' ? '↑' : '↓')
        : '↕';
    }
  }
}

function renderTotals() {
  renderTotalsHead();
  const activities = state.activities;
  els.totalsSection.hidden = activities.length === 0;
  if (!activities.length) {
    els.totalsBody.innerHTML = '';
    els.totalsCount.textContent = '';
    els.totalActivities.textContent = '—';
    els.totalTime.textContent = '—';
    els.totalDistance.textContent = '—';
    els.totalCalories.textContent = '—';
    els.totalElevation.textContent = '—';
    return;
  }

  const groups = new Map();
  const grand = { duration: 0, distance: 0, calories: 0, elevation: 0 };
  const seen = { duration: false, distance: false, calories: false, elevation: false };
  let activityCount = 0;

  for (const activity of activities) {
    if (isGenericActivityType(activity)) continue;
    const type = activityTypeKey(activity);
    let group = groups.get(type);
    if (!group) {
      group = {
        label: activityTypeLabel(activity),
        count: 0,
        duration: 0,
        distance: 0,
        calories: 0,
        elevation: 0,
        seen: { duration: false, distance: false, calories: false, elevation: false },
      };
      groups.set(type, group);
    }
    group.count += 1;
    activityCount += 1;

    const row = activityTotals(activity);
    for (const key of ['duration', 'distance', 'calories', 'elevation']) {
      if (!Number.isFinite(row[key])) continue;
      group[key] += row[key];
      group.seen[key] = true;
      grand[key] += row[key];
      seen[key] = true;
    }
  }

  const rows = [...groups.values()].sort(compareTotalsGroups);
  els.totalsBody.innerHTML = rows.map((group) => `<tr>
    <td class="totals-type" title="${escapeHtml(group.label)}">${escapeHtml(group.label)}</td>
    <td>${group.count}</td>
    <td>${group.seen.duration ? fmtDuration(group.duration) : '—'}</td>
    <td>${group.seen.distance ? fmtDistanceValue(group.distance) : '—'}</td>
    <td>${group.seen.calories ? Math.round(group.calories) : '—'}</td>
    <td>${group.seen.elevation ? fmtElevationValue(group.elevation) : '—'}</td>
  </tr>`).join('');

  const typeLabel = rows.length === 1 ? 'type' : 'types';
  const activityLabel = activityCount === 1 ? 'activity' : 'activities';
  els.totalsCount.textContent = `${rows.length} ${typeLabel} · `
    + `${activityCount} ${activityLabel}`;
  els.totalActivities.textContent = activityCount;
  els.totalTime.textContent = seen.duration ? fmtDuration(grand.duration) : '—';
  els.totalDistance.textContent = seen.distance ? fmtDistanceValue(grand.distance) : '—';
  els.totalCalories.textContent = seen.calories
    ? Math.round(grand.calories)
    : '—';
  els.totalElevation.textContent = seen.elevation
    ? fmtElevationValue(grand.elevation)
    : '—';
}

function refresh({ resetChart = false } = {}) {
  updateSportFilterOptions();
  updateMetricAvailability();
  updateStats();
  renderTotals();
  updateEmptyState();

  if (resetChart) {
    chart.setActivities(state.activities);
    chart.setOptions({
      xMode: state.options.xMode,
      smoothing: state.options.smoothing,
      metrics: state.options.metrics,
    });
    requestAnimationFrame(() => chart.resize());
  }
  applyChartVisibility();
  updateSwim();
  updateRun();
  updateVisibilityToggle();
  setComparisonButtons();
}

function addActivities(activities, { visible = true } = {}) {
  if (!activities.length) return;
  assignColors(activities);
  for (const activity of activities) {
    state.activities.push(activity);
    if (visible) state.visible.add(activity.id);
  }
  if (!state.baselineId) state.baselineId = activities[0].id;
  refresh({ resetChart: true });
  tryApplyPendingComparison();
}

function removeActivity(id) {
  state.activities = state.activities.filter((activity) => activity.id !== id);
  state.visible.delete(id);
  rawActivityFiles.delete(id);
  if (state.baselineId === id) {
    state.baselineId = state.activities.length ? state.activities[0].id : null;
  }
  refresh({ resetChart: true });
}

function toggleVisibility(id) {
  if (state.visible.has(id)) {
    state.visible.delete(id);
    updateMetricAvailability();
    updateStats();
    applyChartVisibility();
    updateSwim();
    updateRun();
    updateVisibilityToggle();
    return;
  }

  const activity = state.activities.find((item) => item.id === id);
  const reveal = () => {
    state.visible.add(id);
    updateMetricAvailability();
    updateStats();
    applyChartVisibility();
    updateSwim();
    updateRun();
    updateVisibilityToggle();
  };
  if (activity && !activity.detailLoaded) {
    ensureFocusActivities([activity]).then((loaded) => {
      if (loaded) reveal();
    });
    return;
  }
  reveal();
}

function clearAll() {
  if (!state.activities.length) return;
  state.activities = [];
  state.visible.clear();
  state.baselineId = null;
  pendingComparison = null;
  rawActivityFiles.clear();
  resetFilters();
  refresh({ resetChart: true });
  toast('All activities cleared', 'info');
}

function isSupportedFile(file) {
  return /\.(fit|tcx|gpx|zip)$/i.test(file.name);
}

function setProgress(text) {
  els.progress.textContent = text || '';
  document.body.classList.toggle('is-busy', Boolean(text));
}

let toastTimer = null;

function toast(message, kind = 'info') {
  els.toast.textContent = message;
  els.toast.className = `toast is-${kind}`;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 6000);
}

async function readIndexMetadata(fileList) {
  const indexFile = fileList.find((file) => file.name.toLowerCase() === 'index.json');
  if (indexFile) {
    try {
      return activityMetadataFromIndex(await indexFile.text());
    } catch (error) {
      console.warn('Could not read index.json metadata', error);
    }
  }
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return {};
  try {
    const response = await fetch(
      new URL('data/activities/index.json', document.baseURI),
      { cache: 'no-store' },
    );
    if (!response.ok) return {};
    return activityMetadataFromIndex(await response.text());
  } catch {
    return {};
  }
}

function applyIndexNamesToActivities(metadata) {
  let changed = 0;
  for (const activity of state.activities) {
    const meta = metadata[activity.sourceName] || metadata[activity.sourceKey] || null;
    if (!meta?.name || activity.name === meta.name) continue;
    activity.name = meta.name;
    if (activity.summary) activity.summary.name = meta.name;
    changed += 1;
  }
  return changed;
}

async function handleFiles(fileList) {
  if (state.busy) {
    toast('Still loading files…', 'warn');
    return;
  }
  const allFiles = [...fileList];
  const files = allFiles.filter(isSupportedFile);
  const metadata = await readIndexMetadata(allFiles);
  if (!files.length) {
    if (Object.keys(metadata).length) {
      const changed = applyIndexNamesToActivities(metadata);
      if (changed) {
        refresh({ resetChart: true });
        toast(`Updated ${changed} activity name${changed === 1 ? '' : 's'} from index.json.`, 'success');
      } else {
        toast('index.json loaded; no matching activities are open.', 'info');
      }
    } else {
      toast('Supported formats: .fit, .tcx, .gpx and original .zip exports', 'error');
    }
    return;
  }

  state.busy = true;
  const added = [];
  const errors = [];

  try {
    setProgress(`Preparing ${files.length} file(s)…`);
    // Let the browser paint the busy state before the first parse.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const athleteProfile = await loadAthleteProfile();
    const { settings } = await loadSettings();
    await loadActivityOverrides();

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      setProgress(`Loading ${i + 1}/${files.length} · ${file.name}`);
      await new Promise((resolve) => setTimeout(resolve, 0));
      try {
        const buffer = await file.arrayBuffer();
        const parsedList = await parseFileBuffer(buffer, file.name);
        const raw = { name: file.name, buffer };
        for (const parsed of parsedList) {
          const fileKey = file.webkitRelativePath || file.name;
          const sourceKey = `${fileKey}|${file.size}|${file.lastModified || 0}|${parsed.sourceName || ''}`;
          if (state.activities.some((activity) => activity.sourceKey === sourceKey)) {
            errors.push(`${file.name}: already loaded`);
            continue;
          }
          if (parsed.warnings && parsed.warnings.length) {
            console.warn(`Warnings for ${file.name}`, ...parsed.warnings);
          }
          const meta = metadata[parsed.sourceName] || metadata[file.name] || null;
          const activity = normalizeActivity(parsed, {
            sourceName: parsed.sourceName || file.name,
            sourceKey,
            name: meta?.name || undefined,
            sport: meta?.sport || undefined,
          });
          applyLoadedOverride(activity, athleteProfile, settings);
          if (activity.sport === 'running') {
            activity.stats.vo2max = activityVo2max(
              activity,
              maxHrAt(athleteProfile, activity.date),
              vo2maxOptions(settings),
            );
          } else if (activity.sport === 'cycling') {
            applyCyclingSummaryVo2max(activity, athleteProfile);
          }
          activity.summary = buildActivitySummary(activity);
          activity.detailLoaded = true;
          rawActivityFiles.set(activity.id, raw);
          added.push(activity);
        }
      } catch (error) {
        console.error(`Failed to parse ${file.name}`, error);
        errors.push(`${file.name}: ${error.message}`);
      }
    }
  } finally {
    state.busy = false;
    setProgress('');
  }

  if (added.length) {
    addActivities(added, { visible: false });
    const suffix = errors.length ? ` · ${errors.length} skipped` : '';
    toast(`Loaded ${added.length} activit${added.length === 1 ? 'y' : 'ies'}${suffix}`,
      errors.length ? 'warn' : 'success');
  } else {
    toast(errors[0] || 'No activities could be loaded', 'error');
  }
  if (errors.length) console.warn('Import issues:', errors);
}

async function loadDemo() {
  if (state.busy) {
    toast('Wait for the current import to finish', 'warn');
    return;
  }
  try {
    const existing = new Set(state.activities.map((activity) => activity.sourceKey));
    const demos = makeDemoActivities().filter(
      (activity) => !existing.has(activity.sourceKey),
    );
    if (!demos.length) {
      toast('Demo activities are already loaded', 'info');
      return;
    }
    const [savedProfile, { settings }] = await Promise.all([
      loadAthleteProfile().catch(() => null),
      loadSettings(),
    ]);
    const hasMaxHr = Number.isFinite(maxHrAt(savedProfile, demos[0].date));
    const demoProfile = {
      ...savedProfile,
      weightKg: Number.isFinite(savedProfile?.weightKg) && savedProfile.weightKg > 0
        ? savedProfile.weightKg
        : 75,
      restingHr: Number.isFinite(savedProfile?.restingHr) && savedProfile.restingHr > 0
        ? savedProfile.restingHr
        : 52,
      maxHrHistory: hasMaxHr
        ? savedProfile.maxHrHistory
        : [{ date: '1970-01-01', maxHr: 180 }],
    };
    const usedDemoDefaults = !Number.isFinite(savedProfile?.weightKg)
      || savedProfile.weightKg <= 0
      || !Number.isFinite(savedProfile?.restingHr)
      || savedProfile.restingHr <= 0
      || !hasMaxHr;
    if (usedDemoDefaults) saveLocalAthleteProfile(demoProfile);
    const options = vo2maxOptions(settings);
    for (const activity of demos) {
      if (activity.sport === 'running') {
        activity.stats.vo2max = activityVo2max(
          activity,
          maxHrAt(demoProfile, activity.date),
          options,
        );
      } else if (activity.sport === 'cycling') {
        applyCyclingSummaryVo2max(activity, demoProfile);
      }
      activity.summary = buildActivitySummary(activity);
      activity.detailLoaded = true;
    }
    addActivities(demos);
    toast(
      `Loaded ${demos.length} demo activities`
        + (usedDemoDefaults ? ' · demo athlete: 75 kg, rest 52, max 180' : ''),
      'success',
    );
  } catch (error) {
    console.error(error);
    toast(`Could not build the demo: ${error.message}`, 'error');
  }
}

function hasFiles(event) {
  return Boolean(event.dataTransfer
    && [...event.dataTransfer.types].includes('Files'));
}

let dragDepth = 0;

function buildMetricToggles() {
  els.metricToggles.innerHTML = METRICS.map((metric) => (
    `<label class="metric-toggle">
      <input type="checkbox" data-metric="${metric.key}" checked>
      <span>${metric.label}</span>
      <span class="metric-unit">${metric.unit}</span>
    </label>`
  )).join('');
}

let comparisonApiReady = false;
let pendingComparison = null;

function setComparisonButtons() {
  const slug = els.comparisonSelect?.value || '';
  if (els.comparisonLoad) els.comparisonLoad.disabled = !slug || state.busy;
  if (els.comparisonDelete) els.comparisonDelete.disabled = !slug || state.busy;
  if (els.comparisonSave) els.comparisonSave.disabled = state.busy || !state.activities.length;
}

function selectComparisonName() {
  pendingComparison = null;
  setComparisonButtons();
  const slug = els.comparisonSelect?.value || '';
  if (slug && els.comparisonName) {
    els.comparisonName.value = els.comparisonSelect.selectedOptions[0]?.textContent || '';
  }
}

async function loadComparisonList(preferredSlug = '') {
  if (!els.comparisonSelect) return;
  const comparisons = await fetchComparisons();
  els.comparisonSelect.innerHTML = '<option value="">Saved comparisons…</option>'
    + comparisons.map((item) => (
      `<option value="${escapeHtml(item.slug)}">${escapeHtml(item.name)}</option>`
    )).join('');
  if (preferredSlug) els.comparisonSelect.value = preferredSlug;
  comparisonApiReady = true;
  if (els.comparisonControl) els.comparisonControl.hidden = false;
  setComparisonButtons();
}

async function initComparisons() {
  if (!els.comparisonControl || window.location.protocol === 'file:') return;
  try {
    await loadComparisonList();
  } catch (error) {
    comparisonApiReady = false;
    els.comparisonControl.hidden = true;
  }
}

async function sha256Hex(buffer) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  try {
    const digest = await subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

async function saveCurrentComparison() {
  if (!comparisonApiReady) return;
  if (!state.activities.length) {
    toast('Load activities before saving a comparison', 'warn');
    return;
  }
  if (state.busy) {
    toast('Wait for the current import or restore to finish', 'warn');
    return;
  }
  const name = els.comparisonName?.value.trim() || '';
  if (!name) {
    toast('Comparison name is required', 'warn');
    return;
  }
  state.busy = true;
  setComparisonButtons();
  let failedCaches = 0;
  try {
    const cacheById = new Map();
    const uploads = new Map();
    for (const activity of state.activities) {
      const raw = rawActivityFiles.get(activity.id);
      if (!raw) continue;
      if (!uploads.has(raw)) uploads.set(raw, []);
      uploads.get(raw).push(activity.id);
    }

    const activityById = new Map(
      state.activities.map((activity) => [activity.id, activity]),
    );
    const files = [...uploads.entries()].map(([raw, activityIds]) => ({
      raw,
      activityIds,
      canReuse: activityIds.every((id) => {
        const activity = activityById.get(id);
        return activity && activityKey(activity) === raw.name;
      }),
    }));

    const reusedIds = new Set();
    const candidates = files.filter((file) => file.canReuse);
    if (candidates.length) {
      setProgress(`Checking ${candidates.length} activity file(s) in data/activities…`);
      const hashed = await Promise.all(candidates.map(async (file) => ({
        file,
        sha256: await sha256Hex(file.raw.buffer),
      })));
      const reusable = hashed.filter((entry) => entry.sha256);
      if (reusable.length) {
        try {
          const results = await lookupActivityFiles(reusable.map(({ file, sha256 }) => ({
            name: file.raw.name,
            size: file.raw.buffer.byteLength,
            sha256,
          })));
          reusable.forEach(({ file }, resultIndex) => {
            if (results[resultIndex]?.reused) {
              for (const id of file.activityIds) reusedIds.add(id);
            }
          });
        } catch (error) {
          console.warn('Could not check data/activities for reusable files', error);
        }
      }
    }

    const toCache = files.filter(
      (file) => !file.activityIds.every((id) => reusedIds.has(id)),
    );
    // An explicit null drops a cache id carried over from an earlier save.
    for (const id of reusedIds) cacheById.set(id, null);
    let index = 0;
    for (const { raw, activityIds } of toCache) {
      setProgress(`Caching activity file ${++index}/${toCache.length} · ${raw.name}`);
      try {
        const cached = await cacheActivityFile(raw.name, raw.buffer);
        for (const activityId of activityIds) cacheById.set(activityId, cached.id);
      } catch (error) {
        failedCaches += 1;
        console.warn(`Could not cache ${raw.name}`, error);
      }
    }
    setProgress('Saving comparison…');

    const snapshot = buildComparisonSnapshot({
      activities: state.activities,
      visible: state.visible,
      compareSelection: state.compareSelection,
      baselineId: state.baselineId,
      options: state.options,
      cacheById,
    });
    const saved = await saveComparison(name, snapshot);
    await loadComparisonList(saved.slug);
    pendingComparison = null;
    if (els.comparisonName) els.comparisonName.value = saved.name;
    if (failedCaches) {
      toast(
        `Saved “${saved.name}”, but ${failedCaches} activity file(s) could not be cached. `
        + 'Load will use data/activities or ask for the folder.',
        'warn',
      );
    } else {
      const reused = reusedIds.size
        ? ` · ${reusedIds.size} reused from data/activities`
        : '';
      toast(`Saved comparison “${saved.name}”${reused}.`, 'ok');
    }
  } catch (error) {
    toast(error.message || 'Could not save comparison', 'error');
  } finally {
    state.busy = false;
    setProgress('');
    setComparisonButtons();
  }
}

function applyResolvedComparison(comparison, resolved, { hideAll = false } = {}) {
  resetFilters();
  state.visible = hideAll ? new Set() : new Set(resolved.visibleIds);
  state.compareSelection = new Set(resolved.compareIds);
  state.baselineId = resolved.baselineId;
  state.options.xMode = resolved.options.xMode;
  state.options.smoothing = resolved.options.smoothing;
  const known = new Set(METRICS.map((metric) => metric.key));
  const metrics = resolved.options.metrics.filter((key) => known.has(key));
  state.options.metrics = new Set(metrics.length ? metrics : [...known]);
  if (els.smoothing) els.smoothing.value = String(state.options.smoothing);
  updateXButtons();
  for (const input of els.metricToggles.querySelectorAll('input[data-metric]')) {
    input.checked = state.options.metrics.has(input.dataset.metric);
  }
  refresh({ resetChart: true });
  syncCompareButton();
  if (els.comparisonName) els.comparisonName.value = comparison.name;
  toast(`Loaded comparison “${comparison.name}”.`, 'ok');
}

function tryApplyPendingComparison() {
  if (!pendingComparison) return;
  const resolved = resolveComparisonSnapshot(pendingComparison.state, state.activities);
  if (resolved.missing.length || !resolved.baselineId) return;
  const { comparison } = pendingComparison;
  pendingComparison = null;
  applyResolvedComparison(comparison, resolved);
}

function snapshotActivities(snapshot) {
  return (Array.isArray(snapshot?.activities) ? snapshot.activities : [])
    .map((entry) => (typeof entry === 'string' ? { key: entry, name: entry } : entry))
    .filter((entry) => entry && typeof entry.key === 'string' && entry.key);
}

function missingSnapshotActivities(snapshot) {
  const loaded = new Set(state.activities.map(activityKey));
  return snapshotActivities(snapshot).filter((entry) => !loaded.has(entry.key));
}

function summarySnapshotEntries(snapshot) {
  return snapshotActivities(snapshot)
    .filter((entry) => entry.summary && typeof entry.summary === 'object');
}

function restoreSummaryActivities(snapshot) {
  const loaded = new Set(state.activities.map(activityKey));
  const seen = new Set();
  const added = [];
  for (const entry of summarySnapshotEntries(snapshot)) {
    if (loaded.has(entry.key) || seen.has(entry.key)) continue;
    seen.add(entry.key);
    added.push(activityFromSummary(entry, `summary:${entry.key}`));
  }
  if (added.length) addActivities(added, { visible: false });
  return added.length;
}

function cacheFileName(entry, cacheId) {
  const dot = cacheId.lastIndexOf('.');
  const extension = dot >= 0 ? cacheId.slice(dot).toLowerCase() : '';
  if (!extension || entry.key.toLowerCase().endsWith(extension)) return entry.key;
  return `${entry.key.replace(/\.[^.]+$/, '')}${extension}`;
}

function addRestoredParsed(parsedList, entries, fileName, buffer, loadedKeys, added) {
  const raw = { name: fileName, buffer };
  for (const parsed of parsedList) {
    const parsedKey = parsed.sourceName || fileName;
    const entry = entries.find((item) => item.key === parsedKey)
      || (entries.length === 1 && parsedList.length === 1 ? entries[0] : null);
    if (!entry) continue;
    const sourceName = entries.length === 1 ? entry.key : parsedKey;
    if (loadedKeys.has(sourceName)) continue;
    const activity = normalizeActivity(parsed, {
      sourceName,
      name: entry.name || undefined,
    });
    activity.cache = entry.cache || null;
    activity.summary = entry.summary || buildActivitySummary(activity);
    activity.detailLoaded = true;
    rawActivityFiles.set(activity.id, raw);
    loadedKeys.add(sourceName);
    added.push(activity);
  }
}

async function restoreComparisonActivities(missingEntries) {
  if (!missingEntries.length) return 0;
  const groups = new Map();
  const serverFallback = [];
  for (const entry of missingEntries) {
    if (entry.cache) {
      if (!groups.has(entry.cache)) groups.set(entry.cache, []);
      groups.get(entry.cache).push(entry);
    } else {
      serverFallback.push(entry);
    }
  }

  const loadedKeys = new Set(state.activities.map(activityKey));
  const added = [];
  let index = 0;
  for (const [cacheId, entries] of groups) {
    setProgress(`Restoring saved activity ${++index} · ${entries[0].name || entries[0].key}`);
    try {
      const buffer = await fetchActivityFile(cacheId);
      const fileName = cacheFileName(entries[0], cacheId);
      const parsedList = await parseFileBuffer(buffer, fileName);
      addRestoredParsed(parsedList, entries, fileName, buffer, loadedKeys, added);
    } catch (error) {
      console.warn(`Could not restore cached activity ${entries[0].key}`, error);
      serverFallback.push(...entries);
    }
  }

  for (const entry of serverFallback) {
    setProgress(`Looking for ${entry.name || entry.key} in data/activities`);
    try {
      const response = await fetch(new URL(
        `data/activities/${encodeURIComponent(entry.key)}`,
        document.baseURI,
      ));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      const parsedList = await parseFileBuffer(buffer, entry.key);
      addRestoredParsed(parsedList, [entry], entry.key, buffer, loadedKeys, added);
    } catch (error) {
      console.warn(`Could not find ${entry.key} in data/activities`, error);
    }
  }

  setProgress('');
  if (added.length) addActivities(added);
  return added.length;
}

async function ensureFocusActivities(activities) {
  const missing = activities.filter((activity) => !activity.detailLoaded);
  if (!missing.length) return activities;
  if (state.busy) {
    toast('Wait for the current import or restore to finish', 'warn');
    return null;
  }

  state.busy = true;
  setComparisonButtons();
  setProgress(`Preparing ${missing.length} activity detail file(s)…`);
  updateVisibilityToggle();
  await new Promise((resolve) => setTimeout(resolve, 0));
  try {
    let index = 0;
    for (const activity of missing) {
      setProgress(`Loading details ${++index}/${missing.length} · ${activity.name}`);
      const key = activityKey(activity);
      let buffer = null;
      let fileName = key;

      if (activity.cache) {
        try {
          buffer = await fetchActivityFile(activity.cache);
          fileName = cacheFileName({ key }, activity.cache);
        } catch (error) {
          console.warn(`Cached file for ${key} unavailable`, error);
        }
      }
      if (!buffer) {
        const response = await fetch(new URL(
          `data/activities/${encodeURIComponent(key)}`,
          document.baseURI,
        ));
        if (!response.ok) throw new Error(`Could not find ${key} in data/activities`);
        buffer = await response.arrayBuffer();
        fileName = key;
      }

      const parsedList = await parseFileBuffer(buffer, fileName);
      const target = activity.sourceName || key;
      const parsed = parsedList.find(
        (item) => (item.sourceName || fileName) === target,
      ) || (parsedList.length === 1 ? parsedList[0] : null);
      if (!parsed) throw new Error(`Could not find ${key} inside ${fileName}`);

      const full = normalizeActivity(parsed, {
        sourceName: target,
        sourceKey: activity.sourceKey || undefined,
        name: activity.name,
      });
      full.id = activity.id;
      full.cache = activity.cache || null;
      full.summary = activity.summary || null;
      full.detailLoaded = true;
      full.vo2maxActive = activity.vo2maxActive;
      if (Number.isFinite(activity.stats?.vo2max)) {
        full.stats = full.stats || {};
        full.stats.vo2max = activity.stats.vo2max;
      }
      // Keep the row/chart styling assigned when the summary was added.
      full.color = activity.color;
      full.colorIndex = activity.colorIndex;
      full.dash = Array.isArray(activity.dash) ? [...activity.dash] : [];
      const position = state.activities.findIndex((item) => item.id === activity.id);
      if (position >= 0) state.activities[position] = full;
      rawActivityFiles.set(full.id, { name: fileName, buffer });
    }
    await applyAllActivityOverrides();
    refresh({ resetChart: true });
    return activities
      .map((activity) => state.activities.find((item) => item.id === activity.id))
      .filter(Boolean);
  } catch (error) {
    toast(error.message || 'Could not load activity details', 'error');
    return null;
  } finally {
    state.busy = false;
    setProgress('');
    setComparisonButtons();
    updateVisibilityToggle();
  }
}

async function loadSelectedComparison() {
  const slug = els.comparisonSelect?.value || '';
  if (!slug) return;
  if (state.busy) {
    toast('Wait for the current import or restore to finish', 'warn');
    return;
  }
  state.busy = true;
  setComparisonButtons();
  try {
    const comparison = await fetchComparison(slug);
    applyIndexNames(comparison.state, await readIndexMetadata([]));
    pendingComparison = null;
    const summaryAdded = restoreSummaryActivities(comparison.state);
    let resolved = resolveComparisonSnapshot(comparison.state, state.activities);
    if (resolved.missing.length) {
      const fallbackEntries = missingSnapshotActivities(comparison.state)
        .filter((entry) => !entry.summary);
      if (fallbackEntries.length) {
        await restoreComparisonActivities(fallbackEntries);
      }
      resolved = resolveComparisonSnapshot(comparison.state, state.activities);
    }
    await applyAllActivityOverrides();
    if (resolved.missing.length || !resolved.baselineId) {
      pendingComparison = { slug, comparison };
      if (els.comparisonName) els.comparisonName.value = comparison.name;
      const names = resolved.missing.slice(0, 4).join(', ');
      toast(
        resolved.missing.length
          ? `Could not restore “${comparison.name}”: ${names}${
            resolved.missing.length > 4 ? '…' : ''
          }. Load the saved activities and it will apply automatically.`
          : 'This comparison has no saved activities.',
        resolved.missing.length ? 'warn' : 'error',
      );
      return;
    }
    applyResolvedComparison(comparison, resolved, {
      hideAll: summaryAdded > 0 || state.activities.some((activity) => activity.summaryOnly),
    });
  } catch (error) {
    toast(error.message || 'Could not load comparison', 'error');
  } finally {
    state.busy = false;
    setProgress('');
    setComparisonButtons();
    updateVisibilityToggle();
  }
}

async function deleteSelectedComparison() {
  const slug = els.comparisonSelect?.value || '';
  if (!slug) return;
  const name = els.comparisonSelect.selectedOptions[0]?.textContent || slug;
  if (!window.confirm(`Delete comparison “${name}”?`)) return;
  try {
    await deleteComparison(slug);
    if (pendingComparison?.slug === slug) pendingComparison = null;
    await loadComparisonList();
    if (els.comparisonName) els.comparisonName.value = '';
    toast(`Deleted comparison “${name}”.`, 'ok');
  } catch (error) {
    toast(error.message || 'Could not delete comparison', 'error');
  }
}

function bindEvents() {
  for (const button of document.querySelectorAll('[data-action="add"]')) {
    button.addEventListener('click', () => els.fileInput.click());
  }
  for (const button of document.querySelectorAll('[data-action="folder"]')) {
    button.addEventListener('click', () => els.folderInput.click());
  }
  for (const button of document.querySelectorAll('[data-action="demo"]')) {
    button.addEventListener('click', loadDemo);
  }
  els.clearBtn.addEventListener('click', clearAll);
  els.themeToggle.addEventListener('click', () => {
    applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  });

  if (els.comparisonSelect) {
    els.comparisonSelect.addEventListener('change', selectComparisonName);
    els.comparisonSave?.addEventListener('click', saveCurrentComparison);
    els.comparisonLoad?.addEventListener('click', loadSelectedComparison);
    els.comparisonDelete?.addEventListener('click', deleteSelectedComparison);
  }

  const workoutsLink = document.querySelector('[data-templates-link]');
  if (workoutsLink && window.location.protocol === 'file:') {
    workoutsLink.addEventListener('click', (event) => {
      event.preventDefault();
      openWorkoutsEditor();
    });
  }
  const workoutsModal = document.querySelector('#workouts-modal');
  if (workoutsModal) {
    for (const button of workoutsModal.querySelectorAll('[data-close-workouts]')) {
      button.addEventListener('click', closeWorkoutsEditor);
    }
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !workoutsModal.hidden) {
        event.preventDefault();
        closeWorkoutsEditor();
      }
    });
  }

  const settingsModal = document.querySelector('#settings-modal');
  document.querySelector('#settings-toggle')?.addEventListener('click', openSettings);
  if (settingsModal) {
    for (const button of settingsModal.querySelectorAll('[data-close-settings]')) {
      button.addEventListener('click', closeSettings);
    }
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !settingsModal.hidden) {
        event.preventDefault();
        closeSettings();
      }
    });
  }
  document.querySelector('#settings-form')?.addEventListener('submit', saveSettings);
  const activityEditorModal = document.querySelector('#activity-editor-modal');
  if (activityEditorModal) {
    for (const button of activityEditorModal.querySelectorAll('[data-close-activity-editor]')) {
      button.addEventListener('click', closeActivityEditor);
    }
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !activityEditorModal.hidden) {
        event.preventDefault();
        closeActivityEditor();
      }
    });
  }
  document.querySelector('#activity-editor-form')?.addEventListener('submit', saveActivityEditor);
  document.querySelector('#activity-editor-clear')?.addEventListener('click', clearActivityEditorOverride);
  for (const input of document.querySelectorAll(
    '#vo2max-trend-stage input, #cycling-vo2max-trend-stage input',
  )) {
    input.addEventListener('input', renderVo2maxTrend);
    input.addEventListener('change', renderVo2maxTrend);
  }
  els.hideAll.addEventListener('click', async () => {
    if (!state.activities.length || state.busy) return;
    const allHidden = state.activities.every(
      (activity) => !state.visible.has(activity.id),
    );
    if (!allHidden) {
      state.visible = new Set();
      updateMetricAvailability();
      updateStats();
      applyChartVisibility();
      updateSwim();
      updateRun();
      updateVisibilityToggle();
      return;
    }

    const targets = filteredActivities();
    if (!targets.length) return;
    if (targets.some((activity) => !activity.detailLoaded)) {
      els.hideAll.disabled = true;
      try {
        const loaded = await ensureFocusActivities(targets);
        if (!loaded) return;
      } finally {
        updateVisibilityToggle();
      }
    }

    state.visible = new Set(targets.map((activity) => activity.id));
    updateMetricAvailability();
    updateStats();
    applyChartVisibility({ resetView: true });
    updateSwim();
    updateRun();
    updateVisibilityToggle();
  });

  els.fileInput.addEventListener('change', () => {
    const files = [...els.fileInput.files];
    els.fileInput.value = '';
    handleFiles(files);
  });
  els.folderInput.addEventListener('change', () => {
    const files = [...els.folderInput.files];
    els.folderInput.value = '';
    handleFiles(files);
  });

  els.statsHead.addEventListener('click', (event) => {
    const button = event.target.closest('.sort-btn[data-sort-key]');
    if (!button) return;
    const key = button.dataset.sortKey;
    if (state.sortKey === key) {
      state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      state.sortKey = key;
      state.sortDir = key === 'date' ? 'desc' : 'asc';
    }
    updateStats();
  });

  els.totalsColumns?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-totals-sort]');
    if (!button) return;
    const key = button.dataset.totalsSort;
    if (totalsSort.key === key) {
      totalsSort.dir = totalsSort.dir === 'asc' ? 'desc' : 'asc';
    } else {
      totalsSort.key = key;
      totalsSort.dir = 'asc';
    }
    renderTotals();
  });

  els.statsBody.addEventListener('click', (event) => {
    const row = event.target.closest('tr[data-id]');
    if (!row) return;
    if (event.target.closest('.row-edit')) {
      const activity = state.activities.find((item) => item.id === row.dataset.id);
      if (activity) openActivityEditor(activity);
    } else if (event.target.closest('.row-visibility')) {
      toggleVisibility(row.dataset.id);
    } else if (event.target.closest('.row-remove')) {
      removeActivity(row.dataset.id);
    } else if (event.target.closest('button, input, select, a, label')) {
      return;
    } else {
      const compare = row.querySelector('.row-compare');
      if (!compare) return;
      if (compare.disabled) {
        toast('Choose at most 4 activities', 'warn');
        return;
      }
      compare.click();
    }
  });

  els.baseline.addEventListener('change', () => {
    state.baselineId = els.baseline.value;
    updateStats();
  });

  els.activityFilter.addEventListener('input', () => {
    state.filter = els.activityFilter.value;
    updateStats();
    applyChartVisibility({ resetView: true });
    updateSwim();
    updateRun();
  });
  els.activityFilter.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      els.activityFilter.value = '';
      state.filter = '';
      updateStats();
      applyChartVisibility({ resetView: true });
      updateSwim();
    updateRun();
    }
  });

  els.sportFilter?.addEventListener('change', () => {
    state.sportFilter = els.sportFilter.value;
    updateStats();
    applyChartVisibility({ resetView: true });
    updateSwim();
    updateRun();
  });

  const rangeFilterInputs = [
    els.distanceMin,
    els.distanceMax,
    els.powerMin,
    els.powerMax,
  ];
  for (const input of rangeFilterInputs) {
    input.addEventListener('input', () => {
      readRangeFilters();
      updateStats();
      applyChartVisibility({ resetView: true });
      updateSwim();
    updateRun();
    });
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      input.value = '';
      readRangeFilters();
      updateStats();
      applyChartVisibility({ resetView: true });
      updateSwim();
    updateRun();
    });
  }

  els.compareSelected.addEventListener('click', openSelectedCompare);
  els.compareFab?.addEventListener('click', openSelectedCompare);
  els.clearCompare?.addEventListener('click', () => {
    if (!state.compareSelection.size) return;
    state.compareSelection.clear();
    updateStats();
  });
  els.statsBody.addEventListener('change', (event) => {
    const input = event.target.closest('.row-compare');
    if (!input) return;
    const id = input.dataset.compareId;
    if (input.checked) {
      if (state.compareSelection.size >= 4) {
        input.checked = false;
        toast('Choose at most 4 activities', 'warn');
        return;
      }
      state.compareSelection.add(id);
    } else {
      state.compareSelection.delete(id);
    }
    updateStats();
  });

  els.metricToggles.addEventListener('change', (event) => {
    const key = event.target.dataset.metric;
    if (!key) return;
    if (event.target.checked) state.options.metrics.add(key);
    else state.options.metrics.delete(key);
    chart.setOptions({ metrics: state.options.metrics });
  });

  els.xTime.addEventListener('click', () => setXMode('time'));
  els.xDistance.addEventListener('click', () => setXMode('distance'));

  els.smoothing.addEventListener('change', () => {
    const smoothing = Number(els.smoothing.value) || 0;
    state.options.smoothing = smoothing;
    chart.setOptions({ smoothing });
    applyChartVisibility();
  });

  window.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    els.dropOverlay.hidden = false;
  });
  window.addEventListener('dragover', (event) => {
    if (hasFiles(event)) event.preventDefault();
  });
  window.addEventListener('dragleave', (event) => {
    if (event.relatedTarget === null) {
      dragDepth = 0;
      els.dropOverlay.hidden = true;
      return;
    }
    if (!hasFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) els.dropOverlay.hidden = true;
  });
  window.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    els.dropOverlay.hidden = true;
    handleFiles(event.dataTransfer.files);
  });
}

let storedTheme = null;
try {
  storedTheme = localStorage.getItem(THEME_KEY);
} catch {
  // localStorage may be unavailable for file:// pages.
}
const initialTheme = storedTheme === 'light' || storedTheme === 'dark'
  ? storedTheme
  : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'light' : 'dark');
applyTheme(initialTheme, { persist: false, recolor: false });

buildMetricToggles();
bindEvents();
initComparisons();
updateXButtons();
refresh({ resetChart: true });
