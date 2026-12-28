// specscript routes [<каталог проекта | asyncapi.json> …] [--was <прежний asyncapi.json>]… [--json] — маршруты событий между
// сервисами (event-routes.ts); с прежними контрактами — и порядок обновления (event-upgrade.ts).
// Текущий проект — первый; без аргументов — его собственные темы: событие и приём одного сервиса.
import { existsSync, statSync } from 'node:fs';
import { reportFor } from './diagnostics.js';
import { eventRoutes, prepare, routesText, uncheckedText,                              } from './event-routes.js';
                                            
import { upgrades, upgradesText } from './event-upgrade.js';
import { nameOf, projectContract, readContract } from './project-contract.js';

const report = reportFor('routes', process.argv.includes('--json')), all = process.argv.slice(2).filter(a => a !== '--json');
const old = all.flatMap((a, i) => (a === '--was' ? [all[i + 1]] : [])), args = all.filter((a, i) => a !== '--was' && all[i - 1] !== '--was');
const bad = (text        ) => { report.error(text, 'cli', 'cli.option'); return undefined; };
function read(file        )      {
  try { return readContract(file); } catch (e) { return bad((e         ).message); }
}
function contract(path        )                       {
  if (!existsSync(path) || !statSync(path).isDirectory()) { const doc = read(path); return doc && { service: nameOf(doc, path), doc, file: path }; }
  try { return projectContract(path); } catch (e) { return bad((e         ).message); }
}
let result                                                                                                                    ;
if (args.some(a => a.startsWith('-'))) report.error(`неизвестный аргумент: ${args.find(a => a.startsWith('-'))} (specscript routes [<каталог проекта | asyncapi.json> …] [--was <прежний asyncapi.json>]… [--json])`, 'cli', 'cli.option');
else if (old.some(f => f === undefined || f.startsWith('-'))) report.error('--was: нужен файл прежнего контракта', 'cli', 'cli.option');
else {
  const list = ['.', ...args].map(contract), twin = list.find((c, i) => c && list.findIndex(x => x?.service === c.service) < i);
  if (twin) report.error(`два сервиса с именем ${twin.service}: один и тот же контракт или одинаковый events.source`, 'cli', 'cli.option');
  else if (list.every(c => c !== undefined)) {
    const now = (list              ).map(prepare);
    result = eventRoutes(now);
    for (const line of routesText(result)) report.log(line);
    const was = old.map(f => { const doc = read(f); return doc && prepare({ service: nameOf(doc, f), doc, file: f }); })                            ;
    for (const [i, w] of was.entries()) if (w && was.findIndex(x => x?.service === w.service) < i) bad(`--was ${w.file}: прежний контракт ${w.service} уже задан — ${was.find(x => x?.service === w.service) .file}`);
    for (const w of was) if (w && !list.some(c => c .service === w.service)) bad(`--was ${w.file}: сервиса ${w.service} нет среди сверяемых (${result.services.join(', ')})`);
    if (was.length && was.every((w, i) => w && list.some(c => c .service === w.service) && was.findIndex(x => x?.service === w.service) === i)) {
      const u = upgrades(now, was              ), torn = (was              ).flatMap(w => w.operations.flatMap(o => o.unread));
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
