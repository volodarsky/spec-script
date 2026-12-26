// Каждое выражение CEL модели — с местом использования: владелец, операция, ветка, вид.
// Место — строка-ключ, устойчивая к порядку обхода: «Invoice.Pay#0.set.paid», «Invoice.@derived.remaining».
// Нужно для снимка поведения (scripts/baseline.ts) и общего разбора выражений: одно выражение
// может стоять в нескольких местах, и у каждого — своя область имён и свой ожидаемый тип.
                                   

                                                      

export function exprSites(ir    )             {
  const out             = [];
  const add = (site        , expr         ) => { if (typeof expr === 'string') out.push({ site, expr }); };
  const rec = (site        , obj                          ) => { for (const [k, v] of Object.entries(obj ?? {})) add(`${site}.${k}`, v); };
  for (const [an, a] of Object.entries     (ir.aggregates)) {
    for (const i of a.invariants ?? []) add(`${an}.@invariant.${i.id}`, i.expr);
    for (const i of a.checks ?? []) add(`${an}.@check.${i.id}`, i.expr);
    (a.uniqueBy ?? []).forEach((u     , i        ) => add(`${an}.@uniqueBy#${i}.when`, u.when));
    (a.indexes ?? []).forEach((u     , i        ) => add(`${an}.@indexBy#${i}.when`, u.when));
    rec(`${an}.@derived`, a.derived);
    rec(`${an}.@rule`, a.rules);
    (a.read?.guards ?? []).forEach((g        , i        ) => add(`${an}.@readGuard#${i}`, g));
    for (const [cn, c] of Object.entries     (a.commands ?? {})) {
      const op = `${an}.${cn}`;
      (c.guards ?? []).forEach((g     , i        ) => add(`${op}.@guard#${i}`, g.expr));
      add(`${op}.@factory.id`, c.factory?.id);
      for (const [ln, l] of Object.entries     (c.lets ?? {})) add(`${op}.@let.${ln}`, l.expr);
      for (const e of c.ensures ?? []) add(`${op}.@ensures.${e.id}`, e.expr);
      for (const [ev, fields] of Object.entries     (c.eventSet ?? {})) rec(`${op}.@eventField.${ev}`, fields);
      (c.branches ?? []).forEach((b     , bi        ) => {
        const br = `${op}#${bi}`;
        add(`${br}.when`, b.when);
        rec(`${br}.set`, b.set);
        (b.creates ?? []).forEach((cr     , ci        ) => {
          add(`${br}.creates#${ci}.items`, cr.items);
          add(`${br}.creates#${ci}.when`, cr.when);
          add(`${br}.creates#${ci}.id`, cr.id);
          rec(`${br}.creates#${ci}.set`, cr.set);
        });
        for (const key of ['invokes', 'invokesEach'])
          (b[key] ?? []).forEach((inv     , ii        ) => {
            add(`${br}.${key}#${ii}.when`, inv.when);
            rec(`${br}.${key}#${ii}.args`, inv.args);
          });
      });
    }
    for (const [vn, v] of Object.entries     (a.views ?? {})) {
      const op = `${an}.${vn}`;
      (v.guards ?? []).forEach((g     , i        ) => add(`${op}.@guard#${i}`, g.expr));
      add(`${op}.@filter`, v.filter);
      rec(`${op}.@project`, v.projection?.fields);
      add(`${op}.@project`, v.projection?.call);
      (v.summary?.keys ?? []).forEach((k     , i        ) => add(`${op}.@groupBy#${i}`, k.expr));
      (v.summary?.totals ?? []).forEach((t     , i        ) => {
        add(`${op}.total#${i}.expr`, t.expr);
        add(`${op}.total#${i}.weight`, t.weight);
        add(`${op}.total#${i}.cond`, t.cond);
      });
    }
  }
  for (const key of ['notify', 'unnotify']         )
    ((ir       )[key] ?? []).forEach((n     , i        ) => {
      for (const f of ['when', 'to', 'text', 'link', 'key']) add(`@${key}#${i}(${n.event}).${f}`, n[f]);
    });
  return out;
}
