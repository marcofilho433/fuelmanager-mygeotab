import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.jsx'], bundle: true, minify: true, format: 'iife',
  target: ['es2020'], outdir: '.', entryNames: 'main',
  loader: { '.css': 'css', '.woff': 'dataurl', '.woff2': 'dataurl', '.otf': 'dataurl' }, splitting: false,
  legalComments: 'none'
});
if (!fs.existsSync('main.js') || !fs.existsSync('main.css')) throw new Error('Bundle incompleto');
const site = 'site';
fs.rmSync(site, { recursive: true, force: true });
fs.mkdirSync(site, { recursive: true });
for (const name of ['index.html', 'main.js', 'main.css']) {
  if (fs.existsSync(name)) fs.cpSync(name, path.join(site, name), { recursive: true });
}
const configuration = JSON.parse(fs.readFileSync('configuration.json', 'utf8'));
const files = {};
for (const name of fs.readdirSync(site, { recursive: true })) {
  const absolute = path.join(site, name);
  if (fs.statSync(absolute).isFile()) files[name.replaceAll('\\', '/')] = fs.readFileSync(absolute, 'utf8');
}
configuration.files = files;
fs.writeFileSync(path.join(site, 'configuration.json'), `${JSON.stringify(configuration, null, 2)}\n`);
console.log(`Bundle e configuração Pages gerados: ${Object.keys(files).length} arquivos locais.`);
