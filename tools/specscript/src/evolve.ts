// Эволюция: разница между снимком (migrations/snapshot.json — состояние после последней миграции) и текущей моделью.
//   схема: реляционная модель -> SQL миграции (только вперёд);
//   API:   OpenAPI -> совместимые и несовместимые изменения.
// Решения, которых нет в разнице (переименование, значение для существующих строк, удаление, замена значений enum,
// смена типа, несовместимое изменение API), — в migrations/next.yaml. Без решения — ошибка с подсказкой, что написать.
//
//   specscript evolve                — план: SQL, изменения API, чего не хватает
//   specscript evolve --write <имя>  — записать migrations/NNNN_<имя>.sql и новый снимок; next.yaml уходит в миграцию
//   specscript evolve --check        — для verify: модель совпадает со снимком
//   specscript evolve --impl <имя>   — миграция таблиц impl/ (пишется руками): тот же номер подряд, снимок модели не меняется

import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { parseYamlExact } from './exact.ts';
import { loadProfile, migrationsOf, sqlDirOf, upgradeRel, keyOf, pkColumn, type Column, type Rel, type Table, goPath } from './rel.ts';
import { numberSeq, GENERATION, freshVersions, JOURNAL_PRINT_COLUMN, JOURNAL_PRINT_OFF, JOURNAL_REQUEST_KEY_INDEX, JOURNAL_REQUEST_KEY_OK, JOURNAL_CREATED_INDEX, JOURNAL_REFS_COLUMN, JOURNAL_REFS_INDEX, JOURNAL_GUARD, JOURNAL_GUARD_OFF, journalDDL, keyFnOff, keyFnSQL, addFK, DELETED, deletedDDL, LIVE, checkExpr, qid, checkName, createIndex, createTable, createUnique, fkName, indexName, sqlType, schemaSQL, uniqueName, NOTIFICATIONS, NOTIFICATION_CLASS, JOURNAL, AUTH_SESSIONS, AUDIT_COLS, commentsSQL, useRel, pkName, extraFile, NO_DELETE_FN, noDeleteOn, noDeleteOff, notificationsDDL, notificationClassDDL, notesTable, notesObjects, sqlName } from './ddl.ts';
import { shortInputErrors } from './diagnostics.ts';
import { localEvents } from './events-contract.ts';
import { RERUN_MARK, colExists, doIf, formatSQL, goose, groupByTable, rerunnable, splitSQL, tableExists } from './migration-sql.ts';

export type Decisions = {
  rename?: Record<string, string>;                    // "Агрегат": "Новое" | "Агрегат.поле[.поле]": "новоеИмя"
  backfill?: Record<string, string>;                  // ключ колонки: SQL-выражение для существующих строк
  enum?: Record<string, Record<string, string>>;      // ключ колонки: { старое значение: новое }
  convert?: Record<string, string>;                   // ключ колонки: выражение USING
  drop?: string[];                                    // ключи колонок и таблиц, которые можно удалить (данные теряются)
  unique?: string[];                                  // ключи колонок: новый @unique на таблице с данными — повторов нет (или убраны в sql)
  sql?: string[];                                     // свои операторы: после добавления колонок, до проверок и удалений
  recreate?: boolean;                                 // данных нет: удалить таблицы прежней схемы и создать заново (смена схемы БД, шаблонов имён)
  allowDelete?: string[];                             // агрегаты, у которых снят @noDelete: записи снова можно удалять
  api?: { breaking?: string[] };                      // подтверждённые несовместимые изменения API (ключи из отчёта)
};
export type Plan = { sql: string[]; problems: string[]; api: { breaking: string[]; compatible: string[] }; notes?: string[] };

// ---------- ключи: доменные имена, не SQL ----------
export const tableKey = (t: Table) => (t.role === 'root' ? t.aggregate : `${t.aggregate}.${t.field}`);
export const colKey = (c: Column) => (c.default !== undefined || !c.path.length ? c.name : c.path.join('.'));

// Переименования из решений: старая модель получает новые доменные имена, SQL-имена остаются старыми.
function renamed(rel: Rel, rename: Record<string, string>): Rel {
  const r: Rel = structuredClone(rel);
  for (const [from, to] of Object.entries(rename)) {
    const [agg, ...path] = from.split('.');
    for (const t of r.tables) {
      if (t.aggregate !== agg || !path.length) continue;
      if (t.role === 'list' && t.field === path[0]) {
        if (path.length === 1) t.field = to;
        else for (const c of t.columns) if (c.path[path.length - 2] !== undefined && path.slice(1).every((p, i) => c.path[i] === p)) c.path[path.length - 2] = to;
      } else if (t.role === 'root') {
        for (const c of t.columns) if (path.every((p, i) => c.path[i] === p)) c.path[path.length - 1] = to;
      }
    }
  }
  for (const [from, to] of Object.entries(rename)) if (!from.includes('.')) for (const t of r.tables) if (t.aggregate === from) t.aggregate = to;
  return r;
}

// Ограничения и индексы как множество «имя -> определение»: разница — что снять и что добавить.
type Named = Map<string, { table: string; def: string }>;
function constraints(rel: Rel): { checks: Named; fks: Named; indexes: Named; uniques: Named } {
  const checks: Named = new Map(), fks: Named = new Map(), indexes: Named = new Map(), uniques: Named = new Map();
  for (const t of rel.tables) {
    for (const c of t.columns) {
      if (c.check) checks.set(checkName(t.name, c.name), { table: t.name, def: checkExpr(c) });
      if (c.references) fks.set(fkName(t.name, c.name), { table: t.name, def: `${c.name}->${c.references}${rel.onDelete ?? ''}` });
    }
    for (const ix of t.indexes) indexes.set(indexName(t.name, ix), { table: t.name, def: ix.join(',') });
    for (const u of t.unique ?? []) uniques.set(uniqueName(t.name, u.columns), { table: t.name, def: u.columns.join(',') + (t.softDelete ? ` WHERE ${LIVE}` : '') });
    if (t.role === 'root' && keyOf(t).surrogate) uniques.set(uniqueName(t.name, [keyOf(t).column]), { table: t.name, def: keyOf(t).column });
  }
  return { checks, fks, indexes, uniques };
}

