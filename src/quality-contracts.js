// Проверки соглашений генератора. Работаем только с локальными ссылками, без загрузки схем из сети.
import { Ajv2020 } from 'ajv/dist/2020.js';
import { fullFormats } from 'ajv-formats/dist/formats.js';
import { inInt64 } from './bigint.js';

                                       
                                                                                            

function resolve(doc      , ref        ) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return;
  let value = doc;
  for (const token of ref.slice(2).split('/')) {
    const key = token.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!value || !Object.hasOwn(value, key)) return;
    value = value[key];
  }
  return value;
}

function checkRefs(doc      , issue       ) {
  function visit(node      , path        ) {
    if (!node || typeof node !== 'object') return;
    if ('$ref' in node && !resolve(doc, node.$ref)) issue('reference', `${path}: не найдена ссылка ${node.$ref}`);
    if (Array.isArray(node.enum) && node.type) {
      const nullable = Array.isArray(node.type) && node.type.includes('null');
      if (nullable !== node.enum.includes(null)) issue('enum-null', `${path}: type и enum расходятся в допустимости null`);
    }
    for (const [k, value] of Object.entries(node)) visit(value, `${path}/${k}`);
  }
  visit(doc, '#');
}

export function checkOpenapi(api      , issue       ) {
  if (api.openapi !== '3.1.0' || !api.info?.title || !api.paths || !api.components?.schemas)
    issue('document', 'ожидался OpenAPI 3.1.0 с info, paths и components.schemas');
  checkRefs(api, issue);
  const seen = new Set        ();
  for (const [path, methods] of Object.entries      (api.paths ?? {})) {
    for (const [verb, op] of Object.entries      (methods)) {
      const where = `${verb.toUpperCase()} ${path}`;
      const id = op.operationId?.toLowerCase();
      if (!id || seen.has(id)) issue('operation-id', `${where}: пропущен или повторяется operationId ${op.operationId ?? ''}`);
      seen.add(id);
      if (!Object.keys(op.responses ?? {}).length) issue('responses', `${where}: нет ответов`);
      const params = new Set        ();
      const vars = new Set([...path.matchAll(/\{([^}]+)\}/g)].map(m => m[1]));
      for (const p of op.parameters ?? []) {
        const key = `${p.in}:${p.name}`;
        if (params.has(key)) issue('parameter', `${where}: повторяется ${key}`);
        params.add(key);
        if (p.in === 'path' && (!vars.delete(p.name) || !p.required))
          issue('path', `${where}: ${key} должен быть обязательным и присутствовать в пути`);
      }
      for (const v of vars) issue('path', `${where}: нет описания параметра ${v}`);
    }
  }
}

export function checkAsyncapi(api      , issue       ) {
  if (api.asyncapi !== '3.0.0' || !api.info?.title || !api.channels || !api.operations || !api.components?.messages)
    issue('document', 'ожидался AsyncAPI 3.0.0 с info, channels, operations и components.messages');
  checkRefs(api, issue);
  const sent = new Set        ();
  for (const [id, op] of Object.entries      (api.operations ?? {})) {
    const ref = op.channel?.$ref, channel = resolve(api, ref);
    if (op.action === 'receive') {
      const [name, msg] = Object.entries      (channel?.messages ?? {})[0] ?? [];
      if (!channel?.address || !name || op.messages?.length !== 1 || op.messages[0].$ref !== `${ref}/messages/${name}` || !op.bindings?.kafka?.groupId?.const || !op['x-command'] ||
          (msg .payload?.$ref ?? msg .payload?.properties?.data?.$ref) !== `#/components/schemas/${name}`) issue('receive', `${id}: нужны тема, группа, команда и схема сообщения`);
      continue;
    }
    if (op.action !== 'send' || !channel?.address || !channel.messages || !op.messages?.length) {
      issue('send', `${id}: нужен канал отправки с адресом и сообщениями`);
      continue;
    }
    const expected = new Set(Object.keys(channel.messages).map(key => `${ref}/messages/${key}`));
    for (const msg of op.messages) {
      if (!expected.delete(msg.$ref)) issue('channel', `${id}: повтор или сообщение другого канала ${msg.$ref}`);
      const target = resolve(api, msg.$ref);
      if (target?.$ref) sent.add(target.$ref);
    }
    for (const missing of expected) issue('channel', `${id}: нет отправки ${missing}`);
  }
  for (const [id, msg] of Object.entries      (api.components?.messages ?? {})) {
    if (!sent.has(`#/components/messages/${id}`)) issue('unused', `${id}: сообщение не отправляется`);
    const [envelope, data] = msg.payload?.allOf ?? [];
    if (msg.name === id && msg.payload?.$ref === `#/components/schemas/${id}` && msg.headers?.properties?.id) continue;   // format: data — конверта нет, номер в заголовке
    if (msg.name !== id || envelope?.$ref !== '#/components/schemas/Envelope' ||
        data?.properties?.type?.const !== id || data?.properties?.data?.$ref !== `#/components/schemas/${id}`)
      issue('envelope', `${id}: имя, тип или данные события не совпадают с конвертом`);
  }
}

