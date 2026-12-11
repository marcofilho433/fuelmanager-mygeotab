import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, DateRange, Dropdown, GET_THIS_MONTH_OPTION, IconBatteryFull, IconEngine, IconFuelGas, IconGraphChart, IconRoute, IconRuler, SummaryTile, SummaryTileBar, Table } from '@geotab/zenith';
import { loadFuelData, localMonthWindow } from './data.js';

const DATE_RANGE_OPTIONS = ['Today', 'Yesterday', 'ThisWeek', 'LastWeek', 'ThisMonth', 'LastMonth', 'LastThreeMonths', 'Custom'];
const fmt = (value, digits = 1) => value === null || value === undefined ? 'Sem dados' : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: digits }).format(value);
const periodLabel = (range) => `${range.from.toLocaleDateString('pt-BR')} – ${range.to.toLocaleDateString('pt-BR')}`;
const idOf = (value) => typeof value === 'string' ? value : value?.id;
const displayName = (person) => [person?.firstName, person?.lastName].filter(Boolean).join(' ').trim() || person?.name;

function MetricValue({ icon: Icon, value, unit }) {
  return <span className="fuelmanager-kpi-value"><Icon className="fuelmanager-kpi-icon" size="large" /><span>{value} {unit}</span></span>;
}

function createGroupItems(groups) {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const children = new Map();
  const parentIds = new Set();
  const addChild = (parentId, childId) => {
    if (!byId.has(parentId) || !byId.has(childId) || parentId === childId) return;
    const list = children.get(parentId) || [];
    if (!list.includes(childId)) list.push(childId);
    children.set(parentId, list);
    parentIds.add(childId);
  };

  groups.forEach((group) => {
    const parentId = idOf(group.parent) || idOf(group.parentGroup);
    if (parentId) addChild(parentId, group.id);
    (group.children || []).forEach((child) => addChild(group.id, idOf(child)));
  });

  const toItem = (groupId, ancestors = new Set()) => {
    const group = byId.get(groupId);
    if (!group || ancestors.has(groupId)) return null;
    const nextAncestors = new Set(ancestors).add(groupId);
    const nested = (children.get(groupId) || []).map((childId) => toItem(childId, nextAncestors)).filter(Boolean);
    return { id: group.id, name: group.name || 'Grupo sem nome', ...(nested.length ? { children: nested } : {}) };
  };

  const roots = groups.filter((group) => !parentIds.has(group.id)).map((group) => toItem(group.id)).filter(Boolean);
  return roots.length ? roots : groups.map((group) => ({ id: group.id, name: group.name || 'Grupo sem nome' }));
}

function getDescendantGroupIds(groupIds, groups) {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const children = new Map();
  const addChild = (parentId, childId) => {
    if (!byId.has(parentId) || !byId.has(childId) || parentId === childId) return;
    const list = children.get(parentId) || [];
    if (!list.includes(childId)) list.push(childId);
    children.set(parentId, list);
  };
  groups.forEach((group) => {
    const parentId = idOf(group.parent) || idOf(group.parentGroup);
    if (parentId) addChild(parentId, group.id);
    (group.children || []).forEach((child) => addChild(group.id, idOf(child)));
  });
  const result = new Set();
  const addTree = (id) => {
    if (result.has(id)) return;
    result.add(id);
    (children.get(id) || []).forEach(addTree);
  };
  groupIds.forEach(addTree);
  return result;
}

function dateRangeWindow(range) {
  const from = new Date(range.from.getFullYear(), range.from.getMonth(), range.from.getDate());
  const end = new Date(range.to.getFullYear(), range.to.getMonth(), range.to.getDate() + 1);
  return { from, toExclusive: end, fromUtc: from.toISOString(), toUtc: end.toISOString() };
}

