// Устойчивые адреса проверок и веток (этап B). Место внутри инструментов — номер («Invoice.Pay.@guard#3», «Invoice.Pay#0»):
// он точен для одной модели, но вставка соседа его сдвигает. Всё, что живёт дольше одной модели, — исключения
// mutations.yaml, ссылки книги, повтор мутации — держится на адресе:
//   Invoice.Pay.@guard.<имя | ошибка>          Invoice.Pay.@guard.<параметр>.<ошибка>     Visit.@readGuard[.<имя>]
//   Invoice.Pay.@branch.<имя | статус | same | else>     (same — статус не меняется, else — ветка без условия)
// Адрес занят двумя — к нему добавляется отпечаток выражения («…NotYourPet~3f2a91»): исключение не достаётся соседу.
import { createHash } from 'node:crypto';
import { canonicalExpr } from './plan-diff.ts';
import type { IR } from './lib.ts';

type Item = { site: string; base: string; expr: string; param?: boolean };

const print = (expr: string) => {
  let text = expr;
  try { text = canonicalExpr(expr); } catch { /* не CEL — как записано */ }
  return createHash('sha256').update(text).digest('hex').slice(0, 6);
};

function groups(ir: IR): Item[][] {
  const out: Item[][] = [];
  const guards = (op: string, list: any[] | undefined) => out.push((list ?? []).map((g, i) => ({ site: `${op}.@guard#${i}`,
    base: `${op}.@guard.${g.param ? `${g.param}.${g.error}` : g.name ?? g.error}`, expr: g.expr, ...(g.param ? { param: true } : {}) })));
  for (const [an, a] of Object.entries<any>(ir.aggregates)) {
    out.push((a.read?.guards ?? []).map((expr: string, i: number) => {
      const name = a.read.guardNames?.[i];
      return { site: `${an}.@readGuard#${i}`, base: `${an}.@readGuard${name ? `.${name}` : ''}`, expr };
    }));
    for (const [vn, v] of Object.entries<any>(a.views ?? {})) guards(`${an}.${vn}`, v.guards);
    for (const [cn, c] of Object.entries<any>(a.commands)) {
      guards(`${an}.${cn}`, c.guards);
      out.push(c.branches.map((b: any, i: number) => ({ site: `${an}.${cn}#${i}`,
        base: `${an}.${cn}.@branch.${b.name ?? (b.when ? b.to ?? 'same' : 'else')}`, expr: b.when ?? '' })));
    }
  }
  return out;
}

// место -> адрес
export function siteAddresses(ir: IR): Map<string, string> {
  const res = new Map<string, string>();
  for (const items of groups(ir)) {
    const count = (xs: string[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m; };
    const bases = count(items.map(x => x.base)), seen = new Map<string, number>();
    for (const x of items) {
      const address = bases.get(x.base)! > 1 ? `${x.base}~${print(x.expr)}` : x.base;
      // одно и то же условие с той же ошибкой дважды: различить можно только порядком
      const n = (seen.get(address) ?? 0) + 1;
      seen.set(address, n);
      res.set(x.site, n > 1 ? `${address}.${n}` : address);
    }
  }
  return res;
}

// адреса, которые заняты двумя и которым поможет имя (ограничению параметра имя не дать — у него своя ошибка)
export function ambiguousAddresses(ir: IR): string[] {
  return groups(ir).flatMap(items => [...new Set(items.filter(x => !x.param).map(x => x.base))].filter(b => items.filter(x => x.base === b).length > 1));
}

// id мутации до 1.25 — с номером проверки или ветки; у мутаций Go (go-…) — номер внутри функции, он остаётся
const NUMBERED = /^(?!go-)([\w-]+:)(\w+\.@readGuard#\d+|\w+\.\w+\.@guard#\d+|\w+\.\w+#\d+)(.*)$/;
export const isNumbered = (id: string) => NUMBERED.test(id);
// перевод по номерам этой модели; нет такого места — undefined
export function addressId(ir: IR, id: string, map = siteAddresses(ir)): string | undefined {
  const m = NUMBERED.exec(id);
  if (!m) return id;
  const to = map.get(m[2]);
  return to && `${m[1]}${to}${m[3]}`;
}
