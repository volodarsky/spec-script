// Чтение контракта AsyncAPI 3 для routes: какие сообщения отправляет и принимает операция и что у них внутри. Контракт бывает
// чужим, поэтому каждая неудача — не пустое место, а Unread: операция, место в документе, ссылка и причина. Внешние документы
// не загружаются.

export type Reason = 'missing' | 'type' | 'external' | 'cycle' | 'limit' | 'unsupported';
/** Чего прочитать не удалось: at — место в документе (JSON Pointer), ref — ссылка, на которой чтение остановилось. */
export type Unread = { service: string; file?: string; operation: string; message?: string; topic?: string; at: string; ref?: string; reason: Reason; text: string };
export type Doc = { service: string; doc: any; file?: string };
export type Node = { value: any; at: string };
export type Read<T> = { ok: true; value: T } | { ok: false; problem: Unread };
/** Значение события: envelope — в конверте (поле data) или само по себе. */
export type Body = { envelope: boolean; data: Node };
/** Сообщение операции: type — из заголовка или конверта, если контракт его называет; key — поле ключа Kafka. */
export type Message = { id: string; type?: string; key?: string; body: Read<Body> };
/** messages — выбранные операцией сообщения, которые удалось найти; unread — неудачи, не зависящие от другой стороны. */
export type Operation = { service: string; id: string; action: 'send' | 'receive'; value: any; topic?: string; messages: Message[]; unread: Unread[] };

const LINKS = 100;   // ссылок подряд: длиннее — ошибка документа
const isObject = (x: unknown): x is Record<string, any> => typeof x === 'object' && x !== null && !Array.isArray(x);
const nameOf = (x: unknown) => (x === null ? 'null' : Array.isArray(x) ? 'список' : typeof x === 'object' ? 'объект' : `${typeof x} ${JSON.stringify(x).slice(0, 40)}`);
const esc = (k: string) => k.replaceAll('~', '~0').replaceAll('/', '~1');

class Stop extends Error {
  at: string; reason: Reason; ref?: string;
  constructor(reason: Reason, at: string, text: string, ref?: string) { super(text); this.reason = reason; this.at = at; this.ref = ref; }
}
export const stop = (reason: Reason, at: string, text: string, ref?: string): never => { throw new Stop(reason, at, text, ref); };

/** Чтение от имени одной операции: неудача становится данными, ошибка программы остаётся ошибкой. */
export function attempt<T>(who: Omit<Unread, 'at' | 'ref' | 'reason' | 'text'>, read: () => T): Read<T> {
  try { return { ok: true, value: read() }; } catch (e) {
    if (!(e instanceof Stop)) throw e;
    return { ok: false, problem: { ...who, at: e.at, ...(e.ref === undefined ? {} : { ref: e.ref }), reason: e.reason, text: e.message } };
  }
}

/** Поле объекта или элемент списка; только собственные ключи. Нет — undefined. */
export function child(n: Node, key: string): Node | undefined {
  if (Array.isArray(n.value) ? !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= n.value.length : !isObject(n.value) || !Object.hasOwn(n.value, key)) return undefined;
  return { value: n.value[key], at: `${n.at}/${esc(key)}` };
}
const linkOf = (n: Node): string | undefined => {
  if (!isObject(n.value) || !Object.hasOwn(n.value, '$ref')) return undefined;
  return typeof n.value.$ref === 'string' ? n.value.$ref : stop('type', n.at, `$ref — не строка, а ${nameOf(n.value.$ref)}`);
};

