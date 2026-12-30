// Имена методов сервиса в сгенерированном Go (R05): команда и представление — методы того же сервиса, что общая часть
// Base (поля и методы) и производные методы команд и представлений. Занятые имена — по тем же условиям, что у
// генератора (emit-go.ts, emit-go-notify.ts, emit-go-views.ts, go-plan.ts): метода нет — имя свободно.

import { withinEnabled } from './resources.js';
                                   
import { hasNotify, goPlural } from './cel-go.js';
import { expressionIndex } from './expr-scope.js';
import { allowedEnabled } from './http.js';
import { policyEnabled } from './policy.js';
import { domainPlan } from './go-plan.js';
import { branchEmissions } from './events.js';
                                        

// время команды (now) в выражениях модели: тогда у Base есть NowMoment (go-ctx.ts: USES_NOW)
export function usesNow(ir    , X = expressionIndex(ir))          {
  // постусловия — тоже (R09): команда читает часы и для них
  // условия чтения (@readGuard) — тоже (#2): чтение по id читает часы
  return X.where(x => x.owner.kind === 'notify' || x.owner.kind === 'ensures' || x.owner.kind === 'read').usesNow || Object.entries     (ir.aggregates).some(([an, a]) =>
    Object.keys(a.commands).some(c => X.command(an, c).usesNow) ||
    Object.keys(a.views ?? {}).some(v => X.where(x => x.owner.kind === 'view' && x.owner.aggregate === an && x.owner.name === v).usesNow));
}

// Читает ли часы операция сценария (R53: дата без времени в at — ошибка только для такой операции).
// Команда — с командами, вызванными по цепочке (@invokes, @invokesEach), их @let и @ensures и уведомлениями (@notify,
// @unnotify) на события, которые публикуют эти команды (emits и creates.emits любой ветки). Представление — его условия и выборка. Чтение по id — @readGuard агрегата. Неизвестная операция — да.
export function operationUsesNow(ir    , op                           , name        , X = expressionIndex(ir))          {
  const aggs = Object.entries     (ir.aggregates);
  if (op === 'read') return !ir.aggregates[name] || X.where(x => x.owner.kind === 'read' && x.owner.aggregate === name).usesNow;
  if (op === 'query') {
    const owner = aggs.find(([, a]) => a.views?.[name]);
    return !owner || X.where(x => x.owner.kind === 'view' && x.owner.aggregate === owner[0] && x.owner.name === name).usesNow;
  }
  const start = aggs.find(([, a]) => a.commands[name]);
  if (!start) return true;
  const events = new Set        ();
  const seen = new Set        (), todo                     = [[start[0], name]];
  while (todo.length) {
    const [an, cn] = todo.pop() ;
    if (seen.has(`${an}.${cn}`)) continue;
    seen.add(`${an}.${cn}`);
    const a = ir.aggregates[an], c = a?.commands[cn];
    if (!c) return true;
    if (X.command(an, cn).usesNow || X.where(x => (x.owner.kind === 'let' || x.owner.kind === 'ensures') && x.owner.aggregate === an
      && String(x.owner.name).startsWith(`${cn}.`)).usesNow) return true;
    for (const b of c.branches) for (const e of branchEmissions(an, b)) events.add(e.event);
    for (const b of c.branches) for (const inv of [...(b.invokes ?? []), ...(b.invokesEach ?? [])]         ) {
      const rel = { ...(a.relations ?? {}), ...(c.relations ?? {}) }[inv.relation];
      if (!rel) return true;
      todo.push([rel.aggregate, inv.command]);
    }
  }
  return X.where(x => x.owner.kind === 'notify' && events.has(String(x.owner.event))).usesNow;
}

// имя → чем занято; поля Base (UOW, IDs, Fx, Clock), In и Now — всегда
export function serviceMembers(ir    , profile         )                      {
  const taken = new Map                ();
  const base = (...names          ) => { for (const n of names) taken.set(n, 'поле или метод сервиса'); };
  base('Base', 'UOW', 'IDs', 'Fx', 'Clock', 'In', 'SetClock', 'Now');
  if (policyEnabled(profile)) base('Policy', 'SetPolicy', 'Permit', 'KeepAllowed');
  if (Object.keys((ir       ).rules ?? {}).length) base('SetRules');
  if (usesNow(ir)) base('NowMoment');
  if (allowedEnabled(profile)) base('Together', 'ReadTx');
  if (withinEnabled(profile)) base('WithinCommand', 'Within');
  if (profile.journal === true) base('Refused', 'JournalAfter', 'JournalOf', 'JournalBefore');
  if (hasNotify(ir)) base('Notify', 'Notifications', 'NotificationsBefore');
  const allowed = allowedEnabled(profile);
  for (const n of Object.keys(ir.aggregates)) base(`Get${n}`, `Read${n}`, ...(allowed ? [`Allowed${n}`] : []));
  // производные: вызов между пакетами — …Tx (go-plan.ts), представление целиком при @page — …All, @count — …Count
  const plan = domainPlan(ir);
  for (const [an, a] of Object.entries     (ir.aggregates)) {
    for (const cn of Object.keys(a.commands)) {
      const m = plan.transaction(an, cn);
      if (m.cross) taken.set(m.method, `метод команды ${cn}`);
    }
    for (const [vn, v] of Object.entries     (a.views ?? {})) {
      if (v.page) taken.set(`${vn}All`, `метод представления ${vn}`);
      if (v.count) taken.set(`${vn}Count`, `метод представления ${vn}`);
    }
  }
  return taken;
}

