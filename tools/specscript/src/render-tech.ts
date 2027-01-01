// Технический читаемый вид: out/schema.md (таблицы Postgres из модели), out/api.md (HTTP-контракт из OpenAPI),
// out/README.md — общее содержание всех документов out/*.md.
//   schema.md — по реляционной модели (src/rel.ts), той же, из которой пишутся zz_schema.sql и миграции;
//   api.md    — по go/api/zz_openapi.json (пишет emit-http.ts при gen) и маршрутам модели (src/http.ts) — названия из @label.
// Запуск: node src/render-tech.ts  (после npm run ir; api.md — после gen)

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { loadIR, loadScenarios } from './lib.ts';
import { BUILTIN_ERROR_STATUS } from './builtin-errors.ts';
import { buildRel, loadProfile, sqlDirOf, keyOf, refSqlType, type Column, type Table, goPath } from './rel.ts';
import { httpEnabled, httpRoutes } from './http.ts';
import { UPLOADS_PATH } from './files.ts';
import { GENERATION, checkName, fkName, indexName, sqlType, uniqueName } from './ddl.ts';
import { chapterKey } from './reading/book.ts';
import { erEdges, erTables, MARK_ER } from './reading/model-views.ts';
import { sectionOf, storageNavigation } from './reading/navigation.ts';
import { shortInputErrors } from './diagnostics.ts';
import { projectProcesses } from './event-process.ts';
import { processesMarkdown } from './reading/processes.ts';
import { readdirSync } from 'node:fs';

shortInputErrors();
const ir: any = loadIR('out/model.ir.json');
const profile = loadProfile();
const labels: Record<string, string> = ir.labels ?? {};
const L = (key: string, fallback = key.split('.').pop()!) => labels[key] ?? fallback;
const code = (s: string) => '`' + s + '`';
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const withCode = (label: string, name: string) => (label === name ? code(name) : `${label} · ${code(name)}`);
const toTop = '[↑ к содержанию](#содержание)';
const HEAD = (src: string) => `<!-- Сгенерировано из ${src} командой specscript render / gen. Не редактировать. -->`;
const docs: { file: string; title: string; about: string; toc?: string[] }[] = [];

