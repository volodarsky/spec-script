// specscript upgrade --try: что копируется, что ставится, порядок шагов, решения и отказы; исходный каталог не меняется.
// Выпуски здесь поддельные (сценарий на Node вместо инструментов): сети не нужно. node --test src/upgrade.test.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { groupOf, specOf, transition, unknownTransition } from './upgrade.ts';
import { copySources, sources } from './upgrade-copy.ts';

const TOOLS = join(import.meta.dirname, '..'), dir = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-try-')));
after(() => rmSync(dir, { recursive: true, force: true }));
const sh = (cwd: string, cmd: string, ...a: string[]) => { const r = spawnSync(cmd, a, { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, `${cmd} ${a.join(' ')}: ${r.stderr}`); return r.stdout; };
const git = (cwd: string, ...a: string[]) => sh(cwd, 'git', '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'protocol.file.allow=always', ...a);
const put = (path: string, text: string) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); };

// поддельный выпуск: команды отвечают как инструменты; answers — что иначе
function release(name: string, version: string, answers = '') {
  const at = join(dir, name), bin = join(at, 'bin.js');
  put(join(at, 'package.json'), JSON.stringify({ name: '@specdev/specscript', version, bin: { specscript: 'bin.js' }, scripts: { install: 'touch ' + join(dir, 'script-ran') } }));
  put(bin, `#!/usr/bin/env node
const fs = require('fs'), [cmd, ...a] = process.argv.slice(2), doc = (o, code = 0) => { console.log(JSON.stringify({ ok: !code, summary: { errors: code, warnings: 0, passed: 3, total: 3 }, diagnostics: [], ...o })); process.exit(code); };
fs.appendFileSync(${JSON.stringify(join(dir, 'calls'))}, '${version} ' + [cmd, ...a].join(' ') + (process.env.SPEC_PG_URL ? ' БАЗА' : '') + '\\n');
${answers}
if (cmd === 'version') { console.log('${version}'); process.exit(0); }
if (cmd === 'migrate') doc({ result: { changes: [], retired: [], written: false } });
if (cmd === 'gen') { fs.writeFileSync('go/zz_a.go', 'package a // ${version}\\n'); process.exit(0); }
if (cmd === 'evolve') { console.log('изменений нет'); process.exit(0); }
doc({});
`);
  chmodSync(bin, 0o755);
  return at;
}
function project(name: string) {
  const root = join(dir, name), at = join(root, 'services/app'), old = release(name + '-old', '1.0.0');
  put(join(at, 'profile.yaml'), 'project: { name: t }\n'); put(join(at, 'package.json'), JSON.stringify({ devDependencies: { '@specdev/specscript': 'github:x/y#npm-v1.0.0' } }));
  put(join(at, 'go/zz_a.go'), 'package a // 1.0.0\n'); put(join(root, 'shared/a.txt'), 'общее'); put(join(root, '.gitignore'), 'node_modules\n.env\n'); put(join(at, '.env'), 'SECRET=1');
  git(root, 'init', '-q'); git(root, 'add', '-A'); git(root, 'commit', '-qm', 'x');
  put(join(at, 'node_modules/@specdev/specscript/package.json'), '{}'); mkdirSync(join(at, 'node_modules/.bin')); symlinkSync(join(old, 'bin.js'), join(at, 'node_modules/.bin/specscript'));
  put(join(at, 'новый.txt'), 'ещё не в git'); put(join(root, 'shared/a.txt'), 'правка');
  return { root, at };
}
const state = (root: string) => git(root, 'status', '--porcelain', '--ignored') + git(root, 'diff') + readdirSync(join(root, 'services/app')).join();
const attempt = (cwd: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'upgrade', '--json', ...args], { cwd, encoding: 'utf8', env: { ...process.env, SPEC_PG_URL: 'postgres://чужая' } });
  const d = JSON.parse(r.stdout); return { ...d, code: r.status, of: Object.fromEntries((d.result?.steps ?? []).map((s: any) => [s.id, s])) };
};

