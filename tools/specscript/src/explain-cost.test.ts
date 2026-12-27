// Цена команды в сценарии (explain --scenario, D3 плана 1.70). node --test src/explain-cost.test.ts
// Замер — на ветклинике; нужны Go и Docker или SPEC_PG_URL.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Ajv } from 'ajv';
import { baselineOf, compareCost, comparedText, grewText, inputsOf } from './cost-baseline.ts';
import { goChecksums } from './generation.ts';
import { pickExample, splitRequest, statementOf } from './explain-cost.ts';

const TOOLS = join(import.meta.dirname, '..'), VET = join(TOOLS, '../../examples/vetclinic');
const tables = new Map([['invoice', 'Invoice'], ['invoice_lines', 'Invoice'], ['clinic', 'Clinic']]);

test('запрос SQL: таблица — не из подзапроса, блокировка, номер', () => {
  const of = (sql: string) => { const { sql: _, ...x } = statementOf(sql, tables); return x; };
  assert.deepEqual(of('SELECT (SELECT k.uuid FROM clinic k WHERE k.id = 1), pos FROM invoice_lines WHERE id = (SELECT id FROM invoice)'), { what: 'read', table: 'invoice_lines', aggregate: 'Invoice' });
  assert.deepEqual(of('SELECT id FROM "app"."invoice" WHERE id = $1 FOR UPDATE'), { what: 'lock', table: 'invoice', aggregate: 'Invoice' });
  assert.deepEqual(of("SELECT pg_advisory_xact_lock(hashtext('x'))"), { what: 'lock' });
  assert.deepEqual(of('SELECT nextval($1::regclass)'), { what: 'number' });
  assert.deepEqual(of('INSERT INTO journal (a) VALUES ($1)'), { what: 'write', table: 'journal' });
});

test('команда — первая транзакция; одинаковые запросы посчитаны; без транзакции команды нет', () => {
  const x = splitRequest(['begin', 'SELECT 1 FROM clinic', 'SELECT 1 FROM clinic', 'UPDATE invoice SET a = 1', 'commit', 'begin', 'SELECT 1 FROM invoice', 'commit'], tables);
  assert.deepEqual([x.command.statements.length, x.command.repeats, x.rest.statements.length, x.rest.repeats], [5, [{ sql: 'SELECT 1 FROM clinic', times: 2 }], 3, []]);
  assert.deepEqual(splitRequest(['SELECT 1 FROM clinic'], tables).command.statements, []);
});

test('сценарий и шаг: чужой сценарий и неоднозначный шаг — отказ с подсказкой', () => {
  const ex = (id: string, step?: number) => ({ id, title: '', link: '', location: {} as any, ...(step ? { step } : {}) }), all = [ex('a/one'), ex('a/flow', 1), ex('a/flow', 3)];
  assert.deepEqual(pickExample('A.B', { scenario: 'a/one', rounds: 1 }, all), { index: 0 });
  assert.deepEqual(pickExample('A.B', { scenario: 'a/flow', step: 3, rounds: 1 }, all), { index: 1, step: 3 });
  assert.throws(() => pickExample('A.B', { scenario: 'a/flow', rounds: 1 }, all), /--step 1 \| 3/);
  assert.throws(() => pickExample('A.B', { scenario: 'a/flow', step: 2, rounds: 1 }, all), /шаг 2/);
  assert.throws(() => pickExample('A.B', { scenario: 'b/none', rounds: 1 }, all), /не выполняет A\.B/);
});

const made = (command: string[], over: any = {}): any => ({ format: 1, inputs: 'aa', scenario: 'a/one', request: 'POST /a', code: 200, ...splitRequest(['begin', ...command, 'commit', 'SELECT 1 FROM clinic'], tables), rows: 3,
  memory: { objects: 1, bytes: 2048 }, response: { bytes: 10 }, time: { samples: 3, medianUs: 1000 }, run: { specscript: 'x', storage: 'postgres', database: 'temporary', trace: false, machine: 'm', postgres: '16.10', go: 'go1.27.4' }, ...over });
