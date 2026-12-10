import { escapeHtml } from './format.js';
import { applyDefaultAxisBounds } from './plot-axis.js';

const WIDTH = 1200;
const HEIGHT = 180;
const PAD = { left: 56, right: 14, top: 12, bottom: 28 };
const PLOT_WIDTH = WIDTH - PAD.left - PAD.right;
const PLOT_HEIGHT = HEIGHT - PAD.top - PAD.bottom;
const MAX_POINTS = 360;
let plotClipCounter = 0;

export function clockLabel(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

export function paceLabel(secondsPerUnit) {
  if (!Number.isFinite(secondsPerUnit) || secondsPerUnit <= 0) return '—';
  const total = Math.round(secondsPerUnit);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function numberLabel(value) {
  return Number.isFinite(value) ? String(Math.round(value)) : '—';
}

export function decimalLabel(value) {
  return Number.isFinite(value) ? value.toFixed(1) : '—';
}

export function intervalsWithTimes(intervals) {
  let cursor = 0;
  let distanceCursor = 0;
  const result = [];
  for (const interval of Array.isArray(intervals) ? intervals : []) {
    if (!interval) continue;
    const explicitStart = Number(interval.start);
    const explicitEnd = Number(interval.end);
    const timer = Number(interval.timer);
    const start = Number.isFinite(explicitStart) ? explicitStart : cursor;
    let end = Number.isFinite(explicitEnd) ? explicitEnd : start;
    if (!Number.isFinite(explicitEnd) && Number.isFinite(timer) && timer > 0) {
      end = start + timer;
    }
    if (end > start) {
      const distanceKnown = Number.isFinite(interval.distance);
      const distance = distanceKnown ? Math.max(0, interval.distance) : 0;
      result.push({
        type: interval.type,
        start,
        end,
        distance,
        distanceKnown,
        startDistance: distanceCursor,
        endDistance: distanceCursor + distance,
      });
      cursor = end;
      distanceCursor += distance;
    }
  }
  return result;
}

function distanceFromProfile(profile, time) {
  if (!profile.length) return null;
  if (time <= profile[0].start) return profile[0].d0;
  for (const segment of profile) {
    if (time <= segment.end) {
      if (time <= segment.start) return segment.d0;
      const span = segment.end - segment.start;
      return span > 0
        ? segment.d0 + ((time - segment.start) / span) * (segment.d1 - segment.d0)
        : segment.d1;
    }
  }
  return profile[profile.length - 1].d1;
}

function polylineGapLimit(points) {
  if (!points || points.length < 2) return 30;
  const gaps = [];
  for (let index = 1; index < points.length; index += 1) {
    const dt = points[index].t - points[index - 1].t;
    if (dt > 0) gaps.push(dt);
  }
  if (!gaps.length) return 30;
  gaps.sort((a, b) => a - b);
  return Math.max(30, gaps[Math.floor(gaps.length / 2)] * 4);
}

function smoothValues(raw, points, seconds) {
  if (!seconds || !raw.length || !points.length) {
    return points.map((point) => point.v);
  }
  const half = seconds / 2;
  const values = new Array(points.length);
  let left = 0;
  let right = 0;
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const center = points[index].t;
    while (right < raw.length && raw[right].t <= center + half) {
      sum += raw[right].v;
      right += 1;
    }
    while (left < raw.length && raw[left].t < center - half) {
      sum -= raw[left].v;
      left += 1;
    }
    values[index] = right > left ? sum / (right - left) : points[index].v;
  }
  return values;
}

export function buildFocusPlots({
  series = [],
  metrics = [],
  typeColors = {},
  colors,
  title = 'Plots',
  sport = 'generic',
  vo2max = null,
} = {}) {
  const validSeries = (Array.isArray(series) ? series : [])
    .map((item) => {
      const samples = (Array.isArray(item?.samples) ? item.samples : [])
        .filter((sample) => sample && Number.isFinite(sample.elapsed));
      const intervals = Array.isArray(item?.intervals) ? item.intervals : [];
      let cumulative = 0;
      const profile = [];
      for (const interval of intervals) {
        const start = Number(interval.start);
        const end = Number(interval.end);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
        const distance = Number.isFinite(interval.distance)
          ? Math.max(0, interval.distance)
          : 0;
        profile.push({
          start,
          end,
          d0: cumulative,
          d1: cumulative + distance,
        });
        cumulative += distance;
      }
      return {
        name: String(item?.name || ''),
        date: String(item?.date || ''),
        indoor: Boolean(item?.indoor),
        maxHr: Number.isFinite(item?.maxHr) ? item.maxHr : null,
        color: item?.color || '#4DABF7',
        dash: Array.isArray(item?.dash) ? item.dash : [],
        samples,
        intervals,
        profile,
        profileTotal: cumulative,
        hasSampleDistance: samples.some(
          (sample) => Number.isFinite(sample.dist) && sample.dist > 0,
        ),
      };
    })
    .filter((item) => item.samples.length);

  if (!validSeries.length) return '';

  const availableMetrics = (Array.isArray(metrics) ? metrics : []).filter((metric) => (
    metric
    && typeof metric.value === 'function'
    && validSeries.some((item) => item.samples.some(
      (sample) => Number.isFinite(metric.value(sample)),
    ))
  ));
  if (!availableMetrics.length) return '';

  let maxTime = 1;
  for (const item of validSeries) {
    for (const sample of item.samples) maxTime = Math.max(maxTime, sample.elapsed);
    for (const interval of item.intervals) {
      const end = Number(interval.end);
      if (Number.isFinite(end)) maxTime = Math.max(maxTime, end);
    }
  }

  let maxDistance = 0;
  for (const item of validSeries) {
    if (item.hasSampleDistance) {
      for (const sample of item.samples) {
        if (Number.isFinite(sample.dist)) maxDistance = Math.max(maxDistance, sample.dist);
      }
    }
    maxDistance = Math.max(maxDistance, item.profileTotal);
  }
  const hasDistance = maxDistance > 0;
  const missingDistanceCount = validSeries.filter(
    (item) => !(item.hasSampleDistance || item.profileTotal > 0),
  ).length;
  const allHaveDistance = missingDistanceCount === 0;
  const allIndoor = validSeries.length > 0 && validSeries.every((item) => item.indoor);
  const defaultToTime = !allHaveDistance || allIndoor;

  const figures = availableMetrics.map((metric) => {
    const timeKey = metric.xTime || 'elapsed';
    const distKey = metric.xDist || 'dist';
    const localX = timeKey !== 'elapsed' || distKey !== 'dist';
    const pointsBySeries = validSeries.map((item) => {
      const raw = [];
      for (const sample of item.samples) {
        const value = metric.value(sample);
        const xTime = sample[timeKey];
        if (!Number.isFinite(value) || !Number.isFinite(xTime)) continue;
        let distance = null;
        if (Number.isFinite(sample[distKey])) {
          distance = sample[distKey];
        } else if (!localX && !item.hasSampleDistance && item.profile.length) {
          distance = distanceFromProfile(item.profile, sample.elapsed);
        }
        raw.push({
          t: xTime,
          v: value,
          d: distance,
        });
      }
      let points = raw;
      if (points.length > MAX_POINTS) {
        const stride = Math.ceil(points.length / MAX_POINTS);
        points = points.filter((_, index) => index % stride === 0 || index === points.length - 1);
      }
      return {
        item,
        raw,
        points,
        smooth: {
          5: smoothValues(raw, points, 5),
          15: smoothValues(raw, points, 15),
          30: smoothValues(raw, points, 30),
        },
      };
    });

    let figureMaxTime = 1;
    let figureMaxDistance = 0;
    for (const entry of pointsBySeries) {
      for (const point of entry.raw) {
        if (Number.isFinite(point.t)) figureMaxTime = Math.max(figureMaxTime, point.t);
        if (Number.isFinite(point.d)) figureMaxDistance = Math.max(figureMaxDistance, point.d);
      }
    }
    if (!localX) {
      figureMaxTime = maxTime;
      figureMaxDistance = maxDistance;
    }

    let min = Infinity;
    let max = -Infinity;
    const minFilter = Number.isFinite(metric.defaultMin) ? metric.defaultMin : -Infinity;
    const maxFilter = Number.isFinite(metric.defaultMax) ? metric.defaultMax : Infinity;
    for (const entry of pointsBySeries) {
      for (const point of entry.raw) {
        if (point.v < minFilter || point.v > maxFilter) continue;
        if (point.v < min) min = point.v;
        if (point.v > max) max = point.v;
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return '';

    const dataMin = min;
    const dataMax = max;
    if (min === max) {
      const bump = Math.abs(min) * 0.05 || 1;
      min -= bump;
      max += bump;
    }
    const pad = (max - min) * 0.06 || 1;
    if (metric.minZero) min = 0;
    else min -= pad;
    max += pad;
    const bounds = applyDefaultAxisBounds(metric, dataMin, dataMax, min, max);
    min = bounds.min;
    max = bounds.max;
    const range = max - min || 1;

    const xFor = (seconds) => (
      PAD.left
      + (Math.max(0, Math.min(figureMaxTime, seconds)) / figureMaxTime) * PLOT_WIDTH
    );
    const yFor = (value) => (
      PAD.top
      + (metric.invert
        ? (value - min) / range
        : (max - value) / range) * PLOT_HEIGHT
    );

    const overlays = [];
    for (const [seriesIndex, item] of validSeries.entries()) {
      for (const interval of item.intervals) {
        const start = Number(interval.start);
        const end = Number(interval.end);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
        const x1 = xFor(start);
        const x2 = xFor(end);
        if (x2 <= x1) continue;
        const type = String(interval.type || '');
        const fill = typeColors[type] || '#94a3b8';
        overlays.push(`<rect class="plot-overlay" data-plot-type="${escapeHtml(type)}"`
          + ` data-plot-series="${seriesIndex}"`
          + ` x="${x1.toFixed(1)}" y="${PAD.top}" width="${(x2 - x1).toFixed(1)}"`
          + ` height="${PLOT_HEIGHT}" fill="${fill}" opacity="0.15"></rect>`);
      }
    }

    const lines = [];
    for (const [seriesIndex, entry] of pointsBySeries.entries()) {
      const segments = [];
      let current = [];
      let lastTime = null;
      const gapLimit = polylineGapLimit(entry.points);
      for (const point of entry.points) {
        if (lastTime !== null && point.t - lastTime > gapLimit) {
          if (current.length > 1) segments.push(current);
          current = [];
        }
        current.push(point);
        lastTime = point.t;
      }
      if (current.length > 1) segments.push(current);
      for (const segment of segments) {
        const coords = segment.map((point) => (
          `${xFor(point.t).toFixed(1)},${yFor(point.v).toFixed(1)}`
        )).join(' ');
        const dashAttr = entry.item.dash.length
          ? ` stroke-dasharray="${entry.item.dash.join(' ')}"`
          : '';
        lines.push(`<polyline points="${coords}" fill="none" stroke="${entry.item.color}"`
          + ` data-plot-series="${seriesIndex}"`
          + ' stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"'
          + `${dashAttr} vector-effect="non-scaling-stroke"></polyline>`);
      }
    }

    const grid = [];
    for (let index = 0; index <= 3; index += 1) {
      const fraction = index / 3;
      const y = PAD.top + fraction * PLOT_HEIGHT;
      const value = metric.invert ? min + fraction * range : max - fraction * range;
      grid.push(`<line x1="${PAD.left}" y1="${y.toFixed(1)}"`
        + ` x2="${WIDTH - PAD.right}" y2="${y.toFixed(1)}"></line>`);
      grid.push(`<text class="plot-axis" x="${PAD.left - 8}" y="${(y + 3).toFixed(1)}"`
        + ` text-anchor="end">${escapeHtml(metric.format(value))}</text>`);
    }

    const xAxis = [0, 0.5, 1].map((fraction) => {
      const x = PAD.left + fraction * PLOT_WIDTH;
      const anchor = fraction === 0 ? 'start' : (fraction === 1 ? 'end' : 'middle');
      return `<text class="plot-axis" x="${x.toFixed(1)}"`
        + ` y="${PAD.top + PLOT_HEIGHT + 16}"`
        + ` text-anchor="${anchor}">${escapeHtml(clockLabel(figureMaxTime * fraction))}</text>`;
    }).join('');

    const plotFormat = metric.plotFormat || 'integer';
    const inputType = plotFormat === 'pace' ? 'text' : 'number';
    const minPlaceholder = plotFormat === 'pace' ? 'm:ss' : 'min';
    const maxPlaceholder = plotFormat === 'pace' ? 'm:ss' : 'max';
    const payload = {
      key: metric.key,
      maxTime: figureMaxTime,
      maxDistance: figureMaxDistance,
      invert: Boolean(metric.invert),
      format: plotFormat,
      unit: metric.unit || '',
      defaultMin: min,
      defaultMax: max,
      vo2max,
      plot: {
        width: WIDTH,
        left: PAD.left,
        right: PAD.right,
        top: PAD.top,
        height: PLOT_HEIGHT,
      },
      series: pointsBySeries.map((entry) => ({
        name: entry.item.name,
        date: entry.item.date,
        maxHr: entry.item.maxHr,
        color: entry.item.color,
        dash: entry.item.dash,
        intervals: entry.item.intervals.map((interval) => ({
          type: String(interval.type || ''),
          start: Number(interval.start),
          end: Number(interval.end),
          distance: Number(interval.distance) || 0,
          distanceKnown: Boolean(interval.distanceKnown),
          startDistance: Number(interval.startDistance),
          endDistance: Number(interval.endDistance),
          color: typeColors[String(interval.type || '')] || '#94a3b8',
        })).filter((interval) => (
          Number.isFinite(interval.start)
          && Number.isFinite(interval.end)
          && interval.end > interval.start
        )),
        points: entry.points.map((point) => [
          Number(point.t.toFixed(2)),
          Number(point.v.toFixed(4)),
          Number.isFinite(point.d) ? Number(point.d.toFixed(1)) : null,
        ]),
        raw: entry.raw.length > entry.points.length
          ? entry.raw.map((point) => [
            Number(point.t.toFixed(2)),
            Number(point.v.toFixed(4)),
            Number.isFinite(point.d) ? Number(point.d.toFixed(1)) : null,
          ])
          : null,
        smooth: {
          5: entry.smooth[5].map((value) => Number(value.toFixed(4))),
          15: entry.smooth[15].map((value) => Number(value.toFixed(4))),
          30: entry.smooth[30].map((value) => Number(value.toFixed(4))),
        },
        statsSamples: entry.item.samples.map((sample) => [
          Number.isFinite(sample.elapsed) ? Number(sample.elapsed.toFixed(2)) : null,
          Number.isFinite(sample.dist) ? Number(sample.dist.toFixed(1)) : null,
          Number.isFinite(sample.hr) ? Number(sample.hr.toFixed(1)) : null,
          Number.isFinite(sample.power) ? Number(sample.power.toFixed(1)) : null,
          Number.isFinite(sample.speed) ? Number(sample.speed.toFixed(4)) : null,
          Number.isFinite(sample.cad) ? Number(sample.cad.toFixed(1)) : null,
          Number.isFinite(sample.alt) ? Number(sample.alt.toFixed(1)) : null,
        ]),
      })),
    };
    const payloadJson = JSON.stringify(payload).replace(/</g, '\\u003c');
    const clipId = `plot-clip-${plotClipCounter++}`;
    const missingData = pointsBySeries
      .filter((entry) => entry.raw.length === 0)
      .map((entry) => {
        const date = String(entry.item.date || '').slice(0, 10);
        return date ? `${entry.item.name} (${date})` : entry.item.name;
      })
      .filter(Boolean);
    const missingNote = missingData.length
      ? `<p class="plot-missing">No ${escapeHtml(metric.label)} data: ${missingData.map(escapeHtml).join(', ')}</p>`
      : '';

    return `<figure class="plot-figure" data-plot-panel="${escapeHtml(metric.key)}">`
      + `<figcaption><span>${escapeHtml(metric.label)}</span>`
      + '<span class="plot-range">'
      + `<input class="plot-min" type="${inputType}" step="any" inputmode="decimal"`
      + ` placeholder="${minPlaceholder}" aria-label="${escapeHtml(metric.label)} minimum"`
      + ' title="Blank for automatic scale">'
      + `<input class="plot-max" type="${inputType}" step="any" inputmode="decimal"`
      + ` placeholder="${maxPlaceholder}" aria-label="${escapeHtml(metric.label)} maximum"`
      + ' title="Blank for automatic scale">'
      + `<span class="plot-unit">${escapeHtml(metric.unit || '')}</span>`
      + '</span></figcaption>'
      + `<svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img"`
      + ` aria-label="${escapeHtml(metric.label)}">`
      + `<defs><clipPath id="${clipId}"><rect x="${PAD.left}" y="${PAD.top}"`
      + ` width="${PLOT_WIDTH}" height="${PLOT_HEIGHT}"></rect></clipPath></defs>`
      + `<g class="plot-grid">${grid.join('')}</g>`
      + `<g class="plot-overlays" clip-path="url(#${clipId})">${overlays.join('')}</g>`
      + `<g class="plot-lines" clip-path="url(#${clipId})">${lines.join('')}</g>`
      + '<g class="plot-selection-layer"></g>'
      + '<g class="plot-playback-lines"></g>'
      + `<g class="plot-xaxis">${xAxis}</g>`
      + `<line class="plot-cursor" x1="${PAD.left}" y1="${PAD.top}"`
      + ` x2="${PAD.left}" y2="${PAD.top + PLOT_HEIGHT}" style="display:none"></line>`
      + `<rect class="plot-hit" x="${PAD.left}" y="${PAD.top}"`
      + ` width="${PLOT_WIDTH}" height="${PLOT_HEIGHT}" fill="transparent"`
      + ' pointer-events="all"></rect>'
      + '</svg>'
      + missingNote
      + '<div class="plot-tooltip" hidden></div>'
      + `<script type="application/json" class="plot-data">${payloadJson}</script>`
      + '</figure>';
  }).filter(Boolean);

  if (!figures.length) return '';

  const controls = availableMetrics.map((metric) => (
    `<label class="column-filter"><input type="checkbox" data-plot-metric="${escapeHtml(metric.key)}" checked> `
    + `${escapeHtml(metric.short || metric.label)}</label>`
  )).join('');
  const legend = validSeries.map((item, index) => {
    const dash = item.dash.length
      ? ` stroke-dasharray="${item.dash.join(' ')}"`
      : '';
    return `<label class="plot-legend-item" data-plot-series-item="${index}">`
      + `<input type="checkbox" data-plot-series-toggle="${index}" checked>`
      + `<svg class="plot-swatch-line" viewBox="0 0 24 6" aria-hidden="true">`
      + `<line x1="1" y1="3" x2="23" y2="3" stroke="${item.color}"`
      + ` stroke-width="2"${dash}></line></svg>`
      + `<span>${escapeHtml(item.name)}</span></label>`;
  }).join('');
  const axisNote = hasDistance && !allHaveDistance
    ? '<span class="plot-axis-note">' + missingDistanceCount + ' '
      + (missingDistanceCount === 1 ? 'activity has' : 'activities have')
      + ' no distance data</span>'
    : (allIndoor
      ? '<span class="plot-axis-note">Indoor activities: distance is approximate</span>'
      : '');
  const distanceDisabled = allHaveDistance
    ? ''
    : (hasDistance
      ? ' disabled title="Elapsed time: at least one activity has no distance samples"'
      : ' disabled title="No distance samples"');
  const axisSwitch = '<span class="plot-axis-switch" role="group" aria-label="Plot x-axis">'
    + '<span class="filter-label">X-axis</span>'
    + `<button type="button" class="plot-axis-btn${defaultToTime ? ' is-active' : ''}" data-plot-axis="time" aria-pressed="${defaultToTime ? 'true' : 'false'}">Elapsed time</button>`
    + `<button type="button" class="plot-axis-btn${defaultToTime ? '' : ' is-active'}" data-plot-axis="distance" aria-pressed="${defaultToTime ? 'false' : 'true'}"${distanceDisabled}>Distance</button>`
    + axisNote
    + '</span>';
  const overlayToggle = '<label class="column-filter"><input type="checkbox"'
    + ' data-plot-overlays checked> Overlays</label>';
  const smoothingSelect = '<label class="plot-smoothing">'
    + '<span class="filter-label">Smoothing</span>'
    + '<select data-plot-smoothing aria-label="Plot smoothing">'
    + '<option value="0">Raw</option>'
    + '<option value="5">5 s</option>'
    + '<option value="15" selected>15 s</option>'
    + '<option value="30">30 s</option>'
    + '</select></label>';

  return `<section class="panel plot-panel" data-sport="${escapeHtml(sport)}"`
    + ` data-default-axis="${defaultToTime ? 'time' : 'distance'}">`
    + '<div class="plot-head"><div>'
    + `<h2>${escapeHtml(title)}</h2>`
    + '<p class="sub">Interval bands follow the table type filters. Drag across a plot to select a range; scroll to zoom; double-click to reset; hover for values; leave a Y box blank for automatic scaling.</p>'
    + '</div><div class="plot-controls">' + axisSwitch
    + smoothingSelect
    + '<span class="filter-label">Plots</span>'
    + `${controls}${overlayToggle}</div></div>`
    + `<div class="plot-legend">${legend}</div>`
    + `<div class="plot-stack">${figures.join('')}</div>`
    + '<div class="selection-stats" hidden><div class="selection-stats-inner">'
    + '<h2>Selection stats</h2>'
    + '<div class="table-wrap"><table class="selection-table">'
    + '<thead></thead><tbody></tbody></table></div></div></div>'
    + '</section>';
}

export function focusPlotCss(colors) {
  return `
.plot-head { display:flex; align-items:flex-start; justify-content:space-between;
  gap:8px 16px; flex-wrap:wrap; }
.plot-controls { display:flex; gap:6px 10px; flex-wrap:wrap; align-items:center;
  color:${colors.muted}; font-size:10px; }
.plot-controls .column-filter {
  display:flex; align-items:center; gap:5px; position:relative;
  min-height:22px; padding:2px 7px; border:1px solid ${colors.border};
  border-radius:999px; background:transparent; color:${colors.muted};
  white-space:nowrap; cursor:pointer; line-height:1.2; }
.plot-controls .column-filter::before {
  content:""; display:flex; align-items:center; justify-content:center;
  flex:0 0 12px; width:12px; height:12px; font-size:9px; line-height:1;
  border:1px solid currentColor; border-radius:4px; opacity:.7; }
.plot-controls .column-filter:has(input:checked) {
  color:${colors.text}; border-color:${colors.muted}; background:${colors.panel2}; }
.plot-controls .column-filter:has(input:checked)::before {
  content:"✓"; color:${colors.panel}; background:${colors.text};
  border-color:${colors.text}; opacity:1; }
.plot-controls .column-filter:focus-within {
  outline:1px solid ${colors.text}; outline-offset:1px; }
.plot-controls .column-filter input {
  position:absolute; width:1px; height:1px; opacity:0; pointer-events:none; }
.plot-axis-switch { display:inline-flex; align-items:center; gap:3px; }
.plot-axis-note { color:${colors.muted}; font-size:9px; }
.plot-axis-btn { border:1px solid ${colors.border}; background:transparent;
  color:${colors.muted}; border-radius:999px; padding:1px 7px; font:inherit;
  font-size:10px; cursor:pointer; }
.plot-axis-btn.is-active { color:${colors.text}; background:${colors.panel2};
  border-color:${colors.muted}; }
.plot-axis-btn:disabled { opacity:.4; cursor:default; }
.plot-smoothing { display:inline-flex; align-items:center; gap:3px;
  position:relative; white-space:nowrap; }
.plot-smoothing select { appearance:none; -webkit-appearance:none;
  box-sizing:border-box; min-width:58px; height:22px; padding:1px 18px 1px 7px;
  border:1px solid ${colors.border}; border-radius:999px;
  background:${colors.panel2}; color:${colors.text}; font:inherit;
  font-size:10px; line-height:1.2; cursor:pointer; }
.plot-smoothing::after { content:""; position:absolute; right:7px; top:50%;
  width:0; height:0; border-left:3px solid transparent;
  border-right:3px solid transparent; border-top:4px solid ${colors.muted};
  transform:translateY(-1px); pointer-events:none; }
.plot-smoothing select:focus { outline:1px solid ${colors.text}; outline-offset:1px; }
.plot-legend { display:flex; flex-direction:column; align-items:flex-start;
  gap:4px; margin:6px 0 8px; color:${colors.muted}; font-size:10px; }
.plot-legend-item { display:inline-flex; align-items:center; gap:6px;
  cursor:pointer; line-height:1.4; }
.plot-legend-item input { margin:0; accent-color:${colors.text}; }
.plot-legend-item .plot-swatch-line { margin-right:0; }
.plot-legend-item.is-off { opacity:.45; }
.plot-swatch { display:inline-block; width:12px; height:3px; border-radius:2px;
  margin-right:5px; vertical-align:2px; }
.plot-swatch-line { width:24px; height:6px; margin-right:5px; vertical-align:middle; }
.plot-figure { position:relative; margin:0 0 10px; }
.plot-missing { margin:2px 0 0; color:${colors.muted}; font-size:9px; line-height:1.3; }
.plot-figure:last-child { margin-bottom:0; }
.plot-figure figcaption { display:flex; align-items:center; justify-content:space-between;
  gap:10px; flex-wrap:wrap; color:${colors.muted}; font-size:10px;
  text-transform:uppercase; letter-spacing:.05em; }
.plot-range { display:inline-flex; align-items:center; gap:4px;
  text-transform:none; letter-spacing:0; }
.plot-range input { width:62px; padding:2px 4px; border:1px solid ${colors.border};
  border-radius:5px; background:${colors.panel2}; color:${colors.text};
  font-size:10px; font-variant-numeric:tabular-nums; }
.plot-range input:focus { outline:1px solid ${colors.text}; outline-offset:0; }
.plot-figure.is-range-error .plot-range input { border-color:#fb7185; }
.plot-unit { color:${colors.muted}; font-size:10px; white-space:nowrap; }
.plot-figure svg { display:block; width:100%; height:auto; touch-action:none; }
.plot-figure.is-hidden { display:none; }
.plot-overlay.is-hidden { display:none; }
.plot-panel.is-overlays-off .plot-overlay { display:none; }
.plot-grid line { stroke:${colors.border}; stroke-width:1; }
.plot-axis { fill:${colors.muted}; font-size:10px; font-variant-numeric:tabular-nums; }
.plot-cursor { stroke:${colors.muted}; stroke-width:1; stroke-dasharray:3 3;
  pointer-events:none; }
.plot-selection { fill:rgba(77,171,247,0.16); stroke:#4dabf7; stroke-width:1;
  pointer-events:none; }
.plot-playback-line { stroke-width:1.4; stroke-dasharray:2 3; opacity:.9;
  pointer-events:none; }
.plot-hit { cursor:crosshair; touch-action:none; }
.selection-stats { margin-top:14px; padding-top:10px; border-top:1px solid ${colors.border}; }
.selection-stats[hidden] { display:none; }
.selection-stats-inner { width:max-content; max-width:100%; margin:0 auto; }
.selection-stats h2 { margin:0 0 6px; font-size:12px; }
.selection-table { width:max-content; border-collapse:collapse; font-size:11px;
  font-variant-numeric:tabular-nums; }
.selection-table th, .selection-table td { padding:7px 8px;
  border-bottom:1px solid ${colors.border}; text-align:right; white-space:nowrap; }
.selection-table th:first-child, .selection-table td:first-child {
  text-align:left; }
.selection-table .date-cell { text-align:left; color:${colors.muted}; }
.selection-table thead th { color:${colors.muted}; font-size:9px;
  text-transform:uppercase; letter-spacing:.05em; vertical-align:top; }
.selection-table .th-unit { display:block; margin-top:2px; color:${colors.muted};
  font-size:9px; font-weight:400; text-transform:none; letter-spacing:0; }
.selection-table .row-name { display:inline-flex; align-items:center; gap:5px; }
.selection-table .row-name i { width:9px; height:9px; border-radius:50%; }
.plot-tooltip { position:absolute; z-index:5; min-width:150px; max-width:280px;
  padding:8px 10px; background:${colors.panel2}; border:1px solid ${colors.border};
  border-radius:8px; box-shadow:0 8px 24px rgba(0,0,0,.25);
  color:${colors.text}; font-size:10px; pointer-events:none; }
.plot-tooltip[hidden] { display:none; }
.plot-tip-time { color:${colors.muted}; font-weight:650; margin-bottom:4px;
  font-variant-numeric:tabular-nums; }
.plot-tip-row { display:flex; align-items:center; gap:6px; padding:1px 0; }
.plot-tip-row span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.plot-tip-row b { margin-left:auto; font-variant-numeric:tabular-nums;
  white-space:nowrap; }
`;
}

export function focusPlotScript() {
  return `
(() => {
  const metricInputs = [...document.querySelectorAll('[data-plot-metric]')];
  const applyMetrics = () => {
    const shown = new Set(metricInputs.filter((input) => input.checked)
      .map((input) => input.dataset.plotMetric));
    for (const panel of document.querySelectorAll('[data-plot-panel]')) {
      panel.classList.toggle('is-hidden', !shown.has(panel.dataset.plotPanel));
    }
  };
  metricInputs.forEach((input) => input.addEventListener('change', applyMetrics));
  applyMetrics();

  const typeInputs = [...document.querySelectorAll('[data-interval-filter]')];
  const applyTypes = () => {
    const hidden = new Set(typeInputs.filter((input) => !input.checked)
      .map((input) => input.dataset.intervalFilter));
    for (const overlay of document.querySelectorAll('[data-plot-type]')) {
      overlay.classList.toggle('is-hidden', hidden.has(overlay.dataset.plotType));
    }
  };
  // A rowspan lap cell only exists on its group's first row. Hiding that row
  // via an interval filter would drop the cell and shift the rest of the group
  // one column left, so the cell moves to the first visible row with a matching
  // rowspan after every filter change.
  const relayoutLapGroups = () => {
    for (const table of document.querySelectorAll('.interval-table, .lap-table')) {
      const groups = new Map();
      for (const row of table.querySelectorAll('tbody tr.activity-row')) {
        const key = row.dataset.syncRow;
        if (!key || !key.startsWith('lap-')) continue;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
      }
      for (const [key, rows] of groups) {
        for (const row of rows) {
          const first = row.firstElementChild;
          if (first && first.classList.contains('lap-num')) first.remove();
          row.classList.remove('lap-end');
        }
        const visible = rows.filter((row) => !row.hidden);
        if (!visible.length) continue;
        const cell = document.createElement('td');
        cell.className = 'lap-num';
        cell.rowSpan = visible.length;
        cell.textContent = String(Number(key.slice(4)) + 1);
        visible[0].prepend(cell);
        visible[visible.length - 1].classList.add('lap-end');
      }
    }
  };
  typeInputs.forEach((input) => input.addEventListener('change', () => {
    applyTypes();
    relayoutLapGroups();
  }));
  applyTypes();
  relayoutLapGroups();

  const overlayToggle = document.querySelector('[data-plot-overlays]');
  if (overlayToggle) {
    const applyOverlays = () => {
      const panel = document.querySelector('.plot-panel');
      if (panel) panel.classList.toggle('is-overlays-off', !overlayToggle.checked);
    };
    overlayToggle.addEventListener('change', applyOverlays);
    applyOverlays();
  }

  const seriesToggles = [...document.querySelectorAll('[data-plot-series-toggle]')];
  const seriesVisible = seriesToggles.map((input) => input.checked);
  const applyLegendState = () => {
    seriesToggles.forEach((input, index) => {
      const item = input.closest('[data-plot-series-item]');
      if (item) item.classList.toggle('is-off', !seriesVisible[index]);
    });
  };
  seriesToggles.forEach((input, index) => {
    input.addEventListener('change', () => {
      seriesVisible[index] = input.checked;
      applyLegendState();
      for (const state of plotStates) state.render();
    });
  });
  applyLegendState();

  const distanceAxisButton = document.querySelector('[data-plot-axis="distance"]');
  const plotDefaultAxis = document.querySelector('.plot-panel')?.dataset.defaultAxis || 'distance';
  let axisMode = plotDefaultAxis === 'time' || !distanceAxisButton || distanceAxisButton.disabled
    ? 'time' : 'distance';
  let selection = null;
  let drag = null;
  let playbackTime = 0;
  const plotViews = new Map();
  const viewKey = (data, useDistance) => (
    (useDistance ? 'distance' : 'time') + ':' + (useDistance ? data.maxDistance : data.maxTime)
  );
  const fullView = (data, useDistance) => ({
    min: 0,
    max: useDistance ? data.maxDistance : data.maxTime,
  });
  const viewFor = (data, useDistance) => (
    plotViews.get(viewKey(data, useDistance)) || fullView(data, useDistance)
  );
  const plotPanel = document.querySelector('.plot-panel');
  const sport = plotPanel?.dataset.sport || 'generic';
  const statsBox = plotPanel?.querySelector('.selection-stats');
  const statsHead = statsBox?.querySelector('thead');
  const statsBody = statsBox?.querySelector('tbody');
  const hasPlayback = Boolean(document.getElementById('time-slider'));
  const NS = 'http://www.w3.org/2000/svg';
  const makeSvg = (name, attrs) => {
    const element = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs || {})) {
      element.setAttribute(key, value);
    }
    return element;
  };
  const clock = (seconds) => {
    const total = Math.max(0, Math.round(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    return hours
      ? hours + ':' + String(minutes).padStart(2, '0') + ':' + String(secs).padStart(2, '0')
      : minutes + ':' + String(secs).padStart(2, '0');
  };
  const formatDistance = (meters, max) => {
    if (!Number.isFinite(meters)) return '\\u2014';
    if (max < 2000) return Math.round(meters) + ' m';
    return (meters / 1000).toFixed(max < 20000 ? 1 : 0) + ' km';
  };
  const formatValue = (value, format) => {
    if (!Number.isFinite(value)) return '\\u2014';
    if (format === 'pace') {
      const total = Math.round(value);
      return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
    }
    if (format === 'decimal') return value.toFixed(1);
    return String(Math.round(value));
  };
  const parseAxis = (text, format) => {
    const value = String(text || '').trim();
    if (!value) return null;
    if (format === 'pace') {
      const parts = value.split(':');
      if (parts.length === 2) {
        const minutes = Number(parts[0]);
        const seconds = Number(parts[1]);
        if (Number.isFinite(minutes) && Number.isFinite(seconds)) {
          return minutes * 60 + seconds;
        }
        return null;
      }
    }
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };
  const nearest = (points, value, axis) => {
    if (!points.length) return null;
    let low = 0;
    let high = points.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (points[middle][axis] < value) low = middle + 1;
      else high = middle;
    }
    const after = points[low];
    const before = points[Math.max(0, low - 1)];
    return Math.abs(before[axis] - value) <= Math.abs(after[axis] - value) ? before : after;
  };
  const plotGapLimit = (points) => {
    if (points.length < 2) return 30;
    const gaps = [];
    for (let index = 1; index < points.length; index += 1) {
      const dt = points[index][0] - points[index - 1][0];
      if (dt > 0) gaps.push(dt);
    }
    if (!gaps.length) return 30;
    gaps.sort((a, b) => a - b);
    return Math.max(30, gaps[Math.floor(gaps.length / 2)] * 4);
  };
  const distanceAt = (series, time) => {
    const points = series.points.filter((point) => Number.isFinite(point[2]));
    if (!points.length) return null;
    if (time <= points[0][0]) return points[0][2];
    if (time >= points[points.length - 1][0]) return points[points.length - 1][2];
    let low = 0;
    let high = points.length - 1;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (points[middle][0] < time) low = middle + 1;
      else high = middle;
    }
    const after = points[low];
    const before = points[low - 1];
    const span = after[0] - before[0];
    return span > 0
      ? before[2] + ((time - before[0]) / span) * (after[2] - before[2])
      : before[2];
  };
  const hasSeriesDistance = (series) => series.points.some(
    (point) => Number.isFinite(point[2]) && point[2] > 0,
  );

  const smoothingSelect = document.querySelector('[data-plot-smoothing]');
  let smoothing = Number(smoothingSelect?.value) || 0;
  const smoothingCache = new WeakMap();
  const smoothPoints = (points, seconds) => {
    if (!seconds || points.length < 2) return points;
    const half = seconds / 2;
    const smoothed = new Array(points.length);
    let left = 0;
    let right = 0;
    let sum = 0;
    for (let index = 0; index < points.length; index += 1) {
      const center = points[index][0];
      while (right < points.length && points[right][0] <= center + half) {
        sum += points[right][1];
        right += 1;
      }
      while (left < points.length && points[left][0] < center - half) {
        sum -= points[left][1];
        left += 1;
      }
      const count = right - left;
      smoothed[index] = [
        center,
        count ? sum / count : points[index][1],
        points[index][2],
      ];
    }
    return smoothed;
  };
  const plottedPoints = (series) => {
    if (!smoothing) return Array.isArray(series.raw) ? series.raw : series.points;
    const cached = smoothingCache.get(series);
    if (cached && cached.smoothing === smoothing) return cached.points;
    const values = series.smooth?.[String(smoothing)];
    const points = Array.isArray(values)
      ? series.points.map((point, index) => [
        point[0],
        values[index] ?? point[1],
        point[2],
      ])
      : smoothPoints(series.points, smoothing);
    smoothingCache.set(series, { smoothing, points });
    return points;
  };

  const plotStates = [];
  for (const figure of document.querySelectorAll('.plot-figure')) {
    const dataEl = figure.querySelector('.plot-data');
    if (!dataEl) continue;
    let data;
    try {
      data = JSON.parse(dataEl.textContent);
    } catch {
      continue;
    }
    const svg = figure.querySelector('svg');
    const grid = figure.querySelector('.plot-grid');
    const overlaysGroup = figure.querySelector('.plot-overlays');
    const lines = figure.querySelector('.plot-lines');
    const xAxisGroup = figure.querySelector('.plot-xaxis');
    const minInput = figure.querySelector('.plot-min');
    const maxInput = figure.querySelector('.plot-max');
    const hit = figure.querySelector('.plot-hit');
    const cursor = figure.querySelector('.plot-cursor');
    const tooltip = figure.querySelector('.plot-tooltip');
    const selectionLayer = figure.querySelector('.plot-selection-layer');
    const playbackLayer = figure.querySelector('.plot-playback-lines');
    if (!svg || !grid || !overlaysGroup || !lines || !xAxisGroup
      || !minInput || !maxInput || !hit || !cursor || !tooltip) {
      continue;
    }

    const render = () => {
      const customMin = parseAxis(minInput.value, data.format);
      const customMax = parseAxis(maxInput.value, data.format);
      let min = customMin === null ? data.defaultMin : customMin;
      let max = customMax === null ? data.defaultMax : customMax;
      let invalid = false;
      if (!(max > min)) {
        invalid = true;
        min = data.defaultMin;
        max = data.defaultMax;
      }
      figure.classList.toggle('is-range-error', invalid);
      const range = max - min || 1;
      const plot = data.plot;
      const useDistance = axisMode === 'distance' && data.maxDistance > 0;
      const view = viewFor(data, useDistance);
      const xMin = view.min;
      const xMax = view.max;
      const plotWidth = plot.width - plot.left - plot.right;
      const xFor = (value) => (
        plot.left
        + ((Math.max(xMin, Math.min(xMax, value)) - xMin) / (xMax - xMin)) * plotWidth
      );
      const yFor = (value) => {
        const y = plot.top + (data.invert
          ? (value - min) / range
          : (max - value) / range) * plot.height;
        return Math.max(plot.top, Math.min(plot.top + plot.height, y));
      };

      grid.replaceChildren();
      for (let index = 0; index <= 3; index += 1) {
        const fraction = index / 3;
        const y = plot.top + fraction * plot.height;
        const value = data.invert ? min + fraction * range : max - fraction * range;
        grid.append(makeSvg('line', {
          x1: plot.left,
          y1: y.toFixed(1),
          x2: plot.width - plot.right,
          y2: y.toFixed(1),
        }));
        const label = makeSvg('text', {
          x: plot.left - 8,
          y: (y + 3).toFixed(1),
          'text-anchor': 'end',
          class: 'plot-axis',
        });
        label.textContent = formatValue(value, data.format);
        grid.append(label);
      }

      xAxisGroup.replaceChildren();
      [0, 0.5, 1].forEach((fraction) => {
        const x = plot.left + fraction * plotWidth;
        const anchor = fraction === 0 ? 'start' : (fraction === 1 ? 'end' : 'middle');
        const label = makeSvg('text', {
          x: x.toFixed(1),
          y: plot.top + plot.height + 16,
          'text-anchor': anchor,
          class: 'plot-axis',
        });
        const value = xMin + (xMax - xMin) * fraction;
        label.textContent = useDistance
          ? formatDistance(value, data.maxDistance)
          : clock(value);
        xAxisGroup.append(label);
      });

      overlaysGroup.replaceChildren();
      for (const [seriesIndex, series] of data.series.entries()) {
        if (!seriesVisible[seriesIndex]) continue;
        for (const interval of series.intervals || []) {
          let x1;
          let x2;
          if (useDistance) {
            if (interval.distanceKnown
              && Number.isFinite(interval.startDistance)
              && Number.isFinite(interval.endDistance)) {
              if (interval.endDistance <= interval.startDistance) continue;
              x1 = xFor(interval.startDistance);
              x2 = xFor(interval.endDistance);
            } else {
              const d1 = distanceAt(series, interval.start);
              const d2 = distanceAt(series, interval.end);
              if (!Number.isFinite(d1) || !Number.isFinite(d2) || d2 <= d1) continue;
              x1 = xFor(d1);
              x2 = xFor(d2);
            }
          } else {
            x1 = xFor(interval.start);
            x2 = xFor(interval.end);
          }
          if (x2 <= x1) continue;
          overlaysGroup.append(makeSvg('rect', {
            class: 'plot-overlay',
            'data-plot-type': interval.type,
            'data-plot-series': String(seriesIndex),
            x: x1.toFixed(1),
            y: plot.top,
            width: (x2 - x1).toFixed(1),
            height: plot.height,
            fill: interval.color,
            opacity: '0.15',
          }));
        }
      }
      applyTypes();

      lines.replaceChildren();
      for (const [seriesIndex, series] of data.series.entries()) {
        if (!seriesVisible[seriesIndex]) continue;
        if (useDistance && !hasSeriesDistance(series)) continue;
        const smoothed = plottedPoints(series);
        const points = smoothed.filter((point) => {
          const x = useDistance ? point[2] : point[0];
          return Number.isFinite(x) && x >= xMin && x <= xMax;
        });
        const segments = [];
        let current = [];
        let lastTime = null;
        const gapLimit = plotGapLimit(points);
        for (const point of points) {
          if (lastTime !== null && point[0] - lastTime > gapLimit) {
            if (current.length > 1) segments.push(current);
            current = [];
          }
          current.push(point);
          lastTime = point[0];
        }
        if (current.length > 1) segments.push(current);
        for (const segment of segments) {
          const coords = segment.map((point) => {
            const x = xFor(useDistance ? point[2] : point[0]);
            return x.toFixed(1) + ',' + yFor(point[1]).toFixed(1);
          }).join(' ');
          const attrs = {
            points: coords,
            fill: 'none',
            stroke: series.color,
            'data-plot-series': String(seriesIndex),
            'stroke-width': '1.6',
            'stroke-linejoin': 'round',
            'stroke-linecap': 'round',
            'vector-effect': 'non-scaling-stroke',
          };
          if (series.dash && series.dash.length) {
            attrs['stroke-dasharray'] = series.dash.join(' ');
          }
          lines.append(makeSvg('polyline', attrs));
        }
      }
      drawSelection();
      drawPlayback(playbackTime);
    };

    minInput.addEventListener('input', render);
    maxInput.addEventListener('input', render);
    render();
    plotStates.push({
      figure, render, svg, data, hit, selectionLayer, playbackLayer,
    });

    hit.addEventListener('pointermove', (event) => {
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = (event.clientX - rect.left) / rect.width * data.plot.width;
      const plotWidth = data.plot.width - data.plot.left - data.plot.right;
      const useDistance = axisMode === 'distance' && data.maxDistance > 0;
      const view = viewFor(data, useDistance);
      const value = Math.max(view.min, Math.min(
        view.max,
        view.min + ((x - data.plot.left) / plotWidth) * (view.max - view.min),
      ));
      const px = data.plot.left
        + ((value - view.min) / (view.max - view.min)) * plotWidth;
      cursor.style.display = '';
      cursor.setAttribute('x1', px.toFixed(1));
      cursor.setAttribute('x2', px.toFixed(1));

      tooltip.replaceChildren();
      const head = document.createElement('div');
      head.className = 'plot-tip-time';
      head.textContent = useDistance
        ? formatDistance(value, data.maxDistance)
        : clock(value);
      tooltip.append(head);
      for (const [seriesIndex, series] of data.series.entries()) {
        if (!seriesVisible[seriesIndex]) continue;
        if (useDistance && !hasSeriesDistance(series)) continue;
        const smoothed = plottedPoints(series);
        const points = smoothed.filter((point) => {
          const xValue = useDistance ? point[2] : point[0];
          return Number.isFinite(xValue)
            && xValue >= view.min
            && xValue <= view.max;
        });
        const point = nearest(points, value, useDistance ? 2 : 0);
        if (!point) continue;
        const row = document.createElement('div');
        row.className = 'plot-tip-row';
        const swatch = document.createElement('i');
        swatch.className = 'plot-swatch';
        swatch.style.background = series.color;
        const name = document.createElement('span');
        name.textContent = series.name;
        const valueCell = document.createElement('b');
        valueCell.textContent = formatValue(point[1], data.format)
          + (data.unit ? ' ' + data.unit : '');
        row.append(swatch, name, valueCell);
        tooltip.append(row);
      }
      tooltip.hidden = false;
      const figureRect = figure.getBoundingClientRect();
      let left = event.clientX - figureRect.left + 14;
      let top = event.clientY - figureRect.top + 14;
      const width = tooltip.offsetWidth || 180;
      const height = tooltip.offsetHeight || 80;
      if (left + width > figureRect.width) {
        left = Math.max(4, event.clientX - figureRect.left - width - 14);
      }
      if (top + height > figureRect.height) {
        top = Math.max(4, event.clientY - figureRect.top - height - 14);
      }
      tooltip.style.left = left + 'px';
      tooltip.style.top = top + 'px';
    });

    hit.addEventListener('pointerleave', () => {
      cursor.style.display = 'none';
      tooltip.hidden = true;
    });

    const zoomKey = () => viewKey(data, axisMode === 'distance' && data.maxDistance > 0);
    const redrawZoomGroup = (key) => {
      for (const state of plotStates) {
        const stateUseDistance = axisMode === 'distance' && state.data.maxDistance > 0;
        if (viewKey(state.data, stateUseDistance) === key) state.render();
      }
    };
    hit.addEventListener('wheel', (event) => {
      const useDistance = axisMode === 'distance' && data.maxDistance > 0;
      const fullMax = useDistance ? data.maxDistance : data.maxTime;
      if (!(fullMax > 0)) return;
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const x = (event.clientX - rect.left) / rect.width * data.plot.width;
      const left = data.plot.left;
      const right = data.plot.width - data.plot.right;
      if (x < left || x > right) return;
      event.preventDefault();
      const key = viewKey(data, useDistance);
      const view = viewFor(data, useDistance);
      const range = view.max - view.min;
      if (!(range > 0)) return;
      const ratio = (x - left) / (right - left);
      const center = view.min + ratio * range;
      const factor = Math.exp(event.deltaY * 0.0012);
      const minRange = Math.min(useDistance ? 0.05 : 10, fullMax);
      const newRange = Math.max(minRange, Math.min(fullMax, range * factor));
      if (newRange >= fullMax * 0.999) {
        plotViews.delete(key);
      } else {
        let min = center - ratio * newRange;
        min = Math.max(0, Math.min(fullMax - newRange, min));
        plotViews.set(key, { min, max: min + newRange });
      }
      redrawZoomGroup(key);
    }, { passive: false });
    hit.addEventListener('dblclick', (event) => {
      event.preventDefault();
      const key = zoomKey();
      plotViews.delete(key);
      redrawZoomGroup(key);
    });
  }

  function drawSelection() {
    for (const state of plotStates) {
      const layer = state.selectionLayer;
      if (!layer) continue;
      layer.replaceChildren();
      if (!selection || selection.mode !== axisMode) continue;
      const data = state.data;
      const useDistance = axisMode === 'distance' && data.maxDistance > 0;
      const view = viewFor(data, useDistance);
      const plotWidth = data.plot.width - data.plot.left - data.plot.right;
      const start = Math.max(view.min, Math.min(view.max, Math.min(selection.start, selection.end)));
      const end = Math.max(view.min, Math.min(view.max, Math.max(selection.start, selection.end)));
      if (!(end > start)) continue;
      const x1 = data.plot.left
        + ((start - view.min) / (view.max - view.min)) * plotWidth;
      const x2 = data.plot.left
        + ((end - view.min) / (view.max - view.min)) * plotWidth;
      layer.append(makeSvg('rect', {
        class: 'plot-selection',
        x: x1.toFixed(1),
        y: data.plot.top,
        width: (x2 - x1).toFixed(1),
        height: data.plot.height,
      }));
    }
  }

  function drawPlayback(seconds) {
    if (!hasPlayback) return;
    for (const state of plotStates) {
      const layer = state.playbackLayer;
      if (!layer) continue;
      layer.replaceChildren();
      const data = state.data;
      const useDistance = axisMode === 'distance' && data.maxDistance > 0;
      const view = viewFor(data, useDistance);
      const plotWidth = data.plot.width - data.plot.left - data.plot.right;
      const xFor = (value) => (
        data.plot.left
        + ((Math.max(view.min, Math.min(view.max, value)) - view.min)
          / (view.max - view.min)) * plotWidth
      );
      for (const [seriesIndex, series] of data.series.entries()) {
        if (!seriesVisible[seriesIndex]) continue;
        if (useDistance && !hasSeriesDistance(series)) continue;
        const points = series.points || [];
        if (!points.length) continue;
        const lastTime = points[points.length - 1][0];
        const time = Math.max(0, Math.min(seconds, lastTime));
        let value = time;
        if (useDistance) {
          value = distanceAt(series, time);
          if (!Number.isFinite(value)) continue;
        }
        if (value < view.min || value > view.max) continue;
        const x = xFor(value).toFixed(1);
        layer.append(makeSvg('line', {
          class: 'plot-playback-line',
          x1: x,
          x2: x,
          y1: data.plot.top,
          y2: data.plot.top + data.plot.height,
          stroke: series.color,
        }));
      }
    }
  }

  const statsColumns = sport === 'run' ? [
    ['distance', 'Distance', 'km'], ['time', 'Time', ''], ['pace', 'Pace', '/km'],
    ['vo2max', 'VO2max', 'mL/kg/min'], ['hr', 'Avg HR', 'bpm'], ['elev', 'Elev. gain', 'm'],
    ['cadence', 'Cadence', 'spm'], ['stride', 'Stride', 'm'],
  ] : sport === 'bike' ? [
    ['distance', 'Distance', 'km'], ['time', 'Time', ''], ['speed', 'Speed', 'km/h'],
    ['power', 'Avg power', 'W'], ['hr', 'Avg HR', 'bpm'], ['elev', 'Elev. gain', 'm'],
    ['cadence', 'Cadence', 'rpm'],
  ] : sport === 'swim' ? [
    ['distance', 'Distance', 'km'], ['time', 'Time', ''], ['pace', 'Pace', '/100 m'],
    ['hr', 'Avg HR', 'bpm'], ['cadence', 'Cadence', 'spm'],
  ] : sport === 'activity' ? [
    ['distance', 'Distance', 'km'], ['time', 'Time', ''], ['speed', 'Speed', 'km/h'],
    ['pace', 'Pace', '/km'], ['hr', 'Avg HR', 'bpm'], ['elev', 'Elev. gain', 'm'],
    ['cadence', 'Cadence', 'rpm / spm'],
  ] : [
    ['distance', 'Distance', 'km'], ['time', 'Time', ''], ['hr', 'Avg HR', 'bpm'],
  ];
  const selectionDistance = (meters) => {
    if (!Number.isFinite(meters)) return '—';
    const km = meters / 1000;
    if (km >= 100) return km.toFixed(0);
    if (km >= 10) return km.toFixed(1);
    return km.toFixed(2);
  };
  const selectionPace = (secondsPerUnit) => {
    if (!Number.isFinite(secondsPerUnit) || secondsPerUnit <= 0) return '—';
    const total = Math.round(secondsPerUnit);
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
  };
  const selectionVo2max = (distance, time, hr, maxHr, ascent, descent) => {
    if (!(distance > 0) || !(time > 0) || !(hr > 0) || !(maxHr > 0)) return null;
    const settings = (plotStates[0]?.data?.vo2max) || {};
    const useElevation = settings.useElevationCorrection !== false;
    const positive = Number.isFinite(settings.positiveCorrection)
      ? settings.positiveCorrection : 2;
    const negative = Number.isFinite(settings.negativeCorrection)
      ? settings.negativeCorrection : -1;
    const factor = Number.isFinite(settings.correctionFactor)
      ? settings.correctionFactor : 1;
    const corrected = distance + (useElevation
      ? positive * (Number.isFinite(ascent) ? ascent : 0)
        + negative * (Number.isFinite(descent) ? descent : 0)
      : 0);
    if (!(corrected > 0)) return null;
    const speed = 60 * corrected / time;
    const expected = Math.exp(((hr / maxHr) - 1.00466) / 0.68725);
    if (!(expected > 0)) return null;
    const speedAt100 = speed / expected;
    const value = -4.6 + 0.182253 * speedAt100 + 0.000104 * speedAt100 ** 2;
    return Number.isFinite(value) ? Math.max(0, value) * factor : null;
  };
  const computeSelectionStats = (series, start, end) => {
    const index = axisMode === 'distance' ? 1 : 0;
    const rows = (series.statsSamples || []).filter((row) => (
      Number.isFinite(row[index]) && row[index] >= start && row[index] <= end
    ));
    if (!rows.length) return null;
    let time = axisMode === 'time' ? end - start : rows[rows.length - 1][0] - rows[0][0];
    let distance = axisMode === 'distance' ? end - start : null;
    if (!Number.isFinite(distance) || distance <= 0) {
      distance = 0;
      for (let i = 1; i < rows.length; i += 1) {
        const dt = rows[i][0] - rows[i - 1][0];
        if (Number.isFinite(dt) && dt > 0 && Number.isFinite(rows[i][4])) {
          distance += rows[i][4] * dt;
        }
      }
      if (distance <= 0 && Number.isFinite(rows[0][1]) && Number.isFinite(rows[rows.length - 1][1])) {
        distance = rows[rows.length - 1][1] - rows[0][1];
      }
    }
    let hrSum = 0;
    let hrWeight = 0;
    let powerSum = 0;
    let powerWeight = 0;
    let cadenceSum = 0;
    let cadenceWeight = 0;
    for (let i = 1; i < rows.length; i += 1) {
      const dt = rows[i][0] - rows[i - 1][0];
      if (!(dt > 0)) continue;
      if (Number.isFinite(rows[i][2])) { hrSum += rows[i][2] * dt; hrWeight += dt; }
      if (Number.isFinite(rows[i][3])) { powerSum += rows[i][3] * dt; powerWeight += dt; }
      if (Number.isFinite(rows[i][5])) { cadenceSum += rows[i][5] * dt; cadenceWeight += dt; }
    }
    let elevation = 0;
    let elevationLoss = 0;
    let elevationSeen = false;
    for (let i = 1; i < rows.length; i += 1) {
      if (Number.isFinite(rows[i][6]) && Number.isFinite(rows[i - 1][6])) {
        const delta = rows[i][6] - rows[i - 1][6];
        if (delta > 0) elevation += delta;
        else if (delta < 0) elevationLoss -= delta;
        elevationSeen = true;
      }
    }
    const speed = time > 0 && distance > 0 ? distance / time : null;
    const cadence = cadenceWeight > 0 ? cadenceSum / cadenceWeight : null;
    const displayedCadence = cadence === null ? null
      : (sport === 'run' || sport === 'swim' ? cadence * 2 : cadence);
    const stride = sport === 'run' && displayedCadence > 0 && time > 0
      ? distance / (displayedCadence * (time / 60)) : null;
    const hr = hrWeight > 0 ? hrSum / hrWeight : null;
    return {
      distance,
      time,
      speed,
      pace: speed > 0 ? (sport === 'swim' ? 100 / speed : 1000 / speed) : null,
      hr,
      power: powerWeight > 0 ? powerSum / powerWeight : null,
      cadence: displayedCadence,
      elev: elevationSeen ? elevation : null,
      stride,
      vo2max: sport === 'run'
        ? selectionVo2max(
          distance,
          time,
          hr,
          series.maxHr,
          elevationSeen ? elevation : 0,
          elevationSeen ? elevationLoss : 0,
        )
        : null,
    };
  };
  const statText = (key, stats) => {
    if (!stats) return '—';
    if (key === 'distance') return selectionDistance(stats.distance);
    if (key === 'time') return stats.time > 0 ? clock(stats.time) : '—';
    if (key === 'pace') return selectionPace(stats.pace);
    if (key === 'speed') return Number.isFinite(stats.speed) ? (stats.speed * 3.6).toFixed(1) : '—';
    if (key === 'power') return Number.isFinite(stats.power) ? String(Math.round(stats.power)) : '—';
    if (key === 'hr') return Number.isFinite(stats.hr) ? String(Math.round(stats.hr)) : '—';
    if (key === 'vo2max') return Number.isFinite(stats.vo2max) ? stats.vo2max.toFixed(1) : '—';
    if (key === 'elev') return Number.isFinite(stats.elev) ? String(Math.round(stats.elev)) : '—';
    if (key === 'cadence') {
      if (!Number.isFinite(stats.cadence)) return '—';
      return String(Math.round(stats.cadence));
    }
    if (key === 'stride') return Number.isFinite(stats.stride) ? stats.stride.toFixed(2) : '—';
    return '—';
  };
  const escapeStat = (value) => String(value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const renderSelectionStats = (start, end) => {
    if (!statsBox || !statsHead || !statsBody || !plotStates.length) return;
    const data = plotStates[0].data;
    const hasDate = data.series.some((series) => series.date);
    statsHead.innerHTML = '<tr><th>Activity</th>'
      + (hasDate ? '<th class="date-cell">Date</th>' : '')
      + statsColumns.map(([, label, unit]) => (
        '<th>' + escapeStat(label)
        + (unit ? ' <span class="th-unit">[' + escapeStat(unit) + ']</span>' : '')
        + '</th>'
      )).join('')
      + '</tr>';
    statsBody.innerHTML = data.series.map((series) => {
      const stats = computeSelectionStats(series, start, end);
      return '<tr><td><span class="row-name"><i style="background:'
        + escapeStat(series.color) + '"></i>' + escapeStat(series.name)
        + '</span></td>'
        + (hasDate
          ? '<td class="date-cell">' + escapeStat(series.date || '—') + '</td>'
          : '')
        + statsColumns.map(([key]) => '<td>' + statText(key, stats) + '</td>').join('')
        + '</tr>';
    }).join('');
    statsBox.hidden = false;
  };
  const valueFromEvent = (state, event) => {
    const rect = state.svg.getBoundingClientRect();
    if (!rect.width) return 0;
    const data = state.data;
    const useDistance = axisMode === 'distance' && data.maxDistance > 0;
    const view = viewFor(data, useDistance);
    const plotWidth = data.plot.width - data.plot.left - data.plot.right;
    const x = (event.clientX - rect.left) / rect.width * data.plot.width;
    return Math.max(view.min, Math.min(
      view.max,
      view.min + ((x - data.plot.left) / plotWidth) * (view.max - view.min),
    ));
  };
  const emitSelection = () => {
    let detail = null;
    if (selection) {
      const start = Math.min(selection.start, selection.end);
      const end = Math.max(selection.start, selection.end);
      if (end > start) detail = { mode: selection.mode, start, end };
    }
    document.dispatchEvent(new CustomEvent('focus-selection', { detail }));
  };
  for (const state of plotStates) {
    state.hit.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.isPrimary === false) return;
      event.preventDefault();
      const value = valueFromEvent(state, event);
      if (!Number.isFinite(value)) return;
      drag = { state, startX: event.clientX, pointerId: event.pointerId };
      selection = { mode: axisMode, start: value, end: value };
      if (statsBox) statsBox.hidden = true;
      state.hit.setPointerCapture?.(event.pointerId);
      drawSelection();
    });
  }
  window.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    selection.end = valueFromEvent(drag.state, event);
    drawSelection();
  });
  window.addEventListener('pointerup', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const active = drag;
    const moved = Math.abs(event.clientX - active.startX);
    if (moved < 3) {
      selection = null;
      if (statsBox) statsBox.hidden = true;
    } else {
      const start = Math.min(selection.start, selection.end);
      const end = Math.max(selection.start, selection.end);
      if (end > start) renderSelectionStats(start, end);
    }
    active.state.hit.releasePointerCapture?.(event.pointerId);
    drag = null;
    drawSelection();
    emitSelection();
  });
  window.addEventListener('pointercancel', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag.state.hit.releasePointerCapture?.(event.pointerId);
    drag = null;
    selection = null;
    if (statsBox) statsBox.hidden = true;
    drawSelection();
    emitSelection();
  });

  const playbackSlider = document.getElementById('time-slider');
  if (playbackSlider) {
    playbackTime = Number(playbackSlider.value) || 0;
    drawPlayback(playbackTime);
    document.addEventListener('focus-playback', (event) => {
      const seconds = Number(event.detail?.seconds);
      if (!Number.isFinite(seconds)) return;
      playbackTime = seconds;
      drawPlayback(playbackTime);
    });
  }

  const axisButtons = [...document.querySelectorAll('[data-plot-axis]')];
  const setAxis = (mode) => {
    if (mode === 'distance'
      && axisButtons.some((button) => (
        button.dataset.plotAxis === 'distance' && button.disabled
      ))) {
      return;
    }
    axisMode = mode;
    selection = null;
    drag = null;
    plotViews.clear();
    if (statsBox) statsBox.hidden = true;
    for (const button of axisButtons) {
      const active = button.dataset.plotAxis === mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    for (const state of plotStates) state.render();
    emitSelection();
  };
  axisButtons.forEach((button) => {
    button.addEventListener('click', () => setAxis(button.dataset.plotAxis));
  });

  if (smoothingSelect) {
    smoothingSelect.addEventListener('change', () => {
      smoothing = Number(smoothingSelect.value) || 0;
      for (const state of plotStates) state.render();
    });
  }
})();
`;
}