test('что ставить: номер — из того же источника, путь — от проекта, запись — как есть', () => {
  const release = 'github:volodarsky/spec-script#npm-v1.2.0';
  assert.equal(specOf('1.3.0', 'git+ssh://git@host/x.git#npm-v1.0.0', release, dir), 'git+ssh://git@host/x.git#npm-v1.3.0');
  assert.equal(specOf('1.3.0', 'file:../tools', release, dir), 'github:volodarsky/spec-script#npm-v1.3.0');
  put(join(dir, 'pack.tgz'), ''); assert.equal(specOf('pack.tgz', undefined, undefined, dir), `file:${join(dir, 'pack.tgz')}`);
  assert.equal(specOf('github:x/y#ветка', undefined, undefined, dir), 'github:x/y#ветка');
});

test('изменённые файлы — по назначению', () => {
  assert.deepEqual(['go/api/zz_openapi.json', 'go/pg/zz_schema.sql', 'migrations/snapshot.json', 'go/third_party/specscript/specrt/a.go', 'web/src/api/zz_api.ts', 'out/model.md', 'package-lock.json', 'spec/a.scenarios.yaml'].map(groupOf),
    ['контракт HTTP и событий', 'база', 'база', 'общий код Go', 'сгенерированный код', 'читаемый вид', 'версия инструментов', 'исходники проекта (переходы migrate)']);
});

test('копия: незакоммиченное и сабмодуль — да, игнорируемое и удалённое — нет', () => {
  const { root, at } = project('files'), lib = join(dir, 'lib');
  put(join(lib, 'b.txt'), 'b'); git(lib, 'init', '-q'); git(lib, 'add', '-A'); git(lib, 'commit', '-qm', 'x');
  git(root, 'submodule', '--quiet', 'add', lib, 'vendor/lib'); rmSync(join(at, 'go/zz_a.go'));
  assert.deepEqual(sources(root), ['.gitignore', '.gitmodules', 'services/app/package.json', 'services/app/profile.yaml', 'services/app/новый.txt', 'shared/a.txt', 'vendor/lib/b.txt'].sort());
  // не git — всё, кроме node_modules
  const plain = join(dir, 'plain'); put(join(plain, 'a/b.txt'), ''); put(join(plain, 'node_modules/x/y'), '');
  assert.deepEqual(sources(plain), ['a/b.txt']);
});

test('обновление проходит: шаги по порядку, исходное не тронуто, базы проекта проверкам не дают, копия удалена', () => {
  const { root, at } = project('ok'), was = state(root), next = release('ok-new', '2.0.0');
  rmSync(join(dir, 'calls'), { force: true });
  const r = attempt(at, '--try', next, '--e2e', 'a/b');
  assert.deepEqual([r.code, r.ok, r.result.version], [0, true, '2.0.0'], JSON.stringify(r));
  assert.deepEqual(r.result.steps.map((s: any) => [s.id, s.status]), ['copy', 'before', 'install', 'migrate', 'check', 'gen', 'evolve', 'diff', 'verify', 'parity', 'e2e'].map(x => [x, 'ok']));
  assert.deepEqual(readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n'), ['1.0.0 check --json', '2.0.0 version', '2.0.0 migrate decorators --json', '2.0.0 migrate strict --json', '2.0.0 migrate addresses --json',
    '2.0.0 check --json', '2.0.0 gen', '2.0.0 evolve', '2.0.0 verify', '2.0.0 parity --json', '2.0.0 e2e --http --json --scenario a/b']);
  assert.equal(r.result.files['сгенерированный код'].files, 1);
  assert.equal(state(root), was);
  assert.deepEqual([existsSync(join(dir, 'script-ran')), existsSync(join(next, 'node_modules')), r.result.out], [false, false, undefined]);
});

