# Gestão de combustível e energia

Add-in de leitura para MyGeotab. Integra a API pela sessão autenticada fornecida pelo host. Requer uma URL HTTPS hospedada para registro no banco; não inserir `index.html` como URL do AddIn, pois esse caminho só é válido dentro do pacote de configuração.

## Fontes e fórmulas

- `Trip`: distância em km, motorista e limites da viagem.
- `FuelAndEnergyUsed`: combustível total e em marcha lenta (litros), energia total e em marcha lenta (kWh) e horário do registro, quando houver registros para o ativo.
- `StatusData` com `DiagnosticFuelLevelId`: nível do tanque em percentual. A estimativa de litros por viagem é a queda percentual entre leituras próximas ao início e ao fim, multiplicada pela capacidade informada do tanque. Para BYD Atto 2 DM-i 2027 são usados 45 L; para BYD Tang / Song Plus 2027, 57 L. A associação do modelo usa o campo de observação do ativo (`Device.comment`).
- `StatusData` com `DiagnosticElectricEnergyOutId` e `DiagnosticElectricEnergyInId`: contadores acumulados de energia da bateria, em kWh. O add-in associa leituras próximas ao início e ao fim da viagem e calcula a diferença dos contadores. Energia de saída é consumo; energia de entrada é medida à parte e não é tratada como recarga.
- Compra e preço exigiriam `FuelTransaction`; carga de bateria exigiria `ChargeEvent`. Não são inferidos aqui.
- km/L = soma dos km das viagens conciliadas ÷ soma dos litros conciliados.
- L/100 km = 100 × soma dos litros ÷ soma dos km.
- kWh/100 km fica indisponível sem confirmar quais viagens usam propulsão elétrica compatível.
- km/L-e não é calculado até validar a fórmula e o fator de equivalência da fonte.
- Campo ausente ou nulo é “Sem dados”; zero só é exibido quando medido pela API.

O consumo de marcha lenta já compõe `totalFuelUsed`; portanto, não é somado novamente. A consulta usa janela com início inclusivo e fim exclusivo, derivada da meia-noite local e convertida para UTC. Viagens deduplicadas por ID (ou dispositivo/início/fim). `FuelAndEnergyUsed` é conciliado pelo dispositivo e pelo fim da viagem, limitado a dois minutos. As séries de `StatusData` são lidas por ativo e diagnóstico, com paginação por intervalos de data quando necessário. Leituras de nível do tanque precisam estar a até 12 minutos dos limites da viagem; nível sem variação detectável, evento de abastecimento dentro da viagem, modelo sem capacidade conhecida ou leituras distantes ficam sem estimativa. O cálculo por nível é aproximado pela resolução e cadência do sensor. A cobertura informa viagens com medição de combustível ou energia associada.

Na base `logos_ricardo`, `FuelAndEnergyUsed` e `FuelUsed` não retornaram registros no período verificado. A estimativa de litros usa o nível percentual de combustível reportado pela API e as capacidades confirmadas pelo usuário; ela não converte energia nem distância em litros.

## Componentes

Na versão local `@geotab/zenith` 3.19.2: indicadores usam `SummaryTile`/`SummaryTileBar`; filtro usa `Select`; ação usa `Button`; seção de qualidade usa `Card`; resultado tabular usa `Table`; falha usa `Alert`; título usa `Title`. Exports, props e providers foram conferidos nas declarações TypeScript públicas do pacote. A tela não depende de CDN.

## Build e instalação

```powershell
npm ci
npm run build
```

O build gera `main.js`, CSS/fontes Zenith e `site/configuration.json`, que incorpora os arquivos no formato do Add-In. O workflow `.github/workflows/deploy-fuelmanager-pages.yml` publica `site/` no GitHub Pages após integração à branch `main`; o endereço da configuração será `https://marcofilho433.github.io/add-in-dev-ops/configuration.json`, se Pages estiver habilitado para o repositório. A API AddIn é beta e o MCP conectado só documenta leitura; o registro na base precisa ser feito pelo procedimento de administração do MyGeotab.

Validação funcional ainda necessária em uma frota piloto: combustão, BEV e PHEV, com conferência de cobertura e amostras do portal.
