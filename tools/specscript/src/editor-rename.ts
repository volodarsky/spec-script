// Безопасное переименование. Правка применяется к копии проекта, а не к нему самому, и отдаётся редактору, только если
//   1) модель собирается и сценарии дают тот же итог;
//   2) каждое имя в новом тексте значит то же, что в старом (индекс совпадает с точностью до имени): новое имя не
//      перехвачено переменной условия и не совпало с соседним;
//   3) модель та же с точностью до имени: по имени заполняются поля событий, и такая связь могла порваться молча.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isScalar, parse as parseYaml, parseDocument, visit } from 'yaml';
import { createIndexer, type Occurrence, type Sources } from './editor-index.ts';
import { eventFieldSources } from './events.ts';
import { copyHandlerFiles } from './handlers.ts';
import { agentParams, idPrefixes, type IR } from './lib.ts';
import { EXCEPTIONS, modelMutations } from './mutate.ts';
import { PROPERTIES } from './properties.ts';
import { buildRel, snake } from './rel.ts';

export type Edit = { file: string; start: number; end: number; text: string };
export type Rename = { edits: Edit[]; contract: boolean; mentions: string[] };
export class RenameRefused extends Error {}
const refuse = (message: string): never => { throw new RenameRefused(message); };
type Index = ReturnType<typeof createIndexer>;

const PROFILE = 'profile.yaml';
// видно снаружи: колонки, API, события, код impl/. Остальное — внутренние имена модели и сценариев
const CONTRACT = new Set(['type', 'member', 'op', 'param']);
const UPPER = new Set(['type', 'op']);
const kindOf = (symbol: string) => symbol.slice(0, symbol.indexOf(':')), keyOf = (symbol: string) => symbol.slice(symbol.indexOf(':') + 1);
export const oldName = (symbol: string) => (/^(fixture|section):/.test(symbol) ? keyOf(symbol).slice(keyOf(symbol).indexOf(':') + 1) : keyOf(symbol).split('.').at(-1)!);

