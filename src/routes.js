// specscript routes [<каталог проекта | asyncapi.json> …] [--json] — маршруты событий между сервисами (event-routes.ts).
// Текущий проект — первый; без аргументов — его собственные темы: событие и приём одного сервиса.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { reportFor } from './diagnostics.js';
import { eventRoutes, routesText,               } from './event-routes.js';
import { checkHandlers } from './handlers.js';
import { parseIR } from './lib.js';
import { loadProfile } from './rel.js';

const report = reportFor('routes', process.argv.includes('--json')), args = process.argv.slice(2).filter(a => a !== '--json');
function contract(path        )                       {
  const dir = existsSync(path) && statSync(path).isDirectory(), file = dir ? join(path, loadProfile(join(path, 'profile.yaml')).project?.goDir ?? 'go', 'kafka/zz_asyncapi.json') : path;
  const bad = (text        ) => { report.error(text, 'cli', 'cli.option'); return undefined; };
  if (!existsSync(file)) return bad(dir ? `${path}: нет контракта событий ${file} — нужен events.broker: kafka и npm run gen` : `нет файла ${path}`);
  let doc     ;
  try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return bad(`${file}: ${(e         ).message}`); }
  if (typeof doc?.asyncapi !== 'string' || !doc.channels || !doc.operations) return bad(`${file}: не контракт AsyncAPI 3 с channels и operations`);
  let handlers                      ;
  if (dir) try {
    const list = loadProfile(join(path, 'profile.yaml')).handlers, ir = join(path, 'out/model.ir.json');
    if (list?.length) {
      if (!existsSync(ir)) return bad(`${path}: нет ${ir} — нужен npm run gen`);
      handlers = checkHandlers(parseIR(readFileSync(ir, 'utf8'), ir), list, path).filter(h => !h.on.includes('.'));
    }
  } catch (e) { return bad(`${path}: ${(e         ).message}`); }
  return { ...(handlers?.length ? { handlers } : {}), service: String(doc.info?.title ?? path).replace(/ events$/, ''), doc };
}
let result;
if (args.some(a => a.startsWith('-'))) report.error(`неизвестный аргумент: ${args.find(a => a.startsWith('-'))} (specscript routes [<каталог проекта | asyncapi.json> …] [--json])`, 'cli', 'cli.option');
else {
  const list = ['.', ...args].map(contract), twin = list.find((c, i) => c && list.findIndex(x => x?.service === c.service) < i);
  if (twin) report.error(`два сервиса с именем ${twin.service}: один и тот же контракт или одинаковый events.source`, 'cli', 'cli.option');
  else if (list.every(c => c !== undefined)) {
    result = eventRoutes(list              );
    for (const line of routesText(result)) report.log(line);
    for (const r of result.routes) if (r.status === 'mismatch') report.add({ code: 'routes.mismatch', source: 'model', severity: 'error', message: `${r.from.service}: ${r.from.event} → ${r.to.service}: ${r.to.command} — ${r.problems.join('; ')}` });
  }
}
report.finish({ result });
