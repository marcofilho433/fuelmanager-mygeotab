import React, { useEffect, useState } from 'react';
import {
  Button, Card, Chart, IconBatteryFull, IconEngine, IconFuelGas, IconGraphChart, IconRoute, IconRuler,
  Select, SummaryTile, SummaryTileBar, Table, TextInput
} from '@geotab/zenith';
import { estimatedCost, groupRows, parsePrice, seriesByPeriod, sumAvailable, summarize } from './report.js';

export const REPORT_TABS = [
  { id: 'fm-consumo', name: 'Consumo e eficiência' },
  { id: 'fm-marcha-lenta', name: 'Marcha lenta' },
  { id: 'fm-eletrificacao', name: 'Eletrificação' },
  { id: 'fm-operacao', name: 'Desempenho operacional' },
  { id: 'fm-qualidade', name: 'Qualidade dos dados' }
];

const PRICE_FIELDS = [
  { id: 'energy', label: 'Tarifa de energia (R$/kWh)' },
  { id: 'fuel', label: 'Preço do combustível (R$/L)' }
];
const EMPTY_PRICES = { energy: '', fuel: '' };
const fmt = (value) => Number.isFinite(value)
  ? new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value)
  : 'Sem dados';
const money = (value, currency = 'BRL') => Number.isFinite(value) && /^[A-Z]{3}$/.test(currency)
  ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(value)
  : 'Sem dados';
const date = (value) => new Date(value).toLocaleString('pt-BR');
const duration = (seconds) => {
  if (!Number.isFinite(seconds)) return 'Sem dados';
  const rounded = Math.round(seconds);
  return `${Math.floor(rounded / 3600)} h ${Math.floor(rounded / 60) % 60} min ${rounded % 60} s`;
};

function readPrices(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return Object.fromEntries(PRICE_FIELDS.map(({ id }) => {
      const value = saved?.[id];
      return [id, typeof value === 'string' && parsePrice(value) !== undefined ? value : ''];
    }));
  } catch {
    return EMPTY_PRICES;
  }
}

export function Prices({ onApply }) {
  const key = `fuelmanager:prices:${location.pathname.split('/').filter(Boolean)[0]?.toLowerCase() || 'local'}`;
  const [draft, setDraft] = useState(() => readPrices(key));
  const [errors, setErrors] = useState({});
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    const saved = readPrices(key);
    onApply({ energy: parsePrice(saved.energy), fuel: parsePrice(saved.fuel) });
  }, [key, onApply]);

  function apply(event) {
    event.preventDefault();
    const values = { energy: parsePrice(draft.energy), fuel: parsePrice(draft.fuel) };
    const invalid = PRICE_FIELDS.filter(({ id }) => values[id] === undefined);
    setErrors(Object.fromEntries(invalid.map(({ id }) => [id, 'Informe um valor a partir de zero, com até quatro casas decimais.'])));
    if (invalid.length) return;
    onApply(values);
    try {
      localStorage.setItem(key, JSON.stringify(draft));
      setFeedback('Preços aplicados e salvos neste navegador.');
    } catch {
      setFeedback('Preços aplicados nesta sessão. O navegador bloqueou o armazenamento.');
    }
  }

  return <form onSubmit={apply} aria-label="Preços para estimativas" className="fuelmanager-prices">
    <div className="fuelmanager-price-fields">
      {PRICE_FIELDS.map(({ id, label }) => <TextInput key={id} id={`fm-price-${id}`}
        name={id} label={label} labelAlign="top" value={draft[id]} error={errors[id]}
        onChange={(event) => {
          setDraft({ ...draft, [id]: event.target.value });
          setErrors({ ...errors, [id]: undefined });
          setFeedback('');
        }} />)}
      <Button htmlType="submit">Aplicar preços</Button>
    </div>
    {feedback && <p role="status" className="fuelmanager-note">{feedback}</p>}
  </form>;
}

function Metrics({ items }) {
  return <SummaryTileBar className="fuelmanager-kpis">
    {items.map(([title, value, unit, Icon]) => <SummaryTile key={title} title={title}>
      <span className="fuelmanager-kpi-value">
        <Icon className="fuelmanager-kpi-icon" size="large" />
        <span>{value}{unit && value !== 'Sem dados' ? ` ${unit}` : ''}</span>
      </span>
    </SummaryTile>)}
  </SummaryTileBar>;
}

