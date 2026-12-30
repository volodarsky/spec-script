// specscript play: итог страницы совпадает с check на каждом действии примеров, правки входа — с тем же сценарием, записанным
// в YAML; файлы проекта не меняются, чужие запросы не проходят.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadScenarioSet, scenarioEvidence, type LoadedScenarios } from './check.ts';
import { reportFor } from './diagnostics.ts';
import { loadIR, type IR } from './lib.ts';
import { createPlay, EditError, serve, type Play } from './play.ts';

const root = process.cwd(), at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
after(() => process.chdir(root));
function project(dir: string): { ir: IR; files: LoadedScenarios[]; play: Play } {
  process.chdir(at(dir));
  const report = reportFor('check', true), ir = loadIR('out/model.ir.json'), files = loadScenarioSet(report, [], ir);
  assert.equal(report.summary.errors, 0);
  return { ir, files, play: createPlay(ir, structuredClone(files), 'Europe/Moscow') };
}
const pick = (play: Play, scenario: string, step?: number) => {
  const x = play.items.find(i => i.scenario === scenario && i.step === step);
  assert.ok(x, `нет действия ${scenario}`);
  return x;
};

for (const dir of ['../../../examples/vetclinic', '../../lab']) test(`play: без правок — то же, что check, на каждом действии ${dir}`, () => {
  const { ir, files, play } = project(dir), evidence = scenarioEvidence(ir, files);
  assert.deepEqual(evidence.failed, []);
  assert.ok(play.items.length > 20);
  const checks = new Set(evidence.checks.flatMap(c => [...c.passed.map(s => `${c.id}|true|${s}`), ...c.refused.map(s => `${c.id}|false|${s}`)]));
  const seen = new Set<string>(), idle: string[] = [];   // idle — отказ до начала команды
  for (const item of play.items) {
    const where = `${item.scenario}${item.step ? ` шаг ${item.step}` : ''}`, r = play.run(item);
    assert.equal(r.edited, false, where);
    const act = evidence.acts.find(a => a.scenario === item.scenario && a.step === item.step && a.command === item.command)!;
    assert.ok(act, where);
    assert.equal(r.outcome.kind, act.error ? 'refused' : 'done', `${where}: ${r.outcome.text}`);
    assert.equal(r.outcome.code, act.error, where);
    assert.equal(!!r.outcome.nested, !!act.nested, where);
    const facts = evidence.facts.filter(f => f.scenario === item.scenario && f.step === item.step);
    assert.deepEqual(r.branches.map(b => [b.command, b.branch, b.depth, !!b.creates]), facts.map(f => [`${f.aggregate}.${f.command}`, f.branch, f.depth, f.kind === 'creates']), where);
    for (const c of r.checks) { const k = `${c.id}|${c.ok}|${item.scenario}`; assert.ok(checks.has(k), `${where}: ${k}`); seen.add(k); }
    // трасса: те же проверки в том же порядке, выбранные ветки, вложенность; фиксация — только у выполненной
    const t = r.trace;
    if (!t.length) idle.push(`${where}: ${act.error}`);
    else {
      const last = t.at(-1)!;
      assert.deepEqual(t.filter(x => x.kind === 'guard').map(x => [x.at, x.ok]), r.checks.map(c => [c.address, c.ok]), where);
      if (!act.error) assert.equal(t.filter(x => x.kind === 'branch' && x.ok).length, facts.filter(f => f.kind !== 'creates').length, where);
      assert.deepEqual([t[0].kind, t[0].at, t[0].ok, t[0].error], ['command', item.command, !act.error, act.error], where);
      assert.deepEqual([last.kind, last.depth], [act.error ? 'rollback' : 'commit', 0], where);
      assert.deepEqual(t.map(x => x.n), t.map((_, i) => i + 1), where);
      assert.ok(t.slice(1, -1).every(x => t[x.in! - 1]?.kind === 'command' && x.in! < x.n), where);
      if (!act.error) assert.deepEqual(t.filter(x => x.kind === 'event').map(x => x.at).sort(), r.events.map(e => e.name).sort(), where);
    }
    const events = item.sc.then as any;
    if (!act.error && events.events) assert.deepEqual(r.events.map(e => e.name).sort(), events.events.map((e: any) => e.name).sort(), where);
    const d = play.describe(item);
    assert.equal(d.problem, undefined, where);
    // значение формы, отправленное обратно, — то же значение
    const args = Object.fromEntries(d.params.map(p => [p.key, p.value]));
    assert.deepEqual(play.run(item, { args }).outcome, r.outcome, where);
  }
  assert.deepEqual(idle, dir.endsWith('lab') ? [] : ['cal/day-manager: ActorNotAllowed', 'clinic/receptionist-cannot: ActorNotAllowed', 'lab/review-nurse: ActorNotAllowed', 'pet/delete-by-owner: ActorNotAllowed', 'owner/delete-by-owner: ActorNotAllowed', 'stock/receive-vet: ActorNotAllowed', 'stock/write-off-vet: ActorNotAllowed']);
  // проверки команд, которых страница не показала, — нет: набор тот же, что у check (чтения и запросы — не действия)
  const commands = evidence.checks.filter(c => c.command).flatMap(c => [...c.passed.map(s => `${c.id}|true|${s}`), ...c.refused.map(s => `${c.id}|false|${s}`)]);
  assert.deepEqual(commands.filter(k => !seen.has(k)), []);
});

