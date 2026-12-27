// Обмен на странице процессов (render --services, D3 плана 1.82): возможное, увиденное и «не наблюдалось» — порознь. node --test src/exchange.test.ts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fingerprint } from './generation.ts';
import { loadIR } from './lib.ts';
import { exchangeProblem, exchangeView, mine } from './reading/exchange.ts';
import { loadProfile } from './rel.ts';

const delivery = (stage: string, more: any = {}) => ({ service: 'shop', consumer: 'payments', command: 'Order.Receive', version: 'now', stage, runs: stage === 'done' ? 1 : 0, forecast: 'ok', events: [], ...more });
const path = (deliveries: any[], more: any = {}) => ({ service: 'billing', version: 'now', event: 'PaymentTaken', aggregate: 'Payment', aggregateId: 'secret-id-1', outbox: '7', topic: 'billing.payment', stage: 'broker', copies: 1, deliveries, ...more });
const link = (more: any = {}) => ({ from: 'Billing API', event: 'PaymentTaken', to: 'Shop API', command: 'Order.Receive', topic: 'billing.payment', status: 'ok', problems: [], ...more });
const doc = (scenarios: any[], more: any = {}): any => ({ schemaVersion: 1, services: [{ name: 'billing', contract: 'Billing API', now: { source: 'billing', model: 'm1' }, next: { source: 'billing', model: 'm2' } }, { name: 'shop', contract: 'Shop API', now: { source: 'shop', model: 's1' } }],
  routes: [link()], run: { id: 'r1', startedAt: '2026-12-27T20:04:32.250Z', interrupted: false }, scenarios, ...more });
const me = { name: 'billing', contract: 'Billing API', version: 'now' as const }, says = (x: any, who: any = me) => exchangeView(x, who).receivers('PaymentTaken').join('\n');

test('стадии не смешиваются: доставлено, повтор, отказ, в теме, не отправлено, не наблюдалось', () => {
  const run = (d: any[], more: any = {}, status = 'passed') => ({ id: 'pay/x', status, events: [path(d, more)] });
  assert.match(says(doc([run([delivery('done')])])), /^- \*\*Получатель\*\* `shop` — команда `Order\.Receive`\n  - по контрактам сходится\n  - в прогоне: доставлено, команда выполнена — `pay\/x`$/);
  assert.match(says(doc([])), /сходится\n  - в прогоне не наблюдалось$/);
  assert.match(says(doc([run([delivery('refused', { error: 'TooMuch' })])])), /отказ `TooMuch` — `pay\/x`/);
  assert.doesNotMatch(says(doc([run([delivery('refused', { error: 'pq: значение 42 клиента' })])])), /42/, 'текст ошибки может нести данные');
  assert.match(says(doc([run([delivery('repeat')])])), /повтор узнан, команда не выполнялась/);
  assert.match(says(doc([run([delivery('broker')], {}, 'failed')])), /в теме, получателем не обработано — `pay\/x` \(сценарий не прошёл\)/);
  assert.match(says(doc([run([], { stage: 'outbox' })])), /записано, в тему не отправлено/);
  assert.match(says(doc([run([delivery('done', { runs: 2 })])])), /выполнена не один раз — до 2/);
  assert.match(says(doc([], { routes: [link({ status: 'mismatch', problems: ['нет поля *x*'] })] })), /\*\*по контрактам не сходится\*\*/);
  assert.match(says(doc([], { routes: [] })), /Получателей среди сервисов отчёта нет/);
  assert.doesNotMatch(says(doc([run([delivery('done')])])), /secret-id/);
});

