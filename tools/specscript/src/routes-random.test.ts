// Генеративная проверка routes (D1 плана после 1.78): случайные пары схем из поддерживаемого подмножества. Свидетель — значение, которое по Ajv
// вправе прислать отправитель и не примет получатель: при нём «сошлось» — ошибка. И наоборот: схема сходится сама с собой, а запись того же иначе
// (ссылкой на компонент, другим порядком ключей, с описанием) вердикта не меняет; порча одного узла — ответ, а не исключение.
// node --test src/routes-random.test.ts; длинный прогон — ROUTES_CASES=20000 ROUTES_SEED=7. Сбой печатает команду повтора (ROUTES_ONLY — один пример)
// и сокращённый пример; изменился сам генератор — прежние номера значат другие пары, поэтому у него есть версия.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { Ajv } from 'ajv';
import { eventRoutes } from './event-routes.ts';

const CASES = Number(process.env.ROUTES_CASES ?? 1500), SEED = Number(process.env.ROUTES_SEED ?? 1), GENERATOR = 1;
const ONLY = process.env.ROUTES_ONLY === undefined ? undefined : Number(process.env.ROUTES_ONLY), examples = (n: number) => (ONLY === undefined ? Array.from({ length: Math.ceil(n) }, (_, i) => i) : [ONLY]);
type Rnd = { (n: number): number };   // целое от 0 до n-1
const random = (seed: number): Rnd => { let a = seed >>> 0; return n => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) % n; }; };
const pick = <T>(r: Rnd, xs: T[]): T => xs[r(xs.length)];
const link = (n: string) => ({ $ref: `#/components/schemas/${n}` });
const COMPONENTS = ['Tree', 'Leaf'], FIELDS = ['id', 'next', 'more', 'type'];   // не data: объект с одним этим полем — краткая запись конверта

