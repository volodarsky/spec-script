// Текст миграции: операторы, повторное применение, разметка goose.
//
// splitSQL — операторы по «;» вне строк, комментариев и тел $tag$…$tag$; комментарии перед оператором — с ним.
// rerunnable — каждый оператор схемы можно выполнить ещё раз без ошибки и без изменений:
//   CREATE … IF NOT EXISTS, DROP … IF EXISTS, ADD/DROP COLUMN IF [NOT] EXISTS, CREATE OR REPLACE FUNCTION,
//   триггер — DROP TRIGGER IF EXISTS перед CREATE; ограничение, переименование и смена типа с USING — в DO-блоке
//   с проверкой по каталогу; INSERT — ON CONFLICT DO NOTHING. Перенос данных защищает сам генератор (evolve: guard).
// goose — разметка goose: «-- +goose Up» перед первым оператором; оператор, внутри которого «;» в конце строки
//   (тело $$…$$, DO-блок), — между «-- +goose StatementBegin» и «-- +goose StatementEnd».

export const RERUN_MARK = '-- specscript: повторно применима';

                                                    // lead — комментарии и пустые строки перед оператором

export function splitSQL(text        )                                  {
  const stmts         = [];
  let i = 0, start = 0, body = -1;   // body — начало самого оператора (после комментариев)
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '-' && text[i + 1] === '-') { const e = text.indexOf('\n', i); i = e < 0 ? n : e + 1; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (body < 0) body = i;
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n) { if (text[j] === c) { if (text[j + 1] === c) { j += 2; continue; } break; } j++; }
      i = j + 1; continue;
    }
    if (c === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i));
      if (m) { const e = text.indexOf(m[0], i + m[0].length); i = e < 0 ? n : e + m[0].length; continue; }
    }
    if (c === ';') {
      stmts.push({ lead: text.slice(start, body), sql: text.slice(body, i + 1) });
      start = i + 1; body = -1;
    }
    i++;
  }
  return { stmts, tail: text.slice(start) };
}

const lit = (s        ) => `'${s.replace(/^"|"$/g, '').replace(/'/g, "''")}'`;   // имя объекта — строкой для каталога
const plain = (s        ) => s.replace(/^"|"$/g, '');
export const colExists = (t        , c        ) =>
  `EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass(${lit(t)}) AND attname = ${lit(plain(c))} AND NOT attisdropped)`;
const conExists = (t        , n        ) =>
  `EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass(${lit(t)}) AND conname = ${lit(plain(n))})`;
export const tableExists = (t        ) => `to_regclass(${lit(t)}) IS NOT NULL`;
export const doIf = (cond        , sql        ) => `DO $m$ BEGIN\n  IF ${cond} THEN\n    ${sql.trim().replace(/\n/g, '\n    ')}\n  END IF;\nEND $m$;`;

// действия ALTER TABLE — по запятым верхнего уровня
function actions(s        )           {
  const out           = [];
  let depth = 0, q = '', start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = ''; continue; }
    if (c === "'" || c === '"') q = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) { out.push(s.slice(start, i).trim()); start = i + 1; }
  }
  out.push(s.slice(start).trim());
  return out;
}

