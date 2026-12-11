export function sumAvailable(rows, field) {
  const values = rows.map((row) => row[field]).filter(Number.isFinite);
  return values.length ? values.reduce((total, value) => total + value, 0) : null;
}

export function parsePrice(input) {
  const value = input.trim();
  if (!value) return null;
  if (!/^\d+(?:[,.]\d{1,4})?$/.test(value)) return undefined;
  const price = Number(value.replace(',', '.'));
  return Number.isFinite(price) ? price : undefined;
}

export function estimatedCost(quantity, price) {
  if (quantity === null || price === null) return null;
  const total = quantity * price;
  return Number.isFinite(total) ? total : null;
}

function ratio(numerator, denominator, factor = 1) {
  return Number.isFinite(numerator) && denominator > 0 ? factor * numerator / denominator : null;
}

export function summarize(rows) {
  const fuelPairs = rows.filter((row) => Number.isFinite(row.km) && Number.isFinite(row.fuelLiters));
  const idlePairs = rows.filter((row) => Number.isFinite(row.idlingLiters) && Number.isFinite(row.fuelLiters));
  const electricPairs = rows.filter((row) => row.isBev && Number.isFinite(row.km) && Number.isFinite(row.energyKwh));
  const fuelKm = sumAvailable(fuelPairs, 'km');
  const pairedLiters = sumAvailable(fuelPairs, 'fuelLiters');
  return {
    count: rows.length,
    km: sumAvailable(rows, 'km'),
    fuelLiters: sumAvailable(rows, 'fuelLiters'),
    idlingLiters: sumAvailable(rows, 'idlingLiters'),
    energyKwh: sumAvailable(rows, 'energyKwh'),
    kmPerLiter: ratio(fuelKm, pairedLiters),
    litersPer100Km: ratio(pairedLiters, fuelKm, 100),
    idleShare: ratio(sumAvailable(idlePairs, 'idlingLiters'), sumAvailable(idlePairs, 'fuelLiters'), 100),
    kwhPer100Km: ratio(sumAvailable(electricPairs, 'energyKwh'), sumAvailable(electricPairs, 'km'), 100)
  };
}

export function groupRows(rows, keyOf, nameOf = keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const id = keyOf(row);
    if (!groups.has(id)) groups.set(id, { id, name: nameOf(row), rows: [] });
    groups.get(id).rows.push(row);
  }
  return [...groups.values()];
}

function periodStart(value, frequency) {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  if (frequency === 'week') date.setDate(date.getDate() - (date.getDay() + 6) % 7);
  if (frequency === 'month') date.setDate(1);
  return date;
}

export function seriesByPeriod(rows, frequency, from, toExclusive) {
  const buckets = new Map(groupRows(rows, (row) => +periodStart(row.stop, frequency)).map((group) => [group.id, group.rows]));
  const periods = [];
  for (const date = periodStart(from, frequency); date < toExclusive;) {
    const id = +date;
    periods.push({ id: String(id), date: new Date(id), ...summarize(buckets.get(id) || []) });
    if (frequency === 'month') date.setMonth(date.getMonth() + 1);
    else date.setDate(date.getDate() + (frequency === 'week' ? 7 : 1));
  }
  return periods;
}
