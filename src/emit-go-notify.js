// go/domain/core/zz_notify.go — уведомления по событиям команды (@notify, @unnotify) и чтение своих уведомлений.

import { ir, RT, plural, q, cg, boolExpr, scopeAt, files, RET, LOAD, guarded, NOTIFY_NOW } from './go-ctx.js';
import { pascal, goName, notifyRules } from './cel-go.js';

export function emitNotify()       {
  const list = Object.keys(ir.events).filter(e => { const R = notifyRules(ir, e); return R.notes.length || R.withdraws.length; });
  const now = NOTIFY_NOW ? ', now' : '';
  let s = `package core\n\n`;
  s += `// Notify — уведомления по событиям команды (@notify, @unnotify): в той же транзакции, по состоянию после команды.\n` +
    `// Связанного агрегата нет (NotFound) — уведомления об этом событии пропускаются: уведомление не отменяет команду.\n` +
    `func (s *Base) Notify(ctx context.Context, st Store, events []${RT}.Event) error {\n` +
    (NOTIFY_NOW ? `\tnow := s.NowMoment() // время команды: «действующий сегодня» в правилах уведомлений\n` : '') +
    // одной вставкой на команду: уведомление на каждую из тысячи записей не должно стоить двух запросов
    `\tvar batch []${RT}.Notification\n` +
    `\tfor _, e := range events {\n\t\tvar err error\n\t\tswitch ev := e.Data.(type) {\n` +
    list.map(e => `\t\tcase ${e}:\n\t\t\terr = s.notify${e}(ctx, st, ev, &batch${now})\n`).join('') +
    `\t\t}\n\t\tif err != nil {\n\t\t\treturn err\n\t\t}\n\t}\n\treturn st.Notifications().Add(ctx, batch)\n}\n\n`;
  for (const e of list) {
    const R = notifyRules(ir, e), head = s;
    cg.takeNeeds();
    s = `func (s *Base) notify${e}(ctx context.Context, st Store, ev ${e}, batch *[]${RT}.Notification${NOTIFY_NOW ? ', now string' : ''}) ${RET} {\n${LOAD}`;
    for (const rn of R.rels) {
      const r = ir.eventRelations [e][rn], src = `ev.${pascal(r.field)}`;
      s += r.optional
        ? `\tvar ${goName(rn)} *${r.aggregate}\n` +
          `\tif ${src} != nil {\n` +
          `\t\tr, err := st.${plural(r.aggregate)}().Peek(ctx, *${src})\n` +
          `\t\tif errors.Is(err, ${RT}.ErrNotFound) {\n` +
          `\t\t\treturn nil\n` +
          `\t\t}\n` +
          `\t\tif err != nil {\n` +
          `\t\t\treturn err\n` +
          `\t\t}\n` +
          `\t\t${goName(rn)} = r\n` +
          `\t}\n`
        : `\t${goName(rn)}, err := st.${plural(r.aggregate)}().Peek(ctx, ${src})\n` +
          `\tif errors.Is(err, ${RT}.ErrNotFound) {\n` +
          `\t\treturn nil\n` +
          `\t}\n` +
          `\tif err != nil {\n` +
          `\t\treturn err\n` +
          `\t}\n`;
    }
    // область — места правила (expr-scope.ts): event, связи события, now — время команды
    const at = (kind                       , n     , f        ) => scopeAt(`@${kind}#${(ir[kind] ?? []).indexOf(n)}(${e}).${f}`, n[f]);
    for (const w of R.withdraws) {
      const str = (f        ) => (w[f] ? cg.translate(w[f], at('unnotify', w, f), undefined, w.when).code : '""');
      s += `\t// снять: ${w.key}${w.when ? `, если ${w.when}` : ''}\n`;
      const call = `if err := st.Notifications().Add(ctx, *batch); err != nil { // снять можно и уведомление этой же команды\n\treturn err\n}\n*batch = nil\nif err := st.Notifications().Withdraw(ctx, []string{${str('key')}}); err != nil {\n\treturn err\n}\n`;
      s += (w.when ? `if ${boolExpr(w.when, at('unnotify', w, 'when'))} {\n${call.replace(/^/gm, '\t').trimEnd()}\n}\n` : call).split('\n').filter(Boolean).map(l => '\t' + l).join('\n') + '\n';
    }
    for (const n of R.notes) {
      s += `\t// кому: ${n.to}; текст: ${n.text}${n.when ? `; если ${n.when}` : ''}\n`;
      const str = (f        ) => (n[f] ? cg.translate(n[f], at('notify', n, f), undefined, n.when).code : '""');
      const to = str('to');
      const notes = `${RT}.Notes(${q(e)}, ${n.optMany ? `${RT}.Present(${to})` : n.many ? to : n.opt ? `${RT}.Opt(${to})` : `[]string{${to}}`}, ${str('text')}, ${str('link')}, ${str('key')})`;
      const call = `*batch = append(*batch, ${n.class ? `${RT}.WithClass(${notes}, ${q(n.class)})` : notes}...)\n`;
      s += (n.when ? `if ${boolExpr(n.when, at('notify', n, 'when'))} {\n${call.replace(/^/gm, '\t').trimEnd()}\n}\n` : call).split('\n').filter(Boolean).map(l => '\t' + l).join('\n') + '\n';
    }
    s += `\treturn nil\n}\n\n`;
    // связи, прочитанные как поля (kase.subTasks): связанного нет — уведомления этого события пропускаются
    s = head + guarded(s, { t: '\t', named: '(err_ error)', plain: 'error', err: 'err_', recover: 'RecoverSkipNotFound', aggregate: '@notify' });
  }
  s += `// Notifications — уведомления участника (только свои: получатель — actor.ID) с курсором больше after, по возрастанию курсора.\n` +
    `// limit — не больше ${RT}.NotificationsMax (0 — ${RT}.NotificationsDefault). Снятые (@unnotify) приходят снова — с Withdrawn и новым курсором.\n` +
    `func (s *Base) Notifications(ctx context.Context, actor Actor, after int64, limit int) ([]${RT}.Notification, error) {\n` +
    `\tif actor.ID == "" {\n\t\treturn nil, ${RT}.ErrActorNotAllowed\n\t}\n\tres := []${RT}.Notification{}\n` +
    `\terr := s.UOW.Do(ctx, func(st Store) error {\n` +
      `\t\txs, err := st.Notifications().After(ctx, actor.ID, after, ${RT}.NotificationsPage(limit))\n` +
      `\t\tif err != nil {\n` +
      `\t\t\treturn err\n` +
      `\t\t}\n` +
      `\t\tres = append(res, xs...)\n` +
      `\t\treturn nil\n` +
      `\t})\n` +
      `\treturn res, err\n` +
      `}\n` +
    `// NotificationsBefore — то же от новых к старым: с курсором меньше before (0 — с самых новых). Курсор страницы — Seq\n` +
    `// последнего уведомления: следующая страница — с ним же в before. Колокольчику и центру уведомлений не нужна вся история.\n` +
    `func (s *Base) NotificationsBefore(ctx context.Context, actor Actor, before int64, limit int) ([]${RT}.Notification, error) {\n` +
    `\tif actor.ID == "" {\n\t\treturn nil, ${RT}.ErrActorNotAllowed\n\t}\n\tres := []${RT}.Notification{}\n` +
    `\terr := s.UOW.Do(ctx, func(st Store) error {\n` +
      `\t\txs, err := st.Notifications().Before(ctx, actor.ID, before, ${RT}.NotificationsPage(limit))\n` +
      `\t\tif err != nil {\n` +
      `\t\t\treturn err\n` +
      `\t\t}\n` +
      `\t\tres = append(res, xs...)\n` +
      `\t\treturn nil\n` +
      `\t})\n` +
      `\treturn res, err\n` +
      `}\n`;
  files['domain/core/zz_notify.go'] = s;
}
