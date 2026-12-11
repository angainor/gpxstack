import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeActivity, normalizeSport, sportLabel,
} from '../js/model.js';
import { computeStats, normalizedPower } from '../js/stats.js';
import {
  displayCadence, fmtDuration, fmtPace, fmtDelta,
} from '../js/format.js';

const T0 = Date.parse('2026-01-01T00:00:00Z');

test('model: speed-only activity gets integrated distance', () => {
  const samples = Array.from({ length: 11 }, (_, index) => ({
    t: T0 + index * 1000,
    speed: 5,
  }));
  const activity = normalizeActivity(
    { samples, sport: 'running' },
    { sourceName: 'indoor.fit' },
  );

  assert.equal(activity.sport, 'running');
  assert.equal(activity.distanceSource, 'speed');
  assert.ok(Math.abs(activity.stats.distance - 50) < 0.01);
  assert.ok(Math.abs(activity.stats.avgSpeed - 5) < 0.01);
});

test('model: GPS fallback computes haversine distance', () => {
  const samples = [0, 1, 2].map((index) => ({
    t: T0 + index * 10000,
    lat: 59.91 + index * 0.001,
    lon: 10.75,
    hr: 120 + index,
  }));
  const activity = normalizeActivity(
    { samples, sport: 2 },
    { sourceName: 'gps.fit' },
  );

  assert.equal(activity.distanceSource, 'gps');
  assert.ok(activity.stats.distance > 220 && activity.stats.distance < 224);
  assert.ok(activity.channels.hr);
  assert.ok(activity.channels.speed);
});

test('stats: normalized power and elevation gain', () => {
  const samples = Array.from({ length: 121 }, (_, index) => ({
    t: T0 + index * 1000,
    elapsed: index,
    alt: index * 0.1,
    power: 200,
  }));

  assert.ok(Math.abs(normalizedPower(samples) - 200) < 0.01);

  const stats = computeStats(samples);
  assert.equal(stats.avgPower, 200);
  assert.equal(stats.maxPower, 200);
  assert.ok(Math.abs(stats.elevationGain - 12) < 0.6);
});

test('stats: session timer drives average speed, duration stays elapsed', () => {
  const samples = [
    { t: T0, elapsed: 0, dist: 0 },
    { t: T0 + 1500 * 1000, elapsed: 1500, dist: 7500 },
    { t: T0 + 2100 * 1000, elapsed: 2100, dist: 7500 },
    { t: T0 + 3600 * 1000, elapsed: 3600, dist: 15000 },
  ];

  const withTimer = computeStats(samples, { session: { timer: 3000 } });
  assert.equal(withTimer.duration, 3600);
  assert.equal(withTimer.timerDuration, 3000);
  assert.equal(withTimer.avgSpeed, 5);

  const withoutTimer = computeStats(samples);
  assert.equal(withoutTimer.duration, 3600);
  assert.equal(withoutTimer.timerDuration, 3600);
  assert.ok(Math.abs(withoutTimer.avgSpeed - 15000 / 3600) < 1e-9);
});

test('stats: average HR prefers the session value, else weights samples by time', () => {
  const samples = [
    { t: T0, elapsed: 0, hr: 100 },
    { t: T0 + 10000, elapsed: 10, hr: 100 },
    { t: T0 + 20000, elapsed: 20, hr: 160 },
    { t: T0 + 60000, elapsed: 60, hr: 160 },
  ];
  const weighted = computeStats(samples);
  assert.ok(Math.abs(weighted.avgHr - 145) < 1e-9);

  const sessionHr = computeStats(samples, { session: { avgHr: 142 } });
  assert.equal(sessionHr.avgHr, 142);
});

test('format: durations, paces and deltas', () => {
  assert.equal(fmtDuration(3661), '1:01:01');
  assert.equal(fmtDuration(62), '1:02');
  assert.equal(fmtPace(1000 / 300), '5:00 /km');
  assert.equal(fmtDelta(110, 100), '+10.0%');
  assert.equal(fmtDelta(90, 100), '-10.0%');
  assert.equal(displayCadence(84, 'running'), 168);
  assert.equal(displayCadence(84, 'swimming'), 168);
  assert.equal(displayCadence(84, 'cycling'), 84);
  assert.equal(displayCadence(undefined, 'running'), undefined);
  assert.equal(normalizeSport('Biking'), 'cycling');
  assert.equal(normalizeSport(2), 'cycling');
  assert.equal(sportLabel('cycling'), 'Cycling');
  assert.equal(sportLabel('cross_country_skiing'), 'XC Skiing');
  assert.equal(sportLabel('alpine_skiing'), 'Alpine Skiing');
  assert.equal(sportLabel('kayaking'), 'Kayaking');
});
