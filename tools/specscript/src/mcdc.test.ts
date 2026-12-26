// node --test: независимое влияние частей условий (coverage --mcdc, M2 плана 1.49).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { observer, type Seen } from './coverage/conditions.ts';
import { canInfluence, leavesOf, mcdc, mcdcText } from './coverage/mcdc.ts';
import { layerProof } from './coverage/layers.ts';
import type { ScenarioResult, Status } from './e2e-plan.ts';
import { WAY } from './e2e-plan.ts';
import { verdict, type RunReport } from './e2e-verdict.ts';
import { buildMatrix, matrixProblem, type Matrix } from './matrix.ts';

const TOOLS = resolve(dirname(fileURLToPath(import.meta.url)), '..');
type Row = Record<string, boolean | null>;
// модель из одной проверки: каждый прогон — набор значений полей; null — поля нет
type Name = { scenario: string; step?: number; role?: string };
function report(expr: string, rows: Row[], matrix?: Matrix, names: Name[] = []) {
  const ir = { aggregates: { Doc: { fields: {}, commands: { Do: { guards: [{ expr, error: 'Bad' }], branches: [] } } } }, actors: [], types: {} } as any;
  const seen: Seen[] = [];
  rows.forEach((r, i) => {
    const input = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null));
    // итог условия — тот, который подтверждают его части
    for (const ok of ['true', 'false'] as const) {
      const got: Seen[] = [];
      observer(ir, l => got.push({ ...l, ...(names[i] ?? { scenario: `r${i}` }) }), true)('Doc.Do.@guard#0', { input, self: {} }, ok);
      if (got.some(l => l.path === '' && l.values)) seen.push(...got);
    }
  });
  return mcdc(ir, seen, matrix ? { proof: layerProof(matrix) } : {});
}
const rows = (names: string[]) => Array.from({ length: 2 ** names.length }, (_, n) => Object.fromEntries(names.map((k, i) => [k, !!(n >> i & 1)])) as Row);
const bits = (s: string) => ({ a: s[0] === '1', b: s[1] === '1', c: s[2] === '1' }) as Row;
const status = (r: ReturnType<typeof report>) => Object.fromEntries(r.influences.map(i => [i.written, i.status]));

test('A && B && C: 111, 011, 101, 110 — три строгие пары; значения за коротким замыканием помечены', () => {
  const r = report('input.a && input.b && input.c', ['111', '011', '101', '110'].map(bits));
  assert.deepEqual(r.influences.map(i => [i.written, i.status, i.pair!.map(w => w.scenario).join(), i.restored ?? false]),
    [['input.a', 'strict', 'r0,r1', true], ['input.b', 'strict', 'r0,r2', true], ['input.c', 'strict', 'r0,r3', false]]);
  // без 101: b ложной не была
  assert.deepEqual(report('input.a && input.b && input.c', ['111', '011', '110'].map(bits)).influences.map(i => i.reason ?? i.status), ['strict', 'one-value', 'strict']);
});

test('оба значения были, а влияние не показано; маскирующая пара — отдельно от строгой', () => {
  // a менялась, но итог решала b
  const r = report('input.a || input.b', [{ a: true, b: true }, { a: false, b: true }, { a: false, b: false }]);
  assert.deepEqual(r.influences.map(i => [i.written, i.status, i.reason, i.decisive]), [['input.a', 'missing', 'no-pair', ['false']], ['input.b', 'strict', undefined, undefined]]);
  // остальные части разные, но в каждом прогоне решает a
  const m = report('(input.a && input.b) || input.c', [{ a: true, b: true, c: false }, { a: false, b: true, c: false }, { a: true, b: false, c: false }]);
  assert.deepEqual(status(m), { 'input.a': 'strict', 'input.b': 'strict', 'input.c': 'missing' });
  const k = report('input.a && (input.b || input.c)', [{ a: true, b: true, c: false }, { a: false, b: false, c: true }]);
  assert.equal(status(k)['input.a'], 'masking');
});

