// Каждое выражение CEL модели — с местом использования: владелец, операция, ветка, вид.
// Место — строка-ключ, устойчивая к порядку обхода: «Invoice.Pay#0.set.paid», «Invoice.@derived.remaining».
// Нужно для снимка поведения (scripts/baseline.ts) и общего разбора выражений: одно выражение
// может стоять в нескольких местах, и у каждого — своя область имён и свой ожидаемый тип.
import type { IR } from './lib.ts';

export type ExprSite = { site: string; expr: string };

export function exprSites(ir: IR): ExprSite[] {
  const out: ExprSite[] = [];
  const add = (site: string, expr: unknown) => { if (typeof expr === 'string') out.push({ site, expr }); };
  const rec = (site: string, obj?: Record<string, unknown>) => { for (const [k, v] of Object.entries(obj ?? {})) add(`${site}.${k}`, v); };
  for (const [an, a] of Object.entries<any>(ir.aggregates)) {
    for (const i of a.invariants ?? []) add(`${an}.@invariant.${i.id}`, i.expr);
    for (const i of a.checks ?? []) add(`${an}.@check.${i.id}`, i.expr);
    (a.uniqueBy ?? []).forEach((u: any, i: number) => add(`${an}.@uniqueBy#${i}.when`, u.when));
    (a.indexes ?? []).forEach((u: any, i: number) => add(`${an}.@indexBy#${i}.when`, u.when));
    rec(`${an}.@derived`, a.derived);
    rec(`${an}.@rule`, a.rules);
    (a.read?.guards ?? []).forEach((g: string, i: number) => add(`${an}.@readGuard#${i}`, g));
    for (const [cn, c] of Object.entries<any>(a.commands ?? {})) {
      const op = `${an}.${cn}`;
      (c.guards ?? []).forEach((g: any, i: number) => add(`${op}.@guard#${i}`, g.expr));
      add(`${op}.@factory.id`, c.factory?.id);
      for (const [ln, l] of Object.entries<any>(c.lets ?? {})) add(`${op}.@let.${ln}`, l.expr);
      for (const e of c.ensures ?? []) add(`${op}.@ensures.${e.id}`, e.expr);
      for (const [ev, fields] of Object.entries<any>(c.eventSet ?? {})) rec(`${op}.@eventField.${ev}`, fields);
      (c.branches ?? []).forEach((b: any, bi: number) => {
        const br = `${op}#${bi}`;
        add(`${br}.when`, b.when);
        rec(`${br}.set`, b.set);
        (b.creates ?? []).forEach((cr: any, ci: number) => {
          add(`${br}.creates#${ci}.items`, cr.items);
          add(`${br}.creates#${ci}.when`, cr.when);
          add(`${br}.creates#${ci}.id`, cr.id);
          rec(`${br}.creates#${ci}.set`, cr.set);
        });
        for (const key of ['invokes', 'invokesEach'])
          (b[key] ?? []).forEach((inv: any, ii: number) => {
            add(`${br}.${key}#${ii}.when`, inv.when);
            rec(`${br}.${key}#${ii}.args`, inv.args);
          });
      });
    }
    for (const [vn, v] of Object.entries<any>(a.views ?? {})) {
      const op = `${an}.${vn}`;
      (v.guards ?? []).forEach((g: any, i: number) => add(`${op}.@guard#${i}`, g.expr));
      add(`${op}.@filter`, v.filter);
      rec(`${op}.@project`, v.projection?.fields);
      add(`${op}.@project`, v.projection?.call);
      (v.summary?.keys ?? []).forEach((k: any, i: number) => add(`${op}.@groupBy#${i}`, k.expr));
      (v.summary?.totals ?? []).forEach((t: any, i: number) => {
        add(`${op}.total#${i}.expr`, t.expr);
        add(`${op}.total#${i}.weight`, t.weight);
        add(`${op}.total#${i}.cond`, t.cond);
      });
    }
  }
  for (const key of ['notify', 'unnotify'] as const)
    ((ir as any)[key] ?? []).forEach((n: any, i: number) => {
      for (const f of ['when', 'to', 'text', 'link', 'key']) add(`@${key}#${i}(${n.event}).${f}`, n[f]);
    });
  return out;
}
