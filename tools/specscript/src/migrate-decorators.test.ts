// Убранные декораторы (1.25): ошибка с заменой, перевод всех форм записи, модель та же. node --test src/migrate-decorators.test.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const TOOLS = join(import.meta.dirname, '..');
const dirs: string[] = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const agg = (name: string, decs: string, fields = '') => `${decs}
@aggregate @initial(St.On) @terminal() @sample(#{ id: "x", size: 5 })
model ${name} { id: string; size: int32; ${fields}@status status: St; }
@commands(${name}) interface ${name}C { @by(Actor.Clerk) @from(St.On) @keepStatus Touch${name}(): void; }
`;
function project(body: string) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-retired-'));
  dirs.push(dir);
  for (const d of ['tsp', 'spec', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\n');
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\nenum Actor { Clerk, System }\nenum St { On, Off }\n${body}`);
  return dir;
}
const text = (dir: string) => readFileSync(join(dir, 'tsp/main.tsp'), 'utf8');
const cli = (dir: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...args, '--json'], { cwd: dir, encoding: 'utf8' });
  return JSON.parse(r.stdout);
};

test('перевод: @, @@, SpecScript., перенос строк; комментарии и строки с похожим текстом не трогаются; повтор — пусто', () => {
  const dir = project(`${agg('A', '// прежде: @ownKey("code")\n@ownKey("code") // код')}
${agg('B', '@SpecScript.ownKey(\n  "year",\n  "number"\n)')}
${agg('C', '@externalId()\n@check("low", "self.size > 0") @invariant("high", "self.size < 9")')}
${agg('D', '/** @externalId в описании */')}
@@externalId(D);
@@check(D, "d", "self.size != 7");
`);
  const ir = cli(dir, 'ir');
  assert.equal(ir.ok, false);
  const messages = ir.diagnostics.map((d: any) => d.message);
  assert.equal(messages.length, 6, JSON.stringify(messages));
  assert.ok(messages.includes('@ownKey убран (1.25): @idKey("text", #{ column: "code" }); вся модель — npx specscript migrate decorators --write'), JSON.stringify(messages));
  const before = text(dir), look = cli(dir, 'migrate', 'decorators');
  assert.deepEqual([look.ok, look.result.changes.length, look.result.questions, look.result.written], [true, 6, 0, false], JSON.stringify(look));
  assert.equal(text(dir), before, 'просмотр файл не меняет');
  const done = cli(dir, 'migrate', 'decorators', '--write');
  assert.equal(done.result.written, true, JSON.stringify(done));
  const now = text(dir);
  for (const s of ['// прежде: @ownKey("code")\n@idKey("text", #{ column: "code" }) // код', '@SpecScript.idKey("number", #{ column: "year" })', '/** @externalId в описании */',
    '@idKey("uuid", #{ surrogate: true })\n@invariant("low", "self.size > 0", #{ database: true }) @invariant("high"',
    '@@idKey(D, "uuid", #{ surrogate: true });\n@@invariant(D, "d", "self.size != 7", #{ database: true });']) assert.ok(now.includes(s), `${s}\n---\n${now}`);
  assert.equal(cli(dir, 'ir').ok, true);
  const c = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8')).aggregates.C;
  // инвариант базы — после остальных, как было у @check
  assert.deepEqual([c.invariants.map((i: any) => i.id), c.checks], [['high', 'low'], [{ id: 'low', expr: 'self.size > 0' }]]);
  assert.deepEqual(cli(dir, 'migrate', 'decorators', '--write').result, { changes: [], retired: [], questions: 0, written: false });
  assert.equal(text(dir), now);
});

test('комментарий внутри записи — вопрос; другая ошибка модели — отказ; ничего не пишется', () => {
  const inside = project(agg('A', '@ownKey("code" /* код филиала */)')), a = text(inside), q = cli(inside, 'migrate', 'decorators', '--write');
  assert.deepEqual([q.ok, q.result.questions, q.result.written], [false, 1, false], JSON.stringify(q));
  assert.equal(text(inside), a);
  const broken = project(agg('A', '@ownKey("code")\n@invariant("bad", "self.nope > 0")')), b = text(broken), e = cli(broken, 'migrate', 'decorators', '--write');
  assert.equal(e.ok, false);
  assert.ok(e.diagnostics.some((d: any) => /nope/.test(d.message)), JSON.stringify(e.diagnostics));
  assert.equal(text(broken), b);
  // ключ задан дважды: прежде — ошибка сочетания, теперь — повтор после замены
  const twice = project(agg('A', '@ownKey("code")\n@idKey("uuid")')), t = cli(twice, 'migrate', 'decorators', '--write');
  assert.equal(t.ok, false);
  assert.ok(t.diagnostics.some((d: any) => d.code === 'migrate.transition' && /задано дважды/.test(d.message)), JSON.stringify(t.diagnostics));
});

test('@invariant с database: true — CHECK в базе; без него и с false — нет; непереводимое — ошибка на декораторе', () => {
  const ok = project(agg('A', '@invariant("low", "self.size > 0", #{ database: true })\n@invariant("high", "self.size < 9", #{ database: false })'));
  assert.equal(cli(ok, 'ir').ok, true);
  const a = JSON.parse(readFileSync(join(ok, 'out/model.ir.json'), 'utf8')).aggregates.A;
  assert.deepEqual([a.invariants, a.checks], [[{ id: 'high', expr: 'self.size < 9' }, { id: 'low', expr: 'self.size > 0' }], [{ id: 'low', expr: 'self.size > 0' }]]);
  const bad = project(agg('A', '@invariant("tags", "size(self.tags) > 0", #{ database: true })', 'tags: string[]; ').replace('size: 5', 'size: 5, tags: #["a"]')), r = cli(bad, 'ir');
  assert.equal(r.ok, false, JSON.stringify(r));
  const d = r.diagnostics.find((x: any) => /не переводится в SQL/.test(x.message));
  assert.equal(d?.location?.line, text(bad).split('\n').findIndex(l => l.startsWith('@invariant')) + 1, JSON.stringify(r.diagnostics));
});
