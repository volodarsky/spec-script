// specscript doctor: расхождения версий, рантайма, генерации, миграций, отчётов и плагина; проект не меняется. node --test src/doctor.test.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { LOADED, configDirs, jsonc, opencode } from './doctor-opencode.ts';
import { atLeast, lockedVersion, plugin, taggedVersion } from './doctor.ts';
import { hideCredentials, publicSpec, sourceOf } from './package-spec.ts';

const TOOLS = join(import.meta.dirname, '..'), VERSION = JSON.parse(readFileSync(join(TOOLS, 'package.json'), 'utf8')).version;
const dir = mkdtempSync(join(tmpdir(), 'specscript-doctor-')), none = join(dir, 'no-claude');
after(() => rmSync(dir, { recursive: true, force: true }));
const cli = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, CLAUDE_CONFIG_DIR: none, CLAUDE_PLUGIN_ROOT: '', XDG_CONFIG_HOME: none, [LOADED]: '' } });
const doctor = (cwd: string, ...args: string[]) => {
  const d = JSON.parse(cli(cwd, 'doctor', '--json', ...args).stdout);
  return { ...d, of: Object.fromEntries((d.result?.items ?? []).map((x: any) => [x.id, x])) };
};
const print = (root: string) => { const out: string[] = []; const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) if (e.name !== 'node_modules') { const p = join(d, e.name); if (e.isDirectory()) walk(p); else out.push(`${p} ${statSync(p).mtimeMs} ${statSync(p).size}`); } }; walk(root); return out.sort(); };

test('номера версий: запись выпуска, архив, lock-файл разных форматов, ссылка на папку', () => {
  assert.deepEqual(['github:a/b#npm-v1.2.3', 'file:../specscript-1.2.3.tgz', 'file:../tools', 'github:a/b#npm-latest', undefined].map(taggedVersion), ['1.2.3', '1.2.3', undefined, undefined, undefined]);
  const at = 'node_modules/@specdev/specscript';
  assert.deepEqual(lockedVersion({ packages: { [at]: { version: '1.0.0', resolved: 'git+ssh://x#0123' } } }), { version: '1.0.0' });
  assert.deepEqual(lockedVersion({ dependencies: { '@specdev/specscript': { version: '1.0.1' } } }), { version: '1.0.1' });
  // номер у папки npm не обновляет: сверять его с установленным — ложная тревога
  assert.deepEqual(lockedVersion({ packages: { [at]: { link: true, resolved: '../tools' }, '../tools': { version: '0.1.0' } } }), { link: '../tools' });
  assert.equal(lockedVersion({ packages: {} }), undefined);
  assert.deepEqual([atLeast('1.27.4', '1.27'), atLeast('1.26.9', '1.27.0'), atLeast('1.27', '1.27.0'), atLeast('1.9.0', '1.10.0')], [true, false, true, false]);
});

test('исправный проект — без ошибок, расхождения названы поимённо, проект не меняется', () => {
  const root = join(dir, 'lab');
  const lab = join(TOOLS, '../lab');
  cpSync(lab, root, { recursive: true, filter: p => !/\/(node_modules|html)(\/|$)/.test(p.slice(lab.length)) });
  mkdirSync(join(root, 'node_modules/@specdev'), { recursive: true }); symlinkSync(TOOLS, join(root, 'node_modules/@specdev/specscript'), 'dir');
  const mod = join(root, 'go/go.mod'); writeFileSync(mod, readFileSync(mod, 'utf8').replace(/(replace specdev\/specscript\S* => )\S*?runtime/g, '$1../node_modules/@specdev/specscript/runtime'));
  const was = print(root), d = doctor(root);
  assert.equal(d.ok, true, JSON.stringify(d.diagnostics));
  assert.deepEqual(['lock', 'installed', 'running', 'runtime', 'model', 'generated', 'tests', 'migrations', 'plugin', 'plugin-opencode'].map(x => d.of[x].status), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'none', 'none']);
  assert.deepEqual([d.of.package.status, d.diagnostics.map((x: any) => [x.code, x.field])], ['unknown', [['doctor.unknown', 'package']]]);
  assert.deepEqual(print(root), was);

  // package.json и lock-файл — другой выпуск; сценарии изменились; копия рантайма правлена
  const pkg = join(root, 'package.json'); writeFileSync(pkg, readFileSync(pkg, 'utf8').replace(/"file:[^"]*"/, '"github:x/y#npm-v1.0.0"'));
  writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ packages: { 'node_modules/@specdev/specscript': { version: '0.9.0' } } }));
  const scenario = join(root, 'spec/label.scenarios.yaml'); writeFileSync(scenario, readFileSync(scenario, 'utf8') + '\n# правка\n');
  assert.equal(cli(root, 'vendor-runtime').status, 0);
  const copy = join(root, 'go/third_party/specscript/specrt/specrt.go'); writeFileSync(copy, readFileSync(copy, 'utf8') + '\n// правка\n');
  const b = doctor(root);
  assert.equal(b.ok, false);
  assert.deepEqual(['package', 'lock', 'installed', 'running', 'runtime', 'generated', 'tests'].map(x => b.of[x].status), ['ok', 'problem', 'problem', 'problem', 'problem', 'ok', 'problem'], JSON.stringify(b.result.items));
  assert.equal(b.of.lock.found, '0.9.0, а в package.json 1.0.0');
  assert.match(b.of.runtime.found, /другое содержимое: specrt\/specrt\.go/);
  assert.match(b.of.tests.found, /сценарии изменились/);

  // модель изменилась: Go устарел, а о миграциях по устаревшему судить нельзя
  const label = join(root, 'tsp/label.tsp'), text = readFileSync(label, 'utf8'), changed = text.replace(/^model Label \{/m, 'model Label {\n  @label("пометка") note?: string;');
  assert.notEqual(changed, text); writeFileSync(label, changed);
  const c = doctor(root);
  assert.deepEqual(['model', 'generated', 'migrations'].map(x => c.of[x].status), ['ok', 'problem', 'unknown'], JSON.stringify(c.result.items));
  writeFileSync(label, text + '\nmodel {');
  const e = doctor(root, '--report', 'package.json');
  assert.deepEqual(['model', 'generated', 'tests', 'migrations', 'report'].map(x => e.of[x].status), ['problem', 'unknown', 'unknown', 'unknown', 'unknown']);
  assert.match(cli(root, 'doctor').stdout, /✖ Модель: .* → npx specscript ir/);
});

