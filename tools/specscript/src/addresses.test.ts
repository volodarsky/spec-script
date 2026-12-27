// Устойчивые адреса (этап B): правка соседей адрес не меняет, исключение не достаётся другой проверке, имена не влияют
// на поведение. node --test src/addresses.test.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadIR, type IR } from './lib.ts';
import { addressId, ambiguousAddresses, formerAddresses, isNumbered, siteAddresses } from './addresses.ts';
import { planDiff } from './plan-diff.ts';

const TOOLS = join(import.meta.dirname, '..');
const dirs: string[] = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

type Parts = { params?: string; guards?: string[]; branches?: string[]; read?: string[] };
const GUARDS = ['@guard("input.n > 0", Bad)', '@guard("self.size > 0", Small)'];
const BRANCHES = ['@branch(#{ when: "input.n > 5", to: St.Closed })', '@branch(#{ to: St.Open })'];
const model = ({ params = '@atMost(9, Many) n: int32', guards = GUARDS, branches = BRANCHES, read = ['@readGuard("self.size > 0")'] }: Parts) => `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Clerk, System }
enum St { Draft, Open, Closed }
@error model Bad {}
@error model Small {}
@error model Many {}
@error model New {}
@aggregate @initial(St.Draft) @terminal(St.Closed)
@sample(#{ id: "d-1", size: 5 })
${read.join('\n')}
model Doc { id: string; size: int32; @status status: St; }
@commands(Doc) interface C {
  @by(Actor.Clerk) @from(St.Draft)
  ${[...guards, ...branches].join('\n  ')}
  Move(${params}): void;
}
`;
const SCENARIOS = `title: t
sections: { s: { title: Раздел } }
scenarios:
 - { id: s/open, section: s, title: a, given: { Doc: { id: d-1, status: Draft, size: 5 } }, when: { Move: { n: 1 }, by: Clerk }, then: { Doc: { status: Open } } }
 - { id: s/close, section: s, title: b, given: { Doc: { id: d-1, status: Draft, size: 5 } }, when: { Move: { n: 7 }, by: Clerk }, then: { Doc: { status: Closed } } }
`;
function project(parts: Parts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-addresses-'));
  dirs.push(dir);
  for (const d of ['tsp', 'spec', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\n');
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), SCENARIOS);
  write(dir, parts);
  return dir;
}
const write = (dir: string, parts: Parts) => writeFileSync(join(dir, 'tsp/main.tsp'), model(parts));
const cli = (dir: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...args], { cwd: dir, encoding: 'utf8' });
  return { ok: r.status === 0, out: r.stdout + r.stderr, json: () => JSON.parse(r.stdout) };
};
function irOf(parts: Parts): IR {
  const dir = project(parts), r = cli(dir, 'ir');
  assert.ok(r.ok, r.out);
  return loadIR(join(dir, 'out/model.ir.json')) as IR;
}
// выражение -> адрес: сравнение «та же проверка — тот же адрес»
const byExpr = (ir: IR) => {
  const a = siteAddresses(ir), d = ir.aggregates.Doc, c = d.commands.Move;
  return Object.fromEntries([...(d.read?.guards ?? []).map((e, i) => [`read ${e}`, a.get(`Doc.@readGuard#${i}`)]),
    ...(c.guards ?? []).map((g, i) => [g.expr, a.get(`Doc.Move.@guard#${i}`)]),
    ...c.branches.map((b, i) => [`branch ${b.when ?? 'else'}`, a.get(`Doc.Move#${i}`)])]);
};

test('адрес: код ошибки, параметр, статус ветки; вставка, удаление и перестановка соседей его не меняют', () => {
  const base: Record<string, string | undefined> = byExpr(irOf({}));
  assert.deepEqual({ ...base }, { 'read self.size > 0': 'Doc.@readGuard', 'input.n <= 9': 'Doc.Move.@guard.n.Many', 'input.n > 0': 'Doc.Move.@guard.Bad',
    'self.size > 0': 'Doc.Move.@guard.Small', 'branch input.n > 5': 'Doc.Move.@branch.Closed', 'branch else': 'Doc.Move.@branch.else' });
  for (const parts of [
    { guards: ['@guard("input.n != 3", New)', ...GUARDS] }, { guards: [...GUARDS].reverse() }, { guards: GUARDS.slice(1) },
    { params: '@atLeast(-5, New) @atMost(9, Many) n: int32' }, { branches: ['@branch(#{ when: "input.n == 4" })', ...BRANCHES] },
  ]) for (const [expr, address] of Object.entries(byExpr(irOf(parts)))) if (base[expr]) assert.equal(address, base[expr], JSON.stringify(parts));
});