test('версии: чужая версия нашего сервиса — не наше наблюдение; отправитель виден у получателя', () => {
  const x = doc([{ id: 'a/now', status: 'passed', events: [path([delivery('done', { version: 'next' })])] }, { id: 'a/next', status: 'passed', events: [path([delivery('done')], { version: 'next' })] }]);
  assert.match(says(x), /другая сторона — следующая версия — `a\/now`$/);
  assert.match(says(x, { ...me, version: 'next' }), /связь по контрактам в отчёте — для другой версии\n  - в прогоне: доставлено, команда выполнена — `a\/next`$/);
  const shop = exchangeView(x, { name: 'shop', contract: 'Shop API', version: 'now' });
  assert.match(shop.senders('Order.Receive').join(), /\*\*Отправитель\*\* `billing` — событие `PaymentTaken`[\s\S]*`a\/next`/);
  assert.deepEqual([shop.senders('Order.Open'), mine(x, { model: 'm2', source: 'billing' })], [[], { ...me, version: 'next' }]);
  assert.match((mine(x, { model: 'zz', source: 'billing' }) as any).stale, /billing прогнан с другой моделью/);
  assert.match((mine(x, { model: 'zz', source: 'who' }) as any).stale, /who в отчёте нет/);
});

test('чужой, прежний и повреждённый отчёт — причина', () => {
  assert.equal(exchangeProblem(doc([{ id: 'a', status: 'passed', events: [path([delivery('done')])] }])), undefined);
  const { run, ...listed } = doc([]), old = doc([]); delete old.services[0].contract;
  for (const [x, why] of [[null, /не отчёт/], [{ schemaVersion: 2 }, /не отчёт/], [listed, /нет прогона/], [old, /до 1\.88\.0/], [doc([{ id: 'a', status: 'passed', events: [{}] }]), /повреждён/], [doc([], { routes: [{}] }), /повреждён/]] as const) assert.match(exchangeProblem(x)!, why);
});

test('render --services: книга рядом с отчётом, out/ не тронут; прежний отчёт — без доставок и код 1', () => {
  const LAB = join(import.meta.dirname, '../../lab'), root = mkdtempSync(join(tmpdir(), 'specscript-exchange-')), dir = join(root, 'lab');
  try {
    cpSync(LAB, dir, { recursive: true, filter: p => !/\/node_modules$/.test(p) });
    symlinkSync(join(LAB, 'node_modules'), join(dir, 'node_modules'), 'dir');
    const ir = loadIR(join(LAB, 'out/model.ir.json')), profile = loadProfile(join(LAB, 'profile.yaml')) as any, source = profile.events.source ?? profile.project.name;
    const x = doc([{ id: 'kno/task', status: 'passed', events: [path([delivery('done')], { service: 'kno', event: 'TaskAdded', topic: 'lab.task' })] }], { routes: [] });
    x.services[0] = { name: 'kno', contract: 'Kno', now: { source, model: fingerprint(ir, profile) } };
    const render = (y: any) => { writeFileSync(join(root, 'services.json'), JSON.stringify(y)); const r = spawnSync(process.execPath, [join(LAB, '../specscript/src/render-matrix.ts'), '--services', root], { cwd: dir, encoding: 'utf8' }); return { code: r.status, text: r.stdout + r.stderr, page: existsSync(join(root, 'book/processes.html')) ? readFileSync(join(root, 'book/processes.html'), 'utf8') : '' }; };
    const before = readFileSync(join(dir, 'out/processes.md'), 'utf8'), ok = render(x);
    assert.equal(ok.code, 0, ok.text);
    assert.match(ok.page, /Получатель<\/strong> <code>shop<\/code>[\s\S]*доставлено, команда выполнена — <code>kno\/task/);
    assert.equal(readFileSync(join(dir, 'out/processes.md'), 'utf8'), before);
    x.services[0].now.model = 'other';
    const stale = render(x);
    assert.equal(stale.code, 1);
    assert.match(stale.text, /отчёт обмена прежний: сервис kno прогнан с другой моделью/);
    assert.match(stale.page, /Прогон обмена не показан/);
    assert.doesNotMatch(stale.page, /Получатель<|команда выполнена/);
    assert.equal(render({}).code, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
