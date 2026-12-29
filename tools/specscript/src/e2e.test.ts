import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { mismatch, replayOf, reportProblem, verdict, type RunFacts, type RunReport } from './e2e-verdict.ts';
import { GUARD, partial, plainValue, redact, scenarioStatus, stepStatus, summarize, type Observation, type ScenarioResult, type Status, type StepResult } from './e2e-plan.ts';

const TOOLS = resolve(dirname(fileURLToPath(import.meta.url)), '..'), VET = resolve(TOOLS, '../../examples/vetclinic');
const env = { ...process.env, SPEC_TOOLS: TOOLS };
const cli = (...args: string[]) => spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', ...args], { cwd: VET, encoding: 'utf8', env });
const doc = (...args: string[]) => JSON.parse(cli(...args, '--json').stdout);
const docker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0 || !!process.env.SPEC_PG_URL;

const seen = (...statuses: Observation['status'][]): Observation[] => statuses.map(status => ({ expectation: 'x', source: 'database', status }));

test('e2e: статус шага и сценария — расхождение важнее пробела, непроверенное не считается успехом', () => {
  const step = (transport: 'network' | 'direct', ...s: Observation['status'][]) => stepStatus({ transport, observations: seen(...s) });
  assert.equal(step('network', 'passed', 'passed'), 'passed');
  assert.equal(step('network', 'passed', 'failed', 'skipped'), 'failed');
  assert.equal(step('network', 'passed', 'skipped'), 'partial');
  assert.equal(step('network'), 'skipped');
  assert.equal(step('direct', 'passed'), 'partial');
  const flow = (...s: Status[]) => scenarioStatus(s.map(status => ({ status })));
  assert.equal(flow('passed', 'passed'), 'passed');
  assert.equal(flow('passed', 'failed', 'blocked'), 'failed');
  assert.equal(flow('passed', 'error', 'blocked'), 'error');
  assert.equal(flow('passed', 'partial'), 'partial');
  assert.equal(flow('skipped', 'skipped'), 'skipped');
  assert.equal(flow(), 'skipped');
});

test('e2e: доля прошедших — среди применимых, пустая выборка — без процентов', () => {
  const of = (status: Status, ...o: Observation['status'][]): ScenarioResult => ({ id: status, title: '', source: { file: 'f' }, status, required: true, repeat: '', durationMs: 0,
    steps: [{ step: 1, operation: 'A', transport: 'network', status, requests: [], observations: seen(...o) } as StepResult] });
  const s = summarize(9, [of('passed', 'passed', 'passed'), of('failed', 'passed', 'failed'), of('error'), of('partial', 'passed', 'skipped'), of('skipped'), of('not_applicable')]);
  assert.deepEqual([s.catalog, s.selected, s.applicable, s.passedShare], [9, 6, 5, 0.2]);
  assert.deepEqual(s.statuses, { passed: 1, failed: 1, error: 1, partial: 1, skipped: 1, blocked: 0, not_applicable: 1 });
  assert.deepEqual(s.expectations, { passed: 4, failed: 1, skipped: 1 });
  assert.equal(summarize(9, []).passedShare, null);
  assert.equal(summarize(9, [of('not_applicable')]).passedShare, null);
});

// ---------- единый итог (T1–T3) ----------
const result = (id: string, status: Status, extra: Partial<ScenarioResult> = {}): ScenarioResult => ({ id, title: id, source: { file: 'f' }, status, required: status !== 'not_applicable', repeat: '', durationMs: 0,
  steps: status === 'passed' || status === 'failed' || status === 'partial' ? [{ step: 1, operation: 'A', transport: 'network', status, requests: [], observations: seen(status === 'partial' ? 'passed' : status, ...(status === 'partial' ? ['skipped' as const] : [])) }] : [], ...extra });
const facts = (scenarios: ScenarioResult[], extra: Partial<RunFacts> = {}): RunFacts => ({ full: true, scenarios, interrupted: false, cleanup: { status: 'done' }, ...extra });
const saved = (x: RunFacts, extra: Partial<RunReport> = {}): RunReport => ({ schemaVersion: 2, model: 'm', scenariosHash: 's', tools: 't', environment: { transport: 'tcp' }, outcome: verdict(x),
  selection: x.full ? { full: true } : { full: false, ids: x.scenarios.map(s => s.id) }, run: { id: 'r', startedAt: '', durationMs: 0, interrupted: x.interrupted, cleanup: x.cleanup, args: [], ...(x.stopped && { stopped: x.stopped }), code: 'c' },
  layers: { http: summarize(x.full ? x.scenarios.length : 99, x.scenarios) }, scenarios: x.scenarios, ...(x.access && { access: x.access }), ...(x.delivery && { delivery: x.delivery }), ...extra });
const ok = result('a', 'passed'), halt = (id: string, why: string) => result(id, 'skipped', { reason: why });

test('e2e: итог один — сбой окружения, общей проверки, прерывание и уборка не скрыты успехом сценариев (T1)', () => {
  const of = (x: RunFacts) => { const v = verdict(x); return [v.status, ...v.reasons.map(r => `${r.phase} ${r.code}`)]; };
  assert.deepEqual(of(facts([ok, result('n', 'not_applicable')])), ['passed']);
  assert.deepEqual(of(facts([halt('a', 'окружение не запустилось')], { stopped: { phase: 'prepare', message: 'нет адаптера' } })), ['failed', 'prepare e2e.environment', 'scenario e2e.incomplete']);
  assert.deepEqual(of(facts([ok], { access: [{ check: 'вход', status: 'failed' }], delivery: [{ check: 'авария', status: 'failed' }] })), ['failed', 'access e2e.failed', 'delivery e2e.failed']);
  assert.deepEqual(of(facts([ok], { interrupted: true })), ['failed', 'run e2e.environment']);
  assert.deepEqual(of(facts([ok], { cleanup: { status: 'failed', reason: 'база' } })), ['failed', 'cleanup e2e.environment']);
  assert.deepEqual(of(facts([ok, result('b', 'partial')])), ['incomplete', 'scenario e2e.incomplete']);
  assert.deepEqual(of(facts([ok, result('b', 'partial', { required: false })])), ['passed']);
  // пропуск общей проверки — пробел только у полного прогона
  const skipped = [{ check: 'вход', status: 'skipped', reason: 'нет сценария' }];
  assert.deepEqual([of(facts([ok], { access: skipped }))[0], of(facts([ok], { access: skipped, full: false }))[0]], ['incomplete', 'passed']);
});

