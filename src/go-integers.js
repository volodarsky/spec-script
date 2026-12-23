// Проверки диапазона JSON по типам IR. Для @bigint формат строковый.
// Числа и вложенные строки проверяются до записи или выдачи результата.
import { cg, ir, q, RT, RET, LOAD, guarded } from './go-ctx.js';
import { pascal } from './cel-go.js';
import { jsonInteger } from './bigint.js';
                                      

                                    
const value = (f       , expr        ) => f.optional ? `${RT}.Deref(${expr})` : expr;
function safe(f       , expr        ) {
  if (!jsonInteger(f)) return;
  return f.type === 'list' ? `${RT}.SafeIntegers(${expr})` : `${RT}.SafeInteger(${value(f, expr)})`;
}

// Обычный параметр за пределами точности — ошибка ввода. int16 и int32
// у команд уже ограничены более узким диапазоном.
export function checkInputIntegers(fields        , indent        , command         ) {
  let s = '';
  for (const [k, f] of Object.entries(fields)) {
    if (command && f.bits) continue;
    const ok = safe(f, `in.${pascal(k)}`);
    if (ok) s += `${indent}if !${ok} {\n${indent}\treturn ${command ? 'nil, ' : ''}${RT}.Invalid(${q(k)}, "integerRange")\n${indent}}\n`;
  }
  return s;
}

// Замыкание по вложенным моделям, в том числе спискам. Не порождаем
// проверок там, где ни на одном уровне нет обычного целого.
const records = new Map                ([
  ...Object.entries(ir.types), ...Object.entries(ir.events),
  ...Object.entries(ir.aggregates).map(([name, a]) => [name, a.fields]         ),
]);
const checked = new Set        ();
const nested = (f       ) => (f.type === 'list' ? f.of : f)?.model;
const derived = new Map                  ();
// остальные вычисляемые поля, у которых может отказать арифметика (@bigint, логические): отказ — до записи и выдачи
const failing = new Map                  ();
for (const [name, a] of Object.entries(ir.aggregates)) {
  const keys = Object.keys(a.derived ?? {}).filter(k => {
    const t = cg.derivedType(name, k);
    return t.k === 'int' && !t.big;
  });
  if (keys.length) {
    derived.set(name, keys);
    checked.add(name);
  }
  const rest = Object.keys(a.derived ?? {}).filter(k => !keys.includes(k) && cg.derivedFails(name, k));
  if (rest.length) {
    failing.set(name, rest);
    checked.add(name);
  }
}
for (const [name, fields] of records)
  if (Object.values(fields).some(jsonInteger)) checked.add(name);
for (let size = -1; size !== checked.size;) {
  size = checked.size;
  for (const [name, fields] of records)
    if (Object.values(fields).some(f => checked.has(nested(f) ?? ''))) checked.add(name);
}

// Не занимать имя модели или её уже существующего Check<Агрегат>.
const functions = new Map                ();
for (const name of checked) {
  let suffix = name + 'Integers';
  while (records.has('Check' + suffix) || ir.aggregates[suffix] || ir.enums['Check' + suffix]) suffix += 'Range';
  functions.set(name, 'Check' + suffix);
}
export const integerCheck = (name        ) => functions.get(name);

function invariant(name        , k        , ok        ) {
  return `\tif !${ok} {\n\t\treturn &${RT}.InvariantError{Aggregate: ${q(name)}, ID: ${q('range-' + k)}}\n\t}\n`;
}

export function emitIntegerChecks() {
  let out = '';
  for (const [name, fields] of records) {
    const agg = ir.aggregates[name], check = integerCheck(name);
    if (check) {
      const start = out.length;
      out += `// ${check} проверяет точность целых в ${name}.\nfunc ${check}(x ${agg ? '*' : ''}${name}) ${RET} {\n${LOAD}`;
      for (const [k, f] of Object.entries(fields)) {
        const expr = `x.${pascal(k)}`, ok = safe(f, expr);
        if (ok) out += invariant(name, k, ok);
        const child = integerCheck(nested(f) ?? '');
        if (!child) continue;
        const list = f.type === 'list';
        if (list) out += `\tfor _, item := range ${expr} {\n`;
        else if (f.optional) out += `\tif ${expr} != nil {\n`;
        out += `\tif err := ${child}(${list ? 'item' : f.optional ? '*' + expr : expr}); err != nil {\n\t\treturn err\n\t}\n`;
        if (list || f.optional) out += '\t}\n';
      }
      // Ответ команды содержит @derived. Отказ после фиксации уже не откатит команду.
      for (const k of derived.get(name) ?? [])
        out += invariant(name, k, `${RT}.SafeInteger(x.${pascal(k)}())`);
      for (const k of failing.get(name) ?? []) out += `\t_ = x.${pascal(k)}() // арифметика — без переполнения\n`;
      out += '\treturn nil\n}\n\n';
      out = out.slice(0, start) + guarded(out.slice(start), { t: '\t', named: '(err_ error)', plain: 'error', err: 'err_', needs: [], aggregate: name });
    }
  }
  return out;
}
