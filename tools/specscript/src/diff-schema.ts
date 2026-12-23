// diff: то в базе данных, чего не видно по колонкам, — индексы, CHECK и SQL-дополнения проекта (storage/*.sql);
// предложения переименований; выпущенные файлы (DDL, OpenAPI, AsyncAPI) обеих версий.
// Модели сравниваются одним — текущим — генератором: видно, что изменила модель. Файлы записаны генераторами своих
// версий: видно, что получат база данных и потребители, в том числе из-за обновления инструментов.
import { sqlFileDiff } from './evolve.ts';
import { splitSQL } from './migration-sql.ts';
import type { FieldChange, TableChange } from './diff-structure.ts';

// ---------- индексы и CHECK из DDL ----------
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
const bare = (s: string) => s.replace(/"/g, '').split('.').pop()!;
// содержимое скобок, открытых в позиции at; строки и имена в кавычках пропускаются
function group(s: string, at: number): string {
  for (let i = at, depth = 0; i < s.length; i++) {
    if (s[i] === "'" || s[i] === '"') { const q = s[i]; for (i++; i < s.length; i++) if (s[i] === q) { if (s[i + 1] !== q) break; i++; } }
    else if (s[i] === '(') depth++;
    else if (s[i] === ')' && !--depth) return s.slice(at + 1, i);
  }
  return s.slice(at + 1);
}
// таблица -> «INDEX имя» или «CHECK имя» -> определение. UNIQUE без условия по колонкам уже есть среди ключей таблицы
export function schemaObjects(sql: string): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  const put = (table: string, key: string, text: string) => out.set(bare(table), (out.get(bare(table)) ?? new Map()).set(key, flat(text)));
  for (const { sql: s } of splitSQL(sql).stmts) {
    const ix = /^CREATE (UNIQUE )?INDEX (?:CONCURRENTLY )?(?:IF NOT EXISTS )?("[^"]+"|\w+) ON (?:ONLY )?([\w."]+)\s*/i.exec(s);
    if (ix) {
      const def = s.slice(ix[0].length).replace(/;\s*$/, '');
      if (!ix[1] || /\)\s*WHERE\b/i.test(def) || /\(.*\(/s.test(def)) put(ix[3], `${ix[1] ? 'UNIQUE ' : ''}INDEX ${bare(ix[2])}`, def);
      continue;
    }
    const t = /^(?:CREATE (?:UNLOGGED )?TABLE (?:IF NOT EXISTS )?|ALTER TABLE (?:IF EXISTS )?(?:ONLY )?)([\w."]+)/i.exec(s);
    if (t) for (const c of s.matchAll(/\bCONSTRAINT ("[^"]+"|\w+) CHECK \(/gi)) put(t[1], `CHECK ${bare(c[1])}`, group(s, c.index + c[0].length - 1));
  }
  return out;
}

// ---------- SQL-дополнения проекта ----------
export type SqlFiles = Record<string, string>;
export type SqlChange = { kind: 'added' | 'removed' | 'changed'; file: string; added: string[]; removed: string[]; reordered?: true; note?: string };
export function sqlFilesDiff(before: SqlFiles, after: SqlFiles): SqlChange[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort().flatMap((file): SqlChange[] => {
    const a = before[file] ?? '', b = after[file] ?? '';
    if (a.trim() === b.trim()) return [];
    const d = sqlFileDiff(a, b), kind = before[file] === undefined ? 'added' as const : after[file] === undefined ? 'removed' as const : 'changed' as const;
    if (kind === 'changed' && !d.fallback && !d.reordered && !d.stmts.length && !d.removed.length) return [];   // изменилось только оформление
    return [{ kind, file, added: d.stmts.map(flat), removed: d.removed.map(flat), ...(d.reordered ? { reordered: true as const } : {}), ...(d.fallback ? { note: d.fallback } : {}) }];
  });
}

// ---------- переименования ----------
// Удалённое и добавленное с одинаковым определением — возможно, переименование. Решает человек: rename в next.yaml
export type Rename = { from: string; to: string; table: string; before: string; after: string; single: boolean; confirmed?: true };
export type Keys = Map<string, string>;   // «таблица» или «таблица.колонка» -> ключ решения: Агрегат или Агрегат.поле
export function renames(tables: TableChange[], was: Keys, now: Keys, decided: Record<string, string> = {}): Rename[] {
  const out: Rename[] = [];
  const pair = (gone: { name: string; def: string }[], come: { name: string; def: string }[], key: (n: string, k: Keys) => string | undefined, table: (n: string) => string) => {
    for (const g of gone) for (const c of come) if (g.def === c.def) {
      const from = key(g.name, was), next = key(c.name, now);
      // переехало в другую запись или вложенность — не переименование
      if (!from || !next || from.split('.').slice(0, -1).join('.') !== next.split('.').slice(0, -1).join('.')) continue;
      const to = next.split('.').pop()!;
      const single = gone.filter(x => x.def === g.def).length === 1 && come.filter(x => x.def === g.def).length === 1;
      out.push({ from, to, table: table(c.name), before: g.name, after: c.name, single, ...(decided[from] === to ? { confirmed: true as const } : {}) });
    }
  };
  const columns = (t: TableChange, kind: 'added' | 'removed') => t.fields.filter(f => f.kind === kind && !/^(PRIMARY KEY$|UNIQUE |INDEX |CHECK )/.test(f.field))
    .map(f => ({ name: f.field, def: (kind === 'added' ? f.after : f.before)! }));
  for (const t of tables) if (t.kind === 'changed') pair(columns(t, 'removed'), columns(t, 'added'), (n, k) => k.get(`${t.table}.${n}`), () => t.table);
  const whole = (kind: 'added' | 'removed') => tables.filter(t => t.kind === kind)
    .map(t => ({ name: t.table, def: columns(t, kind).map(c => `${c.name} ${c.def}`).sort().join('\n') }));
  pair(whole('removed'), whole('added'), (n, k) => k.get(n), n => n);
  return out;
}

// ---------- выпущенные файлы ----------
// changes — чем отличаются сами файлы; toolsOnly — из них нет в сравнении моделей (другой генератор или файл базы
// построен не из её модели); notReleased — модель изменилась, а файлы этого не показывают (например, не выполнен gen)
export type Artifact = { file: string; changes: string[]; toolsOnly: string[]; notReleased: string[] } | { file: string; skipped: string };
export function artifact(file: string, before: string | undefined, after: string | undefined, model: string[] | undefined, compare: (a: string, b: string) => string[]): Artifact {
  if (before === undefined) return { file, skipped: `в ревизии базы нет файла${after === undefined ? ', в рабочей копии тоже' : ' — он не хранился в Git или появился позже'}` };
  if (after === undefined) return { file, skipped: 'в рабочей копии нет файла — выполните specscript gen' };
  let changes: string[];
  try { changes = before === after ? [] : compare(before, after); }
  catch (e) { return { file, skipped: `файл не разобран: ${String((e as Error).message ?? e).split('\n')[0]}` }; }
  if (!model) return { file, changes, toolsOnly: [], notReleased: [] };
  return { file, changes, toolsOnly: changes.filter(x => !model.includes(x)), notReleased: model.filter(x => !changes.includes(x)) };
}
export const tableLines = (tables: TableChange[]) => tables.flatMap(t => t.fields.map((f: FieldChange) => `${t.table}: ${f.field}: ${f.before ?? '—'} → ${f.after ?? '—'}`));