function rerunOne(sql        )         {
  const s = sql.replace(/;\s*$/, '');
  let m                        ;
  const id = String.raw`("[^"]+"|[\w.]+)`;
  if ((m = /^CREATE\s+(TABLE|SEQUENCE|SCHEMA)\s+(?!IF\s+NOT\s+EXISTS)/i.exec(s))) return s.replace(m[0], `CREATE ${m[1]} IF NOT EXISTS `) + ';';
  if ((m = /^CREATE\s+(UNIQUE\s+)?INDEX\s+(?!IF\s+NOT\s+EXISTS)/i.exec(s))) return s.replace(m[0], `CREATE ${m[1] ?? ''}INDEX IF NOT EXISTS `) + ';';
  if ((m = /^CREATE\s+FUNCTION\b/i.exec(s))) return s.replace(m[0], 'CREATE OR REPLACE FUNCTION') + ';';
  if ((m = new RegExp(String.raw`^CREATE\s+TRIGGER\s+${id}[\s\S]*?\sON\s+${id}`, 'i').exec(s))) return `DROP TRIGGER IF EXISTS ${m[1]} ON ${m[2]};\n${s};`;
  if ((m = /^DROP\s+(TABLE|INDEX|SEQUENCE|FUNCTION|TRIGGER|VIEW|SCHEMA|TYPE)\s+(?!IF\s+EXISTS)/i.exec(s))) return s.replace(m[0], `DROP ${m[1]} IF EXISTS `) + ';';
  if ((m = new RegExp(String.raw`^ALTER\s+(TABLE|INDEX|SEQUENCE)\s+${id}\s+RENAME\s+TO\s+${id}$`, 'i').exec(s)))
    return doIf(`to_regclass(${lit(m[2])}) IS NOT NULL AND to_regclass(${lit(m[3])}) IS NULL`, s + ';');
  if ((m = new RegExp(String.raw`^ALTER\s+TABLE\s+${id}\s+RENAME\s+COLUMN\s+${id}\s+TO\s+${id}$`, 'i').exec(s)))
    return doIf(`${colExists(m[1], m[2])} AND NOT ${colExists(m[1], m[3])}`, s + ';');
  if ((m = new RegExp(String.raw`^ALTER\s+TABLE\s+${id}\s+RENAME\s+CONSTRAINT\s+${id}\s+TO\s+${id}$`, 'i').exec(s)))
    return doIf(`${conExists(m[1], m[2])} AND NOT ${conExists(m[1], m[3])}`, s + ';');
  if ((m = new RegExp(String.raw`^ALTER\s+TABLE\s+(ONLY\s+)?${id}\s+([\s\S]+)$`, 'i').exec(s))) {
    const t = m[2], out           = [];
    let run           = [];
    // только снятие (DROP … IF EXISTS): таблицы уже нет (переименована дальше в миграции) — снимать нечего
    const flush = () => {
      if (run.length) out.push(`ALTER TABLE ${run.every(x => /^DROP\s+\w+\s+IF\s+EXISTS\b/i.test(x)) ? 'IF EXISTS ' : ''}${t} ${run.join(', ')};`);
      run = [];
    };
    for (const a of actions(m[3])) {
      let x                        ;
      if ((x = /^ADD\s+COLUMN\s+(?!IF\s+NOT\s+EXISTS)/i.exec(a))) run.push(a.replace(x[0], 'ADD COLUMN IF NOT EXISTS '));
      else if ((x = /^DROP\s+(COLUMN|CONSTRAINT)\s+(?!IF\s+EXISTS)/i.exec(a))) run.push(a.replace(x[0], `DROP ${x[1]} IF EXISTS `));
      else if ((x = new RegExp(String.raw`^ADD\s+CONSTRAINT\s+${id}`, 'i').exec(a))) { flush(); out.push(doIf(`NOT ${conExists(t, x[1])}`, `ALTER TABLE ${t} ${a};`)); }
      else if ((x = new RegExp(String.raw`^ALTER\s+COLUMN\s+${id}\s+(?:SET\s+DATA\s+)?TYPE\s+([\s\S]+?)\s+USING\s`, 'i').exec(a))) {
        flush();
        out.push(doIf(`(SELECT atttypid FROM pg_attribute WHERE attrelid = to_regclass(${lit(t)}) AND attname = ${lit(plain(x[1]))}) <> ${lit(x[2])}::regtype`, `ALTER TABLE ${t} ${a};`));
      }
      else if ((x = new RegExp(String.raw`^ALTER\s+COLUMN\s+${id}\s+ADD\s+GENERATED\b`, 'i').exec(a))) {
        flush();   // identity — один раз: повтор — «уже identity»
        out.push(doIf(`(SELECT attidentity FROM pg_attribute WHERE attrelid = to_regclass(${lit(t)}) AND attname = ${lit(plain(x[1]))}) = ''`, `ALTER TABLE ${t} ${a};`));
      }
      else run.push(a);
    }
    flush();
    return out.join('\n');
  }
  if (/^INSERT\s+INTO\b/i.test(s) && !/\bON\s+CONFLICT\b/i.test(s) && !/\bRETURNING\b/i.test(s)) return `${s} ON CONFLICT DO NOTHING;`;
  return sql;
}

