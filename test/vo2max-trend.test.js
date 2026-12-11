import test from 'node:test';
import assert from 'node:assert/strict';

import { buildVo2maxTrend } from '../js/vo2max-trend.js';

const DAY_MS = 86400000;

function activity(date, vo2max, duration) {
  return {
    sport: 'running',
    date: `${date}T10:00:00Z`,
    stats: { vo2max, duration },
  };
}

test('VO2max trend: dots and duration-weighted average', () => {
  const data = buildVo2maxTrend([
    activity('2026-01-01', 40, 600),
    activity('2026-01-11', 50, 300),
  ]);
  assert.equal(data.points.length, 2);
  const day = Date.UTC(2026, 0, 11) / DAY_MS;
  const rolling = data.rolling.find((point) => point.day === day);
  assert.ok(rolling);
  assert.ok(Math.abs(rolling.value - (40 * 600 + 50 * 300) / 900) < 1e-9);
  assert.equal('loess' in data, false);
});

test('VO2max trend: excludes non-runs and missing values', () => {
  const data = buildVo2maxTrend([
    activity('2026-01-01', 40, 600),
    { sport: 'cycling', date: '2026-01-02T10:00:00Z', stats: { vo2max: 60, duration: 600 } },
    { sport: 'running', date: '2026-01-03T10:00:00Z', stats: { vo2max: null, duration: 600 } },
  ]);
  assert.equal(data.points.length, 1);
  assert.equal(data.rolling.length, 1);
  assert.equal(data.rolling[0].value, 40);
});

test('VO2max trend: a cycling series uses cyclingVo2max', () => {
  const data = buildVo2maxTrend([
    {
      sport: 'cycling',
      date: '2026-01-01T10:00:00Z',
      stats: { cyclingVo2max: 40, duration: 600 },
    },
    {
      sport: 'cycling',
      date: '2026-01-11T10:00:00Z',
      stats: { cyclingVo2max: 50, duration: 300 },
    },
    activity('2026-01-11', 60, 300),
  ], { sport: 'cycling', valueKey: 'cyclingVo2max' });
  assert.equal(data.points.length, 2);
  const day = Date.UTC(2026, 0, 11) / DAY_MS;
  const rolling = data.rolling.find((point) => point.day === day);
  assert.ok(rolling);
  assert.ok(Math.abs(rolling.value - (40 * 600 + 50 * 300) / 900) < 1e-9);
});

test('VO2max trend: the window covers 30 days including today', () => {
  const data = buildVo2maxTrend([
    activity('2025-12-12', 10, 600),
    activity('2025-12-13', 20, 600),
    activity('2026-01-11', 30, 600),
  ]);
  const day = Date.UTC(2026, 0, 11) / DAY_MS;
  const rolling = data.rolling.find((point) => point.day === day);
  assert.equal(rolling.value, 25);
});

test('VO2max trend: empty input produces no points', () => {
  const data = buildVo2maxTrend([]);
  assert.equal(data.points.length, 0);
  assert.equal(data.rolling.length, 0);
});

test('VO2max trend: averages leave a gap when the window has no samples', () => {
  const data = buildVo2maxTrend([
    activity('2026-01-01', 40, 600),
    activity('2026-04-15', 45, 600),
  ]);
  const gapDay = Date.UTC(2026, 1, 15) / DAY_MS;
  assert.equal(data.rolling.find((point) => point.day === gapDay)?.value, null);
});
