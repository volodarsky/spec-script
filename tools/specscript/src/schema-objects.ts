// Индексы и CHECK из готового DDL — для diff и ER-схемы книги.
import { splitSQL } from './migration-sql.ts';

export const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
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
