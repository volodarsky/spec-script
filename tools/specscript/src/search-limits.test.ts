// Объём поиска и его пределы (#43, #45): область и время у свойств, перечень и потоки у мутаций.
// node --test src/search-limits.test.ts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Ajv } from 'ajv';
import { hold, once } from './held.ts';
import { Missing, MissingRecord, celValue, ownerOf } from './lib.ts';

const TOOLS = join(import.meta.dirname, '..'), VET = join(TOOLS, '../../examples/vetclinic');
const dir = mkdtempSync(join(tmpdir(), 'specscript-limits-'));
after(() => rmSync(dir, { recursive: true, force: true }));
for (const f of ['profile.yaml', 'spec', 'tsp', 'mutations.yaml', 'go/impl']) cpSync(join(VET, f), join(dir, f), { recursive: true });
mkdirSync(join(dir, 'node_modules/@specdev'), { recursive: true });
symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'));
symlinkSync(join(TOOLS, 'node_modules/@typespec'), join(dir, 'node_modules/@typespec'));

const run = (...args: string[]) => {
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...args], { cwd: dir, encoding: 'utf8', maxBuffer: 64 << 20 });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const validate: { (x: unknown): boolean; errors?: unknown } = new Ajv().compile(JSON.parse(readFileSync(join(TOOLS, 'docs/cli-report-v1.schema.json'), 'utf8')));
const json = (...args: string[]) => { const d = JSON.parse(run(...args, '--json').out); assert.ok(validate(d), JSON.stringify(validate.errors)); return d; };
const PROPERTY = "Appointment: pet.status == 'Alive' || self.status in ['Cancelled', 'Completed', 'NoShow', 'CheckedIn']";
const agree = (extra = '') => writeFileSync(join(dir, 'spec/properties.yaml'), `- id: pet\n  title: Питомец\n  property: "${PROPERTY}"\n${extra}`);

test('hold: удержанная модель разбирается один раз и не меняется; обычная — каждый раз заново', () => {
  let made = 0;
  const free = { a: { b: 1 } }, kept = hold({ a: { b: 1 } });
  for (const x of [free, free, kept, kept]) once(x, 'k', () => ++made);
  assert.equal(made, 3);
  assert.throws(() => { kept.a.b = 2; }, TypeError);
  free.a.b = 2;
});

test('ownerOf: у удержанной модели — тот же ответ, что перебором', () => {
  const ir = JSON.parse(readFileSync(join(VET, 'out/model.ir.json'), 'utf8')), kept = hold(structuredClone(ir));
  for (const name of [...Object.values<any>(ir.aggregates).flatMap(a => Object.keys(a.commands)), 'Nope']) assert.equal(ownerOf(kept, name), ownerOf(ir, name), name);
});

test('celValue: в условие переводится только нужное — ответ прежний', () => {
  const self = { n: 2, list: [1, 2], state: 'Open', other: new Missing('other') }, ctx = { self, note: 'x', input: { self: 5 } };
  assert.equal(celValue("self.n + 1 == 3 && self.state == 'Open'", ctx), true);
  assert.equal(celValue('has(self.absent)', ctx), false);
  assert.equal(celValue("self['n']", ctx), 2);                       // поле по имени в скобках
  assert.equal(celValue('[self].exists(s, s.n == 2)', ctx), true);     // запись целиком
  assert.deepEqual(celValue('self', { self: { a: 1, b: { c: 2 } } }), { a: 1, b: { c: 2 } });
  assert.equal(celValue('input.self', ctx), 5);
  assert.throws(() => celValue('self.other.name == "a"', ctx), MissingRecord);
  assert.throws(() => celValue('absent == 1', ctx), /absent/);
  assert.throws(() => celValue('self.n +', ctx));
  for (const [v, want] of [[1, true], ['a', false], [1, true]] as const) assert.equal(celValue('self.v == 1', { self: { v } }), want);   // разобранное не помнит типов
});