test('плагин: установленная и загруженная версии — разные сведения; незнание не выдаётся за порядок', () => {
  const config = join(dir, 'claude'), root = join(dir, 'plugin');
  mkdirSync(join(config, 'plugins'), { recursive: true }); mkdirSync(join(root, '.claude-plugin'), { recursive: true });
  const installed = (version?: string) => writeFileSync(join(config, 'plugins/installed_plugins.json'), JSON.stringify({ plugins: { 'specscript@spec-dev': [{ scope: 'user', version }], 'other@x': [{ version: '9' }] } }));
  const loaded = (name: string, version: string) => writeFileSync(join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name, version }));
  const see = (at: string | undefined = '') => plugin('1.5.0', config, at).map(x => x.status);
  installed('1.5.0'); loaded('specscript', '1.4.0');
  assert.deepEqual([see(), see(root)], [['ok', 'unknown'], ['ok', 'problem']]);
  installed('1.4.0'); assert.deepEqual(see(root), ['problem', 'ok']);
  loaded('other', '1.4.0'); assert.deepEqual(see(root), ['problem', 'unknown']);   // процесс загрузил чужой плагин
  installed(); assert.equal(see()[0], 'unknown');
  assert.deepEqual(plugin('1.5.0', none, '').map(x => x.status), ['none']);
});

