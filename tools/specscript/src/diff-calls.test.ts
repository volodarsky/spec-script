// diff, «Через вызовы» (D2 плана 1.82): изменение у вызванной команды названо у каждой вызывающей, с путём. node --test src/diff-calls.test.ts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Ajv } from 'ajv';
import { callChanges, callsText } from './diff-calls.ts';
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
function project(text: string): string {
  const dir = join(root, `p${n++}`);
  for (const d of ['tsp', 'spec', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\n');
  writeFileSync(join(dir, 'tsp/main.tsp'), text);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), 'title: t\nsections: { s: { title: Раздел } }\nscenarios:\n  - { id: s/run, section: s, title: Полка, given: { Shelf: { n: 1 } }, when: { RunShelf: {}, by: Clerk }, then: { Shelf: { n: 2 } } }\n');
  return dir;
}
const spec = (dir: string, ...a: string[]) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: r.stdout, all: r.stdout + r.stderr }; };
const irOf = (text: string): IR => { const dir = project(text), r = spec(dir, 'ir'); assert.equal(r.code, 0, r.all); return loadIR(join(dir, 'out/model.ir.json')); };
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
  assert.deepEqual(off.filter(c => c.callers.some(x => x.command === 'Top.RunTop')), [], 'Top доходит до Leaf через Left: у него ничего не изменилось');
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
