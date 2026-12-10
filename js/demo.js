// Synthetic three-effort demo across every embedded race route.

import { normalizeActivity } from './model.js';
import { DEMO_ROUTES } from './demo-route.js';
import { DEMO_INTERVAL_ROUTE, DEMO_INTERVAL_LAPS } from './demo-interval.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SAMPLE_SECONDS = 2;
const EARTH_RADIUS = 6371000;

function haversine(lat1, lon1, lat2, lon2) {
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const x = Math.sin(dp / 2) ** 2
    + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(x));
}

function prepareRoute(route) {
  const meters = [0];
  for (let index = 1; index < route.points.length; index += 1) {
    const [lat, lon] = route.points[index];
    const [prevLat, prevLon] = route.points[index - 1];
    meters.push(meters[meters.length - 1] + haversine(prevLat, prevLon, lat, lon));
  }
  return { ...route, meters, length: meters[meters.length - 1] };
}

const ROUTES = DEMO_ROUTES.map(prepareRoute);
const INTERVAL_ROUTE = prepareRoute(DEMO_INTERVAL_ROUTE);

function routePointAt(route, distance) {
  const target = Math.max(0, Math.min(distance, route.length));
  let low = 0;
  let high = route.meters.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >> 1;
    if (route.meters[middle] <= target) low = middle;
    else high = middle;
  }
  const span = route.meters[high] - route.meters[low];
  const fraction = span ? (target - route.meters[low]) / span : 0;
  const a = route.points[low];
  const b = route.points[high];
  return {
    lat: a[0] + (b[0] - a[0]) * fraction,
    lon: a[1] + (b[1] - a[1]) * fraction,
    ele: a[2] + (b[2] - a[2]) * fraction,
  };
}

function routeTerrain(route, distance) {
  const here = routePointAt(route, distance);
  const ahead = routePointAt(route, Math.min(distance + 300, route.length));
  const grade = (ahead.ele - here.ele) / 300;
  return Math.max(-1, Math.min(1, grade * 8));
}

const DEMO_EFFORTS = [
  {
    label: 'May',
    suffix: 'may',
    date: '2026-05-17T07:10:00Z',
    seed: 11,
    distanceFactor: 0.98,
    stopAt: 5400,
    stopFor: 240,
  },
  {
    label: 'July',
    suffix: 'july',
    date: '2026-07-05T06:40:00Z',
    seed: 22,
    distanceFactor: 1,
    stopAt: 7200,
    stopFor: 0,
  },
  {
    label: 'Rain',
    suffix: 'rain',
    date: '2026-09-13T09:05:00Z',
    seed: 33,
    distanceFactor: 0.965,
    stopAt: 3600,
    stopFor: 180,
  },
];

const ROUTE_PROFILES = {
  'himalayanxtri-bike': {
    speeds: [8.2, 8.8, 7.8],
    power: [232, 251, 218],
    hr: [141, 147, 137],
    temp: [12, 18, 8],
  },
  'celtman-bike': {
    speeds: [8.1, 8.7, 7.7],
    power: [220, 238, 210],
    hr: [138, 145, 133],
    temp: [11, 15, 8],
  },
  'celtman-run': {
    speeds: [3.15, 3.35, 2.95],
    power: [265, 285, 250],
    hr: [154, 161, 149],
    temp: [10, 14, 7],
  },
  'norseman-bike': {
    speeds: [7.6, 8.1, 7.2],
    power: [225, 245, 215],
    hr: [140, 147, 135],
    temp: [8, 12, 6],
  },
};

function specsFor(route) {
  const profile = ROUTE_PROFILES[route.key];
  return DEMO_EFFORTS.map((effort, index) => ({
    ...effort,
    name: `${route.name} · ${effort.label}`,
    file: `${route.key}-${effort.suffix}.fit`,
    baseSpeed: profile.speeds[index],
    power: profile.power[index],
    hr: profile.hr[index],
    temp: profile.temp[index],
  }));
}

