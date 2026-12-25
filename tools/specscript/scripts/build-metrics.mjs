// Время установки инструментов и сборки Go у выпусков (M5 плана 1.49). Из tools/specscript:
//   node scripts/build-metrics.mjs <тег>… [--project ../lab] [--rounds 3]
// Последней — последний коммит (HEAD). У каждой версии свой закоммиченный Go проекта и свой runtime: меряется то, что получает пользователь.
//   установка  — npm ci из заполненного кеша npm: распаковка и связи, без сети
//   холодная   — пустой кеш сборки Go: вместе со стандартной библиотекой и зависимостями (исходники модулей уже скачаны)
//   свой код   — зависимости собраны, пакеты проекта и runtime — заново
//   повторная  — ничего не изменилось
// Порядок версий чередуется, первый круг у «своего кода» — прогрев. По пакетам — время компиляции из -debug-actiongraph.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, devNull, tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const TOOLS = resolve(import.meta.dirname, '..'), REPO = resolve(TOOLS, '../..'), OWN = 'HEAD';
const { values: o, positionals: tags } = parseArgs({ allowPositionals: true, options: { project: { type: 'string', default: '../lab' }, rounds: { type: 'string', default: '3' } } });
const project = relative(REPO, resolve(o.project)), rounds = Number(o.rounds);
if (!tags.length || !Number.isInteger(rounds) || rounds < 1) { console.error('build-metrics.mjs <тег>… [--project <каталог>] [--rounds N]'); process.exit(2); }
const root = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-build-')));
const timed = (cmd, args, cwd, env = {}) => { const from = performance.now(), r = spawnSync(cmd, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8' }); if (r.status) throw new Error(`${cmd} ${args[0]}: ${r.stderr.slice(-600)}`); return Math.round(performance.now() - from); };
const median = xs => [...xs].sort((a, b) => a - b)[(xs.length - 1) >> 1], show = xs => `${median(xs)} (${Math.min(...xs)}–${Math.max(...xs)})`;
try {
  const vs = [...tags, OWN].map((name, i) => {
    const dir = join(root, String(i));
    mkdirSync(dir);
    // из git: без node_modules и чужих файлов
    execFileSync('bash', ['-c', 'git -C "$1" archive "$2" tools/specscript "$3" | tar -x -C "$4"', '-', REPO, name === OWN ? 'HEAD' : name, project, dir]);
    return { name, tools: join(dir, 'tools/specscript'), go: join(dir, project, 'go'), cache: join(dir, 'gocache'), got: { 'установка': [], 'холодная': [], 'свой код': [], 'повторная': [] }, packages: new Map() };
  });
  let n = 0;
  for (let i = 0; i <= rounds; i++) for (const v of i % 2 ? vs : [...vs].reverse()) {
    const env = { GOCACHE: v.cache, GOFLAGS: '-mod=mod' }, warm = i > 0;
    // runtime подключён через node_modules проекта или путём внутри репозитория
    const linked = join(v.go, '../node_modules/@specdev/specscript');
    if (/node_modules/.test(readFileSync(join(v.go, 'go.mod'), 'utf8')) && !existsSync(linked)) cpSync(v.tools, linked, { recursive: true, filter: f => basename(f) !== 'node_modules' });
    if (warm) {
      rmSync(join(v.tools, 'node_modules'), { recursive: true, force: true });
      v.got['установка'].push(timed('npm', ['ci', '--prefer-offline', '--ignore-scripts', '--no-audit', '--no-fund'], v.tools));
      rmSync(v.cache, { recursive: true, force: true });
    }
    const cold = timed('go', ['build', './...'], v.go, env);
    const graph = join(root, `graph-${n}.json`), flag = `-gcflags=specdev/...=-D=r${n++}`;   // свой флаг — заново только свои пакеты
    const own = timed('go', ['build', '-o', devNull, `-debug-actiongraph=${graph}`, flag, './...'], v.go, env);
    const again = timed('go', ['build', './...'], v.go, env);
    if (!warm) continue;
    v.got['холодная'].push(cold); v.got['свой код'].push(own); v.got['повторная'].push(again);
    for (const a of JSON.parse(readFileSync(graph, 'utf8'))) if (a.Mode === 'build' && a.Package?.startsWith('specdev/') && a.TimeStart) {
      const ms = Date.parse(a.TimeDone) - Date.parse(a.TimeStart);
      (v.packages.get(a.Package) ?? v.packages.set(a.Package, []).get(a.Package)).push(ms);
    }
  }
  console.log(`${project}, ${execFileSync('go', ['env', 'GOVERSION'], { encoding: 'utf8' }).trim()}, Node ${process.version}, ${cpus()[0].model}; мс, медиана и разброс, кругов — ${rounds}\n`);
  console.log(`| | ${vs.map(v => v.name).join(' | ')} |\n|---|${vs.map(() => '---:').join('|')}|`);
  for (const k of Object.keys(vs[0].got)) console.log(`| ${k} | ${vs.map(v => show(v.got[k])).join(' | ')} |`);
  const all = [...new Set(vs.flatMap(v => [...v.packages.keys()]))], ms = (v, p) => v.packages.has(p) ? median(v.packages.get(p)) : 0;
  console.log('\nДольше всех собираются:\n');
  for (const p of all.sort((a, b) => ms(vs.at(-1), b) - ms(vs.at(-1), a)).slice(0, 8)) console.log(`| ${p} | ${vs.map(v => v.packages.has(p) ? show(v.packages.get(p)) : '—').join(' | ')} |`);
} finally { rmSync(root, { recursive: true, force: true }); }