// Ключ — якорь операции. Сопоставляем примеры в порядке справочника, запрос, затем ответы.
                                                    
export function checkExamples(api      , cards                      , issue       ) {
  const ajv = new Ajv2020({ strict: false, inlineRefs: false, ownProperties: true, formats: fullFormats });
  // В сгенерированном API формат int64 — число клиента JS, int64-decimal — строка.
  ajv.addFormat('int64', { type: 'number', validate: Number.isSafeInteger });
  ajv.addFormat('int64-decimal', (s        ) => /^(0|-?[1-9][0-9]{0,18})$/.test(s) && inInt64(BigInt(s)));
  const root = 'urn:specscript:api';
  ajv.addSchema(api, root);
  for (const [path, methods] of Object.entries      (api.paths)) {
    for (const [verb, op] of Object.entries      (methods)) {
      const id = op.operationId, key = `op-${id.toLowerCase()}`, blocks = cards.get(key);
      if (!blocks) { issue('card', `${id}: нет карточки операции`); continue; }
      const pointer = `${root}#/paths/${path.replaceAll('~', '~0').replaceAll('/', '~1')}/${verb}`;
      const [request, ...examples] = blocks;
      const endpoint = `${verb.toUpperCase()} ${(api.servers?.[0]?.url ?? '').replace(/\/$/, '')}${path}`;
      if (request?.text.split(/[?\n]/)[0] !== endpoint) issue('request', `${id}: ожидался ${endpoint}`, request?.line);
      const [url = '', ...headers] = request?.text.split('\n') ?? [];
      const query = new URLSearchParams(url.split('?')[1] ?? '');
      for (const [i, p] of (op.parameters ?? []).entries()) {
        if (p.in !== 'query' && p.in !== 'header') continue;
        const raw = p.in === 'query' ? query.get(p.name) :
          headers.find(h => h.startsWith(p.name + ':'))?.slice(p.name.length + 1).trim();
        if (raw == null) {
          if (p.required) issue('parameter', `${id}: нет ${p.in} ${p.name}`, request?.line);
          continue;
        }
        const t = Array.isArray(p.schema.type) ? p.schema.type[0] : p.schema.type;
        const value = t === 'integer' && /^-?\d+$/.test(raw) ? Number(raw) :
          t === 'array' ? raw.split(',') : t === 'boolean' && /^(true|false)$/.test(raw) ? raw === 'true' : raw;
        const check = ajv.getSchema(`${pointer}/parameters/${i}/schema`);
        if (!check || !check(value)) issue('parameter', `${id}: неверный ${p.in} ${p.name}`, request?.line);
      }
      // Последний блок — распечатка OpenAPI, он не является примером тела.
      examples.pop();
      const parts                   = [['requestBody', op.requestBody],
        ...Object.entries      (op.responses).map(([k, v])                 => [`responses/${k}`, v])];
      for (const [part, msg] of parts) {
        const media = msg?.content?.['application/json'];
        if (!media) continue;
        const b = examples.shift(), where = `${id} ${part}`;
        if (!b) { issue('missing', `${where}: нет примера JSON`, request?.line); continue; }
        try {
          const schema = ajv.getSchema(`${pointer}/${part}/content/application~1json/schema`);
          if (!schema) issue('schema', `${where}: нет схемы JSON`, b.line);
          else if (!schema(JSON.parse(b.text))) issue('example', `${where}: ${ajv.errorsText(schema.errors)}`, b.line);
        } catch (e) { issue('example', `${where}: ${e}`, b.line); }
      }
      if (examples.length) issue('extra', `${id}: лишний пример JSON`, examples[0].line);
    }
  }
}
