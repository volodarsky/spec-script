// Согласованные свойства нескольких видов — spec/properties.yaml, рядом со сценариями: это тоже требование к поведению.
// check проверяет сам файл (форма, имена, типы), explore --properties и verify — что модель свойства не нарушает.
//   - id: closed-work-sent-bill
//     title: Отправленный счёт — только по закрытой работе
//     property: "Bill: self.status != 'Sent' || work.status == 'Closed'"      # как у explore --property
//     commands: [Work, Bill.Send]      # необязательно: от сценариев каких команд искать (вид — все его команды)
import { existsSync, readFileSync } from 'node:fs';
import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Node } from 'yaml';
import { InputError } from './diagnostics.ts';
import { propertyCheck, type PropertyCheck } from './explore-properties.ts';
import type { IR } from './lib.ts';

export const PROPERTIES = 'spec/properties.yaml';
const KEYS = ['id', 'title', 'property'] as const;
export type AgreedProperty = Record<(typeof KEYS)[number], string> & { commands?: string[]; line: number };

export function loadProperties(ir: IR, path = PROPERTIES): { agreed: AgreedProperty[]; check: PropertyCheck } | undefined {
  if (!existsSync(path)) return;
  const lines = new LineCounter(), doc = parseDocument(readFileSync(path, 'utf8'), { lineCounter: lines });
  const lineOf = (n?: unknown) => lines.linePos((n as Node | undefined)?.range?.[0] ?? 0).line;
  const bad: (message: string, line?: number) => never = (message, line = 1) => {
    throw new InputError({ code: 'properties.invalid', source: 'scenario', severity: 'error', message: `${path}:${line}: ${message}`, location: { file: path, line } });
  };
  if (doc.errors[0]) bad(doc.errors[0].message.split('\n')[0]!, doc.errors[0].linePos?.[0].line);
  const list = doc.contents;
  if (!isSeq(list) || !list.items.length) return bad('нужен непустой список { id, title, property }');
  const agreed = list.items.map((item): AgreedProperty => {
    const line = lineOf(item);
    if (!isMap(item)) return bad('нужна запись { id, title, property }', line);
    const extra = item.items.map(p => String(isScalar(p.key) ? p.key.value : p.key)).find(k => !([...KEYS, 'commands'] as string[]).includes(k));
    if (extra) bad(`неизвестный ключ «${extra}» (есть: ${KEYS.join(', ')}, commands)`, line);
    const text = (k: string): string => { const v: unknown = item.toJSON()[k]; return typeof v === 'string' && v.trim() ? v.trim() : bad(`нет ${k} (непустая строка)`, line); };
    const commands: unknown = item.toJSON().commands;
    if (commands !== undefined && !(Array.isArray(commands) && commands.length && commands.every(c => typeof c === 'string')))
      bad('commands — непустой список видов и команд: [Вид, Вид.Команда]', line);
    return { id: text('id'), title: text('title'), property: text('property'), ...(commands ? { commands: commands as string[] } : {}), line };
  });
  const seen = new Map<string, AgreedProperty>();
  for (const a of agreed) {
    // каждое — отдельно: ошибка выражения — со строкой своего свойства
    let key = '';
    try { key = propertyCheck(ir, [a.property], [a.commands]).properties[0]!.id; }
    catch (e) { if (e instanceof InputError) bad(`${a.id}: ${e.message.replace(/^--property: /, '')}`, a.line); throw e; }
    for (const k of [`id ${a.id}`, `свойство «${key}»`]) { if (seen.has(k)) bad(`${k} повторяется (строка ${seen.get(k)!.line})`, a.line); seen.set(k, a); }
  }
  return { agreed, check: propertyCheck(ir, agreed.map(a => a.property), agreed.map(a => a.commands)) };
}
