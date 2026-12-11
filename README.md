# FuelManager para MyGeotab

Add-in gerencial de leitura para combustível e energia elétrica, hospedado no GitHub Pages.

## Instalação

Use esta URL de configuração no cadastro do add-in:

`https://marcofilho433.github.io/fuelmanager-mygeotab/configuration.json`

O banco de destino é `logos_ricardo`.

## Código-fonte

O código fonte React e os estilos ficam em `src/`. A interface usa `@geotab/zenith` 3.19.2. Para gerar os arquivos hospedados:

```powershell
npm ci
npm run build
```

O comando atualiza os artefatos `main.js`, `main.css` e `configuration.json` na raiz, que o GitHub Pages serve diretamente. `index.html` é a página de visualização, enquanto o cadastro no MyGeotab deve apontar para o arquivo de configuração acima.
