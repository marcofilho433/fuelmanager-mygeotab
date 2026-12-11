const DAY = 24 * 60 * 60 * 1000;
const STATUS_LIMIT = 5000;
const STATUS_MARGIN = 15 * 60 * 1000;
const FUEL_LEVEL_DIAGNOSTIC = 'DiagnosticFuelLevelId';
const FUEL_LEVEL_MATCH_TOLERANCE = 12 * 60 * 1000;
const ENERGY_OUT_DIAGNOSTIC = 'DiagnosticElectricEnergyOutId';
const ENERGY_IN_DIAGNOSTIC = 'DiagnosticElectricEnergyInId';

export function localMonthWindow(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { from: start, toExclusive: end, fromUtc: start.toISOString(), toUtc: end.toISOString() };
}

function deviceIdOf(row) { return typeof row?.device === 'string' ? row.device : row?.device?.id; }

function statusKey(deviceId, diagnosticId) { return `${deviceId}|${diagnosticId}`; }

function durationSeconds(value) {
  if (typeof value !== 'string') return null;
  const match = /^(?:(\d+)\.)?(\d{2}):([0-5]\d):([0-5]\d)(?:\.(\d+))?$/.exec(value);
  if (!match) return null;
  const [, days = '0', hours, minutes, seconds, fraction = '0'] = match;
  return Number(days) * 86400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(`0.${fraction}`);
}

function normalizeText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}

function tankCapacityForDevice(device) {
  const model = normalizeText(`${device?.name || ''} ${device?.comment || ''}`);
  if (model.includes('ATTO 2')) return 45;
  if (model.includes('TANG') || model.includes('SONG PLUS')) return 57;
  return null;
}

function closestMeasurement(rows, targetTime, tolerance) {
  let nearest = null;
  let nearestDelta = Infinity;
  let ambiguous = false;
  for (const row of rows || []) {
    const time = Date.parse(row?.dateTime);
    if (!Number.isFinite(time) || !Number.isFinite(row?.data)) continue;
    const delta = Math.abs(time - targetTime);
    if (delta > tolerance) continue;
    if (delta < nearestDelta) { nearest = row; nearestDelta = delta; ambiguous = false; }
    else if (delta === nearestDelta && row.data !== nearest?.data) ambiguous = true;
  }
  return ambiguous ? null : nearest;
}

function estimateFuelFromLevel(statusByKey, deviceId, start, stop, tankCapacity) {
  if (!tankCapacity || !start || !stop) return null;
  const series = statusByKey.get(statusKey(deviceId, FUEL_LEVEL_DIAGNOSTIC));
  if (!series) return null;
  const first = closestMeasurement(series, Date.parse(start), FUEL_LEVEL_MATCH_TOLERANCE);
  const last = closestMeasurement(series, Date.parse(stop), FUEL_LEVEL_MATCH_TOLERANCE);
  if (!first || !last || first.id === last.id || first.dateTime === last.dateTime) return null;
  if (first.data < 0 || first.data > 100 || last.data < 0 || last.data > 100) return null;
  const levelDrop = first.data - last.data;
  // Nível estável fica abaixo da resolução do sensor e não comprova consumo zero.
  if (!Number.isFinite(levelDrop) || levelDrop <= 0) return null;
  return levelDrop * tankCapacity / 100;
}

function measurementAtOrBefore(rows, targetTime) {
  let nearest = null;
  for (const row of rows || []) {
    const time = Date.parse(row?.dateTime);
    if (!Number.isFinite(time) || !Number.isFinite(row?.data) || time > targetTime) continue;
    if (!nearest || time > Date.parse(nearest.dateTime)) nearest = row;
    else if (time === Date.parse(nearest.dateTime) && row.data !== nearest.data) return null;
  }
  return nearest;
}

function differenceAtTrip(statusByKey, deviceId, diagnosticId, start, stop) {
  const series = statusByKey.get(statusKey(deviceId, diagnosticId));
  if (!series || !start || !stop) return null;
  const first = measurementAtOrBefore(series, Date.parse(start));
  const last = measurementAtOrBefore(series, Date.parse(stop));
  if (!first || !last) return null;
  const delta = last.data - first.data;
  return Number.isFinite(delta) && delta >= 0 ? delta : null;
}