type Schemas = Record<string, any>;
const json = (r: Rnd, depth: number): any => pick(r, [() => r(3), () => 1.5, () => pick(r, ['x', 'y', '']), () => null, () => !r(2), ...(depth > 0 ? [() => Object.fromEntries(FIELDS.filter(() => !r(3)).map(n => [n, json(r, depth - 1)])), () => Array.from({ length: r(3) }, () => json(r, depth - 1))] : [])])();
/** То же значение: поля объектов — в обратном порядке. */
const flipped = (v: any): any => (Array.isArray(v) ? v.map(flipped) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, flipped(x)])) : v);
const sorted = (v: any): any => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);
const distinct = (list: any[]) => [...new Map(list.map(v => [JSON.stringify(sorted(v)), v])).values()];
const listed = (r: Rnd, make: () => any) => { const list = distinct(Array.from({ length: 1 + r(3) }, make)); return r(3) ? { enum: list } : { const: list[0] }; };
type Pair = { a: any; as: Schemas; b: any; bs: Schemas };
function make(r: Rnd, depth: number): any {
  const leaf = () => pick(r, [() => ({ type: 'string' }), () => ({ type: 'integer' }), () => ({ type: 'number' }), () => ({ type: 'boolean' }), () => ({ type: ['integer', 'null'] }), () => ({ type: 'string', enum: ['x', 'y'].slice(r(2)) }), () => ({ const: pick(r, ['x', 1, null]) }), () => ({}), () => ({ type: ['string', 'null'], enum: ['x', null] }), () => listed(r, () => json(r, 2)), () => ({ type: 'number', ...listed(r, () => pick(r, [0, 1, 1.5])) })])();
  if (depth <= 0) return r(4) ? leaf() : link(pick(r, COMPONENTS));
  return pick(r, [leaf, () => link(pick(r, COMPONENTS)), () => ({ type: 'array', items: make(r, depth - 1) }), () => ({ [pick(r, ['anyOf', 'oneOf'])]: r(2) ? [make(r, depth - 1), { type: 'null' }] : [{ type: 'null' }, make(r, depth - 1)] }), () => ({ type: 'object', additionalProperties: make(r, depth - 1) }), () => record(r, depth), () => record(r, depth)])();
}
function record(r: Rnd, depth: number): any {
  const names = FIELDS.filter(() => r(2)), need = names.filter(() => r(2));
  return { type: 'object', properties: Object.fromEntries(names.map(n => [n, make(r, depth - 1)])), ...(need.length ? { required: need } : {}), ...pick(r, [{ additionalProperties: false }, { additionalProperties: false }, { additionalProperties: false }, {}, { additionalProperties: true }, { additionalProperties: {} }]) };
}
const components = (r: Rnd): Schemas => ({ Tree: record(r, 2), Leaf: record(r, 1) });
/** Другая версия той же схемы: правка одного-двух мест. */
function edited(r: Rnd, x: { root: any; schemas: Schemas }): { root: any; schemas: Schemas } {
  const y = structuredClone(x), spots: [any, string][] = [];
  const walk = (o: any, k: string) => {
    const s = o[k]; spots.push([o, k]);
    if (s.items) walk(s, 'items');
    if (s.additionalProperties && s.additionalProperties !== true) walk(s, 'additionalProperties');
    for (const p of Object.keys(s.properties ?? {})) walk(s.properties, p);
    for (const l of [s.anyOf, s.oneOf]) l?.forEach((_: any, i: number) => walk(l, String(i)));
  };
  walk(y, 'root'); for (const n of COMPONENTS) walk(y.schemas, n);
  for (let i = r(3); i > 0; i--) {
    const [o, k] = pick(r, spots), s = o[k];
    if (s === undefined) continue;
    if (s.properties && r(2)) { const n = pick(r, FIELDS); if (r(2)) s.properties[n] = make(r, 1); else s.required = (s.required ?? []).includes(n) ? s.required.filter((q: string) => q !== n) : [...(s.required ?? []), n]; } else if (!COMPONENTS.includes(k)) o[k] = r(2) ? { anyOf: [s, { type: 'null' }] } : make(r, 1);
  }
  return y;
}
/** Значение по схеме; ссылки глубже предела — самое короткое, что есть. Подходит ли оно, решает Ajv, а не генератор. */
function value(r: Rnd, s: any, schemas: Schemas, depth: number): any {
  if (depth < -12) return null;   // схема требует саму себя: конечного значения у неё нет
  if (s.$ref) return value(r, schemas[s.$ref.split('/').at(-1)], schemas, depth - 1);
  if (Object.hasOwn(s, 'const')) return s.const;
  if (s.enum) return pick(r, s.enum);
  const either = s.anyOf ?? s.oneOf;
  if (either) return value(r, depth <= 0 ? either.find((x: any) => x.type === 'null') ?? either[0] : pick(r, either), schemas, depth - 1);
  const type = s.type === undefined ? pick(r, ['string', 'null', 'integer', 'object', 'array']) : pick(r, [s.type].flat());
  if (type === 'object') return Object.fromEntries([...Object.entries<any>(s.properties ?? {}).filter(([k]) => s.required?.includes(k) || depth > 0 && r(3)).map(([k, x]) => [k, value(r, x, schemas, depth - 1)]), ...(s.additionalProperties !== false && depth > 0 && r(2) ? [pick(r, FIELDS)].filter(k => !s.properties?.[k]).map(k => [k, typeof s.additionalProperties === 'object' && Object.keys(s.additionalProperties).length ? value(r, s.additionalProperties, schemas, depth - 1) : json(r, 1)]) : []), ...(s.required ?? []).filter((k: string) => !s.properties?.[k]).map((k: string) => [k, 'что угодно'])]);
  return type === 'array' ? (depth > 0 ? Array.from({ length: r(3) }, () => (s.items ? value(r, s.items, schemas, depth - 1) : 1)) : []) : type === 'null' ? null : type === 'integer' ? r(5) - 2 : type === 'number' ? pick(r, [1, 1.5]) : type === 'boolean' ? !r(2) : pick(r, ['x', 'y', 'z']);
}

