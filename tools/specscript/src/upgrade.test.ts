// specscript upgrade --try: что копируется, что ставится, порядок шагов, решения и отказы; исходный каталог не меняется.
// Выпуски здесь поддельные (сценарий на Node вместо инструментов): сети не нужно. node --test src/upgrade.test.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { groupOf, sources, specOf } from './upgrade.ts';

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
if (cmd === 'migrate' && a[0] === 'strict') { if (a.includes('--write')) fs.writeFileSync('profile.yaml', 'переведено\\n'); doc({ result: { changes: [{}], retired: [], written: a.includes('--write') } }); }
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
