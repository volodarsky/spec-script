// Имена методов сервиса в сгенерированном Go (R05): команда и представление — методы того же сервиса, что общая часть
// Base (поля и методы) и производные методы команд и представлений. Занятые имена — по тем же условиям, что у
// генератора (emit-go.ts, emit-go-notify.ts, emit-go-views.ts, go-plan.ts): метода нет — имя свободно.

                                   
import { hasNotify } from './cel-go.js';
import { expressionIndex } from './expr-scope.js';
import { allowedEnabled } from './http.js';
import { domainPlan } from './go-plan.js';
                                        

// время команды (now) в выражениях модели: тогда у Base есть NowMoment (go-ctx.ts: USES_NOW)
export function usesNow(ir    , X = expressionIndex(ir))          {
  // постусловия — тоже (R09): команда читает часы и для них
  return X.where(x => x.owner.kind === 'notify' || x.owner.kind === 'ensures').usesNow || Object.entries     (ir.aggregates).some(([an, a]) =>
    Object.keys(a.commands).some(c => X.command(an, c).usesNow) ||
    Object.keys(a.views ?? {}).some(v => X.where(x => x.owner.kind === 'view' && x.owner.aggregate === an && x.owner.name === v).usesNow));
}

// имя → чем занято; поля Base (UOW, IDs, Fx, Clock), In и Now — всегда
export function serviceMembers(ir    , profile         )                      {
  const taken = new Map                ();
  const base = (...names          ) => { for (const n of names) taken.set(n, 'поле или метод сервиса'); };
  base('Base', 'UOW', 'IDs', 'Fx', 'Clock', 'In', 'SetClock', 'Now');
  if (Object.keys((ir       ).rules ?? {}).length) base('SetRules');
  if (usesNow(ir)) base('NowMoment');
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