test('плагин OpenCode: адрес с тегом, папка, ветка; загруженную версию сообщает сам плагин', async () => {
  const home = join(dir, 'opencode'), local = join(home, 'tools'), path = join(home, 'opencode.jsonc');
  mkdirSync(local, { recursive: true });
  const set = (...plugins: unknown[]) => writeFileSync(path, `// мои настройки\n{ "$schema": "https://x/y", /* , } */ "plugins": ${JSON.stringify(plugins).replace(/]$/, ',]')}, }`);
  const see = (loaded = '') => opencode('1.5.0', [home], loaded).map(x => [x.id.replace('plugin-opencode', '') || 'connected', x.status]);
  const tag = (v: string) => `github:volodarsky/spec-script#npm-${v}`;
  set('github:a/other#npm-v1.0.0', tag('v1.5.0'));
  assert.deepEqual([see(), see('1.5.0'), see('1.4.0')], [[['connected', 'ok'], ['-loaded', 'unknown']], [['connected', 'ok'], ['-loaded', 'ok']], [['connected', 'ok'], ['-loaded', 'problem']]]);
  set([tag('v1.4.0'), { updates: false }]); assert.deepEqual(see('1.4.0'), [['connected', 'problem'], ['-loaded', 'ok']]);
  // ветка: номера в адресе нет
  set(tag('latest')); assert.deepEqual([see(), see('1.5.0'), see('1.4.0')], [[['connected', 'unknown']], [['-loaded', 'ok']], [['-loaded', 'problem']]]);
  writeFileSync(join(local, 'package.json'), JSON.stringify({ name: '@specdev/specscript', version: '1.5.0' }));
  set('./tools'); assert.deepEqual(see('1.5.0'), [['connected', 'ok'], ['-loaded', 'ok']]);
  writeFileSync(join(local, 'package.json'), JSON.stringify({ name: 'other', version: '1.5.0' })); assert.deepEqual(see(), [['connected', 'none']]);
  set(); assert.deepEqual(see(), [['connected', 'none']]);
  writeFileSync(path, '{'); assert.deepEqual(see(), [['connected', 'unknown']]);
  assert.deepEqual(opencode('1.5.0', [none], '').map(x => x.status), ['none']);
  // подключён и в общих настройках, и в проекте: OpenCode загружает первую версию по порядку — общие, проект, .opencode
  const project = join(dir, 'opencode-project');
  mkdirSync(project, { recursive: true });
  set(tag('v1.5.0')); writeFileSync(join(project, 'opencode.json'), JSON.stringify({ plugins: [tag('v1.4.0')] }));
  const twice = opencode('1.5.0', [home, project], '1.5.0');
  assert.deepEqual(twice.map(x => x.status), ['problem', 'ok']);
  assert.match(twice[0].found, /1\.5\.0 \(.*opencode\.jsonc\) и 1\.4\.0 \(.*opencode\.json\) — OpenCode загружает первую/);
  writeFileSync(join(project, 'opencode.json'), JSON.stringify({ plugins: [tag('v1.5.0')] }));
  assert.deepEqual(opencode('1.5.0', [home, project], '1.5.0').map(x => x.status), ['ok', 'ok']);
  assert.deepEqual(configDirs({ XDG_CONFIG_HOME: '/x' } as any).map(d => d.replace(process.cwd(), '.')), ['/x/opencode', '.', './.opencode']);
  // адрес без номера: ни логина, ни токена, ни параметров в выводе
  for (const at of ['git+https://user:MARK@example.invalid/x/spec-script.git#npm-latest', 'https://example.invalid/x/spec-script.git?token=MARK#MARK', '@specdev/specscript@MARK', { package: 'git+ssh://MARK@h/x/spec-script#MARK' }]) {
    set(at); const items = opencode('1.5.0', [home], '');
    assert.deepEqual([items[0].status, JSON.stringify(items).includes('MARK')], ['unknown', false], JSON.stringify(items));
    assert.match(items[0].found, /^из (репозитория git|реестра npm) — без номера версии/);
  }
  assert.deepEqual(jsonc('{"a":"// ,] \\" /*",}'), { a: '// ,] " /*' });

  // плагин добавляет в окружение команд свою версию; у прежнего OpenCode места для этого нет
  const { default: plugin } = await import('../opencode/plugin.ts');
  const env: Record<string, string> = {}, ctx = (shell?: unknown) => ({ skill: { transform() {} }, command: { transform() {} }, shell }) as any;
  await plugin.setup(ctx({ hook: async (name: string, f: (x: any) => void) => { assert.equal(name, 'create.before'); f({ env }); } }));
  assert.deepEqual(env, { [LOADED]: VERSION });
  await plugin.setup(ctx());
});

test('вне проекта и с неверным ключом — отказ', () => {
  const empty = join(dir, 'empty'); mkdirSync(empty);
  assert.equal(doctor(empty).of.project.status, 'problem');
  assert.equal(doctor(empty, '--fix').diagnostics[0].code, 'cli.option');
  assert.equal(VERSION, doctor(empty).of.running.found.split(',')[0]);
});

test('адрес пакета в отчётах: без логина, параметров и непонятного хвоста', () => {
  const to = Object.fromEntries(['git+https://u:MARK@h.x/a/b.git#npm-v1.2.3', 'https://MARK@h.x/a.tgz?sig=MARK', 'git+ssh://git@h.x/a/b.git#MARK', 'github:a/b#npm-v1.2.3', 'github:MARK@a/b', 'file:/tmp/a b?c#d', '../x', '1.2.3', '--save-dev'].map(x => [x, publicSpec(x)]));
  assert.deepEqual(Object.values(to), ['git+https://h.x/a/b.git#npm-v1.2.3', 'https://h.x/a.tgz', 'git+ssh://h.x/a/b.git#…', 'github:a/b#npm-v1.2.3', 'github:a/b', 'file:/tmp/a b?c#d', '../x', '1.2.3', '--save-dev']);
  assert.equal(hideCredentials(`npm error fetch "https://u:MARK@h.x/a.git?t=MARK" ssh://git@h.x/b see https://docs.x/a#b`), 'npm error fetch "https://***@h.x/a.git?***" ssh://***@h.x/b see https://docs.x/a#b');
  assert.deepEqual(['git@h:a/b', 'http://h/x.tgz', '~/x', 'latest'].map(sourceOf), ['из репозитория git', 'архив по ссылке', 'папка или архив на диске', 'из реестра npm']);
});
