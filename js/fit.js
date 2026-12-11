// FIT (Flexible and Interoperable Data Transfer) decoder.
// Covers what Garmin activity files need: file_id, record, session and lap
// messages, normal and compressed-timestamp headers, LE/BE definitions.
// Developer fields are skipped safely.

const FIT_EPOCH_OFFSET = 631065600; // 1989-12-31T00:00:00Z -> Unix epoch, seconds

let utf8Decoder = null;

export function decodeFitString(bytes) {
  utf8Decoder ??= new TextDecoder('utf-8');
  const end = bytes.indexOf(0);
  return utf8Decoder.decode(end === -1 ? bytes : bytes.subarray(0, end));
}

// Garmin FIT CRC-16, nibble table and algorithm.
const CRC_TABLE = new Uint16Array([
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
  0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400,
]);

function crc16(bytes, start, end) {
  let crc = 0;
  for (let i = start; i < end; i += 1) {
    const byte = bytes[i];
    let tmp = CRC_TABLE[crc & 0x0f];
    crc = ((crc >>> 4) & 0x0fff) ^ tmp ^ CRC_TABLE[byte & 0x0f];
    tmp = CRC_TABLE[crc & 0x0f];
    crc = ((crc >>> 4) & 0x0fff) ^ tmp ^ CRC_TABLE[(byte >>> 4) & 0x0f];
  }
  return crc & 0xffff;
}

// Base type id (low 5 bits of the definition byte) -> reader metadata.
const BASE_TYPES = {
  0: { size: 1, kind: 'uint8', invalid: 0xff }, // enum
  1: { size: 1, kind: 'int8', invalid: 0x7f },
  2: { size: 1, kind: 'uint8', invalid: 0xff },
  3: { size: 2, kind: 'int16', invalid: 0x7fff },
  4: { size: 2, kind: 'uint16', invalid: 0xffff },
  5: { size: 4, kind: 'int32', invalid: 0x7fffffff },
  6: { size: 4, kind: 'uint32', invalid: 0xffffffff },
  7: { size: 1, kind: 'string' },
  8: { size: 4, kind: 'float32' },
  9: { size: 8, kind: 'float64' },
  10: { size: 1, kind: 'uint8', invalid: 0x00 }, // uint8z
  11: { size: 2, kind: 'uint16', invalid: 0x0000 }, // uint16z
  12: { size: 4, kind: 'uint32', invalid: 0x00000000 }, // uint32z
  13: { size: 1, kind: 'uint8' }, // byte
  14: { size: 8, kind: 'int64', invalid: 0x7fffffffffffffffn },
  15: { size: 8, kind: 'uint64', invalid: 0xffffffffffffffffn },
  16: { size: 8, kind: 'uint64', invalid: 0x0000000000000000n }, // uint64z
};

function baseTypeFor(byte) {
  return BASE_TYPES[byte & 0x1f] || null;
}

function readScalar(view, offset, kind, littleEndian) {
  switch (kind) {
    case 'uint8': return view.getUint8(offset);
    case 'int8': return view.getInt8(offset);
    case 'uint16': return view.getUint16(offset, littleEndian);
    case 'int16': return view.getInt16(offset, littleEndian);
    case 'uint32': return view.getUint32(offset, littleEndian);
    case 'int32': return view.getInt32(offset, littleEndian);
    case 'float32': return view.getFloat32(offset, littleEndian);
    case 'float64': return view.getFloat64(offset, littleEndian);
    case 'uint64': return view.getBigUint64(offset, littleEndian);
    case 'int64': return view.getBigInt64(offset, littleEndian);
    default: return undefined;
  }
}

function isInvalid(value, base) {
  if (value === undefined) return true;
  if (base.kind === 'float32' || base.kind === 'float64') {
    return !Number.isFinite(value);
  }
  if (base.invalid === undefined) return false;
  return value === base.invalid;
}

function readField(view, offset, field, littleEndian) {
  const base = field.base;
  if (!base) return undefined;

  if (base.kind === 'string') {
    const bytes = new Uint8Array(
      view.buffer,
      view.byteOffset + offset,
      field.size,
    );
    const value = decodeFitString(bytes);
    return value || undefined;
  }

  const count = Math.max(1, Math.floor(field.size / base.size));
  if (count === 1) {
    const value = readScalar(view, offset, base.kind, littleEndian);
    return isInvalid(value, base) ? undefined : value;
  }

  const values = [];
  let anyValid = false;
  for (let i = 0; i < count; i += 1) {
    const value = readScalar(view, offset + i * base.size, base.kind, littleEndian);
    if (isInvalid(value, base)) {
      values.push(null);
    } else {
      values.push(value);
      anyValid = true;
    }
  }
  return anyValid ? values : undefined;
}