test('e2e: выполнять нечего — явная выборка не проходит, у каталога и пропущенного прогона итог неполный (T2)', () => {
  const none = result('n', 'not_applicable', { reason: 'участник System' });
  assert.deepEqual(verdict(facts([none], { full: false })).reasons.map(r => [r.code, /n — участник System/.test(r.message)]), [['e2e.emptySelection', true]]);
  assert.deepEqual([verdict(facts([none])).status, verdict(facts([none, ok], { full: false })).status], ['incomplete', 'passed']);
  assert.equal(verdict(facts([result('x', 'skipped', { required: false, reason: 'зависит от времени' })], { full: false })).status, 'incomplete');
});

test('e2e --replay: план — по причине сбоя, полный прогон остаётся полным (T3)', () => {
  const plan = (x: RunFacts, extra = {}) => replayOf(saved(x, extra));
  const stop = { stopped: { phase: 'prepare' as const, message: 'нет адаптера' } }, bad = result('b', 'failed');
  assert.deepEqual(plan(facts([ok])), { none: true });
  assert.deepEqual(plan(facts([ok, bad])), { ids: ['b'] });
  assert.deepEqual(plan(facts([bad])), {});   // не прошли все — это снова весь каталог
  assert.deepEqual(plan(facts([halt('a', 'окружение не запустилось'), halt('b', 'окружение не запустилось')], stop)), {});
  assert.deepEqual(plan(facts([halt('a', 'окружение не запустилось')], { ...stop, full: false })), { ids: ['a'] });
  // прерван между сценариями: прошедший не повторяется, незавершённый — да, даже необязательный
  assert.deepEqual(plan(facts([ok, halt('b', 'прогон прерван'), result('c', 'skipped', { reason: 'прогон прерван', required: false })], { interrupted: true })), { ids: ['b', 'c'] });
  assert.deepEqual(plan(facts([ok], { interrupted: true })), {});   // прерван на общих проверках
  assert.deepEqual(plan(facts([ok, result('b', 'passed')], { delivery: [{ check: 'авария', status: 'failed' }] })), {});
  assert.deepEqual(plan(facts([ok, result('b', 'error'), halt('c', 'прогон остановлен: x')], { stopped: { phase: 'scenario', message: 'x' } })), { ids: ['b', 'c'] });
  assert.match((plan(facts([ok], { cleanup: { status: 'failed', reason: 'база spec_x' } })) as any).impossible, /база spec_x/);
  assert.deepEqual(plan(facts([ok, bad], { cleanup: { status: 'failed', reason: 'база' } })), { ids: ['b'], left: 'база' });
});

test('e2e: отчёт при чтении — противоречия, повтор id и чужой формат названы; формат 1 читается, сбой в нём виден (T1)', () => {
  const good = saved(facts([ok, result('b', 'failed')]));
  assert.equal(reportProblem(good), undefined);
  const wrong = (edit: (r: any) => void) => { const r = structuredClone(good); edit(r); return reportProblem(r) ?? ''; };
  assert.match(wrong(r => { r.schemaVersion = 3; }), /формат отчёта 3/);
  assert.match(wrong(r => { r.scenarios[1].id = 'a'; }), /записан дважды/);
  assert.match(wrong(r => { r.scenarios[1].status = 'ок'; }), /записан неверно/);
  assert.match(wrong(r => { r.layers.http.statuses.passed = 2; }), /сводка не сходится/);
  assert.match(wrong(r => { r.outcome.status = 'passed'; }), /не сходится с деталями/);
  assert.match(wrong(r => { delete r.outcome; }), /нет итога/);
  for (const x of [null, [], {}, { schemaVersion: 2 }]) assert.ok(reportProblem(x));
  const { outcome: _o, selection: _s, ...rest } = saved(facts([halt('a', 'окружение не запустилось')])), v1 = { ...rest, schemaVersion: 1 } as RunReport;
  assert.equal(reportProblem(v1), undefined);
  assert.deepEqual(replayOf(v1), {});
  const quiet = { ...rest, schemaVersion: 1, environment: { transport: 'tcp', auth: 'oidc' }, scenarios: [ok], layers: { http: summarize(1, [ok]) } } as RunReport;
  assert.deepEqual([replayOf(quiet), replayOf({ ...quiet, access: [] })], [{}, { none: true }]);   // вход должен был проверяться, но не проверен
});

// R2 плана 1.49: записанным причинам не верим — они сверяются с фактами
test('e2e: причины итога при чтении вычисляются заново; удалённая, подменённая и повторённая причина — противоречие с путём', () => {
  const skip = { check: 'срок', status: 'skipped', reason: 'нет сценария' }, no = { check: 'подпись', status: 'failed' };
  const good = saved(facts([ok, result('b', 'failed'), result('c', 'failed')], { access: [{ ...no, scheme: 'jwt' }, { ...skip, scheme: 'jwt' }], delivery: [no, no] }), { environment: { transport: 'tcp', auth: 'oidc', events: 'kafka' } });
  const wrong = (edit: (r: any) => void) => { const r = structuredClone(good); edit(r); return reportProblem(r) ?? 'принят'; };
  assert.equal(reportProblem(good), undefined);
  // порядок и текст — не смысл
  assert.equal(wrong(r => { r.outcome.reasons.reverse(); for (const x of r.outcome.reasons) x.message = 'other words'; }), 'принят');
  assert.match(wrong(r => { r.outcome.reasons = []; }), /outcome\.reasons: нет причины «e2e\.failed · scenario · b»/);
  assert.match(wrong(r => { r.outcome.reasons = r.outcome.reasons.filter((x: any) => x.scenario !== 'c'); }), /нет причины «e2e\.failed · scenario · c»/);
  assert.match(wrong(r => { r.outcome.reasons.splice(r.outcome.reasons.findIndex((x: any) => x.phase === 'delivery'), 1); }), /нет причины «e2e\.failed · delivery · подпись»/);   // две одинаковых — обе нужны
  assert.match(wrong(r => { r.outcome.reasons.push(r.outcome.reasons[0]); }), /reasons\[\d+\]: причина «e2e\.failed · scenario · b» не следует/);
  assert.match(wrong(r => { r.outcome.reasons[0].phase = 'cleanup'; }), /reasons\[0\]: причина «e2e\.failed · cleanup · b» не следует/);
  assert.match(wrong(r => { r.outcome.reasons[0].scenario = 'z'; }), /«e2e\.failed · scenario · z» не следует/);
  assert.match(wrong(r => { r.outcome.reasons.find((x: any) => x.phase === 'access').check = 'другая'; }), /access · другая» не следует/);
  assert.match(wrong(r => { r.outcome.reasons[0] = null; }), /reasons\[0\]: причина записана неверно/);
  // факты: подменённая доставка, оборванная уборка, пропавшие проверки
  assert.match(wrong(r => { r.delivery[0].status = 'passed'; }), /outcome\.reasons|сводка/);
  assert.match(wrong(r => { r.run.cleanup = {}; }), /run\.cleanup\.status/);
  assert.match(wrong(r => { delete r.access; }), /access: проверки входа не записаны/);
  assert.match(wrong(r => { delete r.delivery; }), /delivery: проверки доставки не записаны/);
  assert.match(wrong(r => { r.run.stopped = { phase: 'обед', message: 'x' }; }), /run\.stopped/);
  // остановленный прогон: причина стёрта, факт остался
  const halted = saved(facts([halt('a', 'окружение не запустилось')], { full: false, stopped: { phase: 'prepare', message: 'нет адаптера' } }));
  assert.match(reportProblem({ ...halted, outcome: { status: 'failed', reasons: [] } })!, /нет причины «e2e\.environment · prepare»/);
  // отчёт 1.35–1.49: общая проверка в причинах не названа — сверяется число
  const old = structuredClone(good); for (const x of old.outcome!.reasons) delete x.check;
  assert.equal(reportProblem(old), undefined);
  old.outcome!.reasons.pop();
  assert.match(reportProblem(old)!, /outcome\.reasons: нет причины/);
});

