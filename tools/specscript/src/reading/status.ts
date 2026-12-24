// Граф статусов агрегата — одна таблица решений для матрицы, схемы и таблицы рёбер (out/model.md, model.html).
// Решение по статусу — decide (как симулятор и Go): запрет, конечный статус, «не решено» или переход.
// Ветки перехода — в порядке модели, первая подходящая: условие ветки вычисляется по дереву
// (cel-typed, expressionIndex) при известном статусе — «да», «нет» или «зависит от данных»;
// всё, что не про статус, остаётся видимым как условие. После ветки, верной всегда, следующие недостижимы.
// Создание: каждая фабрика с её ветками, отдельно — объявленный начальный статус (@initial)
// и создание другим агрегатом (creates) со ссылкой на команду-источник.
import { decide, type IR } from '../lib.ts';
import { expressionIndex } from '../expr-scope.ts';
import type { TNode } from '../cel-typed.ts';

export type Truth = true | false | undefined;
// ветка в статусе: to — новый статус (нет — статус не меняется), when — условие как в модели (нет — «иначе» / без условия)
export type Way = { branch: number; when?: string; to?: string; always: boolean };
export type Cell =
  | { kind: 'transition'; ways: Way[] }
  | { kind: 'forbidden' | 'terminal' | 'otherwise'; error: string }
  | { kind: 'undecided' };
// index — место в creates ветки (только создание другим агрегатом): одинаковых созданий в ветке может быть несколько
export type Creation = { aggregate: string; command: string; factory: boolean; branch: number; index?: number; when?: string; createWhen?: string; to: string };
export type Edge = { from: string; to: string; command: string; branch: number; when?: string; always: boolean };
export type StatusGraph = {
  aggregate: string;
  stateField: string;
  statuses: string[];
  initial: string;
  terminal: string[];
  commands: string[];                       // не фабрики, в порядке модели
  keep: string[];                           // @keepStatus
  cells: Record<string, Record<string, Cell>>;
  creation: Creation[];                     // свои фабрики и creates других агрегатов
  edges: Edge[];                            // переходы (to ≠ from) и самопереходы (to = from, объявлено явно)
};

// условие при известном статусе: true / false / undefined (зависит от другого)
export function statusTruth(n: TNode | undefined, field: string, s: string): Truth {
  if (!n) return undefined;
  const isStatus = (x?: TNode) => x?.op === '.' && x.name === field && x.children[0]?.op === 'id' && x.children[0].symbol === 'self';
  const lit = (x?: TNode) => (x?.op === 'value' && typeof x.value === 'string' ? x.value : undefined);
  switch (n.op) {
    case 'value': return typeof n.value === 'boolean' ? n.value : undefined;
    case '==': case '!=': {
      const [a, b] = n.children;
      const v = isStatus(a) ? lit(b) : isStatus(b) ? lit(a) : undefined;
      if (v === undefined) return undefined;
      return n.op === '==' ? v === s : v !== s;
    }
    case 'in': {
      const [a, ...list] = n.children;
      if (!isStatus(a) || !list.length || list.some(x => lit(x) === undefined)) return undefined;
      return list.some(x => lit(x) === s);
    }
    case '!_': { const t = statusTruth(n.children[0], field, s); return t === undefined ? undefined : !t; }
    case '&&': {
      const ts = n.children.map(x => statusTruth(x, field, s));
      return ts.includes(false) ? false : ts.every(t => t === true) ? true : undefined;
    }
    case '||': {
      const ts = n.children.map(x => statusTruth(x, field, s));
      return ts.includes(true) ? true : ts.every(t => t === false) ? false : undefined;
    }
  }
  return undefined;
}

export function statusGraph(ir: IR, aggregate: string, trees = conditionTrees(ir)): StatusGraph {
  const a: any = ir.aggregates[aggregate];
  const statuses: string[] = a.fields[a.stateField].values;
  const commands = Object.keys(a.commands).filter(c => !a.commands[c].factory);
  const keep = commands.filter(c => a.commands[c].keepStatus);
  const cells: StatusGraph['cells'] = {};
  const edges: Edge[] = [];
  for (const s of statuses) {
    cells[s] = {};
    for (const cn of commands) {
      const c = a.commands[cn], d: any = decide(a, s, cn);
      if (d.kind !== 'transition') { cells[s][cn] = d.kind === 'undecided' ? { kind: 'undecided' } : { kind: d.kind, error: d.error }; continue; }
      const ways: Way[] = [];
      for (const [i, b] of (c.branches as any[]).entries()) {
        const t: Truth = b.when ? statusTruth(trees(`${aggregate}.${cn}#${i}.when`, b.when), a.stateField, s) : true;
        if (t === false) continue;
        const to = c.keepStatus ? undefined : b.to;
        ways.push({ branch: i, ...(b.when ? { when: b.when } : {}), ...(to ? { to } : {}), always: t === true });
        if (t === true) break;                  // первая подходящая: дальше ветки в этом статусе недостижимы
      }
      cells[s][cn] = { kind: 'transition', ways };
      for (const w of ways) if (w.to) edges.push({ from: s, to: w.to, command: cn, branch: w.branch, ...(w.when ? { when: w.when } : {}), always: w.always });
    }
  }
  const creation: Creation[] = [];
  for (const [cn, c] of Object.entries<any>(a.commands)) if (c.factory)
    for (const [i, b] of (c.branches as any[]).entries()) if (b.to) creation.push({ aggregate, command: cn, factory: true, branch: i, ...(b.when ? { when: b.when } : {}), to: b.to });
  for (const [an, oa] of Object.entries<any>(ir.aggregates)) for (const [cn, c] of Object.entries<any>(oa.commands))
    for (const [i, b] of (c.branches as any[]).entries()) for (const [k, cr] of (b.creates ?? []).entries()) if (cr.aggregate === aggregate)
      creation.push({ aggregate: an, command: cn, factory: false, branch: i, index: k, ...(b.when ? { when: b.when } : {}), ...(cr.when ? { createWhen: cr.when } : {}), to: cr.status });
  return { aggregate, stateField: a.stateField, statuses, initial: a.initial, terminal: a.terminal, commands, keep, cells, creation, edges };
}

// деревья условий веток по месту в модели (как analyze.ts); нет дерева — условие неизвестно
export function conditionTrees(ir: IR) {
  const at = new Map(expressionIndex(ir).all.map(x => [`${x.site}\u0000${x.expr}`, x.r.node]));
  return (site: string, expr: string) => at.get(`${site}\u0000${expr}`);
}

// исход ячейки: статусы после (без повторов, по порядку веток); статус не меняется — сам статус
export const outcomes = (s: string, cell: Cell) => (cell.kind === 'transition' ? [...new Set(cell.ways.map(w => w.to ?? s))] : []);
