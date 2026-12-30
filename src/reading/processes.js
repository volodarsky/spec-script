// Процессы через события (D4 плана 1.70) -> out/processes.md: команда → событие → тема или код проекта → следующая команда.
// Связи статические: команды — из модели, темы — из профиля, что делает код — со слов handlers. Была ли доставка, страница не говорит.
// Точное место другой страницы — в title ссылки (html-book.ts): step-… — открыть его с подсветкой шага и ссылкой обратно.
import { commandEffects, eventSources,             } from '../effects.js';
                                                   
import { consumers, eventMessages,                             } from '../events-contract.js';
import { fieldColumns } from '../impact-effects.js';
import { labelOf } from '../labels.js';
                                    
                                              
                                                  
import { mdText } from './markdown.js';
import { statusGraph,                  } from './status.js';

export const eventAnchor = (event        ) => `process-${event.toLowerCase()}`;
const safe = (s        ) => s.replace(/[^a-zA-Z0-9_-]+/g, '-'), code = (s        ) => '`' + s + '`';
const TIMES = { once: '', maybe: ' (при условии)', each: ' (на каждый элемент списка)' };

/** Что идёт дальше за событием: события команд, которые вызывает обработчик или приём той же темы. */
export function nextEvents(ir    , list           , taken                             )                        {
  return new Map(list.map(p => [p.event, [...new Set([...p.handlers.flatMap(h => h.runs.map(s => s.command)), ...taken(p.event)]
    .flatMap(op => commandEffects(ir, op).flatMap(e => (e.kind === 'event' ? [e.event] : []))))]]));
}
/** Кратчайший путь от события к нему же; нет — процесс здесь не повторяется. */
export function circle(next                       , event        )                       {
  const seen = new Set        ();
  for (let level = [[event]]; level.length;) {
    const more             = [];
    for (const path of level) for (const e of next.get(path.at(-1) ) ?? []) {
      if (e === event) return [...path, e];
      if (!seen.has(e)) { seen.add(e); more.push([...path, e]); }
    }
    level = more;
  }
}

