import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeActivity } from '../js/model.js';
import { activityTypeLabel, isMultisportActivity } from '../js/activity-type.js';

const START = Date.UTC(2026, 0, 1, 10, 0, 0);

function seconds(value) {
  return value * 1000;
}

function makeSamples(durationSeconds) {
  const samples = [];
  for (let second = 0; second <= durationSeconds; second += 10) {
    samples.push({
      t: START + seconds(second),
      lat: 59.9 + second * 0.00001,
      lon: 10.7 + second * 0.00001,
      dist: second * 20,
      hr: 130 + Math.round(second / 100),
    });
  }
  return samples;
}

const sessions = [
  { startTime: START, sport: 5, subSport: 18, elapsed: 100, timer: 95, distance: 1500, avgHr: 140, calories: 300, ascent: 0, descent: 0 },
  { startTime: START + seconds(100), sport: 3, subSport: 0, elapsed: 20, timer: 20, distance: 200, calories: 20, ascent: 5, descent: 8 },
  { startTime: START + seconds(120), sport: 2, subSport: 0, elapsed: 200, timer: 195, distance: 5000, avgSpeed: 5, avgPower: 210, avgHr: 150, calories: 500, ascent: 500, descent: 450 },
  { startTime: START + seconds(320), sport: 3, subSport: 0, elapsed: 15, timer: 15, distance: 100, calories: 10, ascent: 3, descent: 4 },
  { startTime: START + seconds(335), sport: 1, subSport: 0, elapsed: 165, timer: 160, distance: 3000, avgSpeed: 3, avgHr: 160, calories: 400, ascent: 300, descent: 280 },
];

const laps = [
  { startTime: START + seconds(10), distance: 500 },
  { startTime: START + seconds(105), distance: 200 },
  { startTime: START + seconds(140), distance: 2500 },
  { startTime: START + seconds(260), distance: 2500 },
  { startTime: START + seconds(325), distance: 100 },
  { startTime: START + seconds(350), distance: 1500 },
  { startTime: START + seconds(430), distance: 1500 },
];

function makeRace() {
  return normalizeActivity({
    samples: makeSamples(500),
    sessions,
    laps,
  }, { name: 'Test race', sourceName: 'test-race.fit' });
}

test('multisport: sessions become one segment per leg with their laps', () => {
  const activity = makeRace();
  assert.equal(activity.sport, 'multisport');
  assert.equal(activity.sportLabel, 'Multisport');
  assert.equal(isMultisportActivity(activity), true);
  assert.equal(activityTypeLabel(activity), 'Multisport');
  assert.equal(activity.sessions.length, 5);
  assert.equal(activity.segments.length, 5);
  assert.equal(activity.stats.calories, 1230);
  assert.equal(activity.stats.avgPower, 210);
  assert.equal(activity.stats.elevationGain, 808);
  assert.equal(activity.stats.elevationLoss, 742);
  const expectedHr = (
    140 * 95 + 131 * 20 + 150 * 195 + 133 * 15 + 160 * 160
  ) / (95 + 20 + 195 + 15 + 160);
  assert.ok(Math.abs(activity.stats.avgHr - expectedHr) < 1e-9);

  const [swim, t1, bike, t2, run] = activity.segments;
  assert.equal(swim.sport, 'swimming');
  assert.equal(swim.isTransition, false);
  assert.equal(swim.timer, 95);
  assert.equal(swim.distance, 1500);
  assert.equal(swim.stats.avgHr, 140);
  assert.equal(swim.laps.length, 1);

  assert.equal(t1.sport, 'transition');
  assert.equal(t1.isTransition, true);
  assert.equal(t1.timer, 20);
  assert.equal(t1.distance, 200);

  assert.equal(bike.sport, 'cycling');
  assert.equal(bike.timer, 195);
  assert.equal(bike.distance, 5000);
  assert.equal(bike.stats.avgPower, 210);
  assert.equal(bike.stats.elevationGain, 500);
  assert.equal(bike.stats.elevationLoss, 450);
  assert.equal(bike.laps.length, 2);

  assert.equal(t2.isTransition, true);
  assert.equal(t2.timer, 15);

  assert.equal(run.sport, 'running');
  assert.equal(run.timer, 160);
  assert.equal(run.distance, 3000);
  assert.equal(run.stats.elevationGain, 300);
  assert.equal(run.stats.elevationLoss, 280);
  assert.equal(run.laps.length, 2);
});

test('multisport: a single-session activity stays its own sport', () => {
  const activity = normalizeActivity({
    samples: makeSamples(60),
    sessions: [{ startTime: START, sport: 1, elapsed: 60, timer: 60, distance: 1000, calories: 120 }],
    laps: [],
  }, { name: 'Single run', sourceName: 'single.fit' });
  assert.equal(activity.sport, 'running');
  assert.equal(activity.segments.length, 0);
  assert.equal(activity.stats.calories, 120);
  assert.equal(isMultisportActivity(activity), false);
});

test('multisport: a standalone bike takes average power from its FIT session', () => {
  const samples = makeSamples(60).map((sample, index) => ({
    ...sample,
    power: index === 0 ? 100 : (index === 1 ? 200 : 0),
  }));
  const bike = normalizeActivity({
    samples,
    sessions: [{
      startTime: START, sport: 2, elapsed: 60, timer: 60, distance: 1000,
      avgPower: 150, maxPower: 200, ascent: 500, descent: 450,
    }],
    laps: [],
  }, { name: 'Bike', sourceName: 'bike.fit' });
  assert.equal(bike.sport, 'cycling');
  assert.equal(bike.stats.avgPower, 150);
  assert.equal(bike.stats.maxPower, 200);
  assert.equal(bike.stats.elevationGain, 500);
  assert.equal(bike.stats.elevationLoss, 450);
});

test('multisport: a summary-only activity keeps the Multisport type', () => {
  const summaryOnly = { sport: 'multisport', sportLabel: 'Multisport', segments: [] };
  assert.equal(isMultisportActivity(summaryOnly), true);
  assert.equal(activityTypeLabel(summaryOnly), 'Multisport');
});
