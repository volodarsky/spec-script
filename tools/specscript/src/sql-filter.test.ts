// node --test src/sql-filter.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sqlFilter, sqlCondition, type SqlKeys } from './sql-filter.ts';

const ir = { aggregates: {
  Hw: { fields: {
    id: { type: 'string' }, status: { type: 'enum', enum: 'S', values: ['Open', 'Deleted'] }, childId: { type: 'ref:Child' },
    title: { type: 'string' }, due: { type: 'plainDate' }, n: { type: 'int' }, published: { type: 'boolean' },
    doneOn: { type: 'plainDate', optional: true }, tags: { type: 'list', of: { type: 'string' } }, labels: { type: 'list', of: { type: 'string' } },
    extra: { type: 'json' }, otherId: { type: 'ref:Child', optional: true },
  }, relations: { child: { aggregate: 'Child', field: 'childId' }, other: { aggregate: 'Child', field: 'otherId' } } },
  Child: { fields: { id: { type: 'string' }, name: { type: 'string' }, parentIds: { type: 'list', of: { type: 'string' } } } },
} };
const col = (name: string, kind: string, extra: any = {}) => ({ name, path: [name.replace(/_(\w)/g, (_, c) => c.toUpperCase())], kind, nullable: false, ...extra });
const table: any = { name: 'hws', aggregate: 'Hw', role: 'root', indexes: [], columns: [
  col('id', 'text'), col('status', 'text', { enum: 'S', check: ['Open', 'Deleted'] }), col('child_id', 'text', { references: 'children', idOf: 'Child' }), col('title', 'text'),
  col('due', 'date'), col('n', 'bigint'), col('published', 'boolean'), { ...col('done_on', 'date'), nullable: true }, col('labels', 'text', { array: true }),
  { ...col('extra', 'jsonb'), json: true }, { ...col('other_id', 'text', { references: 'children', idOf: 'Child' }), nullable: true },
] };
const child: any = { name: 'children', aggregate: 'Child', role: 'root', indexes: [], columns: [col('id', 'text'), col('name', 'text')] };
const parents: any = { name: 'child_parent_ids', aggregate: 'Child', role: 'list', field: 'parentIds', elem: { scalar: 'text' }, parentColumn: 'child_id', indexes: [], columns: [{ name: 'value', path: [], kind: 'text', nullable: false }] };
const keys: SqlKeys = { rel: { tables: [table, child, parents] } as any, pk: () => 'id', key: (_t, _c, e) => `key(${e})` };
const view = { params: { childId: { type: 'ref:Child' }, today: { type: 'plainDate' }, title: { type: 'string' }, min: { type: 'int' }, opt: { type: 'string', optional: true }, ids: { type: 'list', of: { type: 'string' } } } };
const f = (e: string) => sqlFilter(e, 'Hw', ir, table, view, false, keys);
const cels = (x: any) => ({ ...x, args: x.args.map((a: any) => a.cel) });

test('простые части — в SQL; выражения без self — параметрами по порядку', () => {
  assert.deepEqual(cels(f("self.status != 'Deleted' && !self.published && self.due < input.today && input.min <= self.n")),
    { where: ["status <> 'Deleted'", 'NOT (published)', 'due < $1::text::date', 'n >= $2::bigint'], args: ['input.today', 'input.min'], exact: true });
});

test('ключ — через перевод id домена; строка — побайтно (COLLATE "C")', () => {
  assert.deepEqual(cels(f('self.childId == input.childId && self.title < input.title')),
    { where: ['child_id = key($1::text)', 'title COLLATE "C" < $2::text'], args: ['input.childId', 'input.title'], exact: true });
});

test('необязательный параметр и необязательное поле', () => {
  assert.deepEqual(cels(f('(!has(input.opt) || self.title == input.opt) && has(self.doneOn) && self.doneOn >= input.today')),
    { where: ['($1::boolean OR title = $2::text)', '(done_on IS NOT NULL AND done_on >= $3::text::date)'], args: ['!has(input.opt)', 'input.opt', 'input.today'], exact: true });
});

test('in по списку-параметру, строки, массив', () => {
  assert.deepEqual(cels(f("self.status in ['Open', 'Deleted'] && self.title in input.ids && self.title.startsWith(input.title) && input.title in self.labels")),
    { where: ["status IN ('Open', 'Deleted')", 'title = ANY($1::text[])', 'starts_with(title, $2::text)', '$3::text = ANY(labels)'],
      args: ['input.ids', 'input.title', 'input.title'], exact: true });
});

test('связанный агрегат и его список — EXISTS', () => {
  assert.deepEqual(cels(f("child.name == input.title && input.title in child.parentIds")).where,
    ['EXISTS (SELECT 1 FROM children p1 WHERE p1.id = child_id AND p1.name = $1::text)',
     'EXISTS (SELECT 1 FROM children p2 WHERE p2.id = child_id AND EXISTS (SELECT 1 FROM child_parent_ids l3 WHERE l3.child_id = p2.id AND l3.value = $2::text))']);
});

test('не переводится — шире: TRUE в положительной позиции, FALSE под отрицанием; параметры не остаются', () => {
  assert.deepEqual(cels(f("self.tags.exists(t, t == input.title) && !(self.tags.exists(t, t == 'x') && self.n > input.min)")),
    { where: [], args: [], exact: false });
  assert.deepEqual(cels(f("self.n > input.min || self.tags.exists(t, t == input.title)")), { where: [], args: [], exact: false });
});

