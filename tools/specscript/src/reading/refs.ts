// Адреса объектов книги (1.9.0, D02/D09a): один ключ из кода — адрес для каждого формата. Якоря — прежние:
// сценарий sc-<id> (scenarios.*), агрегат, команда, представление, ошибка и событие — имя из кода строчными (model.*),
// правило — rule-<агрегат>-<правило>, чтение по id — read-<агрегат> (новый; до 1.9.0 ссылки на чтение не было).
import type { Ref } from './card.ts';

export type Format = 'md' | 'html';
const page = (doc: 'model' | 'scenarios', f: Format) => `${doc}.${f}`;
export const modelAnchor = (name: string) => name.toLowerCase();
export const readAnchor = (agg: string) => `read-${agg.toLowerCase()}`;

export function anchorOf(r: Ref): { doc: 'model' | 'scenarios'; anchor: string } {
  switch (r.kind) {
    case 'scenario': return { doc: 'scenarios', anchor: `sc-${r.key.replace(/[^a-zA-Z0-9-]+/g, '-')}` };
    case 'operation': return { doc: 'model', anchor: modelAnchor(r.key.split('.')[1]) };
    case 'read': return { doc: 'model', anchor: readAnchor(r.key) };
    case 'rule': { const [a, n] = r.key.split('.'); return { doc: 'model', anchor: `rule-${a.toLowerCase()}-${n.toLowerCase()}` }; }
    default: return { doc: 'model', anchor: modelAnchor(r.key) };
  }
}
// ссылка из документа from (model | scenarios) в формате f
export function href(r: Ref, f: Format, from: 'model' | 'scenarios'): string {
  const a = anchorOf(r);
  return a.doc === from ? `#${a.anchor}` : `${page(a.doc, f)}#${a.anchor}`;
}
// ссылки текста условия (celText: «](#якорь)» — на model.md) из другого документа
export const celLinks = (md: string, f: Format, from: 'model' | 'scenarios') => (from === 'model' ? md : md.replace(/\]\(#/g, `](${page('model', f)}#`));
