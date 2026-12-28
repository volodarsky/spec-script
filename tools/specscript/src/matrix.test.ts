// Общая матрица исполнения (план после 1.34, C1): слои, ключ наблюдения, тесты Go по точному имени, связь со сводкой diff.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { summarize, type E2EScenario, type ScenarioResult, type Source, type Status } from './e2e-plan.ts';
import { readEvents, scenarioOf } from './e2e-tests.ts';
import { verdict, type RunReport } from './e2e-verdict.ts';
import { stepSQL } from './e2e-sql.ts';
import { buildMatrix, matrixProblem, modelRun, type Row } from './matrix.ts';

const TOOLS = resolve(import.meta.dirname, '..'), VET = resolve(TOOLS, '../../examples/vetclinic');
const row = (id: string, ...ops: string[]): Row => ({ id, title: id, source: { file: 'f' }, steps: ops.map((operation, i) => ({ step: i + 1, operation, aggregate: operation.split('.')[0], role: 'R', transitions: [], events: [] })) });
const res = (id: string, status: Status, ...seen: Source[]): ScenarioResult => ({ id, title: id, source: { file: 'f' }, status, required: status !== 'not_applicable', repeat: '', durationMs: 0,
  steps: status === 'not_applicable' || status === 'skipped' ? [] : [{ step: 1, operation: 'Pay', transport: 'network', status, requests: [], observations: seen.map(source => ({ expectation: 'x', source, status: status === 'failed' ? 'failed' : 'passed' })) }] });
const run = (id: string, environment: Record<string, string>, scenarios: ScenarioResult[], extra: Partial<RunReport> = {}): RunReport => ({ schemaVersion: 2, model: 'm', scenariosHash: 's', tools: 't', environment, selection: { full: false, ids: scenarios.map(s => s.id) },
  run: { id, startedAt: '', durationMs: 0, interrupted: false, cleanup: { status: 'done' }, args: [] }, layers: { http: summarize(3, scenarios) }, outcome: verdict({ full: false, scenarios, interrupted: false, cleanup: { status: 'done' } }), scenarios, ...extra });
const ROWS = [row('a', 'Invoice.Pay'), row('b', 'Invoice.Pay', 'Invoice'), row('c', 'Owner.Register')];
const matrix = (...runs: { report: RunReport; stale?: string }[]) => buildMatrix({ project: 'p', now: { model: 'm', scenarios: 's', tools: 't' }, rows: ROWS, runs });
const net = { transport: 'tcp' }, ui = { transport: 'browser' };

test('матрица: повтор в тех же условиях сценариев не прибавляет, расхождение экрана не закрыто успехом сети, прежний прогон не считается', () => {
  const m = matrix({ report: run('1', net, [res('a', 'passed', 'response', 'outbox'), res('b', 'passed', 'response')]) }, { report: run('2', net, [res('a', 'passed', 'response', 'outbox')]) },
    { report: run('3', ui, [res('a', 'failed', 'ui'), res('b', 'not_applicable')]) }, { report: run('4', net, [res('c', 'passed', 'response')]), stale: 'другая модель' });
  const [http, screen] = m.layers;
  assert.deepEqual([http.layer, http.runs, http.selected, http.applicable, http.passed, http.catalog], ['http', ['1', '2'], 2, 2, 2, 3]);
  assert.deepEqual([screen.layer, screen.selected, screen.applicable, screen.applicableShare, screen.failed, screen.unsupported], ['ui', 2, 1, 0.5, 1, 1]);
  // outbox — не доставка: слоя с брокером и источника broker здесь нет
  assert.deepEqual([http.confirmed, screen.confirmed], [{ response: 2, outbox: 1 }, { ui: 0 }]);
  assert.deepEqual(m.scenarios.map(s => s.layers), [{ http: 'passed', ui: 'failed' }, { http: 'passed', ui: 'not_applicable' }, {}]);
  assert.deepEqual(m.runs.map(r => r.stale), [undefined, undefined, undefined, 'другая модель']);
  const pay = m.operations.find(o => o.operation === 'Invoice.Pay')!;
  assert.deepEqual([pay.scenarios, pay.layers.map(l => [l.layer, l.passed, l.applicable, l.failed])], [2, [['http', 2, 2, 0], ['ui', 0, 1, 1]]]);
  assert.deepEqual(m.observations.map(o => [o.run, o.scenario, o.step, o.operation, o.effects]), [['1', 'a', 1, 'Invoice.Pay', { response: 'passed', outbox: 'passed' }], ['1', 'b', 1, 'Invoice.Pay', { response: 'passed' }],
    ['2', 'a', 1, 'Invoice.Pay', { response: 'passed', outbox: 'passed' }], ['3', 'a', 1, 'Invoice.Pay', { ui: 'failed' }]]);
  // тот же слой: сбой одного прогона виден рядом с успехом другого, пропуск успеха не отменяет
  const again = matrix({ report: run('1', net, [res('a', 'failed', 'response'), res('b', 'skipped')]) }, { report: run('2', net, [res('a', 'passed', 'response'), res('b', 'passed', 'response')]) });
  assert.deepEqual([again.scenarios[0].layers, again.scenarios[1].layers, again.layers[0].confirmed], [{ http: 'failed' }, { http: 'passed' }, { response: 1 }]);
});

