// Маршруты событий между сервисами (specscript routes, M4 плана 1.49): дойдёт ли сообщение одного до команды другого. Источник —
// контракты zz_asyncapi.json: модель чужого сервиса не нужна. Одной темы мало: сверяются тип, формат, поля, их значения и
// ключ. Это статическая связь — что сообщение на самом деле прошло, показывает прогон (e2e --events).
import { processesText, stepText,                         } from './event-process.js';
import { attempt, child, flawsOf, operationsOf, schema, stop,                                                                                      } from './asyncapi.js';
                                             

// handlers — ручные обработчики событий из profile.yaml: в контракте их нет, известны только у проекта, заданного каталогом
// processes, step — у проекта с моделью (каталог): события внутри сервиса и команда как шаг процесса
                                                                                                          
/** Контракт с прочитанными операциями: читается один раз — и для routes, и для четырёх сочетаний --was. */
                                                              
export const prepare = (c          )           => ({ ...c, operations: operationsOf(c) });
                                                                                                                        
                                                                                                                                                                                                                                                                
                                                                               
                                                           
                                                                                                                                     
                                                                                                                  
                                                                                                                                                
                                                                                                                                                 
                                                                                       // событие берёт код impl/: со слов профиля, не проверено

/** Сообщение операции-отправителя; операция-получатель берёт одно из своих сообщений — это варианты одного приёма. */
                                                                                                                                                                                             
                                                                                                                                                                                     

const text = (x         ) => (typeof x === 'string' ? x : undefined);
function sentBy(c          , operations             )         {
  return operations.filter(o => o.action === 'send').flatMap(o => o.messages.map((m)       => ({ service: c.service, doc: c.doc, ...(c.file ? { file: c.file } : {}), operation: o.id, message: m.id, event: m.type ?? m.id, typed: m.type !== undefined, topic: o.topic , body: m.body, damage: m.damage, ...(m.key ? { key: m.key } : {}) })));
}
function takenBy(c          , operations             )          {
  return operations.filter(o => o.action === 'receive' && o.messages.length).map((o)        => {
    const record = text(o.value['x-record']), group = text(o.value.bindings?.kafka?.groupId?.const);
    return { service: c.service, doc: c.doc, ...(c.file ? { file: c.file } : {}), operation: o.id, consumer: o.id.replace(/^receive_/, ''), command: text(o.value['x-command']) ?? o.id, ...(record ? { record } : {}), ...(group ? { group } : {}), topic: o.topic , messages: o.messages };
  });
}

                                  
const typesOf = (s        )                       => (s.type === undefined ? undefined : [s.type].flat());
const same = (a         , b         ) => a === b || JSON.stringify(a) === JSON.stringify(b);
const kindOf = (v         ) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v);
/** Что допускает узел: виды значений, кроме null (undefined — любые), перечень значений и отдельно — бывает ли null. */
                                                                           
function allowedBy(s        )          {
  const types = typesOf(s), list = [...(Array.isArray(s.enum) ? [s.enum             ] : []), ...(Object.hasOwn(s, 'const') ? [[s.const]] : [])];
  const values = list.length ? list.reduce((a, b) => a.filter(v => b.some(w => same(v, w)))).filter(v => !types || types.includes(kindOf(v)) || kindOf(v) === 'integer' && types.includes('number')) : undefined;
  const kinds = types?.filter(t => t !== 'null') ?? (values && [...new Set(values.filter(v => v !== null).map(kindOf))]);
  return { ...(kinds ? { kinds: [...kinds].sort() } : {}), ...(values ? { values: values.filter(v => v !== null) } : {}), nullable: values ? values.includes(null) : !types || types.includes('null') };
}
const onlyNull = (x         ) => x.nullable && (x.values ? !x.values.length : x.kinds?.length === 0), nothing = (x         ) => !x.nullable && (x.values ? !x.values.length : x.kinds?.length === 0);
const shape = (x         , s        ) => (onlyNull(x) ? 'только null' : `${x.kinds?.join('|') || 'любое'}${s.format ? ` (${s.format})` : ''}`);
// записи, смысл которых сверка не знает: молча пропустить их нельзя — «сошлось» было бы неправдой
const UNKNOWN = ['allOf', 'anyOf', 'oneOf', 'not', 'if', 'patternProperties', 'dependencies', 'dependentRequired', 'dependentSchemas', 'contains', 'propertyNames', 'prefixItems'];
const NOTES = new Set(['description', 'title', 'examples', 'default', 'deprecated', 'readOnly', 'writeOnly', '$comment', '$id', '$schema']);
const anything = (s        ) => Object.keys(s).every(k => NOTES.has(k) || k.startsWith('x-'));
const MEANING = [['x-unit', 'единица'], ['x-scale', 'знаков после запятой']]         ;
const DEPTH = 100, PAIRS = 20_000, FREE = {};   // FREE — «любое значение»: у отправителя на этом месте ничего не описано

