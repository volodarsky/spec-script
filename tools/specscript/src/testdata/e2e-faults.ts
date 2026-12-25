// Сетевой прогон через прокси с внесёнными поломками (src/e2e.test.ts): каждая — своя неисправность между прогоном и сервером.
// Запуск из корня проекта: node e2e-faults.ts out/model.ir.json ; печатает JSON: поломка → итог сценария.
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { reportFor } from '../diagnostics.ts';
import { loadScenarioSet } from '../check.ts';
import { loadIR, resolveScenarioIds } from '../lib.ts';
import { planE2E } from '../e2e-plan.ts';
import { stepScenarios } from '../emit-go-tests.ts';
import { startEnv, newRunId } from '../e2e-env.ts';
import { runner } from '../e2e-run.ts';

const ir = loadIR(process.argv[2]);
const files = loadScenarioSet(reportFor('e2e', true), [], ir);
for (const f of files) resolveScenarioIds(ir, f);
const pick = (id: string) => planE2E(ir, files, stepScenarios).find(x => x.id === id)!;
const xs = [pick('inv/pay-part'), pick('inv/pay-zero'), pick('inv/pay-flow')];
let close: () => Promise<unknown> = async () => undefined;
const env = await startEnv(newRunId(), xs, () => {}, c => { close = c; });
const run = runner(ir, env).run, direct = env.base;

type Got = { status: number; headers: IncomingMessage['headers']; body: string };
const forward = (req: IncomingMessage, body: string) => new Promise<Got>((ok, no) => {
  const headers = { ...req.headers, host: new URL(direct).host, 'content-length': String(Buffer.byteLength(body)) };
  const r = request(direct + req.url, { method: req.method, headers }, res => { let b = ''; res.setEncoding('utf8').on('data', d => { b += d; }).on('end', () => ok({ status: res.statusCode!, headers: res.headers, body: b })); });
  r.on('error', no); r.end(body);
});
type Fault = (req: IncomingMessage, res: ServerResponse, body: string, pass: (g: Got) => void) => Promise<void>;
const isPay = (req: IncomingMessage) => req.method === 'POST';
const faults: Record<string, [string, Fault]> = {
  // без поломки: сам прокси ничего не портит
  none: ['inv/pay-part', async (q, _, b, pass) => pass(await forward(q, b))],
  // сервер записал верно, но показал неверный остаток
  response: ['inv/pay-part', async (q, _, b, pass) => { const g = await forward(q, b); pass(isPay(q) ? { ...g, body: g.body.replace('"remaining":130000', '"remaining":1') } : g); }],
  // ответ верный, а запись потеряна
  lost: ['inv/pay-part', async (q, _, b, pass) => pass(isPay(q) ? { status: 200, headers: { 'content-type': 'application/json' },
    body: '{"status":"PartiallyPaid","paid":100000,"remaining":130000}' } : await forward(q, b))],
  // лишнее событие: команда выполнена дважды
  twice: ['inv/pay-part', async (q, _, b, pass) => { const g = await forward(q, b); if (isPay(q)) await forward(q, b); pass(g); }],
  // отказ, который успел изменить данные
  leak: ['inv/pay-zero', async (q, _, b, pass) => { if (isPay(q)) await forward(q, '{"method":"Card","amount":1}'); pass(await forward(q, b)); }],
  // соединение оборвалось после выполнения команды
  drop: ['inv/pay-part', async (q, res, b) => { await forward(q, b); res.destroy(); }],
  // первый шаг не прошёл — остальные не выполняются
  flow: ['inv/pay-flow', async (q, _, b, pass) => { const g = await forward(q, b); pass({ ...g, status: 500 }); }],
};
const out: Record<string, unknown> = {};
try {
  for (const [name, [id, fault]] of Object.entries(faults)) {
    const proxy = createServer((req, res) => {
      let b = ''; req.setEncoding('utf8').on('data', d => { b += d; }).on('end', () => {
        void fault(req, res, b, g => { const { 'content-length': _, ...headers } = g.headers; res.writeHead(g.status, headers); res.end(g.body); });
      });
    });
    await new Promise<void>(r => proxy.listen(0, '127.0.0.1', r));
    env.base = `http://127.0.0.1:${(proxy.address() as { port: number }).port}`;
    out[name] = await run(xs.find(x => x.id === id)!, xs.findIndex(x => x.id === id));
    proxy.closeAllConnections(); proxy.close();
  }
  // порт последнего прокси уже закрыт: соединения не будет
  out.refused = await run(xs[0], 0);
} finally { out.cleanup = await close(); }
console.log(JSON.stringify(out, (_, v) => typeof v === 'bigint' ? String(v) : v));
