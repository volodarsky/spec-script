// Процесс через события внутри сервиса (specscript routes, M4 плана 1.49): какая команда записывает событие, какой код проекта
// его берёт и какие команды он выполняет. Команды, статусы и записи — из модели; что делает код — со слов профиля (handlers).
// Это статическая связь. Подписка, которая есть в go/impl, но не записана в handlers, названа отдельно.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commandEffects, eventSources } from './effects.ts';
import { checkHandlers, handlerCalls, refusedAfterUnclear, type External, type Handler } from './handlers.ts';
import { transitionSources, type IR } from './lib.ts';
import { goPath, type Profile } from './rel.ts';

/** Шаг процесса: команда модели, её переход, записи, которые она меняет вместе с вызванными, события и места в книге. */
export type Step = { command: string; from: string[]; to: string[]; records: string[]; events: string[]; book: string[] };
export type Subscription = { event: string; file: string; line: number };
export type Process = { service: string; event: string; steps: Step[]; handlers: { file: string; changes?: string[]; note?: string; external?: External & { late: string[] }; runs: Step[] }[]; code: Subscription[] };

/** tables — таблица агрегата в out/schema.md; нет (память) — ссылки на неё нет. */
export function stepOf(ir: IR, op: string, tables: Record<string, string> = {}): Step {
  const effects = commandEffects(ir, op), [type, command] = op.split('.'), own = effects.filter(e => !e.path.length);
  const records = [...new Set([type, ...effects.flatMap(e => (e.kind === 'create' ? [e.aggregate] : e.kind === 'call' ? [e.target.split('.')[0]] : []))])];
  const from = transitionSources(ir.aggregates[type].commands[command]), to = [...new Set(own.flatMap(e => (e.kind === 'transition' ? (e.to ? [e.to] : e.from) : [])))];
  return { command: op, from, to, records, events: [...new Set(effects.flatMap(e => (e.kind === 'event' ? [e.event] : [])))],
    book: [`out/model.md#${command.toLowerCase()}`, ...(ir.aggregates[type].stateField ? [`out/model.md#${type.toLowerCase()}-states`] : []), ...records.filter(r => tables[r]).map(r => `out/schema.md#t-${tables[r]}`)] };
}

/** Подписки в коде проекта: поле domain.Subscribers названо именем события. Тесты и сгенерированное не в счёт. */
export function subscriptions(ir: IR, impl: string): Subscription[] {
  const out: Subscription[] = [], names = Object.keys(ir.events ?? {});
  if (!names.length || !existsSync(impl)) return out;
  const re = new RegExp(`(?:\\.(${names.join('|')})\\s*=\\s*|\\b(${names.join('|')})\\s*:\\s*)(?:append\\(|\\[\\]func\\b)`);
  for (const f of (readdirSync(impl, { recursive: true }) as string[]).filter(f => f.endsWith('.go') && !f.endsWith('_test.go')).sort())
    readFileSync(join(impl, f), 'utf8').split('\n').forEach((text, i) => {
      const m = /^\s*\/\//.test(text) ? null : re.exec(text);
      if (m) out.push({ event: m[1] ?? m[2], file: f, line: i + 1 });
    });
  return out;
}

export function processesOf(service: string, ir: IR, handlers: Handler[], found: Subscription[], tables?: Record<string, string>): Process[] {
  // событие пишет сама команда, а не та, что её вызвала: иначе источник назван несколько раз
  const sources = eventSources(ir);
  return Object.keys(ir.events ?? {}).map(event => ({ service, event, steps: sources.get(event)!.map(op => stepOf(ir, op, tables)),
    handlers: handlers.filter(h => h.on === event).map(h => ({ file: h.file, ...(h.changes ? { changes: h.changes } : {}), ...(h.note ? { note: h.note } : {}), ...(h.external ? { external: { ...h.external, late: h.external.answer.filter(c => refusedAfterUnclear(ir, h.external!, c).length) } } : {}), runs: handlerCalls(h).map(c => stepOf(ir, c, tables)) })),
    code: found.filter(s => s.event === event) }));
}

const move = (s: Step) => { const a = s.from.join(', '), b = s.to.join(', '); return a || b ? ` (${a === b ? '' : `${a && `${a} `}→ `}${b})` : ''; };
/** Процессы текущего проекта: обработчики профиля и подписки в go/impl. */
export function projectProcesses(ir: IR, profile: Profile): Process[] {
  const impl = goPath('impl');
  return processesOf('', ir, checkHandlers(ir, profile.handlers).filter(h => !h.on.includes('.')), subscriptions(ir, impl).map(s => ({ ...s, file: `${impl}/${s.file}` })));
}
export const stepText = (s: Step) => `${s.command}${move(s)}`;

/** listed — события, о которых уже сказано в списке тем без получателя: второй раз не называются. */
export function processesText(list: Process[], listed = new Set<string>()): string[] {
  const taken = list.filter(p => p.handlers.length), missing = list.filter(p => !p.handlers.length && p.code.length), silent = list.filter(p => !p.handlers.length && !p.code.length && !listed.has(`${p.service}.${p.event}`)), out: string[] = [];
  if (taken.length) out.push('', 'Внутри сервиса (команды — по модели, обработчик — со слов profile.yaml: handlers):');
  for (const p of taken) {
    out.push(`  ${p.service}: ${p.event}`, ...p.steps.map(s => `    записывает ${stepText(s)} — ${s.book[0]}`));
    for (const h of p.handlers) {
      out.push(`    берёт ${h.file}${h.changes ? `; меняет: ${h.changes.join(', ')}` : ''}${h.note ? `; ${h.note}` : ''}`);
      if (h.external) out.push(`      обращается: ${h.external.to}; ответ — ${h.external.answer.join(', ')}; исход неизвестен — ${h.external.unclear}, отправить снова — ${h.external.again}${h.external.repeats ? `; сам повторяет: ${h.external.repeats}` : ''}`);
      if (h.external?.late.length) out.push(`      ⚠ ответ, опоздавший после ${h.external.unclear}, модель не примет: ${h.external.late.join(', ')}`);
      for (const s of h.runs) out.push(`      выполняет ${stepText(s)} — ${s.book[0]}${s.events.length ? `; события: ${s.events.join(', ')}` : ''}`);
    }
  }
  if (missing.length) out.push('', 'Подписка есть в коде, а в handlers её нет:', ...missing.flatMap(p => p.code.map(s => `  ${p.service}: ${p.event} — ${s.file}:${s.line}`)));
  if (silent.length) out.push('', `Внутри сервиса никто не берёт: ${silent.length}`, `  ${silent.map(p => p.event).join(', ')}`);
  return out;
}
