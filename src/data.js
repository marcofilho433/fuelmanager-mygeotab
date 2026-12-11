const DAY = 24 * 60 * 60 * 1000;

export function localMonthWindow(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { from: start, toExclusive: end, fromUtc: start.toISOString(), toUtc: end.toISOString() };
}

export function aggregateFuelEfficiency(trips, usages) {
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

  const seenTrip = new Set();
  const rows = [];
  let paired = 0;
  for (const trip of tripRows) {
    const key = trip.id || `${trip.device?.id}|${trip.start}|${trip.stop}`;
    if (seenTrip.has(key)) continue;
    seenTrip.add(key);
    const deviceId = trip.device?.id;
    const candidates = (byDevice.get(deviceId) || []).filter((u) => Math.abs(Date.parse(u.dateTime) - Date.parse(trip.stop)) <= DAY);
    const nearest = candidates.sort((a, b) => Math.abs(Date.parse(a.dateTime) - Date.parse(trip.stop)) - Math.abs(Date.parse(b.dateTime) - Date.parse(trip.stop)));
    const usage = nearest.length && (nearest.length === 1 || Math.abs(Date.parse(nearest[0].dateTime) - Date.parse(trip.stop)) < Math.abs(Date.parse(nearest[1].dateTime) - Date.parse(trip.stop))) ? nearest[0] : null;
    const km = Number.isFinite(trip.distance) ? trip.distance : null;
    const liters = Number.isFinite(usage?.totalFuelUsed) ? usage.totalFuelUsed : null;
    const kwh = Number.isFinite(usage?.totalEnergyUsedKwh) ? usage.totalEnergyUsedKwh : null;
    if (usage) paired += 1;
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
      idlingLiters: Number.isFinite(usage?.idlingFuelUsed) ? usage.idlingFuelUsed : null,
      energyKwh: kwh,
      totalEnergyKwh: Number.isFinite(usage?.totalEnergyUsedKwh) ? usage.totalEnergyUsedKwh : null,
      sourceId: usage?.id || null
    });
  }
  const matched = rows.filter((r) => r.sourceId);
  const sum = (key) => matched.every((r) => r[key] !== null) ? matched.reduce((a, r) => a + r[key], 0) : null;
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

function apiGet(api, typeName, search) {
  return new Promise((resolve, reject) => api.call('Get', { typeName, search }, resolve, reject));
}

export async function loadFuelData(api, window) {
  if (!api?.multiCall) throw new Error('Sessão MyGeotab indisponível. Reabra o add-in.');
  const calls = [
    ['Get', { typeName: 'Trip', search: { fromDate: window.fromUtc, toDate: window.toUtc } }],
    ['Get', { typeName: 'FuelAndEnergyUsed', search: { fromDate: window.fromUtc, toDate: window.toUtc } }]
  ];
  const result = await new Promise((resolve, reject) => api.multiCall(calls, resolve, reject));
  if (!Array.isArray(result) || result.length !== 2 || result.some((part) => !Array.isArray(part))) {
    throw new Error('A API retornou resultado incompleto; os totais foram descartados.');
  }
  return aggregateFuelEfficiency(result[0], result[1]);
}