export function App({ api: initialApi, state: initialState, register }) {
  const initialWindow = localMonthWindow();
  const initialOption = GET_THIS_MONTH_OPTION();
  const initialRange = { label: initialOption.label, ...initialOption.getRange() };
  const [api, setApi] = useState(initialApi);
  const [addinState, setAddinState] = useState(initialState);
  const [window, setWindow] = useState(initialWindow);
  const [dateRange, setDateRange] = useState(initialRange);
  const [data, setData] = useState(null);
  const [devices, setDevices] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [groupIds, setGroupIds] = useState([]);
  const [deviceIds, setDeviceIds] = useState([]);
  const [driverIds, setDriverIds] = useState([]);
  const [expandedVehicleIds, setExpandedVehicleIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const reload = async (nextApi = api, nextState = addinState, nextWindow = window) => {
    setApi(nextApi);
    setAddinState(nextState);
    setLoading(true);
    setError(null);
    try {
      const [result, deviceList, driverList, groupList] = await Promise.all([
        loadFuelData(nextApi, nextWindow),
        new Promise((resolve, reject) => nextApi.call('Get', { typeName: 'Device', search: {} }, resolve, reject)),
        new Promise((resolve, reject) => nextApi.call('Get', { typeName: 'User', search: { isDriver: true } }, resolve, reject)),
        new Promise((resolve, reject) => nextApi.call('Get', { typeName: 'Group', search: {} }, resolve, reject))
      ]);
      setData(result);
      setDevices(deviceList || []);
      setDrivers(driverList || []);
      setGroups(groupList || []);
    } catch (e) {
      setData(null);
      setError(e?.message || 'Não foi possível carregar os dados reais do MyGeotab.');
    } finally { setLoading(false); }
  };

  useEffect(() => { register((nextApi, nextState, blurred) => { if (blurred) return; reload(nextApi, nextState); }); reload(); }, []);

  const deviceById = useMemo(() => new Map(devices.map((device) => [device.id, device])), [devices]);
  const driverById = useMemo(() => new Map(drivers.map((driver) => [driver.id, driver])), [drivers]);
  const groupItems = useMemo(() => createGroupItems(groups), [groups]);
  const expandedGroupIds = useMemo(() => getDescendantGroupIds(groupIds, groups), [groupIds, groups]);
  const groupDeviceIds = useMemo(() => {
    if (!groupIds.length) return null;
    return new Set(devices.filter((device) => (device.groups || []).some((group) => expandedGroupIds.has(idOf(group)))).map((device) => device.id));
  }, [devices, expandedGroupIds, groupIds.length]);
  const rows = useMemo(() => (data?.rows || []).map((row) => {
    const device = deviceById.get(row.deviceId);
    const driver = driverById.get(row.driverId);
    const name = displayName(driver);
    return {
      ...row,
      deviceName: device?.name || (row.deviceName && row.deviceName !== row.deviceId ? row.deviceName : 'Ativo sem nome cadastrado'),
      driverName: name || (row.driverName && row.driverName !== row.driverId ? row.driverName : 'Motorista não identificado')
    };
  }), [data, deviceById, driverById]);
  const filtered = useMemo(() => rows.filter((row) =>
    (!groupDeviceIds || groupDeviceIds.has(row.deviceId)) &&
    (!deviceIds.length || deviceIds.includes(row.deviceId)) &&
    (!driverIds.length || driverIds.includes(row.driverId))
  ), [rows, groupDeviceIds, deviceIds, driverIds]);
  const matched = filtered.filter((row) => row.sourceId);
  const measuredDistanceRows = matched.filter((row) => row.km !== null);
  const fuelRows = filtered.filter((row) => row.fuelLiters !== null);
  const fuelDistanceKm = fuelRows.filter((row) => row.km !== null).reduce((total, row) => total + row.km, 0);
  const distanceKm = measuredDistanceRows.length ? measuredDistanceRows.reduce((total, row) => total + row.km, 0) : null;
  const fuelLiters = fuelRows.length ? fuelRows.reduce((total, row) => total + row.fuelLiters, 0) : null;
  const measuredTotal = (key) => {
    const values = matched.filter((row) => Number.isFinite(row[key]));
    return values.length ? values.reduce((total, row) => total + row[key], 0) : null;
  };
  const kmPerLiter = fuelDistanceKm > 0 && fuelLiters > 0 ? fuelDistanceKm / fuelLiters : null;
  const litersPer100Km = fuelDistanceKm > 0 && fuelLiters !== null ? 100 * fuelLiters / fuelDistanceKm : null;
  const coverage = filtered.length ? matched.length / filtered.length : null;
  const coverageText = coverage === null ? 'Sem viagens no período' : `${matched.length} de ${filtered.length} viagens conciliadas (${fmt(coverage * 100, 1)}%)`;
  const vehicleRows = useMemo(() => {
    const grouped = new Map();
    filtered.forEach((row) => {
      const key = row.deviceId || row.deviceName;
      const group = grouped.get(key) || { id: `vehicle:${key}`, deviceId: row.deviceId, deviceName: row.deviceName, trips: [] };
      group.trips.push(row);
      grouped.set(key, group);
    });
    const sumAvailable = (trips, field) => {
      const values = trips.map((trip) => trip[field]).filter(Number.isFinite);
      return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
    };
    return [...grouped.values()].map((group) => ({
      id: group.id,
      kind: 'vehicle',
      deviceName: group.deviceName,
      driverName: 'Resumo do veículo',
      km: sumAvailable(group.trips, 'km'),
      fuelLiters: sumAvailable(group.trips, 'fuelLiters'),
      energyKwh: sumAvailable(group.trips, 'energyKwh'),
      stop: `${group.trips.length} ${group.trips.length === 1 ? 'viagem' : 'viagens'}`,
      children: group.trips.map((trip) => ({ ...trip, kind: 'trip' }))
    }));
  }, [filtered]);
  const columns = [
    { id: 'vehicle', title: 'Ativo', render: (row) => row.deviceName },
    { id: 'driver', title: 'Motorista / resumo', render: (row) => row.driverName },
    { id: 'distance', title: 'Distância (km)', render: (row) => fmt(row.km, 2) },
    { id: 'fuel', title: 'Combustível estimado (L)', render: (row) => fmt(row.fuelLiters, 2) },
    { id: 'electricity', title: 'Energia em condução (kWh)', render: (row) => fmt(row.energyKwh, 2) },
    { id: 'date', title: 'Fim da viagem / total', render: (row) => row.kind === 'vehicle' ? row.stop : row.stop ? new Date(row.stop).toLocaleString('pt-BR') : 'Sem dados' }
  ];

  const handleDateRangeChange = (nextRange) => {
    if (!nextRange?.from || !nextRange?.to || nextRange.from > nextRange.to) {
      setError('Selecione um período válido.');
      return;
    }
    setDateRange(nextRange);
    const nextWindow = dateRangeWindow(nextRange);
    setWindow(nextWindow);
    reload(api, addinState, nextWindow);
  };

  const dropdownProps = { hasApplyButton: true, searchField: true, selectAllButton: true, showCounterPill: true, showSelection: false, errorHandler: () => {} };

  return <main className="fuelmanager-app">
    <header className="fuelmanager-header">
      <div><h1>Combustível e energia</h1><p className="fuelmanager-period">Período: {periodLabel(dateRange)} <span aria-hidden="true">·</span> Fonte: viagens e medições do MyGeotab</p></div>
      <Button onClick={() => reload()} disabled={loading}>Atualizar</Button>
    </header>
    <section className="fuelmanager-filters" aria-label="Filtros do relatório">
      <div className="fuelmanager-filter fuelmanager-date-range"><DateRange id="fuelmanager-date-range" name="periodo" value={dateRange} defaultValue={initialRange} options={DATE_RANGE_OPTIONS} hasApplyButton onChange={handleDateRangeChange} /></div>
      <div className="fuelmanager-filter"><Dropdown {...dropdownProps} id="fuelmanager-groups" name="grupos" filterName="Grupos" placeholder="Todos os grupos" triggerAriaLabel="Filtrar por grupos" dialogAriaLabel="Selecionar grupos" dataItems={groupItems} value={groupIds} onChange={(selection) => setGroupIds(selection.map((item) => item.id))} isLoading={loading} /></div>
      <div className="fuelmanager-filter"><Dropdown {...dropdownProps} id="fuelmanager-devices" name="veiculos" filterName="Veículos" placeholder="Todos os veículos" triggerAriaLabel="Filtrar por veículos" dialogAriaLabel="Selecionar veículos" dataItems={devices.map((device) => ({ id: device.id, name: device.name || 'Ativo sem nome cadastrado' }))} value={deviceIds} onChange={(selection) => setDeviceIds(selection.map((item) => item.id))} isLoading={loading} /></div>
      <div className="fuelmanager-filter"><Dropdown {...dropdownProps} id="fuelmanager-drivers" name="motoristas" filterName="Motoristas" placeholder="Todos os motoristas" triggerAriaLabel="Filtrar por motoristas" dialogAriaLabel="Selecionar motoristas" dataItems={drivers.map((driver) => ({ id: driver.id, name: displayName(driver) || 'Motorista sem nome cadastrado' }))} value={driverIds} onChange={(selection) => setDriverIds(selection.map((item) => item.id))} isLoading={loading} /></div>
    </section>
    {error && <div className="fuelmanager-status"><Alert id="fuelmanager-error" header="Falha ao carregar" text={error} type="error" isOpen onClose={() => setError(null)} buttons={{ primary: { text: 'Fechar', onClick: () => setError(null) } }} /></div>}
    {loading && <p className="fuelmanager-loading" role="status" aria-live="polite">Carregando dados do período…</p>}
    {data && <>
      <p className="fuelmanager-coverage" role="status">Cobertura de consumo: <strong>{coverageText}</strong>. As viagens sem conciliação não entram nos indicadores de eficiência.</p>
      <SummaryTileBar className="fuelmanager-kpis" aria-label="Indicadores de consumo e energia">
        <SummaryTile title="Distância conciliada" isLoading={loading}><MetricValue icon={IconRoute} value={fmt(distanceKm, 1)} unit="km" /></SummaryTile>
        <SummaryTile title="Combustível estimado" isLoading={loading}><MetricValue icon={IconFuelGas} value={fmt(fuelLiters, 1)} unit="L" /></SummaryTile>
        <SummaryTile title="Eficiência estimada" isLoading={loading}><MetricValue icon={IconGraphChart} value={fmt(kmPerLiter, 2)} unit="km/L" /></SummaryTile>
        <SummaryTile title="Consumo específico estimado" isLoading={loading}><MetricValue icon={IconRuler} value={fmt(litersPer100Km, 2)} unit="L/100 km" /></SummaryTile>
        <SummaryTile title="Combustível em marcha lenta" isLoading={loading}><MetricValue icon={IconEngine} value={fmt(measuredTotal('idlingLiters'), 1)} unit="L" /></SummaryTile>
        <SummaryTile title="Energia usada em condução" isLoading={loading}><MetricValue icon={IconBatteryFull} value={fmt(measuredTotal('energyKwh'), 1)} unit="kWh" /></SummaryTile>
      </SummaryTileBar>
      <Card className="fuelmanager-quality" title="Qualidade dos dados" size="M" fullWidth autoHeight scrollableContent={false}><Card.Content>{coverageText}. Litros estimados pela variação do nível percentual e pela capacidade do tanque informada para cada modelo; nível estável ou leitura distante da viagem não é tratado como consumo zero. Energia em recargas não é inferida do consumo em condução. A equivalência km/L-e permanece indisponível enquanto o fator de conversão da fonte não for confirmado.</Card.Content></Card>
      <section className="fuelmanager-table-section" aria-labelledby="fuelmanager-trips-title"><div className="fuelmanager-section-heading"><h2 id="fuelmanager-trips-title">Desempenho por veículo e viagem</h2><span>{vehicleRows.length} {vehicleRows.length === 1 ? 'veículo' : 'veículos'} · {filtered.length} {filtered.length === 1 ? 'viagem' : 'viagens'}</span></div><Table isLoading={loading} columns={columns.map(({ id, title, render }) => ({ id, title, columnComponent: { render: (entity) => render(entity) } }))} entities={vehicleRows} expandedRows={expandedVehicleIds} onExpand={(id, isExpanded) => setExpandedVehicleIds((current) => isExpanded ? [...new Set([...current, id])] : current.filter((expandedId) => expandedId !== id))}>{filtered.length === 0 && !loading && <Table.Empty description="Nenhuma viagem real encontrada para os filtros e o período selecionados." />}</Table></section>
    </>}
  </main>;
}