// ---------- schema.md ----------
if (profile.storage?.kind === 'postgres') {
  const rel = buildRel(ir, profile);
  const { ownersOf } = storageNavigation(rel, L);
  const physicalTables = erTables(rel);
  const VERSION_COL = rel.versionColumn ?? 'version';   // storage.versionColumn — как в DDL (R58)
  const aggL = (t: Table) => L(t.aggregate, t.aggregate);
  // поле модели, которое хранит колонка: у корня — поле агрегата, у списка — поле элемента
  const fieldOf = (t: Table, c: Column) => {
    if (c.partRef) return `строка части ${c.partRef}`;
    if (c.default !== undefined && !c.path.length) return '—';
    const owner = t.role === 'list' ? t.elem?.model : t.aggregate;
    if (t.role === 'list' && !t.elem?.model) return `${L(`${t.aggregate}.${t.field}`, t.field)} (значение)`;
    const [f, ...rest] = c.path;
    return `${L(`${owner}.${f}`, f)} ${code(c.path.join('.'))}` + (rest.length ? '' : '');
  };
  const typeOf = (c: Column) => sqlType(c);
  const rules = (t: Table, c: Column) => [
    !t.hosted && physicalTables.find(x => x.table.name === t.name)?.primary.includes(c.name) ? '**первичный ключ**' : '',   // как DDL (R58)
    c.check ? `одно из: ${c.check.map(v => `«${c.enum ? L(`${c.enum}.${v}`, v) : v}» ${code(v)}`).join(', ')} — ${code(checkName(t.name, c.name))}` : '',
    c.references ? `ссылка → [${c.references}](#t-${c.references}) — ${code(fkName(t.name, c.name))}` : '',
    c.default !== undefined ? `по умолчанию ${code(c.default)}` : '',
    ...(t.unique ?? []).filter(u => u.columns.length === 1 && u.columns[0] === c.name).map(u => `**уникально**${u.error ? ` (иначе ${L(u.error, u.error)})` : ''}`),
  ].filter(Boolean).join('; ');

  const toc: string[] = [], body: string[] = [];
  // диаграмма связей: таблицы и внешние ключи (списки — к своему агрегату)
  const er = ['```mermaid', 'erDiagram', `  ${MARK_ER}`];   // метка: в HTML — карточки таблиц (reading/model-views.ts)
  for (const e of erEdges(rel, L)) er.push(`  ${e.parent} ${e.optional ? '|o' : '||'}--${e.unique ? 'o|' : 'o{'} ${e.child} : "${e.label}"`);
  for (const { table: t, columns } of physicalTables) er.push(`  ${t.name} {`, ...columns.map(c => `    ${c.type} ${c.name}${c.key ? ' ' + c.key : ''}`), '  }');
  er.push('```');
  function memberName(t: Table) { return rel.tables.find(r => r.role === 'member' && r.aggregate === t.aggregate)!.name; }
  function rootOf(t: Table) { return rel.tables.find(r => r.role === 'root' && r.aggregate === t.aggregate)!; }
  function rootName(t: Table) { return rel.tables.find(r => r.role === 'root' && r.aggregate === t.aggregate)!.name; }

  rel.tables.forEach((t, i) => {
    const n = `${i + 1}`;
    const mf = (x: Table) => Object.entries(rel.tables.find(r => r.role === 'member' && r.aggregate === x.aggregate)!.members!.fields);
    const what = t.role === 'root' ? `${aggL(t)} — ${code(t.aggregate)}`
      : t.role === 'part' ? `${aggL(t)}: часть (поля ${t.columns.map(c => code(c.path.join('.'))).join(', ')})`
      : t.role === 'member' ? `${aggL(t)}: члены — списки ${mf(t).map(([f]) => `«${L(`${t.aggregate}.${f}`, f)}»`).join(', ')}`
      : t.role === 'memberRole' ? `${aggL(t)}: роли членов` : `${aggL(t)}: список «${L(`${t.aggregate}.${t.field}`, t.field!)}» — ${code(`${t.aggregate}.${t.field}`)}`;
    // гость (hostedIn) — раздел о его колонках в таблице хозяина: свой якорь, у хозяина прежний t-<таблица> (R58)
    const anchor = sectionOf(t);
    toc.push(`- [${n}. ${t.name}](#${anchor}) — ${what}`);
    body.push(`<a id="${anchor}"></a>\n\n## ${n}. ${code(t.name)} — ${what}`);
    if (!t.hosted) body.push(ownersOf(t.name, 'model.md'));
    if (t.role === 'part') {
      const ref = rel.tables.find(r => r.role === 'root' && r.aggregate === t.aggregate)!.columns.find(c => c.partRef === t.name)!;
      body.push(`Строка — часть агрегата «${aggL(t)}» один к одному: на неё ссылается [${rootName(t)}](#t-${rootName(t)}).${code(ref.name)}.`);
      body.push(['| Колонка | Тип | Пусто | Поле модели | Ограничения |', '| --- | --- | --- | --- | --- |', '| `id` | bigint | нет | — | **первичный ключ** |',
        ...t.columns.map(c => `| ${code(c.name)} | ${typeOf(c)} | ${c.nullable ? 'да' : 'нет'} | ${cell(fieldOf(t, c))} | ${cell(rules(t, c))} |`)].join('\n'));
      return;
    }
    if (t.role === 'member' || t.role === 'memberRole') {
      const fields = mf(t), m = rel.tables.find(r => r.role === 'member' && r.aggregate === t.aggregate)!;
      body.push(t.role === 'member'
        ? `Строка — член агрегата ([${rootName(t)}](#t-${rootName(t)})): пара «агрегат + ${code(m.members!.memberColumn)}» не повторяется. Член без ролей удаляется.`
        : `Строка — роль члена ([${memberName(t)}](#t-${memberName(t)})); роль у члена — один раз${m.members!.pos ? ', `pos` — порядок в списке' : ''}. Список модели — члены с этой ролью: ${fields.map(([f, c]) => `${code(c)} — «${L(`${t.aggregate}.${f}`, f)}»`).join(', ')}.`);
      body.push(['| Колонка | Тип | Пусто | Поле модели | Ограничения |', '| --- | --- | --- | --- | --- |',
        ...(t.role === 'member' ? ['| `id` | bigint | нет | — | **первичный ключ** |', `| ${code(t.parentColumn!)} | ${refSqlType(rootOf(t))} | нет | — | ссылка → [${rootName(t)}](#t-${rootName(t)}), удаление каскадом |`]
          : [`| ${code(t.parentColumn!)} | bigint | нет | — | **первичный ключ**, ссылка → [${memberName(t)}](#t-${memberName(t)}), удаление каскадом |`]),
        ...t.columns.map(c => `| ${code(c.name)} | ${typeOf(c)} | нет | ${t.role === 'member' ? 'элемент списков' : 'какой список'} | ${cell(rules(t, c))} |`)].join('\n'));
      return;
    }
    body.push(t.hosted
      ? `Гость (\`hostedIn\`): «${aggL(t)}» ([в модели](model.md#${t.aggregate.toLowerCase()})) — колонки в строке [${t.name}](#t-${t.name}) агрегата «${L(t.hosted.host, t.hosted.host)}», ключ строки — ключ хозяина.`
      : t.role === 'root'
      ? `\`${VERSION_COL}\` — версия для оптимистической блокировки (ETag в API).`
      : `Строка — элемент списка, по порядку \`pos\`; удаляется вместе с агрегатом ([${rootName(t)}](#t-${rootName(t)})).`);
    const sys: string[] = t.role === 'root'
      ? [`| \`${t.hosted?.version ?? VERSION_COL}\` | bigint | нет | — | версия записи, ${t.extras?.some(x => x.kind === 'column') ? 'начинается со случайного числа' : '\`DEFAULT 0\`'} |`,
        ...(t.extras?.some(x => x.kind === 'column') ? [`| \`${GENERATION}\` | bigint | нет | — | номер создания: случайный, правки его не меняют; у занявшей id стёртой — другой |`] : [])]
      : [`| \`${t.parentColumn}\` | ${refSqlType(rootOf(t))} | нет | — | ссылка → [${rootName(t)}](#t-${rootName(t)}), удаление каскадом, **первичный ключ** вместе с \`pos\` |`,
         `| \`pos\` | integer | нет | — | порядок в списке, **первичный ключ** |`];
    body.push(['| Колонка | Тип | Пусто | Поле модели | Ограничения |', '| --- | --- | --- | --- | --- |',
      ...(t.role === 'root' && !t.hosted && keyOf(t).surrogate ? ['| `id` | bigint | нет | — | **первичный ключ** (суррогатный, выдаёт база) |'] : []),
      ...t.columns.filter(c => !(t.hosted && c.hostKey)).map(c => `| ${code(c.name)} | ${typeOf(c)} | ${c.nullable || t.hosted ? 'да' : 'нет'} | ${cell(fieldOf(t, c))} | ${cell(rules(t, c))} |`), ...sys].join('\n'));
    const ix = [...t.indexes.map(cols => `- ${code(indexName(t.name, cols))} — поиск по ${cols.map(code).join(', ')}`),
      ...(t.unique ?? []).map(u => `- ${code(uniqueName(t.name, u.columns))} — **уникально** ${u.columns.map(code).join(', ')}; нарушение — ошибка «${L(u.error, u.error)}»`)];
    for (const x of t.extras ?? []) if (x.kind !== 'column') ix.push(`- ${code(x.name)} — ${x.kind === 'unique' ? `**уникально** (нарушение — ошибка «${L(x.error!, x.error!)}»)` : x.kind === 'check' ? 'проверка' : x.kind === 'sequence' ? 'последовательность номеров' : x.kind === 'seed' ? 'строки справочника' : 'поиск'}: ${code(x.create.replace(/^.*? ON \w+ |^ALTER TABLE \w+ ADD CONSTRAINT \w+ /, '').replace(/;$/, ''))}`);
    if (ix.length) body.push(`**${t.extras?.length ? 'Индексы и ограничения' : 'Индексы'}:**\n` + ix.join('\n'));
    if (t.noDelete) body.push('**Строки не удаляются** (`@noDelete`): триггеры `specscript_no_delete` и `specscript_no_truncate` запрещают DELETE и TRUNCATE.');
    body.push(toTop);
  });
  const outbox = rel.tables.length + 1;
  toc.push(`- [${outbox}. outbox](#t-outbox) — служебная: события до отправки`);
  body.push(`<a id="t-outbox"></a>\n\n## ${outbox}. ${code('outbox')} — служебная`,
    'События команд записываются в той же транзакции, что и агрегат, и потом отправляются (outbox). ' +
    'Колонки: `id` bigserial, `name` — имя события, `aggregate`, `aggregate_id`, `data` jsonb, `created_at`. ' +
    'Ещё одна служебная — `schema_migrations` (применённые миграции). Таблицы `impl/` — в миграциях с `-- impl:`, модель их не описывает.', toTop);
  if (rel.sql) {
    const SD = sqlDirOf();   // storage.sqlDir; ссылки — из out/
    toc.push(`- [SQL-дополнения](#t-sql) — ${Object.keys(rel.sql).map(f => code(`${SD}/${f}`)).join(', ')}`);
    body.push(`<a id="t-sql"></a>\n\n## SQL-дополнения`,
      'То, что модель не выражает (индексы по выражению, представления, триггеры, права ролей, начальные строки), — файлами на чистом SQL рядом с моделью. ' +
      'Выполняются после создания таблиц модели, по порядку имён; изменение файла — миграция с его текстом.',
      Object.entries<string>(rel.sql).map(([f, text]) => `- [${code(`${SD}/${f}`)}](../${SD}/${f}) — операторов: ${text.replace(/--.*$/gm, '').split(';').filter(x => x.trim()).length}`).join('\n'), toTop);
  }
  if (rel.journal) {
    toc.push(`- [journal](#t-journal) — служебная: журнал действий`);
    body.push(`<a id="t-journal"></a>\n\n## ${code('journal')} — служебная`,
      'Журнал действий (`profile.yaml: journal: true`): каждая команда в своей транзакции пишет, кто (`actor_id`, `actor_role`), какой командой (`command`), ' +
      'над каким объектом (`aggregate`, `aggregate_id`), с каким итогом (`outcome`: `ok` или код отказа), что изменилось (`changes`: поле → было и стало), ' +
      'какие события (`events`) и что создано (`created`). Отказ по правилу — отдельной записью. Триггеры запрещают UPDATE, DELETE и TRUNCATE.', toTop);
  }
  if (rel.notifications) {
    toc.push(`- [${outbox + 1}. notifications](#t-notifications) — служебная: уведомления участникам`);
    body.push(`<a id="t-notifications"></a>\n\n## ${outbox + 1}. ${code(rel.notificationsTable ?? 'notifications')} — служебная`,
      'Уведомления участникам ([правила](model.md#уведомления)) записываются в той же транзакции, что и изменения команды. ' +
      'Колонки: `id` bigserial — постоянный номер, `seq` — курсор (растёт при записи и при снятии), `recipient` — id участника, `event` — имя события, ' +
      '`text`, `link`, `key` — ключ для снятия, `withdrawn` — снято, `created_at`. Индексы: (`recipient`, `seq`) — «мои после курсора», (`key`) — снятие.', toTop);
  }
  if (rel.authSessions) {
    toc.push('- [auth_session](#t-auth_session) — служебная таблица сессий');
    body.push('<a id="t-auth_session"></a>\n\n## `auth_session` — служебная таблица сессий',
      'Ключ сессии, данные и срок действия.', toTop);
  }
  writeFileSync('out/schema.md', [HEAD('модели (tsp/) и profile.yaml'), '# Реляционная схема (PostgreSQL)',
    'В описании каждой таблицы модели есть ссылки на её агрегаты. Один агрегат может занимать несколько таблиц, а несколько агрегатов могут делить одну строку. ' +
    'SQL хранится в `' + goPath('pg/zz_schema.sql') + '`. ' +
    (rel.schema ? `Все таблицы находятся в схеме БД \`${rel.schema}\` (подключение через \`pg.Open\`). ` : '') +
    'Изменения схемы — в миграциях `migrations/` (`specscript evolve`). Описание полей и правил — в [модели](model.md).',
    '<a id="содержание"></a>\n\n## Содержание', toc.join('\n'), '**Связи:**', er.join('\n'), ...body].join('\n\n') + '\n');
  docs.push({ file: 'schema.md', title: 'Реляционная схема', about: `таблицы PostgreSQL, включая служебные — ${physicalTables.length}`, toc });
} else if (existsSync('out/schema.md')) rmSync('out/schema.md');

