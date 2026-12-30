// Структурное сравнение двух версий (diff, 1.28): переходы автоматов, таблицы PostgreSQL, HTTP API и события.
// Обе версии проходят через один и тот же генератор: граф статусов — statusGraph, таблицы — DDL, контракты — emit-http и
// emit-events во временном каталоге. Файлы проекта не меняются. У базы — её профиль из Git: префикс API, вход и имена
// таблиц заданы там. Ветки сопоставляются по смыслу (команда, исходный статус, условие, результат), а не по номерам.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { stringify } from 'yaml';
import { analyzeModel } from './analyze-model.js';
import { celPlain } from './cel-text.js';
import { scenarioEvidence,                      } from './check.js';
import { schemaSQL } from './ddl.js';
import { schemaObjects } from './schema-objects.js';
import { artifact, renames, sqlFilesDiff, tableLines,                                                           } from './diff-schema.js';
import { colKey, planApi, planEvents, receivedMessages, sentChannels, tableKey } from './evolve.js';
import { labelOf } from './labels.js';
                                   
import { canonicalExpr } from './plan-diff.js';
import { catalog, physical,             } from './reading/catalog.js';
import { creationConditions } from './reading/model-views.js';
import { statusGraph } from './reading/status.js';
import { transitionIndex,                                    } from './reading/transitions.js';
import { buildRel,              } from './rel.js';
import { catalogDiff, catalogOf,                  } from './operations.js';
import { httpEnabled } from './http.js';
                                                           

                                                   
// переход или создание: from нет — создание записи; to нет — статус не меняется. Числовые номера веток — только для справки
// when — условие словами, cel — как написано в модели; expanded — с раскрытыми @rule и @let, если запись отличается.
// excluded — анализ базы или текущей версии установил, что ветка не выполнится: перекрыта ветками blockers или невозможна
                                                                           
                                                                                                                                        
                                
                                                                                                                   
                            
                                                                                                                  
                                                      
  
// Последствие изменения: ветка, которая перестала выполняться или снова может — по выводам анализа обеих версий.
// Сама ветка могла не меняться: её перекрыла соседняя
                                                                                                                                         
                                                                                                               // status нет — агрегат целиком
                                                                                                                                                                           

                                                                                                   
                                                                                         
// renames — возможные переименования (решает человек); sql — дополнения проекта storage/*.sql: сравнены тексты операторов
                                                                                    

                                                                                                                   
                                                                                                             
                                                                                                                             
// причина вместо результата — часть не сравнивалась
                                              
                                                                                                                                                                               

const message = (e         ) => String((e         )?.message ?? e).split('\n')[0];

// ---------- переходы ----------
                                                          
                                                                                                   

function groups(ir    , aggregate        )                     {
  const g = statusGraph(ir, aggregate), a      = ir.aggregates[aggregate], out = new Map               ();
  const status = (s        ) => labelOf(ir, `${a.fields[a.stateField].enum}.${s}`, s);
  const put = (source        , command        , from                    , way                       ) => {
    const k = JSON.stringify([source, command, from ?? null]);
    if (!out.has(k)) out.set(k, { aggregate, source, command, ...(from === undefined ? {} : { from }), ways: [] });
    const ways = out.get(k) .ways;
    ways.push({ ...way, index: ways.length });
  };
  const cel = (command        , source        , ...exprs                        ) => {
    const own = exprs.filter((e)              => !!e), c      = ir.aggregates[source].commands[command];
    const written = own.map(e => c.letSrc?.[e] ?? (ir       ).exprSrc?.[source]?.[e] ?? e).join('; '), expanded = own.join('; ');
    return own.length ? { cel: written, ...(written === expanded ? {} : { expanded }) } : {};
  };
  const target = (to         ) => (to === undefined ? {} : { to, toLabel: status(to) });
  for (const c of g.creation)
    put(c.aggregate, c.command, undefined, { branch: c.branch, key: [c.when, c.createWhen].map(w => (w ? canonicalExpr(w) : '')).join('\u0000'),
      when: creationConditions(ir, c, celPlain).join('; '), ...cel(c.command, c.aggregate, c.when, c.createWhen), ...target(c.to) });
  // клетки, а не рёбра: команда, которая стала доступна в статусе без его смены, — тоже изменение
  for (const s of g.statuses) for (const c of g.commands) {
    const cell = g.cells[s][c];
    if (cell.kind !== 'transition') continue;
    const many = (a.commands[c].branches             ).length > 1;
    for (const w of cell.ways) put(aggregate, c, s, { branch: w.branch, key: w.when ? canonicalExpr(w.when) : '',
      when: w.when ? celPlain(w.when, { ir, agg: aggregate, cmd: c }) : many ? 'иначе' : '', ...cel(c, aggregate, w.when), ...target(w.to) });
  }
  return out;
}

