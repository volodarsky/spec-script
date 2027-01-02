// Приёмка стенда одной командой из чистого клона:  node tools/stand/run.mjs
//   --only check,stand      часть шагов
//   --base 1.117.1,1.115.0  прежние выпуски для перехода и возврата (нужны теги v<версия>); пусто — не проверять
//   --project <каталог>     копия стенда вместо этого каталога
// Нужны Node, Go и Docker (или SPEC_PG_URL и SPEC_S3). У прогона свой каталог out/runs/<время>: журнал каждого шага и report.json
// с версией инструментов, отпечатком модели и итогом. Код выхода — 1, если не прошёл хотя бы один шаг.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const STAND = import.meta.dirname, TOOLS = join(STAND, '../specscript'), CLI = join(TOOLS, 'bin/specscript.ts');
const { values: opt } = parseArgs({ options: { only: { type: 'string' }, base: { type: 'string', default: '1.117.1,1.115.0' }, project: { type: 'string', default: STAND } } });
const P = resolve(opt.project), only = opt.only?.split(','), bases = opt.base.split(',').filter(Boolean);
const run = join(P, 'out/runs', new Date().toISOString().replace(/[:.]/g, '-'));
const sh = (cmd, args, cwd, env = {}) => execFileSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 1 << 26 }).trim();
const last = s => s.split('\n').at(-1);
mkdirSync(run, { recursive: true });
if (!existsSync(join(P, 'node_modules/@specdev/specscript'))) { mkdirSync(join(P, 'node_modules/@specdev'), { recursive: true }); symlinkSync(TOOLS, join(P, 'node_modules/@specdev/specscript'), 'dir'); }
const env = { ...process.env, SPEC_PG_URL: process.env.SPEC_PG_URL || last(sh(join(TOOLS, 'scripts/pg.sh'), [], P, { SPEC_PG_SUFFIX: '_stand' })), SPEC_S3: process.env.SPEC_S3 || last(sh(join(TOOLS, 'scripts/minio.sh'), [], P)) };

const steps = [], spec = (...args) => [process.execPath, CLI, ...args];
function step(name, [cmd, ...args], cwd = P, extra = {}, judge = () => undefined) {
  if (only && !only.includes(name)) return;
  const at = Date.now(), r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...env, ...extra }, maxBuffer: 1 << 28 }), text = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ?? ''}`;
  const log = `${name}.log`, why = r.status === 0 ? judge(text) : text.split('\n').filter(l => /✖|--- FAIL|^FAIL|panic:/.test(l)).slice(0, 5).join('\n').trim() || `код ${r.status ?? r.signal}`;
  writeFileSync(join(run, log), text);
  steps.push({ name, ok: !why, code: r.status, seconds: Math.round((Date.now() - at) / 1000), log, ...(why && { why }) });
  console.log(`${why ? '✖' : '✔'} ${name} (${steps.at(-1).seconds} с)${why ? ` — ${relative(process.cwd(), join(run, log))}\n${why}` : ''}`);
}
const noSkips = text => { const s = [...text.matchAll(/^\s*--- SKIP: (\S+)/gm)].map(m => m[1]); return s.length ? `пропущены: ${s.join(', ')}` : undefined; };

// Прежний выпуск: его инструменты — по тегу, проект — тот же. Миграции пишут оба: прежний — начальную, нынешний — переход.
const tmp = mkdtempSync(join(tmpdir(), 'specscript-stand-'));
function former(version) {
  const tools = join(tmp, `tools-${version}`), dir = join(tmp, version), cli = (t, ...a) => sh(process.execPath, [join(t, 'bin/specscript.ts'), ...a], dir);
  mkdirSync(tools);
  sh('bash', ['-c', 'git -C "$1" archive "v$2" tools/specscript | tar -x --strip-components=2 -C "$3"', '-', STAND.replace(/\/tools\/stand$/, ''), version, tools]);
  symlinkSync(join(TOOLS, 'node_modules'), join(tools, 'node_modules'), 'dir');
  cpSync(P, dir, { recursive: true, filter: f => !/\/(node_modules|out|stand|migrations)$/.test(f.slice(P.length)) && !basename(f).startsWith('zz_') });
  mkdirSync(join(dir, 'node_modules/@specdev'), { recursive: true });
  const link = join(dir, 'node_modules/@specdev/specscript'), use = t => { rmSync(link, { force: true }); symlinkSync(t, link, 'dir'); };
  use(tools);
  cli(tools, 'gen');
  cli(tools, 'evolve', '--write', 'init');
  sh('go', ['build', '-o', join(dir, 'docs'), './cmd/docs'], join(dir, 'go'));
  use(TOOLS);
  cli(TOOLS, 'evolve', '--write', 'next');
  const sql = readdirSync(join(dir, 'migrations')).filter(f => f.endsWith('.sql')).sort();
  return { version, bin: join(dir, 'docs'), was: join(dir, 'migrations', sql[0]), next: sql[1] ? join(dir, 'migrations', sql[1]) : '' };
}

try {
  if (!existsSync(join(P, 'go/app/zz_app.go'))) sh(process.execPath, [CLI, 'gen'], P);
  step('check', spec('check', '--strict'));
  step('verify', spec('verify'));
  step('parity', spec('parity', '--all', '--strict'));
  step('e2e', spec('e2e', '--strict', '--report-dir', join(run, 'e2e')));
  step('e2e-main', spec('e2e', '--main', './cmd/docs', '--report-dir', join(run, 'e2e-main')));
  step('e2e-routes', spec('e2e', '--main', './cmd/docs', '--routes', 'routes.ts', '--report-dir', join(run, 'e2e-routes')));
  if (!only) step('merge', spec('e2e', ...['e2e', 'e2e-main', 'e2e-routes'].flatMap(x => ['--merge', join(run, x)]), '--report-dir', join(run, 'e2e-all')));
  step('stand', ['go', 'test', '-count=1', '-v', '-skip', 'TestUpgrade', './stand'], join(P, 'go'), {}, noSkips);
  for (const v of !only || only.includes('upgrade') ? bases : []) {
    let old;
    try { old = former(v); } catch (e) { steps.push({ name: `upgrade-${v}`, ok: false, why: String(e.stderr || e.message).slice(0, 2000) }); console.log(`✖ upgrade-${v}\n${steps.at(-1).why}`); continue; }
    only?.push(`upgrade-${v}`);
    step(`upgrade-${v}`, ['go', 'test', '-count=1', '-v', '-run', 'TestUpgrade', './stand'], join(P, 'go'), { STAND_OLD: old.version, STAND_OLD_BIN: old.bin, STAND_OLD_SQL: old.was, STAND_NEXT_SQL: old.next }, noSkips);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }

const hash = createHash('sha256');
for (const d of ['tsp', 'spec']) for (const f of readdirSync(join(P, d)).sort()) hash.update(readFileSync(join(P, d, f)));
const git = a => { try { return sh('git', a, STAND); } catch { return ''; } };
const ok = steps.length > 0 && steps.every(s => s.ok);
writeFileSync(join(run, 'report.json'), JSON.stringify({ ok, version: JSON.parse(readFileSync(join(TOOLS, 'package.json'), 'utf8')).version, commit: git(['rev-parse', 'HEAD']), dirty: git(['status', '--porcelain']) !== '',
  model: hash.digest('hex'), node: process.version, go: sh('go', ['env', 'GOVERSION'], STAND), steps }, null, 1));
console.log(`${ok ? '✔ стенд пройден' : '✖ стенд не пройден'}: ${relative(process.cwd(), join(run, 'report.json'))}`);
process.exitCode = ok ? 0 : 1;