/** Что получатель не примет из того, что отправитель вправе прислать; unread — что сверить не удалось. */
function differences(from      , to       , message         , a      , b      )                                                            {
  const problems           = [], unread           = [], vague           = [], active = new Set        ();
  const sides = { a: { doc: from.doc, who: { service: from.service, ...(from.file ? { file: from.file } : {}), operation: from.operation, message: from.message, topic: from.topic } },
    b: { doc: to.doc, who: { service: to.service, ...(to.file ? { file: to.file } : {}), operation: to.operation, message: message.id, topic: to.topic } } };
  let pairs = 0;
  // схема поля; { oneOf: [X, { type: null }] } — это X, где бывает null
                                                                              // around — обёртка: единица может быть записана на ней
  const side = (name           , n      )                   => {
    const { doc, who } = sides[name];
    const r = attempt(who, () => {
      const x = schema(doc, n);
      for (const key of ['oneOf', 'anyOf']) {
        const list = child(x, key);
        if (!list || !Array.isArray(list.value) || list.value.length !== 2) continue;
        const of = list.value.map((_         , i        ) => schema(doc, child(list, String(i)) ))          , rest = of.filter(o => !onlyNull(allowedBy(o.value)));
        if (rest.length !== 1) continue;
        // рядом с вариантами — ещё ограничения: действуют оба, а такое пересечение сверка не считает
        const beside = Object.keys(x.value).find(k => k !== key && !NOTES.has(k) && !k.startsWith('x-'));
        if (beside) stop('unsupported', x.at, `${key} вместе с ${beside} не сверяется`);
        const may = allowedBy(rest[0].value);
        // oneOf — ровно один вариант: null, который подходит обоим, не подходит вовсе
        return { node: rest[0], value: rest[0].value          , around: x.value          , may: { ...may, nullable: key === 'anyOf' || !may.nullable } };
      }
      return { node: x, value: x.value          , may: allowedBy(x.value) };
    });
    if (r.ok) return r.value;
    unread.push(r.problem);
    return undefined;
  };
  const known = (name           , x                                             )          => {
    const { who } = sides[name], bad = UNKNOWN.find(k => Object.hasOwn(x.value, k)) ?? (Array.isArray(x.value.items) ? 'items списком' : undefined), wrong = flawsOf(x.node);
    if (wrong.length) unread.push(...wrong.map(w => ({ ...who, ...w })));
    else if (bad) unread.push({ ...who, at: x.node.at, reason: 'unsupported', text: `${bad} не сверяется` });
    else if (nothing(x.may)) unread.push({ ...who, at: x.node.at, reason: 'unsupported', text: 'схема не допускает ни одного значения' });
    return !bad && !wrong.length && !nothing(x.may);
  };
  // единица и масштаб узла: записаны в самой схеме или на обёртке «или null»; по-разному — смысл не известен
  const meaning = (name           , x      , key        )          => {
    const own = x.value[key], around = x.around?.[key];
    if (own !== undefined && around !== undefined && !same(own, around)) unread.push({ ...sides[name].who, at: x.node.at, reason: 'unsupported', text: `${key} записан дважды по-разному: ${own} и ${around}` });
    return own ?? around;
  };
  // то же целое с другой единицей или масштабом — другое значение: форма сходится, а смысл нет (D5 плана 1.70)
  const meanings = (a      , b      , name        , free         )       => {
    for (const [key, label] of MEANING) {
      const own = meaning('a', a, key), need = meaning('b', b, key);
      if (own !== undefined && need !== undefined && !same(own, need)) problems.push(`${name}: ${label} у отправителя — ${own}, у получателя — ${need}`);
      else if (need !== undefined && own === undefined || own !== undefined && need === undefined && !free) vague.push(`${name} (${label} ${own ?? need} — только у ${own === undefined ? 'получателя' : 'отправителя'})`);
    }
  };
  const compare = (a0      , b0      , path        , depth        )       => {
    const b = side('b', b0), a = side('a', a0);
    if (!a || !b) return;
    const name = path || 'данные';
    // получателю всё равно, какой тип, — но единица, если он её назвал, должна быть той же (R6 плана 1.78)
    if (anything(b.value) && b.may.nullable) { if (!onlyNull(a.may)) meanings(a, b, name, true); return; }
    if (!known('b', b) || !known('a', a)) return;
    if (depth > DEPTH || ++pairs > PAIRS) {
      if (!unread.some(u => u.reason === 'limit')) unread.push({ ...sides.b.who, at: b.node.at, reason: 'limit', text: depth > DEPTH ? `вложенность больше ${DEPTH}` : `сверено ${PAIRS} пар схем — остальное не проверялось` });
      return;
    }
    const x = a.value, y = b.value, want = b.may.kinds, has = a.may.kinds;
    // null и остальные значения — отдельно: поле может быть обязательным и всё же приходить с null
    if (!onlyNull(a.may)) {
      if (want && (!has || has.some(k => !want.includes(k) && !(k === 'integer' && want.includes('number'))) || (y.format ?? '') !== (x.format ?? ''))) { problems.push(`${name}: приходит ${shape(a.may, x)}, а нужно ${shape(b.may, y)}`); return; }
      if (b.may.values) {
        const extra = a.may.values?.filter(v => !b.may.values .some(w => same(v, w)));
        if (!extra) problems.push(`${name}: приходит любая строка, а нужно одно из ${b.may.values.join(', ')}`);
        else if (extra.length) problems.push(`${name}: получатель не знает значений ${extra.join(', ')}`);
      }
    }
    if (!onlyNull(a.may)) meanings(a, b, name, false);
    if (a.may.nullable && !b.may.nullable) problems.push(`${name}: приходит null, а получатель его не принимает`);
    if (onlyNull(a.may)) return;
    // рекурсивная схема: поля этой пары уже сверяются выше. Само поле — сверено: null и единица записаны не в дереве, а у ссылки на него
    const pair = JSON.stringify([a.value === FREE, a.node.at, b.node.at]);
    if (active.has(pair)) return;
    active.add(pair);
    const any = (n      )       => ({ value: FREE, at: n.at });
    const items = child(b.node, 'items');
    if (items) compare(child(a.node, 'items') ?? any(a.node), items, `${path}[]`, depth + 1);
    const own = child(a.node, 'properties'), props = child(b.node, 'properties'), required           = x.required ?? [], more = child(a.node, 'additionalProperties'), isSchema = (v         ) => typeof v === 'object' && v !== null;
    for (const k of Object.keys(props?.value ?? {})) {
      const need = (y.required ?? []).includes(k), p = `${path ? `${path}.` : ''}${k}`, field = own && child(own, k);
      // поле отправитель не описал: значение — из словаря, а без него — любое; любое подходит, только если получателю всё равно
      const loose = more && isSchema(more.value) ? more : undefined;
      if (!field && !loose && !need && required.includes(k)) { compare(any(a.node), child(props , k) , p, depth + 1); continue; }   // обещано, но не описано: придёт что угодно
      if (!field && !loose) { const to = need ? side('b', child(props , k) ) : undefined; if (to && !(required.includes(k) && anything(to.value) && to.may.nullable)) problems.push(`нет поля ${p}`); continue; }
      if (need && !required.includes(k)) problems.push(`${p}: у отправителя необязательное, а нужно всегда`);
      compare(field ?? loose , child(props , k) , p, depth + 1);
    }
    // обязательное поле, которое в properties получателя не описано
    for (const k of (y.required ?? [])            ) if ((!props || !Object.hasOwn(props.value, k)) && !required.includes(k)) problems.push(`нет поля ${path ? `${path}.` : ''}${k}`);
    // словарь: значения любых ключей
    const rest = child(b.node, 'additionalProperties');
    if (rest && typeof rest.value === 'object' && rest.value) {
      for (const k of Object.keys(own?.value ?? {})) if (!props || !Object.hasOwn(props.value, k)) compare(child(own , k) , rest, `${path ? `${path}.` : ''}${k}`, depth + 1);
      if (more?.value !== false) compare(more ?? any(a.node), rest, `${path}{}`, depth + 1);
    }
    active.delete(pair);
  };
  compare(a, b, '', 0);
  return { problems, unread, vague };
}

                                                                                         
/** Один вариант приёма: формат и данные. */
function tryMessage(s      , t       , m         )        {
  const unread = [...[s.body, m.body].flatMap(x => (x.ok ? [] : [x.problem])), ...s.damage, ...m.damage];
  if (!s.body.ok || !m.body.ok) return { message: m, problems: [], unread, vague: [] };
  const [a, b] = [s.body.value, m.body.value], d = differences(s, t, m, a.data, b.data);
  const form = a.envelope === b.envelope ? [] : [a.envelope ? 'приходит конверт, а получатель ждёт только данные: format: envelope у получателя или format: data у отправителя'
    : 'приходят только данные, а получатель ждёт конверт: format: data у получателя или format: envelope у отправителя'];
  return { message: m, problems: [...form, ...d.problems], unread: [...unread, ...d.unread], vague: d.vague };
}