// Сопоставление веток одной команды в одном статусе. Сначала совпавшие целиком, затем то же условие с другим результатом,
// затем тот же результат с другим условием — только если такая пара одна. Неоднозначное остаётся удалением и добавлением.
export function matchWays(before          , after          ) {
  const a = [...before], b = [...after], pairs                     = [], same                     = [];
  const take = (into                    , eq                                   , unique = false) => {
    for (const x of [...a]) {
      const found = b.filter(y => eq(x, y));
      if (!found.length || (unique && (found.length > 1 || a.filter(z => eq(z, found[0])).length > 1))) continue;
      a.splice(a.indexOf(x), 1); b.splice(b.indexOf(found[0]), 1);
      into.push([x, found[0]]);
    }
  };
  take(same, (x, y) => x.key === y.key && x.to === y.to);
  take(pairs, (x, y) => x.key === y.key, true);
  take(pairs, (x, y) => x.to === y.to, true);
  // Порядок важен: выполняется первая подходящая ветка. Сравниваем все сопоставленные пары, и с новым условием тоже;
  // одинаковые ветки (то же условие и результат) неразличимы — по ним о порядке судить нельзя.
  const single = (ws          , w        ) => ws.filter(x => x.key === w.key && x.to === w.to).length === 1;
  const order = [...same.filter(([x, y]) => single(before, x) && single(after, y)), ...pairs].sort((x, y) => x[0].index - y[0].index).map(p => p[1].index);
  return { same, pairs, removed: a, added: b, reordered: order.some((x, i) => i > 0 && x < order[i - 1]) };
}

// ветки, которые по анализу не выполнятся: «Агрегат.Команда#ветка»
                                  
const deadBranches = (ir    )       => new Map(analyzeModel(ir).events.flatMap(e => e.kind === 'finding' && (e.finding.code === 'shadowed' || e.finding.code === 'branch')
  ? [[`${e.finding.command}#${e.finding.branch}`, { kind: e.finding.code, blockers: e.finding.code === 'shadowed' ? e.finding.blockers : [] }]         ] : []));

