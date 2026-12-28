// Точность чисел и единиц во внешних файлах (план 1.89, R1, R3–R5): контракты routes, начальные данные, services.yaml. Ожидания — текстом:
// обычный числовой литерал JavaScript испортил бы сам тест. Независимый судья записи — Go (json.Number и big.Rat).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { INT64_MAX, INT64_MIN, precisionEdges } from './bigint.ts';
import { exactNumber, Inexact, parseJsonNumbers, parseYamlExact } from './exact.ts';
import { eventRoutes } from './event-routes.ts';
import { upgrades } from './event-upgrade.ts';
import { prepare } from './event-routes.ts';
import { readContract } from './project-contract.ts';
import { readRows, seedSQL } from './seed.ts';

const dir = mkdtempSync(join(tmpdir(), 'specscript-exact-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const A = '9007199254740992', B = '9007199254740993';
const SEED = Number(process.env.EXACT_SEED ?? 1), CASES = Number(process.env.EXACT_CASES ?? 400);

const EDGES = [...precisionEdges, INT64_MIN, INT64_MIN - 1n, INT64_MAX, INT64_MAX + 1n, 0n].map(String);
const FORMS = ['-0', '0.0', '1.0', '1e0', '10e-1', '1.50', '0.1', '1.5e-7', '9007199254740993.0', '9.007199254740993e15', '1e400', '1.0000000000000001', '1e-400', '123456789.123'];

test('число внешнего файла — ровно то, что записано: судит Go', () => {
  const sources = [...EDGES, ...FORMS], file = join(dir, 'judge.go'), say = (x: number | bigint | Inexact) => x instanceof Inexact ? 'inexact' : String(x);
  writeFileSync(file, `package main
import ("encoding/json"; "fmt"; "math/big"; "os"; "strings")
func main() {
  var in [][2]string
  if err := json.NewDecoder(os.Stdin).Decode(&in); err != nil { panic(err) }
  for _, p := range in {
    d := json.NewDecoder(strings.NewReader(p[0])); d.UseNumber()
    var n json.Number
    if err := d.Decode(&n); err != nil { panic(err) }
    want, _ := new(big.Rat).SetString(n.String()); got, ok := new(big.Rat).SetString(p[1])
    fmt.Println(ok && want.Cmp(got) == 0)
  }
}`);
  const out = execFileSync('go', ['run', file], { encoding: 'utf8', input: JSON.stringify(sources.map(s => [s, say(exactNumber(s))])) }).trim().split('\n');
  assert.deepEqual(sources.filter((_, i) => out[i] !== 'true'), ['1.0000000000000001', '1e-400']);   // их не представить: не округлены, а названы
  assert.deepEqual([exactNumber('1e999999999'), exactNumber('9'.repeat(5000))].map(x => x instanceof Inexact), [true, true]);
});

test('JSON и YAML: соседние числа различаются, малые остаются number, строки и null — собой', () => {
  for (const s of EDGES) {
    const n = BigInt(s), want = Number.isSafeInteger(Number(s)) ? Number(s) : n;
    assert.deepEqual([parseJsonNumbers(`{"v":[${s}]}`), parseYamlExact(`v: [${s}]`)], [{ v: [want] }, { v: [want] }], s);
    assert.equal(JSON.stringify(parseJsonNumbers(`{"v":${s}}`)), `{"v":${s}}`);
  }
  assert.deepEqual(parseYamlExact(`a: "${B}"\nb: null\nc: 007\nd: +5\ne: 1.5\nf: false\ng: "007"\n1: x\n`), { a: B, b: null, c: 7, d: 5, e: 1.5, f: false, g: '007', 1: 'x' });
  assert.throws(() => parseYamlExact('a: 1\nb: 1.0000000000000001'), /строка 2: число 1\.0000000000000001 не сохранить точно/);
  assert.throws(() => parseYamlExact('a: [1'), /./);
});

let files = 0;
/** Контракт — текстом: цифры записи не проходят через number. */
const contract = (side: 'a' | 'b', schema: string, schemas = '{}') => {
  const file = join(dir, `${files++}.json`), act = side === 'a' ? 'send' : 'receive';
  writeFileSync(file, `{"asyncapi":"3.0.0","info":{"title":"${side} events"},"channels":{"c":{"address":"t","messages":{"M":{"payload":${schema}}}}},"operations":{"m":{"action":"${act}","channel":{"$ref":"#/channels/c"}}},"components":{"schemas":${schemas}}}`);
  return { service: side, doc: readContract(file), file };
};
const verdict = (a: string, b: string, as?: string, bs?: string) => { const x = eventRoutes([contract('a', a, as), contract('b', b, bs)]); return { status: x.unchecked.length ? 'unchecked' : x.routes[0]?.status, problems: (x.routes[0]?.problems ?? []).join('; '), unchecked: x.unchecked, notes: (x.routes[0]?.notes ?? []).join('; ') }; };
const obj = (v: string) => `{"type":"object","required":["v"],"properties":{"v":${v}}}`;

test('const и enum: соседние большие числа — разные значения', () => {
  const int = (v: string) => `{"type":"integer","const":${v}}`;
  const cases: [string, string, 'ok' | 'mismatch', RegExp?][] = [
    [int(A), int(A), 'ok'], [int(B), int(B), 'ok'],
    [int(B), int(A), 'mismatch', new RegExp(B)], [int(A), int(B), 'mismatch', new RegExp(A)],
    [int(`-${B}`), int(`-${A}`), 'mismatch', new RegExp(`-${B}`)], [int(INT64_MAX.toString()), int('9223372036854775806'), 'mismatch', /9223372036854775807/],
    [int(B), `{"type":"string","const":"${B}"}`, 'mismatch', new RegExp(`${B}, а нужно string`)], [`{"const":${B}}`, `{"const":"${B}"}`, 'mismatch'],
    [`{"enum":[${A},${B}]}`, int(A), 'mismatch', new RegExp(`не знает значений ${B}`)], [int(B), `{"enum":[${A},${B}]}`, 'ok'],
    [int(B), '{"type":"number"}', 'ok'], [int(B), '{"type":["integer","null"]}', 'ok'], [`{"type":"number","const":${B}.0}`, int(B), 'ok'], [int('9.007199254740993e15'), int(A), 'mismatch'],
    [int('1.0'), int('1e0'), 'ok'], ['{"const":1e400}', '{"type":"integer"}', 'ok'],
    [`{"type":"array","items":{"type":"object","required":["n"],"properties":{"n":${int(B)}}}}`, `{"type":"array","items":{"type":"object","required":["n"],"properties":{"n":${int(A)}}}}`, 'mismatch', /v\[\]\.n/],
    [`{"enum":[{"x":1,"n":${B}}]}`, `{"enum":[{"n":${B},"x":1}]}`, 'ok'], [`{"enum":[{"x":1,"n":${B}}]}`, `{"enum":[{"n":${A},"x":1}]}`, 'mismatch'],
    [`{"enum":[[1,${B}]]}`, `{"type":"array","items":${'{"enum":[1,' + A + ']}'}}`, 'mismatch', new RegExp(B)],
  ];
  for (const [a, b, status, why] of cases) {
    const got = verdict(obj(a), obj(b)), moved = verdict(obj('{"$ref":"#/components/schemas/V"}'), obj('{"$ref":"#/components/schemas/V"}'), `{"V":${a}}`, `{"V":${b}}`);
    assert.deepEqual([got.status, moved.status, got.problems], [status, status, moved.problems], `${a} → ${b}: ${got.problems}`);
    if (why) assert.match(got.problems, why);
  }
});

// моменты домена приводит к UTC сам домен (moment.test.ts); в контракте значение — текст: получатель сверяет его побуквенно
test('моменты, даты и Unicode в контракте: равны только одинаково записанные; формат момента и даты — разные', () => {
  const str = (v: string, more = '') => `{"type":"string","const":${JSON.stringify(v)}${more}}`, time = ',"format":"date-time"', day = ',"format":"date"', zulu = '2026-11-03T07:00:00Z', msk = '2026-11-03T10:00:00+03:00', nfc = '\u00e9', nfd = 'e\u0301';
  const cases: [string, string, 'ok' | 'mismatch'][] = [
    [str(zulu, time), str(zulu, time), 'ok'], [str(msk, time), str(zulu, time), 'mismatch'], [str('2026-11-03', day), str(zulu, time), 'mismatch'],
    ['{"type":"string","format":"date"}', '{"type":"string","format":"date-time"}', 'mismatch'], ['{"type":"string","format":"date-time"}', '{"type":"string","format":"date-time"}', 'ok'],
    [str(nfc), str(nfc), 'ok'], [str(nfd), str(nfc), 'mismatch'], [str(nfc), `{"enum":[${JSON.stringify(nfd)},${JSON.stringify(nfc)}]}`, 'ok'],
  ];
  for (const [a, b, status] of cases) { const got = verdict(obj(a), obj(b)); assert.equal(got.status, status, `${a} → ${b}: ${got.problems}`); }
});

test('число, которого не представить, — «не проверено» с местом, а не «сошлось»', () => {
  for (const schema of ['{"const":1.0000000000000001}', '{"enum":[1,{"a":[1e-400]}]}', '{"const":1e999999999}']) {
    const got = verdict(obj(schema), obj(schema));
    assert.equal(got.status, 'unchecked', schema);
    assert.ok(got.unchecked.every(u => /#\/channels\/c\/messages\/M\/payload\/properties\/v\/(const|enum\/1\/a\/0)$/.test(u.at) && /не представить точно/.test(u.text)), JSON.stringify(got.unchecked));
    const c = (side: 'a' | 'b') => prepare(contract(side, obj(schema))), [u] = upgrades([c('a'), c('b')], [prepare(contract('a', obj('{"const":1}'))), prepare(contract('b', obj('{"const":1}')))]);
    assert.equal(u.order, 'unknown');
  }
  assert.equal(verdict(obj('{"type":"number","example":1.0000000000000001,"default":1e-400}'), obj('{"type":"number"}')).status, 'ok');   // пояснения не сверяются
});

const order = (was: [string, string], now: [string, string]) => { const p = (side: 'a' | 'b', s: string) => prepare(contract(side, s)); const [u] = upgrades([p('a', now[0]), p('b', now[1])], [p('a', was[0]), p('b', was[1])]); return [...Object.values(u.fits), u.order]; };
test('порядок обновления: смена большого числа, единицы и масштаба — переходный период', () => {
  const dict = (x: string) => `{"type":"object","additionalProperties":${x}}`, field = (x: string) => `{"type":"object","properties":{"amount":${x}}}`, cross = ['ok', 'mismatch', 'mismatch', 'ok', 'transition'];
  const c = (v: string) => obj(`{"type":"integer","const":${v}}`);
  assert.deepEqual(order([c(A), c(A)], [c(B), c(B)]), cross);
  assert.deepEqual(order([c(A), c(A)], [c(B), obj(`{"enum":[${A},${B}]}`)]), ['ok', 'mismatch', 'ok', 'ok', 'receiver-first']);
  assert.deepEqual(order([dict('{"x-unit":"RUB"}'), field('{"x-unit":"RUB"}')], [dict('{"x-unit":"USD"}'), field('{"x-unit":"USD"}')]), cross);
  assert.deepEqual(order([dict('{"x-scale":0}'), field('{"x-scale":0}')], [dict('{"x-scale":2}'), field('{"x-scale":2}')]), cross);
});

test('единица и масштаб: одно и то же, как ни запиши значение — словарём, полем, ссылкой, с null', () => {
  const dict = (x: string) => `{"type":"object","additionalProperties":${x}}`, field = (x: string) => `{"type":"object","properties":{"amount":${x}}}`, about = (o: object) => JSON.stringify(o);
  const forms: [string, (a: string, b: string) => [string, string]][] = [['словарь → поле', (a, b) => [dict(a), field(b)]], ['поле → словарь', (a, b) => [field(a).replace('{', '{"additionalProperties":false,'), dict(b)]], ['два словаря', (a, b) => [dict(a), dict(b)]], ['два поля', (a, b) => [field(a), field(b)]],
    ['в списке', (a, b) => [obj(`{"type":"array","items":${dict(a)}}`), obj(`{"type":"array","items":${field(b)}}`)]]];
  const marks: [object, object, RegExp | undefined][] = [[{ 'x-unit': 'RUB' }, { 'x-unit': 'USD' }, /amount|\{\}/], [{ 'x-scale': 0 }, { 'x-scale': 2 }, /знаков после запятой/], [{ 'x-unit': 'RUB', 'x-scale': 2 }, { 'x-unit': 'RUB', 'x-scale': 2 }, undefined], [{ 'x-unit': 'RUB', 'x-scale': 0 }, { 'x-unit': 'RUB', 'x-scale': 2 }, /отправителя — 0, у получателя — 2/]];
  for (const [name, make] of forms) for (const type of [{}, { type: 'integer' }]) for (const [x, y, why] of marks) {
    const a = about({ ...type, ...x }), b = about({ ...type, ...y }), nul = (s: string) => `{"oneOf":[${s},{"type":"null"}]}`, link = '{"$ref":"#/components/schemas/V"}', what = `${name}: ${a} → ${b}`;
    const got = [verdict(...make(a, b)), verdict(...make(link, link), `{"V":${a}}`, `{"V":${b}}`), verdict(...make('type' in type ? nul(a) : a, 'type' in type ? nul(b) : b))];
    assert.deepEqual(got.map(g => g.status), Array(3).fill(why ? 'mismatch' : 'ok'), `${what}: ${got.map(g => g.problems)}`);
    if (why) for (const g of got) { assert.match(g.problems, why); assert.doesNotMatch(g.problems, /поле не описал/); }
  }
  // конечное значение объекта: единица — из словаря
  assert.match(verdict('{"type":"object","additionalProperties":{"x-unit":"RUB"},"const":{"amount":5}}', field('{"x-unit":"USD"}')).problems, /RUB.*USD/);
  // одноимённая единица типа не доказывает; явное поле важнее словаря; запрет лишних полей — поля не бывает
  assert.match(verdict(dict('{"x-unit":"RUB"}'), field('{"type":"integer","x-unit":"RUB"}')).problems, /приходит любое, а нужно integer/);
  assert.equal(verdict('{"type":"object","additionalProperties":{"x-unit":"USD"},"properties":{"amount":{"x-unit":"RUB"}}}', field('{"x-unit":"RUB"}')).status, 'ok');
  assert.equal(verdict('{"type":"object","additionalProperties":false}', field('{"x-unit":"USD"}')).status, 'ok');
  assert.match(verdict(dict('{"x-unit":"RUB"}'), '{"type":"object","required":["amount"],"properties":{"amount":{"x-unit":"RUB"}}}').problems, /нет поля amount/);
  // сведения только у получателя — предупреждение, у отправителя при свободном получателе — молча
  assert.match(verdict(dict('{}'), field('{"x-unit":"USD"}')).notes, /USD — только у получателя/);
  assert.deepEqual([verdict(dict('{"x-unit":"RUB"}'), field('{}'))].map(x => [x.status, x.notes]), [['ok', '']]);
});

// Случайные конечные наборы у границ, с единицами. Судья — включение по цифрам записи и равенство единиц: Ajv чисел за 2^53 не различает
test('случайные наборы у границ точности: ответ — включение по записи, перенос в $ref и порядок вариантов его не меняют', () => {
  let seed = SEED >>> 0; const r = (n: number) => { seed = (seed + 0x6D2B79F5) >>> 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) % n; };
  let ok = 0, bad = 0;
  for (let i = 0; i < CASES; i++) {
    const set = () => [...new Set(Array.from({ length: 1 + r(3) }, () => EDGES[r(EDGES.length)]))], a = set(), b = r(2) ? [...new Set([...a, ...set()])] : set(), unit = () => ['RUB', 'USD'][r(4) ? 0 : 1], [ua, ub] = [unit(), unit()];
    const s = (list: string[], u: string) => `{"enum":[${list}],"x-unit":"${u}"}`, dict = r(2), wrap = (x: string) => dict ? `{"type":"object","additionalProperties":${x}}` : `{"type":"object","properties":{"amount":${x}}}`, field = (x: string) => `{"type":"object","properties":{"amount":${x}}}`;
    const want = a.every(v => b.includes(v)) && ua === ub ? 'ok' : 'mismatch', link = '{"$ref":"#/components/schemas/V"}';
    const got = [verdict(wrap(s(a, ua)), field(s(b, ub))), verdict(wrap(link), field(link), `{"V":${s(a, ua)}}`, `{"V":${s([...b].reverse(), ub)}}`)].map(x => x.status);
    assert.deepEqual(got, [want, want], `повтор: EXACT_SEED=${SEED} node --test src/exact.test.ts, пример ${i}: ${wrap(s(a, ua))} → ${field(s(b, ub))}`);
    if (want === 'ok') ok++; else bad++;
  }
  assert.ok(ok > CASES / 10 && bad > CASES / 10, `сошлось ${ok}, не сошлось ${bad}`);
});

test('seed: большое целое попадает в SQL без округления, вне диапазона поля — ошибка', () => {
  const file = join(dir, 'rows.yaml'), column = (name: string, kind: string) => ({ name, path: [name], kind }) as any;
  const ir = { aggregates: { Limit: { dictionary: {}, fields: { id: { type: 'string' }, big: { type: 'int', big: true }, plain: { type: 'int' } }, commands: {} } } };
  const rel = { tables: [{ role: 'root', aggregate: 'Limit', name: 'limits', columns: [column('id', 'text'), column('big', 'bigint'), column('plain', 'bigint')] }] } as any;
  const of = (text: string) => { writeFileSync(file, `Limit:\n  - ${text}\n`); const x = seedSQL(ir, rel, readRows(file)); return x.problems.filter(p => !/sortOrder|status/.test(p)).concat(x.sql); };
  assert.match(of(`{ id: ${B}, big: ${B}, plain: 9007199254740991 }`).join(), new RegExp(`\\('${B}', ${B}, 9007199254740991\\)`));
  assert.match(of(`{ id: a, big: 1, plain: ${B} }`).join(), /Limit\[1\]\.plain: 9007199254740993 — нужно .*@bigint/);
  assert.match(of('{ id: a, big: 9223372036854775808, plain: 1 }').join(), /Limit\[1\]\.big: 9223372036854775808 — нужно целое int64/);
});
