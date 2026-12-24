import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { partial, plainValue, redact, scenarioStatus, stepStatus, summarize, type Observation, type ScenarioResult, type Status, type StepResult } from './e2e-plan.ts';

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

test('e2e: сравнение значений — большие целые точно, null и нет поля — одно, строки списка — перечисленные поля', () => {
  assert.deepEqual(plainValue({ a: 9007199254740993n, b: null, c: [1, null] }), { a: '9007199254740993', c: ['1', null] });
  assert.ok(partial([{ id: '1', sum: '5', extra: 1 }], [{ sum: 5 }]));
  assert.ok(!partial([{ sum: 5 }, { sum: 6 }], [{ sum: 5 }]));
  assert.ok(!partial(undefined, []));
  assert.equal(redact('dial postgres://spec:secret@localhost:5/x failed'), 'dial postgres://spec:***@localhost:5/x failed');
  assert.equal(redact('токен eyJhbGciOi.eyJzdWIi.c2ln_x не принят'), 'токен *** не принят');
});

test('e2e --list: порядок постоянный, у команд таймера — причина; неверные аргументы — cli.option', () => {
  const a = doc('--list'), b = doc('--list');
  assert.deepEqual(a.result, b.result);
  assert.equal(a.result.catalog, a.result.scenarios.length);
  assert.ok(a.result.scenarios.some((s: any) => s.id === 'inv/pay-part' && s.required && s.source.line > 0));
  const timer = a.result.scenarios.find((s: any) => !s.applicable);
  assert.match(timer.reason, /System/);
  for (const args of [['--нет-такого'], ['--list', '--strict'], ['--scenario', 'нет/такого'], ['--main', './cmd/нет'], ['--main', '../other'], ['--auth', 'basic'], ['--list', '--auth', 'oidc'], ['--list', '--events'], ['--ui', 'x.ts', '--http'], ['--merge', 'нет'], ['--replay', 'нет'], ['--replay', 'x', '--http'], ['--merge', 'нет', '--report-dir', 'x'], ['--merge', 'x', '--http', '--report-dir', 'x'], ['лишнее']])
    assert.deepEqual(doc(...args).diagnostics.map((d: any) => d.code), ['cli.option'], args.join(' '));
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
      p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; }); p.on('close', code => res({ code, out, err }));
    });
    const bin = join(TOOLS, 'bin/specscript.ts'), report = join(dir, 'r');
    const [a, b, f, m, t] = await Promise.all([
      start([bin, 'e2e', '--http', '--strict', '--json', '--scenario', 'inv/pay-part', '--scenario', 'inv/pay-zero', '--report-dir', report]),
      start([bin, 'e2e', '--strict', '--json', '--scenario', 'inv/pay-zero', '--scenario', 'inv/pay-flow', '--scenario', 'inv/pay-part']),
      start([join(TOOLS, 'src/testdata/e2e-faults.ts'), 'out/model.ir.json']),
      start([bin, 'e2e', '--main', './cmd/vetclinic', '--strict', '--json', ...['inv/pay-zero', 'owner/register', 'owner/register-phone-taken', 'inv/pay-part'].flatMap(x => ['--scenario', x])]),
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

    // штатный main: то, что зависит от часов, пропущено с причиной и не роняет --strict
    assert.equal(m.code, 0, m.out + m.err);
    const own = JSON.parse(m.out).result, by = Object.fromEntries(own.scenarios.map((x: any) => [x.id, x]));
    assert.deepEqual([own.environment.server, own.environment.clock, own.environment.ids], ['project', 'system', 'database']);
    assert.deepEqual(['inv/pay-zero', 'owner/register', 'owner/register-phone-taken', 'inv/pay-part'].map(x => by[x].status), ['passed', 'passed', 'passed', 'skipped']);
    assert.match(by['inv/pay-part'].reason, /зависит от времени/);
    assert.match(by['inv/pay-zero'].repeat, /--main \.\/cmd\/vetclinic/);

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
    p.stdout.on('data', d => { out += d; }); p.stderr.resume(); p.on('close', code => res({ code, d: JSON.parse(out) }));
  });
  const pick = (...xs: string[]) => xs.flatMap(x => ['--scenario', x]);
  const [own, main, down] = await Promise.all([run(pick('inv/pay-flow', 'inv/pay-part', 'inv/pay-zero')), run(['--main', './cmd/vetclinic', ...pick('owner/register')]),
    run(pick('owner/register'), { SPEC_KAFKA_BROKERS: '127.0.0.1:1' })]);
  for (const { code, d } of [own, main]) {
    assert.equal(code, 0, JSON.stringify(d.diagnostics));
    assert.ok(d.result.scenarios.every((s: any) => s.status === 'passed'));
    assert.deepEqual(d.result.delivery.map((c: any) => c.status), ['passed', 'passed']);
  }
  const step = (d: any, id: string) => d.result.scenarios.find((s: any) => s.id === id).steps.find((s: any) => s.transport === 'broker');
  assert.ok(step(own.d, 'inv/pay-part').observations.some((o: any) => o.expectation === 'доставка PaymentReceived: конверт' && o.source === 'broker'));
  assert.ok(step(own.d, 'inv/pay-flow').observations.some((o: any) => o.expectation === 'порядок событий одной записи'));
  assert.equal(step(own.d, 'inv/pay-zero'), undefined);   // отказ событий не пишет — доставлять нечего
  assert.ok(step(main.d, 'owner/register'));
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
    const all = ['passed', 'failed', 'error', 'partial', 'skipped', 'blocked', 'not_applicable'] as const;
    base.scenarios.forEach((s: any, i: number) => { s.status = i < 7 ? all[i] : 'passed'; });
    base.scenarios[0].title = '</script><b>x</b>';
    base.layers.http = summarize(base.scenarios.length, base.scenarios);
    const save = (name: string, r: any) => { mkdirSync(join(dir, name), { recursive: true }); writeFileSync(join(dir, name, 'e2e.json'), JSON.stringify(r)); };
    save('a', base);
    save('oidc', { ...base, environment: { ...base.environment, auth: 'oidc' }, scenarios: base.scenarios.slice(1, 3), layers: { http: summarize(base.scenarios.length, base.scenarios.slice(1, 3)) } });
    save('old', { ...base, scenariosHash: 'другой' });
    const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--strict', '--json', ...['a', 'oidc', 'old'].flatMap(x => ['--merge', join(dir, x)]), '--report-dir', join(dir, 'm')], { cwd: VET, encoding: 'utf8', env });
    const d = JSON.parse(r.stdout), html = readFileSync(join(dir, 'm/e2e.html'), 'utf8');
    assert.equal(r.status, 1);
    assert.deepEqual(d.diagnostics.map((x: any) => x.code), ['e2e.incomplete', 'e2e.failed', 'e2e.strict']);
    assert.deepEqual(d.result.failed, base.scenarios.slice(1, 3).map((s: any) => s.id));
    assert.deepEqual(d.result.scenarios[1].statuses, ['failed', 'failed']);
    assert.equal(d.result.passed, base.scenarios.length - 6);
    // повтор: те же сценарии и условия; другой набор сценариев и отчёт без условий — отказ до запуска
    const replay = (dir: string) => { const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--replay', dir, '--json'], { cwd: VET, encoding: 'utf8', env: { ...env, SPEC_PG_URL: 'postgres://u:p@127.0.0.1:1/x' } }); return JSON.parse(r.stdout); };
    assert.deepEqual(replay(join(dir, 'a')).result.scenarios.map((s: any) => s.id), base.scenarios.slice(1, 3).map((s: any) => s.id));
    assert.deepEqual([replay(join(dir, 'old'))].map(x => [x.diagnostics[0].code, /изменились сценарии/.test(x.diagnostics[0].message)]), [['e2e.snapshot', true]]);
    save('early', { ...base, run: { ...base.run, args: undefined } });
    assert.match(replay(join(dir, 'early')).diagnostics[0].message, /нет условий прогона/);
    const page = JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(html)![1]);
    assert.deepEqual(page.columns.map((c: any) => c.name), ['сеть', 'сеть + Keycloak', 'сеть']);
    assert.deepEqual(page.columns[0].layer, base.layers.http);
    assert.deepEqual(page.columns[2].scenarios, []);
    assert.match(page.columns[2].stale, /сценарии/);
    assert.ok(!html.includes('</script><b>'));
    assert.equal(page.columns[0].scenarios[0].title, '</script><b>x</b>');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
