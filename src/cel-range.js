// Диапазон целого выражения: может ли арифметика Go выйти за int64. Обычное целое модели — точное число JSON,
// ±(2^53 − 1): это проверяется на входе и до записи; int32 и int16 — свой диапазон, @bigint — весь int64.
// Операция, результат которой по этим границам всегда помещается в int64, печатается оператором Go; остальные —
// проверяемым вызовом (runtime/specrt/int64.go). Условия (b > 0 ? a / b : 0) границы не сужают: лишняя проверка безвредна.
                                            
                                     
import { INT64_MAX, INT64_MIN } from './bigint.js';
import { scenarioRange,            } from './lib.js';

                                     
export const INT64        = [INT64_MIN, INT64_MAX];
const EXACT        = [BigInt(Number.MIN_SAFE_INTEGER), BigInt(Number.MAX_SAFE_INTEGER)], SIZE        = [0n, 2n ** 40n], DAY        = [0n, 31n];   // size: длина списка или строки в памяти

const hull = (a       , b       )        => [a[0] < b[0] ? a[0] : b[0], a[1] > b[1] ? a[1] : b[1]];
const of = (vs          )        => [vs.reduce((a, b) => (b < a ? b : a)), vs.reduce((a, b) => (b > a ? b : a))];
const fits = (r       ) => r[0] >= INT64_MIN && r[1] <= INT64_MAX;
const clamp = (r       )        => [r[0] < INT64_MIN ? INT64_MIN : r[0], r[1] > INT64_MAX ? INT64_MAX : r[1]];
const zero = (r       ) => r[0] <= 0n && r[1] >= 0n;
const abs = (r       ) => of([r[0] < 0n ? -r[0] : r[0], r[1] < 0n ? -r[1] : r[1]])[1];

// Выражения @derived: их диапазон — по самому выражению. field — поле записи, модели, события или параметров.
                                                                                                                                            

const intOf = (t   )                                 => (t.k === 'int' ? t : t.k === 'ptr' || t.k === 'list' ? intOf(t.of) : undefined);
export const intArith = (n       ) => n.op === '-_' || (['+', '-', '*', '/', '%'].includes(n.op) && n.type.k === 'int');

export function createRanges(model            ) {
  const derived = new Map                                          ();
  // результат операции без ограничения int64 и может ли она отказать (выход за int64, делитель — ноль)
  function arith(n       , locals        )                                   {
    const [a, b] = n.children.map(c => range(c, locals));
    const made = (r       , extra = false) => ({ range: clamp(r), fails: extra || !fits(r) });
    switch (n.op) {
      case '-_': return made([-a[1], -a[0]]);
      case '+': return made([a[0] + b[0], a[1] + b[1]]);
      case '-': return made([a[0] - b[1], a[1] - b[0]]);
      case '*': return made(of([a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]]));
      case '/': {
        // делитель может быть нулём — по модулю частное не больше делимого
        if (zero(b)) { const m = abs(a); return made([-m, m], true); }
        return made(of([a[0] / b[0], a[0] / b[1], a[1] / b[0], a[1] / b[1], 0n]));
      }
      default: { const m = abs(b); return made([a[0] < 0n ? -m : 0n, a[1] > 0n ? m : 0n], zero(b)); }   // %: знак делимого
    }
  }
                                           
  // границы целого значения; у списка — его элементов
  function range(n       , locals        )        {
    const type = intOf(n.type);
    if (!type) return INT64;
    const c = n.children;
    if (intArith(n)) return arith(n, locals).range;
    switch (n.op) {
      case 'value': return typeof n.value === 'bigint' ? [n.value, n.value] : INT64;
      case 'id': return locals.get(n.name ) ?? INT64;
      case '.': {
        const owner = c[0].type.k === 'model' ? c[0].type.name : undefined;
        if (!owner) return INT64;
        if (n.member === 'derived') return ofDerived(owner, n.name ).range;
        const f = model.field(owner, n.name ), item = f?.type === 'list' ? f.of : f;
        return item?.type === 'int' ? scenarioRange(item) : INT64;
      }
      case '[]': return range(c[0], locals);
      case '?:': return hull(range(c[1], locals), range(c[2], locals));
      case '+': return hull(range(c[0], locals), range(c[1], locals));   // склейка списков
      case 'list': return c.length ? c.map(x => range(x, locals)).reduce(hull) : [0n, 0n];
      case 'call': return n.name === 'size' ? SIZE : n.name === 'dayOfMonth' ? DAY : n.name === 'sum' ? INT64 : EXACT;   // остальные — календарь: минуты, часы и дни
      case 'rcall': return n.name === 'filter' ? range(c[0], locals) : n.name === 'map' ? range(c[1], within(n, locals)) : INT64;
    }
    return INT64;
  }
  // переменная макроса целого типа — элемент списка
  const within = (n       , locals        )         =>
    n.local ? new Map([...locals].filter(([k]) => k !== n.local .name).concat(intOf(n.local.elem) ? [[n.local.name, range(n.children[0], locals)]] : [])) : locals;
  function ofDerived(aggregate        , name        ) {
    const key = `${aggregate}.${name}`;
    let r = derived.get(key);
    if (!r) {
      const n = model.derived(aggregate, name);
      derived.set(key, r = { range: range(n, new Map()), fails: fails(n, new Map()) });
    }
    return r;
  }
  // addMonths(date(now), n) при n в пределах тысячи лет из годов не выходит: такая граница сужает выборку в SQL
  const nearNow = (n       , locals        )          => {
    const [d, k] = n.children, [from, to] = range(k, locals);
    return d.op === 'call' && d.name === 'date' && d.children[0].op === 'id' && d.children[0].name === 'now' && !locals.has('now') && from >= -12000n && to <= 12000n;
  };
  // может ли вычисление выражения отказать из-за арифметики — самой или прочитанного @derived
  function fails(n       , locals         = new Map())          {
    if (intArith(n) && arith(n, locals).fails) return true;
    if (n.op === 'call' && (n.name === 'sum' || n.name === 'addMinutes')) return true;   // момент вне 0001–9999 годов
    if (n.op === 'call' && n.name === 'addMonths' && !nearNow(n, locals)) return true;       // дата вне 0001–9999 годов
    if (n.member === 'derived' && n.children[0].type.k === 'model' && ofDerived(n.children[0].type.name, n.name ).fails) return true;
    return n.children.some((x, i) => fails(x, n.local && i > 0 ? within(n, locals) : locals));
  }
  return { fails, within, checked: (n       , locals        ) => arith(n, locals).fails, derivedFails: (a        , d        ) => ofDerived(a, d).fails };
}