export function aggregateFuelEfficiency(trips, usages, statusData = [], devices = []) {
  const devicesById = new Map((devices || []).map((device) => [device.id, device]));
  const tripRows = (trips || []).filter((t) => t?.stop && Number.isFinite(new Date(t.stop).getTime()));
  const usageRows = (usages || []).filter((u) => u?.dateTime && Number.isFinite(new Date(u.dateTime).getTime()));
  const byDevice = new Map();
  for (const u of usageRows) {
    const deviceId = u.device?.id;
    if (!deviceId) continue;
    const list = byDevice.get(deviceId) || [];
    list.push(u);
    byDevice.set(deviceId, list);
  }
  for (const list of byDevice.values()) list.sort((a, b) => Date.parse(a.dateTime) - Date.parse(b.dateTime));

  const statusByKey = new Map();
  for (const reading of statusData || []) {
    const key = statusKey(deviceIdOf(reading), reading?.diagnostic?.id);
    const list = statusByKey.get(key) || [];
    list.push(reading);
    statusByKey.set(key, list);
  }

  const seenTrip = new Set();
  const rows = [];
  let paired = 0;
  for (const trip of tripRows) {
    const key = trip.id || `${trip.device?.id}|${trip.start}|${trip.stop}`;
    if (seenTrip.has(key)) continue;
    seenTrip.add(key);
    const deviceId = trip.device?.id;
    const device = devicesById.get(deviceId) || trip.device;
    const candidates = (byDevice.get(deviceId) || []).filter((u) => Math.abs(Date.parse(u.dateTime) - Date.parse(trip.stop)) <= 2 * 60 * 1000);
    const nearest = candidates.sort((a, b) => Math.abs(Date.parse(a.dateTime) - Date.parse(trip.stop)) - Math.abs(Date.parse(b.dateTime) - Date.parse(trip.stop)));
    const usage = nearest.length && (nearest.length === 1 || Math.abs(Date.parse(nearest[0].dateTime) - Date.parse(trip.stop)) < Math.abs(Date.parse(nearest[1].dateTime) - Date.parse(trip.stop))) ? nearest[0] : null;
    const km = Number.isFinite(trip.distance) ? trip.distance : null;
    const measuredLiters = Number.isFinite(usage?.totalFuelUsed) ? usage.totalFuelUsed : null;
    const estimatedLiters = estimateFuelFromLevel(statusByKey, deviceId, trip.start, trip.stop, tankCapacityForDevice(device));
    const liters = measuredLiters ?? estimatedLiters;
    const idlingLiters = Number.isFinite(usage?.totalIdlingFuelUsedL) ? usage.totalIdlingFuelUsedL : null;
    const totalEnergyKwh = Number.isFinite(usage?.totalEnergyUsedKwh) ? usage.totalEnergyUsedKwh : null;
    const idlingEnergyKwh = Number.isFinite(usage?.totalIdlingEnergyUsedKwh) ? usage.totalIdlingEnergyUsedKwh : null;
    const measuredEnergyOut = differenceAtTrip(statusByKey, deviceId, ENERGY_OUT_DIAGNOSTIC, trip.start, trip.stop);
    const measuredEnergyIn = differenceAtTrip(statusByKey, deviceId, ENERGY_IN_DIAGNOSTIC, trip.start, trip.stop);
    const drivingEnergyKwh = totalEnergyKwh !== null
      ? (idlingEnergyKwh === null ? totalEnergyKwh : totalEnergyKwh - idlingEnergyKwh)
      : measuredEnergyOut;
    const energyInKwh = measuredEnergyIn;
    const hasMeasurement = Boolean(usage) || liters !== null || drivingEnergyKwh !== null || energyInKwh !== null;
    if (hasMeasurement) paired += 1;
    rows.push({
      id: key,
      deviceId,
      deviceName: trip.device?.name || 'Ativo sem nome cadastrado',
      driverId: trip.driver?.id || null,
      driverName: trip.driver?.name || 'Motorista não identificado',
      start: trip.start || null,
      stop: trip.stop || null,
      km,
      fuelLiters: liters,
      fuelIsEstimated: measuredLiters === null && estimatedLiters !== null,
      idlingLiters,
      idlingSeconds: durationSeconds(trip.idlingDuration),
      energyKwh: drivingEnergyKwh,
      energyRecoveredKwh: energyInKwh,
      totalEnergyKwh,
      sourceId: usage?.id || (drivingEnergyKwh !== null || energyInKwh !== null ? `status:${key}` : null)
    });
  }
  const matched = rows.filter((r) => r.sourceId);
  const sum = (key) => {
    const values = matched.filter((r) => Number.isFinite(r[key]));
    return values.length ? values.reduce((a, r) => a + r[key], 0) : null;
  };
  const kmForFuel = matched.filter((r) => r.km !== null && r.fuelLiters !== null);
  const km = kmForFuel.reduce((a, r) => a + r.km, 0);
  const fuel = kmForFuel.reduce((a, r) => a + r.fuelLiters, 0);
  return {
    rows,
    tripCount: rows.length,
    pairedCount: paired,
    uncoveredCount: rows.length - paired,
    coverage: rows.length ? paired / rows.length : null,
    distanceKm: kmForFuel.length ? km : null,
    fuelLiters: kmForFuel.length ? fuel : null,
    kmPerLiter: kmForFuel.length && fuel > 0 ? km / fuel : null,
    litersPer100Km: kmForFuel.length && km > 0 ? 100 * fuel / km : null,
    idleLiters: sum('idlingLiters'),
    drivingKwh: sum('energyKwh')
  };
}