/** Идёт по ссылкам до самого узла. Путь ссылки тоже вправе проходить через ссылку: #/channels/a/messages/X, где a — $ref. */
export function follow(doc: any, from: Node, seen: string[] = []): Node {
  let n = from;
  for (;;) {
    const ref = linkOf(n);
    if (ref === undefined) return n;
    if (seen.includes(n.at)) stop('cycle', from.at, 'ссылки ведут по кругу', ref);
    if (seen.length >= LINKS) stop('limit', from.at, `больше ${LINKS} ссылок подряд`, ref);
    seen = [...seen, n.at];
    if (!ref.startsWith('#')) stop('external', n.at, 'ссылка на другой документ — такие не загружаются', ref);
    let path = '';
    try { path = decodeURIComponent(ref.slice(1)); } catch { stop('type', n.at, 'ссылка записана с ошибкой', ref); }
    if (path && !path.startsWith('/') || /~(?![01])/.test(path)) stop('type', n.at, 'ссылка — не JSON Pointer', ref);
    let to: Node = { value: doc, at: '#' };
    for (const key of path.split('/').slice(1).map(k => k.replaceAll('~1', '/').replaceAll('~0', '~'))) {
      const next = child(to, key) ?? child(follow(doc, to, seen), key);
      if (!next) return stop('missing', n.at, `по ссылке ничего нет: у ${to.at} нет «${key}»`, ref);
      to = next;
    }
    n = to;
  }
}
const object = (doc: any, n: Node, what: string): Node => { const x = follow(doc, n); return isObject(x.value) ? x : stop('type', x.at, `${what} — не объект, а ${nameOf(x.value)}`, isObject(n.value) ? n.value.$ref : undefined); };
/** Схема: true — подходит любое значение, как пустая схема. */
export const schema = (doc: any, n: Node): Node => {
  const x = follow(doc, n);
  if (x.value === true) return { value: {}, at: x.at };
  return x.value === false ? stop('unsupported', x.at, 'схема false не принимает ничего') : object(doc, n, 'схема');
};
const at = (doc: any, n: Node | undefined, key: string, what = key): Node | undefined => { const x = n && child(n, key); return x && object(doc, x, what); };

// Конверт SpecScript (specrt.Envelope): отправитель описывает все его поля — сразу или частями allOf, где одна из частей
// уточняет data. Просто allOf или просто поле data — ещё не конверт.
const ENVELOPE = ['id', 'type', 'source', 'data'];
function bodyOf(doc: any, message: Node): { type?: string; body: Body } {
  let payload = child(message, 'payload') ?? stop('unsupported', message.at, 'у сообщения нет payload: что в нём, контракт не говорит');
  if (isObject(payload.value) && Object.hasOwn(payload.value, 'schemaFormat')) {
    const format = String(payload.value.schemaFormat);
    if (!/^application\/(vnd\.aai\.asyncapi|schema)\+(json|yaml)\b/.test(format)) stop('unsupported', payload.at, `схема в формате ${format} не сверяется`);
    payload = child(payload, 'schema') ?? stop('missing', payload.at, 'schemaFormat есть, а schema нет');
  }
  const top = schema(doc, payload), all = child(top, 'allOf');
  if (all && !Array.isArray(all.value)) stop('type', all.at, `allOf — не список, а ${nameOf(all.value)}`);
  const parts = all ? all.value.map((_: unknown, i: number) => schema(doc, child(all, String(i))!)) as Node[] : [top];
  const fields = parts.map(p => at(doc, p, 'properties')).filter(p => p !== undefined);
  if (ENVELOPE.every(k => fields.some(p => Object.hasOwn(p.value, k)))) {
    const own = fields.map(p => child(p, 'data')).filter(d => d !== undefined), exact = own.filter(d => d.value?.$ref !== undefined || d.value?.properties || d.value?.type);
    const types = fields.map(p => at(doc, p, 'type')?.value.const).filter(t => typeof t === 'string');
    return { ...(types[0] ? { type: types[0] } : {}), body: { envelope: true, data: exact.at(-1) ?? own.at(-1)! } };
  }
  // приём SpecScript записывает конверт коротко — прямо в сообщении: объект с одним полем data
  const only = !payload.value.$ref && Object.keys(top.value.properties ?? {}).join() === 'data' && top.value.required?.includes?.('data');
  return { body: only ? { envelope: true, data: child(child(top, 'properties')!, 'data')! } : { envelope: false, data: payload } };
}

/** Операции контракта. Сообщения — перечисленные операцией; списка нет — все сообщения канала, пустой список — ни одного
 *  (AsyncAPI 3.0, Operation Object). Порядок — по именам: от порядка ключей в файле результат не зависит. */
