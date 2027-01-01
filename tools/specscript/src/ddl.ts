// DDL из реляционной модели: полная схема (emit-pg) и отдельные операторы (миграции, evolve.ts).
// Имена ограничений и индексов выводятся из таблицы и колонок — по ним миграции находят, что менять.

import { createHash } from 'node:crypto';
import { keyOf, sqlDirOf, pkColumn, refSqlType, type Column, type Table, type Rel } from './rel.ts';

// Зарезервированные слова Postgres (reserved, в том числе «can be function or type»): имя колонки — в кавычках.
// Имя поля — бизнесовое («from», «order», «user» читаются естественно), поэтому не запрещается, а квотируется.
const RESERVED = new Set(('all analyse analyze and any array as asc asymmetric authorization binary both case cast check collate collation column ' +
  'concurrently constraint create cross current_catalog current_date current_role current_schema current_time current_timestamp current_user ' +
  'default deferrable desc distinct do else end except false fetch for foreign freeze from full grant group having ilike in initially inner ' +
  'intersect into is isnull join lateral leading left like limit localtime localtimestamp natural not notnull null offset on only or order ' +
  'outer overlaps placing primary references returning right select session_user similar some symmetric system_user table tablesample then ' +
  'to trailing true union unique user using variadic verbose when where window with').split(' '));
// (extra->>'ключ') — выражение индекса по ключу набора (storage.tables.<А>.extra): как есть
export const qid = (n: string) => (n.startsWith('(') ? n : RESERVED.has(n) ? `"${n}"` : n);
export const isReserved = (n: string) => RESERVED.has(n);
export const sqlType = (c: Column) => (c.kind === 'int' ? 'integer' : c.kind) + (c.array ? '[]' : '');
// Настройки хранения из профиля (storage.naming, versionColumn, audit) — в реляционной модели: useRel() перед работой с её именами.
// Шаблоны имён: {table}, {column}, {columns} (через _). По умолчанию — прежние имена инструментов.
export const NAMING = { primaryKey: '{table}_pkey', foreignKey: '{table}_{column}_fk', unique: '{table}_{columns}_key',
  check: '{table}_{column}_check', index: '{table}_{columns}_idx' };
