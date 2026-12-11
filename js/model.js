// Convert parsed FIT/TCX/GPX records into one normalized activity model.

import { computeStats } from './stats.js';

const EARTH_RADIUS = 6371000;

const FIT_SPORTS = {
  0: 'generic',
  1: 'running',
  2: 'cycling',
  3: 'transition',
  4: 'fitness_equipment',
  5: 'swimming',
  6: 'basketball',
  7: 'soccer',
  8: 'tennis',
  9: 'american_football',
  10: 'training',
  11: 'walking',
  12: 'cross_country_skiing',
  13: 'alpine_skiing',
  14: 'snowboarding',
  15: 'rowing',
  16: 'mountaineering',
  17: 'hiking',
  18: 'multisport',
  19: 'paddling',
  20: 'flying',
  21: 'e_biking',
  22: 'motorcycling',
  23: 'boating',
  24: 'driving',
  25: 'golf',
  26: 'hang_gliding',
  27: 'horseback_riding',
  28: 'hunting',
  29: 'fishing',
  30: 'inline_skating',
  31: 'rock_climbing',
  32: 'sailing',
  33: 'ice_skating',
  34: 'sky_diving',
  35: 'snowshoeing',
  36: 'snowmobiling',
  37: 'stand_up_paddleboarding',
  38: 'surfing',
  39: 'wakeboarding',
  40: 'water_skiing',
  41: 'kayaking',
  42: 'rafting',
  43: 'windsurfing',
  44: 'kitesurfing',
  45: 'tactical',
  46: 'jumpmaster',
  47: 'boxing',
  48: 'floor_climbing',
  49: 'baseball',
};

const SPORT_ALIASES = {
  biking: 'cycling',
  bike: 'cycling',
  cycling: 'cycling',
  running: 'running',
  run: 'running',
  walking: 'walking',
  hiking: 'hiking',
  swimming: 'swimming',
  rowing: 'rowing',
  kayaking: 'kayaking',
  skiing: 'cross_country_skiing',
  'e-biking': 'e_biking',
  ebiking: 'e_biking',
};

const SPORT_LABELS = {
  cycling: 'Cycling',
  running: 'Running',
  walking: 'Walking',
  hiking: 'Hiking',
  swimming: 'Swimming',
  rowing: 'Rowing',
  e_biking: 'E-biking',
  cross_country_skiing: 'XC skiing',
  alpine_skiing: 'Alpine skiing',
  multisport: 'Multisport',
  generic: 'Activity',
};

