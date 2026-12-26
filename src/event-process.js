// Процесс через события внутри сервиса (specscript routes, M4 плана 1.49): какая команда записывает событие, какой код проекта
// его берёт и какие команды он выполняет. Команды, статусы и записи — из модели; что делает код — со слов профиля (handlers).
// Это статическая связь. Подписка, которая есть в go/impl, но не записана в handlers, названа отдельно.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
                                             
import { branchesOf, createsOf, eachesOf, transitionSources,         } from './lib.js';
import { relOrMany } from './cel-go.js';

/** Шаг процесса: команда модели, её переход, записи, которые она меняет вместе с вызванными, события и места в книге. */
                                                                                                                          
                                                                         
                                                                                                                                                                             

/** tables — таблица агрегата в out/schema.md; нет (память) — ссылки на неё нет. */
export function stepOf(ir    , op        , tables                         = {})       {
  const records = new Set        (), events = new Set        (), seen = new Set        ();
  const visit = (name        ) => {
    if (seen.has(name)) return;
    seen.add(name);
    const [type, command] = name.split('.'), agg = ir.aggregates[type], cmd = agg.commands[command];
    records.add(type);
    for (const b of branchesOf(cmd)) {
      for (const e of b.emits                                                  ) events.add(typeof e === 'string' ? e : (e.event ?? e.name) );
      for (const c of createsOf(b)) records.add(c.aggregate);
      for (const i of [...b.invokes, ...eachesOf(b)]) visit(`${relOrMany(agg, cmd, i.relation) .aggregate}.${i.command}`);
    }
  };
  visit(op);
  const [type, command] = op.split('.'), agg = ir.aggregates[type], cmd = agg.commands[command], from = transitionSources(cmd);
  const to = [...new Set(branchesOf(cmd).flatMap(b => (b.to ? [b.to] : from)))];
  return { command: op, from, to, records: [...records], events: [...events],
    book: [`out/model.md#${command.toLowerCase()}`, ...(agg.stateField ? [`out/model.md#${type.toLowerCase()}-states`] : []), ...[...records].filter(r => tables[r]).map(r => `out/schema.md#t-${tables[r]}`)] };
}

/** Подписки в коде проекта: поле domain.Subscribers названо именем события. Тесты и сгенерированное не в счёт. */
export function subscriptions(ir    , impl        )                 {
  const out                 = [], names = Object.keys(ir.events ?? {});
  if (!names.length || !existsSync(impl)) return out;
  const re = new RegExp(`(?:\\.(${names.join('|')})\\s*=\\s*|\\b(${names.join('|')})\\s*:\\s*)(?:append\\(|\\[\\]func\\b)`);
  for (const f of (readdirSync(impl, { recursive: true })            ).filter(f => f.endsWith('.go') && !f.endsWith('_test.go')).sort())
    readFileSync(join(impl, f), 'utf8').split('\n').forEach((text, i) => {
      const m = /^\s*\/\//.test(text) ? null : re.exec(text);
      if (m) out.push({ event: m[1] ?? m[2], file: f, line: i + 1 });
    });
  return out;
}

export function processesOf(service        , ir    , handlers           , found                , tables                         )            {
  const own = Object.entries     (ir.aggregates).flatMap(([type, a]) => Object.keys(a.commands).map(c => `${type}.${c}`));
  // событие пишет сама команда, а не та, что её вызвала: иначе источник назван несколько раз
  const writes = (op        , event        ) => { const [t, c] = op.split('.'); return branchesOf(ir.aggregates[t].commands[c]).some(b => (b.emits         ).some(e => (e.event ?? e.name ?? e) === event)); };
  return Object.keys(ir.events ?? {}).map(event => ({ service, event, steps: own.filter(op => writes(op, event)).map(op => stepOf(ir, op, tables)),
    handlers: handlers.filter(h => h.on === event).map(h => ({ file: h.file, ...(h.changes ? { changes: h.changes } : {}), ...(h.note ? { note: h.note } : {}), runs: (h.calls ?? []).map(c => stepOf(ir, c, tables)) })),
    code: found.filter(s => s.event === event) }));
}

const move = (s      ) => { const a = s.from.join(', '), b = s.to.join(', '); return a || b ? ` (${a === b ? '' : `${a && `${a} `}→ `}${b})` : ''; };
export const stepText = (s      ) => `${s.command}${move(s)}`;

/** listed — события, о которых уже сказано в списке тем без получателя: второй раз не называются. */
export function processesText(list           , listed = new Set        ())           {
  const taken = list.filter(p => p.handlers.length), missing = list.filter(p => !p.handlers.length && p.code.length), silent = list.filter(p => !p.handlers.length && !p.code.length && !listed.has(`${p.service}.${p.event}`)), out           = [];
  if (taken.length) out.push('', 'Внутри сервиса (команды — по модели, обработчик — со слов profile.yaml: handlers):');
  for (const p of taken) {
    out.push(`  ${p.service}: ${p.event}`, ...p.steps.map(s => `    записывает ${stepText(s)} — ${s.book[0]}`));
    for (const h of p.handlers) {
      out.push(`    берёт ${h.file}${h.changes ? `; меняет: ${h.changes.join(', ')}` : ''}${h.note ? `; ${h.note}` : ''}`);
      for (const s of h.runs) out.push(`      выполняет ${stepText(s)} — ${s.book[0]}${s.events.length ? `; события: ${s.events.join(', ')}` : ''}`);
    }
  }
  if (missing.length) out.push('', 'Подписка есть в коде, а в handlers её нет:', ...missing.flatMap(p => p.code.map(s => `  ${p.service}: ${p.event} — ${s.file}:${s.line}`)));
  if (silent.length) out.push('', `Внутри сервиса никто не берёт: ${silent.length}`, `  ${silent.map(p => p.event).join(', ')}`);
  return out;
}