test('трасса: место отказа, вложенная команда и откат; значений и id в ней нет', () => {
  const { play } = project('../../../examples/vetclinic');
  const brief = (id: string) => play.run(pick(play, id)).trace.map(x => `${' '.repeat(x.depth)}${x.kind} ${x.at}${x.ok === false ? ` ✕${x.error ?? ''}` : ''}`);
  assert.deepEqual(brief('inv/pay-zero'), ['command Invoice.Pay ✕AmountInvalid', ' status Invoice.Issued', ' guard Invoice.Pay.@guard.amount.AmountInvalid ✕AmountInvalid', 'rollback Invoice.Pay']);
  assert.deepEqual(brief('visit/complete').slice(5), [' command Appointment.CompleteVisit', '  status Appointment.CheckedIn', '  branch Appointment.CompleteVisit.@branch.else', '  write Appointment',
    ' event VisitCompleted', ' event InvoiceIssued', ' create Invoice', ' write Visit', 'commit Visit.Complete']);
  const secret = 'секрет-9f3', item = play.items.find(i => i.command === 'Owner.UpdateContacts' && !('error' in i.sc.then))!, r = play.run(item, { args: { name: secret } });
  assert.equal(r.outcome.kind, 'done');
  assert.ok(JSON.stringify(r.changes).includes(secret));
  assert.ok(!JSON.stringify(r.trace).includes(secret));
});

test('play: правки входа, роли, участника и записей; исходное действие не меняется', () => {
  const { play } = project('../../../examples/vetclinic');
  const item = play.items.find(i => i.command === 'Invoice.Pay' && !i.step && i.sc.when.args.amount === 100000 && !('error' in i.sc.then))!;
  const before = JSON.stringify([item.sc, item.prefix]), base = play.run(item);
  assert.equal(base.outcome.kind, 'done');
  const over = play.run(item, { args: { amount: '99999999' } });
  assert.deepEqual([over.outcome.kind, over.outcome.code, over.edited, over.changes, over.events, over.branches], ['refused', 'Overpayment', true, [], [], []]);
  assert.deepEqual(over.checks.map(c => c.ok), [...over.checks.slice(1).map(() => true), false]);
  assert.match(over.checks.at(-1)!.address, /Overpayment$/);
  assert.match(over.shown['args.amount'], /999.999,99/);
  assert.equal(play.run(item, { actor: 'Owner' }).outcome.code, 'ActorNotAllowed');
  assert.equal(play.run(item, { as: '424242' }).outcome.code, 'NotClinicStaff');
  const invoice = play.describe(item).records.find(r => r.type === 'Invoice')!;
  assert.equal(invoice.fields.some(f => f.key === 'id'), false);
  const total = { type: 'Invoice', id: invoice.id, field: 'total', value: '100000' };
  const broken = play.run(item, { given: [total] }).outcome;   // сумма не равна сумме строк: такого счёта не бывает
  assert.deepEqual([broken.kind, /inv-total/.test(broken.text)], ['invalid', true]);
  const small = play.run(item, { given: [total, { ...total, field: 'lines', value: '[{"serviceCode":"exam","title":"Осмотр","price":100000}]' }] });
  assert.equal(small.outcome.kind, 'done');
  assert.notEqual(small.branches[0].to, base.branches[0].to);   // сумма покрыла счёт — другая ветка
  assert.equal(play.run(item, { given: [{ type: 'Invoice', id: invoice.id, field: 'status', value: 'Paid' }] }).outcome.code, 'AlreadyPaid');
  for (const [e, m] of [[{ args: { amount: '1.5' } }, /целое число копеек/], [{ args: { amount: '9223372036854775808' } }, /int64/], [{ args: { method: 'Gold' } }, /нет значения «Gold»/],
    [{ args: { constructor: '1' } }, /нет параметра/], [{ at: 'завтра' }, /момент с поясом/], [{ given: [{ type: 'Invoice', id: invoice.id, field: 'id', value: '1' }] }, /нет поля/],
    [{ given: [{ type: 'constructor', id: '1', field: 'x', value: '1' }] }, /нет поля/]] as const)
    assert.throws(() => play.run(item, e as any), x => x instanceof EditError && m.test(x.message), JSON.stringify(e));
  assert.equal(JSON.stringify([item.sc, item.prefix]), before);
  assert.deepEqual(play.run(item), base);
});

test('play: число с дробной частью — как значение, а не хранимое целое', () => {
  const { play } = project('../../lab'), item = pick(play, 'lot/ship-too-light');
  const f = play.describe(item).params.find(p => p.value?.includes('.'))!;
  const at = (v: string) => play.run(item, { args: { [f.key]: v } }).shown[`args.${f.key}`];
  assert.equal(at('60'), at('60,0'));
  assert.match(at('60'), /^60,0+$/);
  assert.throws(() => at('1.123456789'), /знаков после запятой больше/);
});

