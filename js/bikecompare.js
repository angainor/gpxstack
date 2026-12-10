// Self-contained bike focus window for 2–4 rides.

import { activityDuration, buildRunRoute } from './run.js';
import { buildBikeIntervalData } from './bike.js';
import { deviceLabel } from './device.js';
import {
  escapeHtml,
  fmtCadence,
  fmtDate,
  fmtDistance,
  fmtDistanceValue,
  fmtDuration,
  fmtElevation,
  fmtHr,
  fmtHrValue,
  fmtPower,
  fmtPowerValue,
  fmtSpeed,
  fmtSpeedValue,
} from './format.js';
import {
  buildFocusPlots,
  decimalLabel,
  focusPlotCss,
  focusPlotScript,
  intervalsWithTimes,
  numberLabel,
} from './focusplots.js';
import { DEFAULT_HR_MIN } from './plot-axis.js';
import { isIndoorCyclingActivity } from './activity-type.js';

export function buildCyclingVo2maxBlock(bikes, estimates) {
  const lookup = estimates instanceof Map
    ? estimates
    : new Map(Object.entries(estimates || {}));
  const estimated = bikes.filter((bike) => lookup.has(bike.activity?.id));
  if (!estimated.length) return '';
  const value = (number) => (Number.isFinite(number) ? number.toFixed(1) : '—');
  const rows = estimated.map((bike) => {
    const estimate = lookup.get(bike.activity.id) || {};
    const efforts = estimate.efforts || [];
    const average = estimate.average || {};
    const windows = Array.isArray(estimate.windows) ? estimate.windows : [];
    const rolling = windows.find((entry) => entry.seconds === 600)
      || { count: 0, mean: null, min: null, max: null };
    const acsmTitle = estimate.acsmSource === 'average'
      ? ' title="Whole-activity session average; no 5-min steady window"'
      : (estimate.reasons?.acsm
        ? ` title="${escapeHtml(estimate.reasons.acsm)}"` : '');
    let steadyMethod = '5-min steady';
    let steadyDetail = 'No steady window';
    if (efforts.length) {
      const best = efforts.reduce((a, b) => (b.power > a.power ? b : a), efforts[0]);
      steadyDetail = `${efforts.length} × ${fmtDuration(best.duration)} @ `
        + `${Math.round(best.power)} W / ${Math.round(best.hr)} bpm`;
    } else if (estimate.acsmSource === 'average'
      && Number.isFinite(average.power) && Number.isFinite(average.hr)) {
      steadyMethod = 'Session average';
      steadyDetail = 'Whole-activity average @ '
        + `${Math.round(average.power)} W / ${Math.round(average.hr)} bpm`;
    }
    const rollingCount = Number.isFinite(rolling.count) ? rolling.count : 0;
    return '<tr>'
      + '<td class="activity-cell" rowspan="2">'
      + `<span class="dot" style="background:${bike.color}"></span>`
      + `${escapeHtml(bike.activity.name)} `
      + `<span class="muted">· ${fmtDate(bike.activity.date)}</span></td>`
      + `<td class="vo2max-method">${steadyMethod}</td>`
      + `<td class="vo2max-value"${acsmTitle}>${value(estimate.acsm)}</td>`
      + '<td class="vo2max-empty">—</td>'
      + '<td class="vo2max-empty">—</td>'
      + `<td class="vo2max-efforts">${escapeHtml(steadyDetail)}</td>`
      + '</tr>'
      + '<tr>'
      + '<td class="vo2max-method">10-min rolling</td>'
      + `<td class="vo2max-value">${value(rolling.mean)}</td>`
      + `<td class="vo2max-value">${value(rolling.min)}</td>`
      + `<td class="vo2max-value">${value(rolling.max)}</td>`
      + `<td class="vo2max-efforts" title="10-minute windows start after 15:00; 1-minute step">`
      + `${rollingCount} windows</td>`
      + '</tr>';
  }).join('');
  const note = 'Both estimates use body weight, resting HR and the max HR on the activity date; '
    + 'they are not lab values. '
    + 'The steady estimate is the median of the highest-power 5-min steady windows; '
    + 'when none qualify, it falls back to the whole-activity average. '
    + 'The 10-min rolling estimate starts after 15 minutes, steps every minute, and '
    + 'reports the mean, min and max across its windows. '
    + 'Activities without power and HR show no estimate.';
  return '<section class="panel vo2max-panel">'
    + '<h2>Effective Cycling VO2max</h2>'
    + '<p class="sub">Cycling activities with power and HR. '
    + 'ACSM + HR reserve from 5-minute steady windows and 10-minute rolling windows.</p>'
    + '<div class="table-wrap"><table class="summary-table vo2max-table">'
    + '<thead><tr><th>Activity</th><th>Estimate</th>'
    + '<th>Mean <span class="th-unit">[mL/kg/min]</span></th>'
    + '<th>Min <span class="th-unit">[mL/kg/min]</span></th>'
    + '<th>Max <span class="th-unit">[mL/kg/min]</span></th>'
    + '<th>Windows / detail</th></tr></thead>'
    + `<tbody>${rows}</tbody></table></div>`
    + `<p class="vo2max-note">${note}</p>`
    + '</section>';
}