// матрица из прогонов: слой — по окружению; шаг — номер исполненного шага сценария
type Did = { scenario: string; step?: number; status?: Status; way?: 'passed' | 'failed' | 'skipped' };
function matrixOf(...runs: { layer: 'http' | 'go'; did: Did[]; stale?: string }[]): Matrix {
  const step = (n: number) => ({ step: n, operation: 'Doc.Do', aggregate: 'Doc', role: 'R', transitions: [], events: [] });
  const ids = [...new Set(runs.flatMap(r => r.did.map(d => d.scenario)))];
  const m = buildMatrix({ project: 'p', now: { model: 'm', scenarios: 's', tools: 't' }, rows: ids.map(id => ({ id, title: id, source: { file: 'f' }, steps: [step(1), step(2)] })), runs: runs.map((r, i) => {
    const scenarios = r.did.map(({ scenario, step = 1, status = 'passed', way }): ScenarioResult => ({ id: scenario, title: scenario, source: { file: 'f' }, status, required: true, repeat: '', durationMs: 0, steps: [{ step, operation: 'Do', transport: 'network', status, requests: [],
      observations: [{ expectation: 'весь итог — как в модели', source: 'model', status: status === 'failed' ? 'failed' : 'passed' }, ...(way ? [{ expectation: WAY, source: 'model' as const, status: way }] : [])] }] }));
    const cleanup = { status: 'done' as const };
    return { ...(r.stale ? { stale: r.stale } : {}), report: { schemaVersion: 2, model: 'm', scenariosHash: 's', tools: 't', environment: { transport: r.layer === 'http' ? 'tcp' : 'call' }, selection: { full: false }, layers: {}, scenarios, outcome: verdict({ full: false, scenarios, interrupted: false, cleanup }), run: { id: String(i), startedAt: '', durationMs: 0, interrupted: false, cleanup, args: [] } } as unknown as RunReport };
  }) });
  assert.equal(matrixProblem(JSON.parse(JSON.stringify(m))), undefined);
  return m;
}
const permutations = <T>(xs: T[]): T[][] => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => permutations(xs.filter((_, k) => k !== i)).map(p => [x, ...p])));
const layered = (expr: string, names: string[], m?: Matrix) => report(expr, names.map(n => bits(n)), m, names.map(scenario => ({ scenario })));
const own = (r: ReturnType<typeof report>, written = 'input.a') => r.influences.find(i => i.written === written)!;

