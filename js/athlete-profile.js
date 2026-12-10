// Read the athlete profile from the local server or, in file mode, from the
// browser storage written by athlete.html. Only max HR is needed by the
// activity calculations for now.

const STORAGE_KEY = 'overlay-athlete-profile-v1';

function dayNumber(date) {
  const text = String(date || '').slice(0, 10);
  const [year, month, day] = text.split('-').map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return NaN;
  }
  return Date.UTC(year, month - 1, day) / 86400000;
}

export function maxHrAt(profile, date) {
  const entries = (profile?.maxHrHistory || [])
    .map((entry) => ({
      date: String(entry?.date || '').slice(0, 10),
      maxHr: Number(entry?.maxHr),
      day: dayNumber(entry?.date),
    }))
    .filter((entry) => Number.isFinite(entry.day) && Number.isFinite(entry.maxHr))
    .sort((a, b) => a.day - b.day);
  if (!entries.length) return null;

  const target = dayNumber(date);
  if (!Number.isFinite(target) || target <= entries[0].day) return entries[0].maxHr;
  const last = entries[entries.length - 1];
  if (target >= last.day) return last.maxHr;

  for (let index = 1; index < entries.length; index += 1) {
    const next = entries[index];
    const previous = entries[index - 1];
    if (target <= next.day) {
      const span = next.day - previous.day;
      const fraction = span > 0 ? (target - previous.day) / span : 0;
      return previous.maxHr + fraction * (next.maxHr - previous.maxHr);
    }
  }
  return last.maxHr;
}

function readLocalProfile() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveLocalAthleteProfile(profile) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // File-mode storage can be unavailable; the caller still has the profile.
  }
}

async function readServerProfile() {
  if (typeof location === 'undefined'
    || (location.protocol !== 'http:' && location.protocol !== 'https:')) {
    return null;
  }
  try {
    const response = await fetch('api/profile', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const payload = await response.json();
    return payload?.profile && typeof payload.profile === 'object'
      ? payload.profile
      : null;
  } catch {
    return null;
  }
}

export async function loadAthleteProfile() {
  const server = await readServerProfile();
  if (server) return server;
  return readLocalProfile() || { maxHrHistory: [] };
}