test('L-68: != — разные, включая пустое; под отрицанием — строго истина', () => {
  assert.deepEqual(cels(f("self.childId != input.childId && !(self.n > input.min) && !has(self.doneOn)")),
    { where: ['(child_id <> key($1::text)) IS NOT FALSE', 'NOT ((n > $2::bigint) IS TRUE)', 'NOT (done_on IS NOT NULL)'], args: ['input.childId', 'input.min'], exact: true });
});

test('условие базы (@invariant, @uniqueBy): без параметров, целиком', () => {
  assert.equal(sqlCondition("self.status == 'Open' && has(self.doneOn) && self.title == \"o'k\"", 'Hw', ir, table, '@uniqueBy'),
    "status = 'Open' AND done_on IS NOT NULL AND title = 'o''k'");
  assert.throws(() => sqlCondition('self.n > input.min', 'Hw', ir, table, '@invariant (database)'), /не переводится/);
});

test('справочник: статус хранится как is_active', () => {
  const t: any = { ...table, columns: [{ ...col('is_active', 'boolean', { enum: 'S', flag: ['Open', 'Deleted'] }), path: ['status'] }] };
  assert.deepEqual(sqlFilter("self.status == 'Open'", 'Hw', ir, t, view).where, ["(CASE WHEN is_active THEN 'Open' ELSE 'Deleted' END) = 'Open'"]);
});

test('L-69: lower() — по Unicode (ICU), ключи набора значений, необязательная ссылка', () => {
  assert.deepEqual(cels(f("self.title.lower().contains(input.title.lower()) && input.title in self.extra && self.extra[input.title] == 'да' && self.extra.kind == input.title")),
    { where: ['strpos(lower(title COLLATE "und-x-icu"), $1::text) > 0', "COALESCE(jsonb_typeof(extra->$2::text), 'null') <> 'null'",
      "COALESCE(extra->>$3::text, '') = 'да'", "COALESCE(extra->>'kind', '') = $4::text"],
      args: ['input.title.lower()', 'input.title', 'input.title', 'input.title'], exact: true });
  assert.deepEqual(cels(f("has(self.otherId) && other.name == input.title")).where,
    ['other_id IS NOT NULL', 'EXISTS (SELECT 1 FROM children p1 WHERE p1.id = other_id AND p1.name = $1::text)']);
});

test('L-69: точность по запросу — необязательное условие только для Go', () => {
  const r = f("(!has(input.opt) || self.tags.exists(t, t == input.opt)) && self.n > input.min");
  assert.deepEqual(cels(r), { where: ['n > $1::bigint'], args: ['input.min'], exact: false, exactIf: '!has(input.opt)' });
});

test('has(self.структура): заполнено хотя бы одно обязательное поле — как при чтении записи; без таких полей не переводится', () => {
  const m = structuredClone(ir) as any, part = (n: string, kind: string) => ({ ...col(`attempt_${n}`, kind, { nullable: true }), path: ['attempt', n] });
  m.types = { Attempt: { amount: { type: 'int' }, at: { type: 'plainDate' }, note: { type: 'string', optional: true } }, Soft: { note: { type: 'string', optional: true } } };
  Object.assign(m.aggregates.Hw.fields, { attempt: { type: 'model', model: 'Attempt', optional: true }, soft: { type: 'model', model: 'Soft', optional: true } });
  const t: any = { ...table, columns: [...table.columns, part('amount', 'bigint'), part('at', 'date'), part('note', 'text')] };
  const g = (expr: string) => cels(sqlFilter(expr, 'Hw', m, t, view, false, keys));
  assert.deepEqual(g('has(self.attempt)'), { where: ['(attempt_amount IS NOT NULL OR attempt_at IS NOT NULL)'], args: [], exact: true });
  assert.deepEqual(g('!has(self.attempt) && self.n > input.min'), { where: ['NOT ((attempt_amount IS NOT NULL OR attempt_at IS NOT NULL))', 'n > $1::bigint'], args: ['input.min'], exact: true });
  assert.deepEqual(g('has(self.soft)'), { where: [], args: [], exact: false });
  assert.equal(sqlCondition('has(self.attempt)', 'Hw', m, t, '@indexBy'), '(attempt_amount IS NOT NULL OR attempt_at IS NOT NULL)');
});

test('число месяца даты записи — date_part; срок в месяцах по колонке остаётся в Go, а граница от now — параметром (#27)', () => {
  assert.deepEqual(cels(f('dayOfMonth(self.due) == dayOfMonth(input.today) && self.due <= addMonths(input.today, 3)')),
    { where: ["date_part('day', due)::bigint = $1::bigint", 'due <= $2::text::date'], args: ['dayOfMonth(input.today)', 'addMonths(input.today, 3)'], exact: true });
  assert.deepEqual(cels(f('has(self.doneOn) && dayOfMonth(self.doneOn) >= 15')),
    { where: ["done_on IS NOT NULL", "(date_part('day', done_on)::bigint IS NOT NULL AND date_part('day', done_on)::bigint >= 15)"], args: [], exact: true });
  assert.deepEqual(cels(f('addMonths(self.due, 3) < input.today')), { where: [], args: [], exact: false });
});
