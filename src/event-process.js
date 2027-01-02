// Процесс через события внутри сервиса (specscript routes, M4 плана 1.49): какая команда записывает событие, какой код проекта
// его берёт и какие команды он выполняет. Команды, статусы и записи — из модели; что делает код — со слов профиля (handlers).
// Это статическая связь. Подписка, которая есть в go/impl, но не записана в handlers, названа отдельно.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commandEffects, eventSources } from './effects.js';
import { checkHandlers, handlerCalls, refusedAfterUnclear,                             } from './handlers.js';
import { transitionSources,         } from './lib.js';
import { goPath,              } from './rel.js';

/** Шаг процесса: команда модели, её переход, записи, которые она меняет вместе с вызванными, события и места в книге. */
                                                                                                                          
                                                                         
                                                                                                                                                                                                                                                   

/** tables — таблица агрегата в out/schema.md; нет (память) — ссылки на неё нет. */
export function stepOf(ir    , op        , tables                         = {})       {
  const effects = commandEffects(ir, op), [type, command] = op.split('.'), own = effects.filter(e => !e.path.length);
  const records = [...new Set([type, ...effects.flatMap(e => (e.kind === 'create' ? [e.aggregate] : e.kind === 'call' ? [e.target.split('.')[0]] : []))])];
  const from = transitionSources(ir.aggregates[type].commands[command]), to = [...new Set(own.flatMap(e => (e.kind === 'transition' ? (e.to ? [e.to] : e.from) : [])))];
  return { command: op, from, to, records, events: [...new Set(effects.flatMap(e => (e.kind === 'event' ? [e.event] : [])))],
    book: [`out/model.md#${command.toLowerCase()}`, ...(ir.aggregates[type].stateField ? [`out/model.md#${type.toLowerCase()}-states`] : []), ...records.filter(r => tables[r]).map(r => `out/schema.md#t-${tables[r]}`)] };
}

/** Файлы Go проекта без тестов и сгенерированного. */
const goFiles = (dir        ) => (existsSync(dir) ? readdirSync(dir, { recursive: true })             : []).filter(f => f.endsWith('.go') && !f.endsWith('_test.go') && !/(^|[\\/])zz_/.test(f)).sort();

/** Подписки в коде проекта: поле domain.Subscribers названо именем события. Тесты и сгенерированное не в счёт. */
export function subscriptions(ir    , impl        )                 {
  const out                 = [], names = Object.keys(ir.events ?? {});
  if (!names.length) return out;
  const re = new RegExp(`(?:\\.(${names.join('|')})\\s*=\\s*|\\b(${names.join('|')})\\s*:\\s*)(?:append\\(|\\[\\]func\\b)`);
  for (const f of goFiles(impl))
    readFileSync(join(impl, f), 'utf8').split('\n').forEach((text, i) => {
      const m = /^\s*\/\//.test(text) ? null : re.exec(text);
      if (m) out.push({ event: m[1] ?? m[2], file: f, line: i + 1 });
    });
  return out;
}

/** Обработчики событий, до которых событие не доходит: подписки нет во всём коде проекта, а выборки представлением — в файле обработчика. */
export function unreached(ir    , handlers           , root        , go        )                                          {
  const list = handlers.filter(h => !h.on.includes('.') && !h.by), found = list.some(h => !h.view) ? new Set(subscriptions(ir, join(root, go)).map(s => s.event)) : new Set        ();
  return list.flatMap(h => {
    if (h.view) return new RegExp(`\\.${h.view}\\(`).test(readFileSync(join(root, h.file), 'utf8')) ? [] : [{ handler: h, message: `handlers: ${h.on} — ${h.file} не вызывает представление ${h.view}, которым выбирает записи` }];
    return found.has(h.on) ? [] : [{ handler: h, message: `handlers: ${h.on} — ${h.file}: подписки на событие в коде нет (domain.Subscribers). Код узнаёт о событии иначе — укажите view или by` }];
  });
}

export function processesOf(service        , ir    , handlers           , found                , tables                         )            {
  // событие пишет сама команда, а не та, что её вызвала: иначе источник назван несколько раз
  const sources = eventSources(ir);
  return Object.keys(ir.events ?? {}).map(event => ({ service, event, steps: sources.get(event) .map(op => stepOf(ir, op, tables)),
    handlers: handlers.filter(h => h.on === event).map(h => ({ file: h.file, ...(h.changes ? { changes: h.changes } : {}), ...(h.note ? { note: h.note } : {}), ...(h.view ? { view: h.view } : {}), ...(h.by ? { by: h.by } : {}), ...(h.external ? { external: { ...h.external, late: h.external.answer.filter(c => refusedAfterUnclear(ir, h.external , c).length) } } : {}), runs: handlerCalls(h).map(c => stepOf(ir, c, tables)) })),
    code: found.filter(s => s.event === event) }));
}

const move = (s      ) => { const a = s.from.join(', '), b = s.to.join(', '); return a || b ? ` (${a === b ? '' : `${a && `${a} `}→ `}${b})` : ''; };
/** Процессы текущего проекта: обработчики профиля и подписки в go/impl. */
export function projectProcesses(ir    , profile         )            {
  const impl = goPath('impl');
  return processesOf('', ir, checkHandlers(ir, profile.handlers).filter(h => !h.on.includes('.')), subscriptions(ir, impl).map(s => ({ ...s, file: `${impl}/${s.file}` })));
}
export const stepText = (s      ) => `${s.command}${move(s)}`;

/** listed — события, о которых уже сказано в списке тем без получателя: второй раз не называются. */
export function processesText(list           , listed = new Set        ())           {
  const taken = list.filter(p => p.handlers.length), missing = list.filter(p => !p.handlers.length && p.code.length), silent = list.filter(p => !p.handlers.length && !p.code.length && !listed.has(`${p.service}.${p.event}`)), out           = [];
  if (taken.length) out.push('', 'Внутри сервиса (команды — по модели, обработчик — со слов profile.yaml: handlers):');
  for (const p of taken) {
    out.push(`  ${p.service}: ${p.event}`, ...p.steps.map(s => `    записывает ${stepText(s)} — ${s.book[0]}`));
    for (const h of p.handlers) {
      out.push(`    берёт ${h.file}${h.changes ? `; меняет: ${h.changes.join(', ')}` : ''}${h.view ? `; выбирает записи: ${h.view}` : ''}${h.by ? `; узнаёт: ${h.by}` : ''}${h.note ? `; ${h.note}` : ''}`);
      if (h.external) out.push(`      обращается: ${h.external.to}; ответ — ${h.external.answer.join(', ')}; исход неизвестен — ${h.external.unclear}, отправить снова — ${h.external.again}${h.external.repeats ? `; сам повторяет: ${h.external.repeats}` : ''}`);
      if (h.external?.late.length) out.push(`      ⚠ ответ, опоздавший после ${h.external.unclear}, модель не примет: ${h.external.late.join(', ')}`);
      for (const s of h.runs) out.push(`      выполняет ${stepText(s)} — ${s.book[0]}${s.events.length ? `; события: ${s.events.join(', ')}` : ''}`);
    }
  }
  if (missing.length) out.push('', 'Подписка есть в коде, а в handlers её нет:', ...missing.flatMap(p => p.code.map(s => `  ${p.service}: ${p.event} — ${s.file}:${s.line}`)));
  if (silent.length) out.push('', `Внутри сервиса никто не берёт: ${silent.length}`, `  ${silent.map(p => p.event).join(', ')}`);
  return out;
}