test('play: каждая правка — как тот же сценарий в check', () => {
  const { ir, files, play } = project('../../../examples/vetclinic');
  const file = files.find(f => f.scenarios.some(s => s.when?.command === 'Pay'))!, i = file.scenarios.findIndex(s => s.when?.command === 'Pay' && !('error' in s.then));
  const id = file.scenarios[i].id;
  let compared = 0;
  for (const amount of [0, 1, 129999, 130000, 230000, 230001, 240000, 240001, 10 ** 9]) for (const method of ['Card', 'Insurance']) {
    const r = play.run(pick(play, id), { args: { amount: String(amount), method } });
    const copy = structuredClone(file), sc = copy.scenarios[i] as any;
    sc.when.args = { ...sc.when.args, amount, method };
    // ожидание — итог страницы: check проходит, только если он совпал
    sc.then = r.outcome.kind === 'refused' ? { error: r.outcome.code } : { states: {}, created: [], events: r.events.map(e => ({ name: e.name, data: {} })) };
    const e = scenarioEvidence(ir, [{ ...copy, scenarios: [sc], points: [copy.points[i]], flows: [] }]);
    const act = e.acts[0];
    if (act) { assert.equal(act.error, r.outcome.code, `${amount} ${method}`); compared++; }
    else assert.fail(`${amount} ${method}: check не подтвердил итог ${r.outcome.text}`);
  }
  assert.equal(compared, 18);
});

test('play: сервер — только этот компьютер, форма запроса, без записи в проект', async t => {
  const { play } = project('../../../examples/vetclinic');
  const { server, url } = await serve(play, 'проба');
  t.after(() => server.close());
  assert.equal((server.address() as any).address, '127.0.0.1');
  const port = Number(new URL(url).port);
  const ask = (path: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) => new Promise<{ code: number; text: string; headers: any }>((ok, fail) => {
    const r = request({ host: '127.0.0.1', port, path, method: o.method ?? 'GET', headers: o.headers }, res => { let s = ''; res.setEncoding('utf8').on('data', d => s += d).on('end', () => ok({ code: res.statusCode!, text: s, headers: res.headers })); });
    r.on('error', fail).end(o.body);
  });
  const json = { 'Content-Type': 'application/json' }, run = (body: unknown, headers = {}) => ask('/run', { method: 'POST', headers: { ...json, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const page = await ask('/');
  assert.equal(page.code, 200);
  assert.match(page.headers['content-security-policy'], /default-src 'none'/);
  assert.equal(JSON.parse((await ask('/actions')).text).actions.length, play.items.length);
  assert.equal(JSON.parse((await ask('/action?n=0')).text).scenario, play.items[0].scenario);
  assert.deepEqual(JSON.parse((await run({ n: 0, edits: {} })).text), JSON.parse(JSON.stringify(play.run(play.items[0]))));
  assert.equal((await ask('/', { headers: { Host: `evil.example:${port}` } })).code, 403);
  assert.equal((await run({ n: 0 }, { Origin: 'http://evil.example' })).code, 403);
  assert.equal((await ask('/run', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"n":0}' })).code, 415);
  for (const bad of ['{', '1', { n: 1e9 }, { n: 0, edits: { args: { x: 1 } } }, { n: 0, edits: { given: [{}] } }, ' '.repeat(2 << 20)]) assert.equal((await run(bad)).code, 400);
  assert.equal((await ask('/../package.json')).code, 404);
});

test('play: команда печатает адрес, неверные опции и занятый порт — ошибка', async t => {
  const start = (args: string[]) => spawn(process.execPath, [at('./play.ts'), '--no-open', ...args], { cwd: at('../../../examples/vetclinic') });
  const first = start([]);
  t.after(() => { first.kill(); });
  const port = await new Promise<string>((ok, fail) => { let s = ''; first.stdout.setEncoding('utf8').on('data', d => { const m = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(s += d); if (m) ok(m[1]); }); first.on('exit', () => fail(new Error(s))); });
  const failed = (args: string[]) => new Promise<{ code: number | null; text: string }>(ok => { const p = start(args); let s = ''; p.stdout.setEncoding('utf8').on('data', d => s += d); p.stderr.setEncoding('utf8').on('data', d => s += d); p.on('close', code => ok({ code, text: s })); });
  const [busy, option, wrong] = await Promise.all([failed(['--port', port]), failed(['--что']), failed(['--port', '70000'])]);
  assert.deepEqual([busy.code, option.code, wrong.code], [1, 1, 1]);
  assert.match(busy.text, /порт \d+ занят/); assert.match(option.text, /play \[--port N\]/); assert.match(wrong.text, /от 0 до 65535/);
  assert.match(readFileSync(at('../bin/specscript.ts'), 'utf8'), /case 'play'/);
});
