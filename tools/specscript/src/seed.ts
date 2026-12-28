// Начальные данные справочников: specscript seed <файл.yaml|файл.csv> [--write <имя>]
//
// Справочник, который ведёт система (@dictionary(…, Actor.System)) или который нужно заполнить до запуска (станции,
// заводы, собственники), получает строки миграцией: INSERT … ON CONFLICT (код) DO NOTHING — повторный запуск и уже
// заведённые строки не трогает, правки приложения не затираются.
//
// YAML — строки по справочникам, поля — как в модели:
//   Station:
//     - { id: msk, title: Москва, sortOrder: 1, region: center }
// CSV — один справочник: имя файла — имя модели (Station.csv) или --dict Station; первая строка — поля модели.
// Пустая ячейка CSV — значения нет (у необязательного поля). status: Active (по умолчанию) или Inactive.
//
// Без --write — проверка и план; с --write — migrations/NNNN_<имя>.sql (снимок модели не меняется).

import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { loadIR } from './lib.ts';
import { basename, extname } from 'node:path';
import { bigOne, inInt64, outOfInt64 } from './bigint.ts';
import { parseYamlExact } from './exact.ts';
import { migrationsOf, type Column, type Rel, type Table } from './rel.ts';
import { RERUN_MARK, goose } from './migration-sql.ts';

type Rows = Record<string, Record<string, unknown>[]>;

const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;

// CSV: запятая или точка с запятой (по первой строке), кавычки "…" с "" внутри
export function parseCSV(text: string): Record<string, string>[] {
  const lines: string[][] = [];
  const sep = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(x => x !== '')) lines.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(x => x !== '')) lines.push(row);
  const [head, ...rest] = lines;
  return rest.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

export function readRows(file: string, dict?: string): Rows {
  const text = readFileSync(file, 'utf8').replace(/^﻿/, '');
  if (/\.ya?ml$/i.test(file)) {
    const y = parseYamlExact(text);
    if (!y || typeof y !== 'object' || Array.isArray(y)) throw new Error(`${file}: ожидались справочники — { Station: [ { id: …, title: … } ] }`);
    for (const [k, v] of Object.entries(y)) if (!Array.isArray(v)) throw new Error(`${file}: ${k} — список строк`);
    return y as Rows;
  }
  if (/\.csv$/i.test(file)) {
    const name = dict ?? basename(file, extname(file));
    // CSV — строки: пустая ячейка — значения нет
    return { [name]: parseCSV(text).map(r => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== ''))) };
  }
  throw new Error(`${file}: .yaml, .yml или .csv`);
}

// значение поля -> литерал SQL по типу колонки; ошибка — текстом
function literal(c: Column, v: unknown, big = false): string | { error: string } {
  const s = typeof v === 'string' ? v.trim() : v;
  switch (c.kind) {
    case 'boolean': {
      if (c.flag) {   // статус справочника: Active / Inactive
        if (s === c.flag[0] || s === true || s === 'true') return 'TRUE';
        if (s === c.flag[1] || s === false || s === 'false') return 'FALSE';
        return { error: `${c.flag.join(' или ')}` };
      }
      if (s === true || s === 'true') return 'TRUE';
      if (s === false || s === 'false') return 'FALSE';
      return { error: 'true или false' };
    }
    case 'int': case 'bigint': case 'smallint':
      if (!(typeof s === 'number' ? Number.isInteger(s) : /^-?\d+$/.test(String(s)))) return { error: 'целое число' };
      if (!inInt64(BigInt(s as string))) return { error: `целое int64: ${outOfInt64(String(s))}` };
      if (!big && !Number.isSafeInteger(Number(s))) return { error: 'целое от −9007199254740991 до 9007199254740991; весь int64 — у поля с @bigint' };
      return String(s);
    case 'date':
      if (s instanceof Date) return quote(s.toISOString().slice(0, 10));
      return /^\d{4}-\d{2}-\d{2}$/.test(String(s)) ? quote(String(s)) : { error: 'дата ГГГГ-ММ-ДД' };
    case 'timestamptz':
      if (s instanceof Date) return quote(s.toISOString());
      return !Number.isNaN(Date.parse(String(s))) ? quote(String(s)) : { error: 'момент времени (RFC 3339)' };
    case 'text':
      if (c.check && !c.check.includes(String(s))) return { error: `одно из: ${c.check.join(', ')}` };
      return quote(String(s));
    default:
      if (c.array || c.json) return { error: 'списки и структуры в начальных данных не поддержаны' };
      return quote(String(s));
  }
}

