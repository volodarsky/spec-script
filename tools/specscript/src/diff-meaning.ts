// diff: права, смысл полей и моменты публикации (план после 1.23, этап E). Типы и таблицы при этом могут не измениться:
// сумма счёта теперь включает пени, событие уходит из другой ветки, проверку участника ослабили. Сравниваются выражения
// и ветки двух моделей (по дереву CEL, правила раскрыты), а не тексты.
//   seen: scenarios — изменение видно в сценариях (наблюдение отличается именно этим); neighbours — на соседних входах;
//   possible — модели разные, но ни один вход этого не показал: возможное влияние, а не доказанное.
import { isDeepStrictEqual } from 'node:util';
import type { Behavior } from './diff-behavior.ts';
import type { LoadedScenarios } from './check.ts';
import { branchesOf, createsOf, ownerOf, viewOwnerOf, type IR } from './lib.ts';
import { branchEmissions, eventFieldSources } from './events.ts';
import { freeIdentifiers } from './dependencies.ts';
import { impact } from './impact.ts';
import { canonicalExpr } from './plan-diff.ts';

type At = { scenario: string; step?: number };
export type Seen = { level: 'scenarios' | 'neighbours' | 'possible'; scenarios: At[]; neighbours: number };
export type RightsChange = { operation: string; kind: 'roles' | 'condition'; removed: string[]; added: string[]; seen: Seen };
// removed, added — чем значение вычислялось и чем теперь; sameType — тип поля прежний: по таблице и API изменения не видно
export type FieldMeaning = { field: string; operation: string; kind: 'added' | 'removed' | 'changed'; sameType: boolean; removed: string[]; added: string[];
  affects: { derived: string[]; invariants: string[]; operations: string[]; events: string[] }; seen: Seen };
export type EventMoment = { event: string; operation: string; kind: 'added' | 'removed' | 'changed'; removed: string[]; added: string[]; seen: Seen };
export type EventField = { event: string; field: string; operation: string; removed: string[]; added: string[]; seen: Seen };
export type Meaning = { rights: RightsChange[]; fields: FieldMeaning[]; moments: EventMoment[]; eventFields: EventField[] };

type Changed = At & { before: unknown; after: unknown };
type Bag = Map<string, string>;   // каноническая запись -> как показать
const canon = (e: string) => { try { return canonicalExpr(e); } catch { return e; } };
const written = (ir: any, type: string, e: string, c?: any): string => c?.letSrc?.[e] ?? ir.exprSrc?.[type]?.[e] ?? e;
const put = (m: Map<string, Bag>, key: string, id: string, text: string) => { const b = m.get(key) ?? new Map(); b.set(id, text); m.set(key, b); };

// разница двух наборов; одинаковая запись у разных выражений (изменилось тело правила) — показать раскрытое
function delta(a: Bag | undefined, b: Bag | undefined, full: (id: string) => string | undefined) {
  const removed = [...a ?? []].filter(([k]) => !b?.has(k)), added = [...b ?? []].filter(([k]) => !a?.has(k));
  const both = new Set(removed.map(([, t]) => t).filter(t => added.some(([, x]) => x === t)));
  const show = ([k, t]: [string, string]) => (both.has(t) ? full(k) ?? t : t);
  return { removed: removed.map(show), added: added.map(show) };
}