export function transitionDiff(base    , ir    , was                  , now                  , deadWas       = new Map(), deadNow       = new Map())              {
  const out              = { statuses: [], changes: [], reordered: [], reach: [], notes: [] };
  const show = ({ key: _, index: __, ...way }        , g       , dead      )      => {
    const excluded = dead.get(`${g.source}.${g.command}#${way.branch}`);
    return { ...way, ...(excluded ? { excluded } : {}) };
  };
  const reached = new Set        ();
  const witnesses = (index                             , model    , g       , w        ) => {
    if (!index) return;
    if (g.from !== undefined) return index.edge(g.aggregate, { command: g.command, from: g.from, branch: w.branch, to: w.to }       );
    // создание: у creates — своё место в ветке; одинаковые создания одной ветки различает номер
    const c = statusGraph(model, g.aggregate).creation.filter(c => c.aggregate === g.source && c.command === g.command)[w.index];
    return index.creation(g.aggregate, c);
  };
  for (const aggregate of new Set([...Object.keys(base.aggregates), ...Object.keys(ir.aggregates)])) {
    const x      = base.aggregates[aggregate], y      = ir.aggregates[aggregate], model = y ? ir : base;
    if (!x || !y) out.statuses.push({ kind: y ? 'added' : 'removed', aggregate, label: labelOf(model, aggregate, aggregate) });
    else {
      const a           = x.fields[x.stateField].values, b           = y.fields[y.stateField].values;
      const label = (m    , g     , s        ) => labelOf(m, `${g.fields[g.stateField].enum}.${s}`, s);
      for (const s of a) if (!b.includes(s)) out.statuses.push({ kind: 'removed', aggregate, status: s, label: label(base, x, s) });
      for (const s of b) if (!a.includes(s)) out.statuses.push({ kind: 'added', aggregate, status: s, label: label(ir, y, s) });
    }
    const old = x ? groups(base, aggregate) : new Map               (), cur = y ? groups(ir, aggregate) : new Map               ();
    for (const k of new Set([...old.keys(), ...cur.keys()])) {
      const p = old.get(k), q = cur.get(k), g = (q ?? p) , m = q ? ir : base;
      const { same, pairs, removed, added, reordered } = matchWays(p?.ways ?? [], q?.ways ?? []);
      const ga      = m.aggregates[aggregate];
      const head = { aggregate, source: g.source, command: g.command,
        label: (g.source === aggregate ? '' : labelOf(m, g.source, g.source) + ': ') + labelOf(m, `${g.source}.${g.command}`, g.command),
        ...(g.from === undefined ? {} : { from: g.from, fromLabel: labelOf(m, `${ga.fields[ga.stateField].enum}.${g.from}`, g.from) }) };
      const ex = (a         , b         ) => {
        const before = a && witnesses(was, base, p , a), after = b && witnesses(now, ir, q , b);
        return { ...(before ? { before } : {}), ...(after ? { after } : {}) };
      };
      const rows = [...pairs.map(([a, b]) => ({ at: b.index, c: { kind: 'changed'         , ...head, before: show(a, p , deadWas), after: show(b, q , deadNow), examples: ex(a, b) } })),
        ...removed.map(a => ({ at: a.index, c: { kind: 'removed'         , ...head, before: show(a, p , deadWas), examples: ex(a) } })),
        ...added.map(b => ({ at: b.index, c: { kind: 'added'         , ...head, after: show(b, q , deadNow), examples: ex(undefined, b) } }))];
      out.changes.push(...rows.sort((a, b) => a.at - b.at).map(r => r.c));
      // вывод анализа — о ветке команды целиком: у нескольких исходных статусов он один
      for (const [a, b] of [...same, ...pairs]) {
        const x = show(a, p , deadWas), y = show(b, q , deadNow), id = `${g.source}.${g.command}#${b.branch}`;
        if (!x.excluded === !y.excluded || reached.has(id)) continue;
        reached.add(id);
        out.reach.push({ kind: y.excluded ? 'lost' : 'restored', aggregate, command: `${g.source}.${g.command}`, label: head.label, way: y, excluded: (y.excluded ?? x.excluded)  });
      }
      if (reordered) out.reordered.push({ command: `${g.source}.${g.command}`, from: g.from ?? '' });
    }
  }
  return out;
}

// ---------- таблицы ----------
const columnText = (c        ) => [c.type, c.optional ? 'NULL' : 'NOT NULL', c.ref && `→ ${c.ref}.${c.target}`].filter(Boolean).join(' ');

// таблицы готового DDL: колонки, ключи, индексы и CHECK
function tablesOf({ tables }                            , ddl        )                                   {
  const objects = schemaObjects(ddl);
  return new Map(tables.map(t => [t.table.name, new Map([
    ...t.columns.map((c)                   => [c.name, columnText(c)]), ['PRIMARY KEY', t.primary.join(', ')]                    ,
    ...t.unique.map((u)                   => [`UNIQUE (${u.join(', ')})`, 'да']), ...objects.get(t.table.name) ?? []])]));
}
function compareTables(a                                  , b                                  , owner                                    = () => undefined)                {
  const out                = [];
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(name), y = b.get(name), fields = compareMaps(x ?? new Map(), y ?? new Map()), aggregate = owner(name);
    if (fields.length) out.push({ kind: !x ? 'added' : !y ? 'removed' : 'changed', table: name, ...(aggregate ? { aggregate } : {}), fields });
  }
  return out;
}
export const ddlDiff = (a        , b        ) => compareTables(tablesOf(catalog(a), a), tablesOf(catalog(b), b));