test('пара слоя — независимо от пары симулятора: 24 порядка дают одно и то же; без половины подтверждения нет', () => {
  const expr = 'input.a || (input.b && input.c)', did = (...s: string[]) => matrixOf({ layer: 'http', did: s.map(scenario => ({ scenario })) }), m = did('001', '101');
  const first = layered(expr, ['000', '100', '001', '101'], m);
  for (const p of permutations(['000', '100', '001', '101'])) for (const x of [m, did('101', '001')]) assert.deepEqual(layered(expr, p, x), first, p.join());
  const a = own(first);
  assert.deepEqual([a.status, a.pair!.map(w => w.scenario), a.layers!.map(l => [l.layer, l.proof, l.status, l.scenarios, l.pair!.map(w => w.decision)])],
    ['strict', ['100', '000'], [['http', 'result', 'strict', ['101', '001'], [true, false]]]]);
  assert.deepEqual(first.layers!.map(l => [l.layer, l.pairs, l.decisions]), [['http', 1, 0]]);
  assert.match(mcdcText(first, false).join('\n'), /итог шага, своя пара: 101 — истинно; 001 — ложно \(строгая пара/);
  const half = layered(expr, ['000', '100', '001', '101'], did('101'));
  assert.deepEqual([own(half).status, own(half).pair, own(half).layers, half.layers![0].pairs], ['strict', a.pair, [], 0]);
  // слои не влияют на итог симулятора и на недостающее
  const plain = layered(expr, ['000', '100', '001', '101']);
  assert.deepEqual(plain.influences, first.influences.map(({ layers, ...i }) => i));
  assert.equal(plain.layers, undefined);
});

test('слои: у каждого своя пара; маскирующая на слое при строгой у симулятора; строгая важнее решения в трассе', () => {
  const expr = 'input.a || (input.b && input.c)', all = ['000', '100', '001', '101'];
  const two = own(layered(expr, all, matrixOf({ layer: 'http', did: [{ scenario: '001' }, { scenario: '101' }] }, { layer: 'go', did: [{ scenario: '000' }, { scenario: '100' }] })));
  assert.deepEqual(two.layers!.map(l => [l.layer, l.scenarios, !!l.pair]).sort(), [['go', ['100', '000'], false], ['http', ['101', '001'], true]]);
  // половины на разных слоях пары не образуют
  assert.deepEqual(own(layered(expr, all, matrixOf({ layer: 'http', did: [{ scenario: '001' }] }, { layer: 'go', did: [{ scenario: '101' }] }))).layers, []);
  const and = 'input.a && (input.b || input.c)', seen = ['110', '010', '001'];
  const mask = own(layered(and, seen, matrixOf({ layer: 'http', did: [{ scenario: '110' }, { scenario: '001' }] })));
  assert.deepEqual([mask.status, mask.layers!.map(l => [l.status, l.scenarios])], ['strict', [['masking', ['110', '001']]]]);
  const traced = own(layered(and, seen, matrixOf({ layer: 'http', did: [{ scenario: '110', way: 'passed' }, { scenario: '001', way: 'passed' }, { scenario: '010' }] })));
  assert.deepEqual(traced.layers!.map(l => [l.status, l.proof, l.scenarios]), [['strict', 'result', ['110', '010']]]);
  // из равных пар — та, где решение видно
  const tie = own(layered(expr, all, matrixOf({ layer: 'http', did: [{ scenario: '000' }, { scenario: '100' }, { scenario: '001', way: 'passed' }, { scenario: '101', way: 'passed' }] })));
  assert.deepEqual(tie.layers!.map(l => [l.proof, l.scenarios]), [['decision', ['101', '001']]]);
  // одна половина с решением, прежний прогон
  assert.deepEqual(own(layered(expr, all, matrixOf({ layer: 'http', did: [{ scenario: '000', way: 'passed' }, { scenario: '100' }] }))).layers!.map(l => l.proof), ['result']);
  assert.deepEqual(own(layered(expr, all, matrixOf({ layer: 'http', did: [{ scenario: '000' }, { scenario: '100' }], stale: 'другая модель' }))).layers, []);
});

test('повторяющиеся наблюдения: шаги и роли; порядок ни на что не влияет; чужой шаг не подтверждает', () => {
  const list: [string, Name][] = [['11', { scenario: 's', step: 2, role: 'B' }], ['11', { scenario: 's', step: 1, role: 'B' }], ['01', { scenario: 't', step: 2, role: 'A' }], ['01', { scenario: 't', step: 2, role: 'B' }]];
  const of = (xs: typeof list, m?: Matrix) => report('input.a && input.b', xs.map(([v]) => ({ a: v[0] === '1', b: v[1] === '1' })), m, xs.map(([, n]) => n));
  const m = matrixOf({ layer: 'http', did: [{ scenario: 's', step: 2 }, { scenario: 't', step: 2 }] }), first = of(list, m);
  for (const p of permutations(list)) assert.deepEqual(of(p, m), first);
  const a = own(first), at = (w: any) => [w.scenario, w.step, w.role];
  assert.deepEqual([a.pair!.map(at), a.layers![0].pair!.map(at)], [[['s', 1, 'B'], ['t', 2, 'A']], [['s', 2, 'B'], ['t', 2, 'A']]]);
  assert.deepEqual([a.restored, a.layers![0].restored], [true, true]);   // при ложном a часть b не вычислялась
  assert.deepEqual(own(of(list, matrixOf({ layer: 'http', did: [{ scenario: 's', step: 1 }, { scenario: 't', step: 1 }] }))).layers, []);
});

test('слои матрицы: решение — только из трассы, сбой соседа не закрыт, прежний прогон не считается, без обеих половин слоя у пары нет', () => {
  type Ran = [scenario: string, status: Status, way?: 'passed' | 'failed' | 'skipped'];
  const run = (id: string, environment: Record<string, string>, ran: Ran[]): RunReport => {
    const scenarios = ran.map(([s, status, way]): ScenarioResult => ({ id: s, title: s, source: { file: 'f' }, status, required: true, repeat: '', durationMs: 0, steps: [{ step: 1, operation: 'Do', transport: 'network', status, requests: [],
      observations: [{ expectation: 'код ответа', source: 'response', status: 'passed' }, { expectation: 'весь итог — как в модели', source: 'model', status: status === 'failed' ? 'failed' : 'passed' }, ...(way ? [{ expectation: WAY, source: 'model' as const, status: way }] : [])] }] }));
    const cleanup = { status: 'done' as const };
    return { schemaVersion: 2, model: 'm', scenariosHash: 's', tools: 't', environment, selection: { full: false }, layers: {}, scenarios, outcome: verdict({ full: false, scenarios, interrupted: false, cleanup }), run: { id, startedAt: '', durationMs: 0, interrupted: false, cleanup, args: [] } } as unknown as RunReport;
  };
  const net = { transport: 'tcp' }, step = [{ step: 1, operation: 'Doc.Do', aggregate: 'Doc', role: 'R', transitions: [], events: [] }];
  const matrix = (...runs: { report: RunReport; stale?: string }[]) => {
    const m = buildMatrix({ project: 'p', now: { model: 'm', scenarios: 's', tools: 't' }, rows: ['r0', 'r1', 'r2', 'r3'].map(id => ({ id, title: id, source: { file: 'f' }, steps: step })), runs });
    assert.equal(matrixProblem(JSON.parse(JSON.stringify(m))), undefined);
    return m;
  };
  // r0 — оба истинны, r1 — a ложна, r2 — b ложна, r3 — то же, что r1
  const of = (...runs: { report: RunReport; stale?: string }[]) => report('input.a && input.b', [{ a: true, b: true }, { a: false, b: true }, { a: true, b: false }, { a: false, b: true }], matrix(...runs));
  const seen = (r: ReturnType<typeof report>) => r.influences.map(i => i.layers!.map(l => `${l.layer} ${l.proof} ${l.scenarios}`));
  const traced = of({ report: run('1', net, [['r0', 'passed', 'passed'], ['r1', 'passed', 'passed'], ['r2', 'passed']]) }, { report: run('2', { transport: 'call' }, [['r0', 'passed'], ['r2', 'passed']]) });
  assert.deepEqual(seen(traced), [['http decision r0,r1'], ['http result r0,r2', 'go result r0,r2']]);
  assert.deepEqual(traced.layers!.map(l => [l.layer, l.pairs, l.decisions]), [['http', 2, 1], ['go', 1, 0]]);
  // половину подтверждает любой прогон с теми же значениями; неполная трасса решения не показывает
  assert.deepEqual(seen(of({ report: run('1', net, [['r0', 'partial', 'skipped'], ['r3', 'passed', 'passed']]) })), [['http result r0,r3'], []]);
  // сбой одного из двух прогонов слоя; прежний прогон
  assert.deepEqual(seen(of({ report: run('1', net, [['r0', 'passed'], ['r1', 'passed']]) }, { report: run('2', net, [['r0', 'failed', 'failed']]) })), [[], []]);
  assert.deepEqual(seen(of({ report: run('1', net, [['r0', 'passed'], ['r1', 'passed']]), stale: 'другая модель' })), [[], []]);
  assert.equal(report('input.a && input.b', [{ a: true, b: true }]).layers, undefined);
});

test('повтор предиката меняется вместе; часть, от которой итог не зависит, — доказанная невозможность', () => {
  const r = report('(input.a && input.b) || (input.a && input.c)', rows(['a', 'b', 'c']));
  assert.deepEqual(r.influences.map(i => [i.written, i.paths, i.status]), [['input.a', ['1.1', '2.1'], 'strict'], ['input.b', ['1.2'], 'strict'], ['input.c', ['2.2'], 'strict']]);
  assert.deepEqual(status(report('input.a || (!input.a && input.a && input.b)', rows(['a', 'b']))), { 'input.a': 'strict', 'input.b': 'impossible' });
});

test('has(): без значения вторую часть не вычислить — пара есть и помечена; ошибка вычисления парой не становится', () => {
  const r = report('!has(input.a) || input.a', [{ a: false }, { a: null }]);
  assert.deepEqual(r.influences.map(i => [i.written, i.status, i.absent ?? false, i.reason]), [['has(input.a)', 'strict', true, undefined], ['input.a', 'missing', false, 'one-value']]);
  assert.deepEqual(status(report('input.a && input.b', [{ a: true, b: null }, { a: false, b: null }])), { 'input.a': 'missing', 'input.b': 'missing' });
});

test('сверка с независимым перебором: случайные выражения и наборы прогонов', () => {
  let s = 7; const rnd = (n: number) => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) % n;
  const names = ['a', 'b', 'c', 'd'];
  const gen = (d: number): string => { const k = d ? rnd(6) : 5; return k === 0 ? `!(${gen(d - 1)})` : k < 3 ? `(${gen(d - 1)} && ${gen(d - 1)})` : k < 5 ? `(${gen(d - 1)} || ${gen(d - 1)})` : `input.${names[rnd(4)]}`; };
  for (let n = 0; n < 300; n++) {
    const expr = gen(3), used = names.filter(x => expr.includes(`input.${x}`)), fn = new Function('input', `return ${expr}`) as (r: Row) => boolean;
    if (used.length < 2) continue;
    const all = rows(used), some = all.filter(() => rnd(3) > 0), flip = (r: Row, k: string) => ({ ...r, [k]: !r[k] }), got = report(expr, some);
    for (const k of used) {
      const affects = (r: Row) => fn(r) !== fn(flip(r, k)), i = got.influences.find(x => x.written === `input.${k}`)!;
      const strict = some.some(x => some.some(y => x[k] && !y[k] && fn(x) !== fn(y) && used.every(u => u === k || x[u] === y[u])));
      const masking = some.some(x => some.some(y => x[k] && !y[k] && fn(x) !== fn(y) && affects(x) && affects(y)));
      assert.equal(i.status, strict ? 'strict' : masking ? 'masking' : all.some(affects) ? 'missing' : 'impossible', `${expr}: ${k} на ${JSON.stringify(some)}`);
    }
  }
});