export function operationsOf({ service, doc, file }: Doc): Operation[] {
  const root: Node = { value: doc, at: '#' }, out: Operation[] = [], operations = child(root, 'operations')!;
  for (const id of Object.keys(isObject(operations.value) ? operations.value : {}).sort()) {
    const who = { service, ...(file ? { file } : {}), operation: id }, unread: Unread[] = [];
    const o = attempt(who, () => {
      const op = object(doc, child(operations, id)!, 'операция'), action = op.value.action as Operation['action'];
      return action === 'send' || action === 'receive' ? { op, action } : stop('type', op.at, `action — ${nameOf(action)}, а нужно send или receive`);
    });
    if (!o.ok) { out.push({ service, id, action: 'send', value: {}, messages: [], unread: [o.problem] }); continue; }
    const { op, action } = o.value, made: Operation = { service, id, action, value: op.value, messages: [], unread };
    out.push(made);
    const c = attempt(who, () => {
      const channel = object(doc, child(op, 'channel') ?? stop('missing', op.at, 'у операции нет channel'), 'канал'), address = channel.value.address;
      return typeof address === 'string' && address ? { channel, address } : stop('unsupported', channel.at, 'у канала нет address: тема не названа');
    });
    if (!c.ok) { unread.push(c.problem); continue; }
    const { channel, address } = c.value, place = { ...who, topic: address };
    made.topic = address;
    const listed = attempt(place, () => {
      const messages = at(doc, channel, 'messages', 'messages канала'), own = new Map(Object.keys(messages?.value ?? {}).sort().map(k => [`${messages!.at}/${esc(k)}`, { id: k, node: child(messages!, k)! }]));
      const list = child(op, 'messages');
      if (!list) return [...own.values()].map(m => ({ ok: true as const, value: m }));
      if (!Array.isArray(list.value)) return stop('type', list.at, `messages операции — не список, а ${nameOf(list.value)}`);
      const picked = list.value.map((_: unknown, i: number) => attempt(place, () => {
        const item = child(list, String(i))!, ref = linkOf(item) ?? stop('type', item.at, 'сообщение операции — ссылка на сообщение её канала, а записано само');
        // по дороге может встретиться сообщение канала — оно и выбрано; дальше канал сам ссылается на components
        for (let n = item, k = 0; k < LINKS; k++) {
          const m = own.get(n.at);
          if (m) return m;
          if (linkOf(n) === undefined) break;
          n = step(doc, n);
        }
        return stop('unsupported', item.at, 'сообщение не из канала этой операции', ref);
      }));
      return picked;
    });
    if (!listed.ok) { unread.push(listed.problem); continue; }
    const taken = new Set<string>();
    for (const x of listed.value) {
      if (!x.ok) { unread.push(x.problem); continue; }
      const { id: name, node } = x.value, here = { ...place, message: name };
      if (taken.has(name)) continue;   // одна и та же ссылка дважды
      taken.add(name);
      const m = attempt(here, () => {
        const message = object(doc, node, 'сообщение'), type = at(doc, at(doc, at(doc, message, 'headers'), 'properties'), 'type')?.value;
        const key = message.value.bindings?.kafka?.key?.['x-event-field'];
        return { message, type: typeof type?.const === 'string' ? type.const as string : undefined, key: typeof key === 'string' ? key : undefined };
      });
      if (!m.ok) { unread.push(m.problem); continue; }
      const body = attempt(here, () => bodyOf(doc, m.value.message)), type = m.value.type ?? (body.ok ? body.value.type : undefined);
      made.messages.push({ id: name, ...(type === undefined ? {} : { type }), ...(m.value.key ? { key: m.value.key } : {}), body: body.ok ? { ok: true, value: body.value.body } : body });
      // битая ссылка — ошибка документа, кто бы сообщение ни брал; незнакомая запись мешает только сверке
      if (!body.ok && body.problem.reason !== 'unsupported') unread.push(body.problem);
    }
  }
  return out;
}
/** Одна ссылка: куда ведёт $ref узла, не заходя дальше. */
function step(doc: any, n: Node): Node {
  const ref = linkOf(n)!, up = ref.lastIndexOf('/');
  if (up < 1) return follow(doc, n);
  const parent = follow(doc, { value: { $ref: ref.slice(0, up) }, at: n.at }), key = decodeURIComponent(ref.slice(up + 1)).replaceAll('~1', '/').replaceAll('~0', '~');
  return child(parent, key) ?? follow(doc, n);   // нет такого — follow скажет, где оборвалось
}
