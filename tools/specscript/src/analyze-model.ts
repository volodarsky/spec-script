// Статический анализ модели без CLI (1.27): граф статусов, достижимость от создания, тупики, замкнутые группы и
// ограничения анализа условий. Не читает аргументы процесса, не печатает и не завершает процесс: события — по порядку,
// сообщения, координаты и коды диагностики формирует analyze.ts; книга модели берёт те же выводы.
// Граф допускает лишние пути: переход удаляется только при доказанной невозможности выбора ветки.
import type { IR } from './lib.ts';
import { decide } from './lib.ts';
import { analyzeConditions } from './analyze-conditions.ts';
import { expressionIndex } from './expr-scope.ts';

type Graph = Map<string, Set<string>>;
function addEdge(graph: Graph, from: string, to: string) {
  if (!graph.has(from)) graph.set(from, new Set());
  graph.get(from)!.add(to);
}
function closure(graph: Graph, start: string) {
  const seen = new Set([start]);
  for (const x of seen) for (const y of graph.get(x) ?? []) seen.add(y);
  return seen;
}

export type Limited = { command: string; reason: string; expressions: readonly string[]; partial: boolean };
// замечания анализа — данными; command — «Агрегат.Команда», state — статус без агрегата, ключи графа — «Агрегат.Статус»
export type Finding = { aggregate: string } & (
  | { code: 'forbidden'; command: string; state: string; error?: string }
  | { code: 'guards'; command: string; guards: readonly string[]; combinations?: number }
  | { code: 'no-branch'; command: string; example: unknown; assumed?: readonly { expr: string; value: boolean }[] }
  | { code: 'shadowed'; command: string; branch: number; when?: string; guards?: string[]; combinations?: number; blockers: number[]; example: unknown }
  | { code: 'branch'; command: string; branch: number; when?: string; guards?: string[]; combinations?: number }
  | { code: 'unreachable'; state: string; reached: string[] }
  | { code: 'dead-end'; state: string; path: string[] }
  | { code: 'closed-cycle'; state: string; path: string[]; group: string[] });
// события по порядку анализа: ограничение (строка журнала) или замечание
export type AnalysisEvent = { kind: 'limited'; limited: Limited } | { kind: 'finding'; finding: Finding };
export type Analysis = {
  events: AnalysisEvent[];
  analyzed: number; unconditional: number; partial: number; limited: Limited[];
  roots: Set<string>;                 // точки анализа: @initial, фабрики, создание другим агрегатом (creates)
  paths: Map<string, string[]>;       // кратчайший найденный путь от точки анализа (создание другого агрегата — тоже)
  transitions: Graph;                 // переходы своей записи (без создания других)
  excluded: Set<string>;              // «Агрегат.Команда#ветка», исключённые из графа как невозможные
};

