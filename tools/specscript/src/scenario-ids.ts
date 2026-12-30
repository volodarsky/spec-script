import { createsOf, branchesOf } from './lib.ts';
// Обход сценария и образца по типам модели: где стоит id агрегата и какого вида.
// Один обход — для проверки записи id (src/lib.ts) и для переписывания id в файлах (src/migrate-ids.ts):
// первая читает разобранный YAML (обычные значения), вторая — узлы YAML с позициями в тексте; разницу скрывает Access.
//   Вид id задаёт модель: поле id, @ref, @refs, параметр-ссылка, when.on, then.ids, read.
//   Остальные строки (поле события без @ref, получатель уведомления, as) посещаются без вида.

export type Access<N> = {
  map(n: N | undefined): [string, N][] | undefined;      // пары «ключ — значение», если это объект
  seq(n: N | undefined): N[] | undefined;                // элементы, если это список
  scalar(n: N | undefined): string | number | undefined; // значение, если это строка или число
};
// обычные значения (разобранный YAML, образцы из IR)
export const plain: Access<unknown> = {
  map: n => (n && typeof n === 'object' && !Array.isArray(n) ? Object.entries(n as object) : undefined),
  seq: n => (Array.isArray(n) ? n : undefined),
  scalar: n => (typeof n === 'string' || typeof n === 'number' ? n : undefined),
};

// id, созданный командой сценария: вид, фабрика ли, и чей это потомок (id агрегата команды в given)
export type Created = { crType: string; factory: boolean; mainType: string; mainId?: string; count: number };   // count — сколько записей вида создаёт одна ветка
export type Ctx = {
  scenario: string;                        // id сценария ('' — образец)
  where: string;                           // «given: Task.caseId», «then.events: TaskAdded.caseId»
  given?: Record<string, Set<string>>;     // id агрегатов из given по видам (заданные и из образца статуса)
  created?: Map<string, Created>;          // в then: что создаёт команда сценария
  inputs?: Record<string, Set<string>>;    // в then: id из given и параметров команды (и ссылки) — такие записи команда не создавала
  seen?: Record<string, Set<string>>;      // в given и when: сюда собираются inputs
  nth?: number;                            // в then.created: какая по счёту запись этого вида
};
export type Visit<N> = (n: N, value: string | number, type: string | undefined, c: Ctx) => void;

const refOf = (f: any): string | undefined => (typeof f?.type === 'string' && f.type.startsWith('ref:') ? f.type.slice(4) : undefined);
const listRef = (f: any): string | undefined => (f?.type === 'list' ? refOf(f.of) : undefined);

// Тип параметра команды или представления: @ref, связь по параметру (@ref у параметра), запись параметра в поле-ссылку.
export function paramField(ir: any, owner: string, op: any, p: string): any {
  const f = op.params?.[p];
  if (refOf(f) || listRef(f)) return f;
  for (const r of Object.values<any>(op.relations ?? {})) if (r.param === p) return r.many ? { type: 'list', of: { type: `ref:${r.aggregate}` } } : { type: `ref:${r.aggregate}` };
  const sets: [string, Record<string, string>][] = [];
  for (const b of op.branches ?? []) {
    if (b.set) sets.push([owner, b.set]);
    for (const cr of createsOf(b)) if (cr.set) sets.push([cr.aggregate, cr.set]);
  }
  for (const [a, set] of sets) for (const [field, expr] of Object.entries(set)) {
    const fd = ir.aggregates[a]?.fields[field], e = String(expr).replace(/\s+/g, '');
    if (e === `input.${p}` && (refOf(fd) || listRef(fd))) return fd;
    if (e === `[input.${p}]` && listRef(fd)) return fd.of;
  }
  return f;
}