const doc = (action: string, payload: any, schemas: Schemas) => ({ asyncapi: '3.0.0', info: { title: 'x' }, channels: { a: { address: 't', messages: { M: { payload } } } }, operations: { [`${action}_m`]: { action, channel: { $ref: '#/channels/a' } } }, components: { schemas } });
const run = (p: Pair) => { const x = eventRoutes([{ service: 'a', doc: doc('send', p.a, p.as) }, { service: 'b', doc: doc('receive', p.b, p.bs) }]); return { status: x.unchecked.length ? 'unchecked' : x.routes[0]?.status, problems: x.routes[0]?.problems ?? [], unchecked: x.unchecked }; };
const accepts = (root: any, schemas: Schemas) => new Ajv({ strict: false, logger: false }).compile({ ...root, components: { schemas } });
// лишние поля приём отбрасывает, и routes их не сверяет: запрет у получателя для проверки снят
const lenient = (x: any): any => (Array.isArray(x) ? x.map(lenient) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k, v]) => k !== 'additionalProperties' || v !== false).map(([k, v]) => [k, lenient(v)])) : x);
/** Свидетель несовместимости: отправитель вправе прислать, получатель не примет. */
function witness(p: Pair, seed: number, tries = 25): any {
  const a = accepts(p.a, p.as), b = accepts(lenient(p.b), lenient(p.bs)), r = random(seed);
  for (let i = 0; i < tries; i++) { const v = value(r, p.a, p.as, 5); if (a(v) && !b(v)) return { v }; }
}
/** Обе схемы — по-прежнему схемы: Ajv их принимает. */
const valid = (p: Pair) => { try { accepts(p.a, p.as); accepts(p.b, p.bs); return true; } catch { return false; } };
/** Сокращение: убирает поля и заменяет узлы, пока схемы остаются схемами, а ошибка — той же. */
function shrink(p: Pair, fails: (p: Pair) => boolean): Pair {
  for (let again = true; again;) {
    again = false;
    const paths: (string | number)[][] = [], walk = (x: any, at: (string | number)[]) => { if (at.length) paths.push(at); if (x && typeof x === 'object') for (const k of Object.keys(x)) walk(x[k], [...at, k]); };
    walk(p, []);
    for (const path of paths) for (const to of [undefined, {}]) {
      const q = structuredClone(p); let o: any = q;
      for (const k of path.slice(0, -1)) o = o?.[k];
      if (!o || !(path.at(-1)! in o) || JSON.stringify(o[path.at(-1)!]) === '{}' && to || Array.isArray(o) && to === undefined) continue;
      if (to === undefined) delete o[path.at(-1)!]; else o[path.at(-1)!] = to;
      let still = false; try { still = valid(q) && fails(q); } catch { /* пример развалился */ }
      if (still && JSON.stringify(q).length < JSON.stringify(p).length) { p = q; again = true; break; }
    }
  }
  return p;
}
const report = (p: Pair, i: number, what: string) => `${what}: seed ${SEED}, пример ${i}, генератор ${GENERATOR}\nповтор: ROUTES_SEED=${SEED} ROUTES_ONLY=${i} node --test src/routes-random.test.ts\n${JSON.stringify(p, null, 1)}`;
function pairOf(i: number): { p: Pair; r: Rnd } {
  const r = random(SEED * 1_000_003 + i), schemas = components(r), root = r(3) ? make(r, 2) : link('Tree'), other = edited(r, { root, schemas });
  return { r, p: r(2) ? { a: root, as: schemas, b: other.root, bs: other.schemas } : { a: other.root, as: other.schemas, b: root, bs: schemas } };
}

test('генератор пар не изменился: иначе прежние seed и номера сбоев значат другое — тогда поднять GENERATOR', () => {
  const pairs = Array.from({ length: 50 }, (_, i) => { const r = random(1_000_003 + i), schemas = components(r), root = r(3) ? make(r, 2) : link('Tree'); return [root, schemas, edited(r, { root, schemas })]; });
  assert.deepEqual([GENERATOR, createHash('sha256').update(JSON.stringify(pairs)).digest('hex').slice(0, 12)], [1, '32e2cdb1001e']);
});

test('routes: где есть свидетель несовместимости, «сошлось» не сказано; схема сходится сама с собой', () => {
  let found = 0, ok = 0;
  for (const i of examples(CASES)) {
    const { p } = pairOf(i), got = run(p), seen = got.status === 'ok' || i % 10 === 0 ? witness(p, i) : undefined;   // остальным свидетель не нужен: «сошлось» не сказано
    if (got.status === 'ok') ok++;
    if (seen) found++;
    const wrong = (q: Pair) => run(q).status === 'ok' && !!witness(q, i, 200);
    if (seen && got.status === 'ok') { const q = shrink(p, wrong); assert.fail(`${report(q, i, 'сошлось, хотя получатель не примет')}\nзначение: ${JSON.stringify(witness(q, i, 200))}`); }
    const own = { a: p.a, as: p.as, b: p.a, bs: p.as }, same = run(own);
    if (same.status === 'mismatch') assert.fail(report(shrink(own, q => JSON.stringify([q.a, q.as]) === JSON.stringify([q.b, q.bs]) && run(q).status === 'mismatch'), i, `схема не сошлась сама с собой: ${same.problems.join('; ')}`));
  }
  // проверка не пустая: и свидетелей, и сошедшихся пар много
  if (ONLY === undefined) assert.ok(found > CASES / 100 && ok > CASES / 10, `свидетелей ${found}, сошлось ${ok} из ${CASES}`);
});

