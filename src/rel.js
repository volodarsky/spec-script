// Реляционная модель: выводится из доменной (IR) по правилам, профиль задаёт исключения.
// Результат — отдельное представление (таблицы, колонки, ключи), из него генерируются SQL и маппинг.

import { InputError } from './diagnostics.js';
import { profileProblems } from './profile-shape.js';
import { createsOf, branchesOf } from './lib.js';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { snake,                                 } from './storage-ir.js';
import { hasNotify } from './cel-go.js';
import { idempotentCommands } from './idempotency.js';
import { isReserved, useRel, uniqueName, checkName, indexName, qid, partialUniqueName, partialIndexName, sqlName, numberSeq, GENERATION, randomStart, DELETED, LIVE } from './ddl.js';
import { deletable, erasable, refsTo, refText,              } from './deletes.js';
import { sqlCondition } from './sql-filter.js';

export { snake,              };
                      
                                              
                                                                                                           
                                                                                             
                
                    
                                                             
                                                    
                                                             
                                                                
                                                                                       
                                                                                                                                      
                
                                                                                                                                          
                                                                              
                                                                                                            
                                                                                                                               
                                                                                                                                    
                                                                                                                                        
                                                                                                                          
                                                                                                                                                   
                                                                                                                    
  
// Ключ агрегата в базе. sql — тип колонки с id домена; column — эта колонка; surrogate — первичный ключ отдельный
// (id bigint identity), а колонка домена уникальна рядом; issued — кто выдаёт id: IDs проекта, база (identity),
// код (UUIDv7) или модель (фабрика: @factory id).
//   обычный при storage.keys: bigint     { bigint, id, db }          @idKey("uuid", surrogate) при keys    { uuid, external_uuid, surrogate, code }
//   @idKey("uuid")                         { uuid, id, code }          @idKey("text", surrogate) { text, employee_id, surrogate, model }
//   справочник, @idKey("text")          { text, code, model }       календарь при keys      { bigint, year, model }
                                                                                                                                     
export const DEFAULT_KEY          = { sql: 'text', column: 'id', issued: 'ids' };
export const keyOf = (t       )          => t.id ?? DEFAULT_KEY;
// Заготовки Postgres-тестов: ссылка на запись, которой нет (в памяти ссылка — строка, в базе — внешний ключ). Одно правило
// для стенда (emit-pg), тестов сценариев (emit-go-tests) и замечаний check.
//   refs(A)  — поля A, цель которых given может оставить без записи (суррогатный ключ, справочник): Put<A> заводит цель;
//   ensure   — кого тест заводит до команды по id из сценария (команда пишет такую ссылку без проверки): участник
//              (@participant), агрегат со строковым суррогатным ключом, редактируемый справочник. Не агрегаты с UUID:
//              их заготовка попала бы в представления;
//   targets  — у кого есть заготовка (stub<A>, Ensure<A>): цели refs и ensure.
// Ключи набора значений, занятые полями модели (storage.tables.<А>.extra, колонка — поле Record<unknown>): такой ключ
// в настраиваемых полях при чтении из базы ушёл бы в поле модели — значение тихо пропало бы. Агрегат -> { поле набора, ключ -> поле }
export function extraReserved(rel     )                                                                  {
  const out                                                                  = {};
  for (const t of rel.tables) if (t.jsonKeys) {
    const store = t.columns.find(c => c.name === t.jsonKeys .column);
    if (store?.path.length) out[t.aggregate] = { field: store.path[0], keys: Object.fromEntries(t.jsonKeys.keys.map(k => [k.name, k.path.join('.')])) };
  }
  return out;
}

export function stubPlan(ir     , rel     ) {
  const root = (a        ) => rel.tables.find(t => t.role === 'root' && t.aggregate === a);
  // хозяин гостя (hostedIn): команда правит его строку дважды (свои поля и поля гостя) — Postgres перепроверяет все её ссылки,
  // и ссылки строки из given (внешние ключи там не проверялись) должны вести на записи
  const hostRefs = new Set(rel.tables.filter(t => t.hosted).flatMap(g => Object.values     (ir.aggregates[g.hosted .host].relations ?? {})
    .filter(r => r.field && !r.enum && !ir.aggregates[g.hosted .host].fields[r.field]?.optional).map(r => r.aggregate          )));
  const stubbable = (a        ) => { const t = root(a); return !!t && (!!keyOf(t).surrogate || !!ir.aggregates[a].dictionary || hostRefs.has(a)); };
  const refs = (A        )        => Object.values     (ir.aggregates[A].relations ?? {}).filter(r => r.field && !r.enum && stubbable(r.aggregate));
  const ensure = Object.keys(ir.aggregates).filter(a => root(a) && (a === ir.participant
    || (ir.aggregates[a].key?.surrogate && ir.aggregates[a].key.kind === 'text') || (ir.aggregates[a].dictionary && !ir.aggregates[a].dictionary.enum)));
  const targets = new Set([...Object.keys(ir.aggregates).flatMap(A => root(A) ? refs(A).map(r => r.aggregate          ) : []), ...ensure]);
  return { refs, ensure, targets };
}
// первичный ключ таблицы и тип ссылки на неё
export const pkColumn = (t       ) => (keyOf(t).surrogate ? 'id' : keyOf(t).column);
export const refSqlType = (t       )          => (keyOf(t).surrogate ? 'bigint' : keyOf(t).sql);
// Снимок миграций прежних версий (Table.key, manualKey, pk) — к описанию ключа: сравнение со снимком не должно
// требовать миграции, если в базе ничего не меняется.
export function upgradeRel                           (rel   )    {
  if (!rel) return rel;
  const r      = structuredClone(rel);
  for (const t of r.tables) if (t.role === 'root' && !t.id) {
    const id                      = t.key === 'uuid' ? { sql: 'uuid', column: 'external_uuid', surrogate: true, issued: 'code' }
      : t.key === 'number' ? (t.manualKey ? { sql: 'bigint', column: t.pk, issued: 'model' } : { sql: 'bigint', column: 'id', issued: 'db' })
      : t.pk ? { sql: 'text', column: t.pk, issued: 'model' } : undefined;
    if (id) t.id = id;
    delete t.key; delete t.manualKey; delete t.pk;
  }
  return r;
}

/** Где в базе лежит ссылка записи: таблица и колонка (или ключ набора полей). undefined — внутри jsonb. */
export function refPlace(tables         , aggregate        , p         )                                                             {
  const own = tables.filter(t => t.aggregate === aggregate), [first, ...rest] = p.steps, path = p.steps.map(s => s.field).join('.');
  const find = (t       , what        ) => t.columns.find(c => !c.json && c.path.join('.') === what);
  if (!p.steps.some(s => s.many)) {
    for (const t of own.filter(t => t.role === 'root' || t.role === 'part')) { const column = find(t, path); if (column) return { table: t, column }; }
    const root = own.find(t => t.role === 'root'), key = root?.jsonKeys?.keys.find(k => k.path.join('.') === path);
    return key && { table: root , column: key, key: root .jsonKeys .column };
  }
  if (!first.many || rest.some(s => s.many)) return;
  const list = own.find(t => t.role === 'list' && t.field === first.field);
  if (list) { const column = rest.length ? find(list, rest.map(s => s.field).join('.')) : list.columns[0]; return column && { table: list, column }; }
  if (rest.length) return;
  const member = own.find(t => t.role === 'member' && t.members .fields[first.field] !== undefined);
  if (member) return { table: member, column: member.columns.find(c => c.name === member.members .memberColumn)  };
  const array = own.flatMap(t => t.columns.filter(c => c.array && c.kind === 'text' && c.path.join('.') === path).map(column => ({ table: t, column })))[0];
  return array;
}

                     
               
                                                                      
                    
                                                                                                                               
                                                       
                                                                                                                                 
                                                           
                                                                                                                     
                                                                                
                                                                         
                                                                       
                                                                                        
                                                                                                                
                                                
                                                                                                                      
                                                                 
                                                                                                                             
                                                                                                                
                                                                                                 
                                                                                             
                                                                                                                                  
                                                                                                                     
               
                                                                                                                                                        
                                                                                                                                     
                                                                                                                        
                                                                                                                                                              
  
// Несколько полей-списков агрегата — в одной паре связующих таблиц (членство и роли), модель и сценарии не меняются:
// members: { table: project_member, column: employee_id, roles: { table: member_role, column: role_code, ref: dict_role, pos: true },
//            fields: { expertIds: Expert, headIds: Head } }
                                                                                                               
                                                                                             
                                                                                                                                                                         
                                                                                                                                                      
                                                                                                                      
                                                                                                              
                                                                                          
                                                                                                           
                                                                                                             
                                                                                           
                                                                                                                                              
                                                                                                          
                                                                                          
                                                                                                   
                                                                                  
                                                                                              
                                                                                                               
                                                                                                                       
     // journal — служебная таблица журнала действий (profile: journal)   // notificationClass — колонка class (@notify class)   // notifications — служебная таблица уведомлений (@notify в модели)