export function rerunnable(text        )         {
  const { stmts, tail } = splitSQL(text);
  return formatSQL(stmts.map(st => st.lead + rerunOne(st.sql)).join('') + tail);
}

// Вид оператора — первые слова: «CREATE TABLE», «COMMENT ON», «CREATE INDEX», «ALTER TABLE», «INSERT»…
// У блока DO — вид оператора внутри (условие и THEN отброшены).
export function statementKind(sql        )         {
  const s = sql.trim();
  if (/^DO\b/i.test(s)) {
    // вид — у оператора внутри: после THEN у проверки (IF … THEN <оператор>; END IF) или в теле блока
    const inner = (/\bTHEN\s+([\s\S]*?)(?:\s*END\s+IF\b|$)/i.exec(s)?.[1]
      ?? /^DO\s+\$[A-Za-z_]*\$\s*BEGIN\s*([\s\S]*?)\s*END\s+\$[A-Za-z_]*\$/i.exec(s)?.[1] ?? '').trim();
    return inner && !/^DO\b/i.test(inner) ? statementKind(inner) : 'DO';
  }
  const m = /^(?:CREATE\s+(?:OR\s+REPLACE\s+)?(?:UNIQUE\s+)?[A-Za-z]+|COMMENT\s+ON|ALTER\s+[A-Za-z]+|DROP\s+[A-Za-z]+|TRUNCATE\s+[A-Za-z]+|INSERT\s+INTO|DELETE\s+FROM|UPDATE|GRANT|REVOKE|SELECT|WITH|SET|VALUES|PERFORM)/i.exec(s);
  const k = (m?.[0] ?? s.split(/\s+/)[0] ?? '').replace(/\s+/g, ' ').toUpperCase();
  // один вид: CREATE UNIQUE INDEX и CREATE INDEX; CREATE OR REPLACE FUNCTION и CREATE FUNCTION
  return k.replace(/^CREATE (?:OR REPLACE )?(?:UNIQUE )?INDEX$/, 'CREATE INDEX')
    .replace(/^CREATE OR REPLACE FUNCTION$/, 'CREATE FUNCTION');
}

// Пустая строка между соседними операторами разных видов; между операторами одного вида — нет.
// Заголовок блока таблиц («-- ===== имя =====») — всегда с пустой строкой перед ним.
export function formatSQL(text        )         {
  const { stmts, tail } = splitSQL(text);
  if (stmts.length < 2) return text;
  let out = stmts[0].lead + stmts[0].sql, prev = statementKind(stmts[0].sql);
  for (const st of stmts.slice(1)) {
    const lead = st.lead.replace(/^(?:[ \t]*\n)+/, '').replace(/^[ \t]+/, ''), kind = statementKind(st.sql);
    out += (kind !== prev || /^-- =====/m.test(lead) ? '\n\n' : '\n') + lead + st.sql;
    prev = kind;
  }
  return out + tail;
}

// оператор, который goose разрезал бы по «;» в конце строки: «;» в конце строки не только в последней
const needsBlock = (sql        ) => sql.trimEnd().split('\n').slice(0, -1).some(l => l.trimEnd().endsWith(';')) || /\$[A-Za-z_]*\$[\s\S]*;[\s\S]*\$[A-Za-z_]*\$/.test(sql);

// head — шапка (комментарии) до «-- +goose Up»; text — операторы
export function goose(head        , text        )         {
  const { stmts, tail } = splitSQL(text);
  const body = stmts.map(st => st.lead + (needsBlock(st.sql) ? `-- +goose StatementBegin\n${st.sql}\n-- +goose StatementEnd` : st.sql)).join('') + tail;
  return `${head.trimEnd()}\n-- +goose Up\n${body.replace(/^\n+/, '')}`;
}