export function idWalker<N>(ir: any, A: Access<N>, visit: Visit<N>) {
  const agg = (t: string) => ir.aggregates[t];
  const at = (c: Ctx, key: string | number): Ctx => ({ ...c, where: typeof key === 'number' ? `${c.where}[${key}]` : `${c.where}.${key}` });
  const scalar = (n: N | undefined, c: Ctx, type?: string) => {
    const v = A.scalar(n);
    if (v === undefined || (!type && typeof v !== 'string')) return;
    if (type && c.seen) (c.seen[type] ??= new Set()).add(String(v));
    visit(n as N, v, type, c);
  };
  const untyped = (n: N | undefined, c: Ctx): void => {
    const s = A.seq(n), m = A.map(n);
    if (s) s.forEach((x, i) => untyped(x, at(c, i)));
    else if (m) for (const [k, v] of m) untyped(v, at(c, k));
    else scalar(n, c);
  };
  // значение поля по его типу в модели
  const value = (n: N | undefined, f: any, c: Ctx): void => {
    const r = refOf(f), s = A.seq(n);
    if (r) return scalar(n, c, r);
    if (f?.type === 'list' && s) return s.forEach((x, i) => value(x, f.of, at(c, i)));
    if (f?.type === 'model' && A.map(n)) return fields(n, ir.types?.[f.model] ?? {}, c);
    untyped(n, c);
  };
  // поля агрегата (own — его вид: поле id), структуры или события
  const fields = (n: N | undefined, fs: Record<string, any>, c: Ctx, own?: string): void => {
    for (const [k, v] of A.map(n) ?? []) {
      if (own && k === 'id') scalar(v, at(c, k), own);
      else if (fs[k]) value(v, fs[k], at(c, k));
      else untyped(v, at(c, k));
    }
  };
  const get = (n: N | undefined, k: string) => A.map(n)?.find(([key]) => key === k)?.[1];
  const typed = (n: N | undefined) => (A.map(n) ?? []).filter(([k]) => /^[A-Z]/.test(k));
  const each = (n: N | undefined, fn: (x: N) => void) => { const s = A.seq(n); if (s) s.forEach(fn); else if (n !== undefined && n !== null) fn(n); };
  const ownerOf = (kind: 'commands' | 'views', name: string) => Object.keys(ir.aggregates).find(a => agg(a)[kind]?.[name]);

  // сценарий в том виде, как он записан в YAML: { id, given, when | query | read, then }
  function scenario(sc: N) {
    const sid = String(A.scalar(get(sc, 'id')) ?? '?');
    const seen: Record<string, Set<string>> = {}, before = { seen };
    const c = (where: string, extra: Partial<Ctx> = {}): Ctx => ({ scenario: sid, where, ...extra });
    const given: Record<string, Set<string>> = {}, firstId: Record<string, string> = {};
    for (const [t, list] of typed(get(sc, 'given'))) {
      const a = agg(t);
      if (!a) continue;
      each(list, x => {
        fields(x, a.fields, c(`given: ${t}`, before), t);
        const st = A.scalar(get(x, a.stateField)), id = A.scalar(get(x, 'id')) ?? a.examples?.[st as string]?.id ?? a.examples?.base?.id;
        if (id !== undefined) { (given[t] ??= new Set()).add(String(id)); firstId[t] ??= String(id); }
      });
    }
    const when = get(sc, 'when'), query = get(sc, 'query'), read = get(sc, 'read'), then = get(sc, 'then');
    let thenCtx: Partial<Ctx> = { given };
    if (when !== undefined) {
      const [cn, args] = typed(when)[0] ?? [], owner = cn && ownerOf('commands', cn);
      if (owner) {
        const cmd = agg(owner).commands[cn];
        for (const [p, v] of A.map(args) ?? []) value(v, paramField(ir, owner, cmd, p), c(`${cn}.${p}`, before));
        const on = get(when, 'on');
        scalar(on, c('when.on'), owner);
        // созданные командой: id в then, которого нет в given. id, который модель вычисляет сама (id: CEL), к ним не относится
        const created = new Map<string, Created>();
        const mainId = cmd.factory ? undefined : (A.scalar(on) !== undefined ? String(A.scalar(on)) : firstId[owner]);
        if (cmd.factory && !cmd.factory.id) created.set(owner, { crType: owner, factory: true, mainType: owner, count: 1 });
        for (const list of branchesOf(cmd).map(createsOf)) for (const cr of list)
          if (!cr.id) created.set(cr.aggregate, { crType: cr.aggregate, factory: false, mainType: owner, mainId,
            count: Math.max(created.get(cr.aggregate)?.count ?? 0, list.filter(x => x.aggregate === cr.aggregate).length) });
        thenCtx = { given, created, inputs: seen };
      }
      untyped(get(when, 'as'), c('when.as'));
    }
    if (query !== undefined) {
      const [vn, args] = typed(query)[0] ?? [], owner = vn && ownerOf('views', vn);
      if (owner) {
        for (const [p, v] of A.map(args) ?? []) value(v, paramField(ir, owner, agg(owner).views[vn], p), c(`${vn}.${p}`));
        each(get(then, 'ids'), x => scalar(x, c('then.ids'), owner));
        untyped(get(then, 'items'), c('then.items'));
      }
      untyped(get(query, 'as'), c('query.as'));
    }
    if (read !== undefined) {
      const [t, id] = typed(read)[0] ?? [];
      if (t && agg(t)) scalar(id, c(`read: ${t}`), t);
      untyped(get(read, 'as'), c('read.as'));
    }
    for (const [t, list] of typed(then)) if (agg(t)) each(list, x => fields(x, agg(t).fields, c(`then: ${t}`, thenCtx), t));
    for (const [t, data] of typed(get(then, 'created'))) if (agg(t)) {
      let nth = 0;
      each(data, x => fields(x, agg(t).fields, c(`then.created: ${t}`, { ...thenCtx, nth: nth++ }), t));
    }
    for (const [t, ids] of typed(get(then, 'deleted'))) if (agg(t)) each(ids, x => scalar(x, c(`then.deleted: ${t}`, thenCtx), t));
    each(get(then, 'events'), e => { for (const [en, data] of A.map(e) ?? []) fields(data, ir.events?.[en] ?? {}, c(`then.events: ${en}`, thenCtx)); });
    for (const k of ['notified', 'withdrawn']) untyped(get(then, k), c(`then.${k}`, thenCtx));
  }
  // образец агрегата (@sample, @sampleFor)
  const sample = (n: N, type: string, where: string) => fields(n, agg(type).fields, { scenario: '', where }, type);
  return { scenario, sample, fields };
}
