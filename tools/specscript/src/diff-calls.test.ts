// diff, «Через вызовы» (D2 плана 1.82): изменение у вызванной команды названо у каждой вызывающей, с путём. node --test src/diff-calls.test.ts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Ajv } from 'ajv';
import { callChanges, callsText } from './diff-calls.ts';
import { callRoutes } from './effects.ts';
import { loadIR, type IR } from './lib.ts';

const TOOLS = join(import.meta.dirname, '..'), BIN = join(TOOLS, 'bin/specscript.ts'), root = mkdtempSync(join(tmpdir(), 'specscript-calls-'));
after(() => rmSync(root, { recursive: true, force: true }));
// Top → Left и Right → Leaf: ромб; Leaf держит Shelf и сам может вызвать Top (круг) — over меняет модель
const model = (over: { hold?: string; leaf?: string; leafSet?: string; right?: string; doc?: string; circle?: boolean } = {}) => {
  const { hold = '@hold("shelf")', leaf = 'RunLeaf', leafSet = 'n: "self.n + 1"', right = `#{ command: "leaf.${leaf}" }`, doc = '', circle } = over;
  const kind = (name: string, fields: string, commands: string, sample: string) => `@aggregate @initial(S.On) @sample(#{ id: "x-1", n: 0${sample} })\nmodel ${name} { id: string; @status status: S; n: int64; ${fields} }\n@commands(${name}) interface ${name}Commands {\n${commands}\n}\n`;
  const cmd = (name: string, body: string, before = '') => `  @by(Actor.Clerk, Actor.System) @from(S.On) ${before} @branch(#{ ${body}, emits: #[] }) ${name}(): void;`;
  return `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\nenum Actor { Clerk, System }\n@error model Bad {}\nenum S { On }\n`
    + kind('Shelf', '', cmd('RunShelf', 'set: #{ n: "self.n + 1" }'), '')
    + kind('Leaf', `@ref(Shelf, "shelf") shelfId: string;${circle ? ' @ref(Top, "top") topId: string;' : ''}`, `${doc}${cmd(leaf, `set: #{ ${leafSet} }${circle ? ', invokes: #[#{ command: "top.RunTop" }]' : ''}`, `@guard("shelf.n >= 0", Bad) ${hold}`)}`, `, shelfId: "x-1"${circle ? ', topId: "x-1"' : ''}`)
    + kind('Left', '@ref(Leaf, "leaf") leafId: string;', cmd('RunLeft', `set: #{ n: "self.n + 1" }, invokes: #[#{ command: "leaf.${leaf}" }]`), ', leafId: "x-1"')
    + kind('Right', '@ref(Leaf, "leaf") leafId: string;', cmd('RunRight', `set: #{ n: "self.n + 1" }, invokes: #[${right}]`), ', leafId: "x-1"')
    + kind('Top', '@ref(Left, "left") leftId: string; @ref(Right, "right") rightId: string;', cmd('RunTop', 'set: #{ n: "self.n + 1" }, invokes: #[#{ command: "left.RunLeft" }, #{ command: "right.RunRight" }]'), ', leftId: "x-1", rightId: "x-1"');
};
let n = 0;
function project(text: string, kind = 'Shelf', command = 'RunShelf'): string {
  const dir = join(root, `p${n++}`);
  for (const d of ['tsp', 'spec', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\n');
  writeFileSync(join(dir, 'tsp/main.tsp'), text);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), 'title: t\nsections: { s: { title: Раздел } }\nscenarios:\n  - { id: s/run, section: s, title: Полка, given: { ' + kind + ': { n: 1 } }, when: { ' + command + ': {}, by: Clerk }, then: { ' + kind + ': { n: 2 } } }\n');
  return dir;
}
const spec = (dir: string, ...a: string[]) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: r.stdout, all: r.stdout + r.stderr }; };
const irOf = (text: string, ...run: string[]): IR => { const dir = project(text, ...run), r = spec(dir, 'ir'); assert.equal(r.code, 0, r.all); return loadIR(join(dir, 'out/model.ir.json')); };
const base = irOf(model()), brief = (over: Parameters<typeof model>[0]) => callChanges(base, irOf(model(over))).map(c => [c.change, c.what, c.command, c.callers.map(x => x.path.join(' → '))]);

test('снята блокировка в глубине: одно изменение, пути от всех вызывающих; ромб не удваивает', () => {
  const got = brief({ hold: '' }).filter(x => String(x[1]).startsWith('запирает'));
  assert.deepEqual(got, [['removed', 'запирает Shelf разделяемо (shelf)', 'Leaf.RunLeaf', ['Left.RunLeft → Leaf.RunLeaf', 'Right.RunRight → Leaf.RunLeaf', 'Top.RunTop → Left.RunLeft → Leaf.RunLeaf']]]);
});