function readDefinition(bytes, view, pos, end, hasDeveloper) {
  if (pos + 5 > end) throw new Error('FIT definition message is truncated');
  const architecture = bytes[pos + 1];
  const littleEndian = architecture === 0;
  const global = view.getUint16(pos + 2, littleEndian);
  const fieldCount = bytes[pos + 4];
  pos += 5;

  const fields = [];
  for (let i = 0; i < fieldCount; i += 1) {
    if (pos + 3 > end) throw new Error('FIT field definition is truncated');
    fields.push({
      num: bytes[pos],
      size: bytes[pos + 1],
      base: baseTypeFor(bytes[pos + 2]),
    });
    pos += 3;
  }

  const devFields = [];
  if (hasDeveloper) {
    if (pos + 1 > end) throw new Error('FIT developer field count is truncated');
    const devCount = bytes[pos];
    pos += 1;
    for (let i = 0; i < devCount; i += 1) {
      if (pos + 3 > end) throw new Error('FIT developer field is truncated');
      devFields.push({ num: bytes[pos], size: bytes[pos + 1] });
      pos += 3;
    }
  }

  return { def: { global, littleEndian, fields, devFields }, offset: pos };
}

function readMessage(view, pos, def, end, skipTimestamp = false) {
  const fields = {};
  for (const field of def.fields) {
    if (pos + field.size > end) throw new Error('FIT data message is truncated');
    if (skipTimestamp && field.num === 253) {
      // The timestamp is in the header, so it is absent from the payload.
      continue;
    }
    if (field.base) {
      const value = readField(view, pos, field, def.littleEndian);
      if (value !== undefined) fields[field.num] = value;
    }
    pos += field.size;
  }
  for (const field of def.devFields) pos += field.size;
  return { fields, offset: pos };
}

function toMs(fitSeconds) {
  if (fitSeconds === undefined || fitSeconds === null || fitSeconds === 0xffffffff) return null;
  return (fitSeconds + FIT_EPOCH_OFFSET) * 1000;
}

function convertSession(f) {
  const pickSpeed = (enhanced, normal) => {
    const value = enhanced ?? normal;
    return value === undefined ? null : value / 1000;
  };
  return {
    startTime: toMs(f[2]),
    sport: f[5] ?? null,
    subSport: f[6] ?? null,
    elapsed: f[7] !== undefined ? f[7] / 1000 : null,
    timer: f[8] !== undefined ? f[8] / 1000 : null,
    distance: f[9] !== undefined ? f[9] / 100 : null,
    totalCycles: f[10] ?? null,
    calories: f[11] ?? null,
    avgSpeed: pickSpeed(f[124], f[14]),
    maxSpeed: pickSpeed(f[125], f[15]),
    avgHr: f[16] ?? null,
    maxHr: f[17] ?? null,
    avgCadence: f[18] ?? null,
    maxCadence: f[19] ?? null,
    avgPower: f[20] ?? null,
    maxPower: f[21] ?? null,
    ascent: f[22] ?? null,
    descent: f[23] ?? null,
    poolLength: f[44] !== undefined ? f[44] / 100 : null,
    numLengths: f[33] ?? null,
    numActiveLengths: f[47] ?? null,
  };
}

function convertLap(f) {
  return {
    startTime: toMs(f[2]),
    elapsed: f[7] !== undefined ? f[7] / 1000 : null,
    timer: f[8] !== undefined ? f[8] / 1000 : null,
    distance: f[9] !== undefined ? f[9] / 100 : null,
    totalCycles: f[10] ?? null,
    intensity: f[23] ?? null,
    wktStepIndex: f[71] ?? null,
    avgSpeed: f[13] !== undefined ? f[13] / 1000 : null,
    maxSpeed: f[14] !== undefined ? f[14] / 1000 : null,
    avgHr: f[15] ?? null,
    maxHr: f[16] ?? null,
    avgCadence: f[17] ?? null,
    maxCadence: f[18] ?? null,
    avgPower: f[19] ?? null,
    maxPower: f[20] ?? null,
    ascent: f[21] ?? null,
    descent: f[22] ?? null,
    numLengths: f[32] ?? null,
    swimStroke: f[38] ?? null,
    numActiveLengths: f[40] ?? null,
  };
}

/**
 * Decode a FIT activity file.
 * @param {ArrayBuffer|Uint8Array} input
 * @returns {{format:string, samples:Array, sessions:Array, laps:Array, fileId:Object|null, warnings:string[]}}
 */