export function haversine(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function normalizeSport(value) {
  if (value === null || value === undefined) return 'generic';
  if (typeof value === 'number') return FIT_SPORTS[value] || `sport_${value}`;
  const key = String(value).trim().toLowerCase();
  return SPORT_ALIASES[key] || key || 'generic';
}

export function titleCaseWords(value) {
  return String(value || '').replace(/\S+/g, (word) => {
    if (/[A-Z]/.test(word)) return word;
    return word.replace(/^([^\p{L}\p{N}]*)(\p{Ll})/u, (_, prefix, letter) => (
      prefix + letter.toUpperCase()
    ));
  });
}

export function sportLabel(sport) {
  return titleCaseWords(SPORT_LABELS[sport] || sport.replaceAll('_', ' '));
}

export function isRunLike(sport) {
  return /run|walk|hike/i.test(sport || '');
}

/** Strip sync filename date/time, underscores and a trailing Garmin ID. */
export function cleanActivityName(value) {
  const cleaned = String(value || '')
    .replace(/^\d{4}-\d{2}-\d{2}(?:_\d{4})?_/, '')
    .replace(/_\d{8,}$/, '')
    .replaceAll('_', ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return titleCaseWords(cleaned);
}

function basename(path) {
  return String(path).split(/[\\/]/).pop();
}

function makeId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `activity-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function sanitize(samples) {
  for (const sample of samples) {
    if (Number.isFinite(sample.lat) && (sample.lat < -90 || sample.lat > 90)) sample.lat = null;
    if (Number.isFinite(sample.lon) && (sample.lon < -180 || sample.lon > 180)) sample.lon = null;
    if (Number.isFinite(sample.alt) && (sample.alt < -500 || sample.alt > 9000)) sample.alt = null;
    if (Number.isFinite(sample.hr) && (sample.hr <= 0 || sample.hr > 260)) sample.hr = null;
    if (Number.isFinite(sample.power) && (sample.power < 0 || sample.power > 3000)) sample.power = null;
    if (Number.isFinite(sample.cad) && (sample.cad < 0 || sample.cad > 300)) sample.cad = null;
    if (Number.isFinite(sample.temp) && (sample.temp < -60 || sample.temp > 60)) sample.temp = null;
    if (Number.isFinite(sample.speed) && (sample.speed < 0 || sample.speed > 60)) sample.speed = null;
    if (Number.isFinite(sample.dist) && sample.dist < 0) sample.dist = null;
  }
}

function fillChannelLinear(samples, key) {
  let first = -1;
  let last = -1;
  for (let i = 0; i < samples.length; i += 1) {
    if (Number.isFinite(samples[i][key])) {
      if (first === -1) first = i;
      last = i;
    }
  }
  if (first === -1) return false;

  for (let i = 0; i < first; i += 1) samples[i][key] = samples[first][key];
  for (let i = last + 1; i < samples.length; i += 1) samples[i][key] = samples[last][key];

  for (let i = first + 1; i < last; i += 1) {
    if (Number.isFinite(samples[i][key])) continue;
    let j = i;
    while (j < last && !Number.isFinite(samples[j][key])) j += 1;
    const before = samples[i - 1];
    const after = samples[j];
    const span = after.elapsed - before.elapsed;
    for (let k = i; k < j; k += 1) {
      const fraction = span > 0 ? (samples[k].elapsed - before.elapsed) / span : 0;
      samples[k][key] = before[key] + fraction * (after[key] - before[key]);
    }
    i = j;
  }
  return true;
}

function applyRecordedDistance(samples) {
  let offset = 0;
  let previous = null;
  for (const sample of samples) {
    if (!Number.isFinite(sample.dist)) continue;
    let value = sample.dist + offset;
    if (previous !== null && value < previous - 1) {
      offset += previous - value;
      value = previous;
    }
    sample.dist = value;
    previous = value;
  }

  const first = samples.find((sample) => Number.isFinite(sample.dist));
  const base = first ? first.dist : 0;
  for (const sample of samples) {
    if (Number.isFinite(sample.dist)) sample.dist -= base;
  }
  fillChannelLinear(samples, 'dist');
}

function applyGpsDistance(samples) {
  let previousLat = null;
  let previousLon = null;
  let total = 0;
  for (const sample of samples) {
    if (Number.isFinite(sample.lat) && Number.isFinite(sample.lon)) {
      if (previousLat !== null) {
        total += haversine(previousLat, previousLon, sample.lat, sample.lon);
      }
      previousLat = sample.lat;
      previousLon = sample.lon;
    }
    sample.dist = total;
  }
}

function applyIntegratedSpeedDistance(samples) {
  let total = 0;
  for (let i = 0; i < samples.length; i += 1) {
    if (i > 0 && Number.isFinite(samples[i].speed) && Number.isFinite(samples[i - 1].speed)) {
      const dt = samples[i].elapsed - samples[i - 1].elapsed;
      if (dt > 0) total += ((samples[i].speed + samples[i - 1].speed) / 2) * dt;
    }
    samples[i].dist = total;
  }
}

function deriveSpeed(samples) {
  const count = samples.length;
  for (let i = 0; i < count; i += 1) {
    if (Number.isFinite(samples[i].speed)) continue;
    const before = samples[Math.max(0, i - 2)];
    const after = samples[Math.min(count - 1, i + 2)];
    if (!Number.isFinite(before.dist) || !Number.isFinite(after.dist)) {
      samples[i].speed = null;
      continue;
    }
    const dt = after.elapsed - before.elapsed;
    samples[i].speed = dt > 0 ? Math.max(0, (after.dist - before.dist) / dt) : null;
  }
}

function channelPresent(samples, key) {
  let count = 0;
  for (const sample of samples) {
    if (Number.isFinite(sample[key])) count += 1;
  }
  return count >= 2;
}

function pickSession(parsed, samples) {
  const sessions = parsed.sessions || [];
  if (!sessions.length) return null;
  const start = samples[0].t;
  let best = sessions[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const session of sessions) {
    const score = Number.isFinite(session.startTime)
      ? Math.abs(session.startTime - start)
      : Number.POSITIVE_INFINITY;
    if (score < bestScore) {
      best = session;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Split a normalized multisport activity into one segment per FIT session.
 * Samples and laps keep their race-global timestamps; each segment keeps its
 * own session totals and its own laps for future lap-by-lap comparison.
 */
export function buildActivitySegments(activity) {
  const sessions = (activity?.sessions || [])
    .filter((session) => session && Number.isFinite(session.startTime))
    .sort((a, b) => a.startTime - b.startTime);
  if (sessions.length < 2) return [];
  const samples = activity?.samples || [];
  const laps = activity?.laps || [];
  const lastSample = samples[samples.length - 1];
  const segments = [];
  for (const [index, session] of sessions.entries()) {
    const startTime = session.startTime;
    const elapsed = Number.isFinite(session.elapsed) ? session.elapsed : null;
    const timer = Number.isFinite(session.timer) && session.timer > 0
      ? session.timer : elapsed;
    const nextStart = sessions[index + 1]?.startTime;
    const fallbackEnd = Number.isFinite(nextStart) ? nextStart : lastSample?.t;
    const endTime = Number.isFinite(elapsed) && elapsed > 0
      ? startTime + elapsed * 1000
      : fallbackEnd;
    if (!Number.isFinite(endTime) || endTime <= startTime) continue;
    const isLast = index === sessions.length - 1;
    const segmentSamples = samples.filter((sample) => (
      sample.t >= startTime && (isLast ? sample.t <= endTime : sample.t < endTime)
    ));
    const segmentLaps = laps.filter((lap) => (
      Number.isFinite(lap.startTime)
      && lap.startTime >= startTime
      && (isLast ? lap.startTime <= endTime : lap.startTime < endTime)
    ));
    const sport = normalizeSport(session.sport);
    const stats = computeStats(segmentSamples, { session });
    segments.push({
      session: { ...session },
      sport,
      sportLabel: sportLabel(sport),
      subSport: session.subSport ?? null,
      isTransition: Number(session.sport) === 3 || sport === 'transition',
      startTime,
      endTime,
      timer: timer ?? stats?.duration ?? null,
      distance: Number.isFinite(session.distance)
        ? session.distance
        : (stats?.distance ?? null),
      stats,
      samples: segmentSamples,
      laps: segmentLaps,
    });
  }
  return segments.filter((segment) => (
    segment.samples.length >= 2
    || segment.laps.length > 0
    || (Number.isFinite(segment.timer) && segment.timer > 0)
  ));
}

/**
 * @param {Object} parsed raw record from parse.js or demo.js
 * @param {{sourceName?: string, sourceKey?: string, name?: string}} options
 */
export function normalizeActivity(parsed, options = {}) {
  const sourceName = options.sourceName || parsed.sourceName || parsed.fileName || 'activity';
  const rawSamples = Array.isArray(parsed.samples) ? parsed.samples : [];
  const sorted = rawSamples
    .filter((sample) => Number.isFinite(sample.t))
    .sort((a, b) => a.t - b.t);

  const samples = [];
  let lastTime = Number.NEGATIVE_INFINITY;
  for (const sample of sorted) {
    if (sample.t === lastTime) continue;
    lastTime = sample.t;
    samples.push({ ...sample });
  }
  if (samples.length < 2) {
    throw new Error('Activity has fewer than two timestamped samples');
  }

  const startTime = samples[0].t;
  for (const sample of samples) sample.elapsed = (sample.t - startTime) / 1000;

  let distanceSource = 'none';
  const recordedDistances = samples.filter((sample) => Number.isFinite(sample.dist)).length;
  if (recordedDistances >= samples.length * 0.5) {
    distanceSource = 'recorded';
    applyRecordedDistance(samples);
  } else if (samples.some((sample) => Number.isFinite(sample.lat) && Number.isFinite(sample.lon))) {
    distanceSource = 'gps';
    applyGpsDistance(samples);
  } else if (samples.some((sample) => Number.isFinite(sample.speed))) {
    distanceSource = 'speed';
    applyIntegratedSpeedDistance(samples);
  }

  if (distanceSource === 'recorded' || distanceSource === 'gps') {
    deriveSpeed(samples);
  } else if (distanceSource === 'speed') {
    deriveSpeed(samples);
  }

  sanitize(samples);

  const session = pickSession(parsed, samples);
  const pickedSport = normalizeSport(parsed.sport ?? session?.sport ?? options.sport ?? null);
  const stats = computeStats(samples, { session });
  const name = cleanActivityName(
    options.name
      || parsed.name
      || basename(sourceName).replace(/\.[^.]+$/, '')
      || 'Activity',
  ) || 'Activity';

  const activity = {
    id: makeId(),
    sourceKey: options.sourceKey || null,
    sourceName: basename(sourceName),
    archiveName: parsed.archiveName || null,
    fileId: parsed.fileId || null,
    name,
    sport: pickedSport,
    sportLabel: sportLabel(pickedSport),
    date: new Date(startTime).toISOString(),
    samples,
    laps: parsed.laps || [],
    sessions: (parsed.sessions || []).map((entry) => ({ ...entry })),
    session: session ? { ...session } : null,
    poolLength: session?.poolLength ?? null,
    stats,
    distanceSource,
    channels: {
      hr: channelPresent(samples, 'hr'),
      power: channelPresent(samples, 'power'),
      speed: channelPresent(samples, 'speed'),
      cadence: channelPresent(samples, 'cad'),
      alt: channelPresent(samples, 'alt'),
      temp: channelPresent(samples, 'temp'),
      distance: distanceSource !== 'none',
    },
    warnings: parsed.warnings || [],
  };
  activity.segments = buildActivitySegments(activity);
  const powerSegment = activity.segments.find((segment) => (
    segment.sport === 'cycling' && Number.isFinite(segment.session?.avgPower)
  ));
  if (powerSegment && activity.stats) {
    activity.stats.avgPower = powerSegment.session.avgPower;
    if (Number.isFinite(powerSegment.session.maxPower)) {
      activity.stats.maxPower = powerSegment.session.maxPower;
    }
    if (Number.isFinite(powerSegment.stats?.normalizedPower)) {
      activity.stats.normalizedPower = powerSegment.stats.normalizedPower;
    }
  }
  // The parent's picked session is its first leg; weight every leg by its timer.
  const hrSegments = activity.segments.filter((segment) => (
    Number.isFinite(segment.stats?.avgHr)
    && Number.isFinite(segment.timer)
    && segment.timer > 0
  ));
  const hrTimer = hrSegments.reduce((total, segment) => total + segment.timer, 0);
  if (activity.stats && hrTimer > 0) {
    activity.stats.avgHr = hrSegments.reduce(
      (total, segment) => total + segment.stats.avgHr * segment.timer, 0,
    ) / hrTimer;
  }
  const sessionAscent = activity.segments
    .map((segment) => segment.session?.ascent)
    .filter(Number.isFinite);
  const sessionDescent = activity.segments
    .map((segment) => segment.session?.descent)
    .filter(Number.isFinite);
  if (activity.stats) {
    if (sessionAscent.length) {
      activity.stats.elevationGain = sessionAscent
        .reduce((total, value) => total + value, 0);
    }
    if (sessionDescent.length) {
      activity.stats.elevationLoss = sessionDescent
        .reduce((total, value) => total + value, 0);
    }
  }
  const sessionCalories = activity.segments.reduce((total, segment) => (
    Number.isFinite(segment.session?.calories)
      ? total + segment.session.calories
      : total
  ), 0);
  if (sessionCalories > 0 && activity.stats) {
    activity.stats.calories = sessionCalories;
  }
  const raceSports = new Set(
    activity.segments
      .filter((segment) => !segment.isTransition)
      .map((segment) => segment.sport)
      .filter(Boolean),
  );
  if (raceSports.size > 1) {
    activity.sport = 'multisport';
    activity.sportLabel = sportLabel('multisport');
  }
  return activity;
}
