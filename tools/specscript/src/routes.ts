// specscript routes [<каталог проекта | asyncapi.json> …] [--was <прежний asyncapi.json>]… [--json] — маршруты событий между
// сервисами (event-routes.ts); с прежними контрактами — и порядок обновления (event-upgrade.ts).
// Текущий проект — первый; без аргументов — его собственные темы: событие и приём одного сервиса.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { reportFor } from './diagnostics.ts';
import { processesOf, stepOf, subscriptions } from './event-process.ts';
import { eventRoutes, prepare, routesText, uncheckedText, type Contract, type Prepared } from './event-routes.ts';
import type { Unread } from './asyncapi.ts';
import { upgrades, upgradesText } from './event-upgrade.ts';
import { checkHandlers } from './handlers.ts';
import { parseIR } from './lib.ts';
import { buildRel, loadProfile } from './rel.ts';

const report = reportFor('routes', process.argv.includes('--json')), all = process.argv.slice(2).filter(a => a !== '--json');
const old = all.flatMap((a, i) => (a === '--was' ? [all[i + 1]] : [])), args = all.filter((a, i) => a !== '--was' && all[i - 1] !== '--was');
const bad = (text: string) => { report.error(text, 'cli', 'cli.option'); return undefined; };
function read(file: string): any {
  if (!existsSync(file)) return bad(`нет файла ${file}`);
  let doc: any;
  try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return bad(`${file}: ${(e as Error).message}`); }
  const map = (x: unknown) => typeof x === 'object' && x !== null && !Array.isArray(x);
  if (typeof doc?.asyncapi === 'string' && !/^3\.\d+\.\d+(-[\w.]+)?$/.test(doc.asyncapi)) return bad(`${file}: AsyncAPI ${doc.asyncapi} не читается — нужна версия 3`);
  return typeof doc?.asyncapi !== 'string' || !map(doc.channels) || !map(doc.operations) ? bad(`${file}: не контракт AsyncAPI 3 с channels и operations`) : doc;
}
const nameOf = (doc: any, path: string) => String(doc.info?.title ?? path).replace(/ events$/, '');
// проект — каталог: кроме контракта, известны модель, профиль и код. Без брокера контракта нет: остаётся процесс внутри сервиса
function project(path: string): Contract | undefined {
  const profile = loadProfile(join(path, 'profile.yaml')), go = profile.project?.goDir ?? 'go', file = join(path, go, 'kafka/zz_asyncapi.json'), model = join(path, 'out/model.ir.json');
  if (!existsSync(file) && (profile.events?.broker || !existsSync(model))) return bad(`${path}: нет контракта событий ${file} — нужен npm run gen`);
  const doc = existsSync(file) ? read(file) : { channels: {}, operations: {} };
  if (!doc) return undefined;
  const service = nameOf(doc, profile.events?.source ?? profile.project?.name ?? path);
  if (!existsSync(model)) return profile.handlers?.length ? bad(`${path}: нет ${model} — нужен npm run gen`) : { service, doc, file };
  const ir = parseIR(readFileSync(model, 'utf8'), model), handlers = checkHandlers(ir, profile.handlers, path).filter(h => !h.on.includes('.'));
  const tables = profile.storage?.kind === 'postgres' ? Object.fromEntries(buildRel(ir, profile).tables.filter(t => t.role === 'root').map(t => [t.aggregate, t.name])) : {};
  const found = subscriptions(ir, join(path, go, 'impl')).map(s => ({ ...s, file: join(go, 'impl', s.file) }));
  return { service, doc, file, ...(handlers.length ? { handlers } : {}), processes: processesOf(service, ir, handlers, found, tables), step: op => stepOf(ir, op, tables) };
}
function contract(path: string): Contract | undefined {
  if (!existsSync(path) || !statSync(path).isDirectory()) { const doc = read(path); return doc && { service: nameOf(doc, path), doc, file: path }; }
  try { return project(path); } catch (e) { return bad(`${path}: ${(e as Error).message}`); }
}
let result: (ReturnType<typeof eventRoutes> & { upgrades?: ReturnType<typeof upgrades>; wasUnchecked?: Unread[] }) | undefined;
if (args.some(a => a.startsWith('-'))) report.error(`неизвестный аргумент: ${args.find(a => a.startsWith('-'))} (specscript routes [<каталог проекта | asyncapi.json> …] [--was <прежний asyncapi.json>]… [--json])`, 'cli', 'cli.option');
else if (old.some(f => f === undefined || f.startsWith('-'))) report.error('--was: нужен файл прежнего контракта', 'cli', 'cli.option');
else {
  const list = ['.', ...args].map(contract), twin = list.find((c, i) => c && list.findIndex(x => x?.service === c.service) < i);
  if (twin) report.error(`два сервиса с именем ${twin.service}: один и тот же контракт или одинаковый events.source`, 'cli', 'cli.option');
  else if (list.every(c => c !== undefined)) {
    const now = (list as Contract[]).map(prepare);
    result = eventRoutes(now);
    for (const line of routesText(result)) report.log(line);
    const was = old.map(f => { const doc = read(f); return doc && prepare({ service: nameOf(doc, f), doc, file: f }); }) as (Prepared | undefined)[];
    for (const [i, w] of was.entries()) if (w && was.findIndex(x => x?.service === w.service) < i) bad(`--was ${w.file}: прежний контракт ${w.service} уже задан — ${was.find(x => x?.service === w.service)!.file}`);
    for (const w of was) if (w && !list.some(c => c!.service === w.service)) bad(`--was ${w.file}: сервиса ${w.service} нет среди сверяемых (${result.services.join(', ')})`);
    if (was.length && was.every((w, i) => w && list.some(c => c!.service === w.service) && was.findIndex(x => x?.service === w.service) === i)) {
      const u = upgrades(now, was as Prepared[]), torn = (was as Prepared[]).flatMap(w => w.operations.flatMap(o => o.unread));
      for (const line of upgradesText(u)) report.log(line);
      result = { ...result, upgrades: u, wasUnchecked: torn };
      // связь прежней версии могла пропасть вместе с непрочитанной операцией: сказано и тогда, когда список связей пуст
      if (torn.length) report.log('\nПрежние контракты прочитаны не целиком:');
      for (const x of torn) report.add({ code: 'routes.was-unchecked', source: 'model', severity: 'warning', message: `${x.file}: ${uncheckedText(x)}`, ...(x.file ? { location: { file: x.file } } : {}) }, `  ${x.file}: ${uncheckedText(x)}`);
    }
    for (const u of result.unchecked) report.add({ code: 'routes.unchecked', source: 'model', severity: 'error', message: uncheckedText(u), ...(u.file ? { location: { file: u.file } } : {}) });
    for (const r of result.routes) if (r.status === 'mismatch') report.add({ code: 'routes.mismatch', source: 'model', severity: 'error', message: `${r.from.service}: ${r.from.event} → ${r.to.service}: ${r.to.command} — ${r.problems.join('; ')}` });
  }
}
report.finish({ result });
