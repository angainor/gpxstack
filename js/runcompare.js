// Self-contained run-comparison window for 2–4 activities.

import {
  activityDuration,
  buildRunLaps,
  buildRunRoute,
  RUN_INTERVAL_LABELS,
  RUN_INTERVAL_ORDER,
} from './run.js';
import { effectiveVo2max, runningVo2maxWindows } from './vo2max.js';
import { statsTimerDuration } from './stats.js';
import { maxHrAt } from './athlete-profile.js';
import { deviceLabel } from './device.js';
import {
  displayCadence,
  escapeHtml,
  fmtDate,
  fmtDistance,
  fmtDistanceValue,
  fmtDuration,
  fmtElevation,
  fmtPaceOrSpeed,
  fmtPaceValue,
} from './format.js';
import {
  buildFocusPlots,
  focusPlotCss,
  focusPlotScript,
  intervalsWithTimes,
  numberLabel,
  paceLabel,
} from './focusplots.js';
import {
  DEFAULT_CADENCE_MIN,
  DEFAULT_HR_MIN,
  DEFAULT_PACE_MAX,
} from './plot-axis.js';
import { buildRunWorkoutLaps } from './workout-intervals.js';

const RUN_TYPE_COLORS = {
  warmup: '#38bdf8',
  run: '#22c55e',
  rest: '#94a3b8',
  cooldown: '#fb7185',
  recovery: '#a78bfa',
};