test('матрица: вход, брокер и сервер проекта — разные слои; проверки входа к сценариям не прибавляются', () => {
  const m = matrix({ report: run('1', { ...net, auth: 'oidc' }, [res('a', 'passed', 'response')], { access: [{ scheme: 'web', check: 'без токена', status: 'passed' }, { scheme: 'web', check: 'чужой', status: 'skipped' }] }) },
    { report: run('2', { ...net, events: 'kafka' }, [res('a', 'passed', 'outbox', 'broker')]) }, { report: run('3', { transport: 'handler', storage: 'postgres' }, [res('a', 'passed', 'test')]) });
  assert.deepEqual(m.layers.map(l => [l.layer, l.name, l.passed, l.checks]), [['http-oidc', 'сеть + Keycloak', 1, { access: 1 }], ['http-kafka', 'сеть + Kafka', 1, {}], ['go-http-postgres', 'тесты Go + HTTP в процессе + Postgres', 1, {}]]);
  assert.equal(matrixProblem(JSON.parse(JSON.stringify(m))), undefined);
  assert.match(matrixProblem({ schemaVersion: 2, operations: [], layers: [], scenarios: [], runs: [], candidate: { model: '' } })!, /формат матрицы 2/);
  assert.match(matrixProblem({ schemaVersion: 2, run: {} })!, /не матрица/);
});

const sc = (id: string, nets: boolean[], flow = nets.length > 1) => ({ id, title: id, file: 'f', raw: {}, ...(flow && { flow: {} }), applicable: nets.some(Boolean), required: true,
  steps: nets.map((n, i) => ({ sc: { when: { command: `C${i + 1}`, actor: 'R' } }, operation: `C${i + 1}`, kind: 'command', net: n, ...(!n && { reason: `C${i + 1}: участник System` }) })) }) as unknown as E2EScenario;
const head = (id: string) => ({ id, title: id, source: { file: 'f' }, required: true, repeat: '', durationMs: 0 });
const line = (Action: string, Test?: string, Output?: string) => JSON.stringify({ Action, Package: 'p', ...(Test && { Test }), ...(Output && { Output }) });

