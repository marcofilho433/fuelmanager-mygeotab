import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, DateRange, Dropdown, GET_THIS_MONTH_OPTION, Tabs } from '@geotab/zenith';
import { loadEventSource, loadFuelData, localMonthWindow } from './data.js';
import { Panels, Prices, REPORT_TABS } from './panels.jsx';

const DATE_RANGE_OPTIONS = ['Today', 'Yesterday', 'ThisWeek', 'LastWeek', 'ThisMonth', 'LastMonth', 'LastThreeMonths', 'Custom'];
const periodLabel = (range) => `${range.from.toLocaleDateString('pt-BR')} – ${range.to.toLocaleDateString('pt-BR')}`;
const idOf = (value) => typeof value === 'string' ? value : value?.id;
const displayName = (person) => [person?.firstName, person?.lastName].filter(Boolean).join(' ').trim() || person?.name;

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
  const [charges, setCharges] = useState(null);
  const [purchases, setPurchases] = useState(null);
  const [devices, setDevices] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [groups, setGroups] = useState([]);
  const [groupIds, setGroupIds] = useState([]);
  const [deviceIds, setDeviceIds] = useState([]);
  const [driverIds, setDriverIds] = useState([]);
  const [expandedVehicleIds, setExpandedVehicleIds] = useState([]);
  const [tab, setTab] = useState(REPORT_TABS[0].id);
  const [prices, setPrices] = useState({ fuel: null, energy: null });
  const [frequency, setFrequency] = useState('day');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [errorDismissed, setErrorDismissed] = useState(false);
  const request = useRef(0);
  const currentWindow = useRef(initialWindow);

  const reload = async (nextApi = api, nextState = addinState, nextWindow = window) => {
    const requestId = ++request.current;
    setApi(nextApi);
    setAddinState(nextState);
    setLoading(true);
    setError(null);
    setErrorDismissed(false);
    setData(null);
    setCharges(null);
    setPurchases(null);
    const loadSource = async (type, dateField, setter) => {
      const result = await loadEventSource(nextApi, nextWindow, type, dateField);
      if (request.current === requestId) setter(result);
    };
    const sources = [
      loadSource('ChargeEvent', 'startTime', setCharges),
      loadSource('FuelTransaction', 'dateTime', setPurchases)
    ];
    const getCatalog = (typeName, search) => new Promise((resolve, reject) =>
      nextApi.call('Get', { typeName, search }, resolve, reject)
    ).then((result) => {
      if (!Array.isArray(result)) throw new Error(`Resposta inválida do cadastro ${typeName}.`);
      return result;
    });
    try {
      const [result, deviceList, driverList, groupList] = await Promise.allSettled([
        loadFuelData(nextApi, nextWindow),
        getCatalog('Device', {}),
        getCatalog('User', { isDriver: true }),
        getCatalog('Group', {})
      ]);
      if (request.current !== requestId) return;
      if (result.status === 'fulfilled') setData(result.value);
      if (deviceList.status === 'fulfilled') setDevices(deviceList.value);
      if (driverList.status === 'fulfilled') setDrivers(driverList.value);
      if (groupList.status === 'fulfilled') setGroups(groupList.value);
      const failures = [[result, 'Viagens e medições'], [deviceList, 'Veículos'], [driverList, 'Motoristas'], [groupList, 'Grupos']]
        .filter(([response]) => response.status === 'rejected')
        .map(([response, source]) => `${source}: ${response.reason?.message || 'Consulta indisponível.'}`);
      setError(failures.length ? failures.join(' ') : null);
      if (deviceList.status === 'rejected') setDevices([]);
      if (driverList.status === 'rejected') setDrivers([]);
      if (groupList.status === 'rejected') setGroups([]);
    } finally {
      await Promise.all(sources);
      if (request.current === requestId) setLoading(false);
    }
  };

  useEffect(() => {
    register((nextApi, nextState, blurred) => {
      if (!blurred) reload(nextApi, nextState, currentWindow.current);
    });
    reload();
  }, []);

  const deviceById = useMemo(() => new Map(devices.map((device) => [device.id, device])), [devices]);
  const deviceNames = useMemo(() => new Map(devices.map((device) => [device.id, device.name])), [devices]);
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
      isBev: (device?.groups || []).some((group) => idOf(group) === 'GroupBatteryElectricVehicleId'),
      deviceName: device?.name || (row.deviceName && row.deviceName !== row.deviceId ? row.deviceName : 'Ativo sem nome cadastrado'),
      driverName: name || (row.driverName && row.driverName !== row.driverId ? row.driverName : 'Motorista não identificado')
    };
  }), [data, deviceById, driverById]);
  const filtered = useMemo(() => rows.filter((row) =>
    (!groupDeviceIds || groupDeviceIds.has(row.deviceId)) &&
    (!deviceIds.length || deviceIds.includes(row.deviceId)) &&
    (!driverIds.length || driverIds.includes(row.driverId))
  ), [rows, groupDeviceIds, deviceIds, driverIds]);
  const filterSource = (source, byDriver) => source && {
    ...source,
    records: source.records.filter((row) => {
      const deviceId = idOf(row.device);
      return (!groupDeviceIds || groupDeviceIds.has(deviceId)) &&
        (!deviceIds.length || deviceIds.includes(deviceId)) &&
        (!byDriver || !driverIds.length || driverIds.includes(idOf(row.driver)));
    })
  };

  const handleDateRangeChange = (nextRange) => {
    if (!nextRange?.from || !nextRange?.to || nextRange.from > nextRange.to) {
      setError('Selecione um período válido.');
      return;
    }
    setDateRange(nextRange);
    const nextWindow = dateRangeWindow(nextRange);
    currentWindow.current = nextWindow;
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
    <Prices onApply={setPrices} />
    <Tabs tabs={REPORT_TABS} activeTabId={tab} onTabChange={setTab} />
    {error && !errorDismissed && <div className="fuelmanager-status"><Alert id="fuelmanager-error" header="Falha ao carregar" text={error} type="error" isOpen onClose={() => setErrorDismissed(true)} buttons={{ primary: { text: 'Fechar', onClick: () => setErrorDismissed(true) } }} /></div>}
    {loading && <p className="fuelmanager-loading" role="status" aria-live="polite">Carregando dados do período…</p>}
    <Panels tab={tab} rows={filtered} tripsAvailable={Boolean(data)} loading={loading} error={error}
      charges={filterSource(charges, false)} purchases={filterSource(purchases, true)}
      prices={prices} window={window} frequency={frequency} onFrequency={setFrequency} deviceNames={deviceNames}
      expandedRows={expandedVehicleIds} onExpand={(id, open) => setExpandedVehicleIds((current) =>
        open ? [...new Set([...current, id])] : current.filter((item) => item !== id)
      )} />
  </main>;
}
