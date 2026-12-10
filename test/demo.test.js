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
  assert.equal(all.length, 12);
  assert.equal(new Set(all.map((activity) => activity.sourceKey)).size, 12);
  assert.deepEqual(
    [...new Set(all.map((activity) => activity.name.split(' · ')[0]))].sort(),
    ['Celtman Bike', 'Celtman Run', 'HimalayanXtri', 'Norseman Bike'],
  );
});