test('сравнение замеров: рост запросов — по месту; меньше, другой состав и время — не ошибка', () => {
  const READ = 'SELECT 1 FROM clinic', WRITE = 'UPDATE invoice SET a = 1', was = made([READ, WRITE]), more = compareCost(was, made([READ, READ, READ, WRITE]));
  assert.deepEqual([more.grew, more.part.command, more.part.rest], [true, { was: 2, now: 4, changed: [{ what: 'read', table: 'clinic', was: 1, now: 3 }] }, { was: 1, now: 1, changed: [] }]);
  assert.match(grewText(more), /^команда: запросов SQL 2 → 4 \(1 → 3 × clinic: чтение\)$/);
  for (const now of [was, made([WRITE]), made([WRITE, WRITE]), made([READ, WRITE], { time: { samples: 3, medianUs: 90_000 }, memory: { objects: 9, bytes: 9_000_000 } })]) assert.equal(compareCost(was, now).grew, false);
  const moved = compareCost(was, made([WRITE, WRITE], { run: { ...was.run, postgres: '17.2' } }));
  assert.deepEqual([moved.part.command.changed.map(l => [l.table, l.was, l.now]), moved.notes], [[['clinic', 1, 0], ['invoice', 1, 2]], ['Postgres: 16.10 → 17.2']]);
  assert.match(comparedText(moved, 'b.json').join('\n'), /Память и время несопоставимы: Postgres/);
  const other = compareCost(made([READ], { run: { ...was.run, profile: 'a' } }), made([READ, READ], { run: { ...was.run, profile: 'b' } }));
  assert.deepEqual([other.profile, other.grew, compareCost(was, made([READ], { run: { ...was.run, profile: 'b' } })).profile], [true, true, undefined], 'в прежнем отчёте профиля нет — не о чем говорить');
  assert.match(grewText(other), /profile\.yaml с тех пор изменился$/);
  assert.throws(() => compareCost(was, made([READ], { code: 422 })), /несопоставимы — ответ был 200, стал 422/);
});

