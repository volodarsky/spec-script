// События по агрегатам (AsyncAPI — emit-events) и контракт событий без брокера — для снимка миграций (evolve): событие
// и тогда читает другая версия сервиса — из outbox.
import type { IR } from './lib.ts';
import { branchesOf } from './lib.ts';
import { branchEmissions } from './events.ts';
import { modelsUsed, objectOf } from './schema.ts';
import { snake, type EventRoute, type Profile } from './rel.ts';

// агрегат -> события о нём (по всем веткам команд, в порядке модели)
export function eventsByAggregate(ir: IR): Record<string, string[]> {
  const about: Record<string, string[]> = {};
  for (const [aName, a] of Object.entries<any>(ir.aggregates))
    for (const c of Object.values<any>(a.commands))
      for (const b of branchesOf(c))
        for (const { event, about: agg } of branchEmissions(aName, b)) {
          const list = (about[agg] ??= []);
          if (!list.includes(event)) list.push(event);
        }
  return about;
}

// Сообщение каждого события в Kafka: общее правило и исключения из events.topics. own — у события своя настройка.
export type Message = { aggregate: string; event: string; topic: string; key?: string; headers: string[]; data: boolean; own: boolean };
export function eventMessages(ir: IR, profile: Profile): Message[] {
  const ev = profile.events ?? {}, about = eventsByAggregate(ir), problems: string[] = [], out: Message[] = [];
  const bad = (at: string, text: string) => { problems.push(`профиль: events.topics.${at} — ${text}`); };
  const topicOk = (at: string, t: unknown) => { if (typeof t !== 'string' || !/^[A-Za-z0-9._-]{1,249}$/.test(t)) bad(at, 'имя темы: латиница, цифры, точка, _ и -, не больше 249 знаков'); };
  for (const [a, set] of Object.entries(ev.topics ?? {})) {
    if (!ir.aggregates[a]) { bad(a, 'нет такого агрегата'); continue; }
    if (typeof set === 'string') { topicOk(a, set); continue; }
    if (!set || typeof set !== 'object' || Array.isArray(set)) { bad(a, 'тема или настройки событий'); continue; }
    for (const [e, r] of Object.entries(set)) {
      const at = `${a}.${e}`;
      if (e === 'topic') { topicOk(at, r); continue; }
      if (!about[a]?.includes(e)) { bad(at, `у ${a} нет события ${e} (есть ${about[a]?.join(', ') || 'ни одного'})`); continue; }
      if (!r || typeof r !== 'object' || Array.isArray(r)) { bad(at, 'нужны topic, key, headers или format'); continue; }
      for (const k of Object.keys(r)) if (!['topic', 'key', 'headers', 'format'].includes(k)) bad(`${at}.${k}`, 'нет такой настройки (есть topic, key, headers, format)');
      if (r.topic !== undefined) topicOk(`${at}.topic`, r.topic);
      if (r.format !== undefined && r.format !== 'envelope' && r.format !== 'data') bad(`${at}.format`, 'envelope или data');
      // ключ и заголовок — текст, поэтому поле простое
      const field = (k: string, f: unknown) => {
        const fd = typeof f === 'string' ? (ir.events as any)[e][f] : undefined;
        if (!fd) return void bad(`${at}.${k}`, `у события ${e} нет поля ${f} (есть ${Object.keys((ir.events as any)[e]).join(', ')})`);
        const type = [objectOf({ [f as string]: fd }, [], m => m).properties[f as string]].flatMap((s: any) => s.type ?? []).filter((t: string) => t !== 'null')[0];
        if (!['string', 'integer', 'boolean'].includes(type)) bad(`${at}.${k}`, `поле ${f} — не строка, целое, логическое или значение enum`);
        return fd;
      };
      if (r.key !== undefined && r.key !== 'aggregateId' && field('key', r.key)?.optional) bad(`${at}.key`, `поле ${r.key} необязательное: без значения порядок событий не сохранить`);
      if (r.headers !== undefined && !Array.isArray(r.headers)) bad(`${at}.headers`, 'список полей события');
      else for (const [i, h] of (r.headers ?? []).entries()) {
        if (h === 'type' || h === 'id') bad(`${at}.headers`, `${h} — служебный заголовок: он есть у каждого сообщения`);
        else if ((h === 'source' || h === 'time') && r.format === 'data') bad(`${at}.headers`, `${h} — служебный заголовок сообщения без конверта: ${h === 'source' ? 'отправитель' : 'время события'}`);
        else if (r.headers!.indexOf(h) < i) bad(`${at}.headers`, `${h} — дважды`);
        else field('headers', h);
      }
    }
  }
  if (problems.length) throw new Error(problems.join('\n'));
  for (const a of Object.keys(ir.aggregates)) for (const event of about[a] ?? []) {
    const set = ev.topics?.[a], r = typeof set === 'object' ? set[event] as EventRoute | undefined : undefined;
    out.push({ aggregate: a, event, topic: r?.topic ?? (typeof set === 'string' ? set : set?.topic) ?? `${ev.source}.${snake(a)}`,
      ...(r?.key && r.key !== 'aggregateId' && { key: r.key }), headers: r?.headers ?? [], data: r?.format === 'data', own: !!r });
  }
  // событие о двух агрегатах — одно сообщение в контракте: ключ, заголовки и формат у него общие
  const shape = (m: Message) => JSON.stringify([m.key, m.headers, m.data]);
  for (const m of out) { const x = out.find(y => y.event === m.event)!; if (shape(x) !== shape(m)) throw new Error(`профиль: events.topics — событие ${m.event} бывает у ${x.aggregate} и ${m.aggregate}: ключ, заголовки и формат нужны одинаковые`); }
  return out;
}