export function analyzeModel(ir: IR): Analysis {
  const events: AnalysisEvent[] = [];
  const limited: Limited[] = [];
  let analyzed = 0, unconditional = 0, partial = 0;
  const warn = (finding: Finding) => events.push({ kind: 'finding', finding });
  const limit = (l: Limited) => { limited.push(l); events.push({ kind: 'limited', limited: l }); };

  const roots = new Set<string>();
  const excluded = new Set<string>();
  const edges: Graph = new Map(), transitions: Graph = new Map(), reverse: Graph = new Map();
  function link(from: string | undefined, to: string, create = false) {
    if (!from) { roots.add(to); return; }
    addEdge(edges, from, to);
    if (!create) {
      addEdge(transitions, from, to);
      addEdge(reverse, to, from);
    }
  }

  // условия команд — деревьями общего разбора, по областям имён своих мест (expr-scope.ts)
  const exprs = expressionIndex(ir);
  const treeAt = new Map(exprs.all.map(x => [`${x.site}\u0000${x.expr}`, x.r.node]));
  for (const [type, agg] of Object.entries(ir.aggregates)) {
    roots.add(`${type}.${agg.initial}`);
    for (const [name, cmd] of Object.entries(agg.commands)) {
      const command = `${type}.${name}`;
      const from = cmd.factory ? [undefined] : cmd.from.filter(s => {
        if (decide(agg, s, name).kind === 'transition') return true;
        warn({ aggregate: type, code: 'forbidden', command, state: s, error: cmd.forbidden?.[s] });
        return false;
      });
      // Ни одного разрешённого источника: команда всегда отказывает по статусу (analysis.forbidden уже есть),
      // примеры для веток не подбираются — иначе no-branch при значениях, до которых дело не доходит.
      if (!cmd.factory && !from.length) continue;
      const check = analyzeConditions(agg, cmd, (expr, at) =>
        treeAt.get(`${at.guard !== undefined ? `${command}.@guard#${at.guard}` : `${command}#${at.branch}.when`}\u0000${expr}`));
      if (check.reason) limit({ command, reason: check.reason, expressions: check.unsupported, partial: false });
      else {
        // Условия вне подмножества — неизвестные: остальное доказывается, но пример не найдётся.
        if (check.unsupported.length) {
          partial++;
          limit({ command, reason: 'условие вне поддерживаемого подмножества CEL', expressions: check.unsupported, partial: true });
        } else analyzed++;
        if (!check.guards.length && cmd.branches.every(b => !b.when)) unconditional++;
        if (!check.allowed) {
          warn({ aggregate: type, code: 'guards', command, guards: check.guards, combinations: check.count });
          continue;
        }
        if (check.missing) warn({ aggregate: type, code: 'no-branch', command, example: check.missing });
        // частичная команда (1.15.1): пустая клетка при допущении о неизвестных условиях — тоже замечание, с допущением
        else if (check.missingIf) warn({ aggregate: type, code: 'no-branch', command, example: check.missingIf.witness, assumed: check.missingIf.assumed });
      }

      for (const [branch, b] of cmd.branches.entries()) {
        const choice = check.choices?.[branch];
        if (choice && !choice.selected) {
          excluded.add(`${command}#${branch}`);
          if (choice.example) {
            const blockers = [...choice.blockers].sort((a, b) => a - b);
            warn({ aggregate: type, code: 'shadowed', command, branch, when: b.when, guards: check.guards, combinations: check.count, blockers, example: choice.example });
          } else warn({ aggregate: type, code: 'branch', command, branch, when: b.when, guards: check.guards, combinations: check.count });
          continue;
        }
        for (const status of from) {
          const source = status && `${type}.${status}`;
          link(source, `${type}.${b.to ?? status}`);
          // Условия создания и результат вложенных вызовов не ограничивают граф.
          for (const c of b.creates) link(source, `${c.aggregate}.${c.status}`, true);
        }
      }
    }
  }

  // Отдельно учитываем создание другого агрегата: оно не даёт выхода
  // из текущего состояния исходного объекта.
  const paths = new Map([...roots].map(x => [x, [x]]));
  for (const [source, path] of paths) for (const target of edges.get(source) ?? [])
    if (!paths.has(target)) paths.set(target, [...path, target]);

  for (const [type, agg] of Object.entries(ir.aggregates)) {
    const states = agg.fields[agg.stateField].values!;
    const reached = states.filter(s => paths.has(`${type}.${s}`));
    const checked = new Set<string>();
    for (const state of states) {
      const key = `${type}.${state}`, path = paths.get(key);
      if (!path) {
        warn({ aggregate: type, code: 'unreachable', state, reached });
        continue;
      }
      if (agg.terminal.includes(state) || states.length === 1) continue;
      const next = transitions.get(key);
      if (!next?.size) {
        warn({ aggregate: type, code: 'dead-end', state, path });
        continue;
      }
      // Замкнутый цикл существенен только в процессе с явным завершением.
      if (!agg.terminal.length || checked.has(key)) continue;
      // Если из каждого достижимого статуса можно вернуться, компонент
      // замкнут. Проверять его ещё раз для других участников не нужно.
      const forward = closure(transitions, key), back = closure(reverse, key);
      const group = [...forward].filter(s => back.has(s));
      group.forEach(s => checked.add(s));
      if (group.length !== forward.size) continue;
      warn({ aggregate: type, code: 'closed-cycle', state, path, group });
    }
  }
  return { events, analyzed, unconditional, partial, limited, roots, paths, transitions, excluded };
}