let N: typeof NAMING & { uniqueIndex?: string } = { ...NAMING }, VERSION = 'version', AUDIT = false, ON_DELETE = '', NOTES = 'notifications';
export function useRel(rel: Rel | undefined) {
  N = { ...NAMING, ...(rel?.naming ?? {}) }; VERSION = rel?.versionColumn ?? 'version'; AUDIT = !!rel?.audit;
  ON_DELETE = rel?.onDelete === 'restrict' ? ' ON DELETE RESTRICT' : '';
  NOTES = rel?.notificationsTable ?? 'notifications';
}
// таблица уведомлений: notifications; при naming.tables: singular — notification (как outbox и journal)
export const notesTable = () => NOTES;
// объекты, которые Postgres назвал по таблице уведомлений: при переименовании таблицы переименовываются тоже
export const notesObjects = (t: string) => ({ pk: `${t}_pkey`, indexes: [`${t}_recipient_seq_idx`, `${t}_key_idx`], sequences: [`${t}_id_seq`, `${t}_seq_seq`] });
export const versionColumn = () => VERSION;
export const onDelete = () => ON_DELETE;
// Имя объекта базы не длиннее 63 символов: Postgres длинное молча обрезает, и имя в схеме перестаёт совпадать с именем
// в коде (ошибка уникальности по имени индекса). Длинное — начало и хеш полного имени.
export const sqlName = (n: string) => (n.length <= 63 ? n : `${n.slice(0, 54)}_${createHash('sha1').update(n).digest('hex').slice(0, 8)}`);
const tpl = (t: string, table: string, cols: string[]) => sqlName(t.replaceAll('{table}', table).replaceAll('{columns}', cols.join('_')).replaceAll('{column}', cols[0] ?? ''));
export const pkName = (t: string) => tpl(N.primaryKey, t, []);
// последовательности номеров @number
export const numberSeq = (t: string, col: string) => sqlName(`${t}_${col}_seq`);
// стираемая запись (@delete("hard")): номер создания — случайный, правки его не меняют; версия тоже начинается со случайного числа, выше всех версий
// прежних выпусков (до 2^53). Счётчика нет — нечему начаться сначала при миграции или переносе данных (specrt.FirstGeneration).
export const GENERATION = 'record_generation';
export const randomStart = `${2n ** 61n} + (('x' || left(gen_random_uuid()::text, 8) || right(gen_random_uuid()::text, 8))::bit(64)::bigint & ${2n ** 62n - 1n})`;
export const freshVersions = (t: string) => `UPDATE ${t} SET ${VERSION} = DEFAULT;`;
export const checkName = (t: string, c: string) => tpl(N.check, t, [c]);
export const fkName = (t: string, c: string) => tpl(N.foreignKey, t, [c]);
export const indexName = (t: string, cols: string[]) => tpl(N.index, t, cols.map(c => (c.startsWith('(') ? c.match(/'([^']+)'/)?.[1] ?? c : c)));
export const uniqueName = (t: string, cols: string[]) => tpl(N.unique, t, cols);
// частичная уникальность (@uniqueBy с условием): свой шаблон naming.uniqueIndex, иначе — имя уникальности + _partial
export const partialUniqueName = (t: string, cols: string[]) => (N.uniqueIndex ? tpl(N.uniqueIndex, t, cols) : tpl(N.unique + '_partial', t, cols));
export const partialIndexName = (t: string, cols: string[]) => tpl(N.index + '_partial', t, cols);
// служебные колонки (storage.audit): когда создана и когда изменена строка
export const AUDIT_COLS = ['created_at timestamptz NOT NULL DEFAULT now()', 'updated_at timestamptz NOT NULL DEFAULT now()'];
export const createUnique = (t: string, cols: string[], where?: string) => `CREATE UNIQUE INDEX ${uniqueName(t, cols)} ON ${t} (${cols.map(qid).join(', ')})${where ? ` WHERE ${where}` : ''};`;
// мягкое удаление (@delete): отметка времени; живая запись — без неё
export const DELETED = 'deleted_at', LIVE = `${DELETED} IS NULL`;
export const deletedDDL = (t: string) => `ALTER TABLE ${t} ADD COLUMN ${DELETED} timestamptz;`;
// значение enum — одно из; массив значений — все из (<@)
export const checkExpr = (c: Column) => c.array
  ? `${qid(c.name)} <@ ARRAY[${c.check!.map(v => `'${v}'`).join(', ')}]::text[]`
  : `${qid(c.name)} IN (${c.check!.map(v => `'${v}'`).join(', ')})`;

// первичный ключ: имя по умолчанию Postgres даёт сам (<таблица>_pkey); другое — явным ограничением
const pkInline = (t: string) => (pkName(t) === `${t}_pkey` ? ' PRIMARY KEY' : ` CONSTRAINT ${pkName(t)} PRIMARY KEY`);
// справочник: статус в домене (Active | Inactive) — из колонки is_active
export const flagRd = (c: Column, col = qid(c.name)) => `(CASE WHEN ${col} THEN '${c.flag![0]}' ELSE '${c.flag![1]}' END)`;
export const colDDL = (t: string, c: Column, pk = false) =>
  `${qid(c.name)} ${sqlType(c)}${pk ? pkInline(t) : c.nullable ? '' : ' NOT NULL'}` +
  (c.default !== undefined ? ` DEFAULT ${c.default}` : c.sqlDefault !== undefined ? ` DEFAULT ${c.sqlDefault}` : c.flag ? ' DEFAULT TRUE' : '') +
  (c.check ? ` CONSTRAINT ${checkName(t, c.name)} CHECK (${checkExpr(c)})` : '');

export const rootOf = (rel: Rel, t: Table) => rel.tables.find(r => r.role === 'root' && r.aggregate === t.aggregate)!;

// ключ строки по внешнему идентификатору: ссылки на агрегат с @idKey("uuid") хранятся числом. Нет такого агрегата — ошибка
// (как нарушение внешнего ключа), а не пустая ссылка.
export const keyFnName = (t: string) => sqlName(`${t}_key`);
export const keyFnOff = (t: Table) => `DROP FUNCTION IF EXISTS ${keyFnName(t.name)}(${keyOf(t).sql});`;
export const keyFnSQL = (t: Table) => keyFn(t);
const keyFn = (t: Table) => { const k = keyOf(t);
  return `CREATE OR REPLACE FUNCTION ${keyFnName(t.name)}(u ${k.sql}) RETURNS bigint LANGUAGE plpgsql STABLE AS $$\nDECLARE k bigint;\nBEGIN\n` +
  `  IF u IS NULL THEN RETURN NULL; END IF;\n  SELECT id INTO k FROM ${t.name} WHERE ${k.column} = u;\n` +
  `  IF k IS NULL THEN RAISE EXCEPTION 'нет записи ${t.name} с ${k.column} %', u USING ERRCODE = 'foreign_key_violation'; END IF;\n  RETURN k;\nEND\n$$;`; };

// числовой ключ (storage.keys: bigint): значение — из последовательности таблицы
const IDENTITY = (t: string) => `id bigint GENERATED ALWAYS AS IDENTITY${pkInline(t)}`;
export function createTable(rel: Rel, t: Table): string {
  if (t.hosted) return '';   // гость — колонками в таблице хозяина (ниже)
  const lines: string[] = [];
  // гости этой таблицы (storage.tables.<А>.hostedIn): их колонки — в строке хозяина, все допускают NULL
  const guests = t.role === 'root' ? rel.tables.filter(x => x.hosted?.host === t.aggregate) : [];
  if (t.role === 'root') {
    // суррогатный ключ: первичный — id bigint identity, колонка id домена — рядом (уникальная); иначе ключ — сама колонка id домена
    const k = keyOf(t);
    if (k.surrogate) lines.push(IDENTITY(t.name));
    for (const c of t.columns) lines.push(!k.surrogate && c.name === k.column && k.issued === 'db' ? IDENTITY(t.name) : colDDL(t.name, c, !k.surrogate && c.name === k.column));
    lines.push(`${VERSION} bigint NOT NULL DEFAULT 0`);
    if (t.softDelete) lines.push(`${DELETED} timestamptz`);
    for (const g of guests) lines.push(...g.columns.filter(c => !c.hostKey).map(c => colDDL(t.name, { ...c, nullable: true })), `${g.hosted!.version} bigint NOT NULL DEFAULT 0`);
    if (AUDIT) lines.push(...AUDIT_COLS);
  } else if (t.role === 'part') {
    // часть агрегата: своя строка, на неё ссылается корень
    lines.push(IDENTITY(t.name));
    for (const c of t.columns) lines.push(colDDL(t.name, c));
    if (AUDIT) lines.push(...AUDIT_COLS);
  } else if (t.role === 'member') {
    // член агрегата: своя строка (на неё ссылаются роли), пара «агрегат + кто» не повторяется
    const root = rootOf(rel, t), who = t.columns[0].name;
    lines.push(IDENTITY(t.name), `${t.parentColumn} ${refSqlType(root)} NOT NULL REFERENCES ${root.name}(${pkColumn(root)}) ON DELETE CASCADE`);
    for (const c of t.columns) lines.push(colDDL(t.name, c));
    if (AUDIT) lines.push(...AUDIT_COLS);
    lines.push(`CONSTRAINT ${uniqueName(t.name, [t.parentColumn!, who])} UNIQUE (${t.parentColumn}, ${qid(who)})`);
  } else if (t.role === 'memberRole') {
    // роли члена: роль у члена — один раз; pos — порядок в списке (storage...members.roles.pos)
    const member = rel.tables.find(x => x.role === 'member' && x.aggregate === t.aggregate)!;
    lines.push(`${t.parentColumn} bigint NOT NULL REFERENCES ${member.name}(id) ON DELETE CASCADE`);
    for (const c of t.columns) lines.push(colDDL(t.name, c));
    if (member.members?.pos) lines.push('pos integer NOT NULL');
    if (AUDIT) lines.push(...AUDIT_COLS);
    lines.push(`${pkName(t.name) === `${t.name}_pkey` ? '' : `CONSTRAINT ${pkName(t.name)} `}PRIMARY KEY (${t.parentColumn}, ${qid(t.columns[0].name)})`);
  } else {
    const root = rootOf(rel, t);
    lines.push(`${t.parentColumn} ${refSqlType(root)} NOT NULL REFERENCES ${root.name}(${pkColumn(root)}) ON DELETE CASCADE`, `pos integer NOT NULL`);
    for (const c of t.columns) lines.push(colDDL(t.name, c));
    if (AUDIT) lines.push(...AUDIT_COLS);
    lines.push(`${pkName(t.name) === `${t.name}_pkey` ? '' : `CONSTRAINT ${pkName(t.name)} `}PRIMARY KEY (${t.parentColumn}, pos)`);
  }
  const guestComments = guests.flatMap(g => commentsSQL(g));
  return `CREATE TABLE ${t.name} (\n${lines.map(l => '  ' + l).join(',\n')}\n);` + [...commentsSQL(t), ...(t.comment ? guestComments : [])].map(c => '\n' + c).join('') + (t.role === 'root' && keyOf(t).surrogate && rel.serverLogic !== 'none' ? '\n' + keyFn(t) : '');
}

// COMMENT ON TABLE / COLUMN (storage.comments): тексты — из @label и описаний модели, служебные колонки — стандартные
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
export const commentOnTable = (t: string, text: string) => `COMMENT ON TABLE ${t} IS ${lit(text)};`;
export const commentOnColumn = (t: string, c: string, text: string) => `COMMENT ON COLUMN ${t}.${qid(c)} IS ${lit(text)};`;
export function serviceComments(t: Table): [string, string][] {
  if (!t.comment) return [];
  return [...(t.role === 'root' ? [[VERSION, 'номер изменения строки (оптимистичная блокировка)'], ...(t.softDelete ? [[DELETED, 'когда запись удалена; пусто — не удалена']] : [])]
    : t.role === 'part' ? [['id', 'номер строки части']]
    : t.role === 'member' ? [['id', 'номер члена'], [t.parentColumn!, 'агрегат, членом которого является']]
    : t.role === 'memberRole' ? [[t.parentColumn!, 'член']]
    : [[t.parentColumn!, 'агрегат, которому принадлежит строка списка'], ['pos', 'порядок в списке']]),
    ...(AUDIT ? [['created_at', 'когда строка создана'], ['updated_at', 'когда строка изменена']] : [])] as [string, string][];
}
export function commentsSQL(t: Table): string[] {
  // гость (hostedIn): своей таблицы нет — только комментарии его колонок в таблице хозяина
  if (t.hosted) return t.columns.filter(c => c.comment && !c.hostKey).map(c => commentOnColumn(t.name, c.name, c.comment!));
  if (!t.comment) return [];
  return [commentOnTable(t.name, t.comment), ...t.columns.filter(c => c.comment).map(c => commentOnColumn(t.name, c.name, c.comment!)),
    ...serviceComments(t).map(([c, text]) => commentOnColumn(t.name, c, text))];
}

export const createIndex = (t: string, cols: string[]) => `CREATE INDEX ${indexName(t, cols)} ON ${t} (${cols.map(qid).join(', ')});`;
export const addFK = (t: string, c: Column) =>
  `ALTER TABLE ${t} ADD CONSTRAINT ${fkName(t, c.name)} FOREIGN KEY (${qid(c.name)}) REFERENCES ${c.references}(${c.referencesColumn ?? 'id'})${ON_DELETE} DEFERRABLE INITIALLY DEFERRED;`;

// Сессии входа через сервис (api.auth.<схема>.login, pgrt.Sessions): ключ — хеш id из cookie, данные — токены провайдера.
export const AUTH_SESSIONS = `CREATE TABLE auth_session (\n  key text PRIMARY KEY,\n  data jsonb NOT NULL,\n  until timestamptz NOT NULL\n);\n` +
  `CREATE INDEX auth_session_until_idx ON auth_session (until);`;
export const OUTBOX = `CREATE TABLE outbox (\n` +
  `  id bigserial PRIMARY KEY,\n` +
  `  name text NOT NULL,\n` +
  `  aggregate text NOT NULL,\n` +
  `  aggregate_id text NOT NULL,\n` +
  `  data jsonb NOT NULL,\n` +
  `  created_at timestamptz NOT NULL DEFAULT now()\n` +
  `);`;

// Уведомления (@notify): id — постоянный номер, seq — курсор (растёт при записи и при снятии).
export const NOTIFICATIONS = `CREATE TABLE notifications (\n` +
  `  id bigserial PRIMARY KEY,\n` +
  `  seq bigserial NOT NULL,\n` +
  `  recipient text NOT NULL,\n` +
  `  event text NOT NULL,\n` +
  `  text text NOT NULL,\n` +
  `  link text NOT NULL,\n` +
  `  key text NOT NULL,\n` +
  `  withdrawn boolean NOT NULL DEFAULT false,\n` +
  `  created_at timestamptz NOT NULL DEFAULT now()\n` +
  `);\n` +
  `CREATE INDEX notifications_recipient_seq_idx ON notifications (recipient, seq);\nCREATE INDEX notifications_key_idx ON notifications (key);`;

// класс уведомления (@notify class): колонка добавляется, когда правило с классом появилось (та же команда — в схеме и в миграции)
export const NOTIFICATION_CLASS = `ALTER TABLE notifications ADD COLUMN class text NOT NULL DEFAULT '';`;
export const notificationsDDL = () => NOTIFICATIONS.replaceAll('notifications', NOTES);
export const notificationClassDDL = () => NOTIFICATION_CLASS.replaceAll('notifications', NOTES);

// Журнал действий (profile: journal): записи не меняются и не удаляются.
// ключ запроса (specrt.WithRequestKey): квитанция запроса ↔ запись журнала; без ключа — NULL
export const JOURNAL_REQUEST_KEY_INDEX = 'CREATE INDEX journal_request_key_idx ON journal (request_key);';
// повтор запроса: успешная команда с этим ключом — одна (итог повтора — из её записи, L-60)
// хронология объекта (JournalOf): записи, где объект создан командой, — по created (jsonb, содержит ссылку)
export const JOURNAL_CREATED_INDEX = 'CREATE INDEX journal_created_idx ON journal USING gin (created jsonb_path_ops);';
// ссылки агрегата команды (@ref, @refs): хронология родителя находит действия над дочерними объектами
export const JOURNAL_REFS_COLUMN = "ALTER TABLE journal ADD COLUMN refs jsonb NOT NULL DEFAULT '[]';";
export const JOURNAL_REFS_INDEX = 'CREATE INDEX journal_refs_idx ON journal USING gin (refs jsonb_path_ops);';
export const JOURNAL_REQUEST_KEY_OK = "CREATE UNIQUE INDEX journal_request_key_ok ON journal (request_key) WHERE outcome = 'ok';";
export const JOURNAL = `CREATE TABLE journal (\n  id bigserial PRIMARY KEY,\n  at timestamptz NOT NULL DEFAULT now(),\n  actor_id text NOT NULL,\n  actor_role text NOT NULL,\n` +
  `  command text NOT NULL,\n  aggregate text NOT NULL,\n  aggregate_id text NOT NULL,\n  outcome text NOT NULL,\n  changes jsonb NOT NULL,\n  events jsonb NOT NULL,\n  created jsonb NOT NULL,\n  request_key text,\n  refs jsonb NOT NULL DEFAULT '[]'\n);\n` +
  `CREATE INDEX journal_aggregate_aggregate_id_idx ON journal (aggregate, aggregate_id);\nCREATE INDEX journal_actor_id_idx ON journal (actor_id);\n` +
  `${JOURNAL_REQUEST_KEY_INDEX}\n${JOURNAL_REQUEST_KEY_OK}\n${JOURNAL_CREATED_INDEX}\n${JOURNAL_REFS_INDEX}`;
// отпечаток данных запроса (api.idempotency): тот же ключ с другими данными — отказ
export const JOURNAL_PRINT_COLUMN = 'ALTER TABLE journal ADD COLUMN request_print text;';
export const JOURNAL_PRINT_OFF = 'ALTER TABLE journal DROP COLUMN request_print;';
// неизменяемость журнала триггерами (по умолчанию); с serverLogic: none — правами (grantsSQL)
export const JOURNAL_GUARD = `CREATE OR REPLACE FUNCTION specscript_journal_immutable() RETURNS trigger LANGUAGE plpgsql AS $$\n` +
  `BEGIN\n  RAISE EXCEPTION 'журнал действий не меняется и не удаляется' USING ERRCODE = 'restrict_violation';\nEND\n$$;\n` +
  `CREATE TRIGGER specscript_journal_rows BEFORE UPDATE OR DELETE ON journal FOR EACH ROW EXECUTE FUNCTION specscript_journal_immutable();\n` +
  `CREATE TRIGGER specscript_journal_truncate BEFORE TRUNCATE ON journal FOR EACH STATEMENT EXECUTE FUNCTION specscript_journal_immutable();`;
export const JOURNAL_GUARD_OFF = 'DROP TRIGGER IF EXISTS specscript_journal_rows ON journal;\nDROP TRIGGER IF EXISTS specscript_journal_truncate ON journal;\nDROP FUNCTION IF EXISTS specscript_journal_immutable();';
export const journalDDL = (rel: Rel) => (rel.journalPrint ? JOURNAL.replace('\n  request_key text,', '$&\n  request_print text,') : JOURNAL) + (rel.serverLogic === 'none' ? '' : '\n' + JOURNAL_GUARD);

// @noDelete: строки таблицы агрегата не удаляются — ни DELETE, ни TRUNCATE (имена триггеров не зависят от имени таблицы)
export const NO_DELETE_FN = `CREATE OR REPLACE FUNCTION specscript_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$\n` +
  `BEGIN\n  RAISE EXCEPTION 'записи таблицы % не удаляются (@noDelete)', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';\nEND\n$$;`;
export const noDeleteOn = (t: string) =>
  `CREATE TRIGGER specscript_no_delete BEFORE DELETE ON ${t} FOR EACH ROW EXECUTE FUNCTION specscript_no_delete();\n` +
  `CREATE TRIGGER specscript_no_truncate BEFORE TRUNCATE ON ${t} FOR EACH STATEMENT EXECUTE FUNCTION specscript_no_delete();`;
export const noDeleteOff = (t: string) => `DROP TRIGGER specscript_no_delete ON ${t};\nDROP TRIGGER specscript_no_truncate ON ${t};`;

// дополнения на чистом SQL (storage/*.sql) — после всех таблиц модели, по порядку имён файлов
export const extraFile = (f: string, text: string) => `-- ${sqlDirOf()}/${f}\n${text}\n`;
const extraSQL = (rel: Rel) => Object.entries(rel.sql ?? {}).map(([f, text]) => extraFile(f, text) + '\n').join('');

// Полная схема: таблицы, индексы, затем внешние ключи (отложенные: агрегаты в транзакции сохраняются в любом порядке).
export function schemaSQL(rel: Rel): string {
  useRel(rel);
  let sql = '';
  const fks: string[] = [];
  // гости — после хозяев: их индексы и ограничения — на таблице хозяина
  for (const t of [...rel.tables.filter(x => !x.hosted), ...rel.tables.filter(x => x.hosted)]) {
    const ct = createTable(rel, t);
    if (ct) sql += ct + '\n';
    for (const ix of t.indexes) sql += createIndex(t.name, ix) + '\n';
    if (t.role === 'root' && keyOf(t).surrogate) sql += createUnique(t.name, [keyOf(t).column]) + '\n';
    for (const u of t.unique ?? []) sql += createUnique(t.name, u.columns, t.softDelete ? LIVE : undefined) + '\n';
    for (const x of t.extras ?? []) sql += x.create + '\n';
    for (const c of t.columns) if (c.references) fks.push(addFK(t.name, c));
    sql += '\n';
  }
  sql += `-- внешние ключи — после всех таблиц; отложенные: агрегаты в транзакции сохраняются в любом порядке\n${fks.join('\n')}\n\n`;
  const nd = [...new Set(rel.tables.filter(t => t.noDelete).map(t => t.name))];   // гость @noDelete — таблица хозяина
  if (nd.length && rel.serverLogic !== 'none') sql += `-- @noDelete: записи не удаляются\n${NO_DELETE_FN}\n${nd.map(noDeleteOn).join('\n')}\n\n`;
  if (rel.journal) sql += journalDDL(rel) + '\n\n';
  sql += extraSQL(rel);
  sql += OUTBOX + '\n' + (rel.notifications ? '\n' + notificationsDDL() + '\n' + (rel.notificationClass ? notificationClassDDL() + '\n' : '') : '');
  if (rel.authSessions) sql += '\n' + AUTH_SESSIONS + '\n';
  return sql;   // права рабочей учётной записи — не в схеме и не в миграциях: их выдаёт администратор (grantsSQL)
}

// Права рабочей учётной записи сервиса: читает, добавляет и меняет всё; удаляет — кроме таблиц @noDelete;
// журнал — только читает и дополняет. TRUNCATE не выдаётся. С serverLogic: none это и есть защита (вместо триггеров).
// Роль на каждом стенде своя, поэтому ни роли, ни прав в миграциях нет: администратор выполняет этот скрипт со своей ролью
// (role — как она стоит в тексте: :"app_role" для psql, имя в кавычках для Go; roleLit — она же строкой SQL для format).
// Повторяемо: GRANT/REVOKE можно выполнять снова.
export function grantsSQL(rel: Rel, role: string, schemaGrant: (what: string) => string): string {
  const r = role, all = [...new Set([...rel.tables.map(t => t.name), 'outbox', ...(rel.notifications ? [NOTES] : []), ...(rel.authSessions ? ['auth_session'] : [])])];
  // гость @noDelete (hostedIn) — строку хозяина тоже не удалить: удаление унесло бы гостя
  const nd = [...new Set(rel.tables.filter(t => t.noDelete).map(t => t.name))];
  const del = all.filter(n => !nd.includes(n));
  return `-- права рабочей учётной записи: удаление — кроме @noDelete${rel.journal ? ', журнал — только чтение и добавление' : ''}\n` +
    // схема — текущая (search_path): рабочая, тестовая — имя схемы сюда не вшивается
    schemaGrant('USAGE ON SCHEMA %I') + '\n' +
    `GRANT SELECT, INSERT, UPDATE ON ${all.join(', ')} TO ${r};\n` +
    (del.length ? `GRANT DELETE ON ${del.join(', ')} TO ${r};\n` : '') +
    (nd.length ? `REVOKE DELETE, TRUNCATE ON ${nd.join(', ')} FROM ${r};\n` : '') +
    (rel.journal ? `GRANT SELECT, INSERT ON journal TO ${r};\nREVOKE UPDATE, DELETE, TRUNCATE ON journal FROM ${r};\n` : '') +
    schemaGrant('USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I');
}
