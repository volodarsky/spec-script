// Обмен с другими сервисами на странице процессов (render --services, D3 плана 1.82): получатели — из контрактов отчёта e2e --services, доставка — из
// его прогона. Возможное и увиденное не смешиваются: «сойдётся по контрактам» — не «доставлено», а нет наблюдения — так и сказано.
// В книгу идут имена, стадии и сценарии; id записей, данные сообщений и журналы сервисов — нет.
import { walk,                               } from '../services-trace.js';
import { mdText } from './markdown.js';

                                                  
                                                                                                                            
                                                                                                                                               
                                                                                                                                     
                                                                                                                            

const object = (x     )                           => !!x && typeof x === 'object' && !Array.isArray(x), text = (x     ) => typeof x === 'string';
const pathOk = (e     )          => object(e) && [e.service, e.event, e.version, e.stage].every(text) && Array.isArray(e.deliveries)
  && e.deliveries.every((d     ) => object(d) && [d.service, d.command, d.version, d.stage].every(text) && Array.isArray(d.events) && d.events.every(pathOk));
/** Почему это не отчёт e2e --services; undefined — отчёт. Принимается и файл из --report-dir, и вывод --json. */
export function exchangeProblem(x     )                     {
  if (!object(x) || x.schemaVersion !== 1 || !Array.isArray(x.services) || !Array.isArray(x.routes)) return 'это не отчёт e2e --services';
  if (!x.services.every((s     ) => object(s) && text(s.name) && object(s.now) && text(s.now.source)) || !x.routes.every((r     ) => object(r) && [r.from, r.event, r.to, r.command, r.topic, r.status].every(text) && Array.isArray(r.problems) && r.problems.every(text))) return 'отчёт повреждён';
  if (!x.run || !Array.isArray(x.scenarios)) return 'в отчёте нет прогона (снят с --list или остановлен до запуска)';
  if (![x.run.id, x.run.startedAt].every(text) || !x.scenarios.every((s     ) => object(s) && [s.id, s.status].every(text) && Array.isArray(s.events) && s.events.every(pathOk))) return 'отчёт повреждён';
  if (x.services.some((s     ) => !text(s.contract) || !text(s.now.model))) return 'отчёт снят до 1.88.0: в нём не сказано, с какой модели; повторите прогон';
}

/** Чей это отчёт: сервис с нашей моделью. stale — модель с тех пор другая или такого сервиса в отчёте нет. */
export function mine(x                , me                                   )                                                                                  {
  for (const s of x.services) for (const v of ['now', 'next']         ) if (s[v]?.model === me.model && s[v] .source === me.source) return { name: s.name, contract: s.contract , version: v };
  const same = x.services.find(s => s.now.source === me.source || s.next?.source === me.source);
  return { stale: same ? `сервис ${same.name} прогнан с другой моделью или профилем` : `сервиса с отправителем ${me.source} в отчёте нет (есть: ${x.services.map(s => s.name).join(', ')})` };
}

const STAGE = { done: 'доставлено, команда выполнена', repeat: 'повтор узнан, команда не выполнялась', refused: 'отказ', broker: 'в теме, получателем не обработано', outbox: 'записано, в тему не отправлено' };
                                                                                                         