test('тесты Go: сценарий и шаг — по точному имени; упавший шаг, недошедшие, пропуск, остановка пакета, прямой вызов', () => {
  const T = 'TestScenario_a_b', ev = readEvents([line('run', T), line('pass', `${T}/шаг_1:_C1`), line('output', `${T}/шаг_2:_C2`, '    x_test.go:9: paid: 5, ожидалось 6\n'), line('output', `${T}/шаг_2:_C2`, '--- FAIL: x\n'), line('fail', `${T}/шаг_2:_C2`), line('fail', T),
    line('pass', 'TestScenario_a_b_c'), line('run', 'TestScenario_hang'), line('output', 'TestScenario_hang', 'panic: сбой\n'), line('output', 'TestScenario_off', '    skip: нет базы\n'), line('skip', 'TestScenario_off'), line('fail')].join('\n'));
  const of = (x: E2EScenario, http = false) => scenarioOf(x, ev, http, head(x.id));
  const flow = of(sc('a/b', [true, true, true]));
  assert.deepEqual([flow.status, flow.steps.map(s => s.status)], ['failed', ['passed', 'failed', 'blocked']]);
  assert.equal(flow.steps[1].observations[0].actual, 'x_test.go:9: paid: 5, ожидалось 6');
  assert.equal(of(sc('a/b/c', [true])).status, 'passed');   // не a/b: имя целиком, не начало
  assert.deepEqual([of(sc('hang', [true])).status, of(sc('hang', [true])).steps[0].observations[0].actual], ['failed', 'panic: сбой']);
  assert.deepEqual([of(sc('off', [true])).status, of(sc('off', [true])).reason, of(sc('lost', [true])).status], ['skipped', 'skip: нет базы', 'skipped']);
  // через HTTP: прямой вызов за HTTP не выдаётся
  assert.deepEqual([of(sc('a/b/c', [false]), true).status, of(sc('a/b/c', [false]), true).required], ['not_applicable', false]);
  const mixed = scenarioOf(sc('m', [true, false]), readEvents([line('pass', 'TestScenario_m/шаг_1:_C1'), line('pass', 'TestScenario_m/шаг_2:_C2'), line('pass', 'TestScenario_m')].join('\n')), true, head('m'));
  assert.deepEqual([mixed.status, mixed.required, mixed.steps.map(s => s.transport)], ['partial', false, ['handler', 'direct']]);
});

test('SQL шага: операция и таблица без значений, закрепление и откат порознь, отказавшее ограничение', () => {
  const q = (conn: number, sql: string, rows = 0, x: object = {}) => ({ conn, sql, rows, ...x });
  assert.deepEqual(stepSQL([
    q(1, 'begin'), q(1, `SELECT a, (SELECT max(x) FROM "lines") FROM "app"."invoice" WHERE note = 'тайна FROM nowhere' FOR UPDATE`, 1), q(1, 'UPDATE "app"."invoice" SET "paid" = $1', 1), q(2, 'INSERT INTO journal VALUES ($1)', 1), q(1, 'commit'),
    q(1, 'begin'), q(1, 'INSERT INTO owner (phone) VALUES ($1)', 0, { failed: true, code: '23505', constraint: 'owner_phone_key', table: 'owner' }), q(1, 'rollback'),
    q(1, 'begin'), q(1, 'savepoint sp_1'), q(1, 'DELETE FROM lines WHERE id = $1', 2), q(1, 'rollback to savepoint sp_1'), q(1, 'commit', 0, { failed: true }),
  ]), { sql: [{ op: 'INSERT', table: 'journal', rows: 1, done: true }, { op: 'SELECT', table: 'invoice', rows: 1, done: true }, { op: 'UPDATE', table: 'invoice', rows: 1, done: true }, { op: 'DELETE', table: 'lines', rows: 2, done: false }],
    refused: [{ constraint: 'owner_phone_key', table: 'owner', code: '23505' }] });
  // откат до точки сохранения и commit: закреплено только сделанное до точки и после отката
  assert.deepEqual(stepSQL([q(1, 'begin'), q(1, 'INSERT INTO a VALUES ($1)', 1), q(1, 'savepoint sp_1'), q(1, 'DELETE FROM lines WHERE id = $1', 2), q(1, 'INSERT INTO a VALUES ($1)', 0, { failed: true }),
    q(1, 'rollback to savepoint sp_1'), q(1, 'UPDATE b SET x = $1', 1), q(1, 'commit')]).sql,
  [{ op: 'DELETE', table: 'lines', rows: 2, done: false }, { op: 'INSERT', table: 'a', rows: 1, done: true }, { op: 'UPDATE', table: 'b', rows: 1, done: true }]);
  // ошибка запроса без отката до точки: commit базы — это откат
  assert.deepEqual(stepSQL([q(1, 'begin'), q(1, 'INSERT INTO a VALUES ($1)', 1), q(1, 'UPDATE b SET x = 1', 0, { failed: true }), q(1, 'commit')]).sql, [{ op: 'INSERT', table: 'a', rows: 1, done: false }]);
  // остановлена до SQL — ограничений и операций нет
  assert.deepEqual(stepSQL([]), { sql: [], refused: [] });
});

