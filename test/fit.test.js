import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { parseFit, decodeFitString } from '../js/fit.js';
import { parseFileBuffer } from '../js/parse.js';
import { runIntervalType } from '../js/run.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

async function fitFixture() {
  return parseFit(await readFile(path.join(fixtures, 'ride.fit')));
}

test('FIT: reads all records including compressed timestamps', async () => {
  const parsed = await fitFixture();

  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.samples.length, 120);

  const first = parsed.samples[0];
  assert.equal(first.t, Date.parse('2026-05-17T07:10:00Z'));
  assert.equal(first.hr, 120);
  assert.equal(first.cad, 85);
  assert.equal(first.power, 200);
  assert.equal(first.speed, 7.5);
  assert.equal(first.dist, 0);
  assert.ok(Math.abs(first.alt - 120) < 0.3);
  assert.ok(Math.abs(first.lat - 59.91) < 1e-6);

  const second = parsed.samples[1];
  assert.equal(second.t - first.t, 1000);
  assert.equal(second.hr, 121);
  assert.equal(second.power, 201);

  assert.equal(parsed.samples[119].hr, 159);
  assert.equal(parsed.samples[119].dist, 892.5);
});

test('FIT: session totals decode with scales applied', async () => {
  const parsed = await fitFixture();

  assert.equal(parsed.sessions.length, 1);
  const session = parsed.sessions[0];
  assert.equal(session.sport, 2);
  assert.equal(session.elapsed, 120);
  assert.equal(session.distance, 892.5);
  assert.equal(session.calories, 60);
  assert.equal(session.avgSpeed, 7.5);
  assert.equal(session.maxSpeed, 7.5);
  assert.equal(session.avgHr, 140);
  assert.equal(session.maxHr, 159);
  assert.equal(session.avgCadence, 90);
  assert.equal(session.maxCadence, 94);
  assert.equal(session.avgPower, 222);
  assert.equal(session.maxPower, 249);
  assert.equal(session.ascent, 60);
  assert.equal(session.descent, 0);

  assert.equal(parsed.fileId.product, 1234);
  assert.equal(parsed.fileId.manufacturer, 1);
  assert.equal(parsed.fileId.serial, 987654321);
});

test('FIT: string fields decode as UTF-8', () => {
  const bytes = new Uint8Array([0x4c, 0xc3, 0xb8, 0x70, 0x00, 0x41]);
  assert.equal(decodeFitString(bytes), 'Løp');
});

test('FIT: structured workout lap intensity comes from workout steps', async () => {
  const parsed = parseFit(await readFile(path.join(fixtures, 'workout.fit')));

  assert.deepEqual(
    parsed.laps.map((lap) => lap.wktStepIndex),
    [0, 1, 2, 3, null],
  );
  assert.deepEqual(
    parsed.laps.map((lap) => lap.intensity),
    [2, 0, 4, 3, 1],
  );
  assert.deepEqual(
    parsed.laps.map((lap) => runIntervalType(lap)),
    ['warmup', 'run', 'recovery', 'cooldown', 'rest'],
  );
});

test('ZIP: original export is inflated and parsed', async () => {
  const buffer = await readFile(path.join(fixtures, 'ride.zip'));
  const parsedList = await parseFileBuffer(buffer, 'ride.zip');

  assert.equal(parsedList.length, 1);
  assert.equal(parsedList[0].format, 'fit');
  assert.equal(parsedList[0].samples.length, 120);
  assert.equal(parsedList[0].sourceName, 'ride.fit');
  assert.equal(parsedList[0].archiveName, 'ride.zip');
});