// Приём сообщений: записи events.consume, проверенные по модели
export type Consumer = { name: string; topic: string; group: string; message: string; aggregate: string; command: string; record?: string; type?: string; envelope: boolean; errors?: string; formerSource?: string; formerIds?: 'plain' };
const CONSUME = ['topic', 'group', 'message', 'command', 'record', 'type', 'format', 'errors', 'formerSource', 'formerIds'];
const kindOf = (f: any): string => f.type === 'list' ? `${kindOf(f.of)}[]` : String(f.type).startsWith('ref:') ? 'string' : f.type === 'enum' ? f.enum : f.type === 'model' ? f.model : f.big ? 'int64 @bigint' : f.type;
export function consumers(ir: IR, profile: Profile): Consumer[] {
  const ev = profile.events ?? {}, list = ev.consume;
  if (list === undefined) return [];
  const problems: string[] = [], out: Consumer[] = [];
  if (!list || typeof list !== 'object' || Array.isArray(list)) throw new Error('профиль: events.consume — записи «имя: { topic, group, message, command }»');
  if (ev.broker !== 'kafka') throw new Error('профиль: events.consume — нужен events.broker: kafka');
  if (profile.api?.kind !== 'http') throw new Error('профиль: events.consume — нужен api.kind: http (разбор данных команды — в пакете api)');
  const topicOk = (t: unknown): t is string => typeof t === 'string' && /^[A-Za-z0-9._-]{1,249}$/.test(t);
  for (const [name, c] of Object.entries(list)) {
    const bad = (text: string, key = '') => { problems.push(`профиль: events.consume.${name}${key && `.${key}`} — ${text}`); };
    if (!/^[a-z][a-z0-9-]*$/.test(name)) bad('имя записи: латиница в нижнем регистре, цифры, -');
    if (!c || typeof c !== 'object' || Array.isArray(c)) { bad('нужны topic, group, message и command'); continue; }
    for (const k of Object.keys(c)) if (!CONSUME.includes(k)) bad(`нет такой настройки (есть ${CONSUME.join(', ')})`, k);
    for (const k of ['topic', ...(c.errors === undefined ? [] : ['errors'])] as const) if (!topicOk((c as any)[k])) bad('имя темы: латиница, цифры, точка, _ и -, не больше 249 знаков', k);
    if (c.errors !== undefined && c.errors === c.topic) bad('та же тема, что topic: отказ вернулся бы на вход', 'errors');
    for (const k of ['group', ...(c.type === undefined ? [] : ['type'])] as const) if (typeof (c as any)[k] !== 'string' || !(c as any)[k].trim()) bad('нужна непустая строка', k);
    if (c.format !== undefined && c.format !== 'envelope' && c.format !== 'data') bad('envelope или data', 'format');
    if (c.formerSource !== undefined && typeof c.formerSource !== 'string') bad('имя отправителя; пустая строка — он себя не называл', 'formerSource');
    if (c.formerIds !== undefined && c.formerIds !== 'plain') bad('только plain: до 1.71.0 в номерах сообщений не было # и /', 'formerIds');
    // у одной темы в одной группе каждое сообщение получает только один читатель
    const twin = out.find(x => x.topic === c.topic && x.group === c.group);
    if (twin) bad(`тему ${c.topic} в этой группе уже читает ${twin.name}: сообщения разделились бы между ними — нужна своя группа`, 'group');
    const fields = typeof c.message === 'string' && Object.hasOwn(ir.messages ?? {}, c.message) ? ir.messages![c.message] : undefined;
    if (!fields) bad(`нет модели ${c.message} с @message (есть ${Object.keys(ir.messages ?? {}).join(', ') || 'ни одной'})`, 'message');
    const [aggregate, command, more] = String(c.command ?? '').split('.');
    const cmd = !more && Object.hasOwn(ir.aggregates, aggregate) && Object.hasOwn(ir.aggregates[aggregate].commands, command ?? '') ? ir.aggregates[aggregate].commands[command] : undefined;
    if (!cmd) bad(`нет команды ${c.command}: нужна «Агрегат.Команда»`, 'command');
    if (!fields || !cmd) continue;
    if (!cmd.actors.includes('System')) bad(`${c.command} выполняет система: добавьте System в @by`, 'command');
    if (cmd.internal) bad(`${c.command} — @internalCommand: её вызывают только другие команды`, 'command');
    if (cmd.factory) { if (c.record !== undefined) bad(`${c.command} создаёт запись: выбирать её не нужно`, 'record'); }
    else if (c.record === undefined) bad(`нужно поле сообщения ${c.message} с id записи ${aggregate}`, 'record');
    else if (!Object.hasOwn(fields, c.record)) bad(`у ${c.message} нет поля ${c.record} (есть ${Object.keys(fields).join(', ')})`, 'record');
    else if (kindOf(fields[c.record]) !== 'string' || fields[c.record].optional) bad(`${c.message}.${c.record} — нужно обязательное поле string`, 'record');
    const params = cmd.params as Record<string, any>;
    for (const [f, fd] of Object.entries<any>(fields)) {
      const p = Object.hasOwn(params, f) ? params[f] : undefined;
      if (!p) { if (f !== c.record) bad(`${c.message}.${f}: у ${c.command} нет такого параметра`, 'message'); continue; }
      if (kindOf(fd) !== kindOf(p)) bad(`${c.message}.${f}: ${kindOf(fd)}, а параметр ${c.command} — ${kindOf(p)}`, 'message');
      else if (fd.optional && !p.optional) bad(`${c.message}.${f}: необязательное, а параметр ${c.command} обязательный`, 'message');
      else if (fd.type === 'model' || fd.type === 'list' && ['model', 'list', 'json'].includes(fd.of?.type) || fd.type === 'list' && p.optional) bad(`${c.message}.${f}: структуры, списки структур и необязательные списки из сообщения не принимаются`, 'message');
    }
    for (const [p, pd] of Object.entries(params)) if (!pd.optional && !Object.hasOwn(fields, p)) bad(`${c.message}: нет поля ${p} — это обязательный параметр ${c.command}`, 'message');
    out.push({ name, topic: c.topic, group: c.group, message: c.message, aggregate, command, ...(c.record !== undefined && { record: c.record }), ...(c.type !== undefined && { type: c.type }), envelope: c.format === 'envelope', ...(c.errors !== undefined && { errors: c.errors }), ...(c.formerSource !== undefined && { formerSource: c.formerSource }), ...(c.formerIds !== undefined && { formerIds: c.formerIds }) });
  }
  if (problems.length) throw new Error(problems.join('\n'));
  return out;
}

// Схемы данных событий и вложенных структур. required — без необязательных: у них нет значения и в старом событии.
function eventSchemas(ir: IR): Record<string, any> {
  const schemas: Record<string, any> = {}, types = new Set<string>(), models = ir.types as Record<string, any>;
  for (const [e, fields] of Object.entries<any>(ir.events)) {
    schemas[e] = objectOf(fields, Object.keys(fields).filter(k => !fields[k].optional), m => m);
    modelsUsed(ir, fields, types);
  }
  for (const m of [...types].sort()) schemas[m] = objectOf(models[m], Object.keys(models[m]).filter(k => !models[m][k].optional), x => x);
  return schemas;
}

// Контракт без брокера: темы нет, получатель — обработчики этого же сервиса. Есть Kafka или событий нет — undefined.
export function localEvents(ir: IR, profile: Profile) {
  if (profile.events?.broker === 'kafka' || !Object.keys(ir.events ?? {}).length) return;
  const about = eventsByAggregate(ir);
  return { delivery: 'outbox', channels: Object.fromEntries(Object.keys(ir.aggregates).filter(a => about[a]).map(a => [snake(a), { messages: Object.fromEntries(about[a].map(e => [e, {}])) }])),
    components: { schemas: eventSchemas(ir) } };
}