function ReportTable({ rows, columns, empty = 'Nenhum registro para os filtros selecionados.', ...props }) {
  return <Table {...props} entities={rows} columns={columns.map(([id, title, render]) => ({
    id, title, meta: { multilineHeader: true }, columnComponent: { render }
  }))}>{rows.length === 0 && <Table.Empty description={empty} />}</Table>;
}

function Block({ title, children }) {
  return <section className="fuelmanager-table-section">
    <div className="fuelmanager-section-heading"><h2>{title}</h2></div>
    {children}
  </section>;
}

const note = (body) => <p className="fuelmanager-note">{body}</p>;
const measured = (rows, field) => rows.filter((row) => Number.isFinite(row[field])).length;
const coverage = (rows, field) => `${measured(rows, field)} de ${rows.length}`;

function sourceMessage(source, empty) {
  if (!source) return 'Carregando…';
  if (source.status === 'error') return `Falha na consulta. ${source.message}`;
  if (source.status === 'partial') return 'Resultado parcial. A consulta atingiu o limite da API. Reduza o período.';
  if (!source.records.length) return empty;
  return null;
}

function Purchases({ source }) {
  const rows = source?.records || [];
  const currencies = groupRows(rows, (row) => row.currencyCode || 'Moeda não informada').map((group) => ({
    id: group.id, count: group.rows.length, volume: sumAvailable(group.rows, 'volume'),
    value: sumAvailable(group.rows, 'cost'), priced: measured(group.rows, 'cost')
  }));
  const message = sourceMessage(source, 'Nenhuma compra registrada para os filtros selecionados.');
  return <Block title="Compras de combustível registradas">
    {note('Fonte: transações de combustível do MyGeotab. Quando há filtro de motorista, só entram transações vinculadas ao motorista selecionado.')}
    {message && note(message)}
    {currencies.length > 0 && <ReportTable rows={currencies} columns={[
      ['currency', 'Moeda', (row) => row.id],
      ['count', 'Transações', (row) => row.count],
      ['volume', 'Volume (L)', (row) => fmt(row.volume)],
      ['cost', 'Gasto registrado', (row) => money(row.value, row.id)],
      ['priced', 'Com valor registrado', (row) => `${row.priced} de ${row.count}`]
    ]} />}
  </Block>;
}

function Charging({ source, rows, totals, prices, tripsAvailable, deviceNames }) {
  const events = source?.records || [];
  const energy = sumAvailable(events, 'energyConsumedKwh');
  const message = sourceMessage(source, 'Nenhuma sessão de recarga para os filtros selecionados.');
  const count = source?.status === 'ready' || source?.status === 'partial' ? events.length : null;
  return <>
    {tripsAvailable && <Metrics items={[
      ['Energia em condução', fmt(totals.energyKwh), 'kWh', IconBatteryFull],
      ['Consumo em veículos 100% elétricos', fmt(totals.kwhPer100Km), 'kWh/100 km', IconRuler]
    ]} />}
    {tripsAvailable && note(`Energia em condução disponível em ${coverage(rows, 'energyKwh')} viagens. O índice em kWh/100 km usa viagens com energia e distância de veículos classificados como elétricos a bateria no MyGeotab.`)}
    <Block title="Recargas">
      {note('Fonte: eventos de recarga do MyGeotab. O filtro de motorista não se aplica a recargas.')}
      {message && note(message)}
      <Metrics items={[
        ['Energia recebida na recarga', fmt(energy), 'kWh', IconBatteryFull],
        ['Sessões de recarga', fmt(count), '', IconRoute],
        ['Custo estimado de recarga', money(estimatedCost(energy, prices.energy)), '', IconGraphChart]
      ]} />
      {events.length > 0 && <>
        {note(`Energia disponível em ${coverage(events, 'energyConsumedKwh')} sessões. O custo usa a soma da energia disponível.`)}
        <ReportTable rows={events} columns={[
          ['asset', 'Ativo', (row) => deviceNames.get(typeof row.device === 'string' ? row.device : row.device?.id) || 'Ativo sem nome cadastrado'],
          ['start', 'Início', (row) => date(row.startTime)],
          ['energy', 'Energia (kWh)', (row) => fmt(row.energyConsumedKwh)],
          ['origin', 'Medição da Geotab', (row) => row.chargeIsEstimated === true ? 'Estimada' : row.chargeIsEstimated === false ? 'Medida' : 'Sem classificação']
        ]} />
      </>}
    </Block>
  </>;
}

