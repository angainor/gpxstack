import { statsTimerDuration } from './stats.js';

let overrides = {};
let loading = null;
const LOCAL_STORAGE_KEY = 'overlay-activity-overrides-v1';

function isFileMode() {
  return typeof location !== 'undefined' && location.protocol === 'file:';
}

function readLocalOverrides() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return {};
    const payload = JSON.parse(raw);
    return payload?.activities && typeof payload.activities === 'object'
      ? payload.activities : {};
  } catch {
    return {};
  }
}

export async function loadActivityOverrides() {
  if (loading) return loading;
  loading = (async () => {
    if (isFileMode()) {
      overrides = readLocalOverrides();
      return overrides;
    }
    try {
      const response = await fetch(
        new URL('data/activity-overrides.json', document.baseURI),
        { cache: 'no-store' },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      overrides = payload?.activities && typeof payload.activities === 'object'
        ? payload.activities : {};
    } catch (error) {
      console.warn('Activity overrides unavailable', error);
      overrides = {};
    }
    return overrides;
  })();
  return loading;
}

export function activityOverride(activity) {
  const key = activity?.sourceName;
  return key ? overrides[key] || null : null;
}

export function getActivityOverrides() {
  return { ...overrides };
}

export function applyActivityOverride(activity) {
  const rule = activityOverride(activity);
  if (!rule) return false;
  if (Number.isFinite(rule.distanceM) && rule.distanceM > 0 && activity.stats) {
    if (activity.distanceOverrideM == null) {
      activity.originalDistance = activity.stats.distance;
    }
    activity.stats.distance = rule.distanceM;
    const timerDuration = statsTimerDuration(activity.stats);
    if (Number.isFinite(timerDuration) && timerDuration > 0) {
      activity.stats.avgSpeed = rule.distanceM / timerDuration;
    }
    activity.distanceOverrideM = rule.distanceM;
  }
  if (rule.vo2maxActive === false) activity.vo2maxActive = false;
  return true;
}

export function clearActivityOverride(activity) {
  if (!activity) return;
  if (activity.distanceOverrideM != null) {
    if (activity.stats
      && Object.prototype.hasOwnProperty.call(activity, 'originalDistance')) {
      activity.stats.distance = activity.originalDistance;
      const timerDuration = statsTimerDuration(activity.stats);
      if (Number.isFinite(activity.stats.distance)
        && Number.isFinite(timerDuration)
        && timerDuration > 0) {
        activity.stats.avgSpeed = activity.stats.distance / timerDuration;
      }
    }
    delete activity.distanceOverrideM;
    delete activity.originalDistance;
  }
  delete activity.vo2maxActive;
}

export async function persistActivityOverrides(activities) {
  if (isFileMode()) {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify({ activities }));
    } catch {
      throw new Error('Could not save overrides in this browser');
    }
    overrides = activities;
    return overrides;
  }
  const response = await fetch(
    new URL('api/activity-overrides', document.baseURI),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ activities }),
    },
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.error || `Override API error (${response.status})`);
  }
  overrides = payload?.activities && typeof payload.activities === 'object'
    ? payload.activities : activities;
  return overrides;
}