test('симулятор в матрице: упавший шаг и недошедшие', () => {
  const r = modelRun([sc('a', [true]), sc('b', [true, true, true])], { errors: [{ scenario: 'b', message: 'шаг 2 (C2): не то' }] } as any, { model: 'm', scenarios: 's', tools: 't' }, '', 1);
  assert.deepEqual([r.outcome!.status, r.scenarios.map(s => s.steps.map(x => x.status))], ['failed', [['passed'], ['passed', 'failed', 'blocked']]]);
});

const go = spawnSync('go', ['version']).status === 0;
test('e2e --tests и --merge: matrix.json; поломка в Go видна при исправной модели; diff --matrix берёт те же числа, прежнюю матрицу — нет', { skip: !go && 'нет Go' }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-matrix-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(VET, dir, { recursive: true, filter: p => !/\/(node_modules|web|html)(\/|$)/.test(p.slice(VET.length)) });
  symlinkSync(join(VET, 'node_modules'), join(dir, 'node_modules'), 'dir');
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
  const change = (f: string, a: string, b: string) => { const p = join(dir, f), s = readFileSync(p, 'utf8'); assert.ok(s.includes(a), `${f}: ${a}`); writeFileSync(p, s.replace(a, () => b)); };
  writeFileSync(join(dir, 'go/go.mod'), readFileSync(join(dir, 'go/go.mod'), 'utf8').replaceAll('../../../tools/specscript/runtime', join(TOOLS, 'runtime')));
  change('profile.yaml', 'html: true', 'html: false');
  for (const f of ['web/src/styles.css', 'web/book.css']) cpSync(join(VET, f), join(dir, f));   // стили книги
  const git = (...a: string[]) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@invalid', ...a], { cwd: dir }).status, 0);
  const cli = (...a: string[]) => { const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...a, '--json'], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, SPEC_TOOLS: TOOLS } }); return { code: r.status, ...JSON.parse(r.stdout) }; };
  const read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
  assert.equal(spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'gen'], { cwd: dir, env: { ...process.env, SPEC_TOOLS: TOOLS } }).status, 0);
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'база');
  const memory = cli('e2e', '--tests', 'memory', '--strict', '--report-dir', 'rep/go');
  assert.deepEqual([memory.code, memory.result.outcome.status, memory.result.layers.tests.statuses.passed], [0, 'passed', memory.result.layers.tests.catalog], JSON.stringify(memory.diagnostics));
  // ручной код сломан: тесты Go это видят, модель — нет
  change('go/impl/effects.go', 'invoice *domain.Invoice, policyNumber string, amount int64) (bool, string, error) {', 'invoice *domain.Invoice, policyNumber string, amount int64) (bool, string, error) {\n\tif invoice != nil {\n\t\tpanic("сбой")\n\t}');
  const merged = cli('e2e', '--merge', 'rep/go', '--report-dir', 'rep');
  assert.deepEqual([merged.code, merged.result.runs[0].stale], [1, 'с тех пор изменился код проекта']);
  git('checkout', '-q', '--', 'go/impl/effects.go');
  const http = cli('e2e', '--tests', 'http', '--scenario', 'inv/pay-part', '--scenario', 'inv/pay-flow', '--report-dir', 'rep/http');
  assert.deepEqual([http.code, http.result.scenarios.map((s: any) => s.status), http.result.scenarios[1].steps.length > 1], [0, ['passed', 'passed'], true]);
  const all = cli('e2e', '--merge', 'rep/go', '--merge', 'rep/http', '--merge', 'rep/go', '--report-dir', 'rep'), m = read('rep/matrix.json');
  assert.deepEqual([all.code, all.result.runs.length, m.layers.map((l: any) => [l.layer, l.passed, l.selected])], [0, 2, [['model', m.scenarios.length, m.scenarios.length], ['go', m.scenarios.length, m.scenarios.length], ['go-http', 2, 2]]]);
  assert.deepEqual(m.scenarios.find((s: any) => s.id === 'inv/pay-part').steps, [{ step: 1, operation: 'Invoice.Pay', aggregate: 'Invoice', role: 'Receptionist', transitions: ['Invoice: Issued → PartiallyPaid'], branches: ['edge|Invoice|Pay|Issued|1|PartiallyPaid'], events: ['PaymentReceived'] }]);
  // страница и JSON — об одном: строки и слои в ней те же
  const page = JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(readFileSync(join(dir, 'rep/e2e.html'), 'utf8'))![1]);
  assert.deepEqual([page.layers, page.rows], [m.layers, m.scenarios]);
  // render --matrix: отдельная книга с отметками; out/ и обычный render от матрицы не зависят
  const tool = (...a: string[]) => spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, SPEC_TOOLS: TOOLS } });
  assert.equal(tool('render').status, 0);
  const outNow = () => readdirSync(join(dir, 'out'), { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => join(f.parentPath, f.name)).sort().map(f => [f, readFileSync(f, 'utf8')]);
  const before = outNow(), book = tool('render', '--matrix', 'rep');
  assert.equal(book.status, 0, book.stdout + book.stderr);
  assert.deepEqual(outNow(), before);
  const model = readFileSync(join(dir, 'rep/book/model.html'), 'utf8');
  assert.match(model, /исполнено 1 из 1/);
  assert.match(model, /href="\.\.\/e2e\.html#scenario=inv%2Fpay-part&amp;step=1&amp;run=/);
  assert.equal(tool('render', '--matrix', 'нет').status, 1);
  assert.equal(tool('render', '--matrix', 'rep', '--report-dir', 'out/html').status, 1);
  // diff: правило изменилось — матрица базы его не подтверждает
  change('tsp/invoice.tsp', '"coversRest ? self.remaining : input.amount"', '"input.amount"');
  const section = () => read('rule/report.json').commands.find((c: any) => c.command === 'Invoice.Pay').sections.find((s: any) => s.id === 'execution');
  const diff = (...a: string[]) => cli('diff', '--base', 'HEAD', '--inputs', 'scenarios', ...a);
  assert.equal(diff('--report-dir', 'rule').code, 0);
  assert.match(section().reason, /не подключена/);
  assert.equal(diff('--report-dir', 'rule', '--matrix', 'rep').code, 0);
  assert.deepEqual([section().status, section().numbers], ['skipped', []]);
  assert.match(section().reason, /снята с базовой версии/);
  const old = tool('render', '--matrix', 'rep', '--report-dir', 'rep/old'), oldModel = readFileSync(join(dir, 'rep/old/model.html'), 'utf8');
  assert.equal(old.status, 1);
  assert.match(oldModel, /Отчёт прежний: /);
  assert.doesNotMatch(oldModel, /исполнено \d/);
  // матрица новой версии: число сводки — место в matrix.json, поломанные сценарии первыми и со ссылкой
  spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'gen'], { cwd: dir, env: { ...process.env, SPEC_TOOLS: TOOLS } });
  assert.equal(cli('e2e', '--tests', 'memory', '--report-dir', 'rep/go').code, 1);
  assert.equal(cli('e2e', '--merge', 'rep/go', '--report-dir', 'rep').code, 1);
  assert.equal(diff('--report-dir', 'rule', '--matrix', 'rep').code, 0);
  const s = section(), now = read('rule/matrix.json');
  assert.equal(s.status, 'done', s.reason);
  for (const n of s.numbers) assert.equal(n.path.split('.').reduce((x: any, k: string) => x[k], now), n.value, n.path);
  assert.equal(s.items.length, s.numbers[0].value);
  assert.match(s.items[0].text, /не совпал/);
  assert.match(s.items[0].proof.href, /^\.\.\/rep\/e2e\.html#scenario=inv%2F/);
  assert.match(readFileSync(join(dir, 'rule/report.html'), 'utf8'), /в матрице<\/a>/);
  assert.equal(diff('--matrix', 'rep').diagnostics[0].code, 'cli.option');
  for (const a of [['--tests', 'нет'], ['--tests', 'memory', '--events'], ['--tests', 'memory', '--list']]) assert.equal(cli('e2e', ...a).diagnostics[0].code, 'cli.option', a.join(' '));
});
