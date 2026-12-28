// Числа внешних файлов без округления (R1 плана 1.89). JSON.parse и обычный разбор YAML дают number: 9007199254740993 становится
// 9007199254740992, и сверка двух разных значений говорит «сошлось». Здесь число берётся по цифрам записи: целое — number, если оно
// точно представимо, иначе bigint; дробь — number, если его десятичная запись та же; прочее — Inexact: молча оно не округляется.
import { LineCounter, parseDocument, visit } from 'yaml';
import { canonInt } from './bigint.js';

const DIGITS = 1000;   // длиннее — не число контракта: 1e999999999 не разворачивается
/** Число, которого без потерь не представить: только исходная запись. */
export class Inexact {
           source        ;
  constructor(source        ) { this.source = source; }
  toJSON() { return (JSON       ).rawJSON(this.source); }
}
/** Цифры и порядок без лишних нулей: у 1, 1.0 и 10e-1 — одни. Слишком длинное — undefined. */
function decimal(source        )                                                            {
  const m = /^([+-]?)(\d*)\.?(\d*)(?:[eE]([+-]?\d+))?$/.exec(source);
  if (!m || source.length > DIGITS + 20) return undefined;
  const all = (m[2] + m[3]).replace(/^0+/, ''), digits = all.replace(/0+$/, '');
  if (!digits) return { sign: '', digits: '', exp: 0 };
  const exp = Number(m[4] ?? 0) - m[3].length + all.length - digits.length;
  return Math.abs(exp) + digits.length > DIGITS ? undefined : { sign: m[1] === '-' ? '-' : '', digits, exp };
}
export function exactNumber(source        )                            {
  const d = decimal(source);
  if (!d) return new Inexact(source);
  if (d.exp >= 0) return canonInt(BigInt(`${d.sign}${d.digits || '0'}${'0'.repeat(d.exp)}`));
  const n = Number(source), back = decimal(String(n));
  return back && back.sign === d.sign && back.digits === d.digits && back.exp === d.exp ? n : new Inexact(source);
}

/** JSON чужого документа: числа — по записи. */
export const parseJsonNumbers = (text        )      => JSON.parse(text, (_k, v, ctx                      ) =>
  typeof v === 'number' && ctx?.source !== undefined ? exactNumber(ctx.source) : v);

/** YAML с данными модели: числа — по записи; число, которое не сохранить точно, — ошибка с местом. */
export function parseYamlExact(text        )      {
  const lines = new LineCounter(), d = parseDocument(text, { lineCounter: lines, intAsBigInt: true });
  if (d.errors.length) throw d.errors[0];
  visit(d, { Scalar(_key, node) {
    if (typeof node.value === 'bigint') { node.value = canonInt(node.value); return; }
    if (typeof node.value !== 'number' || !Number.isFinite(node.value) && !/\d/.test(node.source ?? '')) return;   // .inf, .nan — не числа по цифрам
    const x = exactNumber(node.source ?? String(node.value));
    if (x instanceof Inexact) throw new Error(`строка ${lines.linePos(node.range [0]).line}: число ${x.source} не сохранить точно — запишите строкой в кавычках`);
    node.value = x;
  } });
  return d.toJS();
}