// ---------- дополнения storage/*.sql: сравнение файла с прежним текстом по операторам ----------
// Нормализация оператора: пробелы в конце строк и пустые строки не в счёт.
const sqlNorm = (s: string) => s.split('\n').map(l => l.trimEnd()).filter(l => l.trim()).join('\n');
const sqlHead = (s: string) => { const l = s.split('\n').map(x => x.trim()).find(x => x && !x.startsWith('--')) ?? s.trim(); return l.length > 60 ? l.slice(0, 57) + '…' : l; };
// Объект оператора: изменённый оператор отличается от прежнего текстом, но трогает тот же объект.
function sqlId(sql: string): string {
  const s = sql.replace(/\s+/g, ' ').trim();
  let m: RegExpExecArray | null;
  if ((m = /^CREATE (?:OR REPLACE )?TABLE (?:IF NOT EXISTS )?("[^"]+"|[\w.]+)/i.exec(s))) return `table ${m[1]}`;
  if ((m = /^CREATE (?:UNIQUE )?INDEX (?:IF NOT EXISTS )?("[^"]+"|[\w.]+)/i.exec(s))) return `index ${m[1]}`;
  if ((m = /^COMMENT ON (?:TABLE|COLUMN|INDEX|CONSTRAINT|SEQUENCE|FUNCTION|TRIGGER|VIEW|SCHEMA|TYPE) ("[^"]+"|[\w."]+)/i.exec(s))) return `comment ${m[1].replace(/"/g, '')}`;
  if ((m = /^ALTER TABLE (?:IF EXISTS )?(?:ONLY )?("[^"]+"|[\w.]+)/i.exec(s))) return `alter ${m[1]}`;
  if ((m = /^CREATE (?:OR REPLACE )?(?:FUNCTION|TRIGGER|SEQUENCE|SCHEMA|TYPE|VIEW) (?:IF NOT EXISTS )?("[^"]+"|[\w.]+)/i.exec(s))) return `create ${m[1]}`;
  if ((m = /^(?:INSERT INTO|UPDATE|DELETE FROM) ("[^"]+"|[\w.]+)/i.exec(s))) return `data ${m[1]}`;
  if ((m = /^DROP (?:TABLE|INDEX|FUNCTION|TRIGGER|VIEW|SEQUENCE|SCHEMA|TYPE|CONSTRAINT) (?:IF EXISTS )?("[^"]+"|[\w.]+)/i.exec(s))) return `drop ${m[1]}`;
  return s;   // не опознали — сравниваем целиком
}
type SqlStmt = { text: string; norm: string; id: string };
function sqlStatements(text: string): SqlStmt[] {
  return splitSQL(text).stmts.map(st => ({ text: (st.lead.replace(/^(?:[ \t]*\n)+/, '') + st.sql).trimEnd(), norm: sqlNorm(st.sql), id: sqlId(st.sql) }));
}
// Изменившийся файл: в миграцию — новые и изменённые операторы; убранные и переставленные — не переносим, сообщаем.
// Неизменённые сопоставляются по тексту, изменённые — по объекту оператора (тот же объект, другой текст).
export function sqlFileDiff(prev: string, next: string): { stmts: string[]; removed: string[]; reordered?: string; fallback?: string } {
  const olds = sqlStatements(prev), news = sqlStatements(next);
  if (!news.length && next.trim()) return { stmts: [], removed: [], fallback: 'сравнение по операторам не удалось' };
  const used = new Array(olds.length).fill(false), same = news.map(() => false), kept: [number, number][] = [];
  const byNorm = new Map<string, number[]>();
  olds.forEach((o, i) => byNorm.set(o.norm, [...(byNorm.get(o.norm) ?? []), i]));
  news.forEach((n, j) => {
    const q = byNorm.get(n.norm);
    if (!q?.length) return;
    const i = q.shift()!;
    used[i] = true; same[j] = true; kept.push([i, j]);
  });
  // изменённый оператор — тот же объект: его прежний текст не считать убранным
  news.forEach((n, j) => {
    if (same[j]) return;
    const i = olds.findIndex((o, k) => !used[k] && o.id === n.id);
    if (i >= 0) used[i] = true;
  });
  // перестановка неизменённых операторов: порядок может быть значим — не переносим молча
  let reordered: string | undefined;
  for (let k = 1; k < kept.length && !reordered; k++) if (kept[k][0] < kept[k - 1][0]) reordered = news[kept[k][1]].text;
  return { stmts: news.filter((_, j) => !same[j]).map(n => n.text), removed: olds.filter((_, i) => !used[i]).map(o => o.text), ...(reordered ? { reordered } : {}) };
}

export function planSchema(old0: Rel, cur0: Rel, d: Decisions): { sql: string[]; problems: string[] } {
  const old = upgradeRel(old0), cur = upgradeRel(cur0);   // снимок прежних версий — к нынешнему описанию ключа
  // хозяин гостя (storage.tables.<А>.hostedIn): в его таблице — колонки гостя
  const hostOf = (r: Rel, g: Table) => r.tables.find(x => x.role === 'root' && x.aggregate === g.hosted!.host)!;
  const problems: string[] = [];
  const used = new Set<string>();   // решения, которые пригодились: лишние — ошибка (опечатка в ключе)
  const want = (kind: keyof Decisions, key: string) => {
    const v = (d[kind] as any)?.[key];
    if (v !== undefined) used.add(`${kind}:${key}`);
    return v;
  };
  const allowDrop = (key: string) => (d.drop ?? []).includes(key) && (used.add(`drop:${key}`), true);
  for (const k of Object.keys(d.rename ?? {})) used.add(`rename:${k}`);

  // данных нет (решение recreate: true): прежние таблицы удаляются, схема создаётся заново — для перехода, который не выразить ALTER
  if (d.recreate) {
    useRel(old);
    const drop = [...old.tables.filter(t => t.role !== 'root'), ...old.tables.filter(t => t.role === 'root')].map(t => t.name);
    const service = ['outbox', ...(old.notifications ? [old.notificationsTable ?? 'notifications'] : []), ...(old.journal ? ['journal'] : []), ...(old.authSessions ? ['auth_session'] : [])];
    return { sql: [`DROP TABLE IF EXISTS ${[...drop, ...service].join(', ')} CASCADE;`, schemaSQL(cur)], problems: [] };
  }
  // шаблоны имён и схема БД: ALTER их не меняет
  const same = (a: any, b: any) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
  // naming.uniqueIndex — только у частичной уникальности (@uniqueBy с условием): она пересоздаётся под новым именем сама
  const noUI = (n: any) => { const { uniqueIndex: _, ...rest } = n ?? {}; return rest; };
  if (!same(noUI(old.naming), noUI(cur.naming))) problems.push('шаблоны имён (profile: storage.naming) изменились: ограничения и индексы переименовать нечем — данных нет → recreate: true');
  // ключ отдельного агрегата сменил вид (@key): меняются его первичный ключ и все ссылки на него
  // все агрегаты со сменой ключа — одним вопросом (ссылки на них меняют тип вместе с ключом)
  const keyChanges = cur.tables.filter(x => x.role === 'root').flatMap(t => {
    const ot = old.tables.find(x => x.role === 'root' && x.aggregate === t.aggregate);
    // гость (hostedIn) меняет колонку id, но не сам ключ: id переносятся как есть (hostedIn / hostedOut ниже)
    if (!ot || !!ot.hosted !== !!t.hosted || JSON.stringify(keyOf(ot)) === JSON.stringify(keyOf(t))) return [];
    const show = (k: ReturnType<typeof keyOf>) => `${k.sql}${k.surrogate ? ' + суррогат' : ''}`;
    const refs = cur.tables.flatMap(x => x.columns.filter(c => c.references === t.name).map(c => `${x.name}.${c.name}`));
    return [`${t.aggregate} (${show(keyOf(ot))} → ${show(keyOf(t))}${refs.length ? `; ссылки: ${refs.join(', ')}` : ''})`];
  });
  if (keyChanges.length && (old.keys ?? '') === (cur.keys ?? ''))
    return { sql: [], problems: [`ключ изменился: ${keyChanges.join('; ')} — первичные ключи и ссылки пересоздаются. Данных нет → recreate: true; данные есть — перенос вручную`] };
  // тип ключей: меняются все первичные и внешние ключи — по колонкам не спрашиваем
  if ((old.keys ?? '') !== (cur.keys ?? '')) return { sql: [], problems: [`тип ключей (profile: storage.keys) изменился${keyChanges.length ? `, и ключ агрегатов: ${keyChanges.join('; ')}` : ''}: первичные и внешние ключи пересоздаются. Данных нет → recreate: true; данные есть — перенос вручную`] };
  if ((old.schema ?? '') !== (cur.schema ?? '')) problems.push(`схема БД (profile: storage.schema) изменилась: ${old.schema ?? 'public'} → ${cur.schema ?? 'public'} — таблицы остаются в прежней; данных нет → recreate: true`);
  useRel(cur);
  const o = renamed(old, d.rename ?? {});
  // агрегат назван иначе, а таблица та же (несколько справочников стали одним общим) — это он же: таблица остаётся
  for (const t of o.tables.filter(t => t.role === 'root')) {
    if (cur.tables.some(c => c.role === 'root' && c.aggregate === t.aggregate)) continue;
    const now = cur.tables.find(c => c.role === 'root' && c.name === t.name && !o.tables.some(x => x.role === 'root' && x.aggregate === c.aggregate));
    if (now) { const was = t.aggregate; for (const x of o.tables) if (x.aggregate === was) x.aggregate = now.aggregate; }
  }
  const oldBy = new Map(o.tables.map(t => [tableKey(t), t]));
  const curBy = new Map(cur.tables.map(t => [tableKey(t), t]));
  const skipped = new Set<string>();   // колонки, которые не добавлены из-за нерешённого вопроса
  const B = { drop: [] as string[], rename: [] as string[], create: [] as string[], add: [] as string[], data: [] as string[],
    alter: [] as string[], uniques: [] as string[], add2: [] as string[], removeCols: [] as string[], removeTables: [] as string[] };
  // служебная таблица уведомлений: появились @notify — создать; исчезли — удалить (только по решению: в ней данные)
  // журнал действий: включили — таблица с запретом правки; выключили — только по решению (в нём история)
  if (cur.journal && !old.journal) B.create.push(journalDDL(cur));
  // ключ запроса в журнале (0.7.3): у прежнего журнала колонки нет
  // тонкая база (storage.serverLogic: none): функции ключей и триггеры генератора уходят; обратно — возвращаются
  const roots = (r: Rel) => r.tables.filter(t => t.role === 'root' && keyOf(t).surrogate);
  if (cur.serverLogic === 'none' && old.serverLogic !== 'none') {
    for (const t of roots(old)) B.drop.push(keyFnOff(t));
    for (const t of old.tables.filter(t => t.noDelete)) B.drop.push(`DROP TRIGGER IF EXISTS specscript_no_delete ON ${t.name};\nDROP TRIGGER IF EXISTS specscript_no_truncate ON ${t.name};`);
    if (old.tables.some(t => t.noDelete)) B.removeCols.push('DROP FUNCTION IF EXISTS specscript_no_delete();');
    if (old.journal) B.drop.push(JOURNAL_GUARD_OFF);
  }
  if (cur.serverLogic !== 'none' && old.serverLogic === 'none') {
    for (const t of roots(cur).filter(t => old.tables.some(o => o.name === t.name))) B.add2.push(keyFnSQL(t));
    const nd = cur.tables.filter(t => t.noDelete && old.tables.some(o => o.name === t.name));
    if (nd.length) B.add2.push(NO_DELETE_FN, ...nd.map(t => noDeleteOn(t.name)));
    if (cur.journal && old.journal) B.add2.push(JOURNAL_GUARD);
  }
  // права рабочей учётной записи — не в миграциях: роль на каждом стенде своя, права выдаёт администратор (pg/zz_grants.sql)
  // повтор запроса (0.7.8): успешная команда с ключом — одна; повторы ключа в данных остановят миграцию — их разбирают вручную
  if (cur.journal && old.journal && !old.journalReplay) B.add2.push(JOURNAL_REQUEST_KEY_OK);
  if (cur.journal && old.journal && !old.journalCreated) B.add2.push(JOURNAL_CREATED_INDEX);   // хронология объекта (0.18.3)
  if (cur.journal && old.journal && !old.journalRefs) { B.add.push(JOURNAL_REFS_COLUMN); B.add2.push(JOURNAL_REFS_INDEX); }   // ссылки агрегата (0.18.4)
  if (cur.journal && old.journal && !old.journalRequestKey) { B.add.push('ALTER TABLE journal ADD COLUMN request_key text;'); B.add2.push(JOURNAL_REQUEST_KEY_INDEX); }
  // отпечаток запроса (api.idempotency, 1.103): включили — колонка; выключили — сравнивать нечего, сами записи остаются
  if (cur.journal && old.journal && cur.journalPrint && !old.journalPrint) B.add.push(JOURNAL_PRINT_COLUMN);
  if (cur.journal && old.journal && !cur.journalPrint && old.journalPrint) B.removeCols.push(JOURNAL_PRINT_OFF);
  if (old.journal && !cur.journal) {
    if (allowDrop('journal')) B.removeTables.push('DROP TABLE journal;\nDROP FUNCTION IF EXISTS specscript_journal_immutable();');
    else problems.push('журнал действий выключен (profile: journal): таблица journal с историей будет удалена → drop: [journal]');
  }
  // сессии входа через сервис: появился login — таблица; исчез — удаляется (сессии не данные: все войдут заново)
  if (cur.authSessions && !old.authSessions) B.create.push(AUTH_SESSIONS);
  if (old.authSessions && !cur.authSessions) B.removeTables.push('DROP TABLE auth_session;');
  if (cur.notifications && !old.notifications) B.create.push(notificationsDDL());
  // naming.tables сменился: таблица уведомлений переименовывается вместе с ключом, индексами и последовательностями
  const oldNT = old.notificationsTable ?? 'notifications';
  if (cur.notifications && old.notifications && oldNT !== notesTable()) {
    const a = notesObjects(oldNT), b = notesObjects(notesTable());
    B.create.push([`ALTER TABLE ${oldNT} RENAME TO ${notesTable()};`, `ALTER TABLE ${notesTable()} RENAME CONSTRAINT ${a.pk} TO ${b.pk};`,
      ...a.indexes.map((x, i) => `ALTER INDEX ${x} RENAME TO ${b.indexes[i]};`), ...a.sequences.map((x, i) => `ALTER SEQUENCE ${x} RENAME TO ${b.sequences[i]};`)].join('\n'));
  }
  if (cur.notificationClass && !old.notificationClass) B.add.push(notificationClassDDL());
  if (old.notificationClass && !cur.notificationClass && cur.notifications) {
    if (allowDrop('notifications.class')) B.removeCols.push(`ALTER TABLE ${notesTable()} DROP COLUMN class;`);
    else problems.push('в правилах @notify больше нет class: колонка notifications.class с данными будет удалена → drop: [notifications.class]');
  }
  if (old.notifications && !cur.notifications) {
    if (allowDrop('notifications')) B.removeTables.push(`DROP TABLE ${old.notificationsTable ?? 'notifications'};`);
    else problems.push('в модели больше нет уведомлений (@notify): таблица notifications с данными будет удалена → drop: [notifications]');
  }

  // колонка версии переименована; служебные колонки created_at / updated_at включены или выключены
  const ov = old.versionColumn ?? 'version', nv = cur.versionColumn ?? 'version';
  for (const t of cur.tables) {
    const ot = oldBy.get(tableKey(t));
    if (!ot) continue;
    if (ov !== nv && t.role === 'root') B.rename.push(`ALTER TABLE ${ot.name} RENAME COLUMN ${ov} TO ${nv};`);
    if (t.softDelete && !ot.softDelete) B.add.push(deletedDDL(t.name));
    if (ot.softDelete && !t.softDelete) {
      if (allowDrop(`${t.aggregate}.${DELETED}`)) B.removeCols.push(`ALTER TABLE ${t.name} DROP COLUMN ${DELETED};`);
      else problems.push(`${t.aggregate}: мягкого удаления (@delete) больше нет — колонка ${t.name}.${DELETED} пропадёт, и удалённые записи снова станут обычными; если они не нужны, уберите их раньше (sql), затем → drop: [${t.aggregate}.${DELETED}]`);
    }
    if (cur.audit && !old.audit && !t.hosted) B.add.push(...AUDIT_COLS.map(c => `ALTER TABLE ${t.name} ADD COLUMN ${c};`));
    if (old.audit && !cur.audit && !t.hosted) {
      if (allowDrop('audit')) B.removeCols.push(`ALTER TABLE ${t.name} DROP COLUMN created_at, DROP COLUMN updated_at;`);
      else problems.push(`служебные колонки выключены (profile: storage.audit): created_at и updated_at таблицы ${t.name} будут удалены → drop: [audit]`);
    }
    // комментарии: текст из модели изменился
    const oc = new Map(commentsSQL({ ...ot, name: t.name }).map(x => [x.split(' IS ')[0], x]));
    for (const x of commentsSQL(t)) if (oc.get(x.split(' IS ')[0]) !== x) B.add2.push(x);
  }

  // дополнения на чистом SQL (storage/*.sql): файл повторяемый (CREATE OR REPLACE, IF NOT EXISTS, DROP … IF EXISTS перед
  // CREATE); новый файл — целиком, изменённый — только новые и изменённые операторы; убранный файл и убранные операторы
  // сами объекты в базе не удаляют — это решение sql (drop)
  for (const [f, text] of Object.entries(cur.sql ?? {})) {
    const prev = old.sql?.[f];
    if (prev === text) continue;
    const sf = `${sqlDirOf()}/${f}`;   // storage.sqlDir
    if (prev === undefined) { B.add2.push(extraFile(f, text).trimEnd()); continue; }
    const diff = sqlFileDiff(prev, text);
    if (diff.fallback) B.add2.push(`-- ${sf}: ${diff.fallback} — включён весь файл\n${extraFile(f, text).trimEnd()}`);
    else if (diff.stmts.length) B.add2.push(extraFile(f, diff.stmts.join('\n\n')).trimEnd());
    // убранный оператор: объект в базе остаётся — убирают своим оператором (sql) и подтверждают потерей (drop)
    if (!allowDrop(sf)) for (const s of diff.removed)
      problems.push(`${sf}: оператор убран — «${sqlHead(s)}»: его объект в базе остаётся; уберите его своим оператором (sql: ["DROP …"]) и подтвердите → drop: [${sf}]`);
    if (diff.reordered)
      problems.push(`${sf}: порядок операторов изменился — «${sqlHead(diff.reordered)}»: перенесите изменение вручную или верните прежний порядок`);
  }
  for (const f of Object.keys(old.sql ?? {})) if (!cur.sql?.[f]) {
    const sf = `${sqlDirOf()}/${f}`;   // storage.sqlDir
    if (allowDrop(sf)) continue;
    problems.push(`${sf} убран: его объекты в базе остаются — удалите их своими операторами (sql: ["DROP …"]) и подтвердите → drop: [${sf}]`);
  }

  // @noDelete: добавлен — триггеры (после создания таблиц); снят — только по решению: защиту данных просто так не убирают
  // Триггер — на физической таблице: гость (hostedIn) @noDelete защищает строку хозяина
  {
    const phys = (r: Rel, t: Table) => tableKey(t.hosted ? hostOf(r, t) : t);
    const nd = (r: Rel) => new Set(r.tables.filter(t => t.noDelete).map(t => phys(r, t)));
    const oldND = nd(o), curND = nd(cur), allowed = new Set<string>();
    for (const t of cur.tables) {
      const ot = oldBy.get(tableKey(t));
      if (!ot?.noDelete || t.noDelete) continue;
      if ((d.allowDelete ?? []).includes(t.aggregate)) { used.add(`allowDelete:${t.aggregate}`); allowed.add(phys(o, ot)); }
      else problems.push(`${t.aggregate}: снят @noDelete — записи таблицы ${t.name} снова можно будет удалять; если так и нужно → allowDelete: [${t.aggregate}]`);
    }
    const curName = (k: string) => cur.tables.find(t => !t.hosted && tableKey(t) === k)?.name;
    // с serverLogic: none защита — правами (ниже)
    if (cur.serverLogic !== 'none') for (const k of curND) if (!oldND.has(k)) B.add2.push(NO_DELETE_FN, noDeleteOn(curName(k)!));
    // защиты на таблице больше нет: снята (с решением) или гость ушёл в свою таблицу
    if (old.serverLogic !== 'none') for (const k of oldND) if (!curND.has(k) && curName(k)) {
      const moved = o.tables.filter(t => t.noDelete && phys(o, t) === k).every(t => cur.tables.some(c => tableKey(c) === tableKey(t) && c.noDelete));
      if (moved || allowed.has(k)) B.drop.push(noDeleteOff(curName(k)!));
    }
  }

  // @uniqueBy, @invariant (database), @indexBy: объект с тем же именем и определением остаётся; иначе — снять старый, создать новый
  {
    const all = (r: Rel) => new Map(r.tables.flatMap(t => (t.extras ?? []).map(x => [x.name, x] as const)));
    const ox = all(o), nx = all(cur);
    // @number поля, перешедшего в часть: последовательность переносится вместе с колонкой — счёт номеров продолжается
    const seqMoves = new Map<string, string>();
    for (const p of cur.tables.filter(t => t.role === 'part' && !oldBy.has(tableKey(t)))) {
      const oroot = oldBy.get(tableKey(cur.tables.find(t => t.role === 'root' && t.aggregate === p.aggregate)!));
      for (const c of oroot ? p.columns : []) {
        const oc = oroot!.columns.find(x => x.path.length && x.path.join('.') === c.path.join('.'));
        const os = oc && numberSeq(oroot!.name, oc.name), ns = numberSeq(p.name, c.name);
        if (os && ox.get(os)?.kind === 'sequence' && nx.get(ns)?.kind === 'sequence') {
          seqMoves.set(os, ns);
          B.data.push(`ALTER SEQUENCE ${os} RENAME TO ${ns};\nALTER SEQUENCE ${ns} OWNED BY ${p.name}.${qid(c.name)};`);
        }
      }
    }
    // таблица или колонка названа иначе: последовательность — та же, под новым именем (созданная заново начала бы счёт сначала)
    for (const t of cur.tables) {
      const ot = oldBy.get(tableKey(t));
      if (!ot || t.hosted || ot.hosted) continue;
      const was = `${ot.name}.${GENERATION}`, now = `${t.name}.${GENERATION}`;   // номер создания — колонка: уходит вместе с таблицей
      if (was !== now && ox.has(was) && nx.has(now)) seqMoves.set(was, now);
      const names = t.columns.flatMap(c => { const oc = ot.columns.find(x => colKey(x) === colKey(c)); return oc ? [[numberSeq(ot.name, oc.name), numberSeq(t.name, c.name)]] : []; });
      for (const [os, ns] of names) if (os !== ns && ox.get(os)?.kind === 'sequence' && nx.get(ns)?.kind === 'sequence') {
        seqMoves.set(os, ns);
        B.rename.push(`ALTER SEQUENCE ${os} RENAME TO ${ns};`);
      }
    }
    const seqNew = new Set(seqMoves.values());
    for (const [n, x] of ox) if (!seqMoves.has(n) && nx.get(n)?.def !== x.def && curBy.has(tableKey(o.tables.find(t => t.extras?.includes(x))!))) B.drop.push(x.drop);
    for (const [n, x] of nx) if (!seqNew.has(n) && ox.get(n)?.def !== x.def) {
      B.add2.push(x.create);
      // строки уже есть: прежние версии (счёт от нуля, время, последовательность 1.115) могли достаться и стёртым — каждая получает новую
      const t = x.kind === 'column' && cur.tables.find(t => t.extras?.includes(x));
      if (t && oldBy.has(tableKey(t))) B.add2.push(freshVersions(t.name));
    }
  }

  // 1. снять ограничения и индексы, которых в новой модели нет или они другие (по старым SQL-именам)
  const oc = constraints(old), nc = constraints(cur);
  // таблица гостя (hostedIn) — это таблица хозяина: по ней переименование не считается
  const renamedTable = (oldName: string) => {
    const t = o.tables.find(x => x.name === oldName && !x.hosted) ?? o.tables.find(x => x.name === oldName)!;
    const n = curBy.get(tableKey(t));
    return n && !n.hosted ? n.name : oldName;
  };
  for (const kind of ['fks', 'checks'] as const)
    for (const [n, v] of oc[kind]) if (nc[kind].get(n)?.def !== v.def || nc[kind].get(n)?.table !== renamedTable(v.table))
      if (curBy.has(tableKey(o.tables.find(x => x.name === v.table)!))) B.drop.push(`ALTER TABLE ${v.table} DROP CONSTRAINT ${n};`);
  for (const kind of ['indexes', 'uniques'] as const)
    for (const [n, v] of oc[kind]) if (nc[kind].get(n)?.def !== v.def || nc[kind].get(n)?.table !== renamedTable(v.table)) B.drop.push(`DROP INDEX IF EXISTS ${n};`);

  // 2. таблицы
  // поля корня перешли в новую часть (storage.tables.<Агрегат>.part): строка части на каждую строку корня, ссылка, прежние колонки — удаляются
  const moved = new Set<string>();   // «ключ таблицы.поле» — уже обработано переносом
  for (const p of cur.tables.filter(t => t.role === 'part' && !oldBy.has(tableKey(t)))) {
    const root = cur.tables.find(t => t.role === 'root' && t.aggregate === p.aggregate)!, oroot = oldBy.get(tableKey(root));
    if (!oroot) continue;                        // новый агрегат — таблицы создаются как есть
    const ref = root.columns.find(c => c.partRef === p.name)!, rk = tableKey(root);
    const pairs = p.columns.map(c => [c, oroot.columns.find(o => o.path.length && o.path.join('.') === c.path.join('.'))] as const);
    const bad = pairs.filter(([c, o]) => (o && o.kind !== c.kind) || (!o && !c.nullable && c.default === undefined));
    if (bad.length) { problems.push(`${p.aggregate}: часть ${p.name} — поля ${bad.map(([c]) => c.path.join('.')).join(', ')} нельзя перенести из таблицы агрегата как есть (новое обязательное или другой тип): данных нет → recreate: true, иначе — вручную (sql:)`); continue; }
    const from = pairs.filter(([, o]) => o) as [Column, Column][];
    moved.add(`${rk}.${colKey(ref)}`);
    for (const [c] of from) moved.add(`${rk}.${colKey(c)}`);
    const pk = qid(pkColumn(root));
    B.add.push(`ALTER TABLE ${root.name} ADD COLUMN ${qid(ref.name)} bigint;`);
    B.data.push(`-- ${p.aggregate}: ${from.map(([c]) => c.path.join('.')).join(', ')} -> часть ${p.name}\n` +
      `DO $$ DECLARE r record; k bigint; BEGIN\n  IF NOT ${colExists(root.name, from[0][1].name)} THEN RETURN; END IF;   -- уже перенесено\n  FOR r IN SELECT ${pk} AS key_${from.map(([, o], i) => `, ${qid(o.name)} AS v${i}`).join('')} FROM ${root.name} LOOP\n` +
      `    INSERT INTO ${p.name} (${from.map(([c]) => qid(c.name)).join(', ')}) VALUES (${from.map((_, i) => `r.v${i}`).join(', ')}) RETURNING id INTO k;\n` +
      `    UPDATE ${root.name} SET ${qid(ref.name)} = k WHERE ${pk} = r.key_;\n  END LOOP;\nEND $$;`);
    B.alter.push(`ALTER TABLE ${root.name} ALTER COLUMN ${qid(ref.name)} SET NOT NULL;`);
    for (const [, o] of from) B.removeCols.push(`ALTER TABLE ${root.name} DROP COLUMN ${qid(o.name)};`);
  }
  // ---------- гость: колонки в строке хозяина (storage.tables.<А>.hostedIn) ----------
  const hostedColumns = (g: Table) => [
    ...g.columns.filter(c => !c.hostKey).map(c => `ALTER TABLE ${g.name} ADD COLUMN ${qid(c.name)} ${sqlType(c)};`),
    `ALTER TABLE ${g.name} ADD COLUMN ${g.hosted!.version} bigint NOT NULL DEFAULT 0;`,
    ...(g.hosted!.seq ? [`CREATE SEQUENCE IF NOT EXISTS ${g.hosted!.seq} OWNED BY ${g.name}.${qid(keyOf(g).column)};`] : []),
  ];
  // отдельная таблица -> колонки хозяина: строки гостя — в строки хозяина по ссылке на него; id сохраняются (на них ссылаются)
  const hostedIn = (g: Table, og: Table) => {
    const h = hostOf(cur, g), byOld = og.columns.find(c => c.path.length === 1 && c.path[0] === g.hosted!.by)!;
    const pairs = g.columns.filter(c => !c.hostKey).map(c => [c, og.columns.find(o => colKey(o) === colKey(c))] as const).filter(([, o]) => o);
    B.add.push(...hostedColumns(g));
    B.data.push(`-- ${og.name} -> колонки ${g.hosted!.prefix}* в ${h.name} (${g.aggregate} хранится в строке ${h.aggregate})\n` + doIf(tableExists(og.name),
      `UPDATE ${h.name} h SET ${[...pairs.map(([c, o]) => `${qid(c.name)} = g.${qid(o!.name)}`), `${g.hosted!.version} = g.${old.versionColumn ?? 'version'}`].join(', ')} ` +
      `FROM ${og.name} g WHERE h.${qid(pkColumn(h))} = g.${qid(byOld.name)};` +
      (g.hosted!.seq ? `\nPERFORM setval('${g.hosted!.seq}', COALESCE((SELECT max(${qid(keyOf(g).column)}) FROM ${h.name}), 0) + 1, false);` : '')));
    B.removeTables.push(`DROP TABLE ${og.name} CASCADE;`);   // внешние ключи на неё пересоздаются на таблицу хозяина (ниже, ограничения)
  };
  // колонки хозяина -> отдельная таблица: строки — где гость есть
  const hostedOut = (t: Table, og: Table) => {
    const h = hostOf(old, og), byNew = t.columns.find(c => c.path.length === 1 && c.path[0] === og.hosted!.by)!;
    const pairs = t.columns.filter(c => c !== byNew).map(c => [c, og.columns.find(o => colKey(o) === colKey(c))] as const).filter(([, o]) => o);
    B.create.push(createTable(cur, t));
    B.data.push(`-- колонки ${og.hosted!.prefix}* в ${h.name} -> ${t.name}\n` + doIf(colExists(h.name, og.hosted!.status),
      `INSERT INTO ${t.name} (${[...pairs.map(([c]) => qid(c.name)), qid(byNew.name), cur.versionColumn ?? 'version'].join(', ')}) ${keyOf(t).issued === 'db' ? 'OVERRIDING SYSTEM VALUE ' : ''}` +
      `SELECT ${[...pairs.map(([, o]) => `h.${qid(o!.name)}`), `h.${qid(pkColumn(h))}`, `h.${og.hosted!.version}`].join(', ')} FROM ${h.name} h WHERE h.${qid(og.hosted!.status)} IS NOT NULL;` +
      (keyOf(t).issued === 'db' && !keyOf(t).surrogate ? `\nPERFORM setval(pg_get_serial_sequence('${t.name}', 'id'), COALESCE((SELECT max(id) FROM ${t.name}), 0) + 1, false);` : '')));
    B.removeCols.push(...og.columns.filter(c => !c.hostKey).map(c => `ALTER TABLE ${h.name} DROP COLUMN ${qid(c.name)};`), `ALTER TABLE ${h.name} DROP COLUMN ${og.hosted!.version};`,
      ...(og.hosted!.seq ? [`DROP SEQUENCE IF EXISTS ${og.hosted!.seq};`] : []));
  };
  // необязательная структура c.struct у записи есть: заполнена хотя бы одна из прежних её колонок (имена — после переименований)
  const present = (c: Column, ot: Table, t: Table) => c.struct && ot.columns.filter(o => o.path.length && `${o.path.join('.')}.`.startsWith(`${c.struct}.`))
    .map(o => `${qid(t.columns.find(x => colKey(x) === colKey(o))?.name ?? o.name)} IS NOT NULL`).join(' OR ');
  for (const [key, t] of curBy) {
    const ot = oldBy.get(key);
    // гость (hostedIn): новый — колонками в строке хозяина; переход отдельная таблица ⇄ колонки хозяина — с данными
    if (!ot && t.hosted) { B.add.push(...hostedColumns(t)); continue; }
    if (!ot) { B.create.push(createTable(cur, t)); continue; }
    if (t.hosted && !ot.hosted) { hostedIn(t, ot); continue; }
    if (!t.hosted && ot.hosted) { hostedOut(t, ot); continue; }
    if (ot.name !== t.name) {
      B.rename.push(`ALTER TABLE ${ot.name} RENAME TO ${t.name};`);
      B.rename.push(`ALTER TABLE ${t.name} RENAME CONSTRAINT ${pkName(ot.name)} TO ${pkName(t.name)};`);
    }
    if (t.role === 'list' && ot.parentColumn !== t.parentColumn) B.rename.push(`ALTER TABLE ${t.name} RENAME COLUMN ${ot.parentColumn} TO ${t.parentColumn};`);
    if (t.role === 'list' && (ot.name !== t.name || ot.parentColumn !== t.parentColumn))
      B.rename.push(`ALTER TABLE ${t.name} RENAME CONSTRAINT ${ot.name}_${ot.parentColumn}_fkey TO ${t.name}_${t.parentColumn}_fkey;`);

    // 3. колонки
    const oldCols = new Map(ot.columns.map(c => [colKey(c), c]));
    for (const c of t.columns) {
      const k = `${key}.${colKey(c)}`, oc2 = oldCols.get(colKey(c));
      if (moved.has(k)) continue;   // перенос в часть (выше)
      if (!oc2 && t.hosted) { B.add.push(`ALTER TABLE ${t.name} ADD COLUMN ${qid(c.name)} ${sqlType(c)};`); continue; }   // гость: колонки допускают NULL
      if (!oc2) {
        // ключ набора -> колонка: значение из ключа, ключ убирается
        const ok = ot.jsonKeys?.keys.find(x => x.path.join('.') === colKey(c));
        if (ok && !c.idOf) {
          const col = qid(c.name), js = qid(ot.jsonKeys!.column), cast = { text: '', bigint: '::bigint', int: '::integer', boolean: '::boolean', date: '::date', timestamptz: '::timestamptz' }[c.kind as string];
          B.add.push(`ALTER TABLE ${t.name} ADD COLUMN ${col} ${sqlType(c)};`);
          B.data.push(`-- ${ot.jsonKeys!.column}->'${ok.name}' -> ${t.name}.${c.name} (поле — колонкой)\n` +
            `UPDATE ${t.name} SET ${col} = (${js}->>'${ok.name}')${cast ?? ''}, ${js} = ${js} - '${ok.name}' WHERE ${js} ? '${ok.name}';`);
          if (!c.nullable) B.alter.push(`ALTER TABLE ${t.name} ALTER COLUMN ${col} SET NOT NULL;`);
          continue;
        }
        if (ok) { problems.push(`${k}: ключ ${ot.jsonKeys!.column}->'${ok.name}' -> колонка со ссылкой по ключу базы — перенос вручную (migrations/, после evolve --write)`); continue; }
        // служебная колонка набора (поля модели ключами): пустой набор у существующих строк
        if (c.jsonStore) { B.add.push(`ALTER TABLE ${t.name} ADD COLUMN ${qid(c.name)} jsonb NOT NULL DEFAULT '{}';`); B.alter.push(`ALTER TABLE ${t.name} ALTER COLUMN ${qid(c.name)} DROP DEFAULT;`); continue; }
        const ol = c.array ? oldBy.get(`${t.aggregate}.${c.path[0]}`) : undefined;
        if (ol?.role === 'list' && !curBy.has(`${t.aggregate}.${c.path[0]}`)) {
          const col = qid(c.name), val = qid(ol.columns[0].name);
          B.add.push(`ALTER TABLE ${t.name} ADD COLUMN ${col} ${sqlType(c)};`);
          B.data.push(`-- ${ol.name} -> ${t.name}.${c.name} (список — колонкой-массивом)\n` + doIf(tableExists(ol.name),
            `UPDATE ${t.name} r SET ${col} = COALESCE((SELECT array_agg(l.${val} ORDER BY l.pos) FROM ${ol.name} l WHERE l.${ol.parentColumn} = r.${qid(pkColumn(t))}), '{}');`));
          B.alter.push(`ALTER TABLE ${t.name} ALTER COLUMN ${col} SET NOT NULL;`);
          continue;
        }
        // обязательное поле структуры, которая у записей уже есть: колонка допускает NULL, но без значения структура неполна
        const had = present(c, ot, t);
        if (had) {
          B.add.push(`ALTER TABLE ${t.name} ADD COLUMN ${qid(c.name)} ${sqlType(c)};`);
          const v = want('backfill', k);
          if (v === undefined) { problems.push(`новое обязательное поле ${k} структуры ${c.struct}: какое значение у записей, где она есть? → backfill: { ${k}: <SQL> }`); skipped.add(`${t.name}.${c.name}`); continue; }
          B.data.push(`UPDATE ${t.name} SET ${qid(c.name)} = ${v} WHERE ${qid(c.name)} IS NULL AND (${had});`);
          continue;
        }
        if (c.default !== undefined || c.nullable) B.add.push(`ALTER TABLE ${t.name} ADD COLUMN ${qid(c.name)} ${sqlType(c)}${c.default !== undefined ? ` NOT NULL DEFAULT ${c.default}` : ''};`);
        else {
          const v = want('backfill', k);
          if (v === undefined) { problems.push(`новое обязательное поле ${k}: какое значение у существующих записей? → backfill: { ${k}: <SQL>${c.json ? `, например "'[]'"` : ''} }`); skipped.add(`${t.name}.${c.name}`); continue; }
          B.add.push(`ALTER TABLE ${t.name} ADD COLUMN ${qid(c.name)} ${sqlType(c)};`);
          B.data.push(`UPDATE ${t.name} SET ${qid(c.name)} = ${v} WHERE ${qid(c.name)} IS NULL;`);
          B.alter.push(`ALTER TABLE ${t.name} ALTER COLUMN ${qid(c.name)} SET NOT NULL;`);
        }
        continue;
      }
      oldCols.delete(colKey(c));
      if (oc2.name !== c.name) B.rename.push(`ALTER TABLE ${t.name} RENAME COLUMN ${qid(oc2.name)} TO ${qid(c.name)};`);
      // ширина целого (bigint, integer, smallint): без вопросов; значение вне нового диапазона — ошибка миграции, данные не обрезаются
      const ints = ['bigint', 'int', 'smallint'];
      if (oc2.kind !== c.kind && ints.includes(oc2.kind) && ints.includes(c.kind) && !oc2.idOf && !c.idOf)
        B.alter.push(`ALTER TABLE ${t.name} ALTER COLUMN ${qid(c.name)} TYPE ${sqlType(c)};`);
      else if (oc2.kind !== c.kind) {
        const u = want('convert', k);
        if (u === undefined) problems.push(`${k}: тип ${oc2.kind} -> ${c.kind} — как преобразовать данные? → convert: { ${k}: <выражение USING> }`);
        else B.alter.push(`ALTER TABLE ${t.name} ALTER COLUMN ${qid(c.name)} TYPE ${sqlType(c)} USING ${u};`);
      }
      if (oc2.nullable && !c.nullable && !t.hosted) {
        const v = want('backfill', k);
        if (v === undefined) problems.push(`${k} стало обязательным: какое значение там, где его нет? → backfill: { ${k}: <SQL> }`);
        else { B.data.push(`UPDATE ${t.name} SET ${qid(c.name)} = ${v} WHERE ${qid(c.name)} IS NULL;`); B.alter.push(`ALTER TABLE ${t.name} ALTER COLUMN ${qid(c.name)} SET NOT NULL;`); }
      }
      // поле стало обязательным внутри необязательной структуры; снимок прежних версий этого не различает — там не спрашиваем
      if (c.struct && oc2.nullable && !oc2.struct && ot.columns.some(x => x.struct === c.struct)) {
        const v = want('backfill', k);
        if (v === undefined) problems.push(`${k} стало обязательным в структуре ${c.struct}: какое значение там, где структура есть, а его нет? → backfill: { ${k}: <SQL> }`);
        else B.data.push(`UPDATE ${t.name} SET ${qid(c.name)} = ${v} WHERE ${qid(c.name)} IS NULL AND (${present(c, ot, t)});`);
      }
      if (!oc2.nullable && c.nullable && !t.hosted) B.alter.push(`ALTER TABLE ${t.name} ALTER COLUMN ${qid(c.name)} DROP NOT NULL;`);
      if (oc2.sqlDefault !== c.sqlDefault && c.default === undefined) B.alter.push(`ALTER TABLE ${t.name} ALTER COLUMN ${qid(c.name)} ${c.sqlDefault !== undefined ? `SET DEFAULT ${c.sqlDefault}` : 'DROP DEFAULT'};`);
      if (oc2.default !== c.default) B.alter.push(`ALTER TABLE ${t.name} ALTER COLUMN ${qid(c.name)} ${c.default !== undefined ? `SET DEFAULT ${c.default}` : 'DROP DEFAULT'};`);
      const gone = (oc2.check ?? []).filter(v => c.check && !c.check.includes(v));
      if (gone.length) {
        const m = want('enum', k) ?? {};
        for (const v of gone) {
          if (m[v] === undefined) problems.push(`${k}: значение ${v} удалено — чем заменить его в существующих записях? → enum: { ${k}: { ${v}: <значение> } }`);
          else if (!c.check!.includes(m[v])) problems.push(`${k}: ${v} -> ${m[v]} — значения ${m[v]} нет в списке`);
          else B.data.push(`UPDATE ${t.name} SET ${qid(c.name)} = '${m[v]}' WHERE ${qid(c.name)} = '${v}';`);
        }
      }
    }
    if (t.jsonKeys) {
      const js = qid(t.jsonKeys.column);
      for (const nk of t.jsonKeys.keys) {
        const f = nk.path.join('.'), was = ot.jsonKeys?.keys.find(x => x.path.join('.') === f);
        if (was && was.name !== nk.name)
          B.data.push(`UPDATE ${t.name} SET ${js} = (${js} - '${was.name}') || jsonb_build_object('${nk.name}', ${js}->'${was.name}') WHERE ${js} ? '${was.name}';`);
        // поле новое (не из колонки и не из ключа) и обязательное — значение у существующих записей
        if (!was && !ot.columns.some(c => colKey(c) === f) && !nk.nullable) {
          const v = want('backfill', `${key}.${f}`);
          if (v === undefined) problems.push(`новое обязательное поле ${key}.${f} (ключ ${t.jsonKeys.column}->'${nk.name}'): какое значение у существующих записей? → backfill: { ${key}.${f}: <SQL> }`);
          else B.data.push(`UPDATE ${t.name} SET ${js} = ${js} || jsonb_build_object('${nk.name}', ${v}) WHERE NOT ${js} ? '${nk.name}';`);
        }
      }
    }
    for (const [ck, c] of oldCols) {
      const k = `${key}.${ck}`;
      if (moved.has(k)) continue;   // перенесено в часть
      // колонка -> ключ набора (storage.tables.<А>.extra): значение в виде домена, колонка удаляется
      const nk = t.jsonKeys?.keys.find(x => x.path.join('.') === ck);
      if (nk && !c.idOf) {
        const col = qid(c.name), js = qid(t.jsonKeys!.column);
        const v = c.kind === 'timestamptz' ? `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')` : c.kind === 'date' ? `to_char(${col}, 'YYYY-MM-DD')` : col;
        B.data.push(`-- ${ot.name}.${c.name} -> ${t.jsonKeys!.column}->'${nk.name}' (поле — ключом)\n` + doIf(colExists(t.name, c.name),
          `UPDATE ${t.name} SET ${js} = ${js} || jsonb_build_object('${nk.name}', ${v}) WHERE ${col} IS NOT NULL;`));
        B.removeCols.push(`ALTER TABLE ${t.name} DROP COLUMN ${col};`);
        continue;
      }
      if (nk) { problems.push(`${k}: колонка ${ot.name}.${c.name} -> ключ ${t.jsonKeys!.column}->'${nk.name}' — ссылка по ключу базы: перенос вручную (migrations/, после evolve --write)`); continue; }
      const nl = c.array ? curBy.get(`${t.aggregate}.${c.path[0]}`) : undefined;
      if (nl?.role === 'list' && !oldBy.has(`${t.aggregate}.${c.path[0]}`)) {
        B.data.push(`-- ${t.name}.${c.name} -> ${nl.name} (колонка-массив — таблицей списка)\n` + doIf(colExists(t.name, c.name),
          `INSERT INTO ${nl.name} (${nl.parentColumn}, pos, ${qid(nl.columns[0].name)}) SELECT r.${qid(pkColumn(t))}, u.ord - 1, u.v FROM ${ot.name} r, unnest(r.${qid(c.name)}) WITH ORDINALITY AS u(v, ord);`));
        B.removeCols.push(`ALTER TABLE ${t.name} DROP COLUMN ${qid(c.name)};`);
        continue;
      }
      if (!allowDrop(k)) problems.push(`поле ${k} удалено — данные колонки ${ot.name}.${c.name} пропадут; если так и нужно → drop: [${k}] (если переименовано → rename)`);
      else B.removeCols.push(`ALTER TABLE ${t.name} DROP COLUMN ${qid(c.name)};`);
    }
  }
  // поле-список перешло в членство (storage.tables.<Агрегат>.members): строки переносятся, прежняя таблица удаляется
  const movedTo = (ot: Table) => ot.role === 'list' ? cur.tables.find(t => t.role === 'member' && t.aggregate === ot.aggregate && t.members!.fields[ot.field!] !== undefined) : undefined;
  for (const [key, ot] of oldBy) if (!curBy.has(key) && movedTo(ot)) {
    const mt = movedTo(ot)!, m = mt.members!, val = qid(ot.columns[0].name), who = qid(m.memberColumn), rp = qid(`${mt.name}_id`);
    B.data.push(`-- ${key} -> ${mt.name} / ${m.roleTable} (роль ${m.fields[ot.field!]})\n` + doIf(tableExists(ot.name),
      `INSERT INTO ${mt.name} (${mt.parentColumn}, ${who}) SELECT ${ot.parentColumn}, ${val} FROM ${ot.name} ON CONFLICT (${mt.parentColumn}, ${who}) DO NOTHING;\n` +   // список и членство — одного вида значения
      `INSERT INTO ${m.roleTable} (${rp}, ${qid(m.roleColumn)}${m.pos ? ', pos' : ''}) SELECT m.id, '${m.fields[ot.field!].replace(/'/g, "''")}'${m.pos ? ', l.pos' : ''} FROM ${ot.name} l` +
      ` JOIN ${mt.name} m ON m.${mt.parentColumn} = l.${ot.parentColumn} AND m.${who} = l.${val} ON CONFLICT DO NOTHING;`));
    B.removeTables.unshift(`DROP TABLE ${ot.name};`);
  }
  // поле ушло из членства: его роли — по решению (в них данные)
  for (const ot of o.tables.filter(t => t.role === 'member')) {
    const nt = cur.tables.find(t => t.role === 'member' && t.aggregate === ot.aggregate);
    for (const [f, code] of Object.entries(ot.members!.fields)) if (nt?.members!.fields[f] === undefined && nt) {
      const k = `${ot.aggregate}.members.${f}`;
      if (!allowDrop(k)) problems.push(`поле ${ot.aggregate}.${f} больше не хранится в членстве: роли «${code}» в ${ot.members!.roleTable} пропадут; если так и нужно → drop: [${k}]`);
      else B.removeCols.push(`DELETE FROM ${nt.members!.roleTable} WHERE ${qid(nt.members!.roleColumn)} = '${code.replace(/'/g, "''")}';\nDELETE FROM ${nt.name} m WHERE NOT EXISTS (SELECT 1 FROM ${nt.members!.roleTable} r WHERE r.${qid(`${nt.name}_id`)} = m.id);`);
    }
  }
  // таблица списка, ставшая колонкой-массивом, — данные перенесены выше
  const toArray = (ot: Table) => ot.role === 'list' && cur.tables.some(t => t.role === 'root' && t.aggregate === ot.aggregate && t.columns.some(c => c.array && c.path[0] === ot.field));
  for (const [key, ot] of oldBy) if (!curBy.has(key) && toArray(ot)) B.removeTables.unshift(`DROP TABLE ${ot.name};`);
  for (const [key, ot] of oldBy) if (!curBy.has(key) && !movedTo(ot) && !toArray(ot)) {
    if (!allowDrop(key)) problems.push(`${ot.role === 'root' ? 'агрегат' : 'список'} ${key} удалён — таблица ${ot.name} пропадёт; если так и нужно → drop: [${key}] (если переименовано → rename: { ${key}: <новое имя> })`);
    else B.removeTables[ot.role !== 'root' ? 'unshift' : 'push'](`DROP TABLE ${ot.name};`);
  }

  // 4. добавить ограничения и индексы (после данных: новые CHECK проверяют уже исправленные значения)
  for (const kind of ['checks', 'fks', 'indexes'] as const)
    for (const [n, v] of nc[kind]) {
      const was = oc[kind].get(n);
      if (was && was.def === v.def && renamedTable(was.table) === v.table) continue;
      // у гостя (hostedIn) и хозяина таблица одна: та, у которой есть колонка ограничения
      const owns = (x: Table) => kind === 'indexes' ? v.def.split(',').every((c: string) => x.columns.some(y => y.name === c) || c.startsWith('('))
        : x.columns.some(y => (kind === 'checks' ? checkName(x.name, y.name) : fkName(x.name, y.name)) === n);
      const t = cur.tables.find(x => x.name === v.table && owns(x)) ?? cur.tables.find(x => x.name === v.table)!;
      if (kind === 'checks' && (!oldBy.has(tableKey(t)) || (!t.hosted && oldBy.get(tableKey(t))?.hosted))) continue;   // новая таблица (и из гостя): CHECK уже в CREATE TABLE
      if (kind === 'indexes') B.add2.push(createIndex(t.name, v.def.split(',')));
      else {
        const c = t.columns.find(x => (kind === 'checks' ? checkName(t.name, x.name) : fkName(t.name, x.name)) === n)!;
        if (skipped.has(`${t.name}.${c.name}`)) continue;
        B.add2.push(kind === 'fks' ? addFK(t.name, c) : `ALTER TABLE ${t.name} ADD CONSTRAINT ${n} CHECK (${checkExpr(c)});`);
      }
    }

  // уникальность: на новой таблице — сразу; на таблице с данными — только с решением (могут быть повторы)
  for (const [n, v] of nc.uniques) {
    const was = oc.uniques.get(n);
    if (was && was.def === v.def && renamedTable(was.table) === v.table) continue;
    const [list, where] = v.def.split(' WHERE '), cols = list.split(',');
    const t = cur.tables.find(x => x.name === v.table && cols.every((c: string) => x.columns.some(y => y.name === c))) ?? cur.tables.find(x => x.name === v.table)!;
    // гость перешёл в колонки хозяина: его id уникален (был первичным ключом) — сразу после колонок, раньше ссылок на него
    if (t.hosted && cols.length === 1 && cols[0] === keyOf(t).column && !oldBy.get(tableKey(t))?.hosted) { B.add.push(createUnique(t.name, cols)); continue; }
    // гость перешёл в свою таблицу: строки — по одной на хозяина, повторов нет
    if (!t.hosted && oldBy.get(tableKey(t))?.hosted) { B.uniques.push(createUnique(t.name, cols)); continue; }
    const existed = [...oc.uniques.values()].some(o => (o.def === v.def || o.def === list) && renamedTable(o.table) === v.table);   // таблицу переименовали
    if (oldBy.has(tableKey(t)) && !existed) {
      const key = `${tableKey(t)}.${cols.map(c => colKey(t.columns.find(x => x.name === c)!)).join(',')}`;
      if (!(d.unique ?? []).includes(key)) { problems.push(`${key} стало уникальным: в существующих записях могут быть повторы — проверьте (и уберите их в sql) → unique: [${key}]`); continue; }
      used.add(`unique:${key}`);
    }
    B.uniques.push(createUnique(t.name, cols, where));
  }
  for (const k of d.unique ?? []) if (!used.has(`unique:${k}`)) problems.push(`next.yaml: unique ${k} — такого изменения нет`);

  for (const kind of ['backfill', 'enum', 'convert'] as const)
    for (const k of Object.keys(d[kind] ?? {})) if (!used.has(`${kind}:${k}`)) problems.push(`next.yaml: ${kind}.${k} — такого изменения нет`);
  for (const k of d.drop ?? []) if (!used.has(`drop:${k}`)) problems.push(`next.yaml: drop ${k} — такого удаления нет`);
  for (const k of d.allowDelete ?? []) if (!used.has(`allowDelete:${k}`)) problems.push(`next.yaml: allowDelete ${k} — у агрегата нет снятого @noDelete`);
  for (const k of Object.keys(d.rename ?? {})) {
    const [agg, ...path] = k.split('.');
    if (!old.tables.some(t => t.aggregate === agg && (!path.length || t.field === path[0] || t.columns.some(c => c.path[0] === path[0]))))
      problems.push(`next.yaml: rename ${k} — в снимке нет такого агрегата или поля`);
  }

  // последовательность гостя (hostedIn) создаёт переход — раньше переноса данных; повтор среди объектов базы не нужен
  B.add2 = B.add2.filter(x => !B.add.includes(x));
  // @unique — раньше @uniqueBy, как в схеме и в симуляторе: нарушены обе — база называет ту, чей индекс создан раньше
  const sql = [...B.drop, ...B.rename, ...B.create, ...B.add, ...(d.sql ?? []), ...B.data, ...B.alter, ...B.uniques, ...B.add2, ...B.removeCols, ...B.removeTables];
  return { sql, problems };
}

// ---------- API ----------
// Несовместимо — то, что ломает существующего клиента: он отправляет то, что раньше было можно, или читает то, что было.
// Форма схемы без названий и описаний: переименованная модель с теми же полями на проводе та же.
function wireShape(doc: any, s: any, seen: string[] = []): unknown {
  if (Array.isArray(s)) return s.map(x => wireShape(doc, x, seen));
  if (!s || typeof s !== 'object') return s;
  if (s.$ref) {
    const n = String(s.$ref).split('/').at(-1)!;
    return seen.includes(n) ? { recursive: seen.length - seen.indexOf(n) } : wireShape(doc, doc.components?.schemas?.[n], [...seen, n]);
  }
  return Object.fromEntries(Object.entries<any>(s).filter(([k, v]) => !(k === 'description' && typeof v === 'string')).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, wireShape(doc, v, seen)]));
}

export function planApi(old: any, cur: any): { breaking: string[]; compatible: string[] } {
  const breaking: string[] = [], compatible: string[] = [];
  if (!old || !cur) return { breaking, compatible };
  // префикс API (api.basePath, servers[0].url): все пути клиента меняются
  const base = (x: any) => x.servers?.[0]?.url ?? '';
  if (base(old) !== base(cur)) breaking.push(`префикс API (api.basePath): «${base(old) || '/'}» → «${base(cur) || '/'}» — меняются все пути`);
  for (const [p, ops] of Object.entries<any>(old.paths ?? {}))
    for (const m of Object.keys(ops)) if (!cur.paths?.[p]?.[m]) breaking.push(`${m.toUpperCase()} ${p}: маршрут удалён`);
  for (const [p, ops] of Object.entries<any>(cur.paths ?? {}))
    for (const m of Object.keys(ops)) if (!old.paths?.[p]?.[m]) compatible.push(`${m.toUpperCase()} ${p}: новый маршрут`);
  // параметры (строка запроса, заголовки): клиент их передаёт — опасны новое обязательное, удалённое, смена типа
  // способ передать участника (заголовки X-Actor или сессия): сменился — клиент переделывает вход; параметры участника тогда не сравниваем
  const authOf = (o: any) => JSON.stringify({ security: o.security ?? [], schemes: o.components?.securitySchemes ?? {} });
  const authChanged = authOf(old) !== authOf(cur);
  // как клиент входит: схемы api.auth (по именам), сессия api.actor: session или заголовки X-Actor
  const how = (o: any) => { const sc = o.components?.securitySchemes ?? {};
    return sc.session ? 'сессия' : Object.keys(sc).length ? `схемы входа ${Object.keys(sc).join(', ')}` : 'заголовки X-Actor'; };
  if (authChanged) breaking.push(`способ передать участника изменился: ${how(old)} → ${how(cur)}`);
  const actorParam = (x: any) => x.in === 'header' && (x.name === 'X-Actor' || x.name === 'X-Actor-Id' || x['x-actor-role']);
  for (const [p, ops] of Object.entries<any>(old.paths ?? {}))
    for (const [m, op] of Object.entries<any>(ops)) {
      const nop = cur.paths?.[p]?.[m];
      if (!nop) continue;
      // коды ошибок ответа (error: enum): новый — клиент его не знает, но ответ того же вида
      const codes = (o: any) => new Set<string>(Object.values<any>(o.responses ?? {}).flatMap((r: any) =>
        [r.content?.['application/json']?.schema].flatMap((sc: any) => [sc, ...(sc?.allOf ?? [])]).flatMap((x: any) => x?.properties?.error?.enum ?? [])));
      const was = codes(op), now = codes(nop);
      for (const c of now) if (!was.has(c)) compatible.push(`${m.toUpperCase()} ${p}: новый код ошибки ${c}`);
      // стало страницами (@page): клиент, читавший всё, получит только первую страницу
      const paged = (o: any) => (o.parameters ?? []).some((x: any) => x.in === 'query' && x.name === 'limit');
      if (m === 'get' && paged(nop) && !paged(op)) breaking.push(`${m.toUpperCase()} ${p}: ответ — страницами (@page): без after и limit — только первые записи`);
      // успешный ответ — другая модель: список стал одним результатом (Row[] → Row) или наоборот. Поля той же модели сравниваются ниже
      for (const code of ['200', '201']) {
        const a = op.responses?.[code]?.content?.['application/json']?.schema, b = nop.responses?.[code]?.content?.['application/json']?.schema;
        const nameOf = (s: any) => String(s.$ref ?? '').split('/').at(-1) || 'без имени';
        if (a && b && a.$ref !== b.$ref && JSON.stringify(wireShape(old, a)) !== JSON.stringify(wireShape(cur, b)))
          breaking.push(`${m.toUpperCase()} ${p}: ответ другой формы — ${nameOf(a)} → ${nameOf(b)}`);
      }
      // файл (@file): предел и виды — часть договора с клиентом; уменьшили — прежний файл не примут
      const of = op['x-file'], nf = nop['x-file'], at = `${m.toUpperCase()} ${p}: файл`;
      if (m === 'post' && !op['x-impl'] && !of !== !nf) breaking.push(`${at} — ${nf ? 'теперь приходит вместе с запросом (multipart/form-data)' : 'больше не принимается, тело — JSON'}`);
      if (of && nf && !!of.deferred !== !!nf.deferred) breaking.push(`${at} — ${nf.deferred ? 'команда ждёт проверки файла: ответ бывает 202 без записи' : 'команда больше не ждёт проверки файла: ответа 202 нет'}`);
      if (of?.maxSize && nf?.maxSize) {
        if (nf.maxSize !== of.maxSize) (nf.maxSize < of.maxSize ? breaking : compatible).push(`${at} — предел ${of.maxSize} → ${nf.maxSize} байт`);
        const less = of.types.filter((t: string) => !nf.types.includes(t)), more = nf.types.filter((t: string) => !of.types.includes(t));
        if (less.length) breaking.push(`${at} — больше не принимаются ${less.join(', ')}`);
        if (more.length) compatible.push(`${at} — принимаются и ${more.join(', ')}`);
      }
      if (of?.resource && nf?.resource && of.resource !== nf.resource) breaking.push(`${at} — хранилище ${of.resource} → ${nf.resource}: прежние файлы остались в ${of.resource}, перенесите их до обновления сервиса`);
      if (of?.roles && nf?.roles) {
        const lost = of.roles.filter((r: string) => !nf.roles.includes(r)), gained = nf.roles.filter((r: string) => !of.roles.includes(r));
        if (lost.length) breaking.push(`${at} — больше не открывают ${lost.join(', ')}`);
        if (gained.length) compatible.push(`${at} — открывают и ${gained.join(', ')}`);
      }
      for (const c of was) if (!now.has(c)) compatible.push(`${m.toUpperCase()} ${p}: код ошибки ${c} больше не возвращается`);
      const key = (x: any) => `${x.in}:${x.name}`;
      const params = (o: any) => (o.parameters ?? []).filter((x: any) => !(authChanged && actorParam(x)));
      const olds = new Map<string, any>(params(op).map((x: any) => [key(x), x]));
      const news = new Map<string, any>(params(nop).map((x: any) => [key(x), x]));
      const k = (x: any) => `${m.toUpperCase()} ${p}: параметр ${x.name}`;
      for (const [id, x0] of olds) {
        const y0 = news.get(id);
        if (!y0) { breaking.push(`${k(x0)} удалён`); continue; }
        annotationChanges(k(x0), x0.schema, y0.schema, breaking, compatible);
        const plain = (s: any) => s && { ...noScale(s), description: undefined };   // пояснение — не форма параметра
        const x = { ...x0, schema: plain(x0.schema) }, y = { ...y0, schema: plain(y0.schema) };
        // входной параметр: новые допустимые значения перечисления старых клиентов не ломают (X-Actor с новой ролью)
        const noEnum = (s: any) => JSON.stringify({ ...s, enum: undefined });
        const widened = Array.isArray(x.schema?.enum) && Array.isArray(y.schema?.enum) && noEnum(x.schema) === noEnum(y.schema)
          && x.schema.enum.every((v: any) => y.schema.enum.includes(v));
        if (widened && y.schema.enum.length === x.schema.enum.length) { /* те же значения в другом порядке — не изменение */ }
        else if (widened && JSON.stringify(x.schema) !== JSON.stringify(y.schema))
          compatible.push(`${k(x)}: новые значения ${y.schema.enum.filter((v: any) => !x.schema.enum.includes(v)).join(', ')}`);
        else if (JSON.stringify(x.schema) !== JSON.stringify(y.schema)) breaking.push(`${k(x)}: тип изменился`);
        if (!x.required && y.required) breaking.push(`${k(x)}: стал обязательным`);
        if (x.required && !y.required) compatible.push(`${k(x)}: стал необязательным`);
      }
      for (const [id, y] of news) if (!olds.has(id)) (y.required ? breaking : compatible).push(`${k(y)}: новый${y.required ? ' обязательный' : ''}`);
      // правило чтения: убрали роль или изменили условие — клиент может потерять доступ; добавили роль, убрали условие — нет
      // старый снимок без x-read: читали все внешние роли (значения X-Actor), без условия
      const legacy = (o: any) => o['x-read'] ?? (m === 'get' && /\{id\}$/.test(p) ? { roles: o.parameters?.find((x: any) => x.name === 'X-Actor')?.schema?.enum ?? [] } : undefined);
      const or = legacy(op), nr = legacy(nop);
      if (or || nr) {
        const at = `${m.toUpperCase()} ${p}: кто видит`;
        const lost = (or?.roles ?? []).filter((x: string) => !(nr?.roles ?? []).includes(x));
        const gained = (nr?.roles ?? []).filter((x: string) => !(or?.roles ?? []).includes(x));
        if (lost.length) breaking.push(`${at} — убраны роли ${lost.join(', ')}`);
        if (gained.length) compatible.push(`${at} — добавлены роли ${gained.join(', ')}`);
        const og = JSON.stringify(or?.guards ?? []), ng = JSON.stringify(nr?.guards ?? []);
        if (og !== ng) (nr?.guards?.length ? breaking : compatible).push(`${at} — условие ${nr?.guards?.length ? 'изменилось' : 'убрано'}`);
      }
    }
  compareSchemas(old.components?.schemas, cur.components?.schemas, name => name.endsWith('Request'), '', breaking, compatible);
  return { breaking, compatible };
}

// События (AsyncAPI): получатель только читает. Удалено событие, сменилась тема — несовместимо.
// Без брокера (localEvents) получатель — этот же сервис: новая версия читает из outbox и то, что записала прежняя, —
// поэтому новое обязательное поле несовместимо: в старом событии его нет, и обработчик молча получит ноль.
const channelOf = (doc: any, op: any) => doc.channels?.[String(op.channel?.$ref ?? '').split('/').at(-1)!];
// каналы отправки; у контракта без операций (события без брокера) — все
export function sentChannels(doc: any): any[] {
  const taken = new Set(Object.values<any>(doc?.operations ?? {}).filter(o => o.action === 'receive').map(o => channelOf(doc, o)));
  return Object.values<any>(doc?.channels ?? {}).filter(c => !taken.has(c));
}
// приём: операции receive контракта
export function receivedMessages(doc: any) {
  return new Map(Object.entries<any>(doc?.operations ?? {}).filter(([, o]) => o.action === 'receive').map(([id, o]) => {
    const ch = channelOf(doc, o), [message, m] = Object.entries<any>(ch?.messages ?? {})[0] ?? ['', {}];
    return [id.replace(/^receive_/, '').replaceAll('_', '-'), { topic: ch?.address as string, group: o.bindings?.kafka?.groupId?.const as string, command: o['x-command'] as string, message,
      record: o['x-record'] as string | undefined, type: m.headers?.properties?.type?.const as string | undefined, format: m.payload?.$ref ? 'data' : 'envelope', errors: o['x-errors-topic'] as string | undefined }];
  }));
}

export function planEvents(old: any, cur: any): { breaking: string[]; compatible: string[] } {
  const breaking: string[] = [], compatible: string[] = [];
  const index = (doc: any) => {
    const m = new Map<string, string | undefined>();   // событие -> тема; без брокера темы нет
    for (const ch of sentChannels(doc)) for (const e of Object.keys(ch.messages ?? {})) m.set(e, ch.address);
    return m;
  };
  const o = index(old), c = index(cur);
  for (const [e, t] of o) {
    if (!c.has(e)) breaking.push(`событие ${e}: удалено`);
    else if (t === undefined && c.get(e) !== undefined) compatible.push(`событие ${e}: теперь в Kafka (${c.get(e)})`);
    else if (c.get(e) !== t) breaking.push(`событие ${e}: тема ${t} → ${c.get(e) ?? 'нет (Kafka выключена)'}`);
  }
  for (const [e, t] of c) if (!o.has(e)) compatible.push(`событие ${e}: новое${t === undefined ? '' : ` (${t})`}`);
  // сообщение: ключ, заголовки и формат значения. Без брокера сообщений нет
  const was = old?.components?.messages ?? {}, now = cur?.components?.messages ?? {};
  for (const e of Object.keys(was)) if (now[e]) {
    const key = (m: any) => m.bindings?.kafka?.key?.['x-event-field'] ?? 'ID агрегата', data = (m: any) => !m.payload?.allOf;
    if (key(was[e]) !== key(now[e])) breaking.push(`событие ${e}: ключ сообщения ${key(was[e])} → ${key(now[e])} — порядок и раздел темы другие`);
    if (data(was[e]) !== data(now[e])) breaking.push(`событие ${e}: значение сообщения — ${data(now[e]) ? 'только данные, без конверта' : 'снова в конверте'}`);
    const [a, b] = [was[e], now[e]].map(m => Object.keys(m.headers?.properties ?? {}).filter(h => h !== 'type' && h !== 'id'));
    for (const h of a) if (!b.includes(h)) breaking.push(`событие ${e}: заголовок ${h} убран`);
    for (const h of b) if (!a.includes(h)) compatible.push(`событие ${e}: новый заголовок ${h}`);
  }
  // приём: пишет отправитель, читает сервис
  const [ra, rb] = [receivedMessages(old), receivedMessages(cur)];
  for (const [n, a] of ra) {
    const b = rb.get(n);
    if (!b) { breaking.push(`приём ${n}: убран — сообщения темы ${a.topic} больше не читаются`); continue; }
    for (const [k, label] of [['topic', 'тема'], ['group', 'группа'], ['command', 'команда'], ['message', 'сообщение'], ['record', 'поле с id записи'], ['type', 'заголовок type'], ['format', 'формат']] as const)
      if (a[k] !== b[k]) breaking.push(`приём ${n}: ${label} ${a[k] ?? 'нет'} → ${b[k] ?? 'нет'}${k === 'group' ? ' — новая группа читает тему с начала' : ''}`);
    if (a.errors !== b.errors) compatible.push(`приём ${n}: тема отказов ${a.errors ?? 'нет'} → ${b.errors ?? 'нет'}`);
  }
  for (const [n, b] of rb) if (!ra.has(n)) compatible.push(`приём ${n}: новый (${b.topic} → ${b.command})`);
  const taken = new Set([...ra.values(), ...rb.values()].map(x => x.message)), part = (doc: any, on: boolean) => Object.fromEntries(Object.entries(doc?.components?.schemas ?? {}).filter(([n]) => taken.has(n) === on));
  const worse: string[] = [];
  compareSchemas(part(old, true), part(cur, true), () => true, 'сообщение ', worse, compatible);
  // лишнее поле сообщения не мешает: сервис его не читает
  for (const w of worse) (w.endsWith(': поле удалено') ? compatible : breaking).push(w.replace(/: поле удалено$/, ': поле больше не читается').replace(/ запроса$/, ''));
  compareSchemas(part(old, false), part(cur, false), () => false, 'событие ', breaking, compatible);
  if (cur?.delivery === 'outbox') for (const [name, s] of Object.entries<any>(cur.components.schemas)) {
    const was = old?.components?.schemas?.[name];
    for (const p of was ? s.required : []) if (!was.properties[p]) {
      const k = `событие ${name}.${p}`, i = compatible.indexOf(`${k}: новое поле`);
      if (i >= 0) compatible.splice(i, 1);
      breaking.push(`${k}: новое обязательное поле — в событиях прежней версии его нет, обработчик получит ноль или пустую строку`);
    }
  }
  return { breaking, compatible };
}

// @scale (x-scale): то же целое, другой смысл. Появился — клиент может показывать с запятой (совместимо);
// сменился или убран — прежние числа значат другое (несовместимо).
function scaleChange(k: string, os: any, ns: any, breaking: string[], compatible: string[]) {
  const a = os?.['x-scale'], b = ns?.['x-scale'];
  if (a === b) return;
  if (a === undefined) compatible.push(`${k}: число с фиксированной точкой (x-scale: ${b})`);
  else breaking.push(`${k}: масштаб числа изменился (x-scale: ${a} → ${b ?? 'нет'}) — прежние значения значат другое`);
}
// @unit (x-unit): пояснение к тому же целому. Появилась или убрана — совместимо; другая единица — прежние числа значат другое.
function unitChange(k: string, os: any, ns: any, breaking: string[], compatible: string[]) {
  const a = os?.['x-unit'], b = ns?.['x-unit'];
  if (a === b) return;
  if (a === undefined) compatible.push(`${k}: единица ${b} (x-unit)`);
  else if (b === undefined) compatible.push(`${k}: единица ${a} убрана (x-unit)`);
  else breaking.push(`${k}: единица изменилась (x-unit: ${a} → ${b}) — прежние значения значат другое`);
}
// x-scale и x-unit — на каждом уровне элемента списка отдельно, с путём «[]» (09): аннотация элемента — не смена типа
function annotationChanges(k: string, os: any, ns: any, breaking: string[], compatible: string[]) {
  scaleChange(k, os, ns, breaking, compatible);
  unitChange(k, os, ns, breaking, compatible);
  if (os?.items && ns?.items) annotationChanges(`${k}[]`, os.items, ns.items, breaking, compatible);
}
// схема без x-scale (и его пояснения), x-unit и x-normalized на каждом уровне items — для сравнения физической формы
// (аннотации сравнивает annotationChanges; format, enum, обязательность и ограничения остаются)
const noScale = (sc: any): any => (!sc || typeof sc !== 'object' || Array.isArray(sc) ? sc
  : { ...sc, 'x-scale': undefined, 'x-unit': undefined, 'x-normalized': undefined, ...(sc['x-scale'] !== undefined ? { description: undefined } : {}),
    ...(sc.items ? { items: noScale(sc.items) } : {}) });

// В снимках до 1.20 включительно сервер и SDK принимали null для необязательного
// enum, а в схеме он был только в type. Уточняем старое перечисление лишь при
// переходе на исправленный формат. Остальные отличия сравниваем как обычно.
function previousValues(old: any, current: any) {
  const values = old?.enum;
  return Array.isArray(values) && !values.includes(null) && Array.isArray(old.type) && old.type.includes('null') &&
    Array.isArray(current?.type) && current.type.includes('null') && Array.isArray(current.enum) && current.enum.includes(null)
    ? [...values, null] : values;
}

// Поля схем: в запросе (isReq) клиент пишет — опасно новое обязательное; в ответе и событии клиент читает —
// опасны удаление, смена типа и новые значения enum.
function compareSchemas(olds: any, curs: any, isReq: (name: string) => boolean, prefix: string, breaking: string[], compatible: string[]) {
  // ограничения ввода (@nonEmpty, @atMost, @matches…) — описание правил модели для клиента, а не тип: совместимо
  const LIMITS = ['minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems', 'pattern'];
  const noLimits = (s: any): any => s && typeof s === 'object' && !Array.isArray(s)
    ? Object.fromEntries(Object.entries(s).filter(([k]) => !LIMITS.includes(k)).map(([k, v]) => [k, k === 'items' ? noLimits(v) : v])) : s;
  const limits = (s: any): string => JSON.stringify([LIMITS.map(k => s?.[k]), s?.items ? limits(s.items) : null]);
  // значения enum (и у элементов списка) сравниваются отдельно — ниже
  const shape = (s0: any) => { const s = noScale(noLimits(s0));
    return JSON.stringify({ ...s, enum: undefined, description: undefined, readOnly: undefined, 'x-one-of': undefined,
      ...(s?.items?.enum ? { items: { ...s.items, enum: undefined } } : {}) }); };
  const types = (s: any) => [s?.type].flat();
  for (const [name, os] of Object.entries<any>(olds ?? {})) {
    const ns = curs?.[name];
    if (!ns || !os.properties) continue;
    const req = isReq(name);
    for (const [prop, op] of Object.entries<any>(os.properties)) {
      const np = ns.properties?.[prop], k = `${prefix}${name}.${prop}`;
      if (!np) { breaking.push(`${k}: поле удалено`); continue; }
      annotationChanges(k, op, np, breaking, compatible);
      // в снимке до 1.73 x-normalized нет вовсе: появление поля — новая запись прежнего правила, а не его изменение
      const after = op['x-normalized'] && JSON.stringify(op['x-normalized']) !== JSON.stringify(np['x-normalized']);
      if (shape(op) === shape(np) && (limits(op) !== limits(np) || after)) compatible.push(`${k}: ограничения ввода изменились`);
      if (shape(op) !== shape(np)) {
        const looser = req ? types(np).includes('null') && !types(op).includes('null') : false;
        if (looser && shape({ ...op, type: undefined }) === shape({ ...np, type: undefined })) compatible.push(`${k}: может быть null`);
        else breaking.push(`${k}: тип изменился`);
      }
      // allowed — какие команды можно вызвать сейчас: клиент ищет в списке знакомые; новая команда его не ломает
      const allowedList = prop === 'allowed' && np.readOnly && np.type === 'array';
      const ov = previousValues(op, np) ?? op.items?.enum ?? [], nv = np.enum ?? np.items?.enum ?? [];
      const removed = ov.filter((v: unknown) => !nv.includes(v));
      const added = nv.filter((v: unknown) => !ov.includes(v));
      // @oneOf сузил значения параметра: сервер их и так отклонял — ограничение ввода, а не смена типа
      if (removed.length && req && np['x-one-of']) compatible.push(`${k}: ограничения ввода изменились (допустимы ${nv.join(', ')})`);
      else if (removed.length) breaking.push(`${k}: удалены значения ${removed.map(String).join(', ')}`);
      if (added.length) (req || allowedList ? compatible : breaking).push(`${k}: новые значения ${added.map(String).join(', ')}`);   // в ответе: клиент может их не знать
      if (req && !os.required?.includes(prop) && ns.required?.includes(prop)) breaking.push(`${k}: стало обязательным`);
      if (req && os.required?.includes(prop) && !ns.required?.includes(prop)) compatible.push(`${k}: стало необязательным`);
    }
    for (const prop of Object.keys(ns.properties ?? {})) if (!os.properties[prop]) {
      const k = `${prefix}${name}.${prop}`;
      if (req && ns.required?.includes(prop)) breaking.push(`${k}: новое обязательное поле запроса`);
      else compatible.push(`${k}: новое поле`);
    }
  }
}

// ---------- CLI ----------
// профиль читает сама команда: другим (explain, diff) отсюда нужны только функции сравнения, а о профиле они отчитаются сами
if (import.meta.main) shortInputErrors();
const MIG = migrationsOf(import.meta.main ? loadProfile() : {}), DIR = MIG.dir, SNAP = `${DIR}/snapshot.json`, NEXT = `${DIR}/next.yaml`;   // storage.migrations.dir
const readJSON = (p: string) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : undefined);

// Формат migrations/snapshot.json. Снимки без номера (до 1.1.0) читаются как прежние: rel приводит upgradeRel.
// Изменение формата в 1.x — с приведением здесь; неизвестный номер — ошибка до планирования миграции.
export const SNAPSHOT_FORMAT = 1;
export function readSnapshot(path: string) {
  if (!existsSync(path)) return undefined;
  let snap;
  try { snap = JSON.parse(readFileSync(path, 'utf8')); }
  catch (e) { throw new Error(`${path}: снимок миграций не читается как JSON: ${(e as Error).message}`); }
  if (!snap || typeof snap !== 'object' || Array.isArray(snap)) throw new Error(`${path}: снимок миграций повреждён — ожидался объект JSON`);
  if (snap.format !== undefined && snap.format !== SNAPSHOT_FORMAT)
    throw new Error(`${path}: неизвестный формат снимка миграций ${JSON.stringify(snap.format)} — нужна версия инструментов, которая его записала`);
  if (snap.rel) snap.rel = upgradeRel(snap.rel);
  return snap;
}

export function current() {
  const rel = readJSON('out/model.rel.json');
  if (rel) delete rel._comment;
  const ir = readJSON('out/model.ir.json');
  return { rel: rel as Rel | undefined, openapi: readJSON(goPath('api/zz_openapi.json')), events: readJSON(goPath('kafka/zz_asyncapi.json')) ?? (ir && localEvents(ir, loadProfile())) };
}

// Миграции таблиц impl/ (первая строка — IMPL_MARK): SQL пишет человек/агент, применяются в той же цепочке.
// Модель их не видит; проверяется только, что они не трогают таблицы модели.
export const IMPL_MARK = '-- impl:';
const SERVICE_TABLES = ['outbox', 'schema_migrations', 'notifications', 'notification', 'journal', 'auth_session'];
export function implTables(sql: string): string[] {
  const noComments = sql.replace(/--.*$/gm, '');
  const re = /\b(?:CREATE\s+(?:UNLOGGED\s+)?TABLE(?:\s+IF\s+NOT\s+EXISTS)?|ALTER\s+TABLE(?:\s+IF\s+EXISTS)?|DROP\s+TABLE(?:\s+IF\s+EXISTS)?|(?:CREATE\s+(?:UNIQUE\s+)?INDEX[^;]*?\bON)|INSERT\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE(?:\s+TABLE)?)\s+(?:ONLY\s+)?"?([a-z_][a-z0-9_]*)"?/gi;
  return [...new Set([...noComments.matchAll(re)].map(m => m[1].toLowerCase()))].sort();
}
export function implProblems(files: { name: string; sql: string }[], rel: Rel | undefined): string[] {
  const model = new Set([...(rel?.tables ?? []).map(t => t.name), ...SERVICE_TABLES]);
  const out: string[] = [];
  for (const f of files) for (const t of implTables(f.sql))
    if (model.has(t)) out.push(`migrations/${f.name}: таблица ${t} — ${SERVICE_TABLES.includes(t) ? 'служебная' : 'из модели'}; миграции impl/ ведут только свои таблицы (модель — specscript evolve)`);
  return out;
}
const implFiles = () => existsSync(DIR) ? readdirSync(DIR).filter(f => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort()
  .map(f => ({ name: f, sql: readFileSync(`${DIR}/${f}`, 'utf8') })).filter(f => f.sql.startsWith(IMPL_MARK)) : [];

// unrecorded — в снимке до 1.26 событий без Kafka нет: сравнивать не с чем, это не изменение модели
export function plan(): Plan & { first: boolean; same: boolean; unrecorded?: boolean; decisions: Decisions } {
  const snap = readSnapshot(SNAP), cur = current(), unrecorded = !!snap && !snap.events && (cur.events as any)?.delivery === 'outbox';
  if (unrecorded) cur.events = undefined;
  const decisions: Decisions = existsSync(NEXT) ? parseYamlExact(readFileSync(NEXT, 'utf8')) ?? {} : {};
  if (!snap) return { first: true, same: false, decisions, sql: cur.rel ? [schemaSQL(cur.rel)] : [], problems: [], api: { breaking: [], compatible: [] } };
  // порядок ключей не важен: он зависит от порядка ссылок в модели, а не от контракта
  const canon = (v: any): any => Array.isArray(v) ? v.map(canon)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
  // описание API (info.description) — документация, не контракт
  // Пояснения — не контракт: строковые description и summary на любом уровне (поле модели с именем description —
  // объект схемы, оно остаётся) и requestBody.required — он следует из обязательных полей схемы тела, их сравнение
  // остаётся. Новое пояснение генератора не требует evolve --write (ревью 1.10.0: тело POST).
  const noDoc = (v: any): any => Array.isArray(v) ? v.map(noDoc) : !v || typeof v !== 'object' ? v
    : Object.fromEntries(Object.entries(v).filter(([k, x]) => !((k === 'description' || k === 'summary') && typeof x === 'string'))
      .map(([k, x]) => [k, k === 'requestBody' && x && typeof x === 'object' ? noDoc({ ...(x as any), required: undefined }) : noDoc(x)]));
  for (const k of ['openapi', 'events'] as const) {
    for (const [name, schema] of Object.entries<any>(snap[k]?.components?.schemas ?? {})) {
      const next = cur[k]?.components?.schemas?.[name];
      for (const [field, old] of Object.entries<any>(schema.properties ?? {})) {
        if (Array.isArray(old?.enum)) old.enum = previousValues(old, next?.properties?.[field]);
      }
    }
  }
  // отметки обязательных полей структуры (1.49.1): в прежнем снимке их нет — сами по себе это не изменение модели
  const marks = (r: any) => r?.tables.flatMap((t: Table) => t.columns).filter((c: Column) => c.struct) ?? [];
  const unmarked = !marks(snap.rel).length && marks(cur.rel).length, relOf = structuredClone(cur.rel);
  if (unmarked) for (const c of marks(relOf)) delete c.struct;
  // x-normalized (1.73) в снимках прежних версий нет: обновление инструментов — не изменение контракта
  const before173 = !JSON.stringify(snap.openapi ?? {}).includes('"x-normalized"');
  const known = (v: any): any => !before173 || !v || typeof v !== 'object' ? v : Array.isArray(v) ? v.map(known)
    : Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'x-normalized').map(([k, x]) => [k, known(x)]));
  // хранилище у @file и ответ 408 (1.98) — так же
  const before198 = !Object.values<any>(snap.openapi?.paths ?? {}).some(p => Object.values<any>(p).some(o => o?.['x-file']?.resource));
  const files = (api: any): any => !before198 || !api?.paths ? api : { ...api, paths: Object.fromEntries(Object.entries<any>(api.paths).map(([p, ops]) =>
    [p, Object.fromEntries(Object.entries<any>(ops).map(([m, o]) => {
      if (!o?.['x-file']) return [m, o];
      const { resource: _r, ...file } = o['x-file'], { 408: _s, ...responses } = o.responses;
      return [m, { ...o, 'x-file': file, responses }];
    }))])) };
  const same = (['rel', 'openapi', 'events'] as const).every(k => JSON.stringify(canon(noDoc(snap[k]))) === JSON.stringify(canon(noDoc(k === 'rel' ? relOf : k === 'openapi' ? files(known(cur[k])) : cur[k]))));
  const schema = snap.rel && cur.rel ? planSchema(snap.rel, cur.rel, decisions) : { sql: [], problems: [] };
  const http = planApi(snap.openapi, cur.openapi), events = planEvents(snap.events, cur.events);
  const api = { breaking: [...http.breaking, ...events.breaking], compatible: [...http.compatible, ...events.compatible] };
  const accepted = decisions.api?.breaking ?? [];
  const problems = [...schema.problems,
    ...api.breaking.filter(b => !accepted.includes(b)).map(b => `API несовместимо: ${b} — если так и нужно → api: { breaking: ["${b}"] }`),
    ...accepted.filter(a => !api.breaking.includes(a)).map(a => `next.yaml: api.breaking "${a}" — такого изменения нет`)];
  // recreate: DROP … CASCADE снимает и внешние ключи таблиц impl/ на таблицы модели и служебные — модель их не вернёт
  const notes: string[] = [];
  if (decisions.recreate && schema.sql.length && snap.rel) {
    const dropped = new Set([...snap.rel.tables.map((t: Table) => t.name), ...SERVICE_TABLES]);
    for (const f of implFiles()) for (const m of f.sql.replace(/--.*$/gm, '').matchAll(/\bREFERENCES\s+(?:\w+\.)?"?(\w+)"?/gi))
      if (dropped.has(m[1].toLowerCase())) notes.push(`migrations/${f.name}: внешний ключ на ${m[1].toLowerCase()}`);
  }
  const lost = [...new Set(notes)];
  if (lost.length) schema.sql[0] = `-- ВНИМАНИЕ: DROP … CASCADE снимает внешние ключи таблиц impl/ (${lost.join('; ')}) — верните их миграцией impl/ (specscript evolve --impl <имя>)\n` + schema.sql[0];
  return { first: false, same, ...(unrecorded ? { unrecorded } : {}), decisions, sql: schema.sql, problems, api, ...(lost.length ? { notes: lost } : {}) };
}

const UNRECORDED = `события в ${SNAP} ещё не записаны, их изменения не проверяются: specscript evolve --write events (SQL не будет)`;
if (import.meta.main) {
  const args = process.argv.slice(2);
  // Формат снимка — до любой записи, в том числе миграции impl/: в каталог чужого формата не пишем.
  try { readSnapshot(SNAP); }
  catch (e) { console.log(`✖ ${(e as Error).message}`); process.exit(1); }
  if (args[0] === '--impl') {
    // миграция таблиц impl/: следующий номер цепочки, SQL — руками; снимок модели не меняется
    const name = args[1];
    if (!name || !/^[a-z0-9_]+$/.test(name)) { console.log('✖ имя миграции: латиница, цифры, _ (например auth_tables)'); process.exit(1); }
    mkdirSync(DIR, { recursive: true });
    const num = String(readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).length + 1).padStart(4, '0');
    const head = `${IMPL_MARK} таблицы impl/ (не модель). Пишется руками; применяется по порядку вместе с миграциями модели.\n` +
      `-- Только свои таблицы: таблицы модели меняет specscript evolve. Уже применённую миграцию не правят — новая: specscript evolve --impl <имя>.\n` +
      `-- Пишите повторно применимо: CREATE … IF NOT EXISTS, DROP … IF EXISTS, ADD COLUMN IF NOT EXISTS.\n`;
    writeFileSync(`${DIR}/${num}_${name}.sql`, MIG.goose ? head + `-- Тело функции ($$ … $$) — между «-- +goose StatementBegin» и «-- +goose StatementEnd».\n-- +goose Up\n\n` : head + '\n');
    console.log(`Записано: ${DIR}/${num}_${name}.sql — допишите SQL`);
    process.exit(0);
  }
  const ip = implProblems(implFiles(), current().rel);
  if (ip.length) { console.log(`✖ миграции impl/:\n${ip.map(x => '  ' + x).join('\n')}`); process.exit(1); }
  let p: ReturnType<typeof plan>;
  try { p = plan(); }
  catch (e) { console.log(`✖ ${(e as Error).message}`); process.exit(1); }
  if (args[0] === '--check') {
    if (p.first) {
      // новый проект: пока в модели нет агрегатов, миграциям нечего фиксировать
      if (!Object.keys(readJSON('out/model.ir.json')?.aggregates ?? {}).length) { console.log('миграций пока нет: в модели нет агрегатов'); process.exit(0); }
      console.log(`✖ нет ${SNAP}: первая миграция — specscript evolve --write init`); process.exit(1);
    }
    if (!p.same) {
      console.log('✖ модель изменилась после последней миграции — specscript evolve (план), затем specscript evolve --write <имя>');
      for (const s of p.sql) console.log('  ' + s.split('\n')[0]);
      for (const b of [...p.api.breaking, ...p.api.compatible]) console.log('  API: ' + b);
      process.exit(1);
    }
    const n = existsSync(DIR) ? readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).length : 0, ni = implFiles().length;
    console.log(`схема, API и события совпадают со снимком (миграций: ${n}${ni ? `, из них impl/: ${ni}` : ''})${p.unrecorded ? `\n${UNRECORDED}` : ''}`);
    process.exit(0);
  }

  if (p.same && !(p.unrecorded && args[0] === '--write')) { console.log(p.unrecorded ? `изменений нет\n${UNRECORDED}` : 'изменений нет'); process.exit(0); }
  if (p.sql.length) console.log(`Схема (${p.first ? 'первая миграция — вся схема' : 'SQL миграции'}):\n${p.sql.map(s => '  ' + s.replace(/\n/g, '\n  ')).join('\n')}`);
  else console.log(p.problems.length ? 'Схема: план не построен — сначала решения ниже' : 'Схема: без изменений');
  // устанавливаемые клиенты (profile.yaml: clients — всё, кроме web) обновляются не сразу: старые версии живут дольше сайта
  const prof = loadProfile(), cl = prof.clients ?? prof.project?.clients;   // clients — в корне профиля или в project
  if (cl !== undefined && (!Array.isArray(cl) || cl.some(x => typeof x !== 'string'))) { console.log('✖ profile.yaml: clients — список имён клиентов, например [web, android]'); process.exit(1); }
  const installed = (cl ?? []).filter(x => x !== 'web');
  if (p.api.breaking.length) console.log(`API — несовместимо${installed.length ? ` (старые версии приложения перестанут работать, пока не обновятся: ${installed.join(', ')})` : ''}:\n` +
    `${p.api.breaking.map(b => '  ✖ ' + b).join('\n')}`);
  if (p.api.compatible.length) console.log(`API — совместимо:\n${p.api.compatible.map(b => '  + ' + b).join('\n')}`);
  if (p.notes?.length) console.log(`\n` +
    `⚠ recreate удалит таблицы через CASCADE и вместе с ними снимет внешние ключи таблиц impl/ — модель их не вернёт:\n` +
    `${p.notes.map(x => '  ! ' + x).join('\n')}\n` +
    `  После этой миграции добавьте их заново: specscript evolve --impl <имя>`);
  if (p.problems.length) {
    console.log(`\nНужны решения (${NEXT}):\n${p.problems.map(x => '  ? ' + x).join('\n')}`);
    process.exit(1);
  }
  if (args[0] !== '--write') { console.log('\nЗаписать: specscript evolve --write <имя>'); process.exit(0); }

  const name = args[1];
  if (!name || !/^[a-z0-9_]+$/.test(name)) { console.log('✖ имя миграции: латиница, цифры, _ (например add_currency)'); process.exit(1); }
  mkdirSync(DIR, { recursive: true });
  const n = readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).length + 1;
  const num = String(n).padStart(4, '0');
  if (p.sql.length) {
    const why = existsSync(NEXT) ? readFileSync(NEXT, 'utf8').trim().split('\n').map(l => '-- ' + l).join('\n') + '\n\n' : '';
    const head = `-- Миграция ${num}: ${name}. Сгенерирована specscript evolve; после записи — исходник, можно править руками.\n` +
      `${RERUN_MARK}: каждый оператор можно выполнить ещё раз без ошибки (тест миграций это проверяет).\n` +
      (p.first || p.decisions.recreate ? `-- По таблицам: у каждой — комментарии, индексы, последовательности, ограничения; внешний ключ — у той из двух таблиц, что создаётся позже.\n` : '') +
      `${why ? '-- Решения (migrations/next.yaml):\n' + why : '\n'}`;
    // схема целиком (первая миграция, recreate) — по таблицам: у таблицы рядом её комментарии, индексы, ограничения, ключи
    const whole = p.first || !!p.decisions.recreate;
    const body = whole ? formatSQL(groupByTable(rerunnable(p.sql.join('\n') + '\n'))) : rerunnable(p.sql.join('\n') + '\n');
    writeFileSync(`${DIR}/${num}_${name}.sql`, MIG.goose ? goose(head, body) : head + body);
    console.log(`Записано: ${DIR}/${num}_${name}.sql`);
  }
  const cur = current();
  writeFileSync(SNAP, JSON.stringify({ _comment: 'Состояние модели после последней миграции. Пишет specscript evolve --write.', format: SNAPSHOT_FORMAT, migration: p.sql.length ? n : n - 1, ...cur }, null, 2) + '\n');
  if (existsSync(NEXT)) rmSync(NEXT);
  console.log(`Записано: ${SNAP}`);
}
