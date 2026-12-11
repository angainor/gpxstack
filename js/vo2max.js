// Effective VO2max from pace and average HR, using the Daniels-Gilbert
// velocity estimate and Runalyze's default elevation distance correction.
// The same function accepts segment stats for the interval calculations.

import { statsTimerDuration } from './stats.js';

export const DEFAULT_ELEVATION_CORRECTION = Object.freeze({
  positive: 2,
  negative: -1,
});

export function effectiveVo2max({
  distanceMeters,
  durationSeconds,
  avgHr,
  maxHr,
  ascentM = 0,
  descentM = 0,
  positiveCorrection = DEFAULT_ELEVATION_CORRECTION.positive,
  negativeCorrection = DEFAULT_ELEVATION_CORRECTION.negative,
  useElevationCorrection = true,
  correctionFactor = 1,
} = {}) {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) return null;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
  if (!Number.isFinite(avgHr) || avgHr <= 0) return null;
  if (!Number.isFinite(maxHr) || maxHr <= 0) return null;

  const ascent = useElevationCorrection && Number.isFinite(ascentM) ? ascentM : 0;
  const descent = useElevationCorrection && Number.isFinite(descentM) ? descentM : 0;
  const correctedDistance = distanceMeters
    + positiveCorrection * ascent
    + negativeCorrection * descent;
  if (!(correctedDistance > 0)) return null;

  const speed = 60 * correctedDistance / durationSeconds;
  const hrFraction = avgHr / maxHr;
  const expectedFraction = Math.exp((hrFraction - 1.00466) / 0.68725);
  if (!Number.isFinite(expectedFraction) || expectedFraction <= 0) return null;

  const speedAt100 = speed / expectedFraction;
  const value = -4.6 + 0.182258 * speedAt100 + 0.000104 * speedAt100 ** 2;
  if (!Number.isFinite(value)) return null;
  const factor = Number.isFinite(correctionFactor) ? correctionFactor : 1;
  return Math.max(0, value) * factor;
}

export function activityVo2max(activity, maxHr, options = {}) {
  if (activity?.sport !== 'running') return null;
  const stats = activity.stats || {};
  return effectiveVo2max({
    distanceMeters: stats.distance,
    durationSeconds: statsTimerDuration(stats),
    avgHr: stats.avgHr,
    maxHr,
    ascentM: stats.elevationGain,
    descentM: stats.elevationLoss,
    ...options,
  });
}

const WINDOW_START_SECONDS = 15 * 60;
const WINDOW_SECONDS = 10 * 60;
const WINDOW_STEP_SECONDS = 60;
const WINDOW_MIN_SAMPLES = 30;

function runningSamples(activity) {
  const samples = [];
  for (const sample of activity?.samples || []) {
    let elapsed = Number(sample?.elapsed);
    if (!Number.isFinite(elapsed)) {
      const t = Number(sample?.t);
      if (!Number.isFinite(t)) continue;
      elapsed = Math.abs(t) > 1e11 ? t / 1000 : t;
    }
    const dist = Number(sample?.dist);
    if (!Number.isFinite(elapsed) || !Number.isFinite(dist)) continue;
    const hr = Number(sample?.hr);
    const alt = Number(sample?.alt);
    samples.push({
      elapsed,
      dist,
      hr: Number.isFinite(hr) && hr > 0 ? hr : null,
      alt: Number.isFinite(alt) ? alt : null,
    });
  }
  samples.sort((a, b) => a.elapsed - b.elapsed);
  return samples;
}

function windowElevation(samples) {
  let ascent = 0;
  let descent = 0;
  let previous = null;
  for (const sample of samples) {
    if (!Number.isFinite(sample.alt)) continue;
    if (previous !== null) {
      const delta = sample.alt - previous;
      if (delta > 0) ascent += delta;
      else descent -= delta;
    }
    previous = sample.alt;
  }
  return { ascent, descent };
}

export function runningVo2maxWindows(activity, {
  maxHr,
  startAfterSeconds = WINDOW_START_SECONDS,
  windowSeconds = WINDOW_SECONDS,
  stepSeconds = WINDOW_STEP_SECONDS,
  ...options
} = {}) {
  const empty = { seconds: windowSeconds, count: 0, mean: null, min: null, max: null };
  const samples = runningSamples(activity);
  if (samples.length < WINDOW_MIN_SAMPLES || !Number.isFinite(maxHr) || maxHr <= 0) {
    return empty;
  }
  const firstStart = samples[0].elapsed + startAfterSeconds;
  const lastTime = samples[samples.length - 1].elapsed;
  const values = [];
  let index = 0;

  for (let start = firstStart; start + windowSeconds <= lastTime; start += stepSeconds) {
    while (index < samples.length && samples[index].elapsed < start) index += 1;
    let end = index;
    let first = null;
    let last = null;
    let hrSum = 0;
    let hrCount = 0;
    const windowSamples = [];
    while (end < samples.length && samples[end].elapsed <= start + windowSeconds) {
      const sample = samples[end];
      if (!first) first = sample;
      last = sample;
      windowSamples.push(sample);
      if (Number.isFinite(sample.hr)) {
        hrSum += sample.hr;
        hrCount += 1;
      }
      end += 1;
    }
    if (!first || !last || windowSamples.length < WINDOW_MIN_SAMPLES || !hrCount) continue;
    const distance = last.dist - first.dist;
    const duration = last.elapsed - first.elapsed;
    if (!(distance > 0) || !(duration > 0)) continue;
    const elevation = windowElevation(windowSamples);
    const value = effectiveVo2max({
      distanceMeters: distance,
      durationSeconds: duration,
      avgHr: hrSum / hrCount,
      maxHr,
      ascentM: elevation.ascent,
      descentM: elevation.descent,
      ...options,
    });
    if (Number.isFinite(value) && value > 0) values.push(value);
  }

  if (!values.length) return empty;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    seconds: windowSeconds,
    count: values.length,
    mean,
    min: Math.min(...values),
    max: Math.max(...values),
  };
}