export function seedSQL(ir: any, rel: Rel, rows: Rows): { sql: string[]; problems: string[]; counts: Record<string, number> } {
  const problems: string[] = [], sql: string[] = [], counts: Record<string, number> = {};
  for (const [name, list] of Object.entries(rows)) {
    // справочник-перечисление — и по имени перечисления (Species → DictSpecies)
    const a = ir.aggregates?.[name] ?? Object.values<any>(ir.aggregates ?? {}).find(x => x.dictionary?.enum === name || x.dictionary?.enums?.includes(name));
    if (!a?.dictionary) { problems.push(`${name}: такого справочника (@dictionary) в модели нет`); continue; }
    if (a.dictionary.enum) { problems.push(`${name}: значения справочника-перечисления задаёт модель (@dictionaryValue)`); continue; }
    const t = rel.tables.find((x: Table) => x.role === 'root' && x.aggregate === name)!;
    const byField = new Map(t.columns.filter(c => c.path.length === 1).map(c => [c.path[0], c]));
    // формат кода (@codePattern) — проверка команды создания: input.code.matches('…')
    const pattern = Object.values<any>(a.commands ?? {}).filter(c => c.factory).flatMap(c => c.guards ?? [])
      .map((g: any) => /^input\.\w+\.matches\('(.*)'\)$/.exec(g.expr)?.[1]).find(Boolean);
    const seen = new Set<string>(), values: string[] = [];
    list.forEach((row, i) => {
      const where = `${name}[${i + 1}]`;
      if (!row || typeof row !== 'object') { problems.push(`${where}: строка — поля справочника`); return; }
      const r: Record<string, unknown> = { status: 'Active', sortOrder: i + 1, ...row };
      for (const k of Object.keys(r)) if (!byField.has(k)) problems.push(`${where}: поля ${k} у ${name} нет (поля: ${[...byField.keys()].join(', ')})`);
      const id = r.id === undefined ? '' : String(r.id);
      if (!id) problems.push(`${where}: нет id (код значения)`);
      else if (seen.has(id)) problems.push(`${where}: код ${id} повторяется`);
      else if (pattern && !new RegExp(pattern).test(id)) problems.push(`${where}: код ${id} не по формату ${pattern} (@codePattern)`);
      seen.add(id);
      const cells: string[] = [];
      for (const [f, c] of byField) {
        const v = r[f];
        if (v === undefined || v === null) {
          if (!c.nullable && c.sqlDefault === undefined && c.default === undefined) problems.push(`${where}: нет обязательного поля ${f}`);
          cells.push(c.sqlDefault !== undefined || c.default !== undefined ? 'DEFAULT' : 'NULL');
          continue;
        }
        const l = literal(c, v, bigOne(a.fields?.[f]));
        if (typeof l === 'object') { problems.push(`${where}.${f}: ${JSON.stringify(v)} — нужно ${l.error}`); cells.push('NULL'); }
        else cells.push(l);
      }
      values.push(`  (${cells.join(', ')})`);
    });
    counts[name] = list.length;
    const cols = [...byField.values()];
    const key = byField.get('id')!.name;
    if (values.length) sql.push(`-- ${name}: ${values.length} строк(и); уже заведённые (по коду) не меняются\n` +
      `INSERT INTO ${t.name} (${cols.map(c => c.name).join(', ')}) VALUES\n${values.join(',\n')}\nON CONFLICT (${key}) DO NOTHING;`);
  }
  return { sql, problems, counts };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const file = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--write' && args[args.indexOf(a) - 1] !== '--dict');
  const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  if (!file) { console.log('specscript seed <файл.yaml|файл.csv> [--dict <Справочник>] [--write <имя>] — начальные строки справочников миграцией'); process.exit(1); }
  const ir = loadIR('out/model.ir.json'), rel = JSON.parse(readFileSync('out/model.rel.json', 'utf8'));
  let rows: Rows;
  try { rows = readRows(file, opt('--dict')); } catch (e: any) { console.log(`✖ ${e.message}`); process.exit(1); }
  const { sql, problems, counts } = seedSQL(ir, rel, rows!);
  if (problems.length) { console.log(`✖ ${file}:\n${problems.map(p => '  ' + p).join('\n')}`); process.exit(1); }
  console.log(Object.entries(counts).map(([n, c]) => `${n}: ${c} строк(и)`).join('\n'));
  const name = opt('--write');
  if (!args.includes('--write')) { console.log('\nЗаписать миграцию: specscript seed ' + file + ' --write <имя>'); process.exit(0); }
  if (!name || !/^[a-z0-9_]+$/.test(name)) { console.log('✖ имя миграции: латиница, цифры, _ (например stations)'); process.exit(1); }
  const MIG = migrationsOf(), DIR = MIG.dir;
  if (!existsSync(`${DIR}/snapshot.json`)) { console.log('✖ сначала первая миграция схемы: specscript evolve --write init'); process.exit(1); }
  mkdirSync(DIR, { recursive: true });
  const num = String(readdirSync(DIR).filter(f => /^\d{4}_.*\.sql$/.test(f)).length + 1).padStart(4, '0');
  const head = `-- Миграция ${num}: ${name}. Начальные строки справочников из ${basename(file)} (specscript seed).\n` +
    `${RERUN_MARK}: строки с тем же кодом не меняются (ON CONFLICT DO NOTHING).\n\n`;
  const body = sql.join('\n\n') + '\n';
  writeFileSync(`${DIR}/${num}_${name}.sql`, MIG.goose ? goose(head, body) : head + body);
  console.log(`Записано: ${DIR}/${num}_${name}.sql`);
}
