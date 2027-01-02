// Замечания к модели (model.remark): не ошибки сценариев, но стоит посмотреть.
import { branchesOf, createsOf,                      } from '../lib.js';
import { dependencies, freeIdentifiers, visitAggregate } from '../dependencies.js';
import { scopedExpressions } from '../expr-scope.js';
import { withInputs } from '../cel-go.js';
import { createCelTyped } from '../cel-typed.js';
import { expandRules } from '../rules.js';
import { ambiguousAddresses } from '../addresses.js';
import { widerLists } from './list-access.js';
import { eventFieldSources } from '../events.js';

// early — замечания, найденные при прогоне сценариев.
export function remarks(ir    , kinds                        , early          )           {
  // ---------- замечания: не ошибки сценариев, но стоит посмотреть ----------
  const remarks           = [...early];
  // числовые ключи: id агрегата в тексте уведомления — человеку покажется число или UUID, а не номер
  {
    const idFields = (ev        )           => Object.entries     ((ir       ).events?.[ev] ?? {}).filter(([f, fd]) => {
      const ref = typeof fd?.type === 'string' && fd.type.startsWith('ref:') ? fd.type.slice(4) : undefined;
      const byName = Object.keys(ir.aggregates).find(a => f === a[0].toLowerCase() + a.slice(1) + 'Id');
      const t = ref ?? byName;
      return !!t && kinds[t] !== undefined && kinds[t] !== 'text';
    }).map(([f]) => f);
    const noteIds = ((ir       ).notify ?? []).flatMap((n     ) => idFields(n.event)
      .filter(f => dependencies(n.text).paths.has(`event.${f}`))
      .map(f => `${n.event}: в тексте — event.${f}: получатель увидит ${kinds[Object.keys(ir.aggregates).find(a => f === a[0].toLowerCase() + a.slice(1) + 'Id') ?? ''] === 'uuid' ? 'UUID' : 'ключ из базы'}, а не номер для людей`));
    noteIds.forEach((w        ) => remarks.push(`уведомление ${w}`));
    // вычисляемый id при числовых ключах: id задаёт база. Если он не давал создать второй такой же агрегат — нужна уникальность
    for (const [an, a] of Object.entries     (ir.aggregates)) if (kinds[an] !== 'text' && !a.key && (ir       ).workCalendar !== an)
      for (const [cn, c] of Object.entries     (a.commands)) if (c.factory?.id) remarks.push(`${an}.${cn}: @factory id — при числовых ключах id задаёт база: уберите id; если он не давал создать второй такой же агрегат — @uniqueBy`);
    for (const [an, a] of Object.entries     (ir.aggregates)) for (const [cn, c] of Object.entries     (a.commands))
      for (const cr of branchesOf(c).flatMap(createsOf)) if (cr.id && kinds[cr.aggregate] !== 'text' && !(ir.aggregates[cr.aggregate]       ).key && (ir       ).workCalendar !== cr.aggregate)
        remarks.push(`${an}.${cn}: creates.id — при числовых ключах id задаёт база: уберите id (ссылка на созданного — backlink); если он не давал создать второй такой же — @uniqueBy`);
  }
  // общий справочник: один код в нескольких enum назван по-разному — в таблице одно название
  const dictConflicts = Object.values     (ir.aggregates).flatMap(a => a.dictionary?.conflicts ?? []);
  dictConflicts.forEach(w => remarks.push(`справочник ${w}`));
  // набор значений (json): правила читают его ключи — это поля, которые модель знает по имени (в конфигурации — «системные»)
  for (const [an, a] of Object.entries     (ir.aggregates)) for (const [f, fd] of Object.entries     (a.fields)) if (fd.type === 'json') {
    const keys = new Set        (), prefix = `self.${f}.`;
    visitAggregate(a, e => {
      for (const p of dependencies(e).paths) if (p.startsWith(prefix)) keys.add(p.slice(prefix.length).split('.')[0]);
    });
    if (keys.size) remarks.push(`${an}.${f}: правила читают ключи ${[...keys].join(', ')} — их состав задаёт конфигурация, а не модель: держите их «системными»`);
  }
  // @rule со значением не bool (число, строка), которое читает ровно одна команда: это её вычисление — @let.
  // Две команды и больше — @let пришлось бы копировать; другое правило, представление, @derived и правила агрегата @let не видят (#5).
  {
    let typed                                               , sites                                                  ;
    for (const [an, a] of Object.entries     (ir.aggregates)) for (const [rn, r] of Object.entries     (a.rules ?? {})) {
      const reads = (e        ) => { try { return freeIdentifiers(e).some(x => x.name === rn); } catch { return false; } };
      if (Object.entries     (a.rules).some(([other, x]) => other !== rn && reads(x.expr))) continue;
      sites ??= scopedExpressions(ir);
      // места использования: в них та же область имён, что у правила при подстановке
      const uses = sites.filter(s => s.owner.aggregate === an && (() => {
        const original = (s.owner.kind === 'command' ? a.commands[s.owner.name ]?.letSrc?.[s.expr] : undefined) ?? (ir       ).exprSrc?.[an]?.[s.expr] ?? s.expr;
        return reads(original);
      })());
      const use = uses[0];
      if (!use || uses.some(s => s.owner.kind !== 'command' && s.owner.kind !== 'let')) continue;
      if (new Set(uses.map(s => s.owner.name .split('.')[0])).size > 1) continue;   // у @let имя места — «Команда.имя»
      typed ??= createCelTyped(withInputs(ir));
      let t;
      try { t = typed.resolve(expandRules(r.expr, a.rules), use.scope).type; } catch { continue; }
      if (t.k !== 'bool') remarks.push(`${an}: @rule «${rn}» — значение (${typed.show(t)}), а не условие: вычисление в команде записывают @let (имя, тип и подпись — в «Расчёте» команды)`);
    }
  }
  remarks.push(...widerLists(ir));
  // обязательное поле события из необязательного: значения может не быть, и получатель увидит нулевое (#20). Молчим, где
  // значение явно есть: его пишет ветка или проверяют команда, ветка либо инвариант агрегата
  const empty = new Map                     ();
  for (const [an, a] of Object.entries     (ir.aggregates)) for (const [cn, c] of Object.entries     (a.commands)) for (const s of eventFieldSources(ir, an, cn)) {
    if ((s.source !== 'field' && s.source !== 'input') || (ir       ).events[s.event][s.field].optional) continue;
    const about = ir.aggregates[s.about]       , b = c.branches[s.branch], from = s.source === 'field' ? about.fields[s.name ] : c.params[s.name ];
    if (!from.optional) continue;
    const path = s.source === 'field' ? `self.${s.name}` : `input.${s.name}`;
    const written = s.source === 'field' && (s.created ? createsOf(b).some(cr => cr.aggregate === s.about && (s.name  in (cr.set ?? {}) || cr.link === s.name || cr.copy?.includes(s.name ))) : s.name  in (b.set ?? {}) || createsOf(b).some(cr => cr.backlink === s.name));
    const known = [b.when, ...(c.guards ?? []).map((g     ) => g.expr), ...(about.invariants ?? []).map((i     ) => i.expr)].some(e => e?.includes(`has(${path})`));
    if (written || known) continue;
    const key = `${s.event}.${s.field}`, source = s.source === 'field' ? `${s.about}.${s.name}` : `параметр ${s.name}`;
    (empty.get(`${key}|${source}`) ?? empty.set(`${key}|${source}`, new Set()).get(`${key}|${source}`) ).add(`${an}.${cn}`);
  }
  for (const [k, cmds] of empty) {
    const [field, source] = k.split('|');
    remarks.push(`событие ${field}: поле обязательное, а источник (${source}) — нет: без значения уйдёт нулевое ("" или 0). Сделайте поле события необязательным или заполните его @eventField (${[...cmds].join(', ')})`);
  }
  // адрес занят двумя: держится на отпечатке выражения и меняется вместе с ним
  for (const address of ambiguousAddresses(ir)) {
    const how = address.includes('.@branch.') ? '@branch(#{ name: "…", … })' : address.includes('@readGuard') ? '@readGuard("…", "имя")' : '@guard("…", Ошибка, "имя")';
    remarks.push(`${address}: один адрес у нескольких ${address.includes('.@branch.') ? 'веток' : 'проверок'} — дайте им имена: ${how}; без имени ссылки и исключения mutations.yaml меняются вместе с выражением`);
  }
  for (const address of ambiguousAddresses(ir, true))
    remarks.push(`${address}: один адрес у нескольких ограничений параметра — дайте им разные ошибки или сделайте одно ограничение; иначе ссылки и исключения mutations.yaml меняются вместе с выражением`);
  return remarks;
}
