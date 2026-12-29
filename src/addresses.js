// Устойчивые адреса проверок и веток (этап B). Место внутри инструментов — номер («Invoice.Pay.@guard#3», «Invoice.Pay#0»):
// он точен для одной модели, но вставка соседа его сдвигает. Всё, что живёт дольше одной модели, — исключения
// mutations.yaml, ссылки книги, повтор мутации — держится на адресе:
//   Invoice.Pay.@guard.<имя | ошибка>          Invoice.Pay.@guard.<параметр>.<ошибка>     Visit.@readGuard[.<имя>]
//   Invoice.Pay.@guard.<параметр>.<вид>.<ошибка>          (у параметра два ограничения с одной ошибкой: hour.atLeast.BadHour)
//   Invoice.Pay.@branch.<имя | статус | same | else>     (same — статус не меняется, else — ветка без условия)
// Адрес занят двумя — к нему добавляется отпечаток выражения («…NotYourPet~3f2a91»): исключение не достаётся соседу.
import { createHash } from 'node:crypto';
import { canonicalExpr } from './plan-diff.js';
                                   

                                                                                              // former — основа адреса до 1.81.0

const print = (expr        ) => {
  let text = expr;
  try { text = canonicalExpr(expr); } catch { /* не CEL — как записано */ }
  return createHash('sha256').update(text).digest('hex').slice(0, 6);
};

function groups(ir    )           {
  const out           = [];
  const guards = (op        , o     ) => {
    const list = (o.guards ?? [])                                                                    , nth = new Map                ();
    out.push(list.map((g, i) => {
      const site = `${op}.@guard#${i}`;
      if (!g.param) return { site, base: `${op}.@guard.${g.name ?? g.error}`, expr: g.expr };
      // ограничения параметра стоят в проверках в том же порядке, что в описании параметра: там записан вид
      const n = nth.get(g.param) ?? 0, plain = `${op}.@guard.${g.param}.${g.error}`, kind = o.params?.[g.param]?.checks?.[n]?.kind;
      nth.set(g.param, n + 1);
      const twin = kind && list.some(x => x !== g && x.param === g.param && x.error === g.error);
      return { site, base: twin ? `${op}.@guard.${g.param}.${kind}.${g.error}` : plain, expr: g.expr, param: true, ...(twin ? { former: plain } : {}) };
    }));
  };
  for (const [an, a] of Object.entries     (ir.aggregates)) {
    out.push((a.read?.guards ?? []).map((expr        , i        ) => {
      const name = a.read.guardNames?.[i];
      return { site: `${an}.@readGuard#${i}`, base: `${an}.@readGuard${name ? `.${name}` : ''}`, expr };
    }));
    for (const [vn, v] of Object.entries     (a.views ?? {})) guards(`${an}.${vn}`, v);
    for (const [cn, c] of Object.entries     (a.commands)) {
      guards(`${an}.${cn}`, c);
      out.push(c.branches.map((b     , i        ) => ({ site: `${an}.${cn}#${i}`,
        base: `${an}.${cn}.@branch.${b.name ?? (b.when ? b.to ?? 'same' : 'else')}`, expr: b.when ?? '' })));
    }
  }
  return out;
}

// место -> адрес
export function siteAddresses(ir    )                      {
  const res = new Map                ();
  for (const items of groups(ir)) {
    const count = (xs          ) => { const m = new Map                (); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m; };
    const bases = count(items.map(x => x.base)), seen = new Map                ();
    for (const x of items) {
      const address = bases.get(x.base)  > 1 ? `${x.base}~${print(x.expr)}` : x.base;
      // одно и то же условие с той же ошибкой дважды: различить можно только порядком
      const n = (seen.get(address) ?? 0) + 1;
      seen.set(address, n);
      res.set(x.site, n > 1 ? `${address}.${n}` : address);
    }
  }
  return res;
}

// адреса, которые заняты двумя. Проверке и ветке поможет имя, ограничению параметра (param) — своя ошибка: имени у него нет
export function ambiguousAddresses(ir    , param = false)           {
  return groups(ir).flatMap(items => [...new Set(items.filter(x => !!x.param === param).map(x => x.base))].filter(b => items.filter(x => x.base === b).length > 1));
}

// адрес с отпечатком до 1.81.0 → нынешний, с видом ограничения
export function formerAddresses(ir    )                      {
  const now = siteAddresses(ir);
  return new Map(groups(ir).flat().filter(x => x.former).map(x => [`${x.former}~${print(x.expr)}`, now.get(x.site) ]));
}

// id мутации до 1.25 — с номером проверки или ветки; у мутаций Go (go-…) — номер внутри функции, он остаётся
const NUMBERED = /^(?!go-)([\w-]+:)(\w+\.@readGuard#\d+|\w+\.\w+\.@guard#\d+|\w+\.\w+#\d+)(.*)$/;
export const isNumbered = (id        ) => NUMBERED.test(id);
// перевод по номерам этой модели; нет такого места — undefined
export function addressId(ir    , id        , map = siteAddresses(ir))                     {
  const m = NUMBERED.exec(id);
  if (!m) return movedId(id, formerAddresses(ir)) ?? id;
  const to = map.get(m[2]);
  return to && `${m[1]}${to}${m[3]}`;
}
// id мутации с адресом до 1.81.0 (formerAddresses); нет — undefined
export function movedId(id        , former                     )                     {
  const m = /^([\w-]+:)([^:]*~[0-9a-f]{6})(.*)$/.exec(id), to = m && !id.startsWith('go-') ? former.get(m[2]) : undefined;
  return to && `${m [1]}${to}${m [3]}`;
}