function buildActivity(route, spec, index) {
  const start = Date.parse(spec.date);
  const random = mulberry32(spec.seed);
  const samples = [];
  let distance = 0;
  let elapsed = 0;
  let hr = spec.hr - 18;
  let powerSum = 0;
  const stopEnd = spec.stopAt + spec.stopFor;
  const targetDistance = route.length * (spec.distanceFactor ?? 1);

  while (distance < targetDistance && elapsed < 12 * 3600) {
    const stopped = elapsed >= spec.stopAt && elapsed < stopEnd;
    const point = routePointAt(route, distance);
    const terrain = routeTerrain(route, distance);
    const angle = distance / 1800;

    let speed = 0;
    let power = 0;
    let cadence = 0;
    if (!stopped) {
      speed = spec.baseSpeed
        - terrain * 1.4
        + Math.sin(angle) * 0.25
        + (random() - 0.5) * 0.28;
      speed = Math.max(3.0, Math.min(16, speed));
      power = Math.max(60, spec.power
        + terrain * 85
        + (speed - spec.baseSpeed) * 28
        + (random() - 0.5) * 20);
      cadence = Math.round(84 + (speed - spec.baseSpeed) * 2.2 + (random() - 0.5) * 3);
    }

    const targetHr = stopped
      ? spec.hr - 26
      : spec.hr + (power - spec.power) * 0.09 + Math.min(9, elapsed / 900);
    hr += (targetHr - hr) * (stopped ? 0.03 : 0.06);

    samples.push({
      t: start + elapsed * 1000,
      lat: point.lat,
      lon: point.lon,
      alt: point.ele,
      hr: Math.round(hr),
      cad: Math.max(0, cadence),
      power: Math.round(power),
      speed,
      dist: distance,
      temp: spec.temp
        - Math.max(0, (point.ele - 800) / 1000) * 6
        + terrain * 0.4,
    });

    powerSum += power;
    distance += Math.min(speed, targetDistance - distance);
    elapsed += SAMPLE_SECONDS;
  }

  const averagePower = powerSum / Math.max(1, samples.length);
  return normalizeActivity({
    samples,
    sessions: [{
      startTime: samples[0].t,
      sport: route.sport,
      distance: Math.min(distance, targetDistance),
      elapsed,
      calories: Math.round((averagePower * elapsed) / 1000),
    }],
    sport: route.sport,
    name: spec.name,
    warnings: [],
  }, {
    sourceName: spec.file,
    sourceKey: `demo-${route.key}-${index}`,
    name: spec.name,
  });
}

function buildIntervalActivity() {
  const start = Date.parse('2026-08-27T12:39:15Z');
  const samples = [];
  let distance = 0;
  let elapsed = 0;
  let hr = (DEMO_INTERVAL_LAPS[0]?.avgHr ?? 140) - 12;

  for (const lap of DEMO_INTERVAL_LAPS) {
    const lapDistance = lap.distance;
    const lapTimer = lap.timer;
    const speed = lapDistance / lapTimer;
    const lapStartDistance = distance;
    const lapStartElapsed = elapsed;
    const steps = Math.max(1, Math.ceil(lapTimer / SAMPLE_SECONDS));

    for (let step = 0; step < steps; step += 1) {
      const progress = Math.min(1, (step * SAMPLE_SECONDS) / lapTimer);
      const sampleDistance = lapStartDistance + lapDistance * progress;
      const point = routePointAt(INTERVAL_ROUTE, sampleDistance);
      const targetHr = lap.avgHr ?? hr;
      hr += (targetHr - hr) * 0.12;
      samples.push({
        t: start + (lapStartElapsed + step * SAMPLE_SECONDS) * 1000,
        lat: point.lat,
        lon: point.lon,
        alt: point.ele,
        hr: Math.round(hr),
        cad: Math.max(0, Math.round(
          (lap.avgCadence ?? 90) + Math.sin(progress * Math.PI) * 2,
        )),
        speed,
        dist: sampleDistance,
        temp: 12,
      });
    }

    distance = lapStartDistance + lapDistance;
    elapsed = lapStartElapsed + lapTimer;
  }

  return normalizeActivity({
    samples,
    sessions: [{
      startTime: start,
      sport: 1,
      distance,
      elapsed,
      calories: 977,
    }],
    laps: DEMO_INTERVAL_LAPS,
    sport: 1,
    name: 'Threshold 8x1 km',
    warnings: [],
  }, {
    sourceName: 'interval-8x1.fit',
    sourceKey: 'demo-interval-8x1',
    name: 'Threshold 8x1 km',
  });
}

export function makeDemoActivities({ routeKey } = {}) {
  if (routeKey === DEMO_INTERVAL_ROUTE.key) return [buildIntervalActivity()];
  const routes = routeKey
    ? ROUTES.filter((item) => item.key === routeKey)
    : ROUTES;
  if (!routes.length) throw new Error(`Unknown demo route: ${routeKey}`);
  const activities = routes.flatMap((route) => specsFor(route).map(
    (spec, index) => buildActivity(route, spec, index),
  ));
  if (routeKey) return activities;
  return [...activities, buildIntervalActivity()];
}