// поле <- операция <- выражения: set, creates (и copy), @derived
function values(ir: IR, texts: Map<string, string>) {
  const out = new Map<string, Bag>();
  const add = (field: string, op: string, type: string, e: string, c?: any) => { const id = canon(e); texts.set(id, e); put(out, `${field}|${op}`, id, written(ir, type, e, c)); };
  for (const [an, a] of Object.entries<any>(ir.aggregates)) {
    for (const [f, e] of Object.entries<string>(a.derived ?? {})) add(`${an}.${f}`, '', an, e);
    for (const [cn, c] of Object.entries<any>(a.commands)) for (const b of branchesOf(c)) {
      for (const [f, e] of Object.entries<string>((b.set ?? {}) as any)) add(`${an}.${f}`, `${an}.${cn}`, an, e, c);
      for (const x of createsOf(b) as any[]) {
        for (const f of x.copy ?? []) add(`${x.aggregate}.${f}`, `${an}.${cn}`, an, `self.${f}`, c);
        for (const [f, e] of Object.entries<string>(x.set ?? {})) add(`${x.aggregate}.${f}`, `${an}.${cn}`, an, e, c);
      }
    }
  }
  return out;
}
// кто может: роли и условия, где участвует сам участник (проверки, отбор представления)
function rights(ir: IR, texts: Map<string, string>) {
  const roles = new Map<string, string[]>(), conditions = new Map<string, Bag>(), errors = new Map<string, Set<string>>();
  const personal = (e: string) => { try { return freeIdentifiers(e).some(x => x.name === 'actor'); } catch { return false; } };
  const add = (op: string, actors: string[] | undefined, type: string, list: { expr: string; error?: string }[], c?: any) => {
    roles.set(op, actors ?? []);
    for (const g of list) if (g.expr && personal(g.expr)) {
      const id = canon(g.expr);
      texts.set(id, g.expr);
      put(conditions, op, id, written(ir, type, g.expr, c));
      if (g.error) errors.set(op, (errors.get(op) ?? new Set()).add(g.error));
    }
  };
  for (const [an, a] of Object.entries<any>(ir.aggregates)) {
    for (const [cn, c] of Object.entries<any>(a.commands)) add(`${an}.${cn}`, c.actors, an, c.guards ?? [], c);
    for (const [vn, v] of Object.entries<any>(a.views ?? {})) add(`${an}.${vn}`, v.actors, an, [...v.guards ?? [], ...(v.filter ? [{ expr: v.filter }] : [])]);
    if (a.read) add(`${an}.read`, a.read.actors, an, (a.read.guards ?? []).map((expr: string) => ({ expr, error: 'NotFound' })));
  }
  return { roles, conditions, errors };
}
// когда публикуется: команда, исходные статусы, условие ветки, результат, о какой записи
function moments(ir: IR) {
  const out = new Map<string, Bag>();
  for (const [an, a] of Object.entries<any>(ir.aggregates)) for (const [cn, c] of Object.entries<any>(a.commands)) for (const b of branchesOf(c) as any[])
    for (const e of branchEmissions(an, b)) {
      const created = createsOf(b).find((x: any) => x.aggregate === e.about && (x.emits ?? []).includes(e.event)) as any, when = [b.when, e.created ? created?.when : undefined].filter(Boolean) as string[];
      const from = c.factory ? 'создание' : c.from.join(', '), to = b.to ?? 'статус не меняется';
      put(out, `${e.event}|${an}.${cn}`, JSON.stringify([c.factory ? null : [...c.from].sort(), when.map(canon), b.to ?? null, e.about]),
        `${from} → ${to}${when.length ? `, если ${when.map(w => written(ir, an, w, c)).join(' и ')}` : ''}${e.created ? `, о записи ${e.about}` : ''}`);
    }
  return out;
}
function eventValues(ir: IR, texts: Map<string, string>) {
  const out = new Map<string, Bag>();
  for (const [an, a] of Object.entries<any>(ir.aggregates)) for (const [cn, c] of Object.entries<any>(a.commands)) for (const s of eventFieldSources(ir, an, cn)) {
    const id = s.expr ? canon(s.expr) : `${s.source}:${s.about}.${s.name ?? ''}`;
    if (s.expr) texts.set(id, s.expr);
    put(out, `${s.event}|${s.field}|${an}.${cn}`, id, s.expr ? written(ir, an, s.expr, c) : s.source === 'input' ? `параметр ${s.name ?? s.field}` : `${s.about}.${s.name ?? 'id'}`);
  }
  return out;
}