test('две проверки с одной ошибкой: отпечаток вместо прежнего адреса, имя возвращает устойчивый', () => {
  const twin = '@guard("self.size > 1", Bad)';
  const ir = irOf({ guards: [twin, ...GUARDS] }), now = byExpr(ir);
  assert.match(now['input.n > 0']!, /^Doc\.Move\.@guard\.Bad~[0-9a-f]{6}$/);
  assert.notEqual(now['input.n > 0'], now['self.size > 1']);
  assert.ok(!Object.values(now).includes('Doc.Move.@guard.Bad'), 'прежний адрес не достаётся никому');
  assert.deepEqual(ambiguousAddresses(ir), ['Doc.Move.@guard.Bad']);
  assert.equal(byExpr(irOf({ guards: [GUARDS[0], twin, GUARDS[1]] }))['input.n > 0'], now['input.n > 0'], 'отпечаток не зависит от порядка');
  const named = irOf({ guards: ['@guard("self.size > 1", Bad, "big")', ...GUARDS], read: ['@readGuard("self.size > 0", "own")', '@readGuard("self.size > 1")'],
    branches: ['@branch(#{ name: "huge", when: "input.n > 7", to: St.Closed })', ...BRANCHES] });
  assert.deepEqual(ambiguousAddresses(named), []);
  const n = byExpr(named);
  assert.deepEqual([n['self.size > 1'], n['input.n > 0'], n['read self.size > 0'], n['read self.size > 1'], n['branch input.n > 7'], n['branch input.n > 5']],
    ['Doc.Move.@guard.big', 'Doc.Move.@guard.Bad', 'Doc.@readGuard.own', 'Doc.@readGuard', 'Doc.Move.@branch.huge', 'Doc.Move.@branch.Closed']);
});

test('два ограничения параметра с одной ошибкой: вид в адресе, выражение на адрес не влияет; прежний отпечаток переводится', () => {
  const twins = (from: number, to: number) => `@atLeast(${from}, Many) @atMost(${to}, Many) n: int32, @atMost(5, Many) k: int32`;
  const ir = irOf({ params: twins(0, 9) }), now = byExpr(ir);
  assert.deepEqual([now['input.n >= 0'], now['input.n <= 9'], now['input.k <= 5']], ['Doc.Move.@guard.n.atLeast.Many', 'Doc.Move.@guard.n.atMost.Many', 'Doc.Move.@guard.k.Many']);
  const other = byExpr(irOf({ params: twins(1, 8) }));
  assert.deepEqual([other['input.n >= 1'], other['input.n <= 8']], [now['input.n >= 0'], now['input.n <= 9']]);
  const former = [...formerAddresses(ir)];
  assert.deepEqual(former.map(([a, b]) => [a.replace(/~[0-9a-f]{6}$/, '~'), b]), [['Doc.Move.@guard.n.Many~', now['input.n >= 0']], ['Doc.Move.@guard.n.Many~', now['input.n <= 9']]]);
  assert.equal(addressId(ir, `cmp:${former[0][0]}:0`), `cmp:${former[0][1]}:0`);
  assert.equal(addressId(ir, 'cmp:Doc.Move.@guard.n.Many~000000:0'), 'cmp:Doc.Move.@guard.n.Many~000000:0', 'другое выражение не угадывается');
  assert.deepEqual([ambiguousAddresses(ir), ambiguousAddresses(ir, true)], [[], []]);
  // один вид дважды различает только отпечаток: об этом пишет check
  const dir = project({ params: '@atMost(9, Many) @atMost(8, Many) n: int32' }), r = cli(dir, 'check');
  assert.match(r.out, /Doc\.Move\.@guard\.n\.atMost\.Many: один адрес у нескольких ограничений параметра/);
  // исключение, записанное до 1.81.0
  const old = project({ params: twins(0, 9) }), yaml = join(old, 'mutations.yaml');
  writeFileSync(yaml, `known:\n  - true:${former[1][0]} # предел\n`);
  assert.match(cli(old, 'mutate').out, /адрес теперь true:Doc\.Move\.@guard\.n\.atMost\.Many: npx specscript migrate addresses --write/);
  assert.ok(cli(old, 'migrate', 'addresses', '--write').ok);
  assert.equal(readFileSync(yaml, 'utf8'), 'known:\n  - true:Doc.Move.@guard.n.atMost.Many # предел\n');
});

test('перевод id: по номерам этой модели; мутации Go и адреса не трогаются', () => {
  const ir = irOf({});
  assert.equal(addressId(ir, 'cmp:Doc.Move.@guard#1:0'), 'cmp:Doc.Move.@guard.Bad:0');
  assert.equal(addressId(ir, 'true:Doc.@readGuard#0'), 'true:Doc.@readGuard');
  assert.equal(addressId(ir, 'cmp:Doc.Move#0.when:0'), 'cmp:Doc.Move.@branch.Closed.when:0');
  assert.equal(addressId(ir, 'true:Doc.Move.@guard#9'), undefined);
  for (const id of ['go-cmp:impl/a.go:F#1', 'cmp:Doc.Move.@effect.size:0', 'true:Doc.Move.@guard.Bad']) { assert.equal(isNumbered(id), false, id); assert.equal(addressId(ir, id), id); }
});

