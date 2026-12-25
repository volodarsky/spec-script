// Маршруты событий между сервисами (specscript routes, M4 плана 1.49): дойдёт ли сообщение одного до команды другого. Источник —
// контракты zz_asyncapi.json: модель чужого сервиса не нужна. Одной темы мало: сверяются тип, формат, поля, их значения и
// ключ. Это статическая связь — что сообщение на самом деле прошло, показывает прогон (e2e --events).
import { processesText, stepText,                         } from './event-process.js';
                                             

                                  
// handlers — ручные обработчики событий из profile.yaml: в контракте их нет, известны только у проекта, заданного каталогом
// processes, step — у проекта с моделью (каталог): события внутри сервиса и команда как шаг процесса
                                                                                                                               
                                                                                                                        
                                                                                                                                                                                      
                                                                               
                                                           
                                                                                                                                     
                                                                                                                  
                                                                                                                                                 
                                                                                       // событие берёт код impl/: со слов профиля, не проверено

const at = (doc     , x     )      => {
  for (let n = 0; x?.$ref && n < 10; n++) x = String(x.$ref).replace(/^#\//, '').split('/').reduce((o     , k) => o?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], doc);
  return x;
};
                                                                                                                                   
                                                                                                                                                                                         

function sentBy({ service, doc }          )         {
  return Object.values     (doc.operations ?? {}).filter(o => o.action === 'send').flatMap(o => {
    const ch = at(doc, o.channel);
    return Object.entries     (ch?.messages ?? {}).map(([event, ref]) => {
      // конверт — allOf [Envelope, { data }]; без него значение и есть данные события
      const m = at(doc, ref), all = m.payload?.allOf                     , own = all?.map(x => at(doc, x)).find(x => x?.properties?.data?.$ref);
      return { service, doc, event: m.headers?.properties?.type?.const ?? event, topic: ch.address, envelope: !!all, data: at(doc, own ? own.properties.data : m.payload), ...(m.bindings?.kafka?.key?.['x-event-field'] ? { key: m.bindings.kafka.key['x-event-field'] } : {}) };
    });
  });
}
function takenBy({ service, doc }          )          {
  return Object.entries     (doc.operations ?? {}).filter(([, o]) => o.action === 'receive').map(([name, o]) => {
    const ch = at(doc, o.channel), m = at(doc, Object.values(ch.messages)[0]), data = m.payload?.properties?.data;
    return { service, doc, consumer: name.replace(/^receive_/, ''), command: o['x-command'], ...(o['x-record'] ? { record: o['x-record'] } : {}), group: o.bindings?.kafka?.groupId?.const, topic: ch.address,
      ...(m.headers?.properties?.type?.const ? { type: m.headers.properties.type.const } : {}), envelope: !!data, data: at(doc, data ?? m.payload) };
  });
}

const kinds = (s        ) => [s.type].flat().filter(t => t !== 'null'), nullable = (s        ) => [s.type].flat().includes('null');
const shape = (s        ) => `${kinds(s).join('|') || 'любое'}${s.format ? ` (${s.format})` : ''}`;
// что получатель не примет из того, что отправитель вправе прислать
function differences(from      , to       )           {
  const out           = [];
  const compare = (a0     , b0     , path        )       => {
    const a = at(from.doc, a0), b = at(to.doc, b0);
    if (!a || !b) return;
    if (kinds(b).length && (kinds(a).join() !== kinds(b).join() || (b.format ?? '') !== (a.format ?? ''))) { out.push(`${path}: приходит ${shape(a)}, а нужно ${shape(b)}`); return; }
    if (b.enum) {
      const extra = a.enum ? a.enum.filter((v         ) => !b.enum.includes(v)) : undefined;
      if (!extra) out.push(`${path}: приходит любая строка, а нужно одно из ${b.enum.join(', ')}`);
      else if (extra.length) out.push(`${path}: получатель не знает значений ${extra.join(', ')}`);
    }
    if (kinds(b)[0] === 'array') compare(a.items, b.items, `${path}[]`);
    if (b.properties) for (const [k, s] of Object.entries     (b.properties)) {
      const need = (b.required ?? []).includes(k), p = `${path ? `${path}.` : ''}${k}`, has = a.properties?.[k];
      if (!has) { if (need) out.push(`нет поля ${p}`); continue; }
      if (need && (!(a.required ?? []).includes(k) || nullable(at(from.doc, has)))) out.push(`${p}: у отправителя необязательное, а нужно всегда`);
      compare(has, s, p);
    }
  };
  compare(from.data, to.data, '');
  return out;
}

export function eventRoutes(contracts            )         {
  const sent = contracts.flatMap(sentBy), taken = contracts.flatMap(takenBy), routes          = [];
  const known = (service        ) => contracts.find(c => c.service === service) ;
  const stepsOf = (s      ) => { const p = known(s.service).processes?.find(p => p.event === s.event); return p ? { steps: p.steps } : {}; };
  const stepAt = (t       ) => { const step = known(t.service).step; return step ? { step: step(t.command) } : {}; };
  for (const t of taken) {
    const here = sent.filter(s => s.topic === t.topic);
    for (const s of here) {
      const problems           = [], notes           = [], head = { from: { service: s.service, event: s.event, ...stepsOf(s) }, to: { service: t.service, consumer: t.consumer, command: t.command, group: t.group, ...stepAt(t) }, topic: t.topic };
      if (t.type !== undefined && t.type !== s.event) { routes.push({ ...head, status: 'skipped', problems, notes: [`берутся только ${t.type}`] }); continue; }
      if (t.envelope !== s.envelope) problems.push(s.envelope ? 'приходит конверт, а получатель ждёт только данные: format: envelope у получателя или format: data у отправителя'
        : 'приходят только данные, а получатель ждёт конверт: format: data у получателя или format: envelope у отправителя');
      problems.push(...differences(s, t));
      if (t.type === undefined && here.length > 1) notes.push(`в теме ${here.length} вида событий, а type не задан: команда получит каждое`);
      if (t.record && s.key && s.key !== t.record) notes.push(`ключ сообщения — ${s.key}, а запись выбирает ${t.record}: порядок сообщений одной записи не гарантирован`);
      routes.push({ ...head, status: problems.length ? 'mismatch' : 'ok', problems, notes });
    }
  }
  const live = (r       ) => r.status !== 'skipped';
  return { services: contracts.map(c => c.service), routes, processes: contracts.flatMap(c => c.processes ?? []),
    unfed: taken.filter(t => !routes.some(r => live(r) && r.to.service === t.service && r.to.consumer === t.consumer)).map(t => ({ service: t.service, consumer: t.consumer, topic: t.topic, command: t.command })),
    unread: sent.filter(s => !routes.some(r => live(r) && r.from.service === s.service && r.from.event === s.event && r.topic === s.topic)).map(s => ({ service: s.service, event: s.event, topic: s.topic })),
    manual: contracts.flatMap(c => sentBy(c).flatMap(s => (c.handlers ?? []).filter(h => h.on === s.event).map((h)         => ({ service: s.service, event: s.event, topic: s.topic, file: h.file, ...(h.changes ? { changes: h.changes } : {}), ...(h.note ? { note: h.note } : {}) })))) };
}

export function routesText(x        )           {
  const n = (s                 ) => x.routes.filter(r => r.status === s).length, out = [`Сервисы: ${x.services.join(', ')}; маршрутов через брокер: ${n('ok') + n('mismatch')}, не сходится: ${n('mismatch')}`];
  for (const r of x.routes) if (r.status !== 'skipped') {
    out.push('', `${r.status === 'ok' ? '✔' : '✖'} ${r.from.service}: ${r.from.event} → ${r.topic} → ${r.to.service}: ${r.to.command} (группа ${r.to.group})`);
    for (const s of r.from.steps ?? []) out.push(`    записывает ${stepText(s)} — ${r.from.service}: ${s.book[0]}`);
    if (r.to.step) out.push(`    выполняет ${stepText(r.to.step)} — ${r.to.service}: ${r.to.step.book[0]}${r.to.step.events.length ? `; события: ${r.to.step.events.join(', ')}` : ''}`);
    for (const p of r.problems) out.push(`    ${p}`);
    for (const p of r.notes) out.push(`    ⚠ ${p}`);
  }
  if (x.unfed.length) out.push('', 'Отправителя нет среди этих сервисов:', ...x.unfed.map(t => `  ${t.service}: ${t.topic} → ${t.command}`));
  out.push(...processesText(x.processes, new Set(x.unread.map(u => `${u.service}.${u.event}`))));
  const manual = x.manual.filter(m => !x.processes.some(p => p.service === m.service));
  if (manual.length) out.push('', 'Обрабатывает код проекта (profile.yaml: handlers; что он делает, не проверено):',
    ...manual.map(m => `  ${m.service}: ${m.event} → ${m.file}${m.changes ? `; меняет: ${m.changes.join(', ')}` : ''}${m.note ? `; ${m.note}` : ''}`));
  if (x.unread.length) out.push('', `Получателя нет среди этих сервисов: ${x.unread.length}`, ...x.unread.map(t => `  ${t.service}: ${t.event} → ${t.topic}`));
  return out;
}