const OPERATING_COLUMNS = [
  ['count', 'Viagens', (row) => row.count],
  ['distance', 'Distância (km)', (row) => fmt(row.km)],
  ['fuel', 'Combustível (L)', (row) => fmt(row.fuelLiters)],
  ['efficiency', 'Eficiência (km/L)', (row) => fmt(row.kmPerLiter)],
  ['energy', 'Energia em condução (kWh)', (row) => fmt(row.energyKwh)]
];
const FREQUENCIES = [
  { id: 'day', title: 'Diário', children: 'Diário' },
  { id: 'week', title: 'Semanal', children: 'Semanal' },
  { id: 'month', title: 'Mensal', children: 'Mensal' }
];

function Operations({ rows, window, frequency, onFrequency, expandedRows, onExpand }) {
  const periods = seriesByPeriod(rows, frequency, window.from, window.toExclusive);
  const vehicles = groupRows(rows, (row) => row.deviceId || row.deviceName, (row) => row.deviceName)
    .map((group) => ({
      id: `vehicle:${group.id}`, deviceName: group.name, driverName: 'Resumo do veículo',
      ...summarize(group.rows), children: group.rows
    }));
  const drivers = groupRows(rows, (row) => row.driverId || 'unknown', (row) => row.driverName)
    .map((group) => ({ id: group.id, name: group.name, ...summarize(group.rows) }))
    .sort((a, b) => (b.km ?? -1) - (a.km ?? -1));

  return <>
    <Block title="Desempenho por veículo e viagem">
      {note(`${vehicles.length} veículos · ${rows.length} viagens. Use a seta ao lado do ativo para abrir as viagens.`)}
      <ReportTable rows={vehicles} expandedRows={expandedRows} onExpand={onExpand} columns={[
        ['vehicle', 'Ativo', (row) => row.deviceName],
        ['driver', 'Motorista / resumo', (row) => row.driverName],
        ['distance', 'Distância (km)', (row) => fmt(row.km)],
        ['fuel', 'Combustível (L)', (row) => fmt(row.fuelLiters)],
        ['energy', 'Energia em condução (kWh)', (row) => fmt(row.energyKwh)],
        ['stop', 'Fim da viagem / total', (row) => row.children ? `${row.count} ${row.count === 1 ? 'viagem' : 'viagens'}` : date(row.stop)]
      ]} />
    </Block>
    <Block title="Evolução no período">
      <Select id="fm-frequency" title="Subperíodo" label="Subperíodo" items={FREQUENCIES}
        value={frequency} forceSelection onChange={onFrequency} />
      {note('Fonte: viagens e medições do MyGeotab. A semana começa na segunda-feira. Os totais respeitam as datas selecionadas.')}
      {periods.some((row) => row.kmPerLiter !== null) && <div className="fuelmanager-chart">
        <Chart type="line" data={{ datasets: [{
          label: 'Eficiência (km/L)', data: periods.map((row) => ({ x: row.date, y: row.kmPerLiter })),
          spanGaps: false
        }] }} />
      </div>}
      <ReportTable rows={periods.filter((row) => row.count > 0)} columns={[
        ['period', 'Início do subperíodo', (row) => row.date.toLocaleDateString('pt-BR')],
        ...OPERATING_COLUMNS
      ]} />
    </Block>
    <Block title="Desempenho por motorista">
      <ReportTable rows={drivers} columns={[
        ['driver', 'Motorista', (row) => row.name], ...OPERATING_COLUMNS
      ]} />
    </Block>
  </>;
}