test('e2e: отчёт о другом кандидате — модель, сценарии, инструменты или код; условия прогона не в счёт (T1)', () => {
  const now = { model: 'm', scenarios: 's', tools: 't', code: 'c' }, r = saved(facts([ok]));
  assert.deepEqual(mismatch({ ...r, environment: { transport: 'browser', auth: 'oidc' } }, now), {});
  for (const [k, re] of [['model', /модели/], ['scenarios', /сценарии/], ['tools', /инструментами/], ['code', /код проекта/]] as const) assert.match(mismatch(r, { ...now, [k]: 'x' }).stale!, re);
  assert.ok(mismatch(r, { ...now, code: undefined }).unsure);
});

test('e2e: сравнение значений — большие целые точно, null и нет поля — одно, строки списка — перечисленные поля', () => {
  assert.deepEqual(plainValue({ a: 9007199254740993n, b: null, c: [1, null] }), { a: '9007199254740993', c: ['1', null] });
  assert.ok(partial([{ id: '1', sum: '5', extra: 1 }], [{ sum: 5 }]));
  assert.ok(!partial([{ sum: 5 }, { sum: 6 }], [{ sum: 5 }]));
  assert.ok(!partial(undefined, []));
  assert.equal(redact('dial postgres://spec:secret@localhost:5/x failed'), 'dial postgres://spec:***@localhost:5/x failed');
  assert.equal(redact('http://admin:secret@h/x password=secret&a=1 vet_session=abc;'), 'http://admin:***@h/x password=***&a=1 vet_session=***;');
  assert.equal(redact('токен eyJhbGciOi.eyJzdWIi.c2ln_x не принят'), 'токен *** не принят');
});

test('e2e --list: порядок постоянный, у команд таймера — причина; неверные аргументы — cli.option', () => {
  const a = doc('--list'), b = doc('--list');
  assert.deepEqual(a.result, b.result);
  assert.equal(a.result.catalog, a.result.scenarios.length);
  assert.ok(a.result.scenarios.some((s: any) => s.id === 'inv/pay-part' && s.required && s.source.line > 0));
  const timer = a.result.scenarios.find((s: any) => !s.applicable);
  assert.match(timer.reason, /System/);
  for (const args of [['--нет-такого'], ['--values', 'Invoice.нет'], ['--values', 'Invoice'], ['--values', ''], ['--list', '--values', 'Invoice.paid'], ['--list', '--strict'], ['--scenario', 'нет/такого'], ['--main', './cmd/нет'], ['--main', '../other'], ['--auth', 'basic'], ['--list', '--auth', 'oidc'], ['--list', '--events'], ['--ui', 'x.ts', '--http'], ['--merge', 'нет'], ['--replay', 'нет'], ['--replay', 'x', '--http'], ['--merge', 'нет', '--report-dir', 'x'], ['--merge', 'x', '--http', '--report-dir', 'x'], ['лишнее']])
    assert.deepEqual(doc(...args).diagnostics.map((d: any) => d.code), ['cli.option'], args.join(' '));
});

