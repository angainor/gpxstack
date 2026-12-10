import test from 'node:test';
import assert from 'node:assert/strict';

import { makeDemoActivities } from '../js/demo.js';
import { isRunLike } from '../js/model.js';

test('demo: embeds and selects run and bike routes', () => {
  const run = makeDemoActivities({ routeKey: 'celtman-run' });
  assert.deepEqual(run.map((activity) => activity.name), [
    'Celtman Run · May',
    'Celtman Run · July',
    'Celtman Run · Rain',
  ]);
  assert.ok(run.every((activity) => isRunLike(activity.sport)));
  assert.ok(run.every((activity) => activity.stats.distance > 30000));
  assert.equal(new Set(run.map((activity) => activity.sourceKey)).size, 3);

  const bike = makeDemoActivities({ routeKey: 'norseman-bike' });
  assert.deepEqual(bike.map((activity) => activity.name), [
    'Norseman Bike · May',
    'Norseman Bike · July',
    'Norseman Bike · Rain',
  ]);
  assert.ok(bike.every((activity) => !isRunLike(activity.sport)));
  assert.ok(bike.every((activity) => activity.stats.distance > 150000));
});

test('demo: loads every embedded route', () => {
  const all = makeDemoActivities();
  assert.equal(all.length, 13);
  assert.equal(new Set(all.map((activity) => activity.sourceKey)).size, 13);
  assert.deepEqual(
    [...new Set(all.map((activity) => activity.name.split(' · ')[0]))].sort(),
    [
      'Celtman Bike',
      'Celtman Run',
      'HimalayanXtri',
      'Norseman Bike',
      'Threshold 8x1 Km',
    ],
  );
});

test('demo: adds the anonymized 8x1 km interval session', () => {
  const interval = makeDemoActivities().find(
    (activity) => activity.name === 'Threshold 8x1 Km',
  );

  assert.ok(interval);
  assert.equal(interval.name.includes('Asker'), false);
  assert.ok(interval.samples.length > 0);
  assert.ok(interval.samples[0].lat > 60);
  assert.equal(interval.laps.length, 23);
  assert.equal(
    interval.laps.filter(
      (lap) => lap.intensity === 0 && Math.abs(lap.distance - 1000) < 1,
    ).length,
    8,
  );
});