test('база сравнения: чужой, старый, повреждённый файл и другие входы — отказ с причиной', () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-cost-')), file = join(dir, 'b.json'), asked = { command: 'A.B', scenario: 'a/one', inputs: 'aa' };
  const got = (doc: any, more: any = {}) => { writeFileSync(file, typeof doc === 'string' ? doc : JSON.stringify(doc)); return () => baselineOf(file, { ...asked, ...more }); }, doc = (cost: any, command = 'A.B') => ({ command: 'explain', result: { command, cost } });
  try {
    const ok = made(['SELECT 1 FROM clinic']);
    assert.deepEqual(got(doc(ok))(), JSON.parse(JSON.stringify(ok)));
    const { format, ...old } = ok;
    for (const [bad, why] of [['{', /JSON/], [{ command: 'diff', result: {} }, /не отчёт explain/], [doc(undefined), /не отчёт explain/], [doc(old), /до 1\.86\.0/], [doc({ ...ok, command: { statements: [null] } }), /повреждён/], [doc({ ...ok, run: null }), /повреждён/],
      [doc(ok, 'A.C'), /команда A\.C, а не A\.B/], [doc({ ...ok, scenario: 'a/two' }), /сценарий a\/two/], [doc({ ...ok, inputs: 'bb' }), /входы сценария или образец/]] as const) assert.throws(got(bad), why);
    assert.throws(got(doc(ok), { step: 2 }), /шаг —, а не 2/);
    assert.throws(() => baselineOf(join(dir, 'none.json'), asked), /none\.json/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  // подписи и ожидания на цену не влияют, данные и образец — влияют
  const ir = (n: number): any => ({ aggregates: { A: { examples: [{ n }] } } }), files = (sc: any): any => [{ scenarios: [{ id: 'a/one', title: 't', given: { A: { n: 1n } }, when: { B: {} }, then: { ok: 1 }, ...sc }] }], of = (sc: any, n = 1) => inputsOf(ir(n), files(sc), 'a/one', 'A.B');
  assert.deepEqual([of({ title: 'x', then: {} }) === of({}), of({ given: { A: { n: 2n } } }) === of({}), of({}, 2) === of({})], [true, false, false]);
});

const skip = spawnSync('go', ['version']).status !== 0 ? 'нет Go' : !process.env.SPEC_PG_URL && spawnSync('docker', ['info']).status !== 0 ? 'нет Postgres' : false;
test('замер на ветклинике: успех, отказ шага, списки — одним запросом; временная база убрана', { skip }, async () => {
  const validate: { (x: unknown): boolean; errors?: unknown } = new Ajv().compile(JSON.parse(readFileSync(join(TOOLS, 'docs/cli-report-v1.schema.json'), 'utf8')));
  const cost = (...a: string[]) => new Promise<any>((ok, bad) => {
    const p = spawn(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'explain', ...a, '--postgres', '--rounds', '3', '--json'], { cwd: VET });
    let out = '';
    p.stdout.setEncoding('utf8').on('data', x => { out += x; });
    p.on('close', () => { try { const d = JSON.parse(out); assert.ok(validate(d), JSON.stringify(validate.errors)); ok(d); } catch (e) { bad(e); } });
  });
  const [pay, flow, complete, timer] = await Promise.all([cost('Invoice.Pay', '--scenario', 'inv/pay-part'), cost('Invoice.Pay', '--scenario', 'inv/pay-flow', '--step', '2'),
    cost('Visit.Complete', '--scenario', 'visit/complete'), cost('Appointment.ExpireRequest', '--scenario', 'appt/expire-request')]);
  const what = (p: any) => p.statements.filter((s: any) => s.what !== 'transaction').map((s: any) => `${s.what} ${s.table}`);
  const c = pay.result.cost;
  assert.deepEqual([c.code, what(c.command)[0], c.time.samples, c.run.trace], [200, 'lock invoice', 3, false]);
  assert.deepEqual(what(c.command).filter((s: string) => s.startsWith('write')), ['write invoice', 'write invoice_payments', 'write journal', 'write outbox']);
  assert.ok(what(c.rest).length && what(c.rest).every((s: string) => s.startsWith('read')), 'после команды — только чтение');
  // записанные таблицы — среди возможных по модели
  assert.deepEqual(pay.result.operation.locks.map((p: any) => p.map((l: any) => l.aggregate)), [['Invoice']]);
  assert.equal(flow.result.cost.code, 422);
  assert.deepEqual([what(flow.result.cost.command).filter((s: string) => s.startsWith('write')), what(flow.result.cost.rest)], [[], ['write journal']]);
  assert.equal(what(complete.result.cost.command).filter((s: string) => s === 'read dict_service').length, 1, 'две услуги прейскуранта — одним запросом');
  assert.equal(what(complete.result.cost.command).filter((s: string) => s === 'write invoice_lines').length, 1, 'две строки счёта — одним запросом');
  // место модели у каждого запроса команды: чему понадобилась связь, вызванная команда, создание
  const placed = (p: any) => p.statements.filter((s: any) => s.what !== 'transaction');
  for (const x of [pay, flow, complete]) assert.ok([...placed(x.result.cost.command), ...placed(x.result.cost.rest)].every((s: any) => s.place && s.place.kind !== 'code'), 'место не установлено');
  const at = (table: string, what: string) => { const { go, location, ...p } = placed(complete.result.cost.command).find((s: any) => s.table === table && s.what === what).place; assert.match(go, /^go\/pg\/zz_\w+\.go:\d+$/); assert.match(location.file, /^tsp\//); return p; };
  assert.deepEqual(at('visit', 'lock'), { kind: 'own', through: ['Visit.Complete'], name: 'Visit' });
  assert.deepEqual(at('clinic', 'read'), { kind: 'link', through: ['Visit.Complete'], name: 'clinic', usedBy: 'Visit.Complete.@guard.NotClinicVet' });
  assert.deepEqual(at('dict_service', 'read'), { kind: 'link', through: ['Visit.Complete'], name: 'services', usedBy: 'Invoice.lines' });
  assert.deepEqual(at('appointment', 'write'), { kind: 'save', through: ['Visit.Complete', 'Appointment.CompleteVisit'], name: 'Appointment' });
  assert.deepEqual(at('invoice_lines', 'write'), { kind: 'create', through: ['Visit.Complete'], name: 'Invoice' });
  assert.deepEqual(at('pet', 'read').kind, 'notify');
  assert.deepEqual([timer.ok, timer.diagnostics[0].code], [false, 'explain.scenario']);
});

test('замер против сохранённого: повтор сходится; лишнее чтение на каждую запись — ошибка с местом; другие входы — отказ', { skip }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'specscript-cost-')), dir = join(root, 'vet'), file = join(root, 'base.json');
  try {
    cpSync(VET, dir, { recursive: true, filter: p => !/\/node_modules$/.test(p) });
    symlinkSync(join(VET, 'node_modules'), join(dir, 'node_modules'), 'dir');
    writeFileSync(join(dir, 'go/go.mod'), readFileSync(join(dir, 'go/go.mod'), 'utf8').replace(/=> \S*runtime/, `=> ${join(TOOLS, 'runtime')}`));
    const run = (...a: string[]) => { const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'explain', 'Visit.Complete', '--scenario', 'visit/complete', '--postgres', '--rounds', '2', '--json', ...a], { cwd: dir, encoding: 'utf8' }); return { code: r.status, doc: JSON.parse(r.stdout), text: r.stdout }; };
    const base = run();
    writeFileSync(file, base.text);
    assert.match(base.doc.result.cost.run.postgres, /^\d+/);
    assert.match(base.doc.result.cost.run.profile, /^[0-9a-f]{16}$/);
    assert.ok(base.doc.result.cost.response.bytes > 0);
    const same = run('--was', file);
    assert.deepEqual([same.code, same.doc.diagnostics, same.doc.result.compared.part.command.changed], [0, [], []]);
    // тот же отчёт — в книге: запросы стоят у своей команды, текста SQL нет; отчёт с другой моделью не показан
    const book = (name: string) => { const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'render', '--cost', join(root, name), '--report-dir', join(root, 'book')], { cwd: dir, encoding: 'utf8' }); return { code: r.status, text: r.stdout + r.stderr, page: readFileSync(join(root, 'book/model.html'), 'utf8') }; };
    const shown = book('base.json'), of = (page: string) => /id="op-tables-visit-complete">[\s\S]*?<details><summary>/.exec(page)![0];
    assert.equal(shown.code, 0, shown.text);
    assert.match(of(shown.page), /SQL в прогоне visit\/complete · \d+[\s\S]*<code>dict_service<\/code>: чтение — [\s\S]*Чтение записи для ответа · \d+/);
    assert.doesNotMatch(of(shown.page), /SELECT|WHERE/);
    assert.equal(shown.page.match(/class="op-sql"/g)!.length, 1);
    const old = structuredClone(base.doc); old.result.cost.run.model = 'other';
    writeFileSync(join(root, 'old.json'), JSON.stringify(old));
    const stale = book('old.json');
    assert.deepEqual([stale.code, /class="op-sql"/.test(stale.page)], [1, false]);
    assert.match(of(stale.page), /не показан:<\/b> модель или профиль с тех пор изменились/);
    // контроль N+1: каждая услуга прейскуранта читается ещё раз по одной
    const repo = join(dir, 'go/pg/zz_dictionaries.go'), text = readFileSync(repo, 'utf8'), at = 'func (r priceItemRepo) PeekMany(ctx context.Context, ids []string) ([]*domain.PriceItem, error) {\n', mark = join(dir, 'go/zz_generation.json');
    assert.equal(text.split(at).length, 2);
    writeFileSync(repo, text.replace(at, `${at}\tfor _, id := range ids {\n\t\tif _, err := r.Peek(ctx, id); err != nil {\n\t\t\treturn nil, err\n\t\t}\n\t}\n`));
    writeFileSync(mark, JSON.stringify({ ...JSON.parse(readFileSync(mark, 'utf8')), files: goChecksums(join(dir, 'go')) }));   // поломка — как будто так сгенерировано
    const worse = run('--was', file);
    assert.deepEqual([worse.code, worse.doc.diagnostics.map((d: any) => d.code)], [1, ['explain.cost-grew']]);
    const { part } = worse.doc.result.compared, line = part.command.changed[0];
    assert.deepEqual([part.command.now - part.command.was, part.command.changed.length, line.what, line.table, line.now - line.was], [2, 1, 'read', 'dict_service', 2]);
    assert.match(worse.doc.diagnostics[0].message, /Visit\.Complete, visit\/complete: запросов SQL стало больше — команда: .*dict_service: чтение — .*services/);
    const spec = join(dir, 'spec/visit.scenarios.yaml');
    const was = readFileSync(spec, 'utf8'), one = 'price: 150000 }';
    writeFileSync(spec, was.replace(new RegExp(`(id: visit/complete\\n[\\s\\S]*?)${one}`), '$1price: 160000 }'));
    const other = run('--was', file);
    assert.deepEqual([other.code, other.doc.diagnostics.map((d: any) => d.code)], [1, ['explain.baseline']]);
    assert.match(other.doc.diagnostics[0].message, /входы сценария или образец с тех пор изменились/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