// приём: сообщение (@message) темы вызывает команду от имени System; record — поле с id записи (у фабрики нет),
// type — только сообщения с таким заголовком, format — envelope: данные в конверте, errors — тема для отказов
                                                                                                                                                                           
                                                                                                                      
                             // до 1.71.0 в номерах сообщений не было # и /: прежние ключи с отправителем однозначны
// сообщение события: тема, поле-ключ (нет — ID агрегата), поля-заголовки, data — без конверта
                                                                                                            
                       
                                              
                                                                                                              
                                                                                                        
                                                                                                
                                                                                                                  
                                                                      
             
                                                                         
                                                                                  
                                                                                                 
                                                                                                                        
                                                                                                          
                                                                                                                                     
                                                                                                                         
                                                                                        
                                                                             
    
             
                                 
                                                                                                                   
                                                                           
                                                                                                                                  
                                                                                   
                                                                                        
                                                                                                            
                                                                                                                                    
                                                                                                                                            
                         
                                                                                                                        
                                                                                
                                                                    
                                                                                             
                                                                                                                                     
                                                                                                
                                                                                        
                                                                                                                                               
                                                                                                                                          
                                                                                                            
                                                                                                                                                                      
                                                                                               
                                                                                                                                         
                                                                                                                                                 
                                                                                                             
                                                                            
                                                                                                                                                                                                                               
                                                                                                                                                                                    
    
            
                        
                                                                                  
                                                                                    
                                                                                                     
                                                                                                                            
                                                                                                 
    
                                                                                                                                                                           
                                                                                          
                                                                                                                                                       
                                                                                                                                            
                                                                                                                                                                        
         
                  
                                                                                                               
                                                      
                                                                                                                               
                                                                                                    
                                                                                                                                                   
                                                                                                               
    
  

// ключи, убранные в 1.17 (строгие формы сценариев — для всех): их наличие — ошибка профиля с объяснением
export function retiredKeys(p         ) {
  const any = p       ;
  if (any.adopt !== undefined) throw new Error('profile.yaml: adopt больше не нужен — с 1.17 строгие формы сценариев действуют всегда (перевести сценарии: specscript migrate strict); удалите ключ');
  if (any.api?.scenarioInputs !== undefined) throw new Error('profile.yaml: api.scenarioInputs больше не нужен — с 1.17 вход сценария проверяется как его примет HTTP всегда; удалите ключ');
}

// ошибка профиля — всегда с файлом: и отчёт в JSON, и отдельный шаг печатают её одной строкой, без стека
export function loadProfile(path = 'profile.yaml')          {
  const bad = (message        ) => new InputError({ code: 'profile.invalid', source: 'profile', severity: 'error', message, location: { file: path } });
  let profile         , text = '';
  try {
    text = existsSync(path) ? readFileSync(path, 'utf8') : '';
    const known = PROFILES.get(text);
    if (known) return known;
    profile = parseYaml(text) ?? {};
  } catch (e) { throw bad(`${path}: ${(e         ).message}`); }
  const problems = profileProblems(profile);
  if (problems.length) throw bad(problems.map(p => `${path}: ${p}`).join('\n'));
  if (PROFILES.size > 20) PROFILES.clear();   // долгий процесс (lsp, play): прежние редакции файла не копим
  PROFILES.set(text, frozen(profile)           );
  return profile           ;
}
// Профиль спрашивают на каждый сценарий: файл читается всегда, а разбирается, только если текст новый. Общий объект заморожен.
const PROFILES = new Map                 ();
function frozen   (x   )    {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(frozen); }
  return x;
}

// параметры проекта из профиля: без них генерировать нельзя
export function projectOf(p          = loadProfile()) {
  const pr = p.project;
  if (!pr?.name || !pr?.module) throw new Error('profile.yaml: нужен project: { name, module } — имя сервиса и путь Go-модуля');
  const model = pr.model ?? 'tsp/main.tsp';
  const goDir = pr.goDir ?? 'go';
  if (typeof goDir !== 'string' || !/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(goDir) || goDir.split('/').some(x => x === '..' || x === '.'))
    throw new Error('profile.yaml: project.goDir — относительный путь каталога Go-кода внутри проекта, например kno-service');
  const timezone = pr.timezone ?? 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { throw new Error(`profile.yaml: project.timezone «${timezone}» — пояс из базы IANA, например Europe/Moscow`); }
  if (pr.app !== undefined && typeof pr.app !== 'boolean') throw new Error('profile.yaml: project.app — true или false (false: go/app не генерируется — у проекта своя точка запуска)');
  return { name: pr.name, module: pr.module, model, main: p.storage?.models ?? model, goDir, timezone, app: pr.app !== false };
}
// общий Go-код инструментов (tools/specscript/runtime)
export const RUNTIME = 'specdev/specscript';

export const plural = (s        ) => (/[^aeiou]y$/.test(s) ? s.slice(0, -1) + 'ies' : /(s|x|ch|sh)$/.test(s) ? s + 'es' : s + 's');

// Необязательная структура поля (attempt?: Attempt): своей колонки у неё нет, колонки её полей допускают NULL.
// Есть ли она — видно по её обязательным полям (presence): заполнено хотя бы одно. По одному полю судить нельзя: добавленное
// позже у прежних записей пусто, и вся структура прочлась бы как отсутствующая. Без таких полей «нет» не отличить от пустой.
                                                                                   
export function optionalStructs(ir     , fields                     , cols          , prefix           = [])                   {
  return Object.entries     (fields).filter(([, f]) => f.type === 'model').flatMap(([n, f]) => {
    const path = [...prefix, n], inner = ir.types[f.model];
    const always = (c        ) => {
      if (c.json || c.path.length <= path.length || !path.every((p, i) => c.path[i] === p)) return false;
      let fs = inner;
      return c.path.slice(path.length).every(p => { const d = fs?.[p]; fs = d?.type === 'model' ? ir.types[d.model] : undefined; return !!d && !d.optional; });
    };
    return [...(f.optional ? [{ path, model: f.model, presence: cols.filter(always) }] : []), ...optionalStructs(ir, inner, cols, path)];
  });
}