test('mutate: номер — ошибка с командой перехода; migrate addresses — просмотр и запись; новая проверка исключения не получает', () => {
  const dir = project(), yaml = join(dir, 'mutations.yaml');
  const text = '# пробелы\nequivalent:\n  - id: true:Doc.Move.@guard#1\n    why: "причина: остаётся" # заметка\nknown:\n  - true:Doc.Move.@guard#2 # размер\n';
  writeFileSync(yaml, text);
  const old = cli(dir, 'mutate', '--json').json();
  assert.equal(old.ok, false);
  assert.ok(old.diagnostics.some((d: any) => d.code === 'mutate.exceptions' && /migrate addresses/.test(d.message)), JSON.stringify(old.diagnostics));
  const look = cli(dir, 'migrate', 'addresses', '--json').json();
  assert.deepEqual(look.result.changes.map((c: any) => [c.line, c.before, c.after, c.expr]), [
    [3, 'true:Doc.Move.@guard#1', 'true:Doc.Move.@guard.Bad', 'input.n > 0'], [6, 'true:Doc.Move.@guard#2', 'true:Doc.Move.@guard.Small', 'self.size > 0']]);
  assert.equal(readFileSync(yaml, 'utf8'), text, 'просмотр файл не меняет');
  assert.ok(cli(dir, 'migrate', 'addresses', '--write').ok);
  assert.equal(readFileSync(yaml, 'utf8'), text.replace('@guard#1', '@guard.Bad').replace('@guard#2', '@guard.Small'));
  // вставка перед старыми: исключения остались у своих проверок, новая — новая
  write(dir, { guards: ['@guard("input.n != 3", New)', ...GUARDS] });
  const status = (d: string) => Object.fromEntries(cli(d, 'mutate', '--json').json().result.mutations.map((m: any) => [m.id, m.known ? 'known' : m.status]));
  const s = status(dir);
  assert.deepEqual([s['true:Doc.Move.@guard.Bad'], s['true:Doc.Move.@guard.Small'], s['true:Doc.Move.@guard.New']], ['equivalent', 'known', 'survived']);
  // вторая проверка с той же ошибкой: исключение не достаётся ни ей, ни старой
  write(dir, { guards: ['@guard("input.n != 3", Bad)', ...GUARDS] });
  const twins = Object.entries(status(dir)).filter(([id]) => id.startsWith('true:Doc.Move.@guard.Bad'));
  assert.deepEqual(twins.map(([, x]) => x), ['survived', 'survived']);
  // места нет — вопрос, ничего не пишется
  const stray = 'known:\n  - true:Doc.Move.@guard#1\n  - true:Doc.Gone.@guard#0\n';
  writeFileSync(yaml, stray);
  const q = cli(dir, 'migrate', 'addresses', '--write', '--json').json();
  assert.deepEqual([q.ok, q.result.questions, q.result.written], [false, 1, false]);
  assert.equal(readFileSync(yaml, 'utf8'), stray);
});

test('имена: в diff — описание; код Go, OpenAPI и схема те же; в книге — новый якорь и прежний номер', () => {
  const named: Parts = { guards: ['@guard("input.n > 0", Bad, "positive")', GUARDS[1]], read: ['@readGuard("self.size > 0", "own")'],
    branches: ['@branch(#{ name: "big", when: "input.n > 5", to: St.Closed })', BRANCHES[1]] };
  const a = project(), b = project(named);
  for (const d of [a, b]) for (const c of ['ir', 'check', 'render', 'gen']) { const r = cli(d, c); assert.ok(r.ok, `${c}: ${r.out}`); }
  const ir = (d: string) => loadIR(join(d, 'out/model.ir.json')) as IR;
  const changes = planDiff(ir(a), ir(b)) as any[];
  assert.ok(changes.length >= 3, JSON.stringify(changes));
  assert.deepEqual([...new Set(changes.map(c => c.category))], ['description'], JSON.stringify(changes));
  const files = (d: string) => readdirSync(d, { recursive: true, encoding: 'utf8' }).filter(f => /\.(go|sql|yaml|json)$/.test(f) && !f.includes('node_modules')).sort();
  assert.deepEqual(files(join(a, 'go')), files(join(b, 'go')));
  // отметка генерации хранит отпечаток модели — он меняется с любой правкой; отпечатки файлов в ней сравниваются
  const text = (d: string, f: string) => readFileSync(join(d, 'go', f), 'utf8').replace(/^  "model": .*$/m, '');
  // в комментарии проверки — её адрес: он следует имени; код под ним тот же
  const code = (d: string, f: string) => (f.endsWith('zz_generation.json') ? '' : text(d, f).replace(/^(\t\/\/ \S+\.@guard)\.\S+: /gm, '$1: '));
  for (const f of files(join(a, 'go'))) assert.equal(code(a, f), code(b, f), f);
  assert.ok(files(join(b, 'go')).some(f => text(b, f).includes('// Doc.Move.@guard.positive: input.n > 0')));
  const md = readFileSync(join(b, 'out/model.md'), 'utf8');
  for (const anchor of ['evidence-doc-move-guard-positive', 'evidence-doc-move-guard-1', 'transition-doc-draft-move-big', 'transition-doc-draft-move-else', 'transition-doc-0'])
    assert.equal(md.split(`<a id="${anchor}"></a>`).length, 2, anchor);
  assert.match(md, /\(#evidence-doc-move-guard-positive\)/);
});
