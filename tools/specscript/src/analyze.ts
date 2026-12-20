// Статический анализ не зависит от набора сценариев. Граф допускает лишние
// пути: удалять переход можно только при доказанной невозможности выбора.
import { compileModel, position, type CompiledModel } from './compile-model.ts';
import { reportFor, type Diagnostic } from './diagnostics.ts';
import { decide } from './lib.ts';
import { analyzeConditions } from './analyze-conditions.ts';
import { expressionIndex } from './expr-scope.ts';

const args = process.argv.slice(2);
const report = reportFor('analyze', args.includes('--json'));
const unknown = args.find(a => a !== '--json');
let result;
if (unknown) report.error(`неизвестный аргумент: ${unknown}`, 'cli', 'cli.option');
else {
  const model = await compileModel(report);
  if (model) {
    try { result = analyze(model); }
    catch (e) { report.error(e, 'analysis', 'analysis.execution'); }
  }
}
report.finish({ result });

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

function analyze({ ir, targets }: CompiledModel) {
  const limited = [];
  let analyzed = 0, unconditional = 0, partial = 0;
  type Finding = Pick<Diagnostic, 'command' | 'branch' | 'state'> & { evidence: object };
  function warn(type: string, code: 'forbidden' | 'guards' | 'no-branch' | 'shadowed' | 'branch' | 'unreachable' | 'dead-end' | 'closed-cycle', message: string, info: Finding) {
    const source = info.command && ir.commandSources?.[info.command];
    const location = source ? source.branches[info.branch ?? -1] ?? source.declaration
      : position(targets.aggregates.get(type)!);
    const prefix = location ? `${location.file}:${location.line}:${location.column}: ` : '';
    const d = { code: `analysis.${code}`, source: 'analysis', severity: 'warning', location, message, aggregate: type, ...info } as const;
    report.add(d, `${prefix}${d.code}: ${message}`);
  }

  const roots = new Set<string>();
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
        warn(type, 'forbidden', `${command}: состояние ${s} одновременно в @from и @forbidden; действует запрет`,
          { command, state: s, evidence: { error: cmd.forbidden?.[s] } });
        return false;
      });
      // Ни одного разрешённого источника: команда всегда отказывает по статусу (analysis.forbidden уже есть),
      // примеры для веток не подбираются — иначе no-branch при значениях, до которых дело не доходит.
      if (!cmd.factory && !from.length) continue;
      const check = analyzeConditions(agg, cmd, (expr, at) =>
        treeAt.get(`${at.guard !== undefined ? `${command}.@guard#${at.guard}` : `${command}#${at.branch}.when`}\u0000${expr}`));
      if (check.reason) {
        limited.push({ command, reason: check.reason, expressions: check.unsupported, partial: false });
        report.log(`Только граф: ${command} — ${check.reason}`);
      } else {
        // Условия вне подмножества — неизвестные: остальное доказывается, но пример не найдётся.
        if (check.unsupported.length) {
          partial++;
          limited.push({ command, reason: 'условие вне поддерживаемого подмножества CEL', expressions: check.unsupported, partial: true });
          report.log(`Частично: ${command} — неизвестны: ${check.unsupported.join('; ')}`);
        } else analyzed++;
        if (!check.guards.length && cmd.branches.every(b => !b.when)) unconditional++;
        if (!check.allowed) {
          warn(type, 'guards', `${command}: условия несовместимы: ${check.guards.join('; ')}`,
            { command, evidence: { guards: check.guards, combinations: check.count } });
          continue;
        }
        if (check.missing) warn(type, 'no-branch', `${command}: ни одна ветка не подходит при ${JSON.stringify(check.missing)}`,
          { command, evidence: { example: check.missing } });
        // частичная команда (1.15.1): пустая клетка при допущении о неизвестных условиях — тоже замечание, с допущением
        else if (check.missingIf) {
          const cond = check.missingIf.assumed.map(a => `${a.expr} ${a.value ? 'выполнено' : 'не выполнено'}`).join('; ');
          warn(type, 'no-branch', `${command}: ни одна ветка не подходит при ${JSON.stringify(check.missingIf.witness)}, если ${cond}`,
            { command, evidence: { example: check.missingIf.witness, assumed: check.missingIf.assumed } });
        }
      }

      for (const [branch, b] of cmd.branches.entries()) {
        const choice = check.choices?.[branch];
        if (choice && !choice.selected) {
          const label = `${command}: ветка ${branch + 1} (${b.when ?? 'иначе'})`;
          const evidence = { guards: check.guards, condition: b.when, combinations: check.count };
          if (choice.example) {
            const blockers = [...choice.blockers].sort((a, b) => a - b);
            const names = blockers.map(j => `${j + 1} (${cmd.branches[j].when ?? 'иначе'})`);
            warn(type, 'shadowed', `${label} всегда перекрыта: ${names.join(', ')}; пример: ${JSON.stringify(choice.example)}`,
              { command, branch, evidence: { ...evidence, blockers, example: choice.example } });
          } else warn(type, 'branch', `${label} невозможна с учётом проверок: ${check.guards?.join('; ') || 'нет проверок'}`,
            { command, branch, evidence });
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
        warn(type, 'unreachable', `${key}: нет пути из состояний создания; по графу достижимы: ${reached.join(', ')}`,
          { state, evidence: { reached } });
        continue;
      }
      if (agg.terminal.includes(state) || states.length === 1) continue;
      const next = transitions.get(key);
      if (!next?.size) {
        warn(type, 'dead-end', `${key}: нет разрешённого перехода из неконечного состояния; путь: ${path.join(' → ')}`,
          { state, evidence: { path } });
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
      warn(type, 'closed-cycle', `${key}: из группы ${group.join(', ')} нет выхода в конечное состояние`,
        { state, evidence: { path, group } });
    }
  }
  report.log(`Команд проверено: ${analyzed} (из них без условий: ${unconditional}); частично: ${partial}; только граф: ${limited.length - partial}; замечаний: ${report.summary.warnings}`);
  return { analyzed, unconditional, partial, limited };
}