export function schemaDiff(base    , ir    , was         , now         , sql                                        , decided                         )               {
  const pg = (p         ) => p.storage?.kind === 'postgres';
  if (!pg(was) && !pg(now)) return { skipped: 'в профиле нет PostgreSQL' };
  const load = (m    , p         ) => {
    if (!pg(p)) return { tables: new Map                             (), owner: new Map                (), keys: new Map                () };
    const rel = buildRel(m, p), ddl = schemaSQL({ ...rel, sql: undefined });
    const keys = new Map(rel.tables.flatMap((t)                     => [...(t.hosted ? [] : [[t.name, tableKey(t)]                    ]), ...t.columns.filter(c => c.path.length).map((c)                   => [`${t.name}.${c.name}`, `${tableKey(t)}.${colKey(c)}`])]));
    return { tables: tablesOf(physical(rel), ddl), owner: new Map(rel.tables.filter(t => !t.hosted).map(t => [t.name, t.aggregate])), keys };
  };
  let a                         , b                         ;
  try { a = load(base, was); } catch (e) { return { skipped: `таблицы базы не построены: ${message(e)}` }; }
  try { b = load(ir, now); } catch (e) { return { skipped: `таблицы текущей версии не построены: ${message(e)}` }; }
  const tables = compareTables(a.tables, b.tables, t => b.owner.get(t) ?? a.owner.get(t));
  return { tables, renames: renames(tables, a.keys, b.keys, decided), sql: sql ? sqlFilesDiff(sql.before, sql.after) : [] };
}

function compareMaps(a                     , b                     )                {
  const out                = [];
  for (const [field, before] of a) {
    const after = b.get(field);
    if (after === undefined) out.push({ kind: 'removed', field, before });
    else if (after !== before) out.push({ kind: 'changed', field, before, after });
  }
  for (const [field, after] of b) if (!a.has(field)) out.push({ kind: 'added', field, after });
  return out;
}

// ---------- контракты ----------
                               
const LIMITS                     = [['minLength', 'длина от'], ['maxLength', 'длина до'], ['minimum', 'от'], ['maximum', 'до'],
  ['minItems', 'элементов от'], ['maxItems', 'элементов до'], ['pattern', 'образец'], ['format', 'формат'], ['const', 'значение']];
// тип поля словами; всё, что не описано словами, остаётся записью JSON — изменение не теряется
export function schemaText(s     )         {
  if (!s || typeof s !== 'object') return JSON.stringify(s) ?? '—';
  const { description, readOnly, type, $ref, items, enum: values, anyOf, oneOf, allOf, ...rest } = s;
  const parts           = [];
  if ($ref) parts.push(String($ref).split('/').pop() );
  const types = [type].flat().filter(Boolean);
  if (types.length) parts.push(types.map(t => (t === 'array' && items ? `список: ${schemaText(items)}` : t === 'null' ? 'null' : t)).join(' | '));
  for (const [list, sep] of [[anyOf, ' | '], [oneOf, ' | '], [allOf, ' + ']]         ) if (list) parts.push(list.map(schemaText).join(sep));
  if (values) parts.push(`{${values.map(String).join(', ')}}`);
  for (const [k, t] of LIMITS) if (rest[k] !== undefined) { parts.push(`${t} ${rest[k]}`); delete rest[k]; }
  if (rest['x-normalized']) { parts.push(`после нормализации — ${schemaText(rest['x-normalized'])}`); delete rest['x-normalized']; }
  if (Object.keys(rest).length) parts.push(JSON.stringify(rest));
  return parts.join(', ') || 'любое значение';
}
const objectFields = (s     )                     => Object.entries     (s?.properties ?? {})
  .map(([k, v]) => [k, `${schemaText(v)}${s.required?.includes(k) ? ', обязательное' : ''}`]);
const refsIn = (x         , out = new Set        ())              => {
  if (Array.isArray(x)) x.forEach(v => refsIn(v, out));
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) if (k === '$ref' && typeof v === 'string') out.add(v); else refsIn(v, out);
  return out;
};
const named = (refs             , kind        ) => [...refs].filter(r => r.startsWith(`#/components/${kind}/`)).map(r => r.split('/').pop() );
// все схемы, до которых доходит узел, вместе с вложенными
function schemasOf(node         , doc     ) {
  const seen = new Set        (named(refsIn(node), 'schemas'));
  for (const n of seen) for (const r of named(refsIn(doc.components?.schemas?.[n]), 'schemas')) seen.add(r);
  return seen;
}