const code = (s        ) => '`' + s.replaceAll('`', '') + '`', names = (xs          ) => [...new Set(xs)].map(code).join(', ');
/** Наблюдения одной связи: по строке на стадию; отказ — кодом, если это код, а не текст. */
function seenText(list        , failed             )           {
  const by = new Map                ();
  for (const s of list) { const k = `${STAGE[s.stage] ?? 'неизвестная стадия'}${s.stage === 'refused' && /^[A-Z]\w*$/.test(s.error ?? '') ? ` ${code(s.error )}` : ''}${s.runs > 1 ? `; **выполнена не один раз — до ${s.runs}**` : ''}${s.next ? '; другая сторона — следующая версия' : ''}`; by.set(k, [...by.get(k) ?? [], s]); }
  return [...by].map(([k, xs]) => `в прогоне: ${k} — ${[...new Set(xs.map(x => x.scenario))].map(id => `${code(id)}${failed.has(id) ? ' (сценарий не прошёл)' : ''}`).join(', ')}`);
}
export function exchangeView(x                , me                                                             )               {
  const contracts = new Map(x.services.map(s => [s.contract , s.name])), failed = new Set(x.scenarios .filter(s => s.status !== 'passed').map(s => s.id));
  const all = x.scenarios .flatMap(s => walk(s.events).map(w => ({ ...w, scenario: s.id })));
  const line = (r      ) => (r.status === 'ok' ? 'по контрактам сходится' : r.status === 'mismatch' ? `**по контрактам не сходится**: ${r.problems.map(mdText).join('; ')}` : 'контракты не сверены');
  const observed = (match                                        , side                                               )         => all.flatMap(w => (w.delivery && match(w.event, w.delivery)
    ? [{ stage: w.delivery.stage, runs: w.delivery.runs, ...(w.delivery.error ? { error: w.delivery.error } : {}), next: side(w.event, w.delivery) === 'next', scenario: w.scenario }] : []));
  // связь по контрактам — у исходных версий; у следующей версии наша сторона в отчёте не сверялась
  const links = me.version === 'now' ? x.routes.filter(r => r.status !== 'skipped') : [];
  const block = (title        , r                  , seen        ) => `- ${title}\n${[...(r ? [line(r)] : ['связь по контрактам в отчёте — для другой версии']), ...(seen.length ? seenText(seen, failed) : ['в прогоне не наблюдалось'])].map(s => `  - ${s}`).join('\n')}`;
  return {
    head: `Получатели и отправители в других сервисах — из отчёта ${code('e2e --services')}: прогон ${code(x.run .id)} от ${mdText(x.run .startedAt.slice(0, 16).replace('T', ' '))} UTC${x.run .interrupted ? ', **прерван**' : ''}; сервисы: ${names(x.services.map(s => s.name))}. «По контрактам» — возможное, «в прогоне» — увиденное.`,
    receivers: event => {
      const mineOnly = (e           ) => e.service === me.name && e.version === me.version && e.event === event, out           = [], done = new Set        ();
      const add = (service        , command        , r       ) => { const k = `${service} ${command}`; if (done.has(k)) return; done.add(k);
        out.push(block(`**Получатель** ${code(service)} — команда ${code(command)}`, r, observed((e, d) => mineOnly(e) && d.service === service && d.command === command, (_, d) => d.version))); };
      for (const r of links) if (r.from === me.contract && r.event === event) add(contracts.get(r.to) ?? r.to, r.command, r);
      for (const w of all) if (w.delivery && mineOnly(w.event)) add(w.delivery.service, w.delivery.command);
      const lost = all.filter(w => !w.delivery && mineOnly(w.event) && w.event.stage === 'outbox');
      if (lost.length) out.push(`- ${seenText(lost.map(w => ({ stage: 'outbox', runs: 0, next: false, scenario: w.scenario })), failed)[0]}`);
      return out.length ? out : ['- **Получателей среди сервисов отчёта нет**'];
    },
    senders: command => {
      const out           = [], done = new Set        (), mineOnly = (d          ) => d.service === me.name && d.version === me.version && d.command === command;
      const add = (service        , event        , r       ) => { const k = `${service} ${event}`; if (done.has(k)) return; done.add(k);
        out.push(block(`**Отправитель** ${code(service)} — событие ${code(event)}`, r, observed((e, d) => mineOnly(d) && e.service === service && e.event === event, e => e.version))); };
      for (const r of links) if (r.to === me.contract && r.command === command) add(contracts.get(r.from) ?? r.from, r.event, r);
      for (const w of all) if (w.delivery && mineOnly(w.delivery)) add(w.event.service, w.event.event);
      return out;
    },
  };
}
