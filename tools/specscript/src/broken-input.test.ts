// Повреждённый профиль и сценарии (D1 плана 1.78): у каждой команды с --json — один документ, код выхода сходится с ok, а причина — место в файле, а не
// внутренняя ошибка. Берётся ветклиника и портится один узел. node --test src/broken-input.test.ts; длинный прогон — BROKEN_CASES=400 BROKEN_SEED=7.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { parse, stringify } from 'yaml';
import { profileProblems } from './profile-shape.ts';

const TOOLS = join(import.meta.dirname, '..'), CLINIC = join(TOOLS, '../../examples/vetclinic'), root = mkdtempSync(join(tmpdir(), 'specscript-broken-'));
const CASES = Number(process.env.BROKEN_CASES ?? 24), SEED = Number(process.env.BROKEN_SEED ?? 1), WORKERS = 4;
const COMMANDS = [['explain', 'Invoice.Pay'], ['impact', 'Invoice.paid'], ['diff', '--base', 'HEAD'], ['e2e', '--list']], SPEC = 'spec/invoice.scenarios.yaml';
type Result = { code: number; out: string; err: string };
const run = (dir: string, a: string[]) => new Promise<Result>(ok => execFile(process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...a], { cwd: dir, maxBuffer: 1 << 26 }, (e, out, err) => ok({ code: e ? Number(e.code) : 0, out, err })));
const INTERNAL = /Cannot (read|use|convert)|is not (a function|iterable|defined)|\[object|undefined|Error:/;
/** Что не так с ответом команды; нет — undefined. */
function flaw(r: Result): string | undefined {
  let j: any;
  try { j = JSON.parse(r.out); } catch { return `не JSON: ${(r.err || r.out).slice(0, 300)}`; }
  if (j.ok !== (r.code === 0)) return `ok ${j.ok}, а код ${r.code}`;
  if (!j.ok && !j.diagnostics?.length) return 'отказ без причины';
  const inner = j.diagnostics?.find((d: any) => INTERNAL.test(d.message));
  return inner && `внутренняя ошибка: ${inner.message}`;
}
const project = (name: string) => {
  const dir = join(root, name);
  mkdirSync(join(dir, 'node_modules/@specdev'), { recursive: true });
  for (const d of ['tsp', 'spec', 'profile.yaml', 'package.json', 'go', 'out/model.ir.json']) cpSync(join(CLINIC, d), join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  return dir;
};
const git = (dir: string, ...a: string[]) => new Promise<void>((ok, no) => execFile('git', ['-c', 'user.name=t', '-c', 'user.email=t@invalid', ...a], { cwd: dir }, e => (e ? no(e) : ok())));
const dirs: string[] = [];
before(async () => { for (let i = 0; i < WORKERS; i++) { const d = project(`w${i}`); await git(d, 'init', '-q'); await git(d, 'add', '-A'); await git(d, 'commit', '-qm', 'x'); dirs.push(d); } });
after(() => rmSync(root, { recursive: true, force: true }));
/** Каждый случай — на своей команде, по копии проекта на поток. */
async function each<T>(list: T[], f: (dir: string, x: T) => Promise<void>) { let at = 0; await Promise.all(dirs.map(async d => { while (at < list.length) await f(d, list[at++]); })); }

test('исправный проект и сломанный YAML профиля: ответ — один JSON', { timeout: 240_000 }, async () => {
  await each(COMMANDS, async (dir, c) => {
    const good = await run(dir, [...c, '--json']);
    assert.deepEqual([flaw(good), good.code], [undefined, 0], `${c.join(' ')}: ${good.out.slice(0, 400)}`);
    const was = readFileSync(join(dir, 'profile.yaml'), 'utf8');
    for (const [text, at] of [['a: [\n b: }', /^profile\.yaml: /], [was.replace('fields: [color, specialMarks]', 'fields: [color, null]'), /^profile\.yaml: storage\.tables\.Pet\.extra\.fields\.1 — нужна строка, а здесь пусто$/]] as const) {
      assert.notEqual(text, was);
      writeFileSync(join(dir, 'profile.yaml'), text);
      const bad = await run(dir, [...c, '--json']);
      assert.deepEqual([flaw(bad), bad.code], [undefined, 1], `${c.join(' ')}: ${bad.err.slice(0, 400)}`);
      const d = JSON.parse(bad.out).diagnostics[0];
      assert.deepEqual([d.code, d.location?.file], ['profile.invalid', 'profile.yaml'], c.join(' '));
      assert.match(d.message, at);
    }
    writeFileSync(join(dir, 'profile.yaml'), was);
  });
});

test('один испорченный узел профиля или сценариев: не внутренняя ошибка', { timeout: 1_800_000 }, async () => {
  const all: { file: string; at: string; text: string }[] = [];
  for (const file of ['profile.yaml', SPEC]) {
    const doc = parse(readFileSync(join(CLINIC, file), 'utf8'));
    const walk = (x: any, at: string[]) => {
      if (at.length) for (const v of [null, 1, 'x', [], {}, [null]]) { const q = structuredClone(doc); let o = q; for (const k of at.slice(0, -1)) o = o[k]; o[at.at(-1)!] = v; all.push({ file, at: `${at.join('.')} = ${JSON.stringify(v)}`, text: stringify(q) }); }
      if (x && typeof x === 'object' && at.length < 7) for (const k of Object.keys(x).slice(0, Array.isArray(x) ? 3 : 99)) walk(x[k], [...at, k]);
    };
    walk(doc, []);
  }
  // половина — профиль: его читают все команды
  let a = SEED >>> 0; const rnd = (n: number) => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return Math.floor(a / 2 ** 32 * n); };
  const files = [all.filter(x => x.file === 'profile.yaml'), all.filter(x => x.file === SPEC)];
  const list = Array.from({ length: CASES }, (_, i) => ({ ...files[i % 2][rnd(files[i % 2].length)], command: COMMANDS[(i >> 1) % COMMANDS.length] })), found: string[] = [];
  await each(list, async (dir, x) => {
    const was = readFileSync(join(dir, x.file), 'utf8');
    writeFileSync(join(dir, x.file), x.text);
    const f = flaw(await run(dir, [...x.command, '--json']));
    writeFileSync(join(dir, x.file), was);
    if (f) found.push(`${x.command.join(' ')}: ${x.file} ${x.at}\n    ${f}`);
  });
  assert.deepEqual(found, [], `BROKEN_SEED=${SEED} BROKEN_CASES=${CASES}\n${found.join('\n')}`);
});

test('форма профиля: примеры репозитория проходят, пустой ключ — как отсутствующий, место названо', () => {
  for (const p of [CLINIC, join(TOOLS, '../lab')]) assert.deepEqual(profileProblems(parse(readFileSync(join(p, 'profile.yaml'), 'utf8'))), []);
  for (const [text, want] of [
    ['', []], ['storage:', []], ['storage: { tables: }', []], ['незнакомый: 1', []], ['render: { css: a.css }', []], ['render: { css: [a.css] }', []],
    ['1', ['профиль — нужен объект, а здесь 1']], ['storage: []', ['storage — нужен объект, а здесь список']],
    ['storage: { tables: { Pet: } }', ['storage.tables.Pet — нужен объект, а здесь пусто']],
    ['storage: { tables: { Pet: { arrays: a, extra: { fields: 1 } } } }', ['storage.tables.Pet.arrays — нужен список, а здесь строка', 'storage.tables.Pet.extra.fields — нужен список или объект, а здесь 1']],
    ['render: { css: [1] }', ['render.css.0 — нужна строка, а здесь 1']], ['events: { topics: { A: [] } }', ['events.topics.A — нужен строка или объект, а здесь список']],
  ] as [string, string[]][]) assert.deepEqual(profileProblems(parse(text) ?? {}), want, text);
});

test('команды, которые собирают модель без вывода, при ошибке в ней называют причину', async () => {
  const dir = project('silent'), file = join(dir, 'tsp/main.tsp');
  writeFileSync(file, readFileSync(file, 'utf8') + '\nmodel Broken { x: NoSuchType; }\n');
  for (const a of [['render'], ['evolve'], ['seed'], ['migrate', 'ids']]) {
    const r = await run(dir, a);
    assert.notEqual(r.code, 0, a.join(' '));
    assert.match(r.err, /main\.tsp:\d+.*NoSuchType/, a.join(' '));
    assert.equal(r.out, '', a.join(' '));
  }
});

test('render: сценарий на операцию, которой нет в модели, — причина, а не внутренняя ошибка', async () => {
  const dir = project('renamed'), file = join(dir, SPEC);
  writeFileSync(file, readFileSync(file, 'utf8').replace(/\bPay: \{/, 'PayOld: {'));
  const r = await run(dir, ['render']);
  assert.equal(r.code, 1);
  assert.match(r.out + r.err, /✖ spec\/invoice\.scenarios\.yaml: [\w/-]+: в модели нет команды PayOld/);
  assert.doesNotMatch(r.out + r.err, INTERNAL);
});

test('опечатка во флаге или лишний аргумент: отказ до любой работы, проект не тронут', async () => {
  const dir = project('flags'), before = readFileSync(join(dir, 'go/zz_generation.json'), 'utf8');
  for (const [a, want] of [[['evolve', '--chek'], /неизвестная опция: --chek\n.*evolve \[--check/], [['evolve', '--wirte', 'x'], /--wirte/], [['evolve', '--json'], /--json/], [['evolve', 'add_x'], /лишний аргумент: add_x/], [['evolve', '--check', '--write', 'x'], /--check — без других/],
    [['evolve', '--write', 'x', '--impl', 'y'], /по одной/], [['evolve', '--write', '--impl'], /у --write нет значения/], [['seed', 'a.yaml', '--wirte', 'x'], /--wirte/], [['gen', '--force'], /--force/], [['vendor-runtime', '--chek'], /--chek/], [['migrate', 'ids', '--wirte'], /--wirte/], [['init', 'd', 'n', 'm', '--godir', 'x'], /--godir/]] as [string[], RegExp][]) {
    const r = await run(dir, a);
    assert.deepEqual([r.code, r.out], [1, ''], a.join(' '));
    assert.match(r.err, want, a.join(' '));
  }
  assert.deepEqual([readFileSync(join(dir, 'go/zz_generation.json'), 'utf8'), existsSync(join(dir, 'go/third_party'))], [before, false]);
});