export function apply(text: string, edits: Edit[]): string {
  for (const e of [...edits].sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.text + text.slice(e.end);
  return text;
}

// имя после переименования: у вложенных (поле агрегата, параметр команды) меняется владелец
function mapSymbol(s: string, symbol: string, to: string): string {
  const kind = kindOf(symbol), key = keyOf(symbol), next = /^(fixture|section)$/.test(kind) ? `${key.slice(0, key.indexOf(':') + 1)}${to}` : [...key.split('.').slice(0, -1), to].join('.');
  if (s === symbol) return `${kind}:${next}`;
  const k = kindOf(s), rest = keyOf(s);
  if ((kind === 'type' || (kind === 'op' && ['param', 'rel', 'let', 'as'].includes(k))) && rest.startsWith(key + '.')) return `${k}:${next}${rest.slice(key.length)}`;
  return s;
}

// имена модели в profile.yaml: контексты, обработчики, таблицы и поля в хранении
function profileEdits(text: string, symbol: string, to: string, index: Index): Edit[] {
  const kind = kindOf(symbol), from = oldName(symbol), doc = parseDocument(text), out: Edit[] = [];
  if (!CONTRACT.has(kind) || kind === 'param' || doc.errors.length) return out;
  const owns = (type: string) => kind === 'member' && index.canon(`member:${type}.${from}`) === symbol;
  visit(doc, { Scalar(key, node, path) {
    if (typeof node.value !== 'string' || !node.range) return;
    const keys = path.flatMap(p => ((p as any)?.key && isScalar((p as any).key) ? [String((p as any).key.value)] : []));
    if (key === 'key') keys.pop();
    const [top, second, table, setting] = keys, value = node.value, [head, ...tail] = value.split('.');
    let next: string | undefined;
    if (kind === 'type' && head === from && (tail.length || top === 'contexts' && keys.at(-1) === 'aggregates' || top === 'handlers' && keys.at(-1) === 'on'
      || top === 'storage' && (second === 'tables' || second === 'idPrefix') && keys.length === 2 && key === 'key')) next = [to, ...tail].join('.');
    else if (kind === 'op' && value === keyOf(symbol)) next = `${head}.${to}`;
    else if (kind === 'member' && tail[0] === from && owns(head) && /^[A-Z]/.test(head)) next = [head, to, ...tail.slice(1)].join('.');
    else if (top === 'storage' && second === 'tables' && table && setting && owns(table.split('.')[0]) && value.replace(/^-/, '') === from) {
      const asKey = key === 'key', last = keys.at(-1);
      if (asKey ? last === 'columns' || last === 'fields' : setting === 'arrays' || setting === 'indexes' || last === 'fields' || last === 'by') next = value.replace(from, to);
    }
    if (next === undefined || next === value) return;
    const quoted = node.type === 'QUOTE_DOUBLE' || node.type === 'QUOTE_SINGLE' ? 1 : 0;
    out.push({ file: PROFILE, start: node.range[0] + quoted, end: node.range[1] - quoted, text: next });
  } });
  return out;
}

// исключения мутаций — по адресам проверок, а в адресе имена: порядок мутаций у обеих моделей один
function mutationEdits(text: string, before: IR, after: IR, names: string[]): Edit[] {
  // event-input (поле события — одноимённым параметром) есть, только пока имена совпадают: её — по адресу, остальные — по порядку
  const byName = (m: { operator: string }) => m.operator === 'event-input', same = (id: string) => names.reduce((t, n) => t.replaceAll(new RegExp(`\\b${n}\\b`, 'g'), '§'), id);
  const all = [modelMutations(before), modelMutations(after)], [a, b] = all.map(l => l.filter(m => !byName(m)));
  if (a.length !== b.length) return refuse('мутации модели разошлись: исключения mutations.yaml не перевести');
  const ids = new Map(a.map((m, i) => [m.id, b[i].id])), out: Edit[] = [], named = new Map(all[1].filter(byName).map(m => [same(m.id), m.id]));
  for (const m of all[0].filter(byName)) ids.set(m.id, named.get(same(m.id)) ?? '');
  visit(parseDocument(text), { Scalar(key, node) {
    const next = key !== 'key' && typeof node.value === 'string' ? ids.get(node.value) : undefined;
    if (!node.range || next === undefined || next === node.value) return;
    if (!next) refuse(`исключение ${node.value} в mutations.yaml потеряет смысл: имена поля события и параметра разойдутся. Сначала уберите его`);
    const quoted = node.type === 'QUOTE_DOUBLE' || node.type === 'QUOTE_SINGLE' ? 1 : 0;
    out.push({ file: EXCEPTIONS, start: node.range[0] + quoted, end: node.range[1] - quoted, text: next });
  } });
  return out;
}

// Модель без имени и без мест в файлах: одинакова до и после. С ней — то, что инструменты выводят из имён
function shape(ir: any, names: string[]): string {
  const word = new RegExp(`(?<![\\w-])(?:${names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?!\\w)`, 'g');
  const canon = (v: any): unknown => typeof v === 'string' ? v.replace(word, '§') : Array.isArray(v) ? v.map(canon)
    : v && typeof v === 'object' ? Object.entries(v).filter(([k]) => !['checkSources', 'commandSources', '_comment'].includes(k)).map(([k, x]) => [k.replace(word, '§'), canon(x)]).sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1)) : v;
  const derived = Object.entries<any>(ir.aggregates).flatMap(([a, x]) => Object.keys(x.commands).map(c => [a, c, agentParams(x.commands[c]), eventFieldSources(ir, a, c).map(({ location, ...s }) => s)]));
  return JSON.stringify([canon(ir), canon(derived)]);
}
// поле события, источник которого сменился вместе с именем
function eventProblem(before: IR, after: IR, names: string[]): string | undefined {
  const of = (ir: any) => new Map(Object.entries<any>(ir.aggregates).flatMap(([a, x]) => Object.keys(x.commands).flatMap(c => eventFieldSources(ir, a, c)
    .map(s => [names.reduce((t, n) => t.replaceAll(new RegExp(`\\b${n}\\b`, 'g'), '§'), `${a}.${c}#${s.branch} ${s.event}.${s.field}`), s] as const))));
  const a = of(before), b = of(after);
  for (const [k, s] of a) if (b.get(k)?.source !== s.source) return `${s.event}.${s.field}`;
}