// sh — bash на macOS, dash в Debian и Ubuntu: сторож штатного сервера ведёт себя одинаково
test('e2e --main: сервер живёт, пока открыт stdin сторожа, и останавливается вместе с прогоном', async () => {
  for (const sh of ['/bin/sh', '/bin/dash', '/bin/bash'].filter(existsSync)) {
    const dir = mkdtempSync(join(tmpdir(), 'specscript-guard-')), server = join(dir, 'server');
    let kill = () => { /* ещё не запущен */ };
    try {
      writeFileSync(server, '#!/bin/sh\necho start\nexec sleep 30\n', { mode: 0o755 });
      const p = spawn(sh, ['-c', GUARD, server], { detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
      kill = () => { try { process.kill(-p.pid!, 'SIGKILL'); } catch { /* группы уже нет */ } };
      let ended = false;
      const exit = new Promise<void>(res => p.on('exit', () => { ended = true; res(); }));
      await Promise.race([exit, new Promise(res => p.stdout.once('data', res))]);
      await new Promise(res => setTimeout(res, 400));
      assert.ok(!ended, `${sh}: сервер остановлен сразу после запуска`);
      p.stdin.end();
      const late = setTimeout(kill, 5000), began = Date.now();
      await exit; clearTimeout(late);
      assert.ok(Date.now() - began < 4000, `${sh}: сервер не остановился`);
    } finally { kill(); rmSync(dir, { recursive: true, force: true }); }
  }
});

test('e2e: недоступная база — сбой окружения без пароля в отчёте, сценарий остаётся в знаменателе', () => {
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--scenario', 'inv/pay-part', '--json'],
    { cwd: VET, encoding: 'utf8', env: { ...env, SPEC_PG_URL: 'postgres://u:secret@127.0.0.1:1/x' } });
  const d = JSON.parse(r.stdout);
  assert.equal(r.status, 1);
  assert.deepEqual(d.diagnostics.map((x: any) => x.code), ['e2e.environment']);
  assert.doesNotMatch(r.stdout + r.stderr, /secret/);
  assert.equal(d.result.layers.http.applicable, 1);
  assert.equal(d.result.scenarios[0].status, 'skipped');
});

// Два процесса одновременно: свои базы, порты и каталоги; второй — в обратном порядке
test('e2e: оплата и отказ через сеть — полностью, в любом порядке и параллельно; поломки между прогоном и сервером видны', { skip: !docker && 'нет Docker и SPEC_PG_URL' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-test-'));
  try {
    const start = (cmd: string[]) => new Promise<{ code: number | null; out: string; err: string }>(res => {
      const p = spawn(process.execPath, cmd, { cwd: VET, env }); let out = '', err = '';
      p.stdout.setEncoding('utf8').on('data', d => { out += d; }); p.stderr.setEncoding('utf8').on('data', d => { err += d; }); p.on('close', code => res({ code, out, err }));
    });
    const bin = join(TOOLS, 'bin/specscript.ts'), report = join(dir, 'r');
    const [a, b, f, m, t] = await Promise.all([
      start([bin, 'e2e', '--http', '--strict', '--json', '--scenario', 'inv/pay-part', '--scenario', 'inv/pay-zero', '--values', 'Invoice.paid,Invoice.total', '--report-dir', report]),
      start([bin, 'e2e', '--strict', '--json', '--scenario', 'inv/pay-zero', '--scenario', 'inv/pay-flow', '--scenario', 'inv/pay-part']),
      start([join(TOOLS, 'src/testdata/e2e-faults.ts'), 'out/model.ir.json']),
      start([bin, 'e2e', '--main', './cmd/vetclinic', '--clock', 'system', '--strict', '--json', '--values', 'Owner.status', ...['inv/pay-zero', 'owner/register', 'owner/register-phone-taken', 'inv/pay-part'].flatMap(x => ['--scenario', x])]),
      start([bin, 'e2e', '--strict', '--json', ...['appt/remind', 'appt/remind-early', 'vacc/overdue'].flatMap(x => ['--scenario', x])]),
    ]);
    for (const x of [a, b]) {
      assert.equal(x.code, 0, x.out + x.err);
      const r = JSON.parse(x.out).result;
      assert.ok(r.scenarios.every((s: any) => s.status === 'passed'));
      assert.equal(r.run.cleanup.status, 'done');
    }
    const r = JSON.parse(a.out).result, pay = r.scenarios.find((s: any) => s.id === 'inv/pay-part').steps[0];
    assert.deepEqual(JSON.parse(readFileSync(join(report, 'e2e.json'), 'utf8')), r);
    assert.deepEqual(pay.requests[0], { method: 'POST', path: '/api/v1/invoices/{id}/pay', status: 200 });
    assert.deepEqual([...new Set(pay.observations.map((o: any) => o.source))].sort(), ['api', 'database', 'model', 'outbox', 'response']);
    assert.deepEqual([r.environment.clock, r.environment.auth, r.environment.server], ['controlled', 'headers', 'test']);

    // данные шага: изменившиеся поля и SQL — без значений, кроме названных в --values; отказ правила записи не менял и ограничения не проверял
    assert.deepEqual(pay.data.changes, [{ aggregate: 'Invoice', kind: 'changed', fields: ['paid', 'payments', 'status'], values: { paid: { before: 0, after: 100000 } } }]);
    assert.match(r.scenarios[0].repeat, /--values Invoice\.paid,Invoice\.total/);
    assert.ok(!('values' in JSON.parse(b.out).result.scenarios.find((s: any) => s.id === 'inv/pay-part').steps[0].data.changes[0]));
    assert.ok(pay.data.sql.some((q: any) => q.op === 'UPDATE' && q.table === 'invoice' && q.done));
    assert.deepEqual([...new Set(pay.data.sql.flatMap(Object.keys))].sort(), ['done', 'op', 'rows', 'table']);
    const zero = r.scenarios.find((s: any) => s.id === 'inv/pay-zero').steps[0].data;
    assert.deepEqual([zero.changes, zero.refused, zero.sql.filter((q: any) => q.op !== 'SELECT' && q.table === 'invoice')], [[], [], []]);

    // штатный main на своих часах (под управлением прогона — e2e-main.test.ts): то, что зависит от часов, пропущено с причиной и не роняет --strict
    assert.equal(m.code, 0, m.out + m.err);
    const own = JSON.parse(m.out).result, by = Object.fromEntries(own.scenarios.map((x: any) => [x.id, x]));
    assert.deepEqual([own.environment.server, own.environment.clock, own.environment.ids], ['project', 'system', 'database']);
    assert.deepEqual(['inv/pay-zero', 'owner/register', 'owner/register-phone-taken', 'inv/pay-part'].map(x => by[x].status), ['passed', 'passed', 'passed', 'skipped']);
    assert.ok(by['owner/register'].steps[0].data.changes.length && !by['owner/register'].steps[0].data.sql);   // свой сервер — без трассы SQL
    assert.deepEqual(by['owner/register'].steps[0].data.changes.find((c: any) => c.aggregate === 'Owner').values, { status: { after: 'Active' } });
    assert.match(by['inv/pay-part'].reason, /зависит от времени/);
    assert.match(by['inv/pay-zero'].repeat, /--main \.\/cmd\/vetclinic --clock system/);

    // таймер: проход сервера на часах сценария, после перезапуска — ещё раз; раньше срока запись не тронута
    assert.equal(t.code, 0, t.out + t.err);
    const timers = Object.fromEntries(JSON.parse(t.out).result.scenarios.map((x: any) => [x.id, x]));
    assert.deepEqual(['appt/remind', 'vacc/overdue', 'appt/remind-early'].map(x => [timers[x].status, timers[x].steps[0].transport]), [['passed', 'timer'], ['passed', 'timer'], ['partial', 'timer']]);
    assert.ok(timers['appt/remind'].steps[0].observations.some((o: any) => o.expectation === 'второй проход ничего не меняет'));
    assert.ok(timers['appt/remind-early'].steps[0].observations.some((o: any) => o.expectation === 'записи не изменились' && o.status === 'passed'));

    assert.equal(f.code, 0, f.err);
    const got = JSON.parse(f.out);
    const bad = (k: string) => [...new Set(got[k].steps[0].observations.filter((o: any) => o.status === 'failed').map((o: any) => o.source))].sort();
    assert.equal(got.none.status, 'passed');
    assert.deepEqual([got.response.status, bad('response')], ['failed', ['response']]);
    assert.equal(got.lost.status, 'failed');
    assert.ok(bad('lost').includes('database') && bad('lost').includes('outbox') && bad('lost').includes('api'));
    assert.ok(got.twice.steps[0].observations.some((o: any) => o.expectation === 'then.events' && o.status === 'failed' && o.actual.length === 2));
    assert.ok(got.leak.steps[0].observations.some((o: any) => o.expectation === 'записи не изменились' && o.status === 'failed'));
    assert.match(got.drop.steps[0].reason, /Итог неизвестен, команда не повторялась\. В базе есть изменения/);
    assert.deepEqual([got.drop.status, got.refused.status], ['error', 'error']);
    assert.match(got.refused.steps[0].reason, /запрос не выполнен/);
    assert.deepEqual(got.flow.steps.map((s: any) => s.status), ['failed', ...got.flow.steps.slice(1).map(() => 'blocked')]);
    assert.equal(got.cleanup.status, 'done');
    assert.ok(!existsSync(join(VET, 'go/cmd/zz_specscript_e2e')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('e2e --auth oidc: недоступный Keycloak — сбой окружения, на заголовки прогон не переходит', () => {
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--auth', 'oidc', '--scenario', 'owner/register', '--json'],
    { cwd: VET, encoding: 'utf8', env: { ...env, SPEC_KEYCLOAK_URL: 'http://127.0.0.1:9' } });
  const d = JSON.parse(r.stdout);
  assert.equal(r.status, 1);
  assert.deepEqual(d.diagnostics.map((x: any) => x.code), ['e2e.environment']);
  assert.match(d.diagnostics[0].message, /^Keycloak: /);
  assert.deepEqual([d.result.environment.auth, d.result.scenarios[0].status], ['oidc', 'skipped']);
});

test('e2e: отчёт не записать — первой остаётся причина самого прогона, пароля базы в выводе нет', t => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-report-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'файл'), '');
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--scenario', 'inv/pay-part', '--report-dir', join(dir, 'файл/отчёт'), '--json'],
    { cwd: VET, encoding: 'utf8', env: { ...env, SPEC_PG_URL: 'postgres://u:secretpw@127.0.0.1:1/x' } });
  const [first, second] = JSON.parse(r.stdout).diagnostics;
  assert.equal(r.status, 1);
  assert.equal(first.code, 'e2e.environment');
  assert.match(first.message, /failed to connect/);
  assert.match(second.message, /ENOTDIR/);
  assert.doesNotMatch(r.stdout + r.stderr, /secretpw/);
});

// Участник — из токена настоящего провайдера; «свои записи», должность сотрудника и отказы проверяет сервис
test('e2e --auth oidc: сценарии с токенами Keycloak, сессия и граница входа', { skip: (!docker || !process.env.SPEC_KEYCLOAK_URL) && 'нет SPEC_KEYCLOAK_URL (scripts/keycloak.sh)' }, () => {
  const ids = ['owner/register', 'owner/contacts-self', 'owner/contacts-other', 'inv/pay-part', 'inv/pay-flow'];
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--auth', 'oidc', '--strict', '--json', ...ids.flatMap(x => ['--scenario', x])], { cwd: VET, encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const got = JSON.parse(r.stdout).result;
  assert.ok(got.scenarios.every((s: any) => s.status === 'passed'));
  assert.equal(got.environment.auth, 'oidc');
  for (const scheme of ['staff', 'owners']) {
    const xs = got.access.filter((x: any) => x.scheme === scheme).map((x: any) => x.check);
    for (const c of ['без входа', 'заголовки участника без токена', 'токен с чужой подписью', 'токен другого приложения', 'вход через страницу провайдера', 'cookie после выхода']) assert.ok(xs.includes(c), `${scheme}: ${c}`);
  }
  assert.ok(got.access.some((x: any) => x.check.startsWith('недействующий участник')));
  assert.ok(got.access.every((x: any) => x.status === 'passed'));
  assert.doesNotMatch(r.stdout + r.stderr, /eyJ|_session=/);
});

// Доставку выполняет Relay сервиса: тестовый сервер включает его после проверки outbox, у штатного до этого закрыта дверь к брокеру
test('e2e --events: события доходят до тем Kafka, авария не теряет и не повторяет их; недоступный брокер — сбой окружения', { skip: (!docker || !process.env.SPEC_KAFKA_BROKERS) && 'нет SPEC_KAFKA_BROKERS (scripts/kafka.sh)' }, async () => {
  const run = (extra: string[], vars = {}) => new Promise<{ code: number | null; d: any }>(res => {
    const p = spawn(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--events', '--strict', '--json', ...extra], { cwd: VET, env: { ...env, ...vars } }); let out = '';
    p.stdout.setEncoding('utf8').on('data', d => { out += d; }); p.stderr.resume(); p.on('close', code => res({ code, d: JSON.parse(out) }));
  });
  const pick = (...xs: string[]) => xs.flatMap(x => ['--scenario', x]);
  const [own, main, down] = await Promise.all([run(pick('inv/pay-flow', 'inv/pay-part', 'inv/pay-zero')), run(['--main', './cmd/vetclinic', ...pick('owner/register')]),
    run(pick('owner/register'), { SPEC_KAFKA_BROKERS: '127.0.0.1:1' })]);
  for (const [{ code, d }, crashes] of [[own, 3], [main, 2]] as const) {
    assert.equal(code, 0, JSON.stringify(d.diagnostics));
    assert.ok(d.result.scenarios.every((s: any) => s.status === 'passed'));
    assert.deepEqual(d.result.delivery.map((c: any) => c.status), Array(crashes).fill('passed'));
  }
  assert.match(own.d.result.delivery[2].actual, /каждое событие пришло дважды, копии одинаковы/);   // «хотя бы один раз»: повтор узнаётся по номеру
  const step = (d: any, id: string) => d.result.scenarios.find((s: any) => s.id === id).steps.find((s: any) => s.transport === 'broker');
  assert.ok(step(own.d, 'inv/pay-part').observations.some((o: any) => o.expectation === 'доставка PaymentReceived: данные без конверта' && o.source === 'broker'));   // format: data
  assert.ok(step(own.d, 'inv/pay-flow').observations.some((o: any) => o.expectation === 'порядок событий с одним ключом'));
  assert.equal(step(own.d, 'inv/pay-zero'), undefined);   // отказ событий не пишет — доставлять нечего
  assert.ok(step(main.d, 'owner/register').observations.some((o: any) => o.expectation === 'доставка OwnerRegistered: конверт' && o.source === 'broker'));
  assert.equal(down.code, 1);
  assert.equal(down.d.diagnostics[0].code, 'e2e.environment');
  assert.match(down.d.diagnostics[0].message, /брокер/);
});

// Браузер, Playwright и собранные экраны — у проекта: npm ci && npm run build в examples/vetclinic/web
const screens = existsSync(join(VET, 'web/dist/index.html')) && existsSync(join(VET, 'web/node_modules/@playwright/test'));
test('e2e --ui: действие и видимый итог на экране, отказ, которого экран не предлагает; нет адаптера — сбой окружения', { skip: !docker && 'нет Docker и SPEC_PG_URL' }, () => {
  const run = (file: string, ...ids: string[]) => spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--ui', file, '--strict', '--json', ...ids.flatMap(x => ['--scenario', x])], { cwd: VET, encoding: 'utf8', env });
  const none = JSON.parse(run('web/e2e/нет.ts', 'inv/pay-part').stdout);
  assert.equal(none.diagnostics[0].code, 'e2e.environment');
  assert.match(none.diagnostics[0].message, /нет файла/);
  if (!screens) return;
  const r = run('web/e2e/scenarios.ts', 'inv/pay-part', 'inv/pay-zero', 'inv/pay-paid', 'appt/book');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const got = JSON.parse(r.stdout).result, by = Object.fromEntries(got.scenarios.map((x: any) => [x.id, x]));
  assert.deepEqual(['inv/pay-part', 'inv/pay-zero', 'appt/book', 'inv/pay-paid'].map(x => by[x].status), ['passed', 'passed', 'passed', 'passed']);
  // оплаченный счёт: кнопки нет, как и в allowed; код отказа — от сервера
  const refused = by['inv/pay-paid'].steps[0].observations.map((o: any) => `${o.source} ${o.expectation} ${o.status}`);
  for (const o of ['ui кнопка — как в allowed сервиса passed', 'ui экран не предлагает действие passed', 'response then.error passed']) assert.ok(refused.includes(o), refused.join('\n'));
  const seen = by['inv/pay-part'].steps[0].observations.filter((o: any) => o.source === 'ui').map((o: any) => o.expectation);
  assert.ok(seen.includes('остаток') && seen.includes('после обновления страницы: остаток'));
  assert.equal(got.layers.ui.statuses.passed, 4);
  // экран, который показывает кнопку вопреки allowed, — расхождение
  const dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-ui-'));
  try {
    symlinkSync(join(VET, 'web/node_modules'), join(dir, 'node_modules'));
    writeFileSync(join(dir, 'liar.ts'), `import real from ${JSON.stringify(join(VET, 'web/e2e/scenarios.ts'))};
export default { ...real, dist: ${JSON.stringify(join(VET, 'web/dist'))}, commands: { ...real.commands, Pay: { ...real.commands.Pay, offered: async () => true } } };\n`);
    const bad = JSON.parse(run(join(dir, 'liar.ts'), 'inv/pay-paid').stdout);
    assert.match(bad.diagnostics[0].message, /кнопка — как в allowed сервиса \(экран\) — ожидалось false, получено true/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('e2e --ui --auth oidc: вход на экране через страницу Keycloak, пароля нет ни в отчёте, ни в адаптере', { skip: (!docker || !screens || !process.env.SPEC_KEYCLOAK_URL) && 'нет экранов или SPEC_KEYCLOAK_URL' }, () => {
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--ui', 'web/e2e/scenarios.ts', '--auth', 'oidc', '--json', ...['inv/pay-part', 'inv/pay-paid'].flatMap(x => ['--scenario', x])], { cwd: VET, encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const got = JSON.parse(r.stdout).result;
  assert.deepEqual([got.environment.transport, got.environment.auth, got.layers.ui.statuses.passed], ['browser', 'oidc', 2]);
  assert.doesNotMatch(r.stdout, /eyJ|password|_session=/);
});

test('e2e --merge: матрица отчётов — числа из JSON, устаревший отчёт не учтён, разметка в данных остаётся текстом', () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-merge-'));
  try {
    // отчёт без окружения: база недоступна, сценарии пропущены — форма та же
    spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--report-dir', join(dir, 'a')], { cwd: VET, env: { ...env, SPEC_PG_URL: 'postgres://u:p@127.0.0.1:1/x' } });
    const base = JSON.parse(readFileSync(join(dir, 'a/e2e.json'), 'utf8'));
    const all = ['passed', 'failed', 'error', 'partial', 'skipped', 'error', 'not_applicable'] as const;
    // статусы выводятся из наблюдений — отчёт с ними и собирается: passed без шагов объединение не примет
    const sign: Record<string, Observation['status'][]> = { passed: ['passed'], failed: ['failed'], partial: ['passed', 'skipped'], error: [] };
    base.scenarios.forEach((s: any, i: number) => {
      s.status = i < 7 ? all[i] : 'passed';
      s.steps = s.status in sign ? [{ step: 1, operation: 'A', transport: 'network', status: s.status, requests: [], observations: seen(...sign[s.status]), ...(!sign[s.status].length && { reason: 'сбой' }) }] : [];
    });
    base.scenarios[0].title = '</script><b>x</b>';
    base.layers.http = summarize(base.scenarios.length, base.scenarios);
    delete base.run.stopped;
    const settled = (r: any) => ({ ...r, outcome: verdict({ full: r.selection.full, scenarios: r.scenarios, interrupted: false, cleanup: r.run.cleanup }) });
    const save = (name: string, r: any) => { mkdirSync(join(dir, name), { recursive: true }); writeFileSync(join(dir, name, 'e2e.json'), JSON.stringify(settled({ ...r, run: { ...r.run, id: name } }))); };
    save('a', base);
    save('oidc', { ...base, environment: { ...base.environment, auth: 'oidc' }, access: [], selection: { full: false, ids: base.scenarios.slice(1, 3).map((s: any) => s.id) },
      scenarios: base.scenarios.slice(1, 3), layers: { http: summarize(base.scenarios.length, base.scenarios.slice(1, 3)) } });
    save('old', { ...base, scenariosHash: 'другой' });
    const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--strict', '--json', ...['a', 'oidc', 'old'].flatMap(x => ['--merge', join(dir, x)]), '--report-dir', join(dir, 'm')], { cwd: VET, encoding: 'utf8', env });
    const d = JSON.parse(r.stdout), html = readFileSync(join(dir, 'm/e2e.html'), 'utf8');
    assert.equal(r.status, 1);
    assert.deepEqual(d.diagnostics.map((x: any) => x.code), ['e2e.incomplete', 'e2e.failed', 'e2e.incomplete', 'e2e.strict', 'e2e.strict']);
    const broken = [1, 2, 5].map(i => base.scenarios[i].id);
    assert.deepEqual(d.result.failed, broken);
    assert.deepEqual(d.result.scenarios[1].statuses, ['failed', 'failed']);
    assert.equal(d.result.passed, base.scenarios.length - 6);
    // повтор: те же сценарии и условия; другой набор сценариев и отчёт без условий — отказ до запуска
    const replay = (dir: string) => { const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--replay', dir, '--json'], { cwd: VET, encoding: 'utf8', env: { ...env, SPEC_PG_URL: 'postgres://u:p@127.0.0.1:1/x' } }); return JSON.parse(r.stdout); };
    const open = base.scenarios.filter((s: any, i: number) => [1, 2, 5].includes(i) || [3, 4].includes(i) && s.required).map((s: any) => s.id);
    assert.deepEqual(replay(join(dir, 'a')).result.scenarios.map((s: any) => s.id), open);
    assert.deepEqual([replay(join(dir, 'old'))].map(x => [x.diagnostics[0].code, /изменились сценарии/.test(x.diagnostics[0].message)]), [['e2e.snapshot', true]]);
    save('early', { ...base, run: { ...base.run, args: undefined } });
    assert.match(replay(join(dir, 'early')).diagnostics[0].message, /нет условий прогона/);
    const page = JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(html)![1]);
    assert.deepEqual(page.columns.map((c: any) => c.name), ['симулятор', 'сеть', 'сеть + Keycloak', 'сеть']);
    assert.deepEqual(page.columns[1].layer, base.layers.http);
    assert.equal(page.columns[3].scenarios.length, base.scenarios.length);   // прежний отчёт виден, но не учтён
    assert.match(page.columns[3].stale, /сценарии/);
    assert.ok(!html.includes('</script><b>'));
    assert.equal(page.columns[1].scenarios[0].title, '</script><b>x</b>');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Контрпримеры плана 1.34: отсутствие адаптера, внутренняя операция и пустой повтор раньше давали код 0
test('e2e: сбой запуска виден при объединении и повторе, пустая выборка — ошибка; база не нужна (T1–T3)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-verdict-'));
  const run = (args: string[], vars = {}) => new Promise<{ code: number | null; d: any }>(res => {
    const p = spawn(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', ...args, '--json'], { cwd: VET, env: { ...env, SPEC_PG_URL: 'postgres://u:p@127.0.0.1:1/x', ...vars } }); let out = '';
    p.stdout.setEncoding('utf8').on('data', d => { out += d; }); p.stderr.resume(); p.on('close', code => res({ code, d: JSON.parse(out) }));
  });
  const codes = (x: { d: any }) => x.d.diagnostics.map((y: any) => y.code), at = (x: string) => join(dir, x), html = (x: string) => readFileSync(join(at(x), 'e2e.html'), 'utf8');
  try {
    const [failed, internal, listed, lost] = await Promise.all([run(['--scenario', 'inv/pay-part', '--ui', './нет-адаптера.mjs', '--strict', '--report-dir', at('failed')]),
      run(['--scenario', 'appt/expired-requests', '--report-dir', at('internal')]), run(['--scenario', 'appt/expired-requests', '--list']), run(['--merge', at('нет'), '--report-dir', at('m')])]);
    assert.deepEqual([failed.code, failed.d.result.outcome.status, failed.d.result.outcome.reasons[0].phase], [1, 'failed', 'prepare']);
    assert.deepEqual([internal.code, codes(internal), internal.d.result.layers.http.passedShare], [1, ['e2e.emptySelection'], null]);
    assert.match(internal.d.diagnostics[0].message, /appt\/expired-requests — .*System/);
    assert.equal(internal.d.result.environment.schema, undefined);   // до базы дело не дошло
    assert.deepEqual([listed.code, codes(lost)], [0, ['cli.option']]);
    // те же файлы, разные итоги: успешный отчёт, неполный, прежний формат, другой код
    const base = JSON.parse(readFileSync(join(at('failed'), 'e2e.json'), 'utf8')), done = result('inv/pay-part', 'passed');
    const save = (name: string, x: RunFacts, extra: Partial<RunReport> = {}) => { mkdirSync(at(name), { recursive: true }); const { access: _a, delivery: _d, ...r } = saved(x);
      writeFileSync(join(at(name), 'e2e.json'), JSON.stringify({ ...r, model: base.model, scenariosHash: base.scenariosHash, tools: base.tools, ...(x.delivery && { delivery: x.delivery }), run: { ...r.run, id: name, code: base.run.code }, ...extra })); };
    const part = { full: false };
    save('good', facts([done], part)); save('kafka', facts([done], { ...part, delivery: [{ check: 'авария', status: 'failed' }] })); save('leak', facts([done], { ...part, cleanup: { status: 'failed', reason: 'база' } }));
    save('gap', facts([result('inv/pay-part', 'partial')], part)); save('old', facts([done], part), { model: 'другая' });
    const merge = (name: string, strict: boolean, ...xs: string[]) => run([...xs.flatMap(x => ['--merge', at(x)]), ...(strict ? ['--strict'] : []), '--report-dir', at(name)]);
    const cases: [string, string[], number, number, string][] = [['ok', ['good'], 0, 0, 'passed'], ['env', ['good', 'failed'], 1, 1, 'failed'], ['checks', ['good', 'kafka'], 1, 1, 'failed'], ['clean', ['leak'], 1, 1, 'failed'],
      ['gaps', ['gap'], 0, 1, 'incomplete'], ['stale', ['old'], 1, 1, 'failed'], ['mixed', ['good', 'old'], 0, 1, 'incomplete'], ['absent', ['good', 'пропал'], 1, 1, 'failed']];
    const got = await Promise.all(cases.flatMap(([n, xs]) => [merge(n, false, ...xs), merge(n + '-strict', true, ...xs)]));
    for (const [i, [name, , plain, strict, status]] of cases.entries()) {
      const [a, b] = [got[2 * i]!, got[2 * i + 1]!];
      assert.deepEqual([a.code, b.code, a.d.result.outcome.status, b.d.result.outcome.status], [plain, strict, status, status], `${name}: ${JSON.stringify(a.d.diagnostics)}`);
      assert.match(html(name), { passed: /<h1>.*>пройден</, failed: /<h1>.*не пройден</, incomplete: /<h1>.*проверено не полностью</ }[status]!);
    }
    assert.match(html('env'), /нет-адаптера/);
    assert.match(html('absent'), /Нет отчёта: .*пропал/);
    assert.deepEqual([got[2]!.d.result.passed, got[2]!.d.result.passedAll, got[2]!.d.result.failedRuns], [1, 0, [at('failed')]]);
    // повтор: адаптера всё ещё нет — тот же сбой, строгость и выборка исходные
    const [again, fine, own, bare] = await Promise.all([run(['--replay', at('failed'), '--report-dir', at('again')]), run(['--replay', at('good')]), run(['--replay', at('failed'), '--report-dir', at('failed')]), run(['--replay', at('internal')])]);
    assert.deepEqual([again.code, again.d.strict, again.d.result.selection, again.d.result.run.replayOf], [1, true, { full: false, ids: ['inv/pay-part'] }, base.run.id]);
    assert.deepEqual([fine.code, fine.d.result.replayed, codes(own), codes(bare)], [0, 0, ['cli.option'], ['e2e.emptySelection']]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// R3 плана 1.49: набор из внешнего файла повторяется тем же файлом, а не набором проекта с теми же id
test('e2e --replay: внешние сценарии — тот же файл по содержимому, копия рядом с отчётом, подмена и потеря названы; база не нужна', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-source-')), at = (...x: string[]) => join(dir, ...x);
  const run = (...args: string[]) => new Promise<{ code: number | null; d: any }>(res => {
    const p = spawn(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', ...args, '--json'], { cwd: VET, env: { ...env, SPEC_PG_URL: 'postgres://u:p@127.0.0.1:1/x' } }); let out = '';
    p.stdout.setEncoding('utf8').on('data', d => { out += d; }); p.stderr.resume(); p.on('close', code => res({ code, d: JSON.parse(out) }));
  });
  const why = (x: { d: any }) => x.d.diagnostics[0]?.message as string, lost = ['--scenario', 'inv/pay-part', '--ui', './нет-адаптера.mjs'];
  try {
    for (const d of ['x', 'y', 'moved']) mkdirSync(at(d));
    const text = readFileSync(join(VET, 'spec/invoice.scenarios.yaml'), 'utf8'), draft = at('x', 'draft.scenarios.yaml');
    writeFileSync(draft, text);
    // второй файл с тем же именем и другими id
    writeFileSync(at('y', 'draft.scenarios.yaml'), readFileSync(join(VET, 'spec/owner.scenarios.yaml'), 'utf8'));
    const [one, two] = await Promise.all([run('--scenarios', draft, ...lost, '--report-dir', at('one')),
      run('--scenarios', draft, '--scenarios', at('y', 'draft.scenarios.yaml'), ...lost, '--keep-scenarios', '--report-dir', at('two'))]);
    assert.deepEqual([one.code, one.d.result.run.source.files.map((f: any) => f.name), two.d.result.run.source.files.map((f: any) => f.name)], [1, ['draft.scenarios.yaml'], ['draft.scenarios.yaml', 'draft.scenarios.yaml~2']]);
    // ни пути, ни содержимого внешнего файла в отчёте нет
    const saved = readFileSync(at('one', 'e2e.json'), 'utf8');
    assert.ok(!saved.includes(dir), 'путь на машине автора');
    assert.match(one.d.result.scenarios[0].repeat, /--scenarios draft\.scenarios\.yaml --scenario inv\/pay-part/);
    // перенос: файл — под другим именем, отчёт — в другом каталоге
    cpSync(draft, at('moved', 'other.yaml')); cpSync(at('two'), at('moved', 'two'), { recursive: true });
    const [auto, bound, kept, spec, noFile, project] = await Promise.all([run('--replay', at('one')), run('--replay', at('one'), '--scenarios', at('moved', 'other.yaml'), '--report-dir', at('again')),
      run('--replay', at('moved', 'two')), run('--replay', at('one'), '--scenarios', 'spec/owner.scenarios.yaml'), run('--replay', at('one'), '--scenarios', at('нет.yaml')), run('--merge', at('one'), '--report-dir', at('m'))]);
    assert.match(why(auto), /прогон шёл на внешних файлах \(draft\.scenarios\.yaml\) — укажите их: .*--scenarios <draft\.scenarios\.yaml>/);
    // тот же сбой адаптера, что в исходном прогоне
    for (const x of [bound, kept]) assert.deepEqual([x.code, x.d.result?.outcome.reasons[0].phase, x.d.result?.selection], [1, 'prepare', { full: false, ids: ['inv/pay-part'] }], why(x));
    assert.equal(bound.d.result.run.replayOf, one.d.result.run.id);
    assert.equal(bound.d.result.scenariosHash, one.d.result.scenariosHash);
    assert.match(why(spec), /содержимое изменилось с тех пор: spec\/owner\.scenarios\.yaml — не draft/);
    assert.match(why(noFile), /нет файла/);
    // к покрытию сценариев проекта внешний прогон не прибавляется, хотя id совпадают
    assert.match(JSON.stringify(project.d.diagnostics), /прогон на внешних файлах \(draft\.scenarios\.yaml\), а не на сценариях проекта/);
    assert.equal(project.d.result.passed, 0);
    // изменённый файл, испорченная копия, отчёт без сведений, набор проекта
    writeFileSync(draft, text + '\n# правка\n'); writeFileSync(at('moved', 'two', two.d.result.run.source.files[0].copy), 'другое');
    const old = JSON.parse(saved); delete old.run.source; mkdirSync(at('old')); writeFileSync(at('old', 'e2e.json'), JSON.stringify(old));
    mkdirSync(at('evil')); writeFileSync(at('evil', 'e2e.json'), JSON.stringify({ ...JSON.parse(saved), run: { ...JSON.parse(saved).run, source: { kind: 'files', files: [{ ...one.d.result.run.source.files[0], copy: '../../secret' }] } } }));
    const [edited, torn, before, own, evil] = await Promise.all([run('--replay', at('one'), '--scenarios', draft), run('--replay', at('moved', 'two')), run('--replay', at('old')),
      run(...lost, '--report-dir', at('own')).then(() => run('--replay', at('own'), '--scenarios', at('moved', 'other.yaml'))), run('--replay', at('evil'))]);
    assert.match(why(edited), /содержимое изменилось/);
    assert.match(why(torn), /копия сценариев рядом с отчётом изменилась: scenarios\/01-draft/);
    assert.match(why(before), /до 1\.50 это не записывалось/);
    assert.match(why(own), /прогон шёл на сценариях проекта/);
    assert.match(why(evil), /run\.source/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