test('решения человека — предупреждением, отказ шага — ошибкой; --out хранит копию, правку и журналы', () => {
  const { root, at } = project('bad'), was = state(root), out = join(dir, 'result');
  const next = release('bad-new', '3.0.0', `
if (cmd === 'migrate' && a[0] === 'strict') { const was = fs.readFileSync('profile.yaml', 'utf8') !== 'переведено\\n'; if (a.includes('--write')) fs.writeFileSync('profile.yaml', 'переведено\\n'); doc({ result: { changes: was ? [{}] : [], retired: [], written: a.includes('--write') } }); }
if (cmd === 'evolve') { console.log('API — несовместимо:\\n  ✖ GET /x: удалён\\n\\nНужны решения (migrations/next.yaml):\\n  ? API несовместимо'); process.exit(1); }
if (cmd === 'verify') { console.log('✖ go test: упал'); process.exit(1); }`);
  const r = attempt(at, '--try', next, '--out', out);
  assert.deepEqual([r.code, r.ok, r.of.evolve.status, r.of.verify.status, r.of.parity.status], [1, false, 'decision', 'problem', 'ok'], JSON.stringify(r));
  assert.deepEqual(r.diagnostics.map((d: any) => [d.code, d.field]), [['upgrade.decision', 'evolve'], ['upgrade.failed', 'verify']]);
  assert.deepEqual(r.of.evolve.details, ['API — несовместимо:', '  ✖ GET /x: удалён', 'Нужны решения (migrations/next.yaml):', '  ? API несовместимо']);
  const patch = readFileSync(join(out, 'update.patch'), 'utf8');
  assert.match(patch, /переведено/); assert.match(patch, /package a \/\/ 3\.0\.0/); assert.doesNotMatch(patch, /SECRET/);
  assert.match(readFileSync(join(out, r.of.verify.log), 'utf8'), /go test: упал/);
  assert.deepEqual([existsSync(join(out, 'project/services/app/.env')), readFileSync(join(out, 'project/shared/a.txt'), 'utf8')], [false, 'правка']);
  assert.equal(state(root), was);
});

test('выпуска нет, сценарии стали проходить хуже, неверные ключи — отказ', () => {
  const { root, at } = project('no'), was = state(root), absent = attempt(at, '--try', 'file:./нет.tgz');
  assert.deepEqual([absent.code, absent.of.install.status, absent.of.check], [1, 'problem', undefined]);
  const worse = attempt(at, '--quick', '--try', release('worse', '4.0.0', `if (cmd === 'check') doc({ summary: { errors: 0, warnings: 0, passed: 2, total: 2 } });`));
  assert.deepEqual([worse.ok, worse.of.check.status, worse.of.verify.status], [false, 'problem', 'skipped']);
  for (const args of [[], ['--try'], ['--try', '1.0.0', '--fix'], ['--try', '1.0.0', '--out', 'inside'], ['--try', '1.0.0', '--out', root]]) assert.equal(attempt(at, ...args).diagnostics[0].code, 'cli.option', args.join(' '));
  assert.equal(state(root), was);
});

// состояние ссылок и байты того, на что они ведут: git status этого не показывает
const bytes = (root: string, files: string[]) => files.map(f => { const at = join(root, f); return lstatSync(at).isSymbolicLink() ? `${f} → ${readlinkSync(at)}` : `${f}: ${readFileSync(at, 'utf8')}`; });

test('ссылки: внутренняя создаётся заново внутри копии — запись через неё исходного не меняет', () => {
  const { root, at } = project('links'), original = join(root, 'shared/z.go');
  put(original, 'original'); put(join(root, 'shared/deep/a.go'), 'deep');
  symlinkSync(original, join(at, 'go/zz_abs.go')); symlinkSync('../../../shared/z.go', join(at, 'go/zz_rel.go')); symlinkSync('zz_abs.go', join(at, 'go/zz_chain.go'));
  symlinkSync(join(root, 'shared/deep'), join(at, 'go/deep')); symlinkSync(join(at, 'go/deep/a.go'), join(at, 'go/via.go')); symlinkSync(root, join(at, 'top'));
  git(root, 'add', '-A'); git(root, 'commit', '-qm', 'ссылки');
  const files = ['shared/z.go', 'shared/deep/a.go', ...['zz_abs.go', 'zz_rel.go', 'zz_chain.go', 'deep', 'via.go'].map(f => `services/app/go/${f}`)], was = [state(root), ...bytes(root, files)];
  const out = join(dir, 'links-out'), next = release('links-new', '1.1.0', `if (cmd === 'gen') { for (const f of ['zz_abs', 'zz_rel', 'zz_chain']) fs.appendFileSync('go/' + f + '.go', '+' + f); fs.writeFileSync('go/deep/a.go', 'modified'); process.exit(0); }`);
  const r = attempt(at, '--try', next, '--quick', '--out', out);
  assert.equal(r.code, 0, JSON.stringify(r));
  assert.deepEqual([state(root), ...bytes(root, files)], was);
  assert.equal(readFileSync(join(out, 'project/shared/z.go'), 'utf8'), 'original+zz_abs+zz_rel+zz_chain');
  assert.equal(readFileSync(join(out, 'project/services/app/go/via.go'), 'utf8'), 'modified');
  assert.equal(realpathSync(join(out, 'project/services/app/top')), realpathSync(join(out, 'project')));
});

