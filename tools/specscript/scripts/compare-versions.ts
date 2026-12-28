// Сравнение выпусков генератора на одном снимке проекта (M5 плана 1.49): размер и сложность Go, запросы SQL, память, время.
//   node scripts/compare-versions.ts <тег>… [--project examples/vetclinic] [--snapshot <тег>] [--out <каталог>] [--book]
// Последней всегда идёт рабочая копия. Снимок — проект из --snapshot (по умолчанию первый тег): модель и сценарии у всех одни,
// у каждого выпуска свой генератор и runtime; счётчики — одни, из рабочей копии. Время чередуется по версиям, а рабочая копия
// меряется дважды («сама с собой»): разница между этими двумя — разброс машины. Снимок не собрался — причина вместо чисел.
// Нужны Docker (Postgres), Go и общий node_modules.
import { execFile, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { cpus, devNull, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { buildOps, countOps, timeOps, type Cost, type Times } from '../src/measure-ops.ts';

const TOOLS = resolve(import.meta.dirname, '..'), REPO = resolve(TOOLS, '../..'), exec = promisify(execFile), OWN = 'рабочая копия', TWIN = 'она же ещё раз';
const { values: o, positionals: tags } = parseArgs({ allowPositionals: true, options: { book: { type: 'boolean' }, project: { type: 'string', default: 'examples/vetclinic' }, snapshot: { type: 'string' }, out: { type: 'string' }, rounds: { type: 'string', default: '3' } } });
if (!tags.length) { console.log('compare-versions.ts <тег>… [--project <каталог>] [--snapshot <тег>] [--out <каталог>] [--rounds N] [--book]'); process.exit(1); }
const root = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-versions-'))), snapshot = o.snapshot ?? tags[0], rounds = Number(o.rounds);
const deps = (f: string) => { const p = JSON.parse(readFileSync(join(f, 'package.json'), 'utf8')); return JSON.stringify([p.dependencies, p.devDependencies]); };
const archive = async (tag: string, path: string, to: string) => { mkdirSync(to, { recursive: true }); await exec('bash', ['-c', 'git -C "$1" archive "$2" "$3" | tar -x -C "$4"', '-', REPO, tag, path, to]); };
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const size = (dir: string): number => !existsSync(dir) ? 0 : statSync(dir).isFile() ? statSync(dir).size : readdirSync(dir).reduce((n, f) => n + size(join(dir, f)), 0);

const postgres = spawnSync('docker', ['exec', 'spec-pg', 'postgres', '-V'], { encoding: 'utf8' }).stdout?.match(/\d+(\.\d+)+/)?.[0] ?? '—';

type Fn = { name: string; complexity: number; nesting: number };
type Version = { name: string; tools: string; dir: string; skipped?: string; parts?: any; functions?: Fn[]; sql?: number[]; memory?: any[]; gen: number[]; build: number[]; url?: string; bin?: string; ops?: Cost[]; times?: Times; ir?: number; html?: number; runtime?: number };
async function prepare(name: string): Promise<Version> {
  const own = name === OWN, tools = own ? TOOLS : join(root, name, 'tools/specscript'), v: Version = { name, tools, dir: join(root, 'p', name.replaceAll(' ', '-')), gen: [], build: [] };
  try {
    if (!own) {
      await archive(name, 'tools/specscript', join(root, name));
      // свои зависимости нужны, только если они другие: иначе установка — четверть работы без пользы для сравнения
      if (deps(tools) === deps(TOOLS)) symlinkSync(join(TOOLS, 'node_modules'), join(tools, 'node_modules'), 'dir');
      else await exec('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: tools });
    }
    cpSync(join(root, 'snapshot', o.project), v.dir, { recursive: true });
    mkdirSync(join(v.dir, 'node_modules/@specdev'), { recursive: true });
    symlinkSync(tools, join(v.dir, 'node_modules/@specdev/specscript'), 'dir');
    const mod = join(v.dir, 'go/go.mod');
    writeFileSync(mod, readFileSync(mod, 'utf8').replace(/=> \S*specscript\/runtime/g, `=> ${join(tools, 'runtime')}`));
    await exec(process.execPath, [join(tools, 'bin/specscript.ts'), 'gen'], { cwd: v.dir, maxBuffer: 1 << 26 });
    await exec('go', ['vet', './...'], { cwd: join(v.dir, 'go'), maxBuffer: 1 << 26 });
    await exec(process.execPath, [join(tools, 'bin/specscript.ts'), 'render'], { cwd: v.dir, maxBuffer: 1 << 26 });
    v.ir = size(join(v.dir, 'out/model.ir.json')); v.html = size(join(v.dir, 'out/html'));
    v.runtime = readdirSync(join(tools, 'runtime'), { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.go') && !f.endsWith('_test.go')).reduce((n, f) => n + readFileSync(join(tools, 'runtime', f), 'utf8').split('\n').length - 1, 0);
  } catch (e: any) { v.skipped = String(e.stderr || e.stdout || e.message).trim().split('\n').slice(-3).join(' ').slice(0, 400); }
  return v;
}
async function count(v: Version) {
  const main = join(TOOLS, 'quality/metrics/main.go'), go = join(v.dir, 'go');
  v.parts = JSON.parse((await exec('go', ['run', main, '--json', '.'], { cwd: go })).stdout);
  v.functions = JSON.parse((await exec('go', ['run', main, '--functions', '.'], { cwd: go, maxBuffer: 1 << 26 })).stdout);
  // прогон сценариев: у каждой версии своя база; счёт, а не время — версии друг другу не мешают
  const url = (await exec('bash', [join(TOOLS, 'scripts/pg.sh')], { cwd: v.dir })).stdout.trim();
  v.url = url;
  const code = `import { measureRuns } from ${JSON.stringify(join(TOOLS, 'src/quality-run.ts'))}; const m = await measureRuns('go', process.argv[1], true, process.argv[2]); console.log(JSON.stringify(m));`;
  const module = (await exec('go', ['list', '-m'], { cwd: go })).stdout.trim();
  const m = JSON.parse((await exec(process.execPath, ['--input-type=module', '-e', code, module, url], { cwd: v.dir, maxBuffer: 1 << 26 })).stdout);
  if (m.sql.runs) v.sql = m.sql.runs.map((r: any) => r.total); else console.log(`⚠ ${v.name}: SQL — ${m.sql.skipped}`);
  if (m.memory.runs) v.memory = m.memory.runs; else console.log(`⚠ ${v.name}: память — ${m.memory.skipped}`);
}
// по одному: одновременные замеры времени мешали бы друг другу
const timed = (cmd: string, args: string[], cwd: string) => new Promise<number>((ok, fail) => { const from = performance.now(); spawn(cmd, args, { cwd, stdio: 'ignore' }).on('error', fail).on('close', c => c ? fail(new Error(`${cmd}: код ${c}`)) : ok(Math.round(performance.now() - from))); });
async function time(list: Version[]) {
  let n = 0;   // у каждой сборки свой флаг: иначе повтор той же папки взял бы готовое из кеша
  for (let i = -1; i < rounds; i++) for (const v of i % 2 ? list : [...list].reverse()) {   // первый круг — прогрев
    const gen = await timed(process.execPath, [join(v.tools, 'bin/specscript.ts'), 'gen'], v.dir);
    const build = await timed('go', ['build', '-o', devNull, `-gcflags=./...=-D=r${process.pid}-${n++}`, './...'], join(v.dir, 'go'));
    if (i >= 0) { v.gen.push(gen); v.build.push(build); }
  }
}

// цена операции: счёт у каждой версии в своей базе, время — по одной и с чередованием; трасса и контроль — на рабочей копии
const TRACED = 'с трассой', EXTRA = 'с лишним запросом';
async function operations(list: Version[]) {
  const work = (v: Version) => join(root, 'ops', v.name.replaceAll(' ', '-')), built = list.filter(v => v.name !== TWIN), own = list.find(v => v.name === OWN), twin = list.find(v => v.name === TWIN);
  await Promise.all(built.map(async v => { v.bin = await buildOps(join(v.dir, 'go'), work(v)); v.ops = await countOps(v.bin, join(v.dir, 'go'), work(v), v.url!); v.times = new Map(); }));
  if (!own || !twin) return [];
  Object.assign(twin, { url: own.url, bin: own.bin, ops: own.ops, times: new Map() });
  const variant = async (name: string, how: Parameters<typeof buildOps>[2]): Promise<Version> => { const v: Version = { ...own, name, times: new Map() }; v.bin = await buildOps(join(v.dir, 'go'), work(v), how); v.ops = await countOps(v.bin, join(v.dir, 'go'), work(v), v.url!); return v; };
  const traced = await variant(TRACED, { trace: true }), extra = await variant(EXTRA, { extra: true }), all = [...list, traced];
  for (let i = 0; i < rounds; i++) for (const v of i % 2 ? all : [...all].reverse()) await timeOps(v.bin!, join(v.dir, 'go'), work(v), v.url!, 1, v.times!);
  return [traced, extra];
}
const total = (v: Version, f: (c: Cost) => number) => v.ops!.reduce((n, c) => n + f(c), 0), mid = (v: Version, key: string) => median(v.times!.get(key)!);
// общие операции: тот же шаг того же сценария с тем же кодом ответа
const common = (a: Version, b: Version) => { const was = new Map(a.ops!.map(c => [c.key, c])); return b.ops!.flatMap(c => { const x = was.get(c.key); return x && x.code === c.code ? [{ a: x, b: c }] : []; }); };
const shift = (a: Version, b: Version) => { const xs = common(a, b).map(p => mid(b, p.b.key) / mid(a, p.a.key)); return `${((median(xs) - 1) * 100).toFixed(1).replace('.', ',').replace('-', '−')} %`; };
function opsReport(vs: Version[], [traced, extra]: Version[]): string[] {
  const all = [...vs, ...(traced ? [traced] : [])], row = (label: string, f: (v: Version) => unknown) => `| ${label} | ${all.map(v => f(v)).join(' | ')} |`, own = vs.find(v => v.name === OWN)!, twin = vs.find(v => v.name === TWIN)!;
  const at = (v: Version, q: number) => { const xs = v.ops!.map(c => mid(v, c.key)).sort((a, b) => a - b); return (xs[Math.floor((xs.length - 1) * q)] / 1000).toFixed(2).replace('.', ','); };
  const out = ['', '## Цена операции', '', `Запросы HTTP из тестов по сценариям, на Postgres, без подготовки данных. Замеров времени на операцию — ${rounds}, берётся медиана; строки — возвращённые или изменённые, а не просмотренные базой.`, '',
    `| | ${all.map(v => v.name).join(' | ')} |`, `|---|${all.map(() => '---:').join('|')}|`, row('Операций', v => v.ops!.length), row('Запросов SQL на все', v => total(v, c => c.sql.total)), row('из них чтение / запись / транзакции', v => `${total(v, c => c.sql.reads)} / ${total(v, c => c.sql.writes)} / ${total(v, c => c.sql.transactions)}`),
    row('Строк ответа базы', v => total(v, c => c.rows)), row('Выделений памяти на операцию, медиана', v => median(v.ops!.map(c => c.objects))), row('Время операции, мс: медиана', v => at(v, 0.5)), row('9 из 10 не дольше, мс', v => at(v, 0.9))];
  if (own && twin) out.push('', `Сдвиг времени операции (медиана по операциям): рабочая копия «сама с собой» — ${shift(own, twin)}${traced ? `, с трассой — ${shift(own, traced)}` : ''}.`);
  if (extra) out.push(`Контроль: лишний запрос в транзакции замечен у ${common(own, extra).filter(p => p.b.sql.total > p.a.sql.total).length} операций из ${own.ops!.length} (запросов ${total(own, c => c.sql.total)} → ${total(extra, c => c.sql.total)}).`);
  for (let i = 1; i < vs.length; i++) {
    const [a, b] = [vs[i - 1], vs[i]];
    if (b === twin) continue;
    const pairs = common(a, b), sql = pairs.filter(p => p.a.sql.total !== p.b.sql.total || p.a.rows !== p.b.rows);
    out.push('', `${a.name} → ${b.name}: общих операций ${pairs.length}, время — ${shift(a, b)}, другое число запросов или строк — у ${sql.length}.`, ...sql.slice(0, 8).map(p => `- ${p.b.op} (${p.b.key}): запросов ${p.a.sql.total} → ${p.b.sql.total}, строк ${p.a.rows} → ${p.b.rows}`));
  }
  const slow = [...own.ops!].sort((x, y) => mid(own, y.key) - mid(own, x.key)), names = new Set<string>();
  out.push('', 'Дольше всех (рабочая копия):', ...slow.filter(c => !names.has(c.op) && names.add(c.op)).slice(0, 6).map(c => `- ${c.op}: ${(mid(own, c.key) / 1000).toFixed(2).replace('.', ',')} мс, запросов ${c.sql.total}, строк ${c.rows}`));
  return out;
}
// книга каждой версии в Chrome — по одной
async function book(list: Version[]): Promise<string[]> {
  const out = ['', '## Книга в браузере', ''];
  for (const v of list.filter(v => v.name !== TWIN)) { const { stdout } = await exec(process.execPath, [join(TOOLS, 'scripts/book-metrics.mjs'), v.dir], { cwd: TOOLS }); out.push(`${v.name}:`, ...stdout.trim().split('\n').slice(1).map(l => `- ${l.trim()}`), ''); }
  return out;
}

// отпечаток входов: модель, сценарии, профиль и ручной код снимка — по содержимому
function inputs(dir: string): string {
  const h = createHash('sha256');
  for (const part of ['tsp', 'spec', 'profile.yaml', 'go/impl']) for (const f of !existsSync(join(dir, part)) ? [] : statSync(join(dir, part)).isFile() ? [''] : readdirSync(join(dir, part), { recursive: true, encoding: 'utf8' }).sort()) {
    const path = join(dir, part, f);
    if (statSync(path).isFile()) h.update(`${part}/${f}\0`).update(readFileSync(path));
  }
  return h.digest('hex').slice(0, 12);
}
// сложность по пакетам: у первого и последнего выпуска, если они отличаются — видно, где вырос код
function packages(good: Version[]): string[] {
  const by = (v: Version) => { const m = new Map<string, number[]>(); for (const f of v.functions!) { const k = f.name.split(' ')[0].replace(/\/[^/]*$/, ''); (m.get(k) ?? m.set(k, []).get(k)!).push(f.complexity); } return m; };
  const vs = good.filter(v => v.name !== TWIN), all = vs.map(by), cell = (xs?: number[]) => { if (!xs) return '—'; const s = [...xs].sort((a, b) => a - b); return `${s.length}: ${median(s)} / ${s[Math.floor((s.length - 1) * 0.95)]} / ${s.at(-1)}`; };
  const names = [...new Set(all.flatMap(m => [...m.keys()]))].sort();
  return ['', '## Сложность по пакетам', '', 'Функций: медиана / P95 / наибольшая.', '', `| Пакет | ${vs.map(v => v.name).join(' | ')} |`, `|---|${vs.map(() => '---:').join('|')}|`, ...names.map(n => `| ${n} | ${all.map(m => cell(m.get(n))).join(' | ')} |`)];
}

const range = (xs?: number[]) => !xs?.length ? '—' : Math.min(...xs) === Math.max(...xs) ? `${xs[0]}` : `${median(xs)} (${Math.min(...xs)}–${Math.max(...xs)})`;
function report(vs: Version[]): string[] {
  const good = vs.filter(v => !v.skipped), ns = good.map(v => v.name), row = (label: string, f: (v: Version) => unknown) => `| ${label} | ${good.map(v => f(v) ?? '—').join(' | ')} |`;
  const sha = spawnSync('git', ['-C', REPO, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim(), out = [`# Выпуски генератора на одном проекте`, '', `Снимок ${o.project} из ${snapshot} (входы ${inputs(join(root, 'snapshot', o.project))}); рабочая копия — ${sha}. ${spawnSync('go', ['env', 'GOVERSION'], { encoding: 'utf8' }).stdout.trim()}, Node ${process.version}, PostgreSQL ${postgres}, ${cpus()[0]?.model}. В скобках — разброс: кругов замера времени — ${rounds}, SQL и память — 3 прогона.`, '',
    `| | ${ns.join(' | ')} |`, `|---|${ns.map(() => '---:').join('|')}|`];
  for (const [part, label] of [['generated', 'Сгенерировано'], ['generatedTests', 'Тесты из сценариев'], ['handwritten', 'Ручной код']] as const) if (good.some(v => v.parts?.[part])) out.push(row(`${label}: строк`, v => v.parts[part]?.lines));
  out.push(row('Runtime: строк', v => v.runtime), row('Функций генератора', v => v.parts.generated.functions), row('Сложность: медиана / P95 / наибольшая', v => `${median(v.functions!.map(f => f.complexity))} / ${v.parts.generated.complexityP95} / ${v.parts.generated.complexityMax}`),
    row('Вложенность, наибольшая', v => v.parts.generated.nestingMax), row('Повторов тел', v => v.parts.generated.copies),
    row('SQL на прогон сценариев', v => range(v.sql)), row('Память: объектов', v => range(v.memory?.map(m => m.objects))), row('Память: байт', v => range(v.memory?.map(m => m.bytes))),
    row('IR, байт', v => v.ir), row('HTML, байт', v => v.html), row('gen, мс', v => range(v.gen)), row('Сборка Go, мс', v => range(v.build)));
  for (const v of vs) if (v.skipped) out.push('', `${v.name} — не сравнивается: ${v.skipped}`);
  const twin = good.find(v => v.name === TWIN), own = good.find(v => v.name === OWN);
  if (twin && own) out.push('', `Разброс машины («сама с собой»): gen ${median(own.gen)} и ${median(twin.gen)} мс, сборка ${median(own.build)} и ${median(twin.build)} мс. Меньшую разницу между выпусками считать изменением нельзя.`);
  // что изменилось сильнее всего: функции с тем же именем и файлом
  for (let i = 1; i < good.length; i++) {
    const [a, b] = [good[i - 1], good[i]];
    if (b === twin) continue;
    const was = new Map(a.functions!.map(f => [f.name, f])), now = new Set(b.functions!.map(f => f.name));
    const diff = b.functions!.flatMap(f => { const x = was.get(f.name); return x && x.complexity !== f.complexity ? [{ name: f.name, from: x.complexity, to: f.complexity }] : []; }).sort((x, y) => Math.abs(y.to - y.from) - Math.abs(x.to - x.from));
    const fresh = b.functions!.filter(f => !was.has(f.name)), gone = a.functions!.filter(f => !now.has(f.name));
    out.push('', `## ${a.name} → ${b.name}`, '', `Функций: новых ${fresh.length}, исчезло ${gone.length}, сложность изменилась у ${diff.length}.`, ...diff.slice(0, 8).map(d => `- ${d.name}: ${d.from} → ${d.to}`),
      ...fresh.sort((x, y) => y.complexity - x.complexity).slice(0, 4).map(f => `- новая ${f.name}: ${f.complexity}`));
  }
  return out;
}

try {
  await archive(snapshot, o.project, join(root, 'snapshot'));
  const vs = await Promise.all([...tags, OWN].map(prepare)), good = vs.filter(v => !v.skipped);
  // рабочая копия — точка отсчёта: без неё сравнивать не с чем
  if (vs.find(v => v.name === OWN)!.skipped) throw new Error(['снимок не собран рабочей копией', ...vs.filter(v => v.skipped).map(v => `${v.name}: ${v.skipped}`)].join('\n'));
  await Promise.all(good.map(count));
  // повторный замер — той же папки: отличается только время
  const own = good.find(v => v.name === OWN);
  if (own) { const twin = { ...own, name: TWIN, gen: [], build: [] }; vs.push(twin); good.push(twin); }
  await time(good);
  const variants = await operations(good), text = [...report(vs), ...packages(good), ...opsReport(good, variants), ...(o.book ? await book(good) : [])];
  console.log(text.join('\n'));
  if (o.out) {
    mkdirSync(o.out, { recursive: true });
    writeFileSync(join(o.out, 'versions.md'), text.join('\n') + '\n');
    writeFileSync(join(o.out, 'versions.json'), JSON.stringify([...vs, ...variants].map(({ tools: _, dir: __, url: ___, bin: ____, ...v }) => ({ ...v, times: v.times && Object.fromEntries(v.times) })), null, 1) + '\n');   // исходные замеры
  }
} finally {
  spawnSync('bash', [join(TOOLS, 'scripts/pg.sh'), 'drop', ...[...tags, OWN].map(n => join(root, 'p', n.replaceAll(' ', '-')))]);
  rmSync(root, { recursive: true, force: true });
}