function contract(ops                                                     , docs                               , compat                                              ,
  examples                           )           {
  const { before, after } = ops, operations                    = [], fields                   = [];
  const merge = (names          ) => { const seen = new Set        (); return names.flatMap(examples).filter(e => { const k = `${e.id}.${e.step ?? ''}`; return !seen.has(k) && seen.add(k); }); };
  for (const [k, o] of before) if (!after.has(k)) operations.push({ kind: 'removed', operation: o.name, route: k, examples: merge([o.name]) });
  for (const [k, o] of after) if (!before.has(k)) operations.push({ kind: 'added', operation: o.name, route: k, examples: merge([o.name]) });
  for (const [k, o] of after) {
    const p = before.get(k), diff = p ? compareMaps(p.fields, o.fields) : [];
    if (diff.length) fields.push({ owner: k, fields: diff, usedBy: [k], examples: merge([o.name]) });
  }
  const a = docs.before?.components?.schemas ?? {}, b = docs.after?.components?.schemas ?? {};
  for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (isDeepStrictEqual(a[name], b[name])) continue;
    const diff = compareMaps(new Map(objectFields(a[name])), new Map(objectFields(b[name])));
    if (!diff.length) continue;
    const users = [...(b[name] ? after : before)].filter(([, o]) => o.schemas.has(name));
    fields.push({ owner: name, fields: diff, usedBy: users.map(([k]) => k), examples: merge(users.map(([, o]) => o.name)) });
  }
  return { operations, fields, ...compat };
}
                                                                              

const httpOps = (doc      ) => {
  const out = new Map            ();
  for (const [path, methods] of Object.entries     (doc?.paths ?? {})) for (const [m, o] of Object.entries     (methods)) {
    const fields = new Map                ();
    for (const p of o.parameters ?? []) fields.set(`${p.in === 'query' ? '?' : `${p.in} `}${p.name}`, `${schemaText(p.schema)}${p.required ? ', обязательный' : ''}`);
    const body = o.requestBody?.content?.['application/json']?.schema;
    if (body) fields.set('тело запроса', schemaText(body));
    for (const [code, r] of Object.entries     (o.responses ?? {})) {
      const s = r.content?.['application/json']?.schema;
      if (/^2/.test(code)) fields.set(`ответ ${code}`, s ? schemaText(s) : 'без тела');
    }
    out.set(`${m.toUpperCase()} ${path}`, { name: o.operationId, fields, schemas: schemasOf([o.requestBody, Object.entries     (o.responses ?? {}).filter(([c]) => /^2/.test(c))], doc ) });
  }
  return out;
};
// ключ, заголовки и формат сообщения; у события без своих настроек — общее правило
const messageFields = (m     ) => new Map                (!m ? [] : [['ключ', m.bindings?.kafka?.key?.['x-event-field'] ?? 'ID агрегата'],
  ['заголовки', Object.keys(m.headers?.properties ?? {}).filter(h => h !== 'type' && h !== 'id').join(', ') || 'нет своих'], ['значение', m.payload?.allOf ? 'конверт' : 'данные события']]);