test('ссылки, которые в копию не перенести, — отказ с именами до установки', () => {
  const { root, at } = project('links-bad'), next = release('links-bad-new', '1.1.0'), before = join(dir, 'outside.txt');
  put(before, 'чужое');
  for (const [f, to] of [['наружу', before], ['нет-цели', 'нет'], ['круг-а', 'круг-б'], ['круг-б', 'круг-а'], ['секрет', '.env'], ['через-цепочку', 'наружу']]) symlinkSync(to, join(at, f));
  rmSync(join(dir, 'calls'), { force: true });
  const was = state(root), r = attempt(at, '--try', next, '--quick'), text = r.diagnostics[0].message;
  assert.deepEqual([r.code, r.diagnostics[0].code, existsSync(join(dir, 'calls'))], [1, 'upgrade.execution', false]);
  for (const x of [/наружу → .*: цель вне репозитория/, /нет-цели → нет: цели нет/, /круг-а → круг-б: ссылки замкнуты/, /секрет → \.env: .*git её игнорирует/, /через-цепочку → наружу: цель вне/]) assert.match(text, x);
  assert.deepEqual([state(root), readFileSync(before, 'utf8')], [was, 'чужое']);
});

test('ссылка в сабмодуле и абсолютная ссылка проекта вне git', () => {
  const root = join(dir, 'plain-links'), to = join(dir, 'plain-copy');
  put(join(root, 'a/b.txt'), 'b'); symlinkSync(join(root, 'a/b.txt'), join(root, 'c')); mkdirSync(to);
  copySources(root, to); writeFileSync(join(to, 'c'), 'x');
  assert.deepEqual([readFileSync(join(root, 'a/b.txt'), 'utf8'), readFileSync(join(to, 'a/b.txt'), 'utf8'), readlinkSync(join(to, 'c'))], ['b', 'x', 'a/b.txt']);
  const outer = project('sub').root, lib = join(dir, 'sub-lib');
  put(join(lib, 'x.txt'), 'x'); symlinkSync('x.txt', join(lib, 'y')); git(lib, 'init', '-q'); git(lib, 'add', '-A'); git(lib, 'commit', '-qm', 'x');
  git(outer, 'submodule', '--quiet', 'add', lib, 'vendor/lib'); symlinkSync(join(outer, 'vendor/lib/y'), join(outer, 'into'));
  const copy = join(dir, 'sub-copy'); mkdirSync(copy); copySources(outer, copy); writeFileSync(join(copy, 'into'), 'new');
  assert.deepEqual([readFileSync(join(outer, 'vendor/lib/x.txt'), 'utf8'), readFileSync(join(copy, 'vendor/lib/x.txt'), 'utf8')], ['x', 'new']);
});