type Checked = { ok: boolean; ir?: IR; summary: string; error?: string };
// check в каталоге dir: сборка модели и сценарии
async function check(dir: string): Promise<Checked> {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.resolve('./check.ts')), '--json'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  child.stdout.setEncoding('utf8').on('data', d => { out += d; });
  const timer = setTimeout(() => child.kill(), 120_000);
  await new Promise(ok => child.on('close', ok));
  clearTimeout(timer);
  let r: any;
  try { r = JSON.parse(out); } catch { return { ok: false, summary: '', error: 'проверка не завершилась' }; }
  const first = r.diagnostics.find((d: any) => d.severity === 'error'), path = join(dir, 'out/model.ir.json');
  return { ok: r.ok, summary: JSON.stringify(r.summary), ir: existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined,
    error: first && `${first.location ? `${first.location.file}:${first.location.line}: ` : ''}${first.message}` };
}

const COPY = ['go/impl', 'storage', 'migrations'];
function copy(dir: string, files: Sources) {
  for (const [f, text] of files) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text); }
  for (const p of COPY) if (existsSync(p)) cpSync(p, join(dir, p), { recursive: true });
  copyHandlerFiles(parseDocument(files.get('profile.yaml') ?? '').toJS()?.handlers, '.', dir);
  if (existsSync('package.json')) cpSync('package.json', join(dir, 'package.json'));
  if (existsSync('node_modules')) symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
}

// файлы, которые переименование не правит, но где старое имя встречается: impl/, SQL, начальные строки, экраны
function mentionsOf(symbol: string, profile: string): string[] {
  if (!CONTRACT.has(kindOf(symbol))) return [];
  const name = oldName(symbol), words = [...new Set([name, name[0].toUpperCase() + name.slice(1), snake(name)])], re = new RegExp(`(?<![A-Za-z0-9])(?:${words.join('|')})(?![A-Za-z0-9])`), out: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) { if (!['node_modules', 'dist', 'api'].includes(e.name)) walk(p); } else if (/\.(go|sql|ya?ml|csv|tsx?|jsx?)$/.test(e.name) && !e.name.startsWith('zz_') && re.test(readFileSync(p, 'utf8'))) out.push(p);
    }
  };
  for (const d of ['go/impl', 'storage', 'seed', 'web/src']) walk(d);
  if (existsSync(PROPERTIES) && re.test(readFileSync(PROPERTIES, 'utf8'))) out.unshift(PROPERTIES);
  if (re.test(profile)) out.unshift(PROFILE);
  return out;
}