export function processesMarkdown(ir    , profile         , list           , rel      , exchange               )         {
  const L = (key        ) => labelOf(ir, key), kafka = profile.events?.broker === 'kafka';
  const messages = kafka ? eventMessages(ir, profile) : [], incoming = kafka ? consumers(ir, profile) : [];
  const columns = rel && fieldColumns(rel), roots = new Map(rel?.tables.filter(t => t.role === 'root').map(t => [t.aggregate, t.name])), graphs = new Map                     ();
  const graph = (a        ) => graphs.get(a) ?? graphs.set(a, statusGraph(ir, a)).get(a) ;
  const status = (a        , s        ) => L(`${(ir.aggregates[a].fields[ir.aggregates[a].stateField ]       ).enum}.${s}`);
  // своя же тема на входе: сообщение возвращается в эту систему
  const own = (event        )                        => incoming.flatMap(c => messages.filter(m => m.event === event && m.topic === c.topic && (c.type ?? c.message) === event).slice(0, 1).map(m => [c, m]                       ));
  const next = nextEvents(ir, list, e => own(e).map(([c]) => `${c.aggregate}.${c.command}`));
  const names = new Map([...eventSources(ir).keys()].map(e => [e, L(e)]));
  const event = (e        ) => `[${mdText(names.get(e) ?? e)}](#${eventAnchor(e)})`;
  const commandName = (op        ) => { const c = op.split('.')[1], l = L(op); return `[${l === c ? '' : mdText(l) + ' · '}${code(op)}](model.md#${c.toLowerCase()})`; };
  /** Переходы, созданные записи и таблицы шага — вместе с вызванными командами: это одна транзакция. */
  const about = (op        , at        )           => {
    const all = commandEffects(ir, op), out           = [], ways           = [], tables = new Set        ();
    const seen = new Set        ();
    const go = (a        , writer        , how        , from         ) => {
      if (!ir.aggregates[a].stateField) return;
      const [wa, wc] = writer.split('.'), g = graph(a), base = `fsm-${safe(a)}`;
      const hits = from === undefined ? g.creation.flatMap((x, i) => (x.aggregate === wa && x.command === wc ? [[`создание → ${status(a, x.to)}`, `${base}-create-${i}`]] : []))
        : g.edges.flatMap((e, i) => (wa === a && e.command === wc && e.to !== e.from ? [[`${status(a, e.from)} → ${status(a, e.to)}`, `${base}-edge-${i}`]] : []));
      for (const [text, target] of hits) if (!seen.has(target)) { seen.add(target); ways.push(`${a === op.split('.')[0] ? '' : `${mdText(L(a))}: `}[${mdText(text)}](model.md#${a.toLowerCase()}-states "step-${at}|${writer}|${target}")${how}`); }
    };
    for (const e of all            ) {
      if (e.kind === 'create') { go(e.aggregate, e.command, TIMES[e.times]); if (roots.has(e.aggregate)) tables.add(roots.get(e.aggregate) ); }
      else if (e.kind === 'transition') { const a = e.command.split('.')[0]; go(a, e.command, TIMES[e.times], e.from.length ? '' : undefined); if (e.to && roots.has(a)) tables.add(roots.get(a) ); }
      else if (e.kind === 'delete' && roots.has(e.aggregate)) { ways.push(`${e.aggregate === op.split('.')[0] ? '' : `${mdText(L(e.aggregate))}: `}запись удаляется${TIMES[e.times]}`); tables.add(roots.get(e.aggregate) ); }
      else if (e.kind === 'write') for (const c of columns?.get(`${e.aggregate}.${e.field}`) ?? []) tables.add(c.split('.')[0]);
    }
    const calls = [...new Set(all.flatMap(e => (e.kind === 'call' ? [e.target] : [])))];
    if (calls.length) out.push(`вызывает в той же транзакции: ${calls.map(commandName).join(', ')}`);
    if (ways.length) out.push(`переходы: ${ways.join(', ')}`);
    if (tables.size) out.push(`пишет в таблицы: [${[...tables].map(code).join(', ')}](schema.md#t-${[...tables][0]} "step-${at}|${[...tables].join(',')}|er-map")`);
    if (all.some(e => e.kind === 'write' && 'by' in e && e.by === 'impl')) out.push('часть полей заполняет код проекта (`go/impl/`)');
    return out;
  };
  const lines = (xs          , pad = '  ') => xs.map(x => `${pad}- ${x}`).join('\n');
  const callers = (op        ) => Object.entries     (ir.aggregates).flatMap(([a, x]) => Object.keys(x.commands).map(c => `${a}.${c}`))
    .filter(o => o !== op && commandEffects(ir, o).some(e => e.kind === 'call' && e.target === op));
  const starts = (op        )           => {
    const [a, c] = op.split('.'), cmd = ir.aggregates[a].commands[c], from = callers(op), by = incoming.filter(x => x.aggregate === a && x.command === c);
    return [...(from.length ? [`вызывается из ${from.map(commandName).join(', ')}`] : []), ...(cmd.timer ? ['запускается по расписанию'] : []),
      ...(by.length ? [`вызывается сообщением темы ${by.map(x => code(x.topic)).join(', ')}`] : []), ...(cmd.actors?.length ? [`роли: ${cmd.actors.map((r        ) => mdText(L(`Actor.${r}`))).join(', ')}`] : [])];
  };
  const runs = (op        , at        , pad = '    ') => {
    const events = [...new Set(commandEffects(ir, op).flatMap(e => (e.kind === 'event' ? [e.event] : [])))];
    return `${pad.slice(2)}- выполняет ${commandName(op)}\n${lines([...about(op, at), events.length ? `события: ${events.map(event).join(', ')}` : 'событий не записывает — путь здесь кончается'], pad)}`;
  };
  const sections = list.map(p => {
    const at = eventAnchor(p.event), topics = [...new Set(messages.filter(m => m.event === p.event).map(m => m.topic))], back = own(p.event), again = circle(next, p.event), after           = [];
    const external = (x                                                      ) => {
      const [a, c] = x.again.split('.'), who = (ir.aggregates[a].commands[c].actors ?? []).map((r        ) => mdText(L(`Actor.${r}`))).join(', ');
      return `\n  - **обращается к чужому сервису:** ${mdText(x.to)}\n${lines([`есть ответ: ${x.answer.map(commandName).join(', ')}`,
        `точно не дошло: ${x.repeats ? `код повторяет сам — ${mdText(x.repeats)}` : 'что делает код, в профиле не сказано'}`,
        `исход неизвестен: ${commandName(x.unclear)}; сам код запрос не повторяет`, `отправить снова: ${commandName(x.again)}${who ? ` — ${who}` : ''}`,
        ...(x.late.length ? [`**опоздавший ответ модель не примет:** после ${commandName(x.unclear)} не выполняется ${x.late.map(commandName).join(', ')}`] : [])], '    ')}`;
    };
    for (const h of p.handlers) after.push(`- **Код проекта** ${code(h.file)}${h.note ? ` — ${mdText(h.note)}` : ''}` + (h.view ? `; выбирает записи представлением ${code(h.view)}` : '') + (h.by ? `; узнаёт о событии: ${mdText(h.by)}` : '') + (h.changes ? `; меняет: ${h.changes.map(mdText).join(', ')}` : '') +
      (h.external ? external(h.external) : '') + (h.runs.length ? '\n' + h.runs.map(s => runs(s.command, at)).join('\n') : '\n  - команд не названо: что дальше, известно только коду'));
    const silent = [...new Set(p.code.filter(s => !p.handlers.some(h => h.file === s.file)).map(s => s.file))];
    for (const f of silent) after.push(`- **Неизвестное звено** — на событие подписан ${code(f)}, а в ${code('profile.yaml: handlers')} его нет: что он делает, модель не знает`);
    const receivers = topics.length ? exchange?.receivers(p.event) ?? [] : [];
    for (const t of topics) {
      after.push(`- **Тема Kafka** ${code(t)} — сообщение ${code(p.event)}. ${receivers.length ? 'Получатели — ниже' : `Получателей в других системах показывает ${code('specscript routes')}`}`);
      for (const [c] of back.filter(([, m]) => m.topic === t)) after.push(`- **Приём той же темы** (${code(c.name)}, группа ${code(c.group)})\n${runs(`${c.aggregate}.${c.command}`, at)}`);
    }
    after.push(...receivers);
    if (!after.length) after.push('- Дальше');
    return [`<a id="${at}"></a>\n\n## ${mdText(names.get(p.event) )}${names.get(p.event) === p.event ? '' : ` · ${code(p.event)}`}`,
      ...(again ? [`**Круг:** ${again.map(event).join(' → ')}. Остановить его должны проверки команд или обработчик.`] : []),
      `**${p.steps.length ? 'Записывает' : 'Никто не записывает'}.** ` + (p.steps.length ? `Команда и событие — одна транзакция: событие есть, только если изменения сохранены.\n\n${p.steps.map(s => `- ${commandName(s.command)}\n${lines([...starts(s.command), ...about(s.command, at)])}`).join('\n')}` : 'В модели нет команды, которая записывает это событие.'),
      `**Дальше.** ` + (p.handlers.length || topics.length || silent.length ? 'Уже после сохранения, отдельно от команды; событие может прийти ещё раз.\n\n' : '') + (after[0].startsWith('- Дальше') ? 'Внутри системы никто не берёт: обработчика и темы у события нет.' : after.join('\n'))].join('\n\n');
  });
  const outside = incoming.filter(c => !list.some(p => own(p.event).some(([x]) => x.name === c.name)));
  if (outside.length) sections.push('<a id="process-incoming"></a>\n\n## Сообщения других систем\n\n' + outside.map(c =>
    `- **Тема Kafka** ${code(c.topic)} — сообщение ${code(c.message)}, группа ${code(c.group)}${c.errors ? `, отказы — в ${code(c.errors)}` : ''}\n${runs(`${c.aggregate}.${c.command}`, 'process-incoming')}${exchange ? exchange.senders(`${c.aggregate}.${c.command}`).map(s => `\n${s}`).join('') : ''}`).join('\n'));
  return ['# Процессы через события', 'Путь от команды через событие к следующей команде. Это связи, возможные по модели и профилю' + (exchange ? '.' : '; была ли доставка на самом деле, здесь не показано.'), ...(exchange ? [exchange.head] : []), ...sections].join('\n\n');
}