function Quality({ rows, tripsAvailable, charges, purchases, error }) {
  const estimates = rows.filter((row) => row.fuelIsEstimated);
  const without = rows.filter((row) => ['fuelLiters', 'energyKwh', 'idlingLiters'].every((field) => !Number.isFinite(row[field])));
  const sources = [
    ['Recargas', charges, 'Nenhuma recarga encontrada.'],
    ['Compras registradas', purchases, 'Nenhuma compra encontrada.']
  ];
  return <Card className="fuelmanager-quality" title="Cobertura das medições" size="M" fullWidth autoHeight scrollableContent={false}>
    <Card.Content>
      {tripsAvailable && <ul>
        <li>Combustível: {coverage(rows, 'fuelLiters')} viagens.</li>
        <li>Duração da marcha lenta ao fim da viagem: {coverage(rows, 'idlingSeconds')} viagens.</li>
        <li>Combustível em marcha lenta: {coverage(rows, 'idlingLiters')} viagens.</li>
        <li>Energia em condução: {coverage(rows, 'energyKwh')} viagens.</li>
        <li>Viagens sem medição de combustível, marcha lenta ou energia: {without.length} de {rows.length}.</li>
        <li>Litros estimados pelo nível do tanque: {fmt(sumAvailable(estimates, 'fuelLiters'))} em {estimates.length} viagens.</li>
      </ul>}
      {error && note(error)}
      {sources.map(([name, source, empty]) => <p key={name}>{name} · {sourceMessage(source, empty) || `${source.records.length} registros.`}</p>)}
      {charges?.records.length > 0 && note(
        `${charges.records.filter((row) => row.chargeIsEstimated === true).length} de ${charges.records.length} recargas marcadas como estimadas pela Geotab.`
      )}
      {note('A equivalência em km/L-e depende da validação do fator de conversão.')}
    </Card.Content>
  </Card>;
}

export function Panels(props) {
  const { tab, rows, prices, purchases, tripsAvailable, loading } = props;
  const totals = summarize(rows);
  return REPORT_TABS.map(({ id }) => <section key={id} id={`panel-${id}`} role="tabpanel"
    aria-labelledby={id} hidden={id !== tab} tabIndex={0} className="fuelmanager-panel">
    {id === tab && <>
      {id === 'fm-consumo' && <>
        {tripsAvailable && <>
          <Metrics items={[
            ['Combustível consumido', fmt(totals.fuelLiters), 'L', IconFuelGas],
            ['Distância com dados de combustível', fmt(sumAvailable(rows.filter((row) => Number.isFinite(row.fuelLiters)), 'km')), 'km', IconRoute],
            ['Eficiência', fmt(totals.kmPerLiter), 'km/L', IconGraphChart],
            ['Consumo específico', fmt(totals.litersPer100Km), 'L/100 km', IconRuler],
            ['Custo estimado de combustível', money(estimatedCost(totals.fuelLiters, prices.fuel)), '', IconFuelGas]
          ]} />
          {note(`Combustível disponível em ${coverage(rows, 'fuelLiters')} viagens. O total e o custo usam os litros disponíveis, incluindo estimativas pelo nível do tanque.`)}
        </>}
        <Purchases source={purchases} />
      </>}
      {id === 'fm-marcha-lenta' && tripsAvailable && <>
        <Metrics items={[
          ['Combustível em marcha lenta', fmt(totals.idlingLiters), 'L', IconEngine],
          ['Marcha lenta ao fim das viagens', duration(sumAvailable(rows, 'idlingSeconds')), '', IconRoute],
          ['Participação no consumo', fmt(totals.idleShare), '%', IconGraphChart],
          ['Custo estimado de marcha lenta', money(estimatedCost(totals.idlingLiters, prices.fuel)), '', IconFuelGas]
        ]} />
        {note(`O MyGeotab informou a duração em ${coverage(rows, 'idlingSeconds')} viagens e os litros em ${coverage(rows, 'idlingLiters')}. A participação usa viagens com medição de litros em marcha lenta e no total. O custo já compõe o custo total de combustível.`)}
      </>}
      {id === 'fm-eletrificacao' && <Charging {...props} totals={totals} />}
      {id === 'fm-operacao' && tripsAvailable && <Operations {...props} />}
      {id === 'fm-qualidade' && <Quality {...props} />}
      {!tripsAvailable && !loading && ['fm-consumo', 'fm-marcha-lenta', 'fm-eletrificacao', 'fm-operacao'].includes(id) &&
        note('Viagens e medições indisponíveis. Consulte a aba Qualidade dos dados.')}
    </>}
  </section>);
}
