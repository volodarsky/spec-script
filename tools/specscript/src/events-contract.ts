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