test('--out по ссылке внутрь проекта, файл и занятый каталог — отказ; ссылка наружу — работает', () => {
  const { root, at } = project('out'), next = release('out-new', '1.1.0'), alias = join(dir, 'alias'), real = join(dir, 'real-out');
  symlinkSync(root, alias); put(join(dir, 'busy/x'), ''); put(join(dir, 'plain-file'), ''); mkdirSync(real); symlinkSync(real, join(dir, 'to-real')); symlinkSync(join(dir, 'нет-такого'), join(dir, 'to-nowhere'));
  const was = state(root);
  for (const [x, why] of [[join(alias, 'new/deep'), /вне проекта/], [join(dir, 'busy'), /не пуст/], [join(dir, 'plain-file'), /не каталог/], [join(dir, 'to-nowhere'), /никуда не ведёт/]] as const) {
    const r = attempt(at, '--try', next, '--quick', '--out', x);
    assert.deepEqual([r.code, r.diagnostics[0].code], [1, 'cli.option']); assert.match(r.diagnostics[0].message, why);
  }
  assert.equal(attempt(at, '--try', next, '--quick', '--out', join(dir, 'to-real')).code, 0);
  assert.deepEqual([existsSync(join(real, 'report.json')), state(root)], [true, was]);
});

test('прежняя версия пишет кеш в node_modules копии, а не проекта', () => {
  const { at } = project('cache'), old = join(dir, 'cache-old/bin.js');
  mkdirSync(join(at, 'node_modules/.cache')); writeFileSync(old, readFileSync(old, 'utf8').replace("if (cmd === 'version')", "fs.mkdirSync('node_modules/.cache', { recursive: true }); fs.writeFileSync('node_modules/.cache/x', '');\nif (cmd === 'version')"));
  assert.equal(attempt(at, '--try', release('cache-new', '1.1.0'), '--quick').code, 0);
  assert.deepEqual(readdirSync(join(at, 'node_modules/.cache')), []);
});

test('прерывание: временная копия удалена, вызванная программа остановлена, исходное прежнее', async () => {
  const { root, at } = project('stop'), next = release('stop-new', '1.1.0', `if (cmd === 'gen') { fs.writeFileSync(${JSON.stringify(join(dir, 'pid'))}, process.pid + ' ' + process.cwd()); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000); }`), was = state(root);
  const child = spawn(process.execPath, [join(TOOLS, 'src/upgrade.ts'), '--try', next, '--quick'], { cwd: at, stdio: 'ignore' }), ended = new Promise<number | null>(ok => child.on('close', ok));
  while (!existsSync(join(dir, 'pid')) || !readFileSync(join(dir, 'pid'), 'utf8').includes(' ')) await new Promise(ok => setTimeout(ok, 50));
  const [pid, copy] = readFileSync(join(dir, 'pid'), 'utf8').split(' ');
  child.kill('SIGTERM');
  assert.equal(await ended, 143);
  await new Promise(ok => setTimeout(ok, 200));
  assert.throws(() => process.kill(+pid, 0));
  assert.deepEqual([existsSync(copy), state(root)], [false, was]);
});

test('migrate: любой сбой останавливает пробу до генерации', () => {
  const { root, at } = project('migrate'), was = state(root);
  const cases: [string, string, RegExp][] = [
    ['запись упала', `if (w) doc({ diagnostics: [{ code: 'error', severity: 'error', message: 'не записалось' }] }, 1); doc({ result: { changes: ['x'] } });`, /не записалось/],
    ['код 1 с хорошим отчётом', `if (w) { console.log(JSON.stringify({ ok: true, diagnostics: [], result: { written: true } })); process.exit(1); } doc({ result: { changes: ['x'] } });`, /правки не записаны \(код 1\)/],
    ['код 0 с ok=false', `console.log(JSON.stringify({ ok: false, diagnostics: [] })); process.exit(0);`, /просмотр не прошёл/],
    ['пусто', `process.exit(0);`, /не дал отчёта/],
    ['обрывок', `console.log('{"ok": tr'); process.exit(1);`, /не дал отчёта/],
    ['written=false', `doc({ result: { changes: ['x'], written: false } });`, /правки не записаны/],
    ['правки остались', `doc({ result: { changes: ['x', 'y'], written: w } });`, /находит ещё 2/],
  ];
  for (const [i, [name, code, why]] of cases.entries()) {
    const r = attempt(at, '--try', release(`migrate-${i}`, '1.1.0', `if (cmd === 'migrate' && a[0] === 'addresses') { const w = a.includes('--write'); ${code} }`), '--quick');
    assert.deepEqual([r.ok, r.code, r.of.migrate?.status, r.of.gen, r.of.check], [false, 1, 'problem', undefined, undefined], `${name}: ${JSON.stringify(r)}`);
    assert.match(r.of.migrate.details.join('\n'), why, name);
  }
  assert.equal(state(root), was);
});

