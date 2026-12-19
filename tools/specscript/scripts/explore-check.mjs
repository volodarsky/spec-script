#!/usr/bin/env node
// Разбор двух отчётов specscript explore --seed 7 --json для релиза (D8 плана 1.14): поиск в симуляторе с
// фиксированным seed и бюджетом по умолчанию; находки — ровно принятые человеком (ACCEPTED), детерминизм — два
// запуска дают один JSON (побайтно).
// node scripts/explore-check.mjs <отчёт 1.json> <отчёт 2.json> <проект> <код выхода первого запуска>
import { readFileSync } from 'node:fs';

export const SEED = 7, BUDGET = 60, DEPTH = 3;
// Находки, принятые человеком как есть (не ошибка модели примера): ключ — вид гарантии, id, команда.
// tools/lab: Pool.Load на 2 147 483 638 вагонов нарушает Pool.range-free — переполнение int32 в проверочной модели,
// решение «lab без изменений» (план 1.14, M2–M3). Новая находка — вопрос человеку, а не правка этого списка.
export const ACCEPTED = {
  'examples/vetclinic': [],
  'tools/lab': ['invariant|Pool.range-free|Pool.Load'],
};
const key = f => `${f?.guarantee?.kind}|${f?.guarantee?.id}|${f?.command}`;

export function problems(doc, again, project, status) {
  const out = [];
  const need = (cond, msg) => { if (!cond) out.push(msg); };
  if (!(project in ACCEPTED)) return [`проект ${project} — нет списка принятых находок`];
  if (!doc || typeof doc !== 'object') return ['отчёт — не объект JSON'];
  need(doc.version === 1, `version ${JSON.stringify(doc.version)}, ожидалась 1`);
  need(doc.command === 'explore', `command ${JSON.stringify(doc.command)}, ожидалась explore`);
  const r = doc.result;
  if (!r || typeof r !== 'object') return [...out, 'нет result'];
  need(r.seed === SEED && r.budget === BUDGET && r.depth === DEPTH, `seed/budget/depth ${r.seed}/${r.budget}/${r.depth}, ожидались ${SEED}/${BUDGET}/${DEPTH}`);
  need(!r.replay && !r.mutants && !r.backends, 'выпуск проверяет поиск в симуляторе: без --replay, --mutants, --go');
  need(Number.isInteger(r.scenarios) && r.scenarios > 0 && Number.isInteger(r.tried) && r.tried > r.scenarios, `мало проверено: сценариев ${r.scenarios}, последовательностей ${r.tried}`);
  const errs = (doc.diagnostics ?? []).filter(d => d?.severity === 'error' && d.code !== 'explore.finding');
  need(errs.length === 0, `ошибки, кроме находок: ${errs.map(d => `${d.code}: ${d.message}`).join('; ')}`);
  const got = (r.findings ?? []).map(key).sort(), want = [...ACCEPTED[project]].sort();
  const extra = got.filter(k => !want.includes(k)), missing = want.filter(k => !got.includes(k));
  need(!extra.length, `новые находки (вопрос человеку): ${extra.join(', ')}`);
  need(!missing.length, `принятая находка не найдена (модель или поиск изменились — обновить ACCEPTED по решению человека): ${missing.join(', ')}`);
  need(String(status) === (got.length ? '1' : '0'), `код выхода ${status}, ожидался ${got.length ? 1 : 0}`);
  need(doc.ok === !got.length, `ok ${doc.ok} при ${got.length} находках`);
  need(again !== undefined && JSON.stringify(again) === JSON.stringify(doc), 'детерминизм: два запуска дали разный JSON');
  return out;
}

if (import.meta.main) {
  const [first, second, project, status] = process.argv.slice(2);
  const read = p => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return undefined; } };
  const doc = read(first), again = read(second);
  const errs = problems(doc, again, project, status);
  if (errs.length) {
    console.error(`✖ ${project}: explore`);
    for (const e of errs) console.error(`  - ${e}`);
    for (const f of doc?.result?.findings ?? []) console.error(`  находка: ${f.guarantee?.text} (${f.scenario}); повтор: specscript explore --seed ${SEED} --scenario ${f.scenario}`);
    process.exit(1);
  }
  const r = doc.result;
  console.log(`  explore ${project}: ${r.scenarios} действий, ${r.tried} последовательностей, seed ${SEED}; находки — принятые (${r.findings.length}), два запуска — один JSON`);
}