// profile.yaml и mutations.yaml: текст из редактора, если открыты (read), иначе с диска. ir — модель этих же sources
export async function rename(ir: IR, sources: Sources, index: Index, symbol: string, to: string, read: (file: string) => string | undefined): Promise<Rename> {
  const kind = kindOf(symbol), from = oldName(symbol), all = index.all();
  if (to === from) return { edits: [], contract: false, mentions: [] };
  if (!all.some(o => o.decl && o.symbol === symbol)) refuse(`«${from}» добавляют инструменты — в модели этого имени нет`);
  if (!/^(fixture|section)$/.test(kind) && !(UPPER.has(kind) ? /^[A-Z][A-Za-z0-9]*$/ : /^[A-Za-z][A-Za-z0-9]*$/).test(to)) refuse(`«${to}»: нужно имя латиницей${UPPER.has(kind) ? ' с большой буквы' : ''}, без пробелов и знаков`);
  if (/^(fixture|section)$/.test(kind) && !/^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(to)) refuse(`«${to}»: нужно имя из букв, цифр, «-» и «_»`);
  if (!UPPER.has(kind) && /^[a-z]/.test(from) && /^[A-Z]/.test(to)) refuse(`«${to}»: имя — с маленькой буквы, как «${from}»`);

  if (kind === 'member' && from === 'id' && ir.aggregates[keyOf(symbol).split('.')[0]]) refuse('поле id записи называется так в языке — его не переименовать');
  // справочник: по имени вида названы его команды и представление (CreateBreed, BreedList), а по ним — API и сценарии
  if (kind === 'type' && Object.entries<any>(ir.aggregates).some(([n, a]) => a.dictionary && (n === from || a.dictionary.enum === from)))
    refuse(`«${from}» — справочник: от его имени зависят имена команд и представления, которые добавляют инструменты. Переименуйте вручную`);

  const files: Sources = new Map(sources);
  for (const f of [PROFILE, EXCEPTIONS]) { const t = read(f); if (t !== undefined) files.set(f, t); }
  const seen = new Set<string>(), edits: Edit[] = [];
  for (const o of all) if (o.symbol === symbol && !seen.has(`${o.file}@${o.start}`)) { seen.add(`${o.file}@${o.start}`); edits.push({ file: o.file, start: o.start, end: o.end, text: to }); }
  const profile = files.get(PROFILE) ?? '';
  edits.push(...profileEdits(profile, symbol, to, index));
  if (kind === 'type' && ir.aggregates[from]) {   // запись id в сценариях и образцах — по имени вида: invoice_1
    const p = idPrefixes(ir, parseYaml(profile) ?? {})[from];
    if (p === snake(from)) for (const f of sources.keys()) for (const m of files.get(f)!.matchAll(new RegExp(`(?<![\\w-])${p}(?=_\\d+(?![\\w-]))`, 'g')))
      edits.push({ file: f, start: m.index, end: m.index + p.length, text: snake(to) });
  }

  const root = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-rename-')));
  try {
    const edited = (list: Edit[]) => new Map([...files].map(([f, t]) => [f, apply(t, list.filter(e => e.file === f))]));
    const next = edited(edits), [was, now] = [join(root, 'was'), join(root, 'now')];
    copy(was, files); copy(now, next);
    const [a, b] = await Promise.all([check(was), check(now)]);
    if (!a.ir) return refuse(`модель сейчас не собирается — сначала исправьте её${a.error ? `: ${a.error}` : ''}`);
    if (!b.ir) return refuse(`с именем «${to}» модель не собирается${b.error ? `: ${b.error}` : ''}`);
    // имена значат то же
    const after = createIndexer(b.ir, new Map([...next].filter(([f]) => sources.has(f))));
    const shift = (o: Occurrence) => o.start + edits.filter(e => e.file === o.file && e.start < o.start).reduce((n, e) => n + e.text.length - (e.end - e.start), 0);
    const facts = (list: Occurrence[], place: (o: Occurrence) => number, name: (s: string) => string) => new Set(list.map(o => `${o.file}\t${place(o)}\t${name(o.symbol)}`));
    const mapped = facts(all, shift, s => mapSymbol(s, symbol, to)), found = facts(after.all(), o => o.start, s => s);
    const odd = [...mapped].find(x => !found.has(x)) ?? [...found].find(x => !mapped.has(x));
    const event = eventProblem(a.ir, b.ir, [from, to]);
    if (event) refuse(`поле события ${event} заполняется по совпадению имён — с именем «${to}» источник станет другим. Сначала задайте его явно: @eventField`);
    if (odd) { const [f, at] = odd.split('\t'); refuse(`имя «${to}» уже что-то значит: ${f}:${next.get(f)!.slice(0, Number(at)).split('\n').length}`); }
    if (a.summary !== b.summary) refuse(`с именем «${to}» сценарии дают другой итог${b.error ? `: ${b.error}` : ''}`);
    if (shape(a.ir, [from, to]) !== shape(b.ir, [from, to])) refuse(`с именем «${to}» меняется не только имя: модель стала другой`);
    // таблицы: ошибки профиля и имён колонок показывает только их построение
    const tables = (x: IR, text: string) => { try { buildRel(structuredClone(x), parseYaml(text) ?? {}); return undefined; } catch (e) { return String((e as Error).message).split('\n')[0]; } };
    const broken = parseYaml(profile)?.storage?.kind === 'postgres' && !tables(a.ir, profile) ? tables(b.ir, next.get(PROFILE)!) : undefined;
    if (broken) refuse(`с именем «${to}» не строятся таблицы: ${broken}`);
    const exceptions = files.get(EXCEPTIONS);
    if (exceptions) edits.push(...mutationEdits(exceptions, a.ir, b.ir, [from, to]));
    return { edits, contract: CONTRACT.has(kind), mentions: mentionsOf(symbol, next.get(PROFILE) ?? '') };
  } finally { rmSync(root, { recursive: true, force: true }); }
}
