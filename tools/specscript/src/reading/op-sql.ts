// Запросы SQL из замера у команды в книге (render --cost, D3 плана 1.82): отчёт explain --scenario … --postgres --json. Наблюдение одного сценария.
// Текста запроса в книге нет: только что, с какой таблицей и ради чего.
import { statSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WHAT, type CommandCost, type Part } from '../explain-cost.ts';
import { placeText } from '../query-places.ts';
import { scAnchor } from '../scenario-names.ts';

const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export type CostDoc = { file: string; command: string; cost: CommandCost };
/** Отчёт или каталог с отчётами; чужие .json каталога пропускаются, а названный файл обязан быть отчётом. */
export function readCosts(from: string): CostDoc[] {
  const dir = statSync(from).isDirectory(), out: CostDoc[] = [];
  for (const file of dir ? readdirSync(from).filter(f => f.endsWith('.json')).sort().map(f => join(from, f)) : [from]) {
    let doc: any;
    try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if (dir) continue; throw e; }
    const cost = doc?.command === 'explain' ? doc.result?.cost : undefined, ok = (p: any) => Array.isArray(p?.statements) && p.statements.every((s: any) => s && Object.hasOwn(WHAT, s.what));
    if (!cost || typeof doc.result.command !== 'string') { if (dir) continue; throw new Error('это не отчёт explain --scenario … --postgres --json'); }
    if (typeof cost.scenario !== 'string' || !ok(cost.command) || !ok(cost.rest) || !Number.isFinite(cost.time?.medianUs) || !cost.run) throw new Error(`${file}: отчёт повреждён`);
    out.push({ file, command: doc.result.command, cost });
  }
  if (!out.length) throw new Error('отчётов explain --scenario … --postgres --json нет');
  return out;
}
/** stale — почему замер не о текущей модели. */
export function sqlHtml({ cost: c, command }: CostDoc, stale?: string): string {
  const name = `<a href="scenarios.html#${esc(scAnchor(c.scenario))}${c.step === undefined ? '' : `.${c.step}`}">${esc(c.scenario)}${c.step === undefined ? '' : `, шаг ${c.step}`}</a>`;
  if (stale) return `<p class="note"><b>Замер ${name} не показан:</b> ${esc(stale)}.</p>`;
  const list = (p: Part) => { const by = new Map<string, number>();
    for (const s of p.statements) if (s.what !== 'transaction') { const k = `${s.table ? `<code>${esc(s.table)}</code>: ` : ''}${s.what === 'lock' && !s.table ? 'блокировка по ключу' : WHAT[s.what]}${s.place ? ` — ${esc(placeText(s.place, command))}` : ''}`; by.set(k, (by.get(k) ?? 0) + 1); }
    return `<ol>${[...by].map(([k, n]) => `<li>${k}${n > 1 ? ` · <b>×${n}</b>` : ''}</li>`).join('')}</ol>`; }, own = (p: Part) => p.statements.filter(s => s.what !== 'transaction').length;
  return `<details class="op-sql"><summary>SQL в прогоне ${esc(c.scenario)}${c.step === undefined ? '' : `, шаг ${c.step}`} · ${own(c.command) + own(c.rest)}</summary><p>Сценарий ${name}, ответ ${Number(c.code)}. Другие данные — другие числа.</p>` +
    `<p>Команда · ${own(c.command)}</p>${list(c.command)}` + (own(c.rest) ? `<p>${c.code < 400 ? 'Чтение записи для ответа' : 'После отказа'} · ${own(c.rest)}</p>${list(c.rest)}` : '') +
    `<p class="note">Запрос целиком: медиана ${(c.time.medianUs / 1000).toFixed(2)} мс, повторов ${Number(c.time.samples)}; ${esc(String(c.run.machine))}.</p></details>`;
}