export function buildRel(ir     , profile         )      {
  const DELETABLE = deletable(ir), ERASABLE = erasable(ir);
  const over = profile.storage?.tables ?? {};
  const problems           = [];
  const st = profile.storage ?? {}, naming = st.naming ?? {};
  // настройки хранения: неизвестное — ошибка
  const ident = /^[a-z_][a-z0-9_]*$/;
  for (const k of Object.keys(naming)) if (!['tables', 'primaryKey', 'foreignKey', 'unique', 'uniqueIndex', 'check', 'index'].includes(k)) problems.push(`профиль: storage.naming.${k} — нет такой настройки (есть tables, primaryKey, foreignKey, unique, uniqueIndex, check, index)`);
  if (naming.tables && !['plural', 'singular'].includes(naming.tables)) problems.push('профиль: storage.naming.tables — plural или singular');
  for (const k of ['primaryKey', 'foreignKey', 'unique', 'check', 'index']         )
    if (naming[k] !== undefined && !/^[a-z0-9_{}]+$/.test(naming[k] )) problems.push(`профиль: storage.naming.${k} — шаблон имени: латиница, цифры, _ и {table}, {column}, {columns}`);
  if (st.schema !== undefined && !ident.test(st.schema)) problems.push('профиль: storage.schema — имя схемы БД (латиница, цифры, _)');
  if (st.versionColumn !== undefined && !ident.test(st.versionColumn)) problems.push('профиль: storage.versionColumn — имя колонки (латиница, цифры, _)');
  if (st.keys !== undefined && st.keys !== 'bigint') problems.push('профиль: storage.keys — bigint (или не задавать)');
  {
    // префиксы id в сценариях: свои (storage.idPrefix) и по умолчанию (имя агрегата в snake_case) — разные у разных агрегатов
    const pre                         = {};
    for (const [a, p] of Object.entries(st.idPrefix ?? {})) {
      if (!ir.aggregates[a]) problems.push(`профиль: storage.idPrefix.${a} — нет такого агрегата`);
      else if (ir.aggregates[a].key?.kind === 'text') problems.push(`профиль: storage.idPrefix.${a} — id этого агрегата — своя строка (код), префикс не нужен`);
      else if (typeof p !== 'string' || !/^[a-z][a-z0-9_]*$/.test(p)) problems.push(`профиль: storage.idPrefix.${a} — латиница в нижнем регистре, цифры и _ (например case)`);
    }
    for (const a of Object.keys(ir.aggregates)) if (ir.aggregates[a].key?.kind !== 'text') {
      const p = String(st.idPrefix?.[a] ?? snake(a));
      if (pre[p]) problems.push(`профиль: префикс id «${p}» у двух агрегатов (${pre[p]}, ${a}) — задайте разные в storage.idPrefix`);
      pre[p] = a;
    }
  }
  const KEYS = st.keys === 'bigint';
  // ключ агрегата (KeySpec): @idKey / справочник — из модели; календарь при числовых ключах — год; иначе — по storage.keys
  const keySpec = (agg        )          => {
    const a = ir.aggregates[agg], k = a?.key, col = over[agg]?.columns?.id;
    if (k) {
      const sql = k.kind === 'number' ? 'bigint' : k.kind === 'uuid' ? 'uuid' : 'text';
      return { sql, column: col ?? k.column ?? 'id', ...(k.surrogate ? { surrogate: true          } : {}), issued: k.kind === 'uuid' && !k.surrogate ? (KEYS ? 'code' : 'ids') : 'model' };
    }
    if (KEYS && ir.workCalendar === agg) return { sql: 'bigint', column: col ?? 'year', issued: 'model' };
    if (KEYS && a?.externalId) return { sql: 'uuid', column: 'external_uuid', surrogate: true, issued: 'code' };
    if (KEYS) return { sql: 'bigint', column: col ?? 'id', issued: 'db' };
    return DEFAULT_KEY;
  };
  const plainKey = (agg        ) => { const k = keySpec(agg); return k.sql === 'text' && !k.surrogate && k.issued === 'ids'; };
  // свой ключ — id задаёт модель (фабрика), а не база или код
  const ownKey = (agg        ) => keySpec(agg).issued === 'model';
  // системные справочники: enum -> агрегат-справочник
  const dictOfEnum                         = Object.fromEntries(Object.entries     (ir.aggregates).filter(([, a]) => a.dictionary?.enum).flatMap(([n, a]) => (a.dictionary.enums ?? [a.dictionary.enum]).map((e        ) => [e, n])));
  for (const [an, a] of Object.entries     (ir.aggregates)) if (a.dictionary && a.externalId) problems.push(`${an}: @idKey("uuid", surrogate) у справочника не нужен — его ключ — код`);
  for (const [an, a] of Object.entries     (ir.aggregates)) if (a.key && !a.dictionary && ir.storage?.tables.some((t              ) => t.aggregate === an)) problems.push(`${an}: @idKey с явной таблицей (storage.tsp) не поддержан`);
  // свой ключ задаёт фабрика: без id в @factory его выдал бы IDs
  for (const [an, a] of Object.entries     (ir.aggregates)) if (a.key && !a.dictionary && ownKey(an)) for (const [cn, c] of Object.entries     (a.commands))
    if (c.factory && !c.factory.id) problems.push(`${an}.${cn}: у агрегата свой ключ (@idKey) — его задаёт фабрика: @factory(#{ id: "input.…" })`);
  // id выдаёт база или код: вычисляемый id в модели — ошибка (и без storage.keys — у @idKey("uuid"))
  for (const [an, a] of Object.entries     (ir.aggregates)) if (!KEYS && ['db', 'code'].includes(keySpec(an).issued)) for (const [cn, c] of Object.entries     (a.commands))
    if (c.factory?.id) problems.push(`${an}.${cn}: @factory id — id этого агрегата выдаёт код (UUIDv7): уберите id`);
  for (const [an, a] of Object.entries     (ir.aggregates)) if (a.dictionary && ir.storage?.tables.some((t              ) => t.aggregate === an)) problems.push(`${an}: справочник (@dictionary) с явной таблицей (storage.tsp) не поддержан`);
  if (KEYS && ir.storage?.tables.length) problems.push('профиль: storage.keys: bigint вместе с явными таблицами (storage.tsp) пока не поддержан');
  if (KEYS) for (const [an, a] of Object.entries     (ir.aggregates)) if (!ownKey(an)) for (const [cn, c] of Object.entries     (a.commands)) {
    if (c.factory?.id) problems.push(`${an}.${cn}: @factory id — при storage.keys: bigint id задаёт база (или код — UUID): уберите id (если вычисляемый id не давал создать второй такой же агрегат — замените его на @uniqueBy)`);
    for (const cr of branchesOf(c).flatMap(createsOf)) if (cr.id && !ownKey(cr.aggregate)) problems.push(`${an}.${cn}: creates.id — при storage.keys: bigint id задаёт база (или код — UUID): уберите id (если вычисляемый id не давал создать второй такой же агрегат — замените его на @uniqueBy)`);
  }
  // строковые id (тесты выводят id созданного из id агрегата команды): один вид несколько раз в ветке — с явным id
  if (!KEYS) for (const [an, a] of Object.entries     (ir.aggregates)) for (const [cn, c] of Object.entries     (a.commands)) for (const b of branchesOf(c)) {
    const crs = createsOf(b);
    for (const cr of crs) if (!cr.id && !ir.aggregates[cr.aggregate]?.externalId && crs.filter(x => x.aggregate === cr.aggregate).length > 1)
      problems.push(`${an}.${cn}: ${cr.aggregate} создаётся в ветке несколько раз — при строковых id задайте id каждому (creates.id)`);
  }
  if (st.serverLogic !== undefined && st.serverLogic !== 'none') problems.push('профиль: storage.serverLogic — none (или не задавать: функции и триггеры генератора)');
  const testRole = st.testRole;
  if (st.appRole !== undefined) problems.push(`профиль: storage.appRole переименован (0.15) — storage.testRole: ${st.appRole}`);
  if (testRole !== undefined && !/^[a-z][a-z0-9_]*$/.test(String(testRole))) problems.push('профиль: storage.testRole — имя роли Postgres (латиница в нижнем регистре)');
  if (st.serverLogic === 'none' && !testRole && (profile.journal || Object.values     (ir.aggregates).some(a => a.noDelete)))
    problems.push('профиль: storage.serverLogic: none — защиту @noDelete и журнала дают права: задайте storage.testRole (учётная запись тестового стенда; на стендах права выдаёт администратор скриптом pg/zz_grants.sql)');
  if (st.refsForeignKeys !== undefined && typeof st.refsForeignKeys !== 'boolean') problems.push('профиль: storage.refsForeignKeys — true или false');
  if ((st       ).autoTargets !== undefined) problems.push(`профиль: storage.autoTargets убран (0.7) — участник объявляется в модели: @participant у агрегата${(st       ).autoTargets?.[0] ? ` ${(st       ).autoTargets[0]}` : ''}`);
  if (st.onDelete !== undefined && st.onDelete !== 'restrict') problems.push('профиль: storage.onDelete — restrict (или не задавать)');
  for (const k of ['audit', 'comments', 'withinCommand']         ) if (st[k] !== undefined && typeof st[k] !== 'boolean') problems.push(`профиль: storage.${k} — true или false`);
  const tableOf = (agg        ) => ir.storage?.tables.find((t              ) => t.aggregate === agg)?.name ?? over[agg]?.table ?? ir.aggregates[agg]?.dictionary?.table ?? (naming.tables === 'singular' ? snake(agg) : plural(snake(agg)));
  // комментарий объекта БД: название (@label) и описание из модели
  const about = (key        , fallback        ) => {
    const l = ir.labels?.[key], d = ir.docs?.[key];
    return l && d ? `${l}. ${d}` : l ?? d ?? fallback;
  };

  // неизвестные ключи профиля — ошибка, а не тихое игнорирование
  for (const k of Object.keys(over)) {
    // свои комментарии таблиц — строки
    const texts                      = [['comment', over[k].comment], ['members.comment', over[k].members?.comment], ['members.roles.comment', over[k].members?.roles?.comment],
      ...Object.entries(over[k].part ?? {}).flatMap(([pn, pp]) => [[`part.${pn}.comment`, pp?.comment], [`part.${pn}.refComment`, pp?.refComment]]                       )];
    for (const [where, v] of texts) if (v !== undefined && (typeof v !== 'string' || !v.trim())) problems.push(`профиль: storage.tables.${k}.${where} — текст комментария (строка)`);
    const [agg, f] = k.split('.');
    const a = ir.aggregates[agg];
    if (!a) problems.push(`профиль: нет агрегата ${agg}`);
    else if (f && a.fields[f]?.type !== 'list') problems.push(`профиль: ${k} — не список`);
    if (over[k].members && f) problems.push(`профиль: ${k}.members — членство задаётся у агрегата (storage.tables.${agg}.members)`);
    for (const c of Object.keys(over[k].columns ?? {}))
      if (a && !(f ? ir.types[a.fields[f]?.of?.model]?.[c] : a.fields[c])) problems.push(`профиль: ${k}.columns.${c} — нет такого поля`);
    for (const c of over[k].arrays ?? []) if (f || !a?.fields[c]) problems.push(`профиль: ${k}.arrays — нет такого поля ${c}`);
  }

  const scalar = (f     )                                                                                      => {
    switch (f.type) {
      case 'string': return { kind: 'text' };
      case 'int': return { kind: f.bits === 32 ? 'int' : f.bits === 16 ? 'smallint' : 'bigint' };   // int32 — integer, int16 — smallint
      case 'boolean': return { kind: 'boolean' };
      case 'plainDate': return { kind: 'date' };
      case 'utcDateTime': return { kind: 'timestamptz' };
      case 'json': return { kind: 'jsonb', json: true }       ;
      case 'enum': return { kind: 'text', check: f.values, enum: f.enum,
        ...(dictOfEnum[f.enum] ? { references: tableOf(dictOfEnum[f.enum]), referencesColumn: 'code' } : {}) }       ;   // системный справочник: внешний ключ на code
      default:
        if (String(f.type).startsWith('ref:')) {
          // ссылка — на первичный ключ агрегата: его тип; перевод id домена <-> ключ (idOf), если ключ не та же строка
          const t = f.type.slice(4), k = keySpec(t);
          if (plainKey(t)) return { kind: 'text', references: tableOf(t) };
          const pk = k.surrogate ? 'id' : k.column;
          return { kind: k.surrogate ? 'bigint' : k.sql, references: tableOf(t), ...(pk !== 'id' ? { referencesColumn: pk } : {}), ...(k.surrogate || k.sql !== 'text' ? { idOf: t } : {}) }       ;
        }
        return undefined;
    }
  };

  // поля структуры -> колонки; вложенная структура разворачивается с префиксом
  // owner — модель, чьи это поля (для комментариев: её @label и описания)
  function columns(fields                     , names                        , where        , prefix           = [], owner = where)           {
    const out           = [];
    for (const [fname, f] of Object.entries     (fields)) {
      if (f.type === 'list') {
        // список агрегата — своя таблица; у списка внутри структуры таблицы нет: значение пропало бы молча
        if (prefix.length) problems.push(`${where}.${[...prefix, fname].join('.')}: список внутри структуры ${owner} в таблице хранить негде — сделайте его полем агрегата или храните структуру целиком в jsonb (@json в явной таблице)`);
        continue;
      }
      const path = [...prefix, fname];
      const name = names[fname] ?? snake(path.join('_'));
      if (f.type === 'model') {
        out.push(...columns(ir.types[f.model], {}, where, path, f.model).map(c => ({ ...c, nullable: c.nullable || !!f.optional })));
        continue;
      }
      // storage.keys: bigint — id агрегата: само число (первичный ключ) или UUID в external_uuid
      // справочник: id — колонка code, статус — is_active
      const top = !prefix.length && where === owner && ir.aggregates[owner];
      // id агрегата: колонка ключа (своя колонка, тип, перевод id домена <-> ключ)
      const k = top && fname === 'id' && !plainKey(owner) ? keySpec(owner) : undefined;
      if (k) {
        const fixed = k.surrogate && k.sql === 'uuid' && k.column === 'external_uuid' ? 'внешний идентификатор (UUIDv7): его получают другие системы' : undefined;
        out.push({ name: k.column, path, nullable: false, kind: k.sql, ...(k.sql !== 'text' ? { idOf: owner } : {}),
          ...(st.comments ? { comment: fixed ?? about(`${owner}.id`, top.dictionary ? 'код значения' : ir.workCalendar === owner && KEYS ? 'год' : k.issued === 'db' ? 'id' : k.column) } : {}) }          );
        continue;
      }
      if (top?.dictionary && fname === top.stateField) { out.push({ name: names[fname] ?? 'is_active', path, nullable: false, kind: 'boolean', enum: f.enum, flag: ['Active', 'Inactive'], ...(st.comments ? { comment: about(`${owner}.${fname}`, 'действует') } : {}) }); continue; }
      const s = scalar(f);
      if (!s) { problems.push(`${where}.${fname}: тип ${f.type} не поддержан в реляционной модели`); continue; }
      out.push({ name, path, nullable: !!f.optional, ...s, ...(top?.dictionary && fname === 'sortOrder' ? { sqlDefault: '0' } : {}),
        ...(st.comments ? { comment: about(`${owner}.${fname}`, fname) + (f.scale ? `; хранится целым: значение × ${10 ** f.scale}` : '') } : {}) });
    }
    return out;
  }

  // явная таблица: колонки уже сопоставлены (storage-ir.ts), здесь — ограничения из домена
  const explicitCols = (x              , a     )           => x.columns.map(c => {
    if (c.json || c.default !== undefined) return { ...c };
    let fields = a.fields, f     ;
    for (const p of c.path) { f = fields[p]; fields = f.type === 'model' ? ir.types[f.model] : undefined; }
    const s = scalar(f) ;
    return { ...c, check: s.check, enum: s.enum, references: s.references };
  });

  const tables          = [];
  for (const [agg, a] of Object.entries     (ir.aggregates)) {
    const o = over[agg] ?? {};
    const x                           = ir.storage?.tables.find((t              ) => t.aggregate === agg);
    if (x && (o.table || o.columns)) problems.push(`профиль: ${agg} описан явно (${x.model}) — имена таблицы и колонок задаются там`);
    const cols = x ? explicitCols(x, a) : columns(a.fields, o.columns ?? {}, agg);
    // списки строк и значений enum — колонкой-массивом (text[]): значения по порядку, без своей таблицы
    const arrays = new Set        (o.arrays ?? []);
    for (const fname of arrays) {
      const f = a.fields[fname], where = `профиль: storage.tables.${agg}.arrays`;
      if (x) { problems.push(`${where} — агрегат описан явно (${x.model}): массив с явной таблицей не поддержан`); continue; }
      if (f?.type !== 'list' || !['string', 'enum', 'plainDate', 'int'].includes(f.of?.type)) { problems.push(`${where}: ${fname} — список строк, значений enum, дат или целых (string[], Enum[], plainDate[], int32[])`); continue; }
      if (Object.keys(o.members?.fields ?? {}).includes(fname)) { problems.push(`${where}: ${fname} — уже в членстве (members)`); continue; }
      // элемент: строка и enum — text, дата — date, целое — по ширине (bigint, integer, smallint)
      const elemKind          = f.of.type === 'plainDate' ? 'date' : f.of.type === 'int' ? (f.of.bits === 32 ? 'int' : f.of.bits === 16 ? 'smallint' : 'bigint') : 'text';
      cols.push({ name: o.columns?.[fname] ?? snake(fname), path: [fname], nullable: false, kind: elemKind, array: true,
        ...(f.of.type === 'enum' ? { check: f.of.values, enum: f.of.enum } : {}), ...(st.comments ? { comment: about(`${agg}.${fname}`, fname) } : {}) });
    }
    // поля модели ключами в jsonb (storage.tables.<А>.extra): колонки нет — значение в наборе, вид — как в API
    let jsonKeys                   ;
    if (o.extra !== undefined) {
      const where = `профиль: storage.tables.${agg}.extra`, ex      = o.extra;
      if (x) problems.push(`${where} — агрегат описан явно (${x.model}): extra с явной таблицей не поддержан`);
      else if (typeof ex?.column !== 'string' || !/^[a-z][a-z0-9_]*$/.test(ex.column)) problems.push(`${where}.column — колонка jsonb (латиница в нижнем регистре)`);
      else {
        const map                         = Array.isArray(ex.fields) ? Object.fromEntries(ex.fields.map((f        ) => [f, snake(f)])) : (ex.fields ?? {});
        const partFields = new Set(Object.values     (o.part ?? {}).flatMap(pp => Object.keys(pp?.fields ?? {})));
        const keys           = [];
        for (const [f, key] of Object.entries(map)) {
          const fd = a.fields[f], bad = (m        ) => problems.push(`${where}: ${f} — ${m}`);
          if (!fd) { bad('нет такого поля'); continue; }
          if (['list', 'model', 'json'].includes(fd.type) || f === 'id' || f === a.stateField) { bad('ключом — простое поле (строка, число, да/нет, дата, момент, enum, ссылка), не id и не статус'); continue; }
          if (fd.number) { bad('@number — номер из последовательности базы: нужна колонка'); continue; }
          if (partFields.has(f)) { bad('уже в части (part)'); continue; }
          if (typeof key !== 'string' || !/^[a-z][a-z0-9_]*$/.test(key)) { bad(`ключ «${key}» — латиница в нижнем регистре, цифры, _`); continue; }
          if (keys.some(k => k.name === key)) { bad(`ключ «${key}» уже занят`); continue; }
          const i = cols.findIndex(c => c.path.length === 1 && c.path[0] === f);
          if (i < 0) { bad('не колонка агрегата'); continue; }
          // в наборе нет внешнего ключа и CHECK: ссылку и значение enum проверяет модель
          const { references: _r, referencesColumn: _rc, check: _ch, comment: _cm, ...rest } = cols.splice(i, 1)[0]       ;
          keys.push({ ...rest, name: key });
        }
        const store = cols.find(c => c.json && c.path.length === 1 && c.name === ex.column);
        if (!store && cols.some(c => c.name === ex.column)) problems.push(`${where}.column «${ex.column}» — колонка другого поля: нужна колонка набора значений (Record<unknown>) или новое имя`);
        else if (!store) cols.push({ name: ex.column, path: [], kind: 'jsonb', json: true, nullable: false, jsonStore: true,
          ...(st.comments ? { comment: 'поля агрегата ключами (значения — как в API)' } : {}) });
        if (keys.length) jsonKeys = { column: ex.column, keys };
      }
    }
    // части: поля — во второй таблице «один к одному»; корень хранит ссылку на её строку (уникальную)
    const partTables          = [];
    for (const [pname, pp] of Object.entries     (o.part ?? {})) {
      const where = `профиль: storage.tables.${agg}.part.${pname}`, bad = (m        ) => problems.push(where + m);
      if (x) { bad(` — агрегат описан явно (${x.model}): часть с явной таблицей не поддержана`); continue; }
      if (!/^[a-z][a-z0-9_]*$/.test(pname)) bad(' — имя таблицы части: латиница в нижнем регистре, цифры и _');
      if (typeof pp?.ref !== 'string' || !/^[a-z][a-z0-9_]*$/.test(pp.ref)) { bad('.ref — колонка корня со ссылкой на строку части, например incoming_doc_id'); continue; }
      if (cols.some(c => c.name === pp.ref)) bad(`.ref «${pp.ref}» — такая колонка у агрегата уже есть`);
      const pcols           = [];
      for (const [f, cn] of Object.entries     (pp.fields ?? {})) {
        const fd = a.fields[f], name = typeof cn === 'string' && cn ? cn : snake(f);
        if (!fd) { bad(`.fields.${f} — у ${agg} нет такого поля`); continue; }
        if (f === 'id' || f === a.stateField) { bad(`.fields.${f} — id и статус остаются в таблице агрегата`); continue; }
        if (['list', 'model', 'json'].includes(fd.type)) { bad(`.fields.${f} — в части только простые поля: строка, число, дата, момент, перечисление, ссылка`); continue; }
        if (!/^[a-z][a-z0-9_]*$/.test(name)) { bad(`.fields.${f} — имя колонки: латиница в нижнем регистре, цифры и _`); continue; }
        const i = cols.findIndex(c => c.path.length === 1 && c.path[0] === f);
        if (i < 0) { bad(`.fields.${f} — поле уже в другой части`); continue; }
        if (pcols.some(c => c.name === name)) bad(`.fields.${f} — колонка «${name}» у части уже есть`);
        pcols.push({ ...cols.splice(i, 1)[0], name });
      }
      if (!pcols.length) { bad('.fields — поля части: { поле: колонка }'); continue; }
      partTables.push({ name: pname, aggregate: agg, role: 'part', field: `#part.${pname}`, parentColumn: pp.ref, columns: pcols,
        indexes: pcols.filter(c => c.references).map(c => [c.name]), ...(st.comments ? { comment: pp.comment ?? `${ir.labels?.[agg] ?? agg}: ${pname}` } : {}) });
      cols.push({ name: pp.ref, path: [], nullable: false, kind: 'bigint', references: pname, partRef: pname, ...(st.comments ? { comment: pp.refComment ?? `строка части ${pname}` } : {}) });
    }
    const byField = (f        ) => cols.find(c => c.path.join('.') === f)?.name ?? (problems.push(`профиль: ${agg}.indexes — нет поля ${f}`), f);
    const indexes = [
      ...cols.filter(c => c.references && !c.partRef).map(c => [c.name]),   // ссылка на часть — уникальный индекс (ниже)
      ...(x?.indexes ?? []),
      ...(o.indexes ?? []).map(ix => ix.map(f => { const k = jsonKeys?.keys.find(c => c.path.join('.') === f); return k ? `(${jsonKeys .column}->>'${k.name}')` : byField(f); })),
    ];
    // @unique поля из части — на таблице части
    const inPart = (f        ) => partTables.find(p => p.columns.some(c => c.path[0] === f));
    for (const u of a.unique ?? []) if (jsonKeys?.keys.some(k => k.path[0] === u.field)) problems.push(`${agg}: @unique на ${u.field} — поле хранится ключом в ${jsonKeys .column} (storage.tables.${agg}.extra): для уникальности нужна колонка`);
    const unique = (a.unique ?? []).filter((u     ) => !inPart(u.field) && !jsonKeys?.keys.some(k => k.path[0] === u.field)).map((u     ) => ({ columns: [byField(u.field)], error: u.error }));
    for (const u of (a.unique ?? []).filter((u     ) => inPart(u.field))) { const p = inPart(u.field) ; (p.unique ??= []).push({ columns: [p.columns.find(c => c.path[0] === u.field) .name], error: u.error }); }
    if (st.comments && x) for (const c of cols) if (c.path.length && !c.comment) c.comment = about(`${agg}.${c.path.join('.')}`, c.path.join('.'));
    tables.push({
      name: x?.name ?? tableOf(agg), ...(st.comments ? { comment: o.comment ?? about(agg, agg) } : {}), aggregate: agg, role: 'root',
      ...(plainKey(agg) ? {} : { id: keySpec(agg) }), columns: cols, indexes,
      ...(unique.length ? { unique } : {}), ...(a.noDelete ? { noDelete: true          } : {}), ...(DELETABLE.has(agg) && !ERASABLE.has(agg) ? { softDelete: true          } : {}), ...(jsonKeys ? { jsonKeys } : {}),
    });

    tables.push(...partTables);
    // членство: поля-списки — в паре таблиц «член + роли», а не по таблице на поле
    const mp                             = o.members, memberFields = new Set(Object.keys(mp?.fields ?? {}));
    for (const [fname, f] of Object.entries     (a.fields)) {
      if (f.type !== 'list' || cols.some(c => (c.json || c.array) && c.path[0] === fname) || memberFields.has(fname)) continue;
      const lo = over[`${agg}.${fname}`] ?? {};
      const name = lo.table ?? `${snake(agg)}_${snake(fname)}`;
      const parentColumn = `${snake(agg)}_id`;
      if (f.of.type === 'model') {
        for (const [ef, e] of Object.entries     (ir.types[f.of.model]))
          if (e.type === 'list') problems.push(`${agg}.${fname}: у элемента ${f.of.model} список «${ef}» — вложенные списки в дочерней таблице не поддержаны: храните ${fname} в jsonb (@json в явной таблице)`);
        tables.push({ name, aggregate: agg, role: 'list', field: fname, elem: { model: f.of.model }, parentColumn,
          columns: columns(ir.types[f.of.model], lo.columns ?? {}, `${agg}.${fname}`, [], f.of.model), indexes: [], ...(st.comments ? { comment: lo.comment ?? `${ir.labels?.[agg] ?? agg}: ${ir.labels?.[`${agg}.${fname}`] ?? fname}` } : {}) });
      } else {
        const s0 = scalar(f.of);
        if (!s0) { problems.push(`${agg}.${fname}: список ${f.of.type} не поддержан`); continue; }
        // @refs: без внешнего ключа — список перезаписывается целиком при каждом сохранении, ссылки проверяет модель;
        // storage.refsForeignKeys: true — с внешним ключом (и индексом по значению)
        const { references: _, referencesColumn: _rc, ...s1 } = s0       ;
        const s = (st.refsForeignKeys && String(f.of.type).startsWith('ref:') ? s0 : s1)             ;
        // по значению ищет обратная связь (@hasMany) — индекс
        const back = Object.values     (ir.aggregates).some((x     ) => Object.values     (x.hasMany ?? {}).some(h => h.aggregate === agg && h.field === fname));
        tables.push({ name, aggregate: agg, role: 'list', field: fname, elem: { scalar: s.kind, enum: s.enum }, parentColumn,
          columns: [{ name: 'value', path: [], nullable: false, ...s, ...(st.comments ? { comment: about(`${agg}.${fname}`, fname) } : {}) }], indexes: back || s.references ? [['value']] : [],
          ...(st.comments ? { comment: lo.comment ?? `${ir.labels?.[agg] ?? agg}: ${ir.labels?.[`${agg}.${fname}`] ?? fname}` } : {}) });
      }
    }
    if (mp) {
      const where = `профиль: storage.tables.${agg}.members`;
      const bad = (m        ) => problems.push(`${where}${m}`);
      if (x) bad(` — агрегат описан явно (${x.model}): членство с явной таблицей не поддержано`);
      if (!mp.table || !/^[a-z][a-z0-9_]*$/.test(mp.table)) bad('.table — имя таблицы членства (латиница в нижнем регистре)');
      if (!mp.column || !/^[a-z][a-z0-9_]*$/.test(mp.column)) bad('.column — колонка «кто член», например employee_id');
      if (!mp.roles?.table || !/^[a-z][a-z0-9_]*$/.test(mp.roles.table)) bad('.roles.table — имя таблицы ролей');
      if (mp.roles?.column !== undefined && !/^[a-z][a-z0-9_]*$/.test(mp.roles.column)) bad('.roles.column — колонка кода роли');
      if (mp.roles?.pos !== undefined && typeof mp.roles.pos !== 'boolean') bad('.roles.pos — true или false');
      if (!Object.keys(mp.fields ?? {}).length) bad('.fields — поля-списки и коды ролей: { expertIds: Expert }');
      const codes = Object.values(mp.fields ?? {});
      let memberTarget                    ;   // на кого ссылаются списки членства ('' — просто строки)
      for (const [fname, code] of Object.entries(mp.fields ?? {})) {
        const f = a.fields[fname], el = f?.of;
        if (!f) bad(`.fields.${fname} — у ${agg} нет такого поля`);
        else if (f.type !== 'list' || !(el.type === 'string' || (String(el.type).startsWith('ref:') && keySpec(el.type.slice(4)).sql === 'text')))
          bad(`.fields.${fname} — в членстве хранятся списки id-строк (string[] или @refs на агрегат со строковым id, в том числе с суррогатным ключом)`);
        else if (memberTarget !== undefined && memberTarget !== (String(el.type).startsWith('ref:') ? el.type.slice(4) : ''))
          bad(`.fields.${fname} — все списки членства — одного вида: string[] или @refs на один агрегат`);
        else memberTarget = String(el.type).startsWith('ref:') ? el.type.slice(4) : '';
        if (typeof code !== 'string' || !code) bad(`.fields.${fname} — код роли: строка`);
        else if (codes.indexOf(code) !== codes.lastIndexOf(code)) bad(`.fields.${fname} — код роли «${code}» у двух полей`);
      }
      const parentColumn = `${snake(agg)}_id`, roleColumn = mp.roles?.column ?? 'role_code';
      const label = ir.labels?.[agg] ?? agg;
      tables.push({ name: mp.table, aggregate: agg, role: 'member', field: '#members', parentColumn, indexes: [],
        members: { fields: mp.fields, memberColumn: mp.column, roleTable: mp.roles?.table, roleColumn, ...(mp.roles?.pos ? { pos: true          } : {}) },
        // кто член: строка или ссылка на агрегат (с суррогатным ключом — его id строки, внешний ключ)
        columns: [{ name: mp.column, path: [], nullable: false, kind: 'text', ...(st.comments ? { comment: 'кто член' } : {}),
          ...(memberTarget && keySpec(memberTarget).surrogate ? { kind: 'bigint'           , idOf: memberTarget, references: tableOf(memberTarget) } : {}) }],
        ...(st.comments ? { comment: mp.comment ?? `${label}: члены (${Object.keys(mp.fields ?? {}).map(f => ir.labels?.[`${agg}.${f}`] ?? f).join(', ')})` } : {}) });
      tables.push({ name: mp.roles?.table, aggregate: agg, role: 'memberRole', field: '#members.roles', parentColumn: `${mp.table}_id`, indexes: [],
        columns: [{ name: roleColumn, path: [], nullable: false, kind: 'text', ...(st.comments ? { comment: `роль: ${codes.join(', ')}` } : {}) }],
        ...(st.comments ? { comment: mp.roles?.comment ?? `${label}: роли членов` } : {}) });
    }
  }
  // гость (storage.tables.<А>.hostedIn): агрегат «один к одному» — колонками в строке хозяина. Своя колонка id (<prefix>id,
  // уникальная, своя последовательность), своя версия; поле-ссылка на хозяина — ключ строки, отдельно не хранится.
  // Обязательные поля гостя в базе допускают NULL — пока гостя нет (CHECK по его статусу, ниже).
  for (const [gAgg, o] of Object.entries     (over)) {
    if (!o?.hostedIn || gAgg.includes('.')) continue;
    const hp = o.hostedIn, where = `профиль: storage.tables.${gAgg}.hostedIn`, ga = ir.aggregates[gAgg];
    const g = tables.find(t => t.role === 'root' && t.aggregate === gAgg);
    if (!g || !ga) { problems.push(`${where}: нет агрегата ${gAgg}`); continue; }
    const byF = ga.fields[hp.by], hostAgg = String(byF?.type ?? '').startsWith('ref:') ? String(byF.type).slice(4) : undefined;
    const h = hostAgg ? tables.find(t => t.role === 'root' && t.aggregate === hostAgg) : undefined;
    if (!h || byF.optional) { problems.push(`${where}.by — обязательное поле-ссылка гостя на хозяина (@ref), например knoCaseId`); continue; }
    if (h.hosted || hostAgg === gAgg) { problems.push(`${where}: хозяин ${hostAgg} сам хранится в другом агрегате или это тот же агрегат`); continue; }
    if (hp.table !== undefined && hp.table !== h.name) problems.push(`${where}.table — таблица хозяина ${hostAgg}: ${h.name}`);
    const prefix = hp.prefix ?? `${snake(gAgg)}_`;
    if (!/^[a-z][a-z0-9_]*_$/.test(prefix)) { problems.push(`${where}.prefix — латиница в нижнем регистре, на конце _ (post_control_)`); continue; }
    if (tables.some(t => t.aggregate === gAgg && t !== g)) { problems.push(`${where}: у гостя списки-таблицы, членство или часть — пока не поддержано (массивы arrays и ключи extra — можно)`); continue; }
    if (o.table || o.part || o.members) problems.push(`${where}: вместе с table, part или members не задаётся`);
    if (ir.storage?.tables.some((x              ) => x.aggregate === gAgg)) { problems.push(`${where}: агрегат описан явно (storage.tsp)`); continue; }
    const oldName = g.name, k = keyOf(g), rename                         = {};
    const cols           = [];
    for (const c of g.columns) {
      if (c.path.length === 1 && c.path[0] === hp.by) { cols.push({ name: pkColumn(h), path: c.path, nullable: false, kind: refSqlType(h), idOf: hostAgg , hostKey: true }); continue; }
      const n = sqlName(prefix + c.name); rename[c.name] = n;
      const isId = c.path.length === 1 && c.path[0] === 'id';
      // nullable — как в модели (Go, чтение); в базе колонки гостя допускают NULL — пока гостя нет (ddl, evolve)
      cols.push({ ...c, name: n, ...(!c.nullable && !isId && c.path[0] !== ga.stateField ? { hostRequired: true          } : {}) });
    }
    const idCol = rename[k.column] ?? sqlName(prefix + 'id');
    // «один гость на хозяина» (@unique или @uniqueBy по ссылке на хозяина) — сама строка хозяина; ошибка — при повторном создании
    const uErr = (ga.unique ?? []).find((u     ) => u.field === hp.by)?.error ?? (ga.uniqueBy ?? []).find((u     ) => u.fields.length === 1 && u.fields[0] === hp.by)?.error;
    g.hosted = { host: hostAgg , prefix, by: hp.by, status: rename[cols.find(c => c.path[0] === ga.stateField)?.name ?? ''] ?? sqlName(prefix + 'status'),
      version: sqlName(prefix + 'version'), ...(k.issued === 'db' ? { seq: sqlName(`${h.name}_${prefix}id_seq`) } : {}), ...(uErr ? { uniqueError: uErr } : {}) };
    g.hosted.status = cols.find(c => c.path.length === 1 && c.path[0] === ga.stateField) .name;
    g.name = h.name;
    g.columns = cols;
    g.id = { sql: k.sql, column: idCol, issued: k.issued };
    delete g.comment;
    // индексы — по новым именам; по ссылке на хозяина — не нужен (это строка хозяина)
    g.indexes = g.indexes.filter(ix => ix.every(n => rename[n] || n.startsWith('('))).map(ix => ix.map(n => rename[n] ?? n.replace(/^\((\w+)->>/, (_, c) => `(${rename[c] ?? c}->>`)));
    // уникальность: id гостя (на него ссылаются другие); «один гость на хозяина» — сама строка
    g.unique = [...(g.unique ?? []).filter(u => u.columns.every(n => rename[n])).map(u => ({ ...u, columns: u.columns.map(n => rename[n]) })), { columns: [idCol], error: '' }];
    if (g.jsonKeys) g.jsonKeys = { column: rename[g.jsonKeys.column] ?? g.jsonKeys.column, keys: g.jsonKeys.keys };
    // ссылки других агрегатов на гостя — внешний ключ на таблицу хозяина (уникальная колонка id гостя)
    for (const t of tables) for (const c of t.columns) if (c.references === oldName) { c.references = h.name; c.referencesColumn = idCol; }
  }
  // @uniqueBy, @invariant (database), @indexBy -> объекты базы (имена — по шаблонам профиля)
  useRel({ tables: [], ...(Object.keys(Object.fromEntries(Object.entries(naming).filter(([k]) => k !== 'tables'))).length ? { naming: Object.fromEntries(Object.entries(naming).filter(([k]) => k !== 'tables')) } : {}) }       );
  for (const root of tables.filter(x => x.role === 'root')) for (const t of [root, ...tables.filter(x => x.role === 'part' && x.aggregate === root.aggregate)]) {
    const a = ir.aggregates[t.aggregate], extras                               = [];
    if (t.hosted) {
      // обязательное поле гостя: задано, когда гость есть
      for (const c of t.columns.filter(c => c.hostRequired)) {
        const name = sqlName(`${t.name}_${c.name}_present`);
        extras.push({ kind: 'check', name, def: `${t.hosted.status}:${c.name}`,
          create: `ALTER TABLE ${t.name} ADD CONSTRAINT ${name} CHECK (${qid(t.hosted.status)} IS NULL OR ${qid(c.name)} IS NOT NULL);`, drop: `ALTER TABLE ${t.name} DROP CONSTRAINT ${name};` });
      }
      if (t.hosted.seq) extras.push({ kind: 'sequence', name: t.hosted.seq, def: 'sequence',
        create: `CREATE SEQUENCE IF NOT EXISTS ${t.hosted.seq} OWNED BY ${t.name}.${qid(keyOf(t).column)};`, drop: `DROP SEQUENCE IF EXISTS ${t.hosted.seq};` });
    }
    // ограничение или индекс — в таблице, где все его поля: корень или часть; в разных таблицах — ошибка
    const homes = [root, ...tables.filter(x => x.role === 'part' && x.aggregate === root.aggregate)];
    const here = (fs          , what        ) => {
      const h = homes.find(x => fs.every(f => x.columns.some(c => c.path.length === 1 && c.path[0] === f && !c.json)));
      if (!h && t === root && homes.length > 1) problems.push(`${t.aggregate}: ${what} по ${fs.join(', ')} — поля в разных таблицах (агрегат и его часть, storage.tables.${t.aggregate}.part): ограничение базы — на одной таблице`);
      return h ? h === t : t === root;
    };
    const fieldsOf = (e        ) => Object.keys(a.fields).filter(f => new RegExp(`(?<![\\w.])self\\.${f}\\b`).test(e));
    // ссылка корня на строку части — уникальная (один к одному)
    if (t === root) for (const c of t.columns.filter(c => c.partRef)) { const name = uniqueName(t.name, [c.name]);
      extras.push({ kind: 'index', name, def: `unique:${c.name}`, create: `CREATE UNIQUE INDEX ${name} ON ${t.name} (${qid(c.name)});`, drop: `DROP INDEX IF EXISTS ${name};` }); }
    const colOf = (f        ) => {
      const c = t.columns.find(c => c.path.length === 1 && c.path[0] === f && !c.json);
      if (!c && t.jsonKeys?.keys.some(k => k.path[0] === f)) problems.push(`${t.aggregate}: поле «${f}» хранится ключом в ${t.jsonKeys.column} (storage.tables.${t.aggregate}.extra) — для ограничения базы (@unique, @uniqueBy, @invariant (database), @indexBy) нужна колонка`);
      else if (!c) problems.push(`${t.aggregate}: поле «${f}» хранится не колонкой таблицы ${t.name} — в ограничении или индексе базы его нет`);
      return c?.name ?? f;
    };
    const cond = (e                    , what        ) => { try { return e ? sqlCondition(e, t.aggregate, ir, t, what) : undefined; } catch (x     ) { problems.push(x.message); return undefined; } };
    for (const u of a.uniqueBy ?? []) {
      if (!here(u.fields, '@uniqueBy')) continue;
      if (t.hosted && u.fields.includes(t.hosted.by)) continue;   // гость: по ссылке на хозяина — одна строка, уникально само
      const cols = u.fields.map(colOf), own = cond(u.when, '@uniqueBy'), name = own ? partialUniqueName(t.name, cols) : uniqueName(t.name, cols);
      const where = t.softDelete ? [...(own ? [`(${own})`] : []), LIVE].join(' AND ') : own;   // удалённая запись значения не занимает
      extras.push({ kind: 'unique', name, def: `${cols.join(',')}|${where ?? ''}`, error: u.error,
        create: `CREATE UNIQUE INDEX ${name} ON ${t.name} (${cols.map(qid).join(', ')})${where ? ` WHERE ${where}` : ''};`, drop: `DROP INDEX IF EXISTS ${name};` });
    }
    for (const c of a.checks ?? []) {
      if (!here(fieldsOf(c.expr), '@invariant (database)')) continue;
      const sql = cond(c.expr, '@invariant (database)'), name = checkName(t.name, snake(c.id).replace(/[^a-z0-9_]+/g, '_'));
      if (sql) extras.push({ kind: 'check', name, def: sql, create: `ALTER TABLE ${t.name} ADD CONSTRAINT ${name} CHECK (${sql});`, drop: `ALTER TABLE ${t.name} DROP CONSTRAINT ${name};` });
    }
    for (const x of a.indexes ?? []) {
      if (!here(x.fields.map((f     ) => f.field), '@indexBy')) continue;
      const cols = x.fields.map((f     ) => ({ name: colOf(f.field), desc: f.desc })), where = cond(x.when, '@indexBy');
      const name = where ? partialIndexName(t.name, cols.map((c     ) => c.name)) : indexName(t.name, cols.map((c     ) => c.name));
      // такой индекс генератор уже строит сам (по ссылке или из профиля) — второй не нужен
      const auto = t.indexes.find(ix => indexName(t.name, ix) === name);
      if (auto && !where && !cols.some((c     ) => c.desc) && auto.join(',') === cols.map((c     ) => c.name).join(',')) continue;
      extras.push({ kind: 'index', name, def: `${cols.map((c     ) => c.name + (c.desc ? ' desc' : '')).join(',')}|${where ?? ''}`,
        create: `CREATE INDEX ${name} ON ${t.name} (${cols.map((c     ) => qid(c.name) + (c.desc ? ' DESC' : '')).join(', ')})${where ? ` WHERE ${where}` : ''};`, drop: `DROP INDEX IF EXISTS ${name};` });
    }
    // @number: последовательность принадлежит колонке (удаляется с ней, сбрасывается при очистке таблицы)
    for (const [f, fd] of Object.entries     (a.fields)) if (fd.number && here([f], '@number')) {
      const col = colOf(f), name = numberSeq(t.name, col);
      extras.push({ kind: 'sequence', name, def: 'sequence', create: `CREATE SEQUENCE ${name} OWNED BY ${t.name}.${qid(col)};`, drop: `DROP SEQUENCE IF EXISTS ${name};` });
    }
    // стираемая запись (@delete("hard")): номер создания и случайное начало версии — у занявшей тот же id они другие (specrt.IfGeneration).
    // Значения по умолчанию у колонок: свои получает и строка, вставленная мимо модели (импорт, SQL).
    if (t === root && ERASABLE.has(t.aggregate)) {
      const v = qid(st.versionColumn ?? 'version');
      extras.push({ kind: 'column', name: `${t.name}.${GENERATION}`, def: 'generation:random',
        create: `ALTER TABLE ${t.name} ADD COLUMN ${GENERATION} bigint NOT NULL DEFAULT ${randomStart};\nALTER TABLE ${t.name} ALTER COLUMN ${v} SET DEFAULT ${randomStart};`,
        drop: `ALTER TABLE ${t.name} ALTER COLUMN ${v} SET DEFAULT 0;\nALTER TABLE ${t.name} DROP COLUMN ${GENERATION};` });
    }
    // системный справочник: строки значений enum — в схеме (и в миграции при новых значениях); название, порядок и прочее дальше ведёт приложение
    if (a.dictionary?.enum && t === root) {
      const lit = (v     ) => (typeof v === 'boolean' ? String(v).toUpperCase() : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
      const sys           = a.dictionary.system ?? [];   // свои поля задаёт модель: при повторе строки обновляются
      const ed           = a.dictionary.editable ?? [];  // @editable: значение модели — для новой строки, правку приложения не трогаем
      const col = (f        ) => qid(colOf(f));
      t.seed = `INSERT INTO ${t.name} (${[col('id'), col('title'), col('sortOrder'), col('status'), ...sys.map(col), ...ed.map(col)].join(', ')}) VALUES\n` +
        a.dictionary.values.map((v     ) => `  (${[lit(v.id), lit(v.title), v.sortOrder, 'TRUE', ...sys.map(f => lit(v[f])), ...ed.map(f => lit(v[f]))].join(', ')})`).join(',\n') +
        `\nON CONFLICT (${col('id')}) DO ${sys.length ? `UPDATE SET ${sys.map(f => `${col(f)} = EXCLUDED.${col(f)}`).join(', ')}` : 'NOTHING'};`;
      extras.push({ kind: 'seed', name: `${t.name}_seed`, def: a.dictionary.values.map((v     ) => [v.id, ...sys.map(f => v[f]), ...ed.map(f => v[f])].join(':')).join(','), create: t.seed, drop: `-- строки справочника ${t.name} остаются` });
    }
    // индекс по колонке не нужен, если уже есть уникальный или @indexBy без условия, который с неё начинается (он и ищет)
    const leading = new Set([...(t.unique ?? []).map(u => u.columns[0]),
      ...extras.filter(x => (x.kind === 'unique' || x.kind === 'index') && x.def.endsWith('|')).map(x => x.def.split(/[,|]/)[0].replace(/ desc$/, ''))]);
    t.indexes = t.indexes.filter(ix => !(ix.length === 1 && leading.has(ix[0])));
    // два объекта базы с одним именем — ошибка здесь, а не «relation already exists» в миграции
    const taken = [...t.indexes.map(ix => indexName(t.name, ix)), ...(t.unique ?? []).map(u => uniqueName(t.name, u.columns)), ...extras.filter(x => x.kind !== 'seed').map(x => x.name)];
    for (const n of new Set(taken.filter((n, i) => taken.indexOf(n) !== i))) problems.push(`${t.aggregate}: два индекса или ограничения с именем ${n} — уберите повтор (@indexBy, @uniqueBy, @unique, profile: indexes) или разведите имена шаблонами storage.naming`);
    if (extras.length) t.extras = extras;
  }
  // роли членства: ссылка на справочник ролей (агрегат или таблица) и его коды
  for (const t of tables.filter(x => x.role === 'memberRole')) {
    const mp = over[t.aggregate].members , ref = mp.roles?.ref;
    if (!ref) continue;
    const target = tables.find(x => x.role === 'root' && (x.aggregate === ref || x.name === ref));
    if (!target) { problems.push(`профиль: storage.tables.${t.aggregate}.members.roles.ref «${ref}» — нет такого агрегата или таблицы`); continue; }
    Object.assign(t.columns[0], { references: target.name, referencesColumn: pkColumn(target) });
    const values                       = ir.aggregates[target.aggregate].dictionary?.values?.map((v     ) => v.id);
    for (const [f, code] of Object.entries(mp.fields ?? {})) if (values && !values.includes(code))
      problems.push(`профиль: storage.tables.${t.aggregate}.members.fields.${f} — кода «${code}» нет в справочнике ${target.aggregate} (${values.join(', ')})`);
  }
  // имя таблицы — без кавычек во всём SQL: зарезервированное слово (case, user, order — при именах в единственном числе) — задать явно
  for (const t of tables) if (isReserved(t.name)) problems.push(`таблица ${t.name} (${t.aggregate}) — зарезервированное слово Postgres: задайте имя — profile.yaml: storage.tables: { ${t.role === 'root' ? t.aggregate : `${t.aggregate}.${t.field}`}: { table: … } }`);
  const names = tables.filter(t => !t.hosted).map(t => t.name);   // гость — в таблице хозяина: своей таблицы нет
  for (const n of names) if (names.indexOf(n) !== names.lastIndexOf(n)) problems.push(`две таблицы с именем ${n}`);
  // колонки гостя и хозяина — в одной строке: имена не совпадают
  for (const g of tables.filter(t => t.hosted)) {
    const host = tables.find(t => t.role === 'root' && t.aggregate === g.hosted .host) , taken = new Set(host.columns.map(c => c.name));
    for (const c of g.columns.filter(c => !c.hostKey)) if (taken.has(c.name)) problems.push(`${g.aggregate} в ${host.name}: колонка ${c.name} уже есть у ${host.aggregate} — задайте другой prefix (storage.tables.${g.aggregate}.hostedIn)`);
  }
  for (const [agg, a] of Object.entries     (ir.aggregates)) {
    const own = tables.filter(t => t.aggregate === agg), lists = own.filter(t => t.role === 'list' && t.elem?.model);
    for (const [where, fields, cols] of [[agg, a.fields, own.filter(t => t.role !== 'list').flatMap(t => t.columns)], ...lists.map(t => [`${agg}.${t.field}`, ir.types[t.elem .model ], t.columns])]                             )
      for (const s of optionalStructs(ir, fields, cols)) if (s.presence.length) for (const c of s.presence) c.struct = s.path.join('.');
      else
        problems.push(`${where}.${s.path.join('.')}: необязательная структура ${s.model} — без обязательного простого поля: в таблице «нет значения» не отличить от пустой структуры. Сделайте одно из её полей обязательным или само поле ${s.path.at(-1)} — обязательным`);
  }
  if (problems.length) throw new Error(problems.join('\n'));
  const notifications = hasNotify(ir);
  const notesT = naming.tables === 'singular' ? 'notification' : 'notifications';
  if (notifications && tables.some(t => t.name === notesT)) throw new Error('таблица ' + notesT + ' занята уведомлениями (@notify) — задайте агрегату другое имя таблицы (profile.yaml: storage.tables)');
  const cls = (ir.notify ?? []).some((n     ) => n.class);
  if (profile.journal !== undefined && typeof profile.journal !== 'boolean') throw new Error('profile.yaml: journal — true или false');
  if (profile.journal && tables.some(t => t.name === 'journal')) throw new Error('таблица journal занята журналом действий (profile: journal) — задайте агрегату другое имя таблицы');
  if (tables.some(t => t.name === 'auth_session')) throw new Error('таблица auth_session — служебная (сессии входа, api.auth) — задайте агрегату другое имя таблицы');
  const nm = Object.fromEntries(Object.entries(naming).filter(([k]) => k !== 'tables'))          ;
  // дополнения на чистом SQL (storage/*.sql): индексы по выражению, представления, триггеры, права, начальные строки —
  // к таблицам модели; свои таблицы здесь не создаются (таблицы impl/ — миграциями impl/)
  const sql                         = {}, SD = sqlDirOf(profile);   // storage.sqlDir
  if (existsSync(SD)) for (const f of readdirSync(SD).filter(f => f.endsWith('.sql')).sort()) {
    const text = readFileSync(`${SD}/${f}`, 'utf8').trim();
    const made = [...text.replace(/--.*$/gm, '').matchAll(/\bCREATE\s+(?:UNLOGGED\s+)?TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+"?([a-z_][a-z0-9_]*)"?/gi)].map(m => m[1].toLowerCase());
    const clash = made.filter(t => tables.some(x => x.name === t) || ['outbox', 'notifications', 'notification', 'journal', 'auth_session', 'schema_migrations'].includes(t));
    if (clash.length) throw new Error(`${SD}/${f}: таблица ${clash.join(', ')} — из модели или служебная: SQL-дополнения её не создают (только дополняют)`);
    if (text) sql[f] = text;
  }
  // поле модели не может занять служебную колонку таблицы: в SQL колонка вышла бы дважды («specified more than once»)
  const service = (t       )                         => ({
    ...(t.role === 'root' ? { [st.versionColumn ?? 'version']: 'номер изменения строки (storage.versionColumn)' } : {}),
    ...(t.role === 'root' && ERASABLE.has(t.aggregate) ? { [GENERATION]: 'номер создания записи (@delete("hard"))' } : {}),
    ...(t.role === 'list' ? { pos: 'порядок в списке', ...(t.parentColumn ? { [t.parentColumn]: 'ссылка на агрегат' } : {}) } : {}),
    ...(t.softDelete ? { [DELETED]: 'когда запись удалена (@delete)' } : {}),
    ...(st.audit ? { created_at: 'когда создана строка (storage.audit)', updated_at: 'когда изменена строка (storage.audit)' } : {}),
  });
  for (const t of tables) {
    const srv = service(t);
    for (const c of t.columns) if (srv[c.name])
      throw new Error(`${t.aggregate}${c.path.length ? '.' + c.path.join('.') : ''}: колонка ${t.name}.${c.name} — служебная (${srv[c.name]}); переименуйте поле или задайте имя колонки в storage.tables.${t.aggregate}.columns`);
  }
  // удаление (@delete): ссылки, по которым база проверяет «запись используется»
  for (const A of DELETABLE) {
    const t = tables.find(x => x.role === 'root' && x.aggregate === A);
    if (!t) continue;
    const at = `${A}: @delete`;
    if (t.hosted || tables.some(x => x.hosted?.host === A)) problems.push(`${at} — вместе с hostedIn (одна строка на два агрегата) пока не поддержано`);
    if (t.softDelete && tables.some(x => x.role === 'part' && x.aggregate === A && (x.unique?.length || x.extras?.some(e => e.kind === 'unique')))) problems.push(`${at} — уникальное поле в части (storage.tables.${A}.part): удалённая запись значение не освободила бы — храните поле в таблице агрегата`);
    for (const r of refsTo(ir, A)) if (!refPlace(tables, r.aggregate, r.path)) problems.push(`${at} — ссылка ${r.aggregate}.${refText(r.path)} хранится внутри jsonb или массива не строк: проверить, что запись используется, нечем — храните её колонкой или строками таблицы`);
  }
  if (problems.length) throw new Error(problems.join('\n'));
  return {
    tables,
    ...(st.schema ? { schema: st.schema } : {}),
    ...(st.audit ? { audit: true          } : {}),
    ...(st.versionColumn ? { versionColumn: st.versionColumn } : {}),
    ...(Object.keys(nm).length ? { naming: nm } : {}),
    ...(KEYS ? { keys: 'bigint'          } : {}),
    ...(st.onDelete ? { onDelete: st.onDelete } : {}),
    ...(Object.keys(sql).length ? { sql } : {}),
    ...(notifications && notesT !== 'notifications' ? { notificationsTable: notesT } : {}),
    ...(notifications ? { notifications: true          } : {}),
    ...(notifications && cls ? { notificationClass: true          } : {}),
    ...(profile.journal ? { journal: true         , journalRequestKey: true         , journalReplay: true         , journalCreated: true         , journalRefs: true         ,
      ...(idempotentCommands(ir, profile).size ? { journalPrint: true          } : {}) } : {}),
    // вход через сервис (api.auth.<схема>.login): сессии — в таблице auth_session (pgrt.Sessions)
    ...(Object.values     ((profile.api       )?.auth ?? {}).some(x => x?.login) ? { authSessions: true          } : {}),
    ...(st.serverLogic === 'none' ? { serverLogic: 'none'          } : {}),
    ...(testRole ? { appRole: testRole } : {}),   // в снимке — прежнее имя поля
  };
}

// каталог Go-кода проекта (profile.yaml: project.goDir, по умолчанию go) и путь внутри него
// папка миграций проекта и встраивать ли их в Go (storage.migrations)
// папка SQL-дополнений к схеме (storage.sqlDir)
export const sqlDirOf = (p                      = loadProfile()) => p?.storage?.sqlDir ?? 'storage';
// format: goose — файлы в разметке goose (-- +goose Up, StatementBegin/End); по умолчанию — простой SQL
export const migrationsOf = (p                      = loadProfile()) => {
  const format = p?.storage?.migrations?.format;
  if (format !== undefined && format !== 'goose') throw new Error(`profile.yaml: storage.migrations.format — goose или не указывать (сейчас ${format})`);
  return { dir: p?.storage?.migrations?.dir ?? 'migrations', embed: !!p?.storage?.migrations?.embed, goose: format === 'goose' };
};
export const goPath = (sub = '', p          ) => { const d = projectOf(p).goDir; return sub ? `${d}/${sub}` : d; };