test('запись в глубине; снятый вызов виден только у тех, у кого другого пути нет', () => {
  assert.deepEqual(brief({ leafSet: 'shelfId: "self.shelfId"' }), [
    ['removed', 'пишет Leaf.n', 'Leaf.RunLeaf', ['Left.RunLeft → Leaf.RunLeaf', 'Right.RunRight → Leaf.RunLeaf', 'Top.RunTop → Left.RunLeft → Leaf.RunLeaf']],
    ['added', 'пишет Leaf.shelfId', 'Leaf.RunLeaf', ['Left.RunLeft → Leaf.RunLeaf', 'Right.RunRight → Leaf.RunLeaf', 'Top.RunTop → Left.RunLeft → Leaf.RunLeaf']]].sort((a, b) => String(a[1]).localeCompare(String(b[1]))));
  const off = callChanges(base, irOf(model({ right: '' })));
  assert.ok(off.length && off.every(c => c.change === 'removed' && c.callers.every(x => x.command !== 'Left.RunLeft')));
  // Top доходит до Leaf и через Left: состав прежний, а выполнений — на одно меньше
  assert.deepEqual(off.filter(c => c.callers.some(x => x.command === 'Top.RunTop')).map(c => [c.kind, c.what, c.callers.map(x => x.path.join(' → '))]), [['path', 'путь к Leaf.RunLeaf через Right.RunRight (leaf)', ['Top.RunTop → Right.RunRight → Leaf.RunLeaf']]]);
});

const changed = (f: (ir: any) => void) => { const ir = structuredClone(base) as any; f(ir); return ir as IR; }, branch = (ir: any, op: string) => { const [a, c] = op.split('.'); return ir.aggregates[a].commands[c].branches[0]; };
const said = (a: IR, b: IR, of = 'Top.RunTop') => callChanges(a, b).filter(c => c.kind === 'path' && c.callers.some(x => x.command === of)).map(c => [c.change, c.kind, c.what]);
test('кратность по второму пути: один вызов стал вызовом на каждый элемент, снят, удвоен', () => {
  const each = changed(ir => { const b = branch(ir, 'Right.RunRight'); b.invokesEach = b.invokes; b.invokes = []; });
  assert.deepEqual(said(base, each), [['removed', 'path', 'путь к Leaf.RunLeaf через Right.RunRight (leaf)'], ['added', 'path', 'путь к Leaf.RunLeaf через Right.RunRight (leaf) — на каждый элемент списка']].sort((a, b) => a[2].localeCompare(b[2])));
  const off = changed(ir => { branch(ir, 'Right.RunRight').invokes = []; });
  assert.deepEqual(said(each, off), [['removed', 'path', 'путь к Leaf.RunLeaf через Right.RunRight (leaf) — на каждый элемент списка']]);
  const twice = changed(ir => { const b = branch(ir, 'Right.RunRight'); b.invokes = [...b.invokes, ...b.invokes]; });
  assert.deepEqual([said(base, twice), said(twice, base)].map(x => x.map(y => y.slice(0, 2))), [[['added', 'path']], [['removed', 'path']]]);
  // та же команда — веткой: одинаковый вызов в двух ветках выполнится один раз
  const branches = changed(ir => { const c = ir.aggregates.Right.commands.RunRight; c.branches = [{ ...c.branches[0], when: 'self.n > 0' }, c.branches[0]]; });
  assert.deepEqual(said(base, branches), []);
});

test('порядок блокировок: перестановка видна при том же составе, и у вызывающих', () => {
  const swapped = changed(ir => { branch(ir, 'Top.RunTop').invokes.reverse(); }), got = callChanges(base, swapped);
  assert.deepEqual(got.map(c => [c.kind, c.command, c.what, c.callers.map(x => x.command)]), [['order', 'Top.RunTop', 'запирает Right (right) раньше, чем Left (left), — было наоборот; если записи те же — риск взаимной блокировки с командой, где порядок прежний', ['Top.RunTop']]]);
  // одна ветка — по-старому: сказано, что прежний порядок остался
  const both = changed(ir => { const c = ir.aggregates.Top.commands.RunTop, b = c.branches[0]; c.branches = [{ ...b, when: 'self.n > 0', invokes: [...b.invokes].reverse() }, b]; });
  assert.deepEqual(callChanges(base, both).map(c => c.what), ['запирает Right (right) раньше, чем Left (left), — было только наоборот; если записи те же — риск взаимной блокировки с командой, где порядок прежний']);
  assert.deepEqual(callChanges(base, base), []);
  const outer = irOf(model({ circle: true })), flip = structuredClone(outer) as any; branch(flip, 'Top.RunTop').invokes.reverse();
  assert.ok(callChanges(outer, flip).find(c => c.kind === 'order')!.callers.some(x => x.path.join(' → ') === 'Left.RunLeft → Leaf.RunLeaf → Top.RunTop'));
});

