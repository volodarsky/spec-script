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
const isMap = (v         )                               => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Равенство значений JSON: порядок полей объекта не важен, порядок элементов списка — важен. */
function same(a         , b         )          {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isMap(a) || !isMap(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}
const short = (v         ) => { const s = JSON.stringify(v); return s.length > 80 ? `${s.slice(0, 80)}…` : s; };
const shown = (list           ) => `${list.slice(0, 5).map(short).join(', ')}${list.length > 5 ? ` и ещё ${list.length - 5}` : ''}`;
const kindOf = (v         ) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'bigint' ? 'integer' : typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v);
/** Что допускает узел: виды значений, кроме null (undefined — любые), перечень значений и отдельно — бывает ли null. */
                                                                           
function allowedBy(s        )          {
  const types = typesOf(s), list = [...(Array.isArray(s.enum) ? [s.enum             ] : []), ...(Object.hasOwn(s, 'const') ? [[s.const]] : [])];
  const values = list.length ? list.reduce((a, b) => a.filter(v => b.some(w => same(v, w)))).filter(v => !types || types.includes(kindOf(v)) || kindOf(v) === 'integer' && types.includes('number')) : undefined;
  const kinds = types?.filter(t => t !== 'null') ?? (values && [...new Set(values.filter(v => v !== null).map(kindOf))]);
  return { ...(kinds ? { kinds: [...kinds].sort() } : {}), ...(values ? { values: values.filter(v => v !== null) } : {}), nullable: values ? values.includes(null) : !types || types.includes('null') };
}
const fitsKind = (v        , kinds           ) => !kinds || kinds.includes(v) || v === 'integer' && kinds.includes('number');
const onlyNull = (x         ) => x.nullable && (x.values ? !x.values.length : x.kinds?.length === 0), nothing = (x         ) => !x.nullable && (x.values ? !x.values.length : x.kinds?.length === 0);
const shape = (x         , s        ) => (onlyNull(x) ? 'только null' : `${x.kinds?.join('|') || 'любое'}${s.format ? ` (${s.format})` : ''}`);
// записи, смысл которых сверка не знает: молча пропустить их нельзя — «сошлось» было бы неправдой
const UNKNOWN = ['allOf', 'anyOf', 'oneOf', 'not', 'if', 'patternProperties', 'dependencies', 'dependentRequired', 'dependentSchemas', 'contains', 'propertyNames', 'prefixItems'];
const NOTES = new Set(['description', 'title', 'examples', 'default', 'deprecated', 'readOnly', 'writeOnly', '$comment', '$id', '$schema']);
const anything = (s        ) => Object.keys(s).every(k => NOTES.has(k) || k.startsWith('x-'));
const MEANING = [['x-unit', 'единица'], ['x-scale', 'знаков после запятой']]         ;
const meaningful = (s         ) => isMap(s) && MEANING.some(([k]) => Object.hasOwn(s, k));
const DEPTH = 100, PAIRS = 20_000, FREE = {};   // FREE — «любое значение»: у отправителя на этом месте ничего не описано