export function buildRunCompareHtml(activities, {
  dark = false,
  palette = [],
  templates = [],
  attachments = {},
  athleteProfile = null,
  vo2maxSettings = null,
} = {}) {
  const runs = activities.map((activity, index) => {
    const entry = palette.length ? palette[index % palette.length] : null;
    const activityKey = activity.sourceName || activity.name || activity.id;
    const wantedSlug = attachments[activityKey] || '';
    const template = templates.find((candidate) => candidate.slug === wantedSlug) || null;
    const workout = template ? buildRunWorkoutLaps(activity, template) : null;
    const laps = workout?.laps?.length ? workout : buildRunLaps(activity);
    const maxHr = maxHrAt(athleteProfile, activity.date);
    const stats = activity.stats || {};
    const wholeVo2max = effectiveVo2max({
      distanceMeters: stats.distance,
      durationSeconds: statsTimerDuration(stats),
      avgHr: stats.avgHr,
      maxHr,
      ascentM: stats.elevationGain,
      descentM: stats.elevationLoss,
      ...(vo2maxSettings || {}),
    });
    const rollingVo2max = runningVo2maxWindows(activity, {
      maxHr,
      ...(vo2maxSettings || {}),
    });
    const lapsWithVo2max = {
      ...laps,
      laps: laps.laps.map((lap) => ({
        ...lap,
        vo2max: effectiveVo2max({
          distanceMeters: lap.distance,
          durationSeconds: lap.timer,
          avgHr: lap.avgHr,
          maxHr,
          ascentM: lap.ascent,
          descentM: lap.descent,
          ...(vo2maxSettings || {}),
        }),
      })),
    };
    return {
      activity,
      activityKey,
      templateSlug: template?.slug || '',
      templateName: template?.name || '',
      color: entry?.color || activity.color || '#4DABF7',
      dash: [...(entry?.dash || activity.dash || [])],
      laps: lapsWithVo2max,
      maxHr,
      wholeVo2max,
      rollingVo2max,
      duration: activityDuration(activity) ?? activity.stats?.duration ?? 0,
      route: buildRunRoute(activity),
    };
  });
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
  const maxTime = Math.max(0, ...runs.map((run) => run.duration));
  const sliderMax = Math.max(1, Math.round(maxTime));
  const sourceLabel = (result) => {
    if (result.source === 'workout') return 'workout intervals';
    if (result.source === 'recorded') return 'recorded laps';
    return '1 km splits';
  };
  const runDistance = (run) => (
    Number.isFinite(run.activity.stats?.distance)
      ? run.activity.stats.distance
      : run.laps.laps.reduce(
        (total, lap) => total + (Number.isFinite(lap.distance) ? lap.distance : 0),
        0,
      )
  );
  const longestRun = runs.reduce((best, run) => (
    runDistance(run) > runDistance(best) ? run : best
  ), runs[0]);
  const cumulativeByRun = runs.map((run) => {
    let total = 0;
    return run.laps.laps.map((lap) => {
      total += Number.isFinite(lap.distance) ? lap.distance : 0;
      return total;
    });
  });

  const fmtIntervalLength = (meters) => {
    if (!Number.isFinite(meters) || meters <= 0) return '—';
    const km = meters / 1000;
    return km >= 10 ? km.toFixed(1) : km.toFixed(2);
  };
  const allLaps = runs.flatMap((run) => run.laps.laps);
  const intervalCounts = new Map(RUN_INTERVAL_ORDER.map((type) => [type, 0]));
  for (const lap of allLaps) {
    intervalCounts.set(lap.type, (intervalCounts.get(lap.type) || 0) + 1);
  }
  const intervalFilters = RUN_INTERVAL_ORDER
    .filter((type) => (intervalCounts.get(type) || 0) > 0)
    .map((type) => {
      const count = intervalCounts.get(type) || 0;
      return `<label class="type-filter">
      <input type="checkbox" data-interval-filter="${type}" checked>
      <span class="type-dot type-${type}"></span>
      <span>${escapeHtml(RUN_INTERVAL_LABELS[type])}</span>
      <span class="type-count">${count}</span>
    </label>`;
    }).join('');
  const fmtStride = (value) => (
    Number.isFinite(value) ? value.toFixed(2) : '—'
  );
  const dataNumber = (value) => (Number.isFinite(value) ? value : '');
  const hasStride = runs.some((run) => run.laps.laps.some(
    (lap) => Number.isFinite(lap.strideLength),
  ));
  const intervalColumns = [
    ['cum', 'Cum. dist'],
    ['type', 'Type'],
    ['dist', 'Length'],
    ['time', 'Time'],
    ['pace', 'Pace'],
    ['vo2max', 'VO2max'],
    ['hr', 'HR'],
    ['cadence', 'Cadence'],
    ...(hasStride ? [['stride', 'Stride']] : []),
  ];
  const runColumnCount = intervalColumns.length - 1;
  const columnFilters = intervalColumns.map(([key, label]) => (
    `<label class="column-filter"><input type="checkbox" data-column-filter="${key}" checked> ${label}</label>`
  )).join('');

  const lapValueCell = (lap, col, value) => {
    if (!lap) return `<td class="muted" data-col="${col}">—</td>`;
    return `<td data-col="${col}" data-lap-type="${lap.type}">
      <span class="lap-value">${escapeHtml(value)}</span><span class="lap-off">—</span></td>`;
  };
  const lapTypeCell = (lap, runIndex, maxHr) => {
    if (!lap) return '<td class="muted" data-col="type">—</td>';
    return `<td data-col="type" data-lap-type="${lap.type}" data-run="${runIndex}"
      data-distance="${dataNumber(lap.distance)}" data-timer="${dataNumber(lap.timer)}"
      data-hr="${dataNumber(lap.avgHr)}" data-cadence="${dataNumber(lap.avgCadence)}"
      data-stride="${dataNumber(lap.strideLength)}"
      data-ascent="${dataNumber(lap.ascent)}" data-descent="${dataNumber(lap.descent)}"
      data-max-hr="${dataNumber(maxHr)}">
      <span class="type-badge type-${lap.type}">${escapeHtml(lap.typeLabel)}</span></td>`;
  };
  const lapCells = (lap, runIndex, maxHr) => {
    if (!lap) {
      return `${lapTypeCell(null, runIndex, maxHr)}
        ${lapValueCell(null, 'dist', '—')}
        ${lapValueCell(null, 'time', '—')}
        ${lapValueCell(null, 'pace', '—')}
        ${lapValueCell(null, 'vo2max', '—')}
        ${lapValueCell(null, 'hr', '—')}
        ${lapValueCell(null, 'cadence', '—')}
        ${hasStride ? lapValueCell(null, 'stride', '—') : ''}`;
    }
    const timer = Number.isFinite(lap.timer) ? fmtDuration(lap.timer) : '—';
    const pace = lap.distance > 0 && lap.timer > 0
      ? fmtPaceValue(lap.distance / lap.timer)
      : '—';
    const vo2max = Number.isFinite(lap.vo2max) ? lap.vo2max.toFixed(1) : '—';
    const hr = Number.isFinite(lap.avgHr) ? Math.round(lap.avgHr) : '—';
    const cadence = Number.isFinite(lap.avgCadence)
      ? Math.round(displayCadence(lap.avgCadence, 'running'))
      : '—';
    const stride = fmtStride(lap.strideLength);
    return `${lapTypeCell(lap, runIndex, maxHr)}
      ${lapValueCell(lap, 'dist', fmtIntervalLength(lap.distance))}
      ${lapValueCell(lap, 'time', timer)}
      ${lapValueCell(lap, 'pace', pace)}
      ${lapValueCell(lap, 'vo2max', vo2max)}
      ${lapValueCell(lap, 'hr', hr)}
      ${lapValueCell(lap, 'cadence', cadence)}
      ${hasStride ? lapValueCell(lap, 'stride', stride) : ''}`;
  };
  const maxLaps = Math.max(0, ...runs.map((run) => run.laps.laps.length));
  const lapRows = Array.from({ length: maxLaps }, (_, index) => {
    const groupRows = [];
    runs.forEach((run, runIndex) => {
      const lap = run.laps.laps[index];
      if (!lap) return;
      groupRows.push({ lap, run, runIndex });
    });
    return groupRows.map(({ lap, run, runIndex }, rowIndex) => {
      const cumulative = cumulativeByRun[runIndex]?.[index];
      const classes = [
        'activity-row',
        index % 2 === 1 ? 'lap-alt' : '',
        rowIndex === groupRows.length - 1 ? 'lap-end' : '',
      ].filter(Boolean).join(' ');
      return `<tr class="${classes}" data-lap-types="${lap.type}" data-sync-row="lap-${index}">
        ${rowIndex === 0 ? `<td class="lap-num" rowspan="${groupRows.length}">${index + 1}</td>` : ''}
        <td class="activity-cell"><span class="dot" style="background:${run.color}"></span>${escapeHtml(run.activity.name)}</td>
        <td class="date-cell">${escapeHtml(fmtDate(run.activity.date))}</td>
        <td data-col="cum">${Number.isFinite(cumulative)
          ? escapeHtml(fmtDistanceValue(cumulative)) : '—'}</td>
        ${lapCells(lap, runIndex, run.maxHr)}
      </tr>`;
    }).join('');
  }).join('');

  const summarizeRun = (run) => {
    let distance = 0;
    let timer = 0;
    let hrSum = 0;
    let hrTime = 0;
    let cadenceSum = 0;
    let cadenceTime = 0;
    let strideSum = 0;
    let strideDistance = 0;
    let ascent = 0;
    let descent = 0;
    for (const lap of run.laps.laps) {
      const lapDistance = Number.isFinite(lap.distance) ? lap.distance : 0;
      const lapTimer = Number.isFinite(lap.timer) ? lap.timer : 0;
      distance += lapDistance;
      timer += lapTimer;
      if (Number.isFinite(lap.ascent)) ascent += lap.ascent;
      if (Number.isFinite(lap.descent)) descent += lap.descent;
      if (Number.isFinite(lap.avgHr) && lapTimer > 0) {
        hrSum += lap.avgHr * lapTimer;
        hrTime += lapTimer;
      }
      if (Number.isFinite(lap.avgCadence) && lapTimer > 0) {
        cadenceSum += lap.avgCadence * lapTimer;
        cadenceTime += lapTimer;
      }
      if (Number.isFinite(lap.strideLength) && lapDistance > 0) {
        strideSum += lap.strideLength * lapDistance;
        strideDistance += lapDistance;
      }
    }
    const stats = run.activity.stats || {};
    const hr = hrTime > 0
      ? hrSum / hrTime
      : (Number.isFinite(stats.avgHr) ? stats.avgHr : null);
    const rawCadence = Number.isFinite(stats.avgCadence)
      ? stats.avgCadence
      : (cadenceTime > 0 ? cadenceSum / cadenceTime : null);
    return {
      distance,
      timer,
      pace: distance > 0 && timer > 0 ? distance / timer : null,
      hr,
      cadence: displayCadence(rawCadence, 'running'),
      stride: strideDistance > 0 ? strideSum / strideDistance : null,
      vo2max: effectiveVo2max({
        distanceMeters: distance,
        durationSeconds: timer,
        avgHr: hr,
        maxHr: run.maxHr,
        ascentM: ascent,
        descentM: descent,
        ...(vo2maxSettings || {}),
      }),
    };
  };
  const summaryCellsForRun = (run, runIndex) => {
    const summary = summarizeRun(run);
    return `<td data-col="dist" data-sum-run="${runIndex}" data-sum-metric="dist">${escapeHtml(fmtIntervalLength(summary.distance))}</td>
      <td data-col="time" data-sum-run="${runIndex}" data-sum-metric="time">${escapeHtml(fmtDuration(summary.timer))}</td>
      <td data-col="pace" data-sum-run="${runIndex}" data-sum-metric="pace">${escapeHtml(fmtPaceValue(summary.pace))}</td>
      <td data-col="vo2max" data-sum-run="${runIndex}" data-sum-metric="vo2max">${Number.isFinite(summary.vo2max)
        ? summary.vo2max.toFixed(1) : '—'}</td>
      <td data-col="hr" data-sum-run="${runIndex}" data-sum-metric="hr">${Number.isFinite(summary.hr) ? Math.round(summary.hr) : '—'}</td>
      <td data-col="cadence" data-sum-run="${runIndex}" data-sum-metric="cadence">${Number.isFinite(summary.cadence) && summary.cadence > 0
        ? Math.round(summary.cadence) : '—'}</td>
      ${hasStride ? `<td data-col="stride" data-sum-run="${runIndex}" data-sum-metric="stride">${escapeHtml(fmtStride(summary.stride))}</td>` : ''}`;
  };
  const summaryRows = runs.map((run, runIndex) => `<tr class="summary-row">
    <td class="activity-cell"><span class="dot" style="background:${run.color}"></span>${escapeHtml(run.activity.name)}</td>
    <td class="date-cell">${escapeHtml(fmtDate(run.activity.date))}</td>
    ${summaryCellsForRun(run, runIndex)}
  </tr>`).join('');
  const summaryHeaders = '<th class="activity-cell">Activity</th><th class="date-cell">Date</th>'
    + '<th data-col="dist">Distance <span class="th-unit">[km]</span></th>'
    + '<th data-col="time">Time</th><th data-col="pace">Pace <span class="th-unit">[/km]</span></th>'
    + '<th data-col="vo2max">VO2max <span class="th-unit">[mL/kg/min]</span></th>'
    + '<th data-col="hr">HR <span class="th-unit">[bpm]</span></th>'
    + '<th data-col="cadence">Cadence <span class="th-unit">[spm]</span></th>'
    + (hasStride ? '<th data-col="stride">Stride <span class="th-unit">[m]</span></th>' : '');
  const lapHeaders = '<th data-col="cum">Cum. dist <span class="th-unit">[km]</span></th>'
    + '<th data-col="type">Type</th><th data-col="dist">Length <span class="th-unit">[km]</span></th>'
    + '<th data-col="time">Time</th><th data-col="pace">Pace <span class="th-unit">[/km]</span></th>'
    + '<th data-col="vo2max">VO2max <span class="th-unit">[mL/kg/min]</span></th>'
    + '<th data-col="hr">HR <span class="th-unit">[bpm]</span></th>'
    + '<th data-col="cadence" title="steps per minute">Cadence <span class="th-unit">[spm]</span></th>'
    + (hasStride ? '<th data-col="stride" title="metres per step">Stride <span class="th-unit">[m]</span></th>' : '');
  const vo2maxValue = (value) => (Number.isFinite(value) ? value.toFixed(1) : '—');
  const vo2maxRows = runs.map((run) => {
    const rolling = run.rollingVo2max || { count: 0, mean: null, min: null, max: null };
    return `<tr>
      <td class="activity-cell" rowspan="2">
        <span class="dot" style="background:${run.color}"></span>
        ${escapeHtml(run.activity.name)} <span class="muted">· ${escapeHtml(fmtDate(run.activity.date))}</span>
      </td>
      <td class="vo2max-method">Whole activity</td>
      <td class="vo2max-value">${vo2maxValue(run.wholeVo2max)}</td>
      <td class="vo2max-empty">—</td>
      <td class="vo2max-empty">—</td>
      <td class="vo2max-detail">${escapeHtml(fmtDistance(runDistance(run)))} · ${escapeHtml(fmtDuration(run.duration))}</td>
    </tr>
    <tr>
      <td class="vo2max-method">10-min rolling</td>
      <td class="vo2max-value">${vo2maxValue(rolling.mean)}</td>
      <td class="vo2max-value">${vo2maxValue(rolling.min)}</td>
      <td class="vo2max-value">${vo2maxValue(rolling.max)}</td>
      <td class="vo2max-detail" title="10-minute windows start after 15:00; 1-minute step">${rolling.count} windows</td>
    </tr>`;
  }).join('');
  const vo2maxBlock = `<section class="panel vo2max-panel">
    <h2>Effective Running VO2max</h2>
    <p class="sub">Whole-activity and 10-minute rolling estimates from pace, HR and elevation. Rolling windows start after 15 minutes and step every minute.</p>
    <div class="table-wrap"><table class="summary-table run-vo2max-table">
      <thead><tr><th>Activity</th><th>Estimate</th>
      <th>Mean <span class="th-unit">[mL/kg/min]</span></th>
      <th>Min <span class="th-unit">[mL/kg/min]</span></th>
      <th>Max <span class="th-unit">[mL/kg/min]</span></th>
      <th>Windows / detail</th></tr></thead>
      <tbody>${vo2maxRows}</tbody>
    </table></div>
    <p class="vo2max-note">Whole activity uses recorded distance, duration, heart rate and elevation; rolling windows use the sample stream. Estimates, not lab values.</p>
  </section>`;
  const athleteCards = runs.map((run) => {
    const templateOptions = templates.map((template) => (
      `<option value="${escapeHtml(template.slug)}"${template.slug === run.templateSlug ? ' selected' : ''}>${escapeHtml(template.name)}</option>`
    )).join('');
    return `<section class="athlete" style="--accent:${run.color}">
      <div class="athlete-title">
        <h2>${escapeHtml(run.activity.name)}</h2>
        <select class="template-select" data-activity-key="${escapeHtml(run.activityKey)}"
          data-current="${escapeHtml(run.templateSlug)}"
          aria-label="Workout for ${escapeHtml(run.activity.name)}">
          <option value="">No workout</option>${templateOptions}
        </select>
      </div>
      <p class="meta">${escapeHtml(fmtDate(run.activity.date))} · ${escapeHtml(sourceLabel(run.laps))}</p>
      <dl>
        <div><dt>Distance</dt><dd>${escapeHtml(fmtDistance(run.activity.stats?.distance))}</dd></div>
        <div><dt>Time</dt><dd>${escapeHtml(fmtDuration(run.duration))}</dd></div>
        <div><dt>Pace</dt><dd>${escapeHtml(fmtPaceOrSpeed(run.activity.stats?.avgSpeed, 'running'))}</dd></div>
        <div><dt>Avg HR</dt><dd>${Number.isFinite(run.activity.stats?.avgHr)
          ? `${Math.round(run.activity.stats.avgHr)} bpm` : '—'}</dd></div>
        <div><dt>Elev. gain</dt><dd>${escapeHtml(fmtElevation(run.activity.stats?.elevationGain))}</dd></div>
        <div><dt>Device</dt><dd>${escapeHtml(deviceLabel(run.activity.fileId))}</dd></div>
      </dl>
    </section>`;
  }).join('');

  const mapRuns = runs.filter((run) => run.route.length > 1);
  const hasMap = mapRuns.length >= 1;
  const mapData = mapRuns.map((run, index) => ({
    key: `r${index}`,
    route: run.route,
    duration: run.duration,
    color: run.color,
  }));
  const readouts = mapRuns.map((run, index) => (
    `<span><i class="dot" style="background:${run.color}"></i>
      ${escapeHtml(run.activity.name)} <b id="readout-r${index}">0:00</b></span>`
  )).join('');
  const mapSection = hasMap ? `
    <section class="panel">
      <h2>Route playback</h2>
      <p class="sub">Real elapsed time; the longest selected run sets the slider.
        A shorter run stays at its finish.</p>
      <div id="run-map" class="run-map"></div>
      <div class="playback">
        <div class="playback-head"><strong id="playback-time">0:00</strong>
          <span class="muted">longest run ${escapeHtml(fmtDuration(maxTime))}</span></div>
        <input id="time-slider" type="range" min="0" max="${sliderMax}"
          step="1" value="0" aria-label="Real elapsed time">
        <div class="readouts">${readouts}</div>
      </div>
    </section>` : `
    <section class="panel">
      <h2>Route playback</h2>
      <p class="muted">${activities.length === 1
        ? 'No GPS points in the selected run.'
        : 'No selected runs have GPS points.'}</p>
    </section>`;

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

  const baseLines = [];
  let markers = null;
  let selectionLayer = null;
  if (window.L) {
    const map = L.map('run-map', { scrollWheelZoom: true });
    L.tileLayer(${JSON.stringify(tileUrl)}, {
      maxZoom: 18,
      attribution: ${JSON.stringify(tileAttribution)},
    }).addTo(map);
    for (const item of data) {
      baseLines.push(L.polyline(item.route.map((point) => [point.lat, point.lon]), {
        color: item.color,
        weight: 4,
        opacity: 0.9,
      }).addTo(map));
    }
    selectionLayer = L.layerGroup().addTo(map);
    const allPoints = data.flatMap((item) => item.route)
      .map((point) => [point.lat, point.lon]);
    map.fitBounds(L.latLngBounds(allPoints), { padding: [24, 24] });
    markers = data.map((item) => L.circleMarker(
      [item.route[0].lat, item.route[0].lon],
      { radius: 8, color: '#fff', weight: 2, fillColor: item.color, fillOpacity: 1 },
    ).addTo(map));
  } else {
    document.getElementById('run-map').innerHTML =
      '<p class="map-error">Map unavailable: Leaflet/Esri basemap could not load (internet required).</p>';
  }

  const routeSlice = (route, start, end, key) => {
    const usable = route.filter((point) => Number.isFinite(point[key]));
    if (usable.length < 2) return null;
    const low = Math.max(start, usable[0][key]);
    const high = Math.min(end, usable[usable.length - 1][key]);
    if (!(high > low)) return null;
    const at = (value) => {
      if (value <= usable[0][key]) return usable[0];
      if (value >= usable[usable.length - 1][key]) return usable[usable.length - 1];
      let left = 0;
      let right = usable.length - 1;
      while (left < right) {
        const middle = Math.floor((left + right) / 2);
        if (usable[middle][key] < value) left = middle + 1;
        else right = middle;
      }
      const after = usable[left];
      const before = usable[left - 1];
      const span = after[key] - before[key];
      const fraction = span > 0 ? (value - before[key]) / span : 0;
      return {
        lat: before.lat + fraction * (after.lat - before.lat),
        lon: before.lon + fraction * (after.lon - before.lon),
      };
    };
    const points = [at(low)];
    for (const point of usable) {
      if (point[key] > low && point[key] < high) points.push(point);
    }
    points.push(at(high));
    return points;
  };

  const applySelection = (detail) => {
    if (!selectionLayer) return;
    selectionLayer.clearLayers();
    baseLines.forEach((line) => line.setStyle({ opacity: 0.9, weight: 4 }));
    if (!detail || !(detail.end > detail.start)) return;
    const key = detail.mode === 'distance' ? 'd' : 't';
    data.forEach((item, index) => {
      const points = routeSlice(item.route, detail.start, detail.end, key);
      if (!points || points.length < 2) return;
      const coords = points.map((point) => [point.lat, point.lon]);
      L.polyline(coords, {
        color: item.color,
        weight: 7,
        opacity: 1,
        lineCap: 'round',
      }).addTo(selectionLayer);
      for (const point of [coords[0], coords[coords.length - 1]]) {
        L.circleMarker(point, {
          radius: 5,
          color: '#fff',
          weight: 2,
          fillColor: item.color,
          fillOpacity: 1,
        }).addTo(selectionLayer);
      }
      baseLines[index]?.setStyle({ opacity: 0.22 });
    });
  };
  document.addEventListener('focus-selection', (event) => applySelection(event.detail));

  const update = () => {
    const seconds = Number(slider.value);
    document.getElementById('playback-time').textContent = clock(seconds);
    data.forEach((item, index) => {
      const at = Math.min(seconds, item.duration);
      document.getElementById('readout-' + item.key).textContent =
        clock(at) + (seconds >= item.duration ? ' · finished' : '');
      if (markers) {
        const point = positionAt(item.route, at);
        markers[index].setLatLng([point.lat, point.lon]);
      }
    });
    document.dispatchEvent(new CustomEvent('focus-playback', { detail: { seconds } }));
  };
  slider.addEventListener('input', update);
  update();
})();
</script>` : '';

  const runCount = activities.length;
  const runNoun = runCount === 1 ? 'run' : 'runs';
  const title = runCount === 1
    ? `Run — ${activities[0].name}`
    : `Run comparison — ${runCount} runs`;
  const plotMetrics = [
    { key: 'hr', label: 'Heart rate', short: 'HR', unit: 'bpm', plotFormat: 'integer',
      value: (sample) => sample.hr, format: numberLabel, defaultMin: DEFAULT_HR_MIN },
    { key: 'power', label: 'Power', short: 'Power', unit: 'W', plotFormat: 'integer',
      value: (sample) => sample.power, format: numberLabel, minZero: true },
    { key: 'pace', label: 'Pace', short: 'Pace', unit: '/km', plotFormat: 'pace',
      value: (sample) => (sample.speed > 0.1 ? 1000 / sample.speed : null),
      format: paceLabel, invert: true, defaultMax: DEFAULT_PACE_MAX },
    { key: 'cadence', label: 'Cadence', short: 'Cadence', unit: 'spm', plotFormat: 'integer',
      value: (sample) => (Number.isFinite(sample.cad) ? sample.cad * 2 : null),
      format: numberLabel, minZero: true, defaultMin: DEFAULT_CADENCE_MIN },
    { key: 'alt', label: 'Elevation', short: 'Elev', unit: 'm', plotFormat: 'integer',
      value: (sample) => sample.alt, format: numberLabel },
  ];
  const plotSection = buildFocusPlots({
    series: runs.map((run) => ({
      name: run.activity.name,
      date: fmtDate(run.activity.date),
      maxHr: run.maxHr,
      color: run.color,
      dash: run.dash,
      samples: run.activity.samples || [],
      intervals: intervalsWithTimes(run.laps.laps),
    })),
    metrics: plotMetrics,
    typeColors: RUN_TYPE_COLORS,
    colors,
    sport: 'run',
    vo2max: vo2maxSettings,
  });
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
.playback input[type="range"] { width:100%; accent-color:${runs[0]?.color || '#4DABF7'}; }
.readouts { display:flex; gap:20px; flex-wrap:wrap; color:${colors.muted};
  font-size:11px; }
.readouts b { color:${colors.text}; font-variant-numeric:tabular-nums; }
.dot { display:inline-block; width:8px; height:8px; border-radius:50%;
  margin-right:4px; vertical-align:1px; }
.table-wrap { overflow-x:auto; }
.interval-table-area { width:max-content; max-width:100%; margin:0 auto; }
.lap-table { width:max-content; min-width:900px; border-collapse:collapse;
  font-size:11px; font-variant-numeric:tabular-nums; }
.lap-table th, .lap-table td { padding:7px 8px; border-bottom:1px solid ${colors.border};
  text-align:right; white-space:nowrap; }
.lap-table th:first-child, .lap-table td:first-child { text-align:left; }
.lap-table thead th { color:${colors.muted}; font-size:9px; text-transform:uppercase;
  letter-spacing:.05em; vertical-align:top; }
.lap-table .lap-num { font-weight:600; vertical-align:middle; }
.lap-table thead th:first-child,
.lap-table td.lap-num,
.lap-table .activity-cell,
.lap-table .date-cell,
.summary-table .activity-cell,
.summary-table .date-cell { width:1%; }
.lap-table .activity-cell, .summary-table .activity-cell {
  text-align:left; white-space:nowrap;
}
.date-cell { text-align:left; white-space:nowrap; color:${colors.muted}; }
.lap-table tbody tr.activity-row td {
  border-bottom: 0;
}
.lap-table tbody tr.activity-row td.lap-num {
  border-bottom: 1px solid ${dark ? 'rgba(139,148,158,.55)' : 'rgba(100,116,139,.45)'};
}
.lap-table tbody tr.lap-alt td {
  background: ${dark ? 'rgba(148,163,184,.07)' : 'rgba(148,163,184,.13)'};
}
.lap-table tbody tr.lap-end td {
  border-bottom: 1px solid ${dark ? 'rgba(139,148,158,.55)' : 'rgba(100,116,139,.45)'};
}
.summary-block { margin-top:16px; }
.summary-block h3 { margin:0 0 6px; font-size:12px; font-weight:650; }
.summary-table { width:max-content; border-collapse:collapse; font-size:11px;
  font-variant-numeric:tabular-nums; }
.summary-table th, .summary-table td { padding:7px 8px;
  border-bottom:1px solid ${colors.border}; text-align:right; white-space:nowrap; }
.summary-table th:first-child, .summary-table td:first-child { text-align:left; }
.summary-table thead th { color:${colors.muted}; font-size:9px;
  text-transform:uppercase; letter-spacing:.05em; vertical-align:top; }
.summary-table .th-unit, .lap-table .th-unit {
  display:block; margin-top:2px; color:${colors.muted}; font-size:9px;
  font-weight:400; text-transform:none; letter-spacing:0;
}
.summary-table .summary-row td { background: rgba(148, 163, 184, 0.08); }
.vo2max-panel { margin-top:0; margin-bottom:18px; }
.run-vo2max-table { min-width:680px; }
.run-vo2max-table .vo2max-method { text-align:left; white-space:nowrap; }
.run-vo2max-table .vo2max-value { font-size:13px; font-weight:650; }
.run-vo2max-table .vo2max-empty { color:${colors.muted}; }
.run-vo2max-table .vo2max-detail { text-align:left; color:${colors.muted}; white-space:nowrap; }
.vo2max-note { margin:8px 0 0; color:${colors.muted}; font-size:10px; line-height:1.5; }
.lap-table .summary-row td, .lap-table .summary-row th {
  background: rgba(148, 163, 184, 0.08);
  border-top: 1px solid ${colors.border};
  font-weight: 650;
}
.interval-controls { display:flex; flex-direction:column; align-items:flex-start;
  gap:10px; margin:8px 0 10px; }
.filter-group { display:flex; flex-direction:column; gap:4px; }
.filter-label { color:${colors.muted}; font-size:9px; text-transform:uppercase;
  letter-spacing:.05em; }
.column-filters, .interval-filters {
  display:grid; gap:6px 8px;
  align-items:center; color:${colors.muted}; font-size:10px;
}
.column-filters { grid-auto-flow:column; grid-auto-columns:100px; width:max-content; }
.interval-filters { grid-template-columns:repeat(5, 104px); width:max-content; }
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
.type-count { margin-left:auto; }
.type-dot { width:8px; height:8px; border-radius:50%; background:currentColor; }
.type-warmup { color:#38bdf8; }
.type-run { color:#22c55e; }
.type-rest { color:#94a3b8; }
.type-cooldown { color:#fb7185; }
.type-recovery { color:#a78bfa; }
.type-count { color:${colors.muted}; }
.type-badge { display:inline-block; padding:1px 5px; border:1px solid currentColor;
  border-radius:999px; font-size:9px; font-weight:600; }
.lap-off { display:none; }
.lap-table td.is-type-off > .lap-value { display:none; }
.lap-table td.is-type-off > .lap-off { display:inline; }
.lap-table td.is-type-off .type-badge { opacity:.35; }
.selectable tbody tr { cursor:pointer; }
.selectable tbody tr.is-selected td,
.selectable tbody tr.is-selected th {
  background: rgba(77, 171, 247, 0.18);
}
${focusPlotCss(colors)}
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
<header><p class="eyebrow">GPXstack · ${runCount === 1 ? 'Run view' : 'Run comparison'}</p>
<h1>${runCount === 1 ? escapeHtml(activities[0].name) : 'Run comparison'}</h1>
<p class="sub">${runCount} ${runNoun} · laps or workout intervals · real elapsed-time route playback</p></header>
<div class="athletes">${athleteCards}</div>
${vo2maxBlock}
${mapSection}
${plotSection}
<section class="panel">
  <h2>Intervals</h2>
  ${maxLaps ? `<div class="interval-table-area">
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
    <div class="table-wrap"><table class="lap-table selectable">
      <thead><tr><th>Lap</th><th>Activity</th><th class="date-cell">Date</th>${lapHeaders}</tr></thead>
      <tbody>${lapRows}</tbody>
    </table></div>
    <div class="summary-block">
      <h3>Summary</h3>
      <div class="table-wrap"><table class="summary-table">
        <thead><tr>${summaryHeaders}</tr></thead>
        <tbody>${summaryRows}</tbody>
      </table></div>
    </div>
  </div>` : '<p class="muted">No lap data.</p>'}
</section>
<footer>Generated by GPXstack${hasMap ? ' · map tiles © Esri' : ''}</footer>
</div>
${mapScript}
<script>
(() => {
  const pad2 = (value) => String(Math.floor(Math.abs(value))).padStart(2, '0');
  const fmtDistance = (meters) => {
    if (!Number.isFinite(meters) || meters <= 0) return '—';
    const km = meters / 1000;
    return km >= 10 ? km.toFixed(1) : km.toFixed(2);
  };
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
  const fmtPace = (secondsPerKm) => {
    if (!Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return '—';
    const total = Math.round(secondsPerKm);
    const minutes = Math.floor(total / 60);
    const secs = total % 60;
    return minutes + ':' + pad2(secs);
  };
  const num = (value) => (value === '' || value === undefined ? NaN : Number(value));
  const vo2maxSettings = ${JSON.stringify(vo2maxSettings || {})};
  const summaryVo2max = (distance, timer, hr, maxHr, ascent, descent) => {
    if (!(distance > 0) || !(timer > 0) || !(hr > 0) || !(maxHr > 0)) return null;
    const useElevation = vo2maxSettings.useElevationCorrection !== false;
    const positive = Number.isFinite(vo2maxSettings.positiveCorrection)
      ? vo2maxSettings.positiveCorrection : 2;
    const negative = Number.isFinite(vo2maxSettings.negativeCorrection)
      ? vo2maxSettings.negativeCorrection : -1;
    const factor = Number.isFinite(vo2maxSettings.correctionFactor)
      ? vo2maxSettings.correctionFactor : 1;
    const corrected = distance + (useElevation
      ? positive * (Number.isFinite(ascent) ? ascent : 0)
        + negative * (Number.isFinite(descent) ? descent : 0)
      : 0);
    if (!(corrected > 0)) return null;
    const speed = 60 * corrected / timer;
    const expected = Math.exp(((hr / maxHr) - 1.00466) / 0.68725);
    if (!(expected > 0)) return null;
    const speedAt100 = speed / expected;
    const value = -4.6 + 0.182258 * speedAt100 + 0.000104 * speedAt100 ** 2;
    return Number.isFinite(value) ? Math.max(0, value) * factor : null;
  };
  const setSummary = (run, metric, text) => {
    const cell = document.querySelector(
      '.summary-row [data-sum-run="' + run + '"][data-sum-metric="' + metric + '"]',
    );
    if (cell) cell.textContent = text;
  };
  const updateRunSummary = (hidden) => {
    const runIndexes = [...new Set(
      [...document.querySelectorAll('.summary-row [data-sum-run]')]
        .map((cell) => cell.dataset.sumRun),
    )];
    for (const run of runIndexes) {
      let distance = 0;
      let timer = 0;
      let hrSum = 0;
      let hrWeight = 0;
      let cadenceSum = 0;
      let cadenceWeight = 0;
      let strideSum = 0;
      let strideDistance = 0;
      let ascent = 0;
      let descent = 0;
      let maxHr = null;
      let visible = 0;
      for (const cell of document.querySelectorAll(
        '.lap-table tbody tr:not(.summary-row) [data-col="type"][data-run="' + run + '"]',
      )) {
        if (hidden.has(cell.dataset.lapType)) continue;
        visible += 1;
        const lapDistance = num(cell.dataset.distance);
        const lapTimer = num(cell.dataset.timer);
        if (Number.isFinite(lapDistance)) distance += lapDistance;
        if (Number.isFinite(lapTimer)) timer += lapTimer;
        const lapAscent = num(cell.dataset.ascent);
        const lapDescent = num(cell.dataset.descent);
        if (Number.isFinite(lapAscent)) ascent += lapAscent;
        if (Number.isFinite(lapDescent)) descent += lapDescent;
        if (maxHr === null) {
          const value = num(cell.dataset.maxHr);
          if (Number.isFinite(value)) maxHr = value;
        }
        const hr = num(cell.dataset.hr);
        if (Number.isFinite(hr) && Number.isFinite(lapTimer) && lapTimer > 0) {
          hrSum += hr * lapTimer;
          hrWeight += lapTimer;
        }
        const cadence = num(cell.dataset.cadence);
        if (Number.isFinite(cadence) && Number.isFinite(lapTimer) && lapTimer > 0) {
          cadenceSum += cadence * lapTimer;
          cadenceWeight += lapTimer;
        }
        const stride = num(cell.dataset.stride);
        if (Number.isFinite(stride) && Number.isFinite(lapDistance) && lapDistance > 0) {
          strideSum += stride * lapDistance;
          strideDistance += lapDistance;
        }
      }
      if (!visible) {
        for (const metric of ['dist', 'time', 'pace', 'vo2max', 'hr', 'cadence', 'stride']) {
          setSummary(run, metric, '—');
        }
        continue;
      }
      const hrValue = hrWeight > 0 ? hrSum / hrWeight : null;
      const vo2max = summaryVo2max(distance, timer, hrValue, maxHr, ascent, descent);
      setSummary(run, 'dist', fmtDistance(distance));
      setSummary(run, 'time', fmtDuration(timer));
      setSummary(run, 'pace', fmtPace(distance > 0 && timer > 0 ? (timer / distance) * 1000 : null));
      setSummary(run, 'vo2max', Number.isFinite(vo2max) ? vo2max.toFixed(1) : '—');
      setSummary(run, 'hr', Number.isFinite(hrValue) ? String(Math.round(hrValue)) : '—');
      setSummary(run, 'cadence', cadenceWeight > 0
        ? String(Math.round((cadenceSum / cadenceWeight) * 2)) : '—');
      setSummary(run, 'stride', strideDistance > 0
        ? (strideSum / strideDistance).toFixed(2) : '—');
    }
  };

  const typeFilters = [...document.querySelectorAll('[data-interval-filter]')];
  const applyTypes = () => {
    const hidden = new Set(typeFilters.filter((input) => !input.checked)
      .map((input) => input.dataset.intervalFilter));
    for (const row of document.querySelectorAll('.lap-table tbody tr')) {
      if (row.classList.contains('summary-row')) continue;
      const types = (row.dataset.lapTypes || '').split(',').filter(Boolean);
      row.hidden = types.length > 0 && types.every((type) => hidden.has(type));
      for (const cell of row.querySelectorAll('[data-lap-type]')) {
        cell.classList.toggle('is-type-off', hidden.has(cell.dataset.lapType));
      }
    }
    updateRunSummary(hidden);
  };
  typeFilters.forEach((input) => input.addEventListener('change', applyTypes));
  applyTypes();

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
      row.classList.toggle('is-selected');
    });
  });

  document.querySelectorAll('.template-select').forEach((select) => {
    select.addEventListener('change', () => {
      if (window.opener && typeof window.opener.applyWorkoutTemplate === 'function') {
        window.opener.applyWorkoutTemplate(
          select.dataset.activityKey, select.value, 'run',
        );
      }
    });
  });
})();
</script>
<script>${focusPlotScript()}</script>
</body></html>`;
}