// команды и представления с занятыми именами: сообщение и узел модели (targets из buildIR)
export function serviceNameProblems(ir    , profile         )                                                                                            {
  const taken = serviceMembers(ir, profile), out = [];
  for (const [an, a] of Object.entries     (ir.aggregates))
    for (const [kind, names] of [['команда', Object.keys(a.commands)], ['представление', Object.keys(a.views ?? {})]]         )
      for (const n of names) {
        const why = taken.get(n);
        if (why) out.push({ aggregate: an, name: n, kind, message: `${an}.${n}: ${kind} — имя занято в Go (${why}): назовите иначе` });
      }
  return out;
}

// Отказ генератора Go (emit-go.ts --dry), понятный модели (R14): повтор имени в пакете domain — с местами модели,
// которые его дают; прочее — текстом генератора. check запускает генератор, чтобы «check прошёл, gen отказал» не было.
export function generatorRefusal(ir    , raw        )         {
  const dup = /повторное объявление domain\.(\w+)/.exec(raw)?.[1];
  if (!dup) return raw;
  const from           = [];
  for (const [an, a] of Object.entries     (ir.aggregates)) {
    if (an === dup) from.push(`агрегат ${an}`);
    for (const cn of Object.keys(a.commands)) if (`${cn}Input` === dup) from.push(`команда ${an}.${cn}`);
    for (const vn of Object.keys(a.views ?? {}))
      if (['Input', 'Query', 'Sortable', 'Default', 'SortValue', 'Cursor'].some(s => `${vn}${s}` === dup)) from.push(`представление ${an}.${vn}`);
  }
  for (const e of Object.keys((ir       ).events ?? {})) if (e === dup) from.push(`событие ${e}`);
  for (const t of Object.keys((ir       ).types ?? {})) if (t === dup) from.push(`модель ${t}`);
  for (const e of Object.keys((ir       ).enums ?? {})) if (e === dup) from.push(`enum ${e}`);
  for (const e of (ir       ).errors ?? []) if (`Err${e}` === dup) from.push(`ошибка ${e}`);
  return `имя domain.${dup} в Go получают ${from.length > 1 ? from.join(' и ') : from[0] ?? 'два объявления'} — в пакете domain оно одно на всю модель: переименуйте одно из них`;
}

// Методы Store (zz_ports.go): у агрегата — <Агрегат во множественном числе>(), у служебных частей — Outbox(),
// Notifications() (уведомления), Journal() (журнал), Numbers() (@number). Совпадение — служебного или двух агрегатов
// с одним множественным числом (R37) — Go не соберётся (R15);
// Store — контракт, поэтому агрегат называется иначе.
export function storeNameProblems(ir    , profile         )                                           {
  const used                     = [['Outbox', 'outbox событий']];
  if (hasNotify(ir)) used.push(['Notifications', 'уведомления (@notify)']);
  if (profile.journal === true) used.push(['Journal', 'журнал (profile: journal)']);
  if (Object.values     (ir.aggregates).some(a => Object.values     (a.fields).some(f => f.number))) used.push(['Numbers', 'номера @number']);
  const out = [];
  const byMethod = new Map                ();   // метод Store → первый агрегат, который его получил
  for (const an of Object.keys(ir.aggregates)) {
    const method = goPlural(an), m = used.find(([n]) => n === method);
    if (m) out.push({ aggregate: an, message: `${an}: хранилище в Go — метод Store.${m[0]}() уже занят (${m[1]}): назовите агрегат иначе` });
    // два агрегата с одним множественным числом (Policy и Policie → Policies) — один метод на двоих (R37);
    // ошибка — одна, у второго по порядку; экспортируемые методы не переименовываются
    const first = byMethod.get(method);
    if (first) out.push({ aggregate: an, message: `${an}: хранилище в Go — метод Store.${method}() получают агрегаты ${first} и ${an}: назовите один из них иначе` });
    else byMethod.set(method, an);
  }
  return out;
}