test('migrate: вопросы — решение человека, незнакомый переход — не сбой', async () => {
  const doc = (o: object, code = 0) => ({ code, out: JSON.stringify({ ok: !code, diagnostics: [], ...o }) }), calls: string[] = [];
  const asked = await transition('addresses', async id => { calls.push(id); return doc({ diagnostics: [{ code: 'migrate.question', severity: 'warning', message: 'какая?' }], result: { changes: ['x'] } }); });
  assert.deepEqual([asked.status, calls], ['decision', ['migrate-addresses']]);
  const old = 'specscript migrate <ids|strict> [--write] — разовые переходы проекта\n';
  assert.equal((await transition('addresses', async () => ({ code: 1, out: old }))).status, 'ok');
  assert.equal((await transition('strict', async () => ({ code: 1, out: old }))).status, 'problem');
  assert.deepEqual([unknownTransition('strict', '    specscript <ir|check|gen> — каждый день'), unknownTransition('strict', 'Error: Cannot find module'), unknownTransition('strict', '')], [true, false, false]);
});

test('migrate: журнал в отчёте — того шага, который не прошёл', async () => {
  const doc = (o: object, code = 0) => ({ code, out: JSON.stringify({ ok: !code, diagnostics: [], ...o }) }), todo = doc({ result: { changes: ['x'], written: true } });
  for (const name of ['decorators', 'strict', 'addresses']) for (const [at, id] of [`migrate-${name}`, `migrate-${name}-write`, `migrate-${name}-again`].entries())
    for (const broken of [doc({}, 1), { code: 0, out: '{' }]) {
      const calls: string[] = [], r = await transition(name, async x => { calls.push(x); return calls.length === at + 1 ? broken : todo; });
      assert.deepEqual([r.status, r.log, calls.at(-1)], ['problem', id, id]);
    }
  const left = await transition('strict', async () => todo);   // запись прошла, а правки остались
  assert.deepEqual([left.status, left.log], ['problem', 'migrate-strict-again']);
});

test('migrate: запись не прошла — в отчёте журнал записи, генерации нет; адрес пакета — без токена', () => {
  const { at } = project('review-log');
  const next = release('review-log-next', '1.1.0', `
if (cmd === 'migrate' && a[0] === 'addresses') {
  if (a.includes('--write')) doc({ diagnostics: [{ code: 'error', severity: 'error', message: 'write failed' }] }, 1);
  doc({ result: { changes: ['x'] } });
}
`);
  const pkg = join(at, 'package.json'), p = JSON.parse(readFileSync(pkg, 'utf8')), was = p.devDependencies['@specdev/specscript'];
  writeFileSync(pkg, JSON.stringify({ ...p, devDependencies: { ...p.devDependencies, '@specdev/specscript': 'git+https://u:MARK@h.invalid/spec-script.git#npm-latest' } }));
  const out = join(dir, 'review-report'), r = attempt(at, '--try', next, '--quick', '--out', out), text = readFileSync(join(out, 'report.json'), 'utf8');
  assert.deepEqual([r.of.migrate.status, r.of.migrate.log, r.of.gen], ['problem', 'logs/migrate-addresses-write.txt', undefined]);
  assert.match(readFileSync(join(out, r.of.migrate.log), 'utf8'), /write failed/);
  assert.equal(JSON.parse(text).steps.find((x: any) => x.id === 'migrate').log, r.of.migrate.log);
  assert.deepEqual([JSON.parse(text).from, JSON.stringify(r).includes('MARK'), typeof was], ['git+https://h.invalid/spec-script.git#npm-latest', false, 'string']);
});