test('командная строка: ветклиника — числа сходятся, у пары оба сценария, --missing оставляет пробелы', () => {
  const run = (...a: string[]) => JSON.parse(spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'coverage', '--mcdc', '--json', ...a], { cwd: resolve(TOOLS, '../../examples/vetclinic'), encoding: 'utf8' }).stdout);
  const all = run(), r = all.result.mcdc;
  assert.equal(all.ok, true);
  assert.equal(r.strict + r.masking + r.impossible + r.missing, r.parts);
  assert.equal(r.influences.length, r.parts);
  assert.ok(r.influences.every((i: any) => (i.status === 'strict' || i.status === 'masking') === !!i.pair && (!i.pair || i.pair[0].decision !== i.pair[1].decision)));
  const left = run('--missing').result.mcdc;
  assert.equal(left.influences.length, r.missing + r.impossible);
  assert.equal(run('--operation', 'Нет.Такой').diagnostics[0].code, 'cli.option');
  assert.equal(run('--base', 'HEAD').diagnostics[0].code, 'cli.option');
  // матрица другой модели (условие могло быть записано иначе) не принимается целиком; не матрица — ошибка вызова
  const dir = mkdtempSync(join(tmpdir(), 'specscript-mcdc-'));
  try {
    writeFileSync(join(dir, 'matrix.json'), JSON.stringify(buildMatrix({ project: 'p', now: { model: 'm', scenarios: 's', tools: 't' }, rows: [], runs: [] })));
    const old = run('--matrix', dir);
    assert.deepEqual([old.ok, old.diagnostics[0].code, old.result?.mcdc], [false, 'e2e.snapshot', undefined]);
    assert.match(old.diagnostics[0].message, /другой модели/);
    writeFileSync(join(dir, 'matrix.json'), '{}');
    assert.equal(run('--matrix', dir).diagnostics[0].code, 'cli.option');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('--suggest --mcdc: недостающие половины найдены, пары с черновиками появляются на самом деле', async () => {
  const run = (...a: string[]) => new Promise<any>(res => { const p = spawn(process.execPath, [join(import.meta.dirname, '../bin/specscript.ts'), 'coverage', '--suggest', '--mcdc', ...a, '--json'], { cwd: join(import.meta.dirname, '../../../examples/vetclinic') });
    let out = ''; p.stdout.setEncoding('utf8').on('data', x => { out += x; }); p.on('close', () => res(JSON.parse(out))); });
  const [staff, contacts, visit, unpaid] = await Promise.all([run('--command', 'Clinic.AssignStaff'), run('--command', 'Owner.UpdateContacts'), run('--command', 'Visit.@readGuard'), run('--command', 'Invoice.UnpaidInvoices')]);
  // чтение по id и представление — от своих сценариев: роль, участник, список филиала (M2)
  for (const [r, n] of [[visit, 7], [unpaid, 1]] as const) {
    const y = r.result.suggest;
    assert.ok(y.suggestions.every((s: any) => s.verified && s.shows.length), JSON.stringify(y.suggestions));
    assert.deepEqual([y.pairs.closed, y.notFound, y.noSearch], [n, [], []]);
  }
  const x = staff.result.suggest;
  assert.ok(x.suggestions.length > 0 && x.suggestions.every((s: any) => s.verified && s.shows.every((g: any) => g.decides)), JSON.stringify(x.suggestions));
  assert.equal(x.pairs.closed, x.suggestions.flatMap((s: any) => s.shows).length, 'каждая найденная половина закрывает пару');
  assert.deepEqual(x.notFound, []);
  // регулярное выражение поиск не подбирает: названо, а не пропущено
  assert.deepEqual(contacts.result.suggest.notFound.map((g: any) => [g.path, g.outcome, g.decides]), [['2', 'true', true]]);
});