export function meaningDiff(base: IR, ir: IR, files: LoadedScenarios[], changed: Changed[], behavior?: Behavior): Meaning {
  const texts = new Map<string, string>(), full = (id: string) => texts.get(id);
  const operations = new Map<string, string>();   // сценарий и шаг -> операция
  for (const f of files) {
    const put = (id: string, step: number | undefined, x: any) => {
      const op = x.when ? `${ownerOf(ir, x.when.command) ?? ownerOf(base, x.when.command)}.${x.when.command}` : x.query ? `${viewOwnerOf(ir, x.query.view) ?? viewOwnerOf(base, x.query.view)}.${x.query.view}` : x.read ? `${x.read.type}.read` : '';
      operations.set(`${id}|${step ?? ''}`, op);
    };
    for (const s of f.scenarios) put(s.id, undefined, s);
    for (const fl of f.flows ?? []) fl.steps.forEach((s, i) => put(fl.id, i + 1, s));
  }
  const seen = (hit: (c: Changed, op: string) => boolean, near: (d: Behavior['differences'][number]) => boolean): Seen => {
    const scenarios = changed.filter(c => hit(c, operations.get(`${c.scenario}|${c.step ?? ''}`) ?? '')).map(c => ({ scenario: c.scenario, ...(c.step === undefined ? {} : { step: c.step }) }));
    const neighbours = (behavior?.differences ?? []).filter(near).length;
    return { level: scenarios.length ? 'scenarios' : neighbours ? 'neighbours' : 'possible', scenarios, neighbours };
  };
  const keys = (a: Map<string, unknown>, b: Map<string, unknown>) => [...new Set([...a.keys(), ...b.keys()])];
  const inBoth = (op: string) => [base, ir].every(m => { const [t, n] = op.split('.'); const a: any = m.aggregates[t]; return a && (n === 'read' ? a.read : a.commands[n] ?? a.views?.[n]); });
  const kind = (a: unknown, b: unknown) => (a === undefined ? 'added' as const : b === undefined ? 'removed' as const : 'changed' as const);

  // ---------- права ----------
  const ra = rights(base, texts), rb = rights(ir, texts), out: Meaning = { rights: [], fields: [], moments: [], eventFields: [] };
  const errorOf = (x: unknown) => (x as any)?.error as string | undefined;
  const refusal = (op: string, errors: Set<string>) => seen((c, o) => o === op && errorOf(c.before) !== errorOf(c.after) && [c.before, c.after].some(x => errors.has(errorOf(x) ?? '')),
    d => d.command === op && [...d.base, ...d.current].some(x => [...errors].some(e => x === `отказ ${e}`)));
  for (const op of keys(ra.roles, rb.roles)) {
    if (!inBoth(op)) continue;   // операция появилась или исчезла целиком — об этом разделы переходов и API
    const a = ra.roles.get(op)!, b = rb.roles.get(op)!, removed = a.filter(x => !b.includes(x)), added = b.filter(x => !a.includes(x));
    if (removed.length || added.length) out.rights.push({ operation: op, kind: 'roles', removed, added, seen: refusal(op, new Set(['ActorNotAllowed'])) });
    const d = delta(ra.conditions.get(op), rb.conditions.get(op), full);
    if (d.removed.length || d.added.length) out.rights.push({ operation: op, kind: 'condition', ...d, seen: refusal(op, new Set([...ra.errors.get(op) ?? [], ...rb.errors.get(op) ?? []])) });
  }

  // ---------- смысл полей ----------
  const va = values(base, texts), vb = values(ir, texts);
  const fieldDef = (m: IR, f: string) => { const [t, n] = f.split('.'), a: any = m.aggregates[t]; return a && (a.fields[n] ?? (a.derived?.[n] !== undefined ? 'derived' : undefined)); };
  // значение поля этого вида записей в наблюдении: состояния, созданные, прочитанная запись
  const valuesIn = (x: any, t: string, f: string, op: string) => x && !x.error ? [Object.entries<any>(x.states?.[t] ?? {}).map(([id, s]) => [id, s?.[f]]),
    (x.created ?? []).filter((c: any) => c.type === t).map((c: any) => c.state?.[f]), op === `${t}.read` ? x.state?.[f] : null] : undefined;
  for (const key of keys(va, vb)) {
    const [field, op] = key.split('|'), x = fieldDef(base, field), y = fieldDef(ir, field);
    if (x === undefined || y === undefined || (op && !inBoth(op))) continue;
    const d = delta(va.get(key), vb.get(key), full);
    if (!d.removed.length && !d.added.length) continue;
    const [t, f] = field.split('.'), uses = impact(ir, field, new Map()).affected;
    const names = (k: string[]) => [...new Set(uses.filter(u => k.includes(u.kind) && u.target !== op && (!k.includes('command') || u.via.includes('reads'))).map(u => u.target))];
    const derived = names(['derived']), carried = new Set([field, ...derived]);
    const events = [...new Set(Object.entries<any>(ir.aggregates).flatMap(([an, a]) => Object.keys(a.commands).flatMap(cn => eventFieldSources(ir, an, cn)
      .filter(s => (s.source === 'field' || s.source === 'derived') && carried.has(`${s.about}.${s.name ?? s.field}`)).map(s => `${s.event}.${s.field}`))))];
    out.fields.push({ field, operation: op, kind: kind(va.get(key), vb.get(key)), sameType: isDeepStrictEqual(x, y), ...d,
      affects: { derived, invariants: names(['invariant', 'check']), operations: names(['command', 'view', 'read']), events },
      seen: seen((c, o) => { const a = valuesIn(c.before, t, f, o), b = valuesIn(c.after, t, f, o); return !!a && !!b && !isDeepStrictEqual(a, b); },
        b => (!op || b.command === op) && new RegExp(`\\b${f}\\b`).test(b.differ.split(': ').slice(0, 2).join(': '))) });
  }

  // ---------- события: когда и с чем ----------
  const eventsIn = (x: any, event: string) => (x && !x.error ? (x.events ?? []).filter((e: any) => e.name === event) : []);
  const ma = moments(base), mb = moments(ir);
  for (const key of keys(ma, mb)) {
    const [event, op] = key.split('|');
    if (!base.events?.[event] || !ir.events?.[event] || !inBoth(op)) continue;
    const d = delta(ma.get(key), mb.get(key), () => undefined);
    if (d.removed.length || d.added.length) out.moments.push({ event, operation: op, kind: kind(ma.get(key), mb.get(key)), ...d,
      seen: seen(c => eventsIn(c.before, event).length !== eventsIn(c.after, event).length, b => b.command === op && /\bevents\b/.test(b.differ)) });
  }
  const ea = eventValues(base, texts), eb = eventValues(ir, texts);
  for (const key of keys(ea, eb)) {
    const [event, field, op] = key.split('|');
    if (!ea.has(key) || !eb.has(key)) continue;   // нового или исчезнувшего поля и публикации касаются другие разделы
    const d = delta(ea.get(key), eb.get(key), full);
    if (d.removed.length || d.added.length) out.eventFields.push({ event, field, operation: op, ...d,
      seen: seen(c => { const a = eventsIn(c.before, event), b = eventsIn(c.after, event); return a.length > 0 && a.length === b.length && !isDeepStrictEqual(a.map((e: any) => e.data?.[field]), b.map((e: any) => e.data?.[field])); },
        b => b.command === op && /\bevents\b/.test(b.differ) && b.differ.includes(field)) });
  }
  return out;
}

