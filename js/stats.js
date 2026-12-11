// Summary statistics for a normalized sample stream.

function finiteValues(samples, key, { positive = false, allowZero = true } = {}) {
  const values = [];
  for (const sample of samples) {
    const value = sample[key];
    if (!Number.isFinite(value)) continue;
    if (positive && value <= 0) continue;
    if (!allowZero && value === 0) continue;
    values.push(value);
  }
  return values;
}

function mean(values) {
  if (!values.length) return null;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

function max(values) {
  if (!values.length) return null;
  let result = -Infinity;
  for (const value of values) if (value > result) result = value;
  return result;
}

export function normalizedPower(samples) {
  const powerPoints = [];
  for (const sample of samples) {
    if (Number.isFinite(sample.power) && Number.isFinite(sample.elapsed)) {
      powerPoints.push({ t: sample.elapsed, power: sample.power });
    }
  }
  if (powerPoints.length < 30) return null;

  const t0 = powerPoints[0].t;
  const t1 = powerPoints[powerPoints.length - 1].t;
  const seconds = Math.floor(t1 - t0) + 1;
  if (seconds < 30) return null;

  const grid = new Float64Array(seconds).fill(Number.NaN);
  let cursor = 0;
  for (let sec = 0; sec < seconds; sec += 1) {
    const t = t0 + sec;
    while (
      cursor < powerPoints.length - 2
      && powerPoints[cursor + 1].t <= t
    ) {
      cursor += 1;
    }
    const a = powerPoints[cursor];
    const b = powerPoints[cursor + 1];
    if (!b) {
      if (Math.abs(t - a.t) <= 5) grid[sec] = a.power;
      continue;
    }
    if (t < a.t - 5 || t > b.t + 5) continue;
    const span = b.t - a.t;
    if (span > 10) {
      const near = Math.abs(t - a.t) <= Math.abs(t - b.t) ? a : b;
      if (Math.abs(t - near.t) <= 5) grid[sec] = near.power;
      continue;
    }
    if (span <= 0) {
      grid[sec] = a.power;
      continue;
    }
    const fraction = (t - a.t) / span;
    grid[sec] = a.power + fraction * (b.power - a.power);
  }

  let windowSum = 0;
  let windowCount = 0;
  let fourthSum = 0;
  let windows = 0;

  for (let sec = 0; sec < seconds; sec += 1) {
    const value = grid[sec];
    if (Number.isFinite(value)) {
      windowSum += value;
      windowCount += 1;
    }
    if (sec >= 30) {
      const old = grid[sec - 30];
      if (Number.isFinite(old)) {
        windowSum -= old;
        windowCount -= 1;
      }
    }
    if (sec >= 29 && windowCount >= 25) {
      const average = windowSum / windowCount;
      fourthSum += average ** 4;
      windows += 1;
    }
  }

  return windows ? (fourthSum / windows) ** 0.25 : null;
}

export function elevationGainLoss(samples, windowSize = 5) {
  const elevations = samples.map((sample) => (
    Number.isFinite(sample.alt) ? sample.alt : null
  ));
  let gain = 0;
  let loss = 0;
  let previous = null;

  for (let i = 0; i < elevations.length; i += 1) {
    if (elevations[i] === null) continue;
    let sum = 0;
    let count = 0;
    for (let k = Math.max(0, i - windowSize + 1); k <= i; k += 1) {
      if (elevations[k] !== null) {
        sum += elevations[k];
        count += 1;
      }
    }
    const smoothed = sum / count;
    if (previous !== null) {
      const delta = smoothed - previous;
      // Suppress sub-decimeter jitter after smoothing.
      if (delta > 0.05) gain += delta;
      else if (delta < -0.05) loss -= delta;
    }
    previous = smoothed;
  }

  return { gain, loss };
}

function timeWeightedMean(points, key, { positive = false } = {}) {
  const values = [];
  for (const point of points) {
    const value = point[key];
    const elapsed = point.elapsed;
    if (!Number.isFinite(value) || !Number.isFinite(elapsed)) continue;
    if (positive && value <= 0) continue;
    values.push({ elapsed, value });
  }
  if (!values.length) return null;
  if (values.length === 1) return values[0].value;

  let weighted = 0;
  let total = 0;
  for (let index = 1; index < values.length; index += 1) {
    const span = values[index].elapsed - values[index - 1].elapsed;
    if (span <= 0) continue;
    weighted += ((values[index].value + values[index - 1].value) / 2) * span;
    total += span;
  }
  return total > 0
    ? weighted / total
    : mean(values.map((entry) => entry.value));
}

export function statsTimerDuration(stats) {
  const timer = Number(stats?.timerDuration);
  if (Number.isFinite(timer) && timer > 0) return timer;
  const duration = Number(stats?.duration);
  return Number.isFinite(duration) && duration > 0 ? duration : null;
}

/**
 * @param {Array} samples normalized samples (t, elapsed, dist, speed, ...)
 * @param {{session?: Object|null, range?: [number, number]|null}} options
 */
export function computeStats(samples, { session = null, range = null } = {}) {
  if (!Array.isArray(samples) || samples.length < 2) return null;

  let points = samples;
  if (range) {
    points = samples.filter(
      (sample) => sample.elapsed >= range[0] && sample.elapsed <= range[1],
    );
  }
  if (points.length < 2) return null;

  const first = points[0];
  const last = points[points.length - 1];
  const duration = last.elapsed - first.elapsed;
  const timerDuration = !range && Number.isFinite(session?.timer) && session.timer > 0
    ? session.timer
    : duration;

  let distance = null;
  if (Number.isFinite(first.dist) && Number.isFinite(last.dist)) {
    distance = Math.max(0, last.dist - first.dist);
  }

  const avgSpeed = timerDuration > 0 && distance !== null
    ? distance / timerDuration
    : null;
  const speedValues = finiteValues(points, 'speed', { allowZero: true });
  const maxSpeed = max(speedValues);

  const hrValues = finiteValues(points, 'hr', { positive: true });
  const avgHr = !range && Number.isFinite(session?.avgHr) && session.avgHr > 0
    ? session.avgHr
    : timeWeightedMean(points, 'hr', { positive: true });
  const maxHr = max(hrValues);

  const powerValues = finiteValues(points, 'power', { allowZero: true });
  const avgPower = !range && Number.isFinite(session?.avgPower)
    ? session.avgPower
    : mean(powerValues);
  const maxPower = !range && Number.isFinite(session?.maxPower)
    ? session.maxPower
    : max(powerValues);
  const np = powerValues.length >= 30 ? normalizedPower(points) : null;

  const cadenceValues = finiteValues(points, 'cad', { positive: true });
  const avgCadence = mean(cadenceValues);
  const maxCadence = max(cadenceValues);

  const hasElevation = points.some((sample) => Number.isFinite(sample.alt));
  const elevationProfile = hasElevation ? elevationGainLoss(points) : null;
  const elevationGain = !range && Number.isFinite(session?.ascent)
    ? session.ascent
    : (elevationProfile ? elevationProfile.gain : null);
  const elevationLoss = !range && Number.isFinite(session?.descent)
    ? session.descent
    : (elevationProfile ? elevationProfile.loss : null);

  return {
    startTime: first.t,
    endTime: last.t,
    duration,
    timerDuration,
    distance,
    avgSpeed,
    maxSpeed,
    avgHr,
    maxHr,
    avgPower,
    maxPower,
    normalizedPower: np,
    avgCadence,
    maxCadence,
    elevationGain,
    elevationLoss,
    calories: session && Number.isFinite(session.calories) ? session.calories : null,
    sampleCount: points.length,
  };
}
