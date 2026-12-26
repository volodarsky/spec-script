// Статический анализ не зависит от набора сценариев. Граф допускает лишние
// пути: удалять переход можно только при доказанной невозможности выбора.
// Вычисление — analyze-model.ts (его же читает книга модели); здесь — аргументы, сообщения, координаты и коды.
import { compileModel, position,                    } from './compile-model.js';
import { reportFor,                 } from './diagnostics.js';
import { sharedRefusals } from './lib.js';
import { analyzeModel,              } from './analyze-model.js';
import { transactions, transactionsText } from './transactions.js';

const args = process.argv.slice(2);
const report = reportFor('analyze', args.includes('--json'));
const unknown = args.find(a => !['--json', '--transactions'].includes(a));
let result;
if (unknown) report.error(`неизвестный аргумент: ${unknown}`, 'cli', 'cli.option');
else {
  const model = await compileModel(report);
  if (model) {
    try {
      result = analyze(model);
      if (args.includes('--transactions')) {
        const x = transactions(model.ir);
        for (const line of transactionsText(x)) report.log(line);
        result = { ...result, transactions: x };
      }
    }
    catch (e) { report.error(e, 'analysis', 'analysis.execution'); }
  }
}
report.finish({ result });

function analyze({ ir, targets }               ) {
                                                                                      
  function warn(type        , code                 , message        , info      ) {
    const source = info.command && ir.commandSources?.[info.command];
    const location = source ? source.branches[info.branch ?? -1] ?? source.declaration
      : position(targets.aggregates.get(type) );
    const prefix = location ? `${location.file}:${location.line}:${location.column}: ` : '';
    const d = { code: `analysis.${code}`, source: 'analysis', severity: 'warning', location, message, aggregate: type, ...info }         ;
    report.add(d, `${prefix}${d.code}: ${message}`);
  }
  const branchLabel = (f                                                    ) => `${f.command}: ветка ${f.branch + 1} (${f.when ?? 'иначе'})`;
  const whenOf = (command        , j        ) => {
    const [type, name] = command.split('.');
    return ir.aggregates[type].commands[name].branches[j].when ?? 'иначе';
  };

  const a = analyzeModel(ir);
  for (const ev of a.events) {
    if (ev.kind === 'limited') {
      const l = ev.limited;
      report.log(l.partial ? `Частично: ${l.command} — неизвестны: ${l.expressions.join('; ')}` : `Только граф: ${l.command} — ${l.reason}`);
      continue;
    }
    const f = ev.finding, type = f.aggregate;
    switch (f.code) {
      case 'forbidden':
        warn(type, f.code, `${f.command}: состояние ${f.state} одновременно в @from и @forbidden; действует запрет`,
          { command: f.command, state: f.state, evidence: { error: f.error } });
        break;
      case 'guards':
        warn(type, f.code, `${f.command}: условия несовместимы: ${f.guards.join('; ')}`,
          { command: f.command, evidence: { guards: f.guards, combinations: f.combinations } });
        break;
      case 'no-branch':
        if (!f.assumed) warn(type, f.code, `${f.command}: ни одна ветка не подходит при ${JSON.stringify(f.example)}`,
          { command: f.command, evidence: { example: f.example } });
        else {
          const cond = f.assumed.map(x => `${x.expr} ${x.value ? 'выполнено' : 'не выполнено'}`).join('; ');
          warn(type, f.code, `${f.command}: ни одна ветка не подходит при ${JSON.stringify(f.example)}, если ${cond}`,
            { command: f.command, evidence: { example: f.example, assumed: f.assumed } });
        }
        break;
      case 'shadowed': {
        const names = f.blockers.map(j => `${j + 1} (${whenOf(f.command, j)})`);
        warn(type, f.code, `${branchLabel(f)} всегда перекрыта: ${names.join(', ')}; пример: ${JSON.stringify(f.example)}`,
          { command: f.command, branch: f.branch, evidence: { guards: f.guards, condition: f.when, combinations: f.combinations, blockers: f.blockers, example: f.example } });
        break;
      }
      case 'branch':
        warn(type, f.code, `${branchLabel(f)} невозможна с учётом проверок: ${f.guards?.join('; ') || 'нет проверок'}`,
          { command: f.command, branch: f.branch, evidence: { guards: f.guards, condition: f.when, combinations: f.combinations } });
        break;
      case 'invariants': {
        const who = f.branch === undefined ? f.command : branchLabel({ ...f, branch: f.branch });
        warn(type, f.code, `${who}: ${f.branch === undefined ? 'не выполнится' : 'не выбирается'} никогда из ${f.states.join(', ')} — условия «${f.guards.join('»; «')}» противоречат гарантиям записи: ${f.invariants.join(', ')}`,
          { command: f.command, ...(f.branch === undefined ? {} : { branch: f.branch }), evidence: { states: f.states, guards: f.guards, invariants: f.invariants } });
        break;
      }
      case 'unpublished':
        warn(type, f.code, `событие ${f.event} не опубликуется никогда: ${f.branches.length === 1 ? 'единственная его ветка невозможна или её статус недостижим' : 'все его ветки невозможны или их статусы недостижимы'} (${f.branches.map(b => b.replace(/#(\d+)$/, (_, n) => `, ветка ${+n + 1}`)).join('; ')})`,
          { command: f.command, evidence: { event: f.event, branches: f.branches } });
        break;
      case 'action-without-read':
        warn(type, f.code, `${f.role} выполняет ${f.commands.join(', ')}, но ${f.by === 'role' ? `читать ${type} по id эта роль не может (@readBy)` : `запись может быть этой роли закрыта (@readGuard), а в проверках ${f.commands.length > 1 ? 'этих команд' : 'команды'} условия на участника нет`}`,
          { evidence: { role: f.role, commands: f.commands, by: f.by } });
        break;
      case 'unreachable':
        warn(type, f.code, `${type}.${f.state}: нет пути из состояний создания; по графу достижимы: ${f.reached.join(', ')}`,
          { state: f.state, evidence: { reached: f.reached } });
        break;
      case 'dead-end':
        warn(type, f.code, `${type}.${f.state}: нет разрешённого перехода из неконечного состояния; путь: ${f.path.join(' → ')}`,
          { state: f.state, evidence: { path: f.path } });
        break;
      case 'closed-cycle':
        warn(type, f.code, `${type}.${f.state}: из группы ${f.group.join(', ')} нет выхода в конечное состояние`,
          { state: f.state, evidence: { path: f.path, group: f.group } });
        break;
    }
  }
  for (const [type, agg] of Object.entries(ir.aggregates)) {
    const pairs = Object.keys(agg.commands).flatMap(c => sharedRefusals(agg, c)).filter(r => r.kind === 'otherwise').reduce((n, r) => n + r.states.length, 0);
    if (pairs) report.log(`${type}: отказ по умолчанию — пар «статус × команда»: ${pairs}; запрещено явно: ${Object.values(agg.commands).reduce((n, c) => n + Object.keys(c.forbidden ?? {}).length, 0)}`);
  }
  report.log(`Команд проверено: ${a.analyzed} (из них без условий: ${a.unconditional}); частично: ${a.partial}; только граф: ${a.limited.length - a.partial}; замечаний: ${report.summary.warnings}`);
  return { analyzed: a.analyzed, unconditional: a.unconditional, partial: a.partial, limited: a.limited };
}
