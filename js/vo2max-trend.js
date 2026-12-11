const DAY_MS = 86400000;
const DEFAULT_WINDOW_DAYS = 30;
const MAX_SAMPLE_DAYS = 1800;

function dayOf(ms) {
  return Math.floor(ms / DAY_MS);
}

function weightedMean(points, day, windowDays) {
  let sum = 0;
  let weight = 0;
  for (const point of points) {
    if (point.day <= day - windowDays || point.day > day) continue;
    const w = point.weight;
    sum += point.value * w;
    weight += w;
  }
  return weight > 0 ? sum / weight : null;
}

/**
 * Build the date-ordered VO2max points and the trailing duration-weighted
 * 30-day average.
 */
export function buildVo2maxTrend(activities, {
  windowDays = DEFAULT_WINDOW_DAYS,
  maxSampleDays = MAX_SAMPLE_DAYS,
  sport = 'running',
  valueKey = 'vo2max',
} = {}) {
  const points = (Array.isArray(activities) ? activities : [])
    .filter((activity) => activity?.sport === sport
      && Number.isFinite(activity.stats?.[valueKey]))
    .map((activity) => {
      const ms = Date.parse(activity.date);
      if (!Number.isFinite(ms)) return null;
      const duration = Number(activity.stats?.duration);
      return {
        activity,
        ms,
        day: dayOf(ms),
        value: activity.stats[valueKey],
        weight: Number.isFinite(duration) && duration > 0 ? duration : 1,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.day - b.day || a.ms - b.ms);
  if (!points.length) {
    return { points: [], rolling: [], minDay: 0, maxDay: 0 };
  }

  const minDay = points[0].day;
  const maxDay = points[points.length - 1].day;
  const span = maxDay - minDay;
  const step = Math.max(1, Math.ceil((span + 1) / maxSampleDays));
  const days = [];
  for (let day = minDay; day <= maxDay; day += step) days.push(day);
  if (days[days.length - 1] !== maxDay) days.push(maxDay);

  const rolling = days.map((day) => ({
    day,
    value: weightedMean(points, day, windowDays),
  }));

  return {
    points,
    rolling,
    minDay,
    maxDay,
    windowDays,
    step,
  };
}
