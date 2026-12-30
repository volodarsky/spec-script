// Черновик находки explore --mutants по команде — проверенный (M1 плана 1.49): then записан по ответу модели, включая поля, в
// которых мутация отличается; файл проходит загрузчик и прогон на модели, а на мутации падает. Иначе — причина. Из проверенных
// выбирается небольшой набор: каждый следующий черновик обнаруживает больше всего ещё не обнаруженных мутаций.
import { isDeepStrictEqual } from 'node:util';
import { parse, stringify } from 'yaml';
import { loadScenarioSet, scenarioFailures, type LoadedScenarios } from './check.ts';
import { reportFor } from './diagnostics.ts';
import type { Dict, IR } from './lib.ts';
import { live, removedIn, type Step } from './simulator/simulator.ts';

/** Черновик верен, но мутация его тоже проходит: различие есть, а then его не видит. */
export const UNSEEN = 'различие не выражается ожиданиями сценария';
export type Confirmed = { id: string; body: Dict; filled: string; loaded: LoadedScenarios[] };
const load = (ir: IR, text: string) => {
  const path = 'draft.scenarios.yaml', inner = reportFor('coverage', true), loaded = loadScenarioSet(inner, [path], ir, new Map([[path, text]]));
  return { loaded, bad: inner.diagnostics.find(d => d.severity === 'error')?.message };
};
/** Значение поля с @scale — как в сценарии: «1,00». Целое 1 загрузчик прочёл бы как 0,01. */
export const written = (f: any, v: unknown) => (f?.scale && typeof v === 'number' ? (v / 10 ** f.scale).toFixed(f.scale).replace('.', ',') : v);
const plain = (f: any, v: unknown) => (v === undefined ? null : written(f, v));   // нет значения — null
const differing = (fields: Dict, a: Dict, b: Dict | undefined) => Object.fromEntries(Object.keys({ ...a, ...b }).filter(k => k !== 'id' && fields?.[k] && !isDeepStrictEqual(a[k], b?.[k])).map(k => [k, plain(fields[k], a[k])]));

// ответ модели как then сценария: отказ или статус записи и события
export function answer(ir: IR, type: string, step: Step, target?: string): Dict {
  if (step.error) return { error: step.error };
  const records = live(step.states[type]), self = records.find(([id]) => id === target) ?? records.at(-1);
  const field = ir.aggregates[type].stateField, events = step.events.map((e: any) => e.name ?? e);
  // созданное: вид и статус (сколько и чего), поля — решение человека
  const created: Dict = {};
  for (const c of step.created) (created[c.type] ??= []).push({ [ir.aggregates[c.type].stateField]: c.state[ir.aggregates[c.type].stateField] });
  // удалённое: вид и id
  const gone = removedIn(step.states), deleted: Dict = {};
  for (const x of gone) deleted[x.type] = deleted[x.type] === undefined ? x.id : [deleted[x.type], x.id].flat();
  return { ...(self && field && !gone.some(x => x.type === type && x.id === target) && !step.created.some(c => c.type === type && c.state.id === self[0]) ? { [type]: { ...(records.length > 1 ? { id: self[0] } : {}), [field]: self[1][field] } } : {}), ...(step.created.length ? { created } : {}), ...(gone.length ? { deleted } : {}), ...(events.length ? { events } : {}) };
}

/** Ожидание шага: ответ модели и всё, чем ответ мутации от него отличается. */
export function expectation(ir: IR, type: string, a: Step, b: Step | undefined, target?: string): Dict {
  const then = answer(ir, type, a, target);
  if (a.error || !b || b.error) return then;
  for (const [t, records] of Object.entries(a.states)) for (const [id, r] of live(records)) {
    const d = differing({ ...ir.aggregates[t].fields, ...ir.aggregates[t].derived }, r, (b.states[t] as any)?.[id]);
    if (!Object.keys(d).length) continue;
    const list = then[t] === undefined ? [] : [then[t]].flat() as Dict[], several = Object.keys(records).length > 1, own = list.find(x => x.id === undefined || x.id === id);
    if (own) Object.assign(own, d); else list.push({ ...(several ? { id } : {}), ...d });
    then[t] = list.length === 1 ? list[0] : list;
  }
  const seen = new Map<string, number>();
  for (const [i, c] of a.created.entries()) {
    const n = seen.get(c.type) ?? 0, d = differing({ ...ir.aggregates[c.type].fields, ...ir.aggregates[c.type].derived }, c.state, b.created[i]?.type === c.type ? b.created[i].state : undefined);
    seen.set(c.type, n + 1);
    if (isDeepStrictEqual(a.created, b.created)) continue;
    Object.assign((then.created as any)[c.type][n], d);
  }
  if (!isDeepStrictEqual(a.events, b.events)) then.events = a.events.map((e: any, i) => {
    const x: any = b.events[i], d = x?.name === e.name ? differing((ir.events as any)[e.name], e.data ?? {}, x.data) : {};
    return Object.keys(d).length ? { [e.name]: d } : e.name;
  });
  // те же события в другом порядке: сами имена порядка не проверяют
  const names = (s: Step) => s.events.map((e: any) => e.name as string);
  if (!isDeepStrictEqual(names(a), names(b)) && isDeepStrictEqual(names(a).sort(), names(b).sort())) then.eventsInOrder = true;
  if (!isDeepStrictEqual(a.notified, b.notified)) then.notified = a.notified.map((n: any) => Object.fromEntries(['to', 'text', 'link', 'key'].filter(k => n[k] !== undefined && n[k] !== null).map(k => [k, n[k]])));
  const keys = (s: Step) => [...new Set(s.withdrawn)].sort();
  if (!isDeepStrictEqual(keys(a), keys(b))) then.withdrawn = keys(a);
  return then;
}

