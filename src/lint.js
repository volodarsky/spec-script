// Замечания о читаемости. Используем исходные декораторы: два обращения к
// одному @rule после раскрытия не должны выглядеть как копии условия.
                                                           
import { compileModel, position,                    } from './compile-model.js';
import { reportFor } from './diagnostics.js';
import { decide } from './lib.js';
import { redundantGuards } from './analyze-conditions.js';
import { canonicalExpr } from './plan-diff.js';

const args = process.argv.slice(2);
const report = reportFor('lint', args.includes('--json'));
const unknown = args.find(a => a !== '--json');
if (unknown) report.error(`неизвестный аргумент: ${unknown}`, 'cli', 'cli.option');
else {
  const model = await compileModel(report);
  if (model) lint(model);
}
report.log(`Замечаний: ${report.summary.warnings}; ошибок: ${report.summary.errors}`);
report.finish();

function normal(e        ) { try { return canonicalExpr(e); } catch { return e.trim(); } }

function lint({ ir, targets }               ) {
  const warn = (code                                                                                                , message        , target                  , command         ) => {
    const location = position(target);
    const prefix = location ? `${location.file}:${location.line}:${location.column}: ` : '';
    report.add({ code, message, location, command, source: 'lint', severity: 'warning' }, `${prefix}${code}: ${message}`);
  };
  const label = (name        , target                  , command         ) => {
    if (!ir.labels?.[name]?.trim()) warn('lint.label', `${name}: нет подписи @label`, target, command);
  };
  for (const [name, m] of targets.aggregates) {
    if (m.kind === 'Model') label(name, m.node && 'id' in m.node && m.node.id ? m.node.id : m);
  }
  const first = new Map                ();
  for (const ops of [targets.commands, targets.views]) for (const [key, op] of ops) {
    if (op.kind !== 'Operation') continue; // стандартные операции справочников
    const command = ops === targets.commands ? key : undefined;
    label(key, op.node?.id ?? op, command);
    const aggregate = key.split('.')[0];
    // @forbidden с той же ошибкой, что дал бы отказ по умолчанию: без него ничего не изменится
    const agg = ir.aggregates[aggregate], name = key.split('.')[1], cmd = command ? agg.commands[name] : undefined;
    if (cmd && (cmd.otherwise ?? agg.otherwise)) for (const [state, error] of Object.entries(cmd.forbidden ?? {})) {
      const { [state]: _, ...rest } = cmd.forbidden , d = decide({ ...agg, commands: { ...agg.commands, [name]: { ...cmd, forbidden: rest } } }, state, name);
      if (d.kind === 'otherwise' && d.error === error) warn('lint.redundant-forbidden', `${key}: @forbidden(${state}, ${error}) повторяет отказ по умолчанию (@otherwise)`,
        op.decorators.find(x => x.decorator.name === '$forbidden' || x.decorator.name === 'forbidden' && (x.args[0]?.jsValue       )?.value?.name === state)?.node ?? op, command);
    }
    // проверка, которая не может отказать после предыдущих: её ошибка недостижима
    for (const i of cmd ? redundantGuards(agg, cmd) : []) {
      const g = cmd .guards [i]       , site = `${key}.@guard#${i}`, written = (ir       ).checkWritten?.[site] ?? g.expr;
      warn('lint.redundant-guard', `${key}: проверка «${written}» (${g.error}) не может отказать: её условие уже гарантируют проверки до неё. Уберите её или поставьте раньше.`,
        op.decorators.find(x => x.decorator.name === 'guard' && x.args[0]?.jsValue === written)?.node ?? op, command);
    }
    for (const d of [...op.decorators].reverse()) {
      const kind = d.decorator.name;
      const value = d.args[0]?.jsValue;
      const expr = kind === 'branch' && value && typeof value === 'object' && 'when' in value
        ? value.when : kind === 'guard' || kind === 'filter' ? value : undefined;
      if (typeof expr !== 'string' || !expr.trim() || /^\w+$/.test(expr.trim())) continue;
      // одно условие в разной записи — повтор; параметр с тем же именем, но другого вида — нет
      const params = (agg.commands[name] ?? agg.views?.[name])?.params                                   ;
      const inputs = [...new Set([...expr.matchAll(/\binput\.(\w+)/g)].map(m => m[1]))].sort().map(p => `${p}:${params?.[p]?.type}`);
      const id = `${aggregate}:${inputs}:${normal(expr)}`;
      const prev = first.get(id);
      if (prev && prev !== key)
        warn('lint.repeated-condition', `${key}: условие «${expr}» есть и в ${prev}. Проверьте, подходит ли @rule.`, d.node ?? op, command);
      else first.set(id, key);
    }
  }
}