/** Что получатель не примет из того, что отправитель вправе прислать; unread — что сверить не удалось. */
function differences(from      , to       , message         , a      , b      )                                                            {
  const problems           = [], unread           = [], vague           = [], active = new Set        ();
  const sides = { a: { doc: from.doc, who: { service: from.service, ...(from.file ? { file: from.file } : {}), operation: from.operation, message: from.message, topic: from.topic } },
    b: { doc: to.doc, who: { service: to.service, ...(to.file ? { file: to.file } : {}), operation: to.operation, message: message.id, topic: to.topic } } };
  let pairs = 0;
  // схема поля; { oneOf: [X, { type: null }] } — это X, где бывает null
                                                                              // around — обёртка: единица может быть записана на ней
  const read = (name           , n      )             => {
    const { doc, who } = sides[name];
    return attempt(who, () => {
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
  };
  // подходит ли значение из const или enum под остальные слова своей же схемы; чего сверка не знает — считается, что подходит, а место — в unsure
  const holds = (name           , n      , v         , unsure        , depth = 0)          => {
    const r = depth > DEPTH ? undefined : read(name, n);
    if (!r?.ok || flawsOf(r.value.node).length || UNKNOWN.some(k => Object.hasOwn(r.value.value, k))) { unsure.push(n); return true; }
    const { node, value: s, may } = r.value;
    if (v === null) return may.nullable;
    if (!fitsKind(kindOf(v), may.kinds) || may.values && !may.values.some(w => same(v, w))) return false;
    if (Array.isArray(v)) { const items = child(node, 'items'); return !items || Array.isArray(items.value) || v.every(x => holds(name, items, x, unsure, depth + 1)); }
    if (!isMap(v)) return true;
    const own = child(node, 'properties'), more = child(node, 'additionalProperties');
    return (s.required ?? []).every((k        ) => Object.hasOwn(v, k)) && Object.keys(v).every(k => {
      const field = own && child(own, k) || more;
      return !field || field.value !== false && holds(name, field, v[k], unsure, depth + 1);
    });
  };
  const side = (name           , n      )                   => {
    const r = read(name, n);
    if (!r.ok) { unread.push(r.problem); return undefined; }
    const { may, node } = r.value;
    if (!may.values) return r.value;
    const values            = [], doubt         = [];
    for (const v of may.values) { const unsure         = []; if (holds(name, node, v, unsure)) { values.push(v); doubt.push(...unsure); } }
    // бывает ли такое значение у отправителя, не известно; у получателя это место увидит сама сверка
    if (name === 'a' && doubt.length && !UNKNOWN.some(k => Object.hasOwn(node.value, k)) && !flawsOf(node).length) unread.push({ ...sides.a.who, at: doubt[0].at, reason: 'unsupported', text: 'по этой схеме не проверить значение из const или enum' });
    return { ...r.value, may: { ...may, values } };
  };
  const known = (name           , x                                             )          => {
    const { who } = sides[name], bad = UNKNOWN.find(k => Object.hasOwn(x.value, k)) ?? (Array.isArray(x.value.items) ? 'items списком' : undefined), wrong = flawsOf(x.node);
    if (wrong.length) unread.push(...wrong.map(w => ({ ...who, ...w })));
    else if (bad) unread.push({ ...who, at: x.node.at, reason: 'unsupported', text: `${bad} не сверяется` });
    if (bad || wrong.length) return false;
    // поле обязательно, но не описано, а лишние запрещены: такого объекта не бывает
    const lost = !x.may.values && x.value.additionalProperties === false && fitsKind('object', x.may.kinds) ? (x.value.required ?? []).find((k        ) => !Object.hasOwn(x.value.properties ?? {}, k)) : undefined;
    if (nothing(x.may)) unread.push({ ...who, at: x.node.at, reason: 'unsupported', text: 'схема не допускает ни одного значения' });
    else if (lost !== undefined) unread.push({ ...who, at: x.node.at, reason: 'unsupported', text: `схема не допускает ни одного объекта: ${lost} — обязательное, но не описано, а лишние поля запрещены` });
    return !nothing(x.may) && lost === undefined;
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
    if (nothing(a.may)) { known('a', a); return; }   // такого сообщения не бывает, что бы получатель ни брал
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
      // список значений известен — сверяется каждое: number с const 1 — целое
      const odd = a.may.values?.filter(v => !fitsKind(kindOf(v), want));
      if (odd?.length) { problems.push(`${name}: приходит ${shown(odd)}, а нужно ${shape(b.may, y)}`); return; }
      if (want && (!a.may.values && (!has || has.some(k => !fitsKind(k, want))) || (y.format ?? '') !== (x.format ?? ''))) { problems.push(`${name}: приходит ${shape(a.may, x)}, а нужно ${shape(b.may, y)}`); return; }
      if (b.may.values) {
        const extra = (a.may.values ?? (has?.join() === 'boolean' ? [true, false] : undefined))?.filter(v => !b.may.values .some(w => same(v, w)));
        if (!extra) problems.push(`${name}: приходит любое значение${has ? ` ${has.join('|')}` : ''}, а нужно одно из ${shown(b.may.values)}`);
        else if (extra.length) problems.push(`${name}: получатель не знает значений ${shown(extra)}`);
      }
    }
    if (!onlyNull(a.may)) meanings(a, b, name, false);
    if (a.may.nullable && !b.may.nullable) problems.push(`${name}: приходит null, а получатель его не принимает`);
    if (onlyNull(a.may)) return;
    if (a.may.values) { inside(a, b, path, depth); return; }
    // рекурсивная схема: поля этой пары уже сверяются выше. Само поле — сверено: null и единица записаны не в дереве, а у ссылки на него
    const pair = JSON.stringify([a.value === FREE, a.node.at, b.node.at]);
    if (active.has(pair)) return;
    active.add(pair);
    const any = (n      )       => ({ value: FREE, at: n.at });
    const items = !has || has.includes('array') ? child(b.node, 'items') : undefined;
    if (items) compare(child(a.node, 'items') ?? any(a.node), items, `${path}[]`, depth + 1);
    const own = child(a.node, 'properties'), props = child(b.node, 'properties'), required           = x.required ?? [], more = child(a.node, 'additionalProperties'), objects = !has || has.includes('object');
    if (objects) for (const k of Object.keys(props?.value ?? {})) {
      const need = (y.required ?? []).includes(k), p = `${path ? `${path}.` : ''}${k}`, field = own && child(own, k);
      // поле отправитель не описал: значение — из словаря, при запрете лишних полей его не бывает, а без запрета придёт что угодно
      const free = !field && (!more || more.value === true || isMap(more.value) && anything(more.value));
      if (!field && more?.value === false || free && need && !required.includes(k)) { if (need) problems.push(`нет поля ${p}`); continue; }
      if (free) {
        const was = problems.length;
        // форма у значений словаря любая, но единица или масштаб названы: они и сверяются
        const about = more && meaningful(more.value);
        compare(about ? more  : any(a.node), child(props , k) , p, depth + 1);
        if (!about && problems.length > was) problems[was] += ' (отправитель это поле не описал и лишних полей не запретил)';
        continue;
      }
      if (need && !required.includes(k)) problems.push(`${p}: у отправителя необязательное, а нужно всегда`);
      compare(field ?? more , child(props , k) , p, depth + 1);
    }
    // обязательное поле, которое в properties получателя не описано
    if (objects) for (const k of (y.required ?? [])            ) if ((!props || !Object.hasOwn(props.value, k)) && !required.includes(k)) problems.push(`нет поля ${path ? `${path}.` : ''}${k}`);
    // словарь: значения любых ключей
    const rest = child(b.node, 'additionalProperties');
    if (objects && rest && isMap(rest.value)) {
      for (const k of Object.keys(own?.value ?? {})) if (!props || !Object.hasOwn(props.value, k)) compare(child(own , k) , rest, `${path ? `${path}.` : ''}${k}`, depth + 1);
      if (more?.value !== false) compare(more ?? any(a.node), rest, `${path}{}`, depth + 1);
    }
    active.delete(pair);
  };
  // значения перечислены: поля и элементы — тоже конечные наборы, и получатель должен принять каждый. Описание поля у отправителя нужно
  // ради единицы и масштаба: сами значения под него уже проверены
  const inside = (a      , b      , path        , depth        )       => {
    const objects = a.may.values .filter(isMap), lists = a.may.values .filter(v => Array.isArray(v))               ;
    const own = child(a.node, 'properties'), more = child(a.node, 'additionalProperties'), props = child(b.node, 'properties'), rest = child(b.node, 'additionalProperties'), items = child(b.node, 'items');
    const narrow = (from                  , values           , to      , p        ) => {
      if (!values.length) return;
      const s = from && typeof from.value !== 'boolean' ? side('a', from) : undefined;
      if (from && typeof from.value !== 'boolean' && !s) return;
      const { type, const: one, ...about } = s?.value ?? {}, units = Object.fromEntries(MEANING.flatMap(([k]) => { const v = s && meaning('a', s, k); return v === undefined ? [] : [[k, v]]; }));
      compare({ value: { ...about, ...units, enum: values.filter((v, i) => values.findIndex(w => same(v, w)) === i) }, at: s?.node.at ?? a.node.at }, to, p, depth + 1);
    };
    if (items) narrow(child(a.node, 'items'), lists.flat(1), items, `${path}[]`);
    for (const k of new Set([...(b.value.required ?? [])            , ...Object.keys(props?.value ?? {}), ...(rest && isMap(rest.value) ? objects.flatMap(o => Object.keys(o)) : [])])) {
      const p = `${path ? `${path}.` : ''}${k}`, has = objects.filter(o => Object.hasOwn(o, k)), to = props && child(props, k) || (rest && isMap(rest.value) ? rest : undefined);
      if ((b.value.required ?? []).includes(k) && has.length < objects.length) problems.push(`нет поля ${p} в значении ${short(objects.find(o => !Object.hasOwn(o, k)))}`);
      if (to) narrow(own && child(own, k) || more, has.map(o => o[k]), to, p);
    }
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