function apiGet(api, typeName, search, resultsLimit = STATUS_LIMIT) {
  return new Promise((resolve, reject) => api.call('Get', { typeName, search, resultsLimit }, resolve, reject));
}

function deduplicateStatusRows(rows) {
  const seen = new Set();
  return rows.filter((row) => {
    const key = row?.id || `${deviceIdOf(row)}|${row?.diagnostic?.id}|${row?.dateTime}|${row?.data}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function getStatusData(api, deviceId, diagnosticId, fromUtc, toUtc, depth = 0) {
  const rows = await apiGet(api, 'StatusData', {
    deviceSearch: { id: deviceId },
    diagnosticSearch: { id: diagnosticId },
    fromDate: fromUtc,
    toDate: toUtc
  }, STATUS_LIMIT);
  if (!Array.isArray(rows)) throw new Error('A API retornou medições em formato inválido.');
  if (rows.length < STATUS_LIMIT) return rows;
  if (depth >= 8) throw new Error('A consulta de medições atingiu o limite de paginação. Reduza o período.');
  const from = Date.parse(fromUtc);
  const to = Date.parse(toUtc);
  const middle = Math.floor((from + to) / 2);
  if (!Number.isFinite(middle) || middle <= from || middle >= to) return rows;
  const [firstHalf, secondHalf] = await Promise.all([
    getStatusData(api, deviceId, diagnosticId, new Date(from).toISOString(), new Date(middle).toISOString(), depth + 1),
    getStatusData(api, deviceId, diagnosticId, new Date(middle).toISOString(), new Date(to).toISOString(), depth + 1)
  ]);
  return deduplicateStatusRows([...firstHalf, ...secondHalf]);
}

async function getStatusDataLimited(api, deviceIds, fromUtc, toUtc) {
  const jobs = deviceIds.flatMap((deviceId) => [
    [deviceId, ENERGY_OUT_DIAGNOSTIC],
    [deviceId, ENERGY_IN_DIAGNOSTIC],
    [deviceId, FUEL_LEVEL_DIAGNOSTIC]
  ]);
  const marginFrom = new Date(Date.parse(fromUtc) - STATUS_MARGIN).toISOString();
  const marginTo = new Date(Date.parse(toUtc) + STATUS_MARGIN).toISOString();
  const result = [];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(6, jobs.length) }, async () => {
    while (cursor < jobs.length) {
      const index = cursor++;
      const [deviceId, diagnosticId] = jobs[index];
      const rows = await getStatusData(api, deviceId, diagnosticId, marginFrom, marginTo);
      result.push(...rows);
    }
  });
  await Promise.all(workers);
  return result;
}

export async function loadFuelData(api, window) {
  if (!api?.multiCall) throw new Error('Sessão MyGeotab indisponível. Reabra o add-in.');
  const calls = [
    ['Get', { typeName: 'Trip', search: { fromDate: window.fromUtc, toDate: window.toUtc }, resultsLimit: STATUS_LIMIT }],
    ['Get', { typeName: 'FuelAndEnergyUsed', search: { fromDate: window.fromUtc, toDate: window.toUtc }, resultsLimit: STATUS_LIMIT }]
  ];
  const result = await new Promise((resolve, reject) => api.multiCall(calls, resolve, reject));
  if (!Array.isArray(result) || result.length !== 2 || result.some((part) => !Array.isArray(part))) {
    throw new Error('A API retornou resultado incompleto; os totais foram descartados.');
  }
  if (result.some((part) => part.length >= STATUS_LIMIT)) {
    throw new Error('Viagens ou consumo por viagem atingiram o limite da API. Reduza o período.');
  }
  const trips = result[0].filter((trip) => inWindow(trip.stop, window));
  const deviceIds = [...new Set(trips.map(deviceIdOf).filter(Boolean))];
  const [statusData, devices] = await Promise.all([
    getStatusDataLimited(api, deviceIds, window.fromUtc, window.toUtc),
    deviceIds.length ? apiGet(api, 'Device', { deviceIds }, deviceIds.length) : Promise.resolve([])
  ]);
  return aggregateFuelEfficiency(trips, result[1], statusData, devices);
}

function inWindow(value, window) {
  const time = Date.parse(value);
  return time >= +window.from && time < +window.toExclusive;
}

export async function loadEventSource(api, window, typeName, dateField) {
  try {
    const rows = await apiGet(api, typeName, { fromDate: window.fromUtc, toDate: window.toUtc });
    if (!Array.isArray(rows)) throw new Error('Resposta inválida da API.');
    const seen = new Set();
    const records = rows.filter((row) => {
      if (!inWindow(row[dateField], window) || (row.id && seen.has(row.id))) return false;
      if (row.id) seen.add(row.id);
      return true;
    });
    return { records, status: rows.length >= STATUS_LIMIT ? 'partial' : 'ready' };
  } catch (error) {
    return { records: [], status: 'error', message: error?.message || 'Consulta indisponível.' };
  }
}