export function eventRoutes(contracts                         )         {
  const read = contracts.map(c => ({ c, operations: 'operations' in c ? c.operations : operationsOf(c) })), routes          = [], unchecked = read.flatMap(r => r.operations.flatMap(o => o.unread));
  const sent = read.flatMap(r => sentBy(r.c, r.operations)), taken = read.flatMap(r => takenBy(r.c, r.operations));
  const known = (service        ) => contracts.find(c => c.service === service) ;
  const stepsOf = (s      ) => { const p = known(s.service).processes?.find(p => p.event === s.event); return p ? { steps: p.steps } : {}; };
  const stepAt = (t       ) => { const step = known(t.service).step; return step ? { step: step(t.command) } : {}; };
  const fed = new Set       (), received = new Set        (), event = (s      ) => `${s.service}|${s.event}|${s.topic}`;   // есть другая сторона — пусть и не сверенная
  for (const t of taken) {
    const here = sent.filter(s => s.topic === t.topic);
    for (const s of here) {
      const problems           = [], notes           = [];
      const head = (m          ) => ({ from: { service: s.service, event: s.event, operation: s.operation, message: s.message, ...stepsOf(s) },
        to: { service: t.service, consumer: t.consumer, command: t.command, ...(t.group ? { group: t.group } : {}), operation: t.operation, ...(m ? { message: m.id } : {}), ...stepAt(t) }, topic: t.topic });
      const fit = t.messages.filter(m => m.type === undefined || m.type === s.event);
      if (!fit.length) { routes.push({ ...head(), status: 'skipped', problems, notes: [`берутся только ${[...new Set(t.messages.map(m => m.type))].join(', ')}${s.typed ? '' : '; тип сообщения контракт отправителя не называет — сравнено имя'}`] }); continue; }
      fed.add(t); received.add(event(s));
      // сообщения одной операции — варианты: хватает одного подходящего; иначе показан ближайший
      const tried = fit.map(m => tryMessage(s, t, m)), good = tried.find(x => !x.problems.length && !x.unread.length);
      const unread = good ? [] : tried.flatMap(x => x.unread), best = good ?? (tried.every(x => x.problems.length) ? tried.reduce((x, y) => (y.problems.length < x.problems.length ? y : x)) : undefined);
      unchecked.push(...unread);
      if (!best) continue;   // не сошлось и не разошлось: сказано в unchecked
      const type = best.message.type;
      if (type === undefined && new Set(here.map(event)).size > 1) notes.push(`в теме ${new Set(here.map(event)).size} вида событий, а type не задан: команда получит каждое`);
      if (t.record && s.key && s.key !== t.record) notes.push(`ключ сообщения — ${s.key}, а запись выбирает ${t.record}: порядок сообщений одной записи не гарантирован`);
      if (best.vague.length) notes.push(`смысл чисел не сверен: ${best.vague.join('; ')}`);
      if (fit.length > 1 && best.problems.length) notes.push(`вариантов приёма ${fit.length}, не подходит ни один; показан ${best.message.id}`);
      routes.push({ ...head(best.message), status: best.problems.length ? 'mismatch' : 'ok', problems: best.problems, notes });
    }
  }
  const once =    (list     , key                  ) => [...new Map(list.map(x => [key(x), x])).values()];
  return { services: contracts.map(c => c.service), routes, processes: contracts.flatMap(c => c.processes ?? []),
    unfed: taken.filter(t => !fed.has(t)).map(t => ({ service: t.service, consumer: t.consumer, topic: t.topic, command: t.command })),
    unread: once(sent.filter(s => !received.has(event(s))), event).map(s => ({ service: s.service, event: s.event, topic: s.topic })),
    unchecked: once(unchecked, u => [u.service, u.operation, u.message, u.at, u.text].join('|')),
    manual: once(sent, event).flatMap(s => (known(s.service).handlers ?? []).filter(h => h.on === s.event).map((h)         => ({ service: s.service, event: s.event, topic: s.topic, file: h.file, ...(h.changes ? { changes: h.changes } : {}), ...(h.note ? { note: h.note } : {}) }))) };
}
export const uncheckedText = (u        ) => `${u.service}: ${u.operation}${u.message ? `, сообщение ${u.message}` : ''} — ${u.at}${u.ref === undefined ? '' : ` → ${u.ref}`}: ${u.text}`;