const eventOps = (doc      ) => {
  const out = new Map            ();
  for (const ch of sentChannels(doc)) for (const e of Object.keys(ch.messages ?? {}))
    out.set(`${e} → ${ch.address}`, { name: e, fields: messageFields(doc .components?.messages?.[e]), schemas: new Set([e, ...schemasOf(doc .components?.schemas?.[e], doc )]) });
  for (const [n, r] of receivedMessages(doc)) out.set(`приём ${n} ← ${r.topic}`, { name: r.command.split('.')[1], schemas: new Set([r.message, ...schemasOf(doc .components?.schemas?.[r.message], doc )]),
    fields: new Map(([['команда', r.command], ['группа', r.group], ['сообщение', r.message], ['поле с id записи', r.record], ['заголовок type', r.type], ['значение', r.format === 'data' ? 'данные' : 'конверт'], ['тема отказов', r.errors]]         ).filter(x => x[1]).map(([k, v]) => [k, v ])) });
  return out;
};

                                                                                   
// контракты версии: генераторы проекта во временном каталоге; каталог Go из профиля не берётся — только внутри него
function contractsOf(ir    , profile         )       {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-diff-')), out       = {};
  try {
    const own      = structuredClone(profile);
    if (own.project) delete own.project.goDir;
    mkdirSync(join(dir, 'out')); mkdirSync(join(dir, 'go'));
    writeFileSync(join(dir, 'profile.yaml'), stringify(own));
    writeFileSync(join(dir, 'out/model.ir.json'), JSON.stringify(ir));
    for (const [key, script, file] of [['http', 'emit-http', 'api/zz_openapi.json'], ['events', 'emit-events', 'kafka/zz_asyncapi.json']]         ) {
      const r = spawnSync(process.execPath, [join(import.meta.dirname, `${script}${import.meta.filename.endsWith('.ts') ? '.ts' : '.js'}`)], { cwd: dir, encoding: 'utf8' });
      const path = join(dir, 'go', file);
      if (r.status !== 0) out[`${key}Error`] = (r.stderr || r.error?.message || 'генератор завершился с ошибкой').trim().split('\n')[0].replace(/^✖ /, '');
      else if (existsSync(path)) out[key] = JSON.parse(readFileSync(path, 'utf8'));
    }
    return out;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

                                                                                                                                       
                                                                                
                                                          
                                                                                   
export function structureDiff({ base, ir, files, examples, baseProfile, profile, sql, renames: decided, released }                )            {
  const was = baseProfile ?? profile, notes           = [];
  const evidence = (m    , side        ) => {
    try { return transitionIndex(scenarioEvidence(m, files).facts, files); }
    catch (e) { notes.push(`${side}: примеры переходов не собраны — ${message(e)}`); }
  };
  const dead = (m    , side        ) => {
    try { return deadBranches(m); }
    catch (e) { notes.push(`${side}: анализ веток не выполнен — ${message(e)}`); }
  };
  const x = dead(base, 'база'), y = dead(ir, 'текущая версия');
  // без одной из сторон сравнивать выводы нельзя: отсутствие вывода выглядело бы изменением
  const transitions = transitionDiff(base, ir, evidence(base, 'база'), evidence(ir, 'текущая версия'), ...(x && y ? [x, y]          : []));
  transitions.notes = notes;
  const a = contractsOf(base, was), b = contractsOf(ir, profile);
  // operationId — имя команды или представления с маленькой буквы, get<Агрегат> — чтение, <представление>Count — счётчик
  const byOp = new Map                   ();
  for (const [k, list] of examples) {
    const [agg, op] = k.split('.');
    byOp.set(op === 'read' ? `get${agg}` : op[0].toLowerCase() + op.slice(1), list);
    if (op !== 'read' && !byOp.has(`${op[0].toLowerCase()}${op.slice(1)}Count`)) byOp.set(`${op[0].toLowerCase()}${op.slice(1)}Count`, list);
  }
  const byEvent = new Map                   ();
  const all = [...new Map([...examples.values()].flat().map(e => [`${e.id}.${e.step ?? ''}`, e])).values()];
  const emitted = (then     )           => (then?.events ?? []).map((e     ) => e.name);
  for (const f of files) {
    const add = (id        , step                    , then     ) => {
      const e = all.find(e => e.id === id && e.step === step);
      if (e) for (const name of new Set(emitted(then))) byEvent.set(name, [...(byEvent.get(name) ?? []), e]);
    };
    for (const sc of f.scenarios) add(sc.id, undefined, sc.then);
    for (const fl of f.flows ?? []) fl.steps.forEach((st, n) => add(fl.id, n + 1, st.then));
  }
  const part = (key                   , none        , build                )                 => {
    const error = a[`${key}Error`] ? `база: ${a[`${key}Error`]}` : b[`${key}Error`] ? `текущая версия: ${b[`${key}Error`]}` : undefined;
    return error ? { skipped: `контракт не построен — ${error}` } : !a[key] && !b[key] ? { skipped: none } : build();
  };
  const schema = schemaDiff(base, ir, was, profile, sql, decided);
  const http = part('http', 'в профиле нет HTTP API', () => contract({ before: httpOps(a.http), after: httpOps(b.http) }, { before: a.http, after: b.http }, planApi(a.http, b.http), op => byOp.get(op) ?? []));
  const events = part('events', 'в профиле нет Kafka', () => contract({ before: eventOps(a.events), after: eventOps(b.events) }, { before: a.events, after: b.events }, planEvents(a.events, b.events), op => byEvent.get(op) ?? []));
  // выпущенные файлы: чего требует профиль хотя бы одной версии
  const artifacts             = [], lines = (c                ) => ('skipped' in c ? undefined : [...c.breaking, ...c.compatible]);
  const add = (needed         , file        , model                      , compare                                    ) => {
    if (!needed || !released) return;
    const { path, before, after } = released(file);
    artifacts.push(artifact(path, before, after, model, compare));
  };
  const api = (plan                ) => (x        , y        ) => { const p = plan(JSON.parse(x), JSON.parse(y)); return [...p.breaking, ...p.compatible]; };
  // SQL-дополнения входят в файл, но не в сравнение таблиц моделей: их изменения — в schema.sql
  const own = new Set([sql?.before, sql?.after].flatMap(f => Object.values(f ?? {})).flatMap(text => [...schemaObjects(text)].flatMap(([t, o]) => [...o.keys()].map(k => `${t}: ${k}: `))));
  add([was, profile].some(p => p.storage?.kind === 'postgres'), 'pg/zz_schema.sql', 'skipped' in schema ? undefined : tableLines(schema.tables),
    (x, y) => tableLines(ddlDiff(x, y)).filter(l => ![...own].some(o => l.startsWith(o))));
  add(!!(a.http || b.http), 'api/zz_openapi.json', lines(http), api(planApi));
  add(!!(a.events || b.events), 'kafka/zz_asyncapi.json', lines(events), api(planEvents));
  let operations                   ;
  try { operations = httpEnabled(was) || httpEnabled(profile) ? catalogDiff(catalogOf(base, was), catalogOf(ir, profile)) : { skipped: 'в профиле нет HTTP API' }; }
  catch (e) { operations = { skipped: `каталог не построен — ${message(e)}` }; }
  return { operations, transitions, schema, http, events, artifacts };
}

export const renameText = (r        ) => `${r.from} → ${r.to} (${r.before} → ${r.after})${r.confirmed ? ' — подтверждено в next.yaml' : `: ${r.single ? 'определение то же' : 'определение то же, но есть и другие варианты'}; если это переименование, запишите в next.yaml rename: { ${r.from}: ${r.to} }, иначе данные пропадут`}`;
export const sqlText = (x           ) => `${KIND[x.kind]} ${x.file}: операторов добавлено или изменено ${x.added.length}, убрано ${x.removed.length}${x.reordered ? ', порядок изменён' : ''}${x.note ? `; ${x.note}` : ''}`;
export const SQL_LIMIT = 'сравнены тексты операторов; что они меняют в данных и таблицах, не анализируется';

// ---------- текст ----------
const CATALOG                                = [['opened', 'новый публичный вход'], ['closed', 'входа больше нет'], ['unbound', 'маршрут проекта больше не связан с командой'], ['widened', 'роли шире'], ['sources', 'источник значения']];
export function operationsText(d                   )           {
  if ('skipped' in d) return [`Входы команд: не сравнивались — ${d.skipped}`];
  return [`Входы команд: изменений ${CATALOG.reduce((n, [k]) => n + d[k].length, 0)}`, ...CATALOG.flatMap(([k, title]) => d[k].map(x => `  ${title}: ${x}`))];
}
export const KIND                       = { added: 'добавлено', removed: 'удалено', changed: 'изменено' };
export const wayText = (w     ) => `${w.toLabel ?? 'статус не меняется'}${w.when ? `, если ${w.when}`.replace(', если иначе', ', иначе') : ''}`;
// запись условия рядом со словами: у разных выражений слова бывают одинаковы («сумма > сумма» — поле и параметр).
// Если и запись одна (изменилось тело @rule или @let) — раскрытое выражение
export function celOf(w     , other      )                     {
  return other && w.cel === other.cel ? w.expanded ?? w.cel : w.cel;
}
export const excludedText = (e          ) => e.kind === 'shadowed' ? `всегда перекрыта ${e.blockers.length > 1 ? 'ветками' : 'веткой'} ${e.blockers.map(j => j + 1).join(', ')}` : 'невозможна с учётом проверок';
const fieldText = (f             ) => `${f.field}: ${[f.before, f.after].map(x => x ?? '—').join(' → ')}`;
export const reachText = (r             ) => `${r.command}: ветка ${r.way.branch + 1} (${wayText(r.way)}) ${r.kind === 'lost' ? `больше не выполняется: ${excludedText(r.excluded)}` : `снова может выполниться: раньше была ${excludedText(r.excluded)}`}`;
export function structureText(s           )           {
  const out           = [], t = s.transitions;
  out.push(`Переходы: ${t.changes.length}, статусы и агрегаты: ${t.statuses.length}`);
  for (const x of t.statuses) out.push(`  ${KIND[x.kind]} ${x.status ? `статус ${x.aggregate}.${x.status}` : `агрегат ${x.aggregate}`} (${x.label})`);
  for (const c of t.changes) out.push(`  ${KIND[c.kind]} ${c.aggregate}: ${c.fromLabel ?? 'создание'} → ${c.label} → ${[[c.before, c.after], [c.after, c.before]].filter(([w]) => w)
    .map(([w, o]) => wayText(w ) + (w .cel ? ` [${celOf(w , o)}]` : '') + (w .excluded ? ` (анализ: ${excludedText(w .excluded)})` : '')).join('  ⇒  ')}`);
  for (const r of t.reordered) out.push(`  изменился порядок веток ${r.command}${r.from ? ` в статусе ${r.from}` : ''}`);
  for (const r of t.reach) out.push(`  ${reachText(r)}`);
  for (const n of t.notes) out.push(`  ${n}`);
  if ('skipped' in s.schema) out.push(`Таблицы: не сравнивались — ${s.schema.skipped}`);
  else {
    out.push(`Таблицы: ${s.schema.tables.length}`);
    for (const x of s.schema.tables) { out.push(`  ${KIND[x.kind]} ${x.table}`); if (x.kind === 'changed') for (const f of x.fields) out.push(`    ${KIND[f.kind]} ${fieldText(f)}`); }
    if (s.schema.renames.length) out.push('  возможные переименования:', ...s.schema.renames.map(r => `    ${renameText(r)}`));
    if (s.schema.sql.length) out.push(`  SQL-дополнения проекта (${SQL_LIMIT}):`, ...s.schema.sql.flatMap(x => [`    ${sqlText(x)}`, ...x.added.map(t => `      + ${t}`), ...x.removed.map(t => `      − ${t}`)]));
  }
  for (const [title, c] of [['HTTP API', s.http], ['События', s.events]]         ) {
    if ('skipped' in c) { out.push(`${title}: не сравнивались — ${c.skipped}`); continue; }
    out.push(`${title}: операций ${c.operations.length}, полей ${c.fields.reduce((n, f) => n + f.fields.length, 0)}; несовместимо ${c.breaking.length}, совместимо ${c.compatible.length}`);
    for (const o of c.operations) out.push(`  ${KIND[o.kind]} ${o.route}`);
    for (const b of c.breaking) out.push(`  несовместимо: ${b}`);
  }
  out.push(...operationsText(s.operations));
  if (s.artifacts.length) out.push('Выпущенные файлы (каждый записан генератором своей версии):');
  for (const f of s.artifacts) out.push(...artifactLines(f).map((l, i) => (i ? '    ' : '  ') + l));
  return out;
}
export function artifactLines(f          )           {
  if ('skipped' in f) return [`${f.file}: не сравнивался — ${f.skipped}`];
  return [`${f.file}: изменений ${f.changes.length}`,
    ...(f.toolsOnly.length ? [`не из модели (другая версия инструментов или файл базы построен не из её модели): ${f.toolsOnly.length}`, ...f.toolsOnly.map(x => `  ${x}`)] : []),
    ...(f.notReleased.length ? [`модель изменилась, файл — нет (возможно, не выполнен gen): ${f.notReleased.length}`, ...f.notReleased.map(x => `  ${x}`)] : [])];
}
