// Focused swim window for 1–4 selected swims.

import {
  activityDuration,
  buildRunRoute,
} from './run.js';
import {
  buildSwimGroups,
  buildSwimIntervals,
  buildSwimSummary,
  SWIM_INTERVAL_LABELS,
  SWIM_INTERVAL_ORDER,
} from './swim.js';
import { deviceLabel } from './device.js';
import {
  displayCadence,
  escapeHtml,
  fmtDate,
  fmtDistance,
  fmtDuration,
  fmtHr,
  fmtHrValue,
  fmtSwimPace,
} from './format.js';
import {
  buildFocusPlots,
  focusPlotCss,
  focusPlotScript,
  intervalsWithTimes,
  numberLabel,
  paceLabel,
} from './focusplots.js';
import { DEFAULT_HR_MIN, DEFAULT_PACE_MAX } from './plot-axis.js';
import { buildSwimMap } from './swimmap.js';
import { buildSwimWorkoutIntervals } from './workout-intervals.js';

export const SWIM_TYPE_COLORS = {
  warmup: '#38bdf8',
  swim: '#22c55e',
  drill: '#f59e0b',
  recovery: '#a78bfa',
  rest: '#94a3b8',
  cooldown: '#fb7185',
};

export function buildSwimFocusHtml(activities, {
  stroke = '0',
  dark = false,
  palette = [],
  templates = [],
  attachments = {},
} = {}) {
  const swims = activities.map((activity, index) => {
    const entry = palette.length ? palette[index % palette.length] : null;
    const summary = buildSwimSummary(activity);
    const activityKey = activity.sourceName || activity.name || activity.id;
    const wantedSlug = attachments[activityKey] || '';
    const template = templates.find((candidate) => candidate.slug === wantedSlug) || null;
    const workoutIntervals = template
      ? buildSwimWorkoutIntervals(activity, template)
      : [];
    return {
      activity,
      activityKey,
      templateSlug: template?.slug || '',
      templateName: template?.name || '',
      color: entry?.color || activity.color || '#4DABF7',
      dash: [...(entry?.dash || activity.dash || [])],
      groups: workoutIntervals.length ? [] : buildSwimGroups(activity, stroke),
      intervals: workoutIntervals.length ? workoutIntervals : buildSwimIntervals(activity),
      summary,
      route: buildRunRoute(activity),
      duration: activityDuration(activity) ?? summary.timer ?? 0,
    };
  });
  const colors = dark ? {
    bg: '#0b0f14', panel: '#131a23', panel2: '#0f151d', border: '#222c38',
    text: '#e6edf3', muted: '#8b949e',
  } : {
    bg: '#f4f7fb', panel: '#ffffff', panel2: '#f1f5f9', border: '#e2e8f0',
    text: '#0f172a', muted: '#64748b',
  };
  const distances = [...new Set(
    swims.flatMap((swim) => swim.groups.map((group) => group.distance)),
  )].sort((a, b) => a - b);
  const strokeLabel = swims.flatMap((swim) => swim.groups)[0]?.strokeLabel
    || 'Swim';
  const allIntervals = swims.flatMap((swim) => swim.intervals);
  const hasPoolSwim = swims.some((swim) => !swim.summary?.isOpenWater);
  const fmtMeters = (value) => (
    Number.isFinite(value) ? String(Math.round(value)) : '—'
  );
  const dataNumber = (value) => (Number.isFinite(value) ? value : '');
  const intervalCounts = new Map(SWIM_INTERVAL_ORDER.map((type) => [type, 0]));
  for (const interval of allIntervals) {
    intervalCounts.set(interval.type, (intervalCounts.get(interval.type) || 0) + 1);
  }
  const intervalFilters = SWIM_INTERVAL_ORDER
    .filter((type) => (intervalCounts.get(type) || 0) > 0)
    .map((type) => {
      const count = intervalCounts.get(type) || 0;
      return `<label class="type-filter">
      <input type="checkbox" data-interval-filter="${type}" checked>
      <span class="type-dot type-${type}"></span>
      <span>${escapeHtml(SWIM_INTERVAL_LABELS[type])}</span>
      <span class="type-count">${count}</span>
    </label>`;
    }).join('');
  const intervalColumns = [
    ['dist', 'Dist'],
    ['time', 'Time'],
    ['pace', 'Pace'],
    ['strokes', 'Strokes'],
    ...(hasPoolSwim ? [['swolf', 'SWOLF']] : []),
    ['hr', 'HR'],
    ['cadence', 'Cadence'],
  ];
  const columnFilters = intervalColumns.map(([key, label]) => (
    `<label class="column-filter"><input type="checkbox" data-column-filter="${key}" checked> ${label}</label>`
  )).join('');

  const fastestMedian = new Map();
  for (const distance of distances) {
    const medians = swims.map((swim) => (
      swim.groups.find((group) => group.distance === distance)?.median
    )).filter(Number.isFinite);
    fastestMedian.set(distance, medians.length ? Math.min(...medians) : null);
  }
  const setRows = distances.map((distance) => (
    `<tr><th scope="row">${escapeHtml(fmtMeters(distance))}</th>
      ${swims.map((swim) => {
        const group = swim.groups.find((entry) => entry.distance === distance);
        if (!group) return '<td class="muted">—</td>';
        const fastest = group.median === fastestMedian.get(distance);
        return `<td class="${fastest ? 'fastest' : ''}"><div class="set-cell">
          <strong>${group.count}×</strong>
          <span>best ${escapeHtml(fmtSwimPace(group.best))}</span>
          <span>median ${escapeHtml(fmtSwimPace(group.median))}</span>
        </div></td>`;
      }).join('')}
    </tr>`
  )).join('');
  const setHeaders = swims.map((swim) => (
    `<th style="color:${swim.color}">${escapeHtml(swim.activity.name)}`
    + ' <span class="th-unit">[/100 m]</span></th>'
  )).join('');

  const cards = swims.map((swim) => {
    const stats = swim.summary;
    const templateOptions = templates.map((template) => (
      `<option value="${escapeHtml(template.slug)}"${template.slug === swim.templateSlug ? ' selected' : ''}>${escapeHtml(template.name)}</option>`
    )).join('');
    return `<section class="athlete" style="--accent:${swim.color}">
      <div class="athlete-title">
        <h2>${escapeHtml(swim.activity.name)}</h2>
        <select class="template-select" data-activity-key="${escapeHtml(swim.activityKey)}"
          data-current="${escapeHtml(swim.templateSlug)}"
          aria-label="Workout for ${escapeHtml(swim.activity.name)}">
          <option value="">No workout</option>${templateOptions}
        </select>
      </div>
      <p class="meta">${escapeHtml(fmtDate(swim.activity.date))}</p>
      <dl>
        <div><dt>Distance</dt><dd>${escapeHtml(fmtDistance(stats.distance))}</dd></div>
        <div><dt>Time</dt><dd>${escapeHtml(fmtDuration(stats.timer))}</dd></div>
        <div><dt>Avg interval pace</dt><dd>${escapeHtml(fmtSwimPace(stats.avgPace))}</dd></div>
        <div><dt>Strokes</dt><dd>${Number.isFinite(stats.totalStrokes) ? Math.round(stats.totalStrokes) : '—'}</dd></div>
        ${stats.isOpenWater ? '' : `<div><dt>SWOLF</dt><dd>${Number.isFinite(stats.swolf) ? Math.round(stats.swolf) : '—'}</dd></div>`}
        <div><dt>Strokes/length</dt><dd>${Number.isFinite(stats.avgStrokePerLength) ? stats.avgStrokePerLength.toFixed(1) : '—'}</dd></div>
        <div><dt>Device</dt><dd>${escapeHtml(deviceLabel(swim.activity.fileId))}</dd></div>
      </dl>
    </section>`;
  }).join('');

  const maxIntervals = Math.max(0, ...swims.map((swim) => swim.intervals.length));
  const swolfHeader = hasPoolSwim ? '<th data-col="swolf">SWOLF</th>' : '';
  const lapHeaders = '<th data-col="type">Type</th>'
    + '<th data-col="dist">Dist <span class="th-unit">[m]</span></th>'
    + '<th data-col="time">Time</th>'
    + '<th data-col="pace">Pace <span class="th-unit">[/100 m]</span></th>'
    + '<th data-col="strokes">Strokes</th>'
    + swolfHeader
    + '<th data-col="hr">HR <span class="th-unit">[bpm]</span></th>'
    + '<th data-col="cadence">Cadence <span class="th-unit">[spm]</span></th>';
  const summaryHeaders = '<th>Activity</th><th class="date-cell">Date</th>'
    + '<th data-col="dist">Distance <span class="th-unit">[m]</span></th>'
    + '<th data-col="time">Time</th>'
    + '<th data-col="pace">Pace <span class="th-unit">[/100 m]</span></th>'
    + '<th data-col="strokes">Strokes</th>'
    + swolfHeader
    + '<th data-col="hr">HR <span class="th-unit">[bpm]</span></th>'
    + '<th data-col="cadence">Cadence <span class="th-unit">[spm]</span></th>';
  const lapRows = Array.from({ length: maxIntervals }, (_, index) => {
    const groupRows = [];
    swims.forEach((swim, swimIndex) => {
      const interval = swim.intervals[index];
      if (interval) groupRows.push({ interval, swim, swimIndex });
    });
    return groupRows.map(({ interval, swim, swimIndex }, rowIndex) => {
      const classes = [
        'activity-row',
        index % 2 === 1 ? 'lap-alt' : '',
        rowIndex === groupRows.length - 1 ? 'lap-end' : '',
      ].filter(Boolean).join(' ');
      const stroke = interval.strokeLabel !== interval.typeLabel
        && interval.strokeLabel !== '—'
        ? `<span class="stroke">${escapeHtml(interval.strokeLabel)}</span>`
        : '';
      const distance = Number.isFinite(interval.distance) && interval.distance > 0
        ? String(Math.round(interval.distance)) : '—';
      const strokes = interval.type === 'rest'
        ? '—'
        : (Number.isFinite(interval.strokes) ? Math.round(interval.strokes).toLocaleString() : '—');
      return `<tr class="${classes}" data-interval-type="${interval.type}"
        data-sync-row="lap-${index}" data-swim="${swimIndex}"
        data-open-water="${swim.summary?.isOpenWater ? 'true' : 'false'}"
        data-distance="${dataNumber(interval.distance)}" data-timer="${dataNumber(interval.timer)}"
        data-hr="${dataNumber(interval.avgHr)}" data-cadence="${dataNumber(interval.cadence)}"
        data-strokes="${dataNumber(interval.strokes)}"
        data-active-lengths="${dataNumber(interval.activeLengths)}">
        ${rowIndex === 0 ? `<td class="lap-num" rowspan="${groupRows.length}">${index + 1}</td>` : ''}
        <td class="activity-cell"><span class="dot" style="background:${swim.color}"></span>${escapeHtml(swim.activity.name)}</td>
        <td class="date-cell">${escapeHtml(fmtDate(swim.activity.date))}</td>
        <td data-col="type"><span class="type-badge type-${interval.type}">${escapeHtml(SWIM_INTERVAL_LABELS[interval.type] || interval.type)}</span>${stroke}</td>
        <td data-col="dist">${escapeHtml(distance)}</td>
        <td data-col="time">${escapeHtml(fmtDuration(interval.timer))}</td>
        <td data-col="pace">${escapeHtml(fmtSwimPace(interval.pace))}</td>
        <td data-col="strokes">${strokes}</td>
        ${hasPoolSwim ? `<td data-col="swolf">${swim.summary?.isOpenWater ? '—' : (Number.isFinite(interval.swolf) ? Math.round(interval.swolf) : '—')}</td>` : ''}
        <td data-col="hr">${escapeHtml(fmtHrValue(interval.avgHr))}</td>
        <td data-col="cadence">${Number.isFinite(interval.cadence)
          ? Math.round(displayCadence(interval.cadence, 'swimming')) : '—'}</td>
      </tr>`;
    }).join('');
  }).join('');
  const summaryRows = swims.map((swim, swimIndex) => {
    const summary = swim.summary;
    return `<tr class="summary-row">
      <td class="activity-cell"><span class="dot" style="background:${swim.color}"></span>${escapeHtml(swim.activity.name)}</td>
      <td class="date-cell">${escapeHtml(fmtDate(swim.activity.date))}</td>
      <td data-col="dist" data-sum-swim="${swimIndex}" data-sum-metric="dist">${escapeHtml(fmtMeters(summary.distance))}</td>
      <td data-col="time" data-sum-swim="${swimIndex}" data-sum-metric="time">${escapeHtml(fmtDuration(summary.timer))}</td>
      <td data-col="pace" data-sum-swim="${swimIndex}" data-sum-metric="pace">${escapeHtml(fmtSwimPace(summary.avgPace))}</td>
      <td data-col="strokes" data-sum-swim="${swimIndex}" data-sum-metric="strokes">${Number.isFinite(summary.totalStrokes)
        ? Math.round(summary.totalStrokes) : '—'}</td>
      ${hasPoolSwim ? `<td data-col="swolf" data-sum-swim="${swimIndex}" data-sum-metric="swolf">${summary.isOpenWater ? '—' : (Number.isFinite(summary.swolf) ? Math.round(summary.swolf) : '—')}</td>` : ''}
      <td data-col="hr" data-sum-swim="${swimIndex}" data-sum-metric="hr">${escapeHtml(fmtHrValue(swim.activity.stats?.avgHr))}</td>
      <td data-col="cadence" data-sum-swim="${swimIndex}" data-sum-metric="cadence">${Number.isFinite(summary.avgCadence)
        ? Math.round(displayCadence(summary.avgCadence, 'swimming')) : '—'}</td>
    </tr>`;
  }).join('');
  const plotMetrics = [
    { key: 'pace', label: 'Pace', short: 'Pace', unit: '/100 m', plotFormat: 'pace',
      value: (sample) => (sample.speed > 0.05 ? 100 / sample.speed : null),
      format: paceLabel, invert: true, defaultMax: DEFAULT_PACE_MAX },
    { key: 'hr', label: 'Heart rate', short: 'HR', unit: 'bpm', plotFormat: 'integer',
      value: (sample) => sample.hr, format: numberLabel, defaultMin: DEFAULT_HR_MIN },
    { key: 'cadence', label: 'Stroke rate', short: 'Cadence', unit: 'spm', plotFormat: 'integer',
      value: (sample) => displayCadence(sample.cad, 'swimming'),
      format: numberLabel, minZero: true },
  ];
  const plotSection = buildFocusPlots({
    series: swims.map((swim) => ({
      name: swim.activity.name,
      date: fmtDate(swim.activity.date),
      color: swim.color,
      dash: swim.dash,
      samples: swim.activity.samples || [],
      intervals: intervalsWithTimes(swim.intervals),
    })),
    metrics: plotMetrics,
    typeColors: SWIM_TYPE_COLORS,
    colors,
    sport: 'swim',
  });
  const swimMap = buildSwimMap({
    swims: swims
      .filter((swim) => swim.summary.isOpenWater && swim.route.length > 1)
      .map((swim) => ({
        activity: swim.activity,
        color: swim.color,
        route: swim.route,
        duration: swim.duration,
      })),
    dark,
    colors,
    mapId: 'swim-map',
  });

  const swimCount = activities.length;
  const swimNoun = swimCount === 1 ? 'swim' : 'swims';
  const title = swimCount === 1
    ? `Swim — ${activities[0].name}`
    : `Swim comparison — ${swimCount} swims`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
${swimMap.head}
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
.sub { margin:0; color:${colors.muted}; font-size:12px; }
.athletes { display:grid; grid-template-columns:repeat(auto-fit,minmax(230px,1fr));
  gap:14px; margin-bottom:22px; }
.athlete { background:${colors.panel}; border:1px solid ${colors.border};
  border-top:3px solid var(--accent); border-radius:12px; padding:16px; }
.athlete h2 { margin:0 0 3px; font-size:16px; }
.athlete-title { display:flex; align-items:flex-start; justify-content:space-between;
  gap:10px; }
.template-select { max-width:180px; padding:4px 6px; border:1px solid ${colors.border};
  border-radius:6px; background:${colors.panel2}; color:${colors.text}; font-size:11px; }
.athlete .meta { margin:0; color:${colors.muted}; font-size:11px; }
dl { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin:14px 0 0; }
dt { color:${colors.muted}; font-size:9px; text-transform:uppercase; letter-spacing:.06em; }
dd { margin:2px 0 0; font-size:13px; font-weight:600; font-variant-numeric:tabular-nums; }
.panel { margin-top:18px; padding:16px; background:${colors.panel};
  border:1px solid ${colors.border}; border-radius:12px; }
.panel h2 { margin:0 0 8px; color:${colors.muted}; font-size:12px;
  text-transform:uppercase; letter-spacing:.07em; }
.muted { color:${colors.muted}; }
.table-wrap { overflow-x:auto; }
.set-table, .interval-table { border-collapse:collapse;
  font-size:11px; font-variant-numeric:tabular-nums; }
.set-table { width:100%; min-width:720px; }
.interval-table { width:auto; min-width:0; }
.set-table th, .set-table td, .interval-table th, .interval-table td {
  padding:8px; border-bottom:1px solid ${colors.border}; text-align:right; white-space:nowrap; }
.set-table th:first-child, .set-table td:first-child,
.interval-table th:first-child, .interval-table td:first-child { text-align:left; }
.set-table thead th, .interval-table thead th { color:${colors.muted}; font-size:9px;
  text-transform:uppercase; letter-spacing:.05em; vertical-align:top; }
.set-table .th-unit, .interval-table .th-unit, .summary-table .th-unit {
  display:block; margin-top:2px; color:${colors.muted}; font-size:9px;
  font-weight:400; text-transform:none; letter-spacing:0;
}
.set-cell { display:flex; flex-direction:column; gap:1px; }
.set-cell strong { font-weight:650; }
.set-cell span { color:${colors.muted}; font-size:10px; }
.set-table td.fastest {
  box-shadow: inset 3px 0 0 #22c55e;
  background: rgba(34, 197, 94, 0.08);
}
.interval-head { display:flex; flex-direction:column; align-items:flex-start;
  gap:8px; flex-wrap:wrap; }
.interval-controls { display:flex; flex-direction:column; align-items:flex-start;
  gap:10px; margin:8px 0 0; }
.filter-group { display:flex; flex-direction:column; gap:4px; }
.filter-label { color:${colors.muted}; font-size:9px; text-transform:uppercase;
  letter-spacing:.05em; }
.column-filters, .interval-filters {
  display:grid; grid-auto-flow:column; grid-auto-columns:100px;
  gap:6px 8px; align-items:center; color:${colors.muted}; font-size:10px;
  width:max-content;
}
.interval-controls .column-filter, .interval-controls .type-filter {
  display:flex; align-items:center; gap:5px; position:relative;
  width:100%; min-height:24px; padding:3px 8px;
  border:1px solid ${colors.border}; border-radius:999px;
  background:transparent; color:${colors.muted}; white-space:nowrap;
  cursor:pointer; line-height:1.2; }
.interval-controls .column-filter::before,
.interval-controls .type-filter::before {
  content:""; display:flex; align-items:center; justify-content:center;
  flex:0 0 13px; width:13px; height:13px; font-size:10px; line-height:1;
  border:1px solid currentColor; border-radius:4px; opacity:.7; }
.interval-controls .column-filter:has(input:checked),
.interval-controls .type-filter:has(input:checked) {
  color:${colors.text}; border-color:${colors.muted}; background:${colors.panel2}; }
.interval-controls .column-filter:has(input:checked)::before,
.interval-controls .type-filter:has(input:checked)::before {
  content:"✓"; color:${colors.panel}; background:${colors.text};
  border-color:${colors.text}; opacity:1; }
.interval-controls .column-filter:focus-within,
.interval-controls .type-filter:focus-within {
  outline:1px solid ${colors.text}; outline-offset:1px; }
.interval-controls .column-filter input,
.interval-controls .type-filter input {
  position:absolute; width:1px; height:1px; opacity:0; pointer-events:none; }
.type-count { margin-left:auto; color:${colors.muted}; }
.type-warmup { color:#38bdf8; }
.type-swim { color:#22c55e; }
.type-drill { color:#f59e0b; }
.type-recovery { color:#a78bfa; }
.type-rest { color:#94a3b8; }
.type-cooldown { color:#fb7185; }
.interval-grid { display:flex; align-items:flex-start; gap:14px; margin-top:12px;
  overflow-x:auto; padding-bottom:4px; }
.interval-col { flex:0 0 auto; min-width:360px; }
.interval-col h3 { margin:0 0 6px; font-size:12px; }
.type-badge { display:inline-block; padding:1px 5px; border:1px solid currentColor;
  border-radius:999px; font-size:9px; font-weight:600; }
.dot { display:inline-block; width:8px; height:8px; border-radius:50%;
  margin-right:5px; vertical-align:1px; }
.stroke { display:block; color:${colors.muted}; font-size:9px; }
.interval-table .summary-row td, .interval-table .summary-row th {
  background: rgba(148, 163, 184, 0.08);
  border-top: 1px solid ${colors.border};
  font-weight: 650;
}
.interval-table-area { width:max-content; max-width:100%; margin:0 auto; }
.interval-table { width:max-content; min-width:900px; border-collapse:collapse;
  font-size:11px; font-variant-numeric:tabular-nums; }
.interval-table th, .interval-table td { padding:7px 8px;
  border-bottom:1px solid ${colors.border}; text-align:right; white-space:nowrap; }
.interval-table .activity-cell { text-align:left; white-space:nowrap; }
.interval-table .date-cell { text-align:left; white-space:nowrap; color:${colors.muted}; }
.interval-table .lap-num { font-weight:600; vertical-align:middle; }
.interval-table tbody tr.activity-row td { border-bottom:0; }
.interval-table tbody tr.activity-row td.lap-num {
  border-bottom:1px solid ${dark ? 'rgba(139,148,158,.55)' : 'rgba(100,116,139,.45)'};
}
.interval-table tbody tr.lap-alt td {
  background:${dark ? 'rgba(148,163,184,.07)' : 'rgba(148,163,184,.13)'};
}
.interval-table tbody tr.lap-end td {
  border-bottom:1px solid ${dark ? 'rgba(139,148,158,.55)' : 'rgba(100,116,139,.45)'};
}
.summary-block { margin-top:16px; }
.summary-block h3 { margin:0 0 6px; font-size:12px; font-weight:650; }
.summary-table { width:max-content; border-collapse:collapse; font-size:11px;
  font-variant-numeric:tabular-nums; }
.summary-table th, .summary-table td { padding:7px 8px;
  border-bottom:1px solid ${colors.border}; text-align:right; white-space:nowrap; }
.summary-table th:first-child, .summary-table td:first-child { text-align:left; }
.summary-table .activity-cell { text-align:left; white-space:nowrap; }
.summary-table .date-cell { text-align:left; white-space:nowrap; color:${colors.muted}; }
.summary-table thead th { color:${colors.muted}; font-size:9px; text-transform:uppercase;
  letter-spacing:.05em; vertical-align:top; }
.summary-table .summary-row td { background: rgba(148, 163, 184, 0.08); }
.selectable tbody tr { cursor:pointer; }
.selectable tbody tr.is-selected td, .selectable tbody tr.is-selected th {
  background: rgba(77, 171, 247, 0.18);
}
${focusPlotCss(colors)}
${swimMap.css}
footer { margin-top:22px; color:${colors.muted}; font-size:10px; }
@media (max-width:720px) {
  .wrap { padding:20px 14px; }
  .athletes { grid-template-columns:1fr; }
  .interval-table-area { width:100%; max-width:100%; }
  .interval-controls { width:100%; align-items:stretch; }
  .filter-group { width:100%; min-width:0; }
  .column-filters, .interval-filters {
    display:flex;
    flex-wrap:wrap;
    width:100%;
    max-width:100%;
    grid-auto-flow:initial;
    grid-auto-columns:initial;
    grid-template-columns:none;
  }
  .interval-controls .column-filter, .interval-controls .type-filter {
    width:auto;
    max-width:100%;
    flex:0 1 auto;
  }
}
</style></head>
<body><div class="wrap">
<header><p class="eyebrow">GPXstack · ${swimCount === 1 ? 'Swim view' : 'Swim comparison'}</p>
<h1>${swimCount === 1 ? escapeHtml(activities[0].name) : 'Swim comparison'}</h1>
<p class="sub">${swimCount} ${swimNoun} · ${escapeHtml(strokeLabel)} · click rows to highlight</p></header>
<div class="athletes">${cards}</div>
${swimMap.section}
${plotSection}
<section class="panel">
  <h2>Set comparison · ${escapeHtml(strokeLabel)}</h2>
  ${distances.length ? `<div class="table-wrap"><table class="set-table selectable">
    <thead><tr><th>Distance <span class="th-unit">[m]</span></th>${setHeaders}</tr></thead>
    <tbody>${setRows}</tbody></table></div>` : '<p class="muted">No grouped sets for this selection; individual intervals are below.</p>'}
</section>
<section class="panel">
  <h2>All intervals</h2>
  <div class="interval-table-area">
    <div class="interval-controls">
      <div class="filter-group">
        <span class="filter-label">Columns</span>
        <div class="column-filters">${columnFilters}</div>
      </div>
      <div class="filter-group">
        <span class="filter-label">Interval type</span>
        <div class="interval-filters">${intervalFilters}</div>
      </div>
    </div>
    <div class="table-wrap"><table class="interval-table selectable">
      <thead><tr><th>Lap</th><th class="activity-cell">Activity</th><th class="date-cell">Date</th>${lapHeaders}</tr></thead>
      <tbody>${lapRows}</tbody>
    </table></div>
    <div class="summary-block">
      <h3>Summary</h3>
      <div class="table-wrap"><table class="summary-table">
        <thead><tr>${summaryHeaders}</tr></thead>
        <tbody>${summaryRows}</tbody>
      </table></div>
    </div>
  </div>
</section>
<footer>Generated by GPXstack · non-drill sets exclude rest and drill; all intervals include every lap. Click a row to highlight that interval in every swim.</footer>
</div>
<script>
(() => {
  const pad2 = (value) => String(Math.floor(Math.abs(value))).padStart(2, '0');
  const num = (value) => (value === '' || value === undefined ? NaN : Number(value));
  const fmtDuration = (seconds) => {
    if (!Number.isFinite(seconds) || seconds <= 0) return '—';
    const total = Math.max(0, Math.round(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    return hours > 0
      ? hours + ':' + pad2(minutes) + ':' + pad2(secs)
      : minutes + ':' + pad2(secs);
  };
  const fmtPace = (secondsPer100) => {
    if (!Number.isFinite(secondsPer100) || secondsPer100 <= 0) return '—';
    const total = Math.round(secondsPer100);
    return Math.floor(total / 60) + ':' + pad2(total % 60);
  };
  const updateSummaries = (hidden) => {
    const swimIndexes = [...new Set(
      [...document.querySelectorAll('[data-sum-swim]')].map((cell) => cell.dataset.sumSwim),
    )];
    for (const swim of swimIndexes) {
      let distance = 0;
      let timer = 0;
      let hrSum = 0;
      let hrWeight = 0;
      let cadenceSum = 0;
      let cadenceWeight = 0;
      let strokes = 0;
      let swolfTimer = 0;
      let swolfStrokes = 0;
      let swolfLengths = 0;
      let visible = 0;
      let openWater = false;
      for (const row of document.querySelectorAll(
        '.interval-table tbody tr[data-swim="' + swim + '"]',
      )) {
        if (hidden.has(row.dataset.intervalType)) continue;
        visible += 1;
        openWater = row.dataset.openWater === 'true';
        const lapDistance = num(row.dataset.distance);
        const lapTimer = num(row.dataset.timer);
        const hr = num(row.dataset.hr);
        const cadence = num(row.dataset.cadence);
        const lapStrokes = num(row.dataset.strokes);
        const activeLengths = num(row.dataset.activeLengths);
        if (Number.isFinite(lapDistance)) distance += lapDistance;
        if (Number.isFinite(lapTimer)) timer += lapTimer;
        if (Number.isFinite(hr) && Number.isFinite(lapTimer) && lapTimer > 0) {
          hrSum += hr * lapTimer;
          hrWeight += lapTimer;
        }
        if (Number.isFinite(cadence) && Number.isFinite(lapTimer) && lapTimer > 0) {
          cadenceSum += cadence * lapTimer;
          cadenceWeight += lapTimer;
        }
        if (Number.isFinite(lapStrokes)) strokes += lapStrokes;
        if (Number.isFinite(activeLengths) && activeLengths > 0) {
          swolfTimer += Number.isFinite(lapTimer) ? lapTimer : 0;
          swolfStrokes += Number.isFinite(lapStrokes) ? lapStrokes : 0;
          swolfLengths += activeLengths;
        }
      }
      const set = (metric, text) => {
        const cell = document.querySelector(
          '.summary-row [data-sum-swim="' + swim + '"][data-sum-metric="' + metric + '"]',
        );
        if (cell) cell.textContent = text;
      };
      if (!visible) {
        for (const metric of ['dist', 'time', 'pace', 'strokes', 'swolf', 'hr', 'cadence']) {
          set(metric, '—');
        }
        continue;
      }
      set('dist', distance > 0 ? String(Math.round(distance)) : '—');
      set('time', timer > 0 ? fmtDuration(timer) : '—');
      set('pace', distance > 0 && timer > 0 ? fmtPace((timer / distance) * 100) : '—');
      set('strokes', strokes > 0 ? String(Math.round(strokes)) : '—');
      set('swolf', openWater
        ? '—'
        : (swolfLengths > 0
          ? String(Math.round((swolfTimer + swolfStrokes) / swolfLengths)) : '—'));
      set('hr', hrWeight > 0 ? String(Math.round(hrSum / hrWeight)) : '—');
      set('cadence', cadenceWeight > 0
        ? String(Math.round((cadenceSum / cadenceWeight) * 2)) : '—');
    }
  };

  const filters = [...document.querySelectorAll('[data-interval-filter]')];
  const apply = () => {
    const hidden = new Set(filters.filter((input) => !input.checked)
      .map((input) => input.dataset.intervalFilter));
    for (const row of document.querySelectorAll('[data-interval-type]')) {
      row.hidden = hidden.has(row.dataset.intervalType);
    }
    updateSummaries(hidden);
  };
  filters.forEach((input) => input.addEventListener('change', apply));
  apply();
  const columnFilters = [...document.querySelectorAll('[data-column-filter]')];
  const applyColumns = () => {
    const hidden = new Set(columnFilters.filter((input) => !input.checked)
      .map((input) => input.dataset.columnFilter));
    for (const cell of document.querySelectorAll('[data-col]')) {
      cell.hidden = hidden.has(cell.dataset.col);
    }
  };
  columnFilters.forEach((input) => input.addEventListener('change', applyColumns));
  applyColumns();
  document.querySelectorAll('table.selectable tbody tr').forEach((row) => {
    row.addEventListener('click', (event) => {
      if (row.classList.contains('summary-row')) return;
      if (event.target.closest('a, button, input, select')) return;
      const key = row.dataset.syncRow;
      if (!key) {
        row.classList.toggle('is-selected');
        return;
      }
      const group = [...document.querySelectorAll(
        'table.selectable tbody tr[data-sync-row="' + key + '"]',
      )];
      const selected = group.some((entry) => entry.classList.contains('is-selected'));
      document.querySelectorAll('table.selectable tbody tr.is-selected')
        .forEach((entry) => entry.classList.remove('is-selected'));
      if (!selected) {
        group.forEach((entry) => entry.classList.add('is-selected'));
      }
    });
  });

  document.querySelectorAll('.template-select').forEach((select) => {
    select.addEventListener('change', () => {
      if (window.opener && typeof window.opener.applyWorkoutTemplate === 'function') {
        window.opener.applyWorkoutTemplate(
          select.dataset.activityKey, select.value, 'swim',
        );
      }
    });
  });
})();
</script>
<script>${focusPlotScript()}</script>
${swimMap.script}
</body></html>`;
}