test('routes: запись того же иначе — тот же вердикт; порча одного узла — ответ, и не «сошлось» там, где схема не читается', () => {
  const said = (x: any): any => (Array.isArray(x) ? x.map(said) : x && typeof x === 'object' ? Object.fromEntries(Object.entries<any>(x).reverse().map(([k, v]) => [k, k === 'properties' ? Object.fromEntries(Object.entries<any>(v).reverse().map(([n, s]) => [n, said(s)])) : ['const', 'enum'].includes(k) ? flipped(v) : k === 'required' ? v : said(v)])) : x);
  const places = (x: { problems: string[] }) => x.problems.map(q => q.replace(/[{[].*[}\]]/, '…')).sort();   // значения показаны как записаны: порядок полей в них — свой
  const junk = [null, 5, 'текст', true, [], { type: 'bogus' }, { required: [null] }, { required: { includes: 1 } }, { $ref: '#/нет' }];
  for (const i of examples(CASES / 3)) {
    const { p, r } = pairOf(i), was = run(p);
    const moved = run({ a: link('Moved'), as: { ...p.as, Moved: p.a }, b: link('Moved'), bs: { ...p.bs, Moved: p.b } }), turned = run({ a: { ...said(p.a), description: 'то же' }, as: said(p.as), b: said(p.b), bs: said(p.bs) });
    for (const [x, what] of [[moved, 'схема вынесена в компонент'], [turned, 'другой порядок ключей']] as const) assert.deepEqual([x.status, places(x)], [was.status, places(was)], report(p, i, what));
    const q = structuredClone(p), side = pick(r, ['a', 'b'] as const), x = pick(r, junk), at = q[side], where = at.items ? [at, 'items'] : at.properties && Object.keys(at.properties).length ? [at.properties, Object.keys(at.properties)[0]] : [q, side];
    where[0][where[1]] = x;
    let got: ReturnType<typeof run>;
    try { got = run(q); } catch (e) { assert.fail(`${report(q, i, 'исключение')}\n${(e as Error).stack}`); }
    if (x !== true) assert.equal(got.status, 'unchecked', report(q, i, `испорчено: ${JSON.stringify(x)}`));
  }
});

test('routes: у перечисленных значений ответ точный — тот же, что у проверки каждого значения', () => {
  let ok = 0, bad = 0;
  for (const i of examples(CASES)) {
    const r = random(SEED * 2_000_003 + i), bs = components(r), as = components(r), about = pick<any>(r, [{}, record(r, 1), { type: 'number' }]), values = () => (about.type === 'number' ? pick(r, [0, 1, 1, 1.5]) : r(2) ? json(r, 2) : value(r, about, as, 3));
    const a = { ...(r(4) ? about : {}), ...listed(r, values) } as any, list = a.enum ?? [a.const], b = !r(4) ? { type: pick(r, ['integer', 'number', 'string', 'object', 'array']) } : r(3) ? make(r, 2) : { ...(r(2) ? about : {}), enum: distinct([...list.map(flipped), json(r, 1)].slice(r(2))) };
    const p = { a, as, b, bs }, refs = JSON.stringify(a).includes('$ref');
    const verdict = (q: Pair, closed = false) => { const mine = accepts(q.a, q.as), its = accepts(closed ? q.b : lenient(q.b), closed ? q.bs : lenient(q.bs)), real = (q.a.enum ?? [q.a.const]).filter((v: any) => mine(v)); return !real.length ? 'пусто' : real.every((v: any) => its(v)) ? 'ok' : 'mismatch'; };
    // значение, которое получатель перечислил, но сам же запретил лишним полем, — не примет: здесь верны оба ответа
    const wrong = (q: Pair) => { if (!q.a.enum && !Object.hasOwn(q.a, 'const')) return false; const got = run(q).status, want = verdict(q); return got !== 'unchecked' && got !== want && got !== verdict(q, true); };
    if (wrong(p)) { const q = shrink(p, wrong); assert.fail(`${report(q, i, `routes: ${run(q).status}, по значениям: ${verdict(q)}`)}${refs ? ' (есть ссылки)' : ''}`); }
    const got = run(p).status; if (got === 'ok') ok++; else if (got === 'mismatch') bad++;
  }
  if (ONLY === undefined) assert.ok(ok > CASES / 20 && bad > CASES / 10, `сошлось ${ok}, не сошлось ${bad} из ${CASES}`);
});