test('ключ факта — поля, а не подпись; путей больше предела — команда названа, а не сравнена', () => {
  const labelled = changed(ir => { ir.labels = { ...ir.labels, Leaf: 'Лист', 'Leaf.RunLeaf': 'Запуск' }; });
  assert.deepEqual(callChanges(base, labelled), []);
  for (const c of callChanges(base, irOf(model({ hold: '', leafSet: 'shelfId: "self.shelfId"' })))) assert.ok(Object.keys(c.fact).length && !Object.values(c.fact).some(v => typeof v === 'string' && /[а-я]/i.test(v)), JSON.stringify(c));
  // восемь этажей по два вызова: путей — 2 + 4 + … + 256
  const floor = (i: number) => `@aggregate @initial(S.On) @sample(#{ id: "x-1", n: 0${i < 8 ? ', nextId: "x-1"' : ''} })\nmodel L${i} { id: string; @status status: S; n: int64; ${i < 8 ? `@ref(L${i + 1}, "next") nextId: string;` : ''} }\n@commands(L${i}) interface L${i}Commands { @by(Actor.Clerk, Actor.System) @from(S.On) @branch(#{ set: #{ n: "self.n + 1" }${i < 8 ? `, invokes: #[#{ command: "next.Run${i + 1}" }, #{ command: "next.Run${i + 1}" }]` : ''}, emits: #[] }) Run${i}(): void; }\n`;
  const deep = irOf('import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\nenum Actor { Clerk, System }\nenum S { On }\n' + Array.from({ length: 9 }, (_, i) => floor(i)).join(''), 'L0', 'Run0');
  const limited: string[] = [], r = callRoutes(deep, 'L0.Run0');
  callChanges(deep, deep, limited);
  assert.deepEqual([r.limited, r.routes.length, limited.sort()], [true, 200, ['L0.Run0', 'L1.Run1']]);
});

test('круг вызовов: обход конечен, изменение — один раз у каждой команды круга', () => {
  const a = irOf(model({ circle: true })), b = irOf(model({ circle: true, leafSet: 'shelfId: "self.shelfId"' })), got = callChanges(a, b).filter(c => c.what === 'пишет Leaf.shelfId');
  assert.deepEqual(got.map(c => [c.command, c.callers.map(x => x.path.join(' → '))]), [['Leaf.RunLeaf', ['Left.RunLeft → Leaf.RunLeaf', 'Right.RunRight → Leaf.RunLeaf', 'Top.RunTop → Left.RunLeft → Leaf.RunLeaf']]]);
});

test('описание и новое имя вызванной команды исполнения не меняют', () => {
  assert.deepEqual([brief({ doc: '  /** Другое описание */\n' }), callsText([])], [[], []]);
  assert.deepEqual(brief({ leaf: 'Go' }).map(x => x[1]).filter(w => !/^вызывает /.test(String(w))), []);
});

test('команда diff: раздел в тексте и result.calls в JSON', () => {
  const dir = project(model()), git = (...a: string[]) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: dir });
  assert.equal(spec(dir, 'ir').code, 0);
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'base');
  writeFileSync(join(dir, 'tsp/main.tsp'), model({ hold: '' }));
  const doc: any = JSON.parse(spec(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios', '--json').out), validate = new Ajv().compile(JSON.parse(readFileSync(join(TOOLS, 'docs/cli-report-v1.schema.json'), 'utf8')));
  const fits: boolean = validate(doc);
  assert.ok(fits, JSON.stringify(validate.errors));
  assert.ok(doc.result.calls.some((c: any) => c.kind === 'lock' && c.change === 'removed' && c.callers.length === 3));
  assert.match(spec(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios').out, /Через вызовы[\s\S]*больше нет: запирает Shelf разделяемо \(shelf\)\n    Left\.RunLeft → Leaf\.RunLeaf\n/);
  // explain подтверждает новый состав, impact называет зависимые команды
  assert.doesNotMatch(spec(dir, 'explain', 'Top.RunTop').out, /Запирает до конца:.*Shelf/);
  assert.match(spec(dir, 'impact', 'Leaf.RunLeaf').out, /Leaf\.RunLeaf → Left\.RunLeft → Top\.RunTop/);
});