export function parseFit(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 14) throw new Error('FIT file is too short');

  if (
    bytes[8] !== 0x2e || bytes[9] !== 0x46
    || bytes[10] !== 0x49 || bytes[11] !== 0x54
  ) {
    throw new Error('Not a FIT file (missing .FIT signature)');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = bytes[0];
  if (headerSize < 12 || headerSize > bytes.length) {
    throw new Error(`Unsupported FIT header size ${headerSize}`);
  }
  const dataSize = view.getUint32(4, true);
  const dataStart = headerSize;
  const dataEnd = dataStart + dataSize;
  if (dataEnd + 2 > bytes.length) throw new Error('FIT file is truncated');

  const warnings = [];
  const expectedCrc = view.getUint16(dataEnd, true);
  const actualCrc = crc16(bytes, 0, dataEnd);
  if (expectedCrc !== actualCrc) {
    warnings.push(
      `FIT CRC mismatch (expected 0x${expectedCrc.toString(16)}, got 0x${actualCrc.toString(16)})`,
    );
  }

  const samples = [];
  const sessions = [];
  const laps = [];
  const workoutSteps = [];
  let fileId = null;
  let lastTimestamp = 0;
  const definitions = new Array(16).fill(null);

  const handleMessage = (global, fields) => {
    if (global === 20) {
      const timestamp = toMs(fields[253]);
      if (timestamp === null) return;
      const sample = { t: timestamp };

      if (fields[0] !== undefined && fields[1] !== undefined) {
        sample.lat = (fields[0] * 180) / 2147483648;
        sample.lon = (fields[1] * 180) / 2147483648;
      }
      const altitude = fields[78] ?? fields[2];
      if (altitude !== undefined) sample.alt = altitude / 5 - 500;
      if (fields[3] !== undefined) sample.hr = fields[3];
      if (fields[4] !== undefined) sample.cad = fields[4];
      if (fields[5] !== undefined) sample.dist = fields[5] / 100;
      const speed = fields[73] ?? fields[6];
      if (speed !== undefined) sample.speed = speed / 1000;
      if (fields[7] !== undefined) sample.power = fields[7];
      if (fields[13] !== undefined) sample.temp = fields[13];
      samples.push(sample);
    } else if (global === 18) {
      sessions.push(convertSession(fields));
    } else if (global === 19) {
      laps.push(convertLap(fields));
    } else if (global === 27) {
      workoutSteps.push({
        index: fields[254] ?? null,
        intensity: fields[7] ?? null,
      });
    } else if (global === 0) {
      fileId = {
        type: fields[0] ?? null,
        manufacturer: fields[1] ?? null,
        product: fields[2] ?? null,
        serial: fields[3] ?? null,
        timeCreated: toMs(fields[4]),
      };
    }
  };

  let pos = dataStart;
  while (pos < dataEnd) {
    const header = bytes[pos];
    pos += 1;

    if (header & 0x80) {
      // Compressed timestamp header.
      const localType = (header >> 5) & 0x03;
      const def = definitions[localType];
      if (!def) throw new Error(`FIT compressed record has no definition (local ${localType})`);
      const offset = header & 0x1f;
      const base = (lastTimestamp & 0xffffffe0) >>> 0;
      let timestamp = base + offset;
      if (timestamp < lastTimestamp) timestamp += 0x20;
      lastTimestamp = timestamp >>> 0;

      const message = readMessage(view, pos, def, dataEnd, true);
      pos = message.offset;
      message.fields[253] = timestamp;
      handleMessage(def.global, message.fields);
      continue;
    }

    const isDefinition = (header & 0x40) !== 0;
    const hasDeveloper = (header & 0x20) !== 0;
    const localType = header & 0x0f;

    if (isDefinition) {
      const result = readDefinition(bytes, view, pos, dataEnd, hasDeveloper);
      definitions[localType] = result.def;
      pos = result.offset;
      continue;
    }

    const def = definitions[localType];
    if (!def) throw new Error(`FIT data record has no definition (local ${localType})`);
    const message = readMessage(view, pos, def, dataEnd);
    pos = message.offset;
    if (message.fields[253] !== undefined) lastTimestamp = message.fields[253];
    handleMessage(def.global, message.fields);
  }

  if (pos > dataEnd) throw new Error('FIT parser overran the data section');

  // Garmin structured workouts often omit lap intensity and instead point each
  // lap at a workout_step; the step carries the warmup/run/recovery/cooldown
  // intensity. Resolve it after all messages have been seen so message order
  // does not matter.
  const stepIntensity = new Map();
  for (const step of workoutSteps) {
    if (Number.isFinite(step.index) && Number.isFinite(step.intensity)) {
      stepIntensity.set(step.index, step.intensity);
    }
  }
  for (const lap of laps) {
    if (lap.intensity === null && Number.isFinite(lap.wktStepIndex)) {
      const intensity = stepIntensity.get(lap.wktStepIndex);
      if (Number.isFinite(intensity)) lap.intensity = intensity;
    }
  }

  return { format: 'fit', samples, sessions, laps, fileId, warnings };
}