// ---------- api.md ----------
const OPENAPI = goPath('api/zz_openapi.json');
if (httpEnabled(profile) && existsSync(OPENAPI)) {
  const o = JSON.parse(readFileSync(OPENAPI, 'utf8'));
  const routes = httpRoutes(ir);
  const schemas: Record<string, any> = o.components?.schemas ?? {};
  const refName = (r: string) => r.split('/').pop()!;
  const typeText = (s: any): string => {
    if (!s) return '—';
    if (s.$ref) return `[${refName(s.$ref)}](#s-${refName(s.$ref).toLowerCase()})`;
    if (s.allOf) return s.allOf.map(typeText).join(' + ');
    const types: string[] = Array.isArray(s.type) ? s.type : [s.type];
    const nul = types.includes('null');
    const t = types.filter(x => x && x !== 'null')[0];
    const base = t === 'array' ? `список: ${typeText(s.items)}` : t === 'integer' ? (s['x-scale'] ? `целое: значение × ${10 ** s['x-scale']}` : 'целое') : t === 'boolean' ? 'да/нет' : t === 'object' ? 'объект'
      : t === 'string' ? (s.format === 'date' ? 'дата' : s.format === 'int64-decimal' ? `целое int64 десятичной строкой${s['x-scale'] ? `: значение × ${10 ** s['x-scale']}` : ''}` : 'строка') : t ?? '—';
    return base + (s.enum ? ` (${s.enum.filter((v: any) => v !== null).map(code).join(', ')})` : '') + (nul ? ', может быть null' : '');
  };
  const props = (s: any) => {
    const req = new Set<string>(s.required ?? []);
    return ['| Поле | Тип | Обязательно | Описание |', '| --- | --- | --- | --- |',
      ...Object.entries<any>(s.properties ?? {}).map(([p, ps]) => `| ${code(p)} | ${cell(typeText(ps))} | ${req.has(p) ? 'да' : 'нет'} | ${cell([ps.readOnly ? 'только чтение' : '', ps.description ?? ''].filter(Boolean).join('; '))} |`)].join('\n');
  };
  // операция → что в модели: команда или представление (по методу и пути), чтение по id
  const what = (m: string, p: string): { agg?: string; label: string; link?: string; roles?: string[] } => {
    const c = [...routes.commands, ...routes.impl, ...routes.files].find(r => m === 'post' && r.path === p);
    if (c) return { agg: c.agg, label: L(`${c.agg}.${c.cmd}`, c.cmd), link: `model.md#${c.cmd.toLowerCase()}`, roles: ir.aggregates[c.agg].commands[c.cmd].actors };
    const v = routes.views.find(r => m === 'get' && (r.path === p || r.path + '/count' === p));
    if (v) return { agg: v.agg, label: L(`${v.agg}.${v.view}`, v.view) + (p === v.path ? '' : ' · количество'), link: `model.md#${v.view.toLowerCase()}`, roles: ir.aggregates[v.agg].views[v.view].actors };
    const agg = Object.entries(routes.bases).find(([, b]) => p === `${b}/{id}`)?.[0];
    if (agg && m === 'get') { const rd = ir.aggregates[agg].read; return { agg, label: `${L(agg, agg)} по id`, link: `model.md#${agg.toLowerCase()}`, roles: rd?.none ? [] : rd?.actors ?? ir.actors.filter((x: string) => x !== 'System') }; }
    const own = Object.entries(routes.bases).find(([, b]) => p === `${b}/{id}/files/{file}`)?.[0];
    if (own && m === 'get') return { agg: own, label: `Файл: ${L(own, own)}`, link: `model.md#${own.toLowerCase()}`, roles: o.paths[p][m]['x-file']?.roles };
    if (o.paths[p][m]['x-notifications']) return { label: 'Уведомления участника', link: 'model.md#уведомления', roles: ir.actors.filter((x: string) => x !== 'System') };
    if (p === UPLOADS_PATH || p === `${UPLOADS_PATH}/{id}`) return { label: o.paths[p][m].summary, roles: [...new Set(routes.files.flatMap(r => ir.aggregates[r.agg].commands[r.cmd].actors as string[]))] };
    return { label: o.paths[p][m].summary ?? '' };
  };
  const who = (op: any, w?: { roles?: string[] }) => {
    if (w?.roles) return w.roles.filter(r => r !== 'System').map(r => L(`Actor.${r}`, r)).join(', ') || '—';
    const h = (op.parameters ?? []).find((x: any) => x.in === 'header' && x.schema?.enum && /actor|role/i.test(x.name));
    const roles: string[] = op['x-read']?.roles ?? h?.schema?.enum ?? [];
    return roles.map(r => L(`Actor.${r}`, r)).join(', ') || '—';
  };
  const ops: { m: string; p: string; op: any; w: ReturnType<typeof what> }[] = [];
  for (const [p, item] of Object.entries<any>(o.paths)) for (const [m, op] of Object.entries<any>(item)) ops.push({ m, p, op, w: what(m, p) });
  const groups = [...Object.keys(ir.aggregates).map(a => ({ title: L(a, a), name: a, items: ops.filter(x => x.w.agg === a) })),
    { title: 'Прочее', name: '', items: ops.filter(x => !x.w.agg) }].filter(g => g.items.length);
  const toc: string[] = [], body: string[] = [];
  const common = new Map<string, Set<string>>();
  const opId = (x: { op: any }) => `op-${String(x.op.operationId ?? '').toLowerCase()}`;
  groups.forEach((g, gi) => {
    const n = `${gi + 1}`, gid = `api-${(g.name || 'other').toLowerCase()}`;
    toc.push(`- [${n}. ${g.title}](#${gid}) — ${g.items.map(x => `[${x.m.toUpperCase()} ${x.p}](#${opId(x)})`).join(' · ')}`);
    body.push(`<a id="${gid}"></a>\n\n## ${n}. ${g.name ? withCode(g.title, g.name) : g.title}`);
    body.push(['| Метод | Путь | Что | Кто |', '| --- | --- | --- | --- |',
      ...g.items.map(x => `| ${x.m.toUpperCase()} | [${code(x.p)}](#${opId(x)}) | ${cell(x.w.label)} | ${cell(who(x.op, x.w))} |`)].join('\n'));
    g.items.forEach((x, i) => {
      const op = x.op, li: string[] = [];
      body.push(`<a id="${opId(x)}"></a>\n\n### ${n}.${i + 1}. ${x.m.toUpperCase()} ${code(x.p)} — ${x.w.label}`);
      if (x.w.link) li.push(`**В модели:** [${x.w.label}](${x.w.link})${op.summary ? ` — ${code(op.summary)}` : ''}.`);
      li.push(`**Кто:** ${who(op, x.w)}.`);
      if (op.security?.length) li.push(`**Вход:** ${op.security.map((x: any) => `[${code(Object.keys(x)[0])}](#auth)`).join(', ')}.`);
      const ps = (op.parameters ?? []).filter((q: any) => q.in === 'path' || q.in === 'query');
      if (ps.length) li.push('**Параметры:** ' + ps.map((q: any) => `${code(q.name)} (${q.in === 'path' ? 'в пути' : 'в запросе'}, ${typeText(q.schema)}${q.required ? '' : ', необязательный'})`).join('; ') + '.');
      for (const q of ps) if (q.in === 'query' && q.explode === false)
        li.push(`**Список ${code(q.name)}:** через запятую или повтором параметра. Для передачи без разделения и обрезки пробелов повторяйте ${code(q.name + '[]')} вместо ${code(q.name)}.`);
      const hs = (op.parameters ?? []).filter((q: any) => q.in === 'header');
      if (hs.length) li.push('**Заголовки:** ' + hs.map((q: any) => `${code(q.name)}${q.required ? '' : ' (необязательный)'}${q.description ? ` — ${q.description}` : ''}`).join('; ') + '.');
      const rb = op.requestBody?.content?.['application/json']?.schema;
      if (rb) {
        const schema = rb.$ref ? o.components?.schemas?.[rb.$ref.split('/').pop()] : rb;
        li.push(`**Тело:** ${typeText(rb)}${op.requestBody.required || schema?.required?.length ? '' : ' (можно пустое)'}.`);
      }
      else if (op.requestBody?.content?.['multipart/form-data']) {
        const f = op.requestBody.content['multipart/form-data'].schema?.properties ?? {};
        li.push(`**Тело:** multipart/form-data${Object.keys(f).length ? ` — ${Object.entries<any>(f).map(([k, s]) => `${code(k)}: ${s.$ref ? typeText({ $ref: s.$ref }) + ', ' : ''}${s.description ?? ''}`).join('; ')}` : ''}.`);
      }
      const resp = Object.entries<any>(op.responses ?? {});
      const ok = resp.filter(([c]) => c.startsWith('2'));
      for (const [c, r] of ok) li.push(`**Ответ ${c}:** ${r.description ?? ''}${r.content?.['application/json'] ? ` — ${typeText(r.content['application/json'].schema)}` : ''}${r.headers ? `; заголовки ${Object.keys(r.headers).map(code).join(', ')}` : ''}.`);
      const bad = resp.filter(([c]) => !c.startsWith('2'));
      const enumOf = (r: any) => r.content?.['application/json']?.schema?.allOf?.flatMap((s: any) => s.properties?.error?.enum ?? []) ?? [];
      for (const [c, r] of bad) common.set(c, new Set([...(common.get(c) ?? []), r.description ?? '']));
      const rules = bad.flatMap(([, r]) => enumOf(r));
      if (bad.length) li.push(`**Ошибки:** ${bad.map(([c]) => `[${c}](#codes)`).join(' · ')}.`);
      if (rules.length) li.push('**Отказы по правилам (422):** ' + rules.map(e => ir.errors.includes(e) ? `[${L(e, e)}](model.md#${e.toLowerCase()}) ${code(e)}` : e === 'IdempotencyKeyReused' ? `${ir.builtinErrorLabels?.[e] ?? 'ключ запроса уже использован с другими данными'} ${code(e)}` : code(e)).join(', ') + '.');
      body.push(li.map(l => `- ${l}`).join('\n'));
    });
    body.push(toTop);
  });
  // схемы входа (api.auth): кто через какую входит
  const sec = o.components?.securitySchemes ?? {};
  const authPart = Object.keys(sec).length && !sec.session ? ['<a id="auth"></a>**Вход** (`api.auth` в профиле; у операции — какие схемы дают нужную роль):\n\n| Схема | Как | Роли |\n| --- | --- | --- |\n' +
    Object.entries<any>(sec).map(([n, d]) => `| ${code(n)} | ${cell(d.description ?? '')} | ${cell((d['x-roles'] ?? []).map((r: string) => L(`Actor.${r}`, r)).join(', '))} |`).join('\n')] : [];
  // схемы тел и ответов
  const sn = groups.length + 1;
  toc.push(`- [${sn}. Схемы](#api-schemas) — ${Object.keys(schemas).map(s => `[${s}](#s-${s.toLowerCase()})`).join(' · ')}`);
  body.push(`<a id="api-schemas"></a>\n\n## ${sn}. Схемы`, 'Тела запросов и ответов (JSON). Поля — как в модели; «только чтение» — вычисляемые.');
  Object.entries<any>(schemas).forEach(([s, sc], i) => {
    body.push(`<a id="s-${s.toLowerCase()}"></a>\n\n### ${sn}.${i + 1}. ${code(s)}`);
    body.push(sc.properties ? props(sc) : typeText(sc));
  });
  body.push(toTop);
  writeFileSync('out/api.md', [HEAD(`${OPENAPI} и модели`), '# HTTP API',
    `${cell(String(o.info?.description ?? '').replace(/^Сгенерировано из модели \([^)]*\)\.\s*/, ''))} Машиночитаемый контракт — \`${OPENAPI}\` (и \`GET ${o.servers?.[0]?.url ?? ''}/openapi.json\` у сервиса). ` +
    'Ошибка — JSON `{ "error": код, "field"?, "detail"? }`; коды отказов по правилам модели — в ответе 422. ' +
    'Команды возвращают агрегат после команды и его версию в `ETag`; `If-Match` — выполнить, только если версия не менялась.',
    ...authPart,
    '<a id="codes"></a>**Коды ответов:**\n\n| Код | Когда |\n| --- | --- |\n' + [...common].sort().map(([c, d]) => `| ${c} | ${cell([...d].filter(Boolean).join("; "))} |`).join('\n'),
    ...(ir.builtinErrorLabels ? ['<a id="builtin-errors"></a>**Встроенные ошибки** (код — в поле `error` ответа):\n\n| Код ответа | Ошибка | В коде |\n| --- | --- | --- |\n' +
      Object.entries<string>(ir.builtinErrorLabels).map(([e, l]): [number, string] => [BUILTIN_ERROR_STATUS[e], `| ${BUILTIN_ERROR_STATUS[e]} | ${cell(l)} | ${code(e)} |`])
        .sort((a, b) => a[0] - b[0]).map(x => x[1]).join('\n')] : []),
    '<a id="содержание"></a>\n\n## Содержание', toc.join('\n'), ...body].join('\n\n') + '\n');
  docs.push({ file: 'api.md', title: 'HTTP API', about: `операций: ${ops.length}, схем: ${Object.keys(schemas).length}`, toc });
} else if (existsSync('out/api.md')) rmSync('out/api.md');

// ---------- processes.md: команда → событие → код или тема → следующая команда ----------
if (Object.keys(ir.events ?? {}).length) {
  const rel = profile.storage?.kind === 'postgres' ? buildRel(ir, profile) : undefined, list = projectProcesses(ir, profile);
  writeFileSync('out/processes.md', `${HEAD('модели (tsp/), profile.yaml и подписок в go/impl/')}\n\n${processesMarkdown(ir, profile, list, rel)}\n`);
  docs.push({ file: 'processes.md', title: 'Процессы через события', about: `событий: ${list.length}. Команда → событие → код проекта или тема → следующая команда` });
} else if (existsSync('out/processes.md')) rmSync('out/processes.md');

// ---------- README.md: содержание всех документов ----------
{
  const scen = readdirSync('spec').filter(f => f.endsWith('.scenarios.yaml')).sort().map(f => { const x = loadScenarios(`spec/${f}`, undefined, undefined, ir); return { ...x, title: x.title ?? chapterKey(f) }; });
  const all = scen.flatMap(f => [...f.scenarios, ...(f.flows ?? [])]);   // многошаговый — один сценарий
  const head = [
    { file: 'model.md', title: 'Модель системы', about: (profile.contexts ? '[Агрегаты по контекстам](model.md#model-contexts)' :
      `Агрегаты — ${Object.keys(ir.aggregates).map(a => L(a, a)).join(', ')}`) + '. Поля, статусы, команды, проверки, события, ошибки' },
    { file: 'scenarios.md', title: 'Сценарии', about: `${all.length} бизнес-сценариев в ${scen.length} главах: ${scen.map(f => f.title).join('; ')}` },
  ];
  const list = [...head, ...docs];
  writeFileSync('out/README.md', [HEAD('модели, сценариев и профиля'), `# ${profile.project?.name ?? 'Проект'}: документация`,
    'Всё в `out/` сгенерировано из модели (`tsp/`), сценариев (`spec/`) и `profile.yaml`; правки — там, а не здесь.',
    '| Документ | Что внутри |\n| --- | --- |\n' + list.map(d => `| [${d.title}](${d.file}) | ${cell(d.about)} |`).join('\n'),
    'Порядок чтения: бизнес — **модель** и **сценарии**; разработка — ещё **схема** и **API**.'].join('\n\n') + '\n');
}
console.log(`Записано: out/README.md${docs.map(d => `, out/${d.file}`).join('')}`);
