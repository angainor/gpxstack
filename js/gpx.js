// GPX parser: GPS track plus common Garmin/Strava extension channels.

import {
  parseXml, child, textOf, findAll, findFirstAny, numberOf,
} from './xml.js';

function extensionValue(container, names) {
  if (!container) return null;
  const node = findFirstAny(container, names);
  return node ? numberOf(node) : null;
}

export function normalizeGpxTime(text) {
  const trimmed = text.trim();
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const hasTime = /\d{2}:\d{2}/.test(trimmed);
  return hasTime && !hasZone ? `${trimmed}Z` : trimmed;
}

function parseGpxTime(text) {
  return Date.parse(normalizeGpxTime(text));
}

/**
 * @param {string} text
 * @param {string} fileName
 */
export function parseGpx(text, fileName = 'activity.gpx') {
  const document = parseXml(text);
  const points = findAll(document, 'trkpt');
  if (!points.length) throw new Error('GPX file contains no track points');

  const samples = [];
  for (const point of points) {
    const timeText = textOf(child(point, 'time'));
    const t = timeText ? parseGpxTime(timeText) : NaN;
    if (!Number.isFinite(t)) continue;

    const sample = { t };
    const lat = Number(point.attrs.lat);
    const lon = Number(point.attrs.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      sample.lat = lat;
      sample.lon = lon;
    }

    const elevation = numberOf(child(point, 'ele'));
    if (elevation !== null) sample.alt = elevation;

    const extensions = child(point, 'extensions') || point;
    const hr = extensionValue(extensions, ['hr', 'heartrate', 'heart_rate']);
    if (hr !== null) sample.hr = hr;

    const cadence = extensionValue(extensions, ['cad', 'cadence']);
    if (cadence !== null) sample.cad = cadence;

    const speed = extensionValue(extensions, ['speed']);
    if (speed !== null) sample.speed = speed;

    const power = extensionValue(extensions, ['power', 'watts']);
    if (power !== null) sample.power = power;

    const temperature = numberOf(child(point, 'temp'))
      ?? extensionValue(extensions, ['atemp', 'temp', 'temperature']);
    if (temperature !== null) sample.temp = temperature;

    samples.push(sample);
  }

  const track = findAll(document, 'trk')[0] || null;
  const trackName = track ? textOf(child(track, 'name')) : null;
  const metadata = child(document, 'metadata');
  const name = trackName || (metadata ? textOf(child(metadata, 'name')) : null);
  const sport = track ? textOf(child(track, 'type')) : null;

  return {
    format: 'gpx',
    samples,
    sessions: [],
    laps: [],
    name,
    sport,
    fileName,
    warnings: [],
  };
}
