import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { effectiveVo2max, activityVo2max, runningVo2maxWindows } from '../js/vo2max.js';
import { maxHrAt } from '../js/athlete-profile.js';

test('effective VO2max: Daniels-Gilbert pace/HR model', () => {
  const value = effectiveVo2max({
    distanceMeters: 10000,
    durationSeconds: 3600,
    avgHr: 150,
    maxHr: 190,
  });
  assert.ok(Number.isFinite(value));
  assert.ok(Math.abs(value - 42.348714935035574) < 1e-6);
});

test('effective VO2max: published Daniels-Gilbert coefficients', () => {
  const hrFraction = 150 / 190;
  const expectedFraction = Math.exp((hrFraction - 1.00466) / 0.68725);
  const speedAt100 = (60 * 10000 / 3600) / expectedFraction;
  const expected = -4.6 + 0.182258 * speedAt100 + 0.000104 * speedAt100 ** 2;
  const value = effectiveVo2max({
    distanceMeters: 10000,
    durationSeconds: 3600,
    avgHr: 150,
    maxHr: 190,
  });
  assert.ok(Math.abs(value - expected) < 1e-9);
});

test('effective VO2max: the three embedded formulas stay identical', async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const formula = '-4.6 + 0.182258 * speedAt100 + 0.000104 * speedAt100 ** 2';
  for (const file of ['js/vo2max.js', 'js/focusplots.js', 'js/runcompare.js']) {
    const source = await readFile(path.join(root, file), 'utf8');
    assert.equal(
      source.split(formula).length - 1,
      1,
      `${file} carries the shared formula once`,
    );
  }
});

test('effective VO2max: default ascent correction increases the estimate', () => {
  const flat = effectiveVo2max({
    distanceMeters: 10000,
    durationSeconds: 3600,
    avgHr: 150,
    maxHr: 190,
  });
  const uphill = effectiveVo2max({
    distanceMeters: 10000,
    durationSeconds: 3600,
    avgHr: 150,
    maxHr: 190,
    ascentM: 100,
  });
  assert.ok(uphill > flat);
});

test('effective VO2max: missing HR data returns no value', () => {
  assert.equal(effectiveVo2max({
    distanceMeters: 10000,
    durationSeconds: 3600,
    avgHr: null,
    maxHr: 190,
  }), null);
});

test('activity VO2max: only running activities are calculated', () => {
  const stats = {
    distance: 10000,
    duration: 3600,
    avgHr: 150,
    elevationGain: 50,
    elevationLoss: 20,
  };
  assert.ok(activityVo2max({ sport: 'running', stats }, 190) > 0);
  assert.equal(activityVo2max({ sport: 'cycling', stats }, 190), null);
});

test('activity VO2max uses the session timer when present', () => {
  const stats = {
    distance: 10000,
    duration: 3600,
    timerDuration: 3000,
    avgHr: 150,
    elevationGain: 0,
    elevationLoss: 0,
  };
  const value = activityVo2max({ sport: 'running', stats }, 190);
  const expected = effectiveVo2max({
    distanceMeters: 10000,
    durationSeconds: 3000,
    avgHr: 150,
    maxHr: 190,
    ascentM: 0,
    descentM: 0,
  });
  assert.ok(Math.abs(value - expected) < 1e-9);

  const elapsedOnly = activityVo2max({
    sport: 'running',
    stats: { ...stats, timerDuration: null },
  }, 190);
  assert.ok(value > elapsedOnly);
});

test('maxHrAt interpolates between dated entries and clamps at the ends', () => {
  const profile = {
    maxHrHistory: [
      { date: '2026-01-01', maxHr: 180 },
      { date: '2026-01-03', maxHr: 190 },
    ],
  };
  assert.equal(maxHrAt(profile, '2025-12-31'), 180);
  assert.equal(maxHrAt(profile, '2026-01-02'), 185);
  assert.equal(maxHrAt(profile, '2026-01-04'), 190);
});

test('running VO2max windows start after 15 minutes and report the 10-minute spread', () => {
  const samples = [];
  for (let elapsed = 0; elapsed < 2700; elapsed += 1) {
    samples.push({
      elapsed,
      dist: elapsed * 3,
      hr: 150,
      alt: 100,
    });
  }
  const result = runningVo2maxWindows({ samples }, { maxHr: 190 });

  assert.equal(result.seconds, 600);
  assert.equal(result.count, 20);
  assert.ok(Number.isFinite(result.mean));
  assert.ok(Math.abs(result.min - result.mean) < 1e-9);
  assert.ok(Math.abs(result.max - result.mean) < 1e-9);
});

test('running VO2max windows need enough sample time', () => {
  const samples = [];
  for (let elapsed = 0; elapsed < 1500; elapsed += 1) {
    samples.push({ elapsed, dist: elapsed * 3, hr: 150 });
  }
  const result = runningVo2maxWindows({ samples }, { maxHr: 190 });

  assert.equal(result.count, 0);
  assert.equal(result.mean, null);
});