test('explore --properties: объём назван до начала; область (commands) сужает поиск', () => {
  agree();
  const all = json('explore', '--properties');
  assert.match(run('explore', '--properties', '--time-limit', '1').out, /Поиск: действий сценариев \d+, .*предел времени 1 с/);
  agree('  commands: [Pet, Appointment.Confirm]\n');
  const some = json('explore', '--properties');
  assert.ok(some.result.actions > 0 && some.result.actions < all.result.actions, `${some.result.actions} из ${all.result.actions}`);
  assert.ok(some.result.properties[0].checked < all.result.properties[0].checked);
  assert.equal(some.result.limit, undefined);
});

test('explore --properties: неверная область — ошибка со строкой', () => {
  for (const [extra, want] of [['  commands: [Nothing]\n', /properties\.yaml:1: pet: commands: нет вида Nothing/], ['  commands: [Pet.Nope]\n', /нет команды Pet\.Nope/],
    ['  commands: []\n', /непустой список/], ['  commands: [Breed]\n', /Breed не меняет записей свойства/]] as const) {
    agree(extra);
    const d = json('explore', '--properties');
    assert.equal(d.ok, false);
    assert.match(d.diagnostics[0].message, want);
  }
});

test('explore --time-limit: недопроверенное посчитано; без находок — не ошибка', () => {
  agree();
  const d = json('explore', '--properties', '--time-limit', '1', '--budget', '10000', '--depth', '5');
  assert.equal(d.ok, true);
  assert.equal(d.result.limit.seconds, 1);
  assert.ok(d.result.limit.unsearched.length > 0 && d.result.limit.unsearched.length <= d.result.actions);
  assert.deepEqual(d.diagnostics.map((x: any) => [x.code, x.severity]), [['explore.limit', 'warning']]);
  // на какие команды ушло время — по убыванию; последовательности сходятся с общим числом
  const spent = d.result.limit.spent;
  assert.ok(spent.length > 0 && spent.every((x: any, i: number) => !i || spent[i - 1].seconds >= x.seconds), JSON.stringify(spent));
  assert.equal(spent.reduce((n: number, x: any) => n + x.sequences, 0), d.result.tried);
  assert.match(run('explore', '--properties', '--time-limit', '1', '--budget', '10000', '--depth', '5').out, /Время поиска по командам:\n {2}\w+\.\w+ — \d+ с \(\d+ %\), действий \d+/);
  assert.equal(json('explore', '--mutants', '--time-limit', '1').diagnostics[0].code, 'cli.option');
});

test('mutate: справка и перечень — без проверки мутаций', () => {
  const help = run('mutate', '--help');
  assert.equal(help.code, 0);
  assert.ok(!help.err, help.err);
  for (const f of ['--list', '--only', '--limit', '--seed', '--jobs', '--go', '--strict', '--record', '--json']) assert.ok(help.out.includes(f), f);
  const d = json('mutate', '--list'), ms = d.result.mutations;
  assert.equal(ms.length, d.result.summary.generated);
  assert.ok(ms.every((m: any) => m.id && m.operator && m.status === undefined));
  assert.equal(Object.values<number>(d.result.summary.operators).reduce((a, b) => a + b), ms.length);
  // выборка — та же, что у прогона с этим --limit и --seed
  const ids = (x: any) => x.result.mutations.map((m: any) => m.id);
  assert.deepEqual(ids(json('mutate', '--list', '--limit', '5', '--seed', '3')), ids(json('mutate', '--limit', '5', '--seed', '3')));
});

test('mutate --jobs: отчёт не зависит от числа потоков', () => {
  const one = run('mutate', '--limit', '40', '--jobs', '1', '--json').out;
  assert.equal(run('mutate', '--limit', '40', '--jobs', '4', '--json').out, one);
  assert.ok(JSON.parse(one).result.summary.killed > 0);
  assert.match(run('mutate', '--jobs', '0').out + run('mutate', '--jobs', '0').err, /--jobs — число потоков/);
});

test('OpenAPI: предел и образец нормализуемого параметра — в x-normalized и в описании, а не ограничением поля (#42)', () => {
  const api = JSON.parse(readFileSync(join(TOOLS, '../lab/go/api/zz_openapi.json'), 'utf8')), name = api.components.schemas.CreateLabelRequest.properties.name;
  assert.equal(name.maxLength, undefined);
  assert.deepEqual(name['x-normalized'], { maxLength: 20 });
  assert.match(name.description, /убирает пробелы по краям.*после этого — не длиннее 20/);
});