// Схема целиком (первая миграция, recreate) — по таблицам: у каждой таблицы рядом комментарии, индексы, последовательности,
// ограничения и стартовые строки. Внешний ключ — в блоке той из двух таблиц, что создаётся позже (раньше его не создать).
// Оператор без своей таблицы (функция, триггер) остаётся на месте: между таблицами — в блоке последней созданной,
// после всех таблиц — в общем конце. Так зависимости (функция раньше триггера) не нарушаются.
export function groupByTable(text        )         {
  const { stmts, tail } = splitSQL(text);
  const id = String.raw`"?([a-z_][a-z0-9_]*)"?`;
  const tableOf = (sql        )                                          => {
    const body = /^DO \$m\$/i.test(sql) ? (/\b(ALTER TABLE[\s\S]*?;)/i.exec(sql)?.[1] ?? '') : sql;
    let m                        ;
    if ((m = new RegExp(`^CREATE TABLE (?:IF NOT EXISTS )?${id}`, 'i').exec(body))) return { t: m[1] };
    if ((m = new RegExp(`^COMMENT ON (?:TABLE ${id}|COLUMN ${id}\\.)`, 'i').exec(body))) return { t: m[1] ?? m[2] };
    if ((m = new RegExp(`^CREATE (?:UNIQUE )?INDEX (?:IF NOT EXISTS )?\\S+ ON (?:ONLY )?${id}`, 'i').exec(body))) return { t: m[1] };
    if ((m = new RegExp(`^(?:CREATE|ALTER) SEQUENCE (?:IF NOT EXISTS )?\\S+ OWNED BY ${id}\\.`, 'i').exec(body))) return { t: m[1] };
    if ((m = new RegExp(`^INSERT INTO ${id}`, 'i').exec(body))) return { t: m[1] };
    if ((m = new RegExp(`^ALTER TABLE (?:IF EXISTS )?(?:ONLY )?${id}`, 'i').exec(body))) {
      const r = new RegExp(`REFERENCES ${id}`, 'i').exec(body);
      return { t: m[1], ref: r?.[1] };
    }
    return undefined;
  };
  const lastCreate = stmts.reduce((k, s, i) => (/^CREATE TABLE/i.test(s.sql) ? i : k), -1);
  if (lastCreate < 0) return text;
  const order           = [], blocks = new Map                  (), prelude           = [], common           = [];
  const block = (t        ) => { if (!blocks.has(t)) { blocks.set(t, []); order.push(t); } return blocks.get(t) ; };
  const created = new Set        (), waiting = new Map                  ();
  let current                    ;
  // комментарий генератора о прежней раскладке — больше не верен
  const show = (s      ) => {
    const lead = s.lead.replace(/^[ \t]*-- внешние ключи — после всех таблиц[^\n]*\n/m, '').replace(/^\s*\n/, '');
    return (lead.trim() ? lead : '') + s.sql;
  };
  stmts.forEach((s, i) => {
    const x = tableOf(s.sql), text = show(s);
    if (x && /^CREATE TABLE/i.test(s.sql)) {
      block(x.t).push(text); created.add(x.t); current = x.t;
      for (const w of waiting.get(x.t) ?? []) block(x.t).push(w);
      waiting.delete(x.t);
      return;
    }
    if (x && created.has(x.t) && (!x.ref || created.has(x.ref))) {
      block(x.ref && order.indexOf(x.ref) > order.indexOf(x.t) ? x.ref : x.t).push(text);
      return;
    }
    if (x && blocks.size) {   // таблица (или та, на которую ссылка) создаётся позже — оператор ждёт её
      const w = !created.has(x.t) ? x.t : x.ref ;
      if (!waiting.has(w)) waiting.set(w, []);
      waiting.get(w) .push(text);
      return;
    }
    if (!current) prelude.push(text);
    else if (i > lastCreate) common.push(text);
    else block(current).push(text);
  });
  for (const [, ws] of waiting) common.push(...ws);   // таблицы так и не создано — как было, в конце
  const parts = [...(prelude.length ? [prelude.join('\n')] : []), ...order.map(t => `-- ===== ${t} =====\n${blocks.get(t) .join('\n')}`),
    ...(common.length ? [`-- ===== общее =====\n${common.join('\n')}`] : [])];
  return parts.join('\n\n') + '\n' + tail.trim();
}
