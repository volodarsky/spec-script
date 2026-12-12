// go/domain/zz_notify.go — уведомления по событиям команды (@notify, @unnotify) и чтение своих уведомлений.

import { ir, RT, plural, q, cg, boolExpr, files, RET, LOAD, guarded, usesNow } from './go-ctx.ts';
import { pascal, goName, eventScope, notifyRules } from './cel-go.ts';

export function emitNotify(): void {
  let s = `package domain\n\n`;
  s += `// notify — уведомления по событиям команды (@notify, @unnotify): в той же транзакции, по состоянию после команды.\n` +
    `// Связанного агрегата нет (NotFound) — уведомления об этом событии пропускаются: уведомление не отменяет команду.\n` +
    `func (s *Service) notify(ctx context.Context, st Store, events []${RT}.Event) ${RET} {\n${LOAD}` +
    (usesNow(ir.notify) || usesNow(ir.unnotify) ? `\tnow := s.now() // время команды: «действующий сегодня» в правилах уведомлений\n` : '') +
    `\tfor _, e := range events {\n\t\tswitch ev := e.Data.(type) {\n`;
  cg.takeNeeds();
  for (const e of Object.keys(ir.events)) {
    const R = notifyRules(ir, e);
    if (!R.notes.length && !R.withdraws.length) continue;
    const sc = { ...eventScope(ir, e), now: { go: 'now', type: { k: 'string', ts: true } as any } };   // now — время команды
    s += `\t\tcase ${e}:\n\t\t\t_ = ev\n`;
    for (const rn of R.rels) {
      const r = ir.eventRelations![e][rn], src = `ev.${pascal(r.field)}`;
      s += r.optional
        ? `\t\t\tvar ${goName(rn)} *${r.aggregate}\n` +
          `\t\t\tif ${src} != nil {\n` +
          `\t\t\t\tr, err := st.${plural(r.aggregate)}().Peek(ctx, *${src})\n` +
          `\t\t\t\tif errors.Is(err, ${RT}.ErrNotFound) {\n` +
          `\t\t\t\t\tcontinue\n` +
          `\t\t\t\t}\n` +
          `\t\t\t\tif err != nil {\n` +
          `\t\t\t\t\treturn err\n` +
          `\t\t\t\t}\n` +
          `\t\t\t\t${goName(rn)} = r\n` +
          `\t\t\t}\n`
        : `\t\t\t${goName(rn)}, err := st.${plural(r.aggregate)}().Peek(ctx, ${src})\n` +
          `\t\t\tif errors.Is(err, ${RT}.ErrNotFound) {\n` +
          `\t\t\t\tcontinue\n` +
          `\t\t\t}\n` +
          `\t\t\tif err != nil {\n` +
          `\t\t\t\treturn err\n` +
          `\t\t\t}\n`;
    }
    const str = (x: string | undefined, when?: string) => (x ? cg.translate(x, sc, undefined, when).code : '""');
    for (const w of R.withdraws) {
      s += `\t\t\t// снять: ${w.key}${w.when ? `, если ${w.when}` : ''}\n`;
      const call = `if err := st.Notifications().Withdraw(ctx, []string{${str(w.key, w.when)}}); err != nil {\n\treturn err\n}\n`;
      s += (w.when ? `if ${boolExpr(w.when, sc)} {\n${call.replace(/^/gm, '\t').trimEnd()}\n}\n` : call).split('\n').filter(Boolean).map(l => '\t\t\t' + l).join('\n') + '\n';
    }
    for (const n of R.notes) {
      s += `\t\t\t// кому: ${n.to}; текст: ${n.text}${n.when ? `; если ${n.when}` : ''}\n`;
      const to = cg.translate(n.to, sc, undefined, n.when).code;
      const notes = `${RT}.Notes(${q(e)}, ${n.optMany ? `${RT}.Present(${to})` : n.many ? to : n.opt ? `${RT}.Opt(${to})` : `[]string{${to}}`}, ${str(n.text, n.when)}, ${str(n.link, n.when)}, ${str(n.key, n.when)})`;
      const call = `if err := st.Notifications().Add(ctx, ${n.class ? `${RT}.WithClass(${notes}, ${q(n.class)})` : notes}); err != nil {\n\treturn err\n}\n`;
      s += (n.when ? `if ${boolExpr(n.when, sc)} {\n${call.replace(/^/gm, '\t').trimEnd()}\n}\n` : call).split('\n').filter(Boolean).map(l => '\t\t\t' + l).join('\n') + '\n';
    }
  }
  s += `\t\t}\n\t}\n\treturn nil\n}\n\n`;
  // связи, прочитанные как поля (kase.subTasks): связанного нет — уведомления пропускаются, команда не отменяется
  s = guarded(s, { t: '\t', named: '(err_ error)', plain: 'error', err: 'err_', recover: 'RecoverSkipNotFound' });
  s += `// Notifications — уведомления участника (только свои: получатель — actor.ID) с курсором больше after, по возрастанию курсора.\n` +
    `// limit — не больше ${RT}.NotificationsMax (0 — ${RT}.NotificationsDefault). Снятые (@unnotify) приходят снова — с Withdrawn и новым курсором.\n` +
    `func (s *Service) Notifications(ctx context.Context, actor Actor, after int64, limit int) ([]${RT}.Notification, error) {\n` +
    `\tif actor.ID == "" {\n\t\treturn nil, ${RT}.ErrActorNotAllowed\n\t}\n\tres := []${RT}.Notification{}\n` +
    `\terr := s.uow.Do(ctx, func(st Store) error {\n` +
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
    `func (s *Service) NotificationsBefore(ctx context.Context, actor Actor, before int64, limit int) ([]${RT}.Notification, error) {\n` +
    `\tif actor.ID == "" {\n\t\treturn nil, ${RT}.ErrActorNotAllowed\n\t}\n\tres := []${RT}.Notification{}\n` +
    `\terr := s.uow.Do(ctx, func(st Store) error {\n` +
      `\t\txs, err := st.Notifications().Before(ctx, actor.ID, before, ${RT}.NotificationsPage(limit))\n` +
      `\t\tif err != nil {\n` +
      `\t\t\treturn err\n` +
      `\t\t}\n` +
      `\t\tres = append(res, xs...)\n` +
      `\t\treturn nil\n` +
      `\t})\n` +
      `\treturn res, err\n` +
      `}\n`;
  files['domain/zz_notify.go'] = s;
}