export function buildBikeCompareHtml(activities, {
  dark = false,
  palette = [],
  templates = [],
  attachments = {},
  cyclingVo2max = new Map(),
} = {}) {
  const bikes = activities.map((activity, index) => {
    const activityKey = activity.sourceName || activity.name || activity.id;
    const wantedSlug = attachments[activityKey] || '';
    const template = templates.find((entry) => entry.slug === wantedSlug) || null;
    const intervalData = buildBikeIntervalData(activity, { template });
    const paletteEntry = palette.length ? palette[index % palette.length] : null;
    return {
      activity,
      activityKey,
      color: paletteEntry?.color || activity.color || '#4DABF7',
      dash: [...(paletteEntry?.dash || activity.dash || [])],
      intervals: intervalData.intervals,
      intervalSource: intervalData.source,
      templateSlug: template?.slug || '',
      templateName: template?.name || '',
      duration: activityDuration(activity) ?? activity.stats?.duration ?? 0,
      route: buildRunRoute(activity),
    };
  });
  const vo2maxBlock = buildCyclingVo2maxBlock(bikes, cyclingVo2max);
  const colors = dark ? {
    bg: '#0b0f14', panel: '#131a23', panel2: '#0f151d', border: '#222c38',
    text: '#e6edf3', muted: '#8b949e',
  } : {
    bg: '#f4f7fb', panel: '#ffffff', panel2: '#f1f5f9', border: '#e2e8f0',
    text: '#0f172a', muted: '#64748b',
  };
  const bikeTypeColors = {
    auto: '#38bdf8',
    lap: colors.muted,
    work: '#22c55e',
    warmup: '#38bdf8',
    recovery: '#a78bfa',
    cooldown: '#fb7185',
    rest: '#94a3b8',
  };
  const maxTime = Math.max(0, ...bikes.map((bike) => bike.duration));
  const sliderMax = Math.max(1, Math.round(maxTime));
  const maxIntervals = Math.max(0, ...bikes.map((bike) => bike.intervals.length));
  const cumulativeByBike = bikes.map((bike) => {
    let total = 0;
    let seen = false;
    return bike.intervals.map((lap) => {
      if (Number.isFinite(lap.distance)) {
        total += lap.distance;
        seen = true;
      }
      return seen ? total : null;
    });
  });
  const intervalColumns = [
    ['cum', 'Cum. dist'],
    ['type', 'Type'],
    ['time', 'Time'],
    ['speed', 'Speed'],
    ['power', 'Power'],
    ['hr', 'HR'],
    ['cadence', 'Cadence'],
  ];
  const columnFilters = intervalColumns.map(([key, label]) => (
    `<label class="column-filter"><input type="checkbox" data-column-filter="${key}" checked> ${label}</label>`
  )).join('');

  const typeLabels = {
    warmup: 'Warmup',
    work: 'Work',
    recovery: 'Recovery',
    cooldown: 'Cooldown',
    rest: 'Rest',
    auto: 'Auto',
    lap: 'Lap',
  };
  const typeOrder = ['warmup', 'work', 'recovery', 'cooldown', 'rest', 'auto'];
  const intervalCounts = new Map(typeOrder.map((type) => [type, 0]));
  for (const bike of bikes) {
    for (const lap of bike.intervals) {
      if (intervalCounts.has(lap.type)) {
        intervalCounts.set(lap.type, (intervalCounts.get(lap.type) || 0) + 1);
      }
    }
  }
  const filterTypes = typeOrder.filter((type) => (intervalCounts.get(type) || 0) > 0);
  const intervalTypeFilters = filterTypes.map((type) => {
    const count = intervalCounts.get(type) || 0;
    return `<label class="type-filter">
      <input type="checkbox" data-interval-filter="${type}" checked>
      <span class="type-dot type-${type}"></span>
      <span>${escapeHtml(typeLabels[type] || type)}</span>
      <span class="type-count">${count}</span>
    </label>`;
  }).join('');

  const lapHeaders = '<th data-col="cum">Cum. dist <span class="th-unit">[km]</span></th>'
    + '<th data-col="type">Type</th>'
    + '<th data-col="time">Time</th>'
    + '<th data-col="speed">Speed <span class="th-unit">[km/h]</span></th>'
    + '<th data-col="power">Power <span class="th-unit">[W]</span></th>'
    + '<th data-col="hr">HR <span class="th-unit">[bpm]</span></th>'
    + '<th data-col="cadence">Cadence <span class="th-unit">[rpm]</span></th>';
  const summaryHeaders = '<th>Activity</th><th class="date-cell">Date</th>'
    + '<th data-col="cum">Distance <span class="th-unit">[km]</span></th>'
    + '<th data-col="time">Time</th>'
    + '<th data-col="speed">Speed <span class="th-unit">[km/h]</span></th>'
    + '<th data-col="power">Power <span class="th-unit">[W]</span></th>'
    + '<th data-col="hr">HR <span class="th-unit">[bpm]</span></th>'
    + '<th data-col="cadence">Cadence <span class="th-unit">[rpm]</span></th>';
  const lapRows = Array.from({ length: maxIntervals }, (_, index) => {
    const groupRows = [];
    bikes.forEach((bike, bikeIndex) => {
      const lap = bike.intervals[index];
      if (lap) groupRows.push({ lap, bike, bikeIndex });
    });
    return groupRows.map(({ lap, bike, bikeIndex }, rowIndex) => {
      const classes = [
        'activity-row',
        index % 2 === 1 ? 'lap-alt' : '',
        rowIndex === groupRows.length - 1 ? 'lap-end' : '',
      ].filter(Boolean).join(' ');
      const speed = Number.isFinite(lap.distance) && lap.distance > 0
        && Number.isFinite(lap.timer) && lap.timer > 0
        ? lap.distance / lap.timer : null;
      const cumulative = cumulativeByBike[bikeIndex]?.[index];
      return `<tr class="${classes}" data-lap-types="${lap.type}" data-sync-row="lap-${index}">
        ${rowIndex === 0 ? `<td class="lap-num" rowspan="${groupRows.length}">${index + 1}</td>` : ''}
        <td class="activity-cell"><span class="dot" style="background:${bike.color}"></span>${escapeHtml(bike.activity.name)}</td>
        <td class="date-cell">${escapeHtml(fmtDate(bike.activity.date))}</td>
        <td data-col="cum">${escapeHtml(fmtDistanceValue(cumulative))}</td>
        <td data-col="type" data-lap-type="${lap.type}" data-bike="${bikeIndex}"
          data-distance="${Number.isFinite(lap.distance) ? lap.distance : ''}"
          data-duration="${Number.isFinite(lap.timer) ? lap.timer : ''}"
          data-power="${Number.isFinite(lap.power) ? lap.power : ''}"
          data-hr="${Number.isFinite(lap.hr) ? lap.hr : ''}"
          data-cadence="${Number.isFinite(lap.cadence) ? lap.cadence : ''}">
          <span class="type-badge type-${lap.type}">${escapeHtml(lap.typeLabel)}</span></td>
        <td data-col="time">${escapeHtml(fmtDuration(lap.timer))}</td>
        <td data-col="speed">${escapeHtml(fmtSpeedValue(speed))}</td>
        <td data-col="power">${escapeHtml(fmtPowerValue(lap.power))}</td>
        <td data-col="hr">${escapeHtml(fmtHrValue(lap.hr))}</td>
        <td data-col="cadence">${Number.isFinite(lap.cadence) ? Math.round(lap.cadence) : '—'}</td>
      </tr>`;
    }).join('');
  }).join('');

  const summarizeBike = (bike) => {
    let distance = 0;
    let distanceSeen = false;
    let timer = 0;
    let powerSum = 0;
    let powerTime = 0;
    let hrSum = 0;
    let hrTime = 0;
    let cadenceSum = 0;
    let cadenceTime = 0;
    for (const lap of bike.intervals) {
      if (Number.isFinite(lap.distance)) {
        distance += lap.distance;
        distanceSeen = true;
      }
      const lapTimer = Number.isFinite(lap.timer) ? lap.timer : 0;
      timer += lapTimer;
      if (Number.isFinite(lap.power) && lapTimer > 0) {
        powerSum += lap.power * lapTimer;
        powerTime += lapTimer;
      }
      if (Number.isFinite(lap.hr) && lapTimer > 0) {
        hrSum += lap.hr * lapTimer;
        hrTime += lapTimer;
      }
      if (Number.isFinite(lap.cadence) && lapTimer > 0) {
        cadenceSum += lap.cadence * lapTimer;
        cadenceTime += lapTimer;
      }
    }
    return {
      distance: distanceSeen ? distance : null,
      timer,
      power: powerTime > 0 ? powerSum / powerTime : null,
      hr: hrTime > 0 ? hrSum / hrTime : null,
      cadence: cadenceTime > 0 ? cadenceSum / cadenceTime : null,
    };
  };
  const summaryRows = bikes.map((bike, bikeIndex) => {
    const summary = summarizeBike(bike);
    const summarySpeed = summary.distance > 0 && summary.timer > 0
      ? summary.distance / summary.timer : null;
    return `<tr class="summary-row">
      <td class="activity-cell"><span class="dot" style="background:${bike.color}"></span>${escapeHtml(bike.activity.name)}</td>
      <td class="date-cell">${escapeHtml(fmtDate(bike.activity.date))}</td>
      <td data-col="cum" data-sum-bike="${bikeIndex}" data-sum-metric="distance">${summary.distance !== null
        ? escapeHtml(fmtDistanceValue(summary.distance)) : '—'}</td>
      <td data-col="time" data-sum-bike="${bikeIndex}" data-sum-metric="time">${summary.timer > 0
        ? escapeHtml(fmtDuration(summary.timer)) : '—'}</td>
      <td data-col="speed" data-sum-bike="${bikeIndex}" data-sum-metric="speed">${escapeHtml(fmtSpeedValue(summarySpeed))}</td>
      <td data-col="power" data-sum-bike="${bikeIndex}" data-sum-metric="power">${escapeHtml(fmtPowerValue(summary.power))}</td>
      <td data-col="hr" data-sum-bike="${bikeIndex}" data-sum-metric="hr">${escapeHtml(fmtHrValue(summary.hr))}</td>
      <td data-col="cadence" data-sum-bike="${bikeIndex}" data-sum-metric="cadence">${Number.isFinite(summary.cadence) ? Math.round(summary.cadence) : '—'}</td>
    </tr>`;
  }).join('');
  const intervalLabel = (bike) => {
    if (bike.intervalSource === 'template') return `workout: ${bike.templateName}`;
    if (bike.intervalSource === 'auto') return 'auto-detected power intervals';
    if (bike.intervalSource === 'recorded') return 'recorded intervals';
    return 'no intervals';
  };

  const cards = bikes.map((bike) => {
    const stats = bike.activity.stats || {};
    const templateOptions = templates.map((template) => (
      `<option value="${escapeHtml(template.slug)}"${template.slug === bike.templateSlug ? ' selected' : ''}>${escapeHtml(template.name)}</option>`
    )).join('');
    return `<section class="athlete" style="--accent:${bike.color}">
      <div class="athlete-title">
        <h2>${escapeHtml(bike.activity.name)}</h2>
        <select class="template-select" data-activity-key="${escapeHtml(bike.activityKey)}"
          data-current="${escapeHtml(bike.templateSlug)}"
          aria-label="Workout for ${escapeHtml(bike.activity.name)}">
          <option value="">No workout</option>${templateOptions}
        </select>
      </div>
      <p class="meta">${escapeHtml(fmtDate(bike.activity.date))} · ${escapeHtml(intervalLabel(bike))}</p>
      <dl>
        <div><dt>Distance</dt><dd>${escapeHtml(fmtDistance(stats.distance))}</dd></div>
        <div><dt>Time</dt><dd>${escapeHtml(fmtDuration(bike.duration))}</dd></div>
        <div><dt>Avg speed</dt><dd>${escapeHtml(fmtSpeed(stats.avgSpeed))}</dd></div>
        <div><dt>Max speed</dt><dd>${escapeHtml(fmtSpeed(stats.maxSpeed))}</dd></div>
        <div><dt>Avg power</dt><dd>${escapeHtml(fmtPower(stats.avgPower))}</dd></div>
        <div><dt>NP</dt><dd>${escapeHtml(fmtPower(stats.normalizedPower))}</dd></div>
        <div><dt>Avg HR</dt><dd>${escapeHtml(fmtHr(stats.avgHr))}</dd></div>
        <div><dt>Elev. gain</dt><dd>${escapeHtml(fmtElevation(stats.elevationGain))}</dd></div>
        <div><dt>Device</dt><dd>${escapeHtml(deviceLabel(bike.activity.fileId))}</dd></div>
      </dl>
    </section>`;
  }).join('');

  const mapBikes = bikes.filter((bike) => bike.route.length > 1);
  const hasMap = mapBikes.length >= 1;
  const mapData = mapBikes.map((bike, index) => ({
    key: `r${index}`,
    route: bike.route,
    duration: bike.duration,
    color: bike.color,
  }));
  const readouts = mapBikes.map((bike, index) => (
    `<span><i class="dot" style="background:${bike.color}"></i>
      ${escapeHtml(bike.activity.name)} <b id="readout-r${index}">0:00</b></span>`
  )).join('');
  const mapSection = hasMap ? `
    <section class="panel">
      <h2>Route playback</h2>
      <p class="sub">Outdoor GPS routes. Real elapsed time; the longest ride sets the slider.
        Indoor rides have no map but are included in the interval table.</p>
      <div id="run-map" class="run-map"></div>
      <div class="playback">
        <div class="playback-head"><strong id="playback-time">0:00</strong>
          <span class="muted">longest ride ${escapeHtml(fmtDuration(maxTime))}</span></div>
        <input id="time-slider" type="range" min="0" max="${sliderMax}"
          step="1" value="0" aria-label="Real elapsed time">
        <div class="readouts">${readouts}</div>
      </div>
    </section>` : `
    <section class="panel">
      <h2>Route playback</h2>
      <p class="muted">${activities.length === 1
        ? 'No GPS route for the selected ride.'
        : 'No GPS routes for the selected rides.'}</p>
      <p class="muted">Use the workout intervals table below.</p>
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
        color: item.color, weight: 4, opacity: 0.9,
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
        color: item.color, weight: 7, opacity: 1, lineCap: 'round',
      }).addTo(selectionLayer);
      for (const point of [coords[0], coords[coords.length - 1]]) {
        L.circleMarker(point, {
          radius: 5, color: '#fff', weight: 2,
          fillColor: item.color, fillOpacity: 1,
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

  const plotMetrics = [
    { key: 'power', label: 'Power', short: 'Power', unit: 'W', plotFormat: 'integer',
      value: (sample) => sample.power, format: numberLabel, minZero: true },
    { key: 'hr', label: 'Heart rate', short: 'HR', unit: 'bpm', plotFormat: 'integer',
      value: (sample) => sample.hr, format: numberLabel, defaultMin: DEFAULT_HR_MIN },
    { key: 'speed', label: 'Speed', short: 'Speed', unit: 'km/h', plotFormat: 'decimal',
      value: (sample) => (Number.isFinite(sample.speed) ? sample.speed * 3.6 : null),
      format: decimalLabel, minZero: true },
    { key: 'cadence', label: 'Cadence', short: 'Cadence', unit: 'rpm', plotFormat: 'integer',
      value: (sample) => sample.cad, format: numberLabel, minZero: true },
    { key: 'alt', label: 'Elevation', short: 'Elev', unit: 'm', plotFormat: 'integer',
      value: (sample) => sample.alt, format: numberLabel },
  ];
  const plotSection = buildFocusPlots({
    series: bikes.map((bike) => ({
      name: bike.activity.name,
      date: fmtDate(bike.activity.date),
      indoor: isIndoorCyclingActivity(bike.activity),
      color: bike.color,
      dash: bike.dash,
      samples: bike.activity.samples || [],
      // Generic recorded laps are not workout intervals; leave them uncolored.
      intervals: intervalsWithTimes(
        bike.intervals.filter((interval) => interval.type !== 'lap'),
      ),
    })),
    metrics: plotMetrics,
    typeColors: bikeTypeColors,
    colors,
    sport: 'bike',
  });

  const rideCount = activities.length;
  const rideNoun = rideCount === 1 ? 'ride' : 'rides';
  const title = rideCount === 1
    ? `Bike — ${activities[0].name}`
    : `Bike comparison — ${rideCount} rides`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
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
.athlete-title { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; }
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
.run-map { height:360px; margin:12px 0; border-radius:10px; overflow:hidden;
  background:${colors.panel2}; border:1px solid ${colors.border}; }
.map-error { margin:0; padding:24px; color:${colors.muted}; font-size:12px; }
.playback { display:flex; flex-direction:column; gap:8px; }
.playback-head { display:flex; justify-content:space-between; gap:12px; font-size:13px; }
.playback input[type="range"] { width:100%; accent-color:${bikes[0]?.color || '#4DABF7'}; }
.readouts { display:flex; gap:20px; flex-wrap:wrap; color:${colors.muted}; font-size:11px; }
.readouts b { color:${colors.text}; font-variant-numeric:tabular-nums; }
.dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:4px; }
.table-wrap { overflow-x:auto; }
.interval-table-area { width:max-content; max-width:100%; margin:0 auto; }
.interval-table { width:max-content; min-width:900px; border-collapse:collapse;
  font-size:11px; font-variant-numeric:tabular-nums; }
.interval-table th, .interval-table td { padding:7px 8px;
  border-bottom:1px solid ${colors.border}; text-align:right; white-space:nowrap; }
.interval-table th:first-child, .interval-table td:first-child { text-align:left; }
.interval-table .activity-cell { text-align:left; white-space:nowrap; }
.interval-table .date-cell { text-align:left; white-space:nowrap; color:${colors.muted}; }
.interval-table thead th { color:${colors.muted}; font-size:9px; text-transform:uppercase;
  letter-spacing:.05em; vertical-align:top; }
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
.summary-table .th-unit, .interval-table .th-unit {
  display:block; margin-top:2px; color:${colors.muted}; font-size:9px;
  font-weight:400; text-transform:none; letter-spacing:0;
}
.summary-table .summary-row td { background: rgba(148, 163, 184, 0.08); }
.vo2max-panel { margin-top:0; margin-bottom:18px; }
.vo2max-table { min-width:780px; }
.vo2max-table .vo2max-method { text-align:left; white-space:nowrap; }
.vo2max-table .vo2max-value { font-size:13px; font-weight:650; }
.vo2max-table .vo2max-empty { color:${colors.muted}; }
.vo2max-table .vo2max-efforts { text-align:left; color:${colors.muted}; white-space:nowrap; }
.vo2max-note { margin:8px 0 0; color:${colors.muted}; font-size:10px; line-height:1.5; }
.type-badge { display:inline-block; padding:1px 5px; border:1px solid currentColor;
  border-radius:999px; font-size:9px; font-weight:600; }
.type-auto { color:#38bdf8; }
.type-lap { color:${colors.muted}; }
.type-work { color:#22c55e; }
.type-warmup { color:#38bdf8; }
.type-recovery { color:#a78bfa; }
.type-cooldown { color:#fb7185; }
.type-rest { color:#94a3b8; }
.interval-controls { display:flex; flex-direction:column; align-items:flex-start;
  gap:10px; margin:10px 0 8px; }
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
.type-dot { width:8px; height:8px; border-radius:50%; background:currentColor; }
.type-count { margin-left:auto; }
.lap-off { display:none; }
.interval-table td.is-type-off > .lap-value { display:none; }
.interval-table td.is-type-off > .lap-off { display:inline; }
.interval-table td.is-type-off .type-badge { opacity:.35; }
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
<header><p class="eyebrow">GPXstack · ${rideCount === 1 ? 'Bike view' : 'Bike comparison'}</p>
<h1>${rideCount === 1 ? escapeHtml(activities[0].name) : 'Bike comparison'}</h1>
<p class="sub">${rideCount} ${rideNoun} · workout intervals · outdoor route playback</p></header>
<div class="athletes">${cards}</div>
${vo2maxBlock}
${mapSection}
${plotSection}
<section class="panel">
  <h2>Workout intervals</h2>
  <p class="sub">Recorded FIT laps, intervals auto-detected from power for
    SMART/indoor rides, or an attached workout. Time, average power,
    average HR and cadence.</p>
  ${templates.length ? '' : '<p class="sub muted">No workouts yet — create one on the Workouts page.</p>'}
  ${maxIntervals ? `<div class="interval-table-area">
    <div class="interval-controls">
      <div class="filter-group">
        <span class="filter-label">Columns</span>
        <div class="column-filters">${columnFilters}</div>
      </div>
      ${intervalTypeFilters ? `<div class="filter-group">
        <span class="filter-label">Interval type</span>
        <div class="interval-filters">${intervalTypeFilters}</div>
      </div>` : ''}
    </div>
    <div class="table-wrap"><table class="interval-table selectable">
      <thead><tr><th>Lap</th><th class="activity-cell">Activity</th><th class="date-cell">Date</th>${lapHeaders}</tr></thead>
      <tbody>${lapRows}</tbody></table></div>
    <div class="summary-block">
      <h3>Summary</h3>
      <div class="table-wrap"><table class="summary-table">
        <thead><tr>${summaryHeaders}</tr></thead>
        <tbody>${summaryRows}</tbody>
      </table></div>
    </div>
  </div>`
    : '<p class="muted">No workout intervals.</p>'}
</section>
<footer>Generated by GPXstack · map tiles © Esri</footer>
</div>
${mapScript}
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
  const fmtDistance = (meters) => {
    if (!Number.isFinite(meters)) return '—';
    const km = meters / 1000;
    if (km >= 100) return km.toFixed(0);
    if (km >= 10) return km.toFixed(1);
    return km.toFixed(2);
  };
  const setBikeSummary = (bike, metric, text) => {
    const cell = document.querySelector(
      '.summary-row [data-sum-bike="' + bike + '"][data-sum-metric="' + metric + '"]',
    );
    if (cell) cell.textContent = text;
  };
  const fmtSpeed = (mps) => (
    Number.isFinite(mps) ? (mps * 3.6).toFixed(1) : '—'
  );
  const updateBikeSummary = (hidden) => {
    const bikeIndexes = [...new Set(
      [...document.querySelectorAll('.summary-row [data-sum-bike]')]
        .map((cell) => cell.dataset.sumBike),
    )];
    for (const bike of bikeIndexes) {
      let distance = 0;
      let distanceSeen = false;
      let timer = 0;
      let powerSum = 0;
      let powerTime = 0;
      let hrSum = 0;
      let hrTime = 0;
      let cadenceSum = 0;
      let cadenceTime = 0;
      let visible = 0;
      for (const cell of document.querySelectorAll(
        '.interval-table tbody tr:not(.summary-row) [data-bike="' + bike + '"][data-lap-type]',
      )) {
        if (hidden.has(cell.dataset.lapType)) continue;
        visible += 1;
        const lapDistance = num(cell.dataset.distance);
        const lapTimer = num(cell.dataset.duration);
        const power = num(cell.dataset.power);
        const hr = num(cell.dataset.hr);
        const cadence = num(cell.dataset.cadence);
        if (Number.isFinite(lapDistance)) {
          distance += lapDistance;
          distanceSeen = true;
        }
        if (Number.isFinite(lapTimer)) timer += lapTimer;
        if (Number.isFinite(power) && Number.isFinite(lapTimer) && lapTimer > 0) {
          powerSum += power * lapTimer;
          powerTime += lapTimer;
        }
        if (Number.isFinite(hr) && Number.isFinite(lapTimer) && lapTimer > 0) {
          hrSum += hr * lapTimer;
          hrTime += lapTimer;
        }
        if (Number.isFinite(cadence) && Number.isFinite(lapTimer) && lapTimer > 0) {
          cadenceSum += cadence * lapTimer;
          cadenceTime += lapTimer;
        }
      }
      if (!visible) {
        for (const metric of ['distance', 'time', 'speed', 'power', 'hr', 'cadence']) {
          setBikeSummary(bike, metric, '—');
        }
        continue;
      }
      setBikeSummary(bike, 'distance', distanceSeen ? fmtDistance(distance) : '—');
      setBikeSummary(bike, 'time', fmtDuration(timer));
      setBikeSummary(bike, 'speed', distance > 0 && timer > 0
        ? fmtSpeed(distance / timer) : '—');
      setBikeSummary(bike, 'power', powerTime > 0
        ? String(Math.round(powerSum / powerTime)) : '—');
      setBikeSummary(bike, 'hr', hrTime > 0
        ? String(Math.round(hrSum / hrTime)) : '—');
      setBikeSummary(bike, 'cadence', cadenceTime > 0
        ? String(Math.round(cadenceSum / cadenceTime)) : '—');
    }
  };

  const typeFilters = [...document.querySelectorAll('[data-interval-filter]')];
  const applyTypes = () => {
    const hidden = new Set(typeFilters
      .filter((input) => !input.checked)
      .map((input) => input.dataset.intervalFilter));
    for (const row of document.querySelectorAll('.interval-table tbody tr')) {
      const types = (row.dataset.lapTypes || '').split(',').filter(Boolean);
      row.hidden = types.length > 0 && types.every((type) => hidden.has(type));
      for (const cell of row.querySelectorAll('[data-lap-type]')) {
        cell.classList.toggle('is-type-off', hidden.has(cell.dataset.lapType));
      }
    }
    updateBikeSummary(hidden);
  };
  typeFilters.forEach((input) => input.addEventListener('change', applyTypes));
  applyTypes();

  const columnFilters = [...document.querySelectorAll('[data-column-filter]')];
  const applyColumns = () => {
    const hidden = new Set(columnFilters
      .filter((input) => !input.checked)
      .map((input) => input.dataset.columnFilter));
    for (const cell of document.querySelectorAll('[data-col]')) {
      cell.hidden = hidden.has(cell.dataset.col);
    }
  };
  columnFilters.forEach((input) => input.addEventListener('change', applyColumns));
  applyColumns();

  document.querySelectorAll('.template-select').forEach((select) => {
    select.addEventListener('change', () => {
      const opener = window.opener;
      if (opener && typeof opener.applyWorkoutTemplate === 'function') {
        opener.applyWorkoutTemplate(select.dataset.activityKey, select.value);
      } else {
        select.value = select.dataset.current;
      }
    });
  });
  document.querySelectorAll('table.selectable tbody tr').forEach((row) => {
    row.addEventListener('click', (event) => {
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
      if (!selected) group.forEach((entry) => entry.classList.add('is-selected'));
    });
  });
})();
</script>
<script>${focusPlotScript()}</script>
</body></html>`;
}