/** Что различается, если then этого не проверяет: по месту первого различия (states.…, created[…], events[…]). */
export function unseen(path: string | undefined): string {
  const part = /^\w+/.exec(path ?? '')?.[0];
  return `then это различие не проверяет: ${part === 'created' ? 'порядок созданных записей разных видов или их внутренние поля' : part === 'events' ? 'порядок или устройство данных событий' : part === 'notified' || part === 'withdrawn' ? 'порядок или состав уведомлений'
    : part === 'states' ? 'внутреннее поле записи' : part === 'ensures' ? 'постусловие (@ensures)' : 'оно внутри модели'}`;
}

/** draft — черновик explore с пустыми then; steps — ответы модели и мутации по шагам последовательности. */
export function confirm(ir: IR, mutant: IR, draft: string, files: LoadedScenarios[], types: string[], targets: (string | undefined)[], model: Step[] | undefined, other: Step[] | undefined): Confirmed | { problem: string } {
  if (!model) return { problem: 'модель на этом входе нарушает гарантию или не решает' };
  const [body] = parse(draft) as Dict[], then = (i: number) => expectation(ir, types[i], model[i], other?.[i], targets[i]);
  if (body.steps) (body.steps as Dict[]).forEach((st, i) => { if (st.when && st.then && !Object.keys(st.then).length) st.then = then(i); });
  else body.then = then(0);
  const section = files.map(f => (f as any).sections?.[body.section as string]).find(Boolean) ?? { title: body.section };
  const attempt = (): Confirmed | { problem: string } => {
    const filled = stringify({ title: 'Черновик', sections: { [body.section as string]: section }, scenarios: [body] }, { lineWidth: 0 }), { loaded, bad } = load(ir, filled);
    if (bad) return { problem: bad };
    if (scenarioFailures(ir, loaded).length) return { problem: 'черновик не проходит на модели' };
    if (!scenarioFailures(mutant, loaded).includes(body.id as string)) return { problem: UNSEEN };
    return { id: body.id as string, body, filled, loaded };
  };
  const first = attempt();
  if (!('problem' in first)) return first;
  // id, который задаёт сама запись (код справочника, ключ из полей), загрузчик не всегда выводит — тогда он записан явно
  let added = false;
  for (const [i, st] of (body.steps ? body.steps as Dict[] : [body]).entries()) {
    const n = new Map<string, number>(), created = (st.then as any)?.created;
    if (created) for (const c of model[i].created) {
      const k = n.get(c.type) ?? 0, x = [created[c.type]].flat()[k] as Dict | undefined;
      n.set(c.type, k + 1);
      if (x && x.id === undefined) { x.id = c.state.id; added = true; }
    }
  }
  const again = added ? attempt() : first;
  return 'problem' in again ? first : again;
}

/** Небольшой набор черновиков, который обнаруживает всё, что обнаруживают они вместе. Жадный: наименьший не обещан. */
export function smallSet(drafts: { id: string; loaded: LoadedScenarios[]; size: number }[], mutants: { id: string; ir: IR }[]): { id: string; kills: string[] }[] {
  const kills = drafts.map(d => ({ d, ids: new Set(mutants.filter(m => { try { return scenarioFailures(m.ir, d.loaded).includes(d.id); } catch { return false; } }).map(m => m.id)) }));   // сбой прогона — не обнаружение
  const left = new Set(kills.flatMap(k => [...k.ids])), out: { id: string; kills: string[] }[] = [];
  while (left.size) {
    const fresh = (k: (typeof kills)[number]) => [...k.ids].filter(id => left.has(id)).length;
    const best = kills.reduce((a, b) => (fresh(b) > fresh(a) || fresh(b) === fresh(a) && b.d.size < a.d.size ? b : a));
    out.push({ id: best.d.id, kills: [...best.ids].sort() });
    best.ids.forEach(id => left.delete(id));
  }
  return out;
}