export function routesText(x        )           {
  const n = (s                 ) => x.routes.filter(r => r.status === s).length, out = [`Сервисы: ${x.services.join(', ')}; маршрутов через брокер: ${n('ok') + n('mismatch')}, не сходится: ${n('mismatch')}${x.unchecked.length ? `; не проверено: ${x.unchecked.length}` : ''}`];
  for (const r of x.routes) if (r.status !== 'skipped') {
    out.push('', `${r.status === 'ok' ? '✔' : '✖'} ${r.from.service}: ${r.from.event} → ${r.topic} → ${r.to.service}: ${r.to.command} ${r.to.group ? `(группа ${r.to.group})` : ''}`.trimEnd());
    for (const s of r.from.steps ?? []) out.push(`    записывает ${stepText(s)} — ${r.from.service}: ${s.book[0]}`);
    if (r.to.step) out.push(`    выполняет ${stepText(r.to.step)} — ${r.to.service}: ${r.to.step.book[0]}${r.to.step.events.length ? `; события: ${r.to.step.events.join(', ')}` : ''}`);
    for (const p of r.problems) out.push(`    ${p}`);
    for (const p of r.notes) out.push(`    ⚠ ${p}`);
  }
  if (x.unchecked.length) out.push('', 'Не проверено — контракт не прочитан целиком:', ...x.unchecked.map(u => `  ${uncheckedText(u)}`));
  if (x.unfed.length) out.push('', 'Отправителя нет среди этих сервисов:', ...x.unfed.map(t => `  ${t.service}: ${t.topic} → ${t.command}`));
  out.push(...processesText(x.processes, new Set(x.unread.map(u => `${u.service}.${u.event}`))));
  const manual = x.manual.filter(m => !x.processes.some(p => p.service === m.service));
  if (manual.length) out.push('', 'Обрабатывает код проекта (profile.yaml: handlers; что он делает, не проверено):',
    ...manual.map(m => `  ${m.service}: ${m.event} → ${m.file}${m.changes ? `; меняет: ${m.changes.join(', ')}` : ''}${m.note ? `; ${m.note}` : ''}`));
  if (x.unread.length) out.push('', `Получателя нет среди этих сервисов: ${x.unread.length}`, ...x.unread.map(t => `  ${t.service}: ${t.event} → ${t.topic}`));
  return out;
}