export const seenText = (s: Seen) => s.level === 'scenarios' ? `видно в сценариях: ${s.scenarios.map(x => `${x.scenario}${x.step ? ` (шаг ${x.step})` : ''}`).join(', ')}`
  : s.level === 'neighbours' ? `видно на соседних входах (${s.neighbours}), в сценариях — нет` : 'возможное влияние: ни один проверенный вход этого не показал';
const from = (x: { removed: string[]; added: string[] }) => `${x.removed.join('; ') || '—'}  ⇒  ${x.added.join('; ') || '—'}`;
const affectsText = (a: FieldMeaning['affects']) => [['вычисляемые поля', a.derived], ['инварианты', a.invariants], ['читают', a.operations], ['поля событий', a.events]]
  .filter(([, xs]) => xs.length).map(([t, xs]) => `${t}: ${(xs as string[]).join(', ')}`).join('; ');
// строки разделов — для текста и страницы
export function meaningRows(m: Meaning): { title: string; rows: { head: string; before: string; after: string; note?: string; seen: string }[] }[] {
  const row = (head: string, x: { removed: string[]; added: string[]; seen: Seen }, note = '') => ({ head, before: x.removed.join('; ') || '—', after: x.added.join('; ') || '—', ...(note ? { note } : {}), seen: seenText(x.seen) });
  return [
    { title: 'Права', rows: m.rights.map(r => row(`${r.operation}: ${r.kind === 'roles' ? 'роли' : 'условие для участника'}`, r)) },
    { title: 'Смысл полей', rows: m.fields.map(f => row(`${f.field}${f.operation ? ` — записывает ${f.operation}` : ' — вычисляемое'}${f.kind === 'changed' ? '' : f.kind === 'added' ? ' (раньше не записывала)' : ' (больше не записывает)'}`, f,
      [f.sameType ? 'тип поля прежний' : 'тип поля тоже изменился', affectsText(f.affects)].filter(Boolean).join('; '))) },
    { title: 'Когда публикуются события', rows: m.moments.map(e => row(`${e.event} — ${e.operation}`, e)) },
    { title: 'Откуда поля событий', rows: m.eventFields.map(e => row(`${e.event}.${e.field} — ${e.operation}`, e)) },
  ];
}
export const meaningText = (m: Meaning): string[] => meaningRows(m).flatMap(s => [`${s.title}: ${s.rows.length}`, ...s.rows.flatMap(r => [`  ${r.head}: ${from({ removed: [r.before], added: [r.after] })}`, ...(r.note ? [`    ${r.note}`] : []), `    ${r.seen}`])]);
