// specscript adopt <id> [--write] [--json] — переход проекта на решение реестра (F05, план 1.16; src/breaking.ts).
// Без --write — отчёт: какие значения сценариев изменятся (было → стало), что перейти автоматически нельзя (вопрос
// человеку) и проверка перехода: check с включённым решением на изменённых сценариях проходит, и проходят те же
// сценарии, что до перехода (их ожидания не меняются — значит, и поведение на них). С --write — та же проверка, затем
// запись сценариев (меняются только нужные значения: форматирование и комментарии файла сохраняются) и adopt в профиль.
// Есть вопрос или проверка не прошла — ничего не пишется.
// Работает на копии проекта (каталог во временной папке): исходные файлы до записи не меняются.
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseDocument, isMap, isScalar, isSeq, type Node, type Document } from 'yaml';
import { DECISIONS } from './breaking.ts';
import { reportFor, type Diagnostic } from './diagnostics.ts';
import { momentProblem } from './moment.ts';
import { loadProfile } from './rel.ts';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'specscript.ts');
const args = process.argv.slice(2);
const JSON_OUT = args.includes('--json'), WRITE = args.includes('--write');
const report = reportFor('adopt', JSON_OUT);
const id = args.find(a => !a.startsWith('--'));
const unknown = args.filter(a => a.startsWith('--') && a !== '--json' && a !== '--write');
const decision = DECISIONS.find(d => d.id === id);
if (!decision || decision.status !== 'available' || unknown.length) {
  const known = DECISIONS.filter(d => d.status === 'available').map(d => d.id).join(', ');
  report.add({ code: 'cli.option', source: 'cli', severity: 'error',
    message: unknown.length ? `неизвестная опция ${unknown.join(' ')}: specscript adopt <id> [--write] [--json]`
      : !id ? `нужен id решения: ${known}` : !decision ? `неизвестное решение «${id}»; доступные: ${known}`
      : `решение «${id}» не включается переключателем (${decision.status === 'planned' ? 'ещё не реализовано' : 'решено без несовместимости'}); доступные: ${known}` },
    `✖ specscript adopt: ${!id ? 'нужен id решения' : `«${id}» — не доступно для перехода`} (доступные: ${known})`);
  report.finish();
  process.exit(1);
}

type Change = { file: string; line: number; scenario?: string; field: string; before: string; after: string };
type Question = { file?: string; line?: number; scenario?: string; field?: string; message: string };
const changes: Change[] = [], questions: Question[] = [];

// ---------- копия проекта: без сгенерированного, Go и зависимостей (ссылка) ----------
const root = process.cwd();
const work = mkdtempSync(join(tmpdir(), 'specscript-adopt-'));
const SKIP = new Set(['node_modules', 'go', 'out', 'web', 'dist', '.git']);
for (const e of readdirSync(root, { withFileTypes: true })) if (!SKIP.has(e.name)) cpSync(join(root, e.name), join(work, e.name), { recursive: true });
if (existsSync(join(root, 'node_modules'))) symlinkSync(resolve(root, 'node_modules'), join(work, 'node_modules'), 'dir');
const cleanup = () => rmSync(work, { recursive: true, force: true });

// профиль копии: решение выключено (старая форма — предупреждения) или включено (проверка перехода)
const profileText = existsSync(join(root, 'profile.yaml')) ? readFileSync(join(root, 'profile.yaml'), 'utf8') : '';
const already = (() => { try { return (loadProfile(join(root, 'profile.yaml')).adopt ?? []).includes(decision.id)
  || (decision.id === 'inputs-strict' && loadProfile(join(root, 'profile.yaml')).api?.scenarioInputs === 'strict'); } catch { return false; } })();
function profileWith(on: boolean): string {
  const doc = parseDocument(profileText);
  const list = ((doc.get('adopt') as any)?.toJSON?.() ?? []) as string[];
  const rest = list.filter(x => x !== decision!.id);
  if (on) rest.push(decision!.id);
  if (rest.length) doc.set('adopt', doc.createNode(rest, { flow: true })); else doc.delete('adopt');
  if (decision!.id === 'inputs-strict' && doc.getIn(['api', 'scenarioInputs']) !== undefined) doc.deleteIn(['api', 'scenarioInputs']);
  return doc.toString();
}
function check(on: boolean): { ok: boolean; summary: any; diagnostics: Diagnostic[] } {
  writeFileSync(join(work, 'profile.yaml'), profileWith(on));
  const r = spawnSync(process.execPath, [BIN, 'check', '--json'], { cwd: work, encoding: 'utf8', env: { ...process.env } });
  try { return JSON.parse(r.stdout); } catch { return { ok: false, summary: {}, diagnostics: [{ code: 'cli.execution', source: 'cli', severity: 'error', message: `${r.stdout}${r.stderr}`.trim() } as any] }; }
}

// ---------- правка значения в тексте файла: замены по позициям узлов YAML (форма файла сохраняется) ----------
type Edit = { start: number; end: number; text: string };
const edits = new Map<string, Edit[]>();
const texts = new Map<string, string>();
const docs = new Map<string, Document>();
const textOf = (file: string) => { if (!texts.has(file)) texts.set(file, readFileSync(join(work, file), 'utf8')); return texts.get(file)!; };
const docOf = (file: string) => { if (!docs.has(file)) docs.set(file, parseDocument(textOf(file), { keepSourceTokens: true })); return docs.get(file)!; };
const lineAt = (file: string, off: number) => textOf(file).slice(0, off).split('\n').length;
const offsetOf = (file: string, line: number, column: number) => {
  const lines = textOf(file).split('\n');
  return lines.slice(0, line - 1).reduce((s, l) => s + l.length + 1, 0) + column - 1;
};
const edit = (file: string, e: Edit) => edits.set(file, [...(edits.get(file) ?? []), e]);
function applyEdits() {
  for (const [file, list] of edits) {
    let text = textOf(file);
    for (const e of [...list].sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.text + text.slice(e.end);
    writeFileSync(join(work, file), text);
    texts.set(file, text); docs.delete(file);
  }
  edits.clear();
}
// все узлы документа (для поиска по позиции)
function* nodes(n: unknown): Generator<Node> {
  if (isMap(n)) for (const p of n.items) { if (p.key) yield* nodes(p.key); if (p.value) yield* nodes(p.value); }
  if (isSeq(n)) for (const x of n.items) yield* nodes(x);
  if (n && (isMap(n) || isSeq(n) || isScalar(n))) yield n as Node;
}
// значение с той же кавычкой, что в исходнике
const quoted = (file: string, start: number, value: string) => {
  const q = textOf(file)[start];
  return q === '"' || q === "'" ? `${q}${value}${q}` : value;
};

// ---------- moment-strict: момент к RFC 3339 с поясом проекта (часы операция не читает — поведение не меняется) ----------
const zone = (() => { try { return loadProfile(join(root, 'profile.yaml')).project?.timezone ?? 'UTC'; } catch { return 'UTC'; } })();
// смещение пояса в местное время date+time (как specrt: местное время → момент), «+03:00»
function offsetAt(local: string): string {
  const parts = (ms: number) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map(p => [p.type, p.value]));
  const off = (ms: number) => { const p = parts(ms); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms; };
  const asUtc = Date.parse(`${local}Z`);
  const o = off(asUtc - off(asUtc));
  if (o === 0) return 'Z';
  const m = Math.abs(o) / 60000;
  return `${o < 0 ? '-' : '+'}${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
function strictMoment(v: string): string | undefined {
  const problem = momentProblem(v);
  if (problem === 'дата без времени и пояса') return `${v}T00:00:00${offsetAt(`${v}T00:00:00`)}`;
  if (problem === 'время без пояса (Z или ±ЧЧ:ММ)') {
    const t = v.replace(' ', 'T'), local = /T\d{2}:\d{2}$/.test(t) ? `${t}:00` : t;
    return `${t}${offsetAt(local)}`;
  }
  return undefined;
}
function fixMoment(d: Diagnostic) {
  const loc = d.location;
  if (!loc?.line || !loc.column) { questions.push({ scenario: d.scenario, field: d.field, message: `не найдено место момента: ${d.message}` }); return; }
  const off = offsetOf(loc.file, loc.line, loc.column);
  const node = [...nodes(docOf(loc.file).contents)].find(n => isScalar(n) && n.range?.[0] === off && typeof n.value === 'string');
  const before = (node as any)?.value as string | undefined;
  const after = before !== undefined ? strictMoment(before) : undefined;
  if (!node || before === undefined || !after || momentProblem(after)) {
    questions.push({ file: loc.file, line: loc.line, scenario: d.scenario, field: d.field,
      message: `момент «${before ?? '?'}» не переводится автоматически: ${before ? (after && momentProblem(after)) || momentProblem(before) : 'нет значения'}` });
    return;
  }
  edit(loc.file, { start: node.range![0], end: node.range![1], text: quoted(loc.file, node.range![0], after) });
  changes.push({ file: loc.file, line: loc.line, scenario: d.scenario, field: d.field!, before, after });
}

// ---------- inputs-strict: явное нулевое значение пропущенного поля (прямой вызов берёт то же значение) ----------
// параметры команды по IR копии
const irOf = () => JSON.parse(readFileSync(join(work, 'out/model.ir.json'), 'utf8'));
function paramOf(command: string, name: string): any {
  for (const a of Object.values<any>(irOf().aggregates)) {
    const c = a.commands?.[command] ?? Object.values<any>(a.commands ?? {}).find((x: any) => x.name === command);
    if (c?.params?.[name]) return c.params[name];
  }
}
const zeroOf = (p: any): string | undefined => p?.type === 'int' || p?.type === 'decimal' ? '0' : p?.type === 'string' ? '""' : p?.type === 'list' ? '[]' : undefined;
// сценарий по id во всех файлах копии: узел сценария и файл
function scenarioNode(sid: string): { file: string; node: any } | undefined {
  for (const f of readdirSync(join(work, 'spec')).filter(x => x.endsWith('.scenarios.yaml')).sort()) {
    const file = `spec/${f}`, seq = docOf(file).get('scenarios') as any;
    const node = isSeq(seq) ? seq.items.find((s: any) => isMap(s) && s.get('id') === sid) : undefined;
    if (node) return { file, node };
  }
}
function fixInput(d: Diagnostic) {
  const m = /^when\.([^.]+)\.(.+)$/.exec(d.field ?? '');
  const others = /так же — ([^:]+):/.exec(d.message)?.[1].split(', ') ?? [];
  const where = d.scenario ? scenarioNode(d.scenario) : undefined;
  const when = where?.node.get('when', true);
  const args = isMap(when) ? when.get(m?.[1], true) : undefined;
  if (!m || !where || !isMap(when)) { questions.push({ scenario: d.scenario, field: d.field, message: `вход не найден для автоматического перехода (сценарий с шагами или таблица examples): ${d.message}` }); return; }
  const { file } = where;
  const fields = [m[2], ...others];
  const add: string[] = [];
  for (const k of fields) {
    const zero = zeroOf(paramOf(m[1], k));
    if (!zero) { questions.push({ file, line: lineAt(file, when.range![0]), scenario: d.scenario, field: `when.${m[1]}.${k}`, message: `нулевое значение поля «${k}» (${paramOf(m[1], k)?.type ?? '?'}) — не определяется автоматически: задайте значение явно` }); return; }
    const cur = isMap(args) ? args.get(k, true) : undefined;
    if (isScalar(cur) && cur.value === null && cur.range && cur.range[1] > cur.range[0]) {
      edit(file, { start: cur.range[0], end: cur.range[1], text: zero });
      changes.push({ file, line: lineAt(file, cur.range[0]), scenario: d.scenario, field: `when.${m[1]}.${k}`, before: 'null', after: zero });
    } else if (cur === undefined || cur === null) add.push(k);
    else { questions.push({ file, scenario: d.scenario, field: `when.${m[1]}.${k}`, message: `значение «${k}» не распознано: ${d.message}` }); return; }
  }
  if (!add.length) return;
  const text = textOf(file), pairs = add.map(k => `${k}: ${zeroOf(paramOf(m[1], k))}`);
  if (isMap(args) && args.flow && args.range) {
    const close = text.lastIndexOf('}', args.range[1]);
    const inner = text.slice(args.range[0] + 1, close).trim();
    edit(file, { start: close, end: close, text: inner ? `, ${pairs.join(', ')}` : pairs.join(', ') });
    if (!inner) { const open = args.range[0]; edit(file, { start: open + 1, end: close, text: '' }); }
  } else if (isMap(args) && args.items.length && args.range) {
    const first = args.items[0].key as any, col = first.range[0] - text.lastIndexOf('\n', first.range[0] - 1) - 1;
    const last = args.items[args.items.length - 1].value as any;
    const end = text.indexOf('\n', last?.range?.[1] ?? args.range[1]);
    edit(file, { start: end, end, text: pairs.map(p => `\n${' '.repeat(col)}${p}`).join('') });
  } else {
    questions.push({ file, scenario: d.scenario, field: d.field, message: `параметры команды ${m[1]} записаны не объектом: задайте ${pairs.join(', ')} явно` });
    return;
  }
  for (const k of add) changes.push({ file, line: lineAt(file, (args as any).range[0]), scenario: d.scenario, field: `when.${m[1]}.${k}`, before: '—', after: zeroOf(paramOf(m[1], k))! });
}

// adopt в тексте профиля: только добавленный id (остальной профиль — как был, с комментариями и выравниванием)
function withAdopt(text: string, add: string): string {
  const doc = parseDocument(text);
  const seq = doc.get('adopt', true) as any;
  if (seq === undefined) return `${text.endsWith('\n') || !text ? text : `${text}\n`}adopt: [${add}]\n`;
  if (isSeq(seq) && seq.flow && seq.range) {
    const close = text.lastIndexOf(']', seq.range[1]);
    const inner = text.slice(seq.range[0] + 1, close).trim();
    const head = text.slice(0, close).trimEnd(), pad = text.slice(head.length, close);   // пробел перед «]» — как был
    return head + (inner ? `, ${add}` : add) + pad + text.slice(close);
  }
  if (isSeq(seq) && seq.items.length && seq.range) {
    const last = seq.items[seq.items.length - 1] as any, first = seq.items[0] as any;
    const dash = text.lastIndexOf('-', first.range[0]), col = dash - text.lastIndexOf('\n', dash - 1) - 1;
    const end = text.indexOf('\n', last.range[1]);
    const at = end === -1 ? text.length : end;
    return `${text.slice(0, at)}\n${' '.repeat(col)}- ${add}${text.slice(at)}`;
  }
  throw new Error('profile.yaml: adopt — ожидался список');
}

// ---------- переход ----------
const before = check(false);
let current = before;
if (!before.diagnostics.some(d => d.severity === 'error')) {
  for (let round = 0; round < 5; round++) {
    const old = current.diagnostics.filter(d => d.code === decision.warning);
    if (!old.length) break;
    const n = changes.length + questions.length;
    for (const d of old) (decision.id === 'moment-strict' ? fixMoment : fixInput)(d);
    applyEdits();
    if (questions.length || changes.length === n) break;
    current = check(false);
  }
}
const after = before.diagnostics.some(d => d.severity === 'error') || questions.length ? undefined : check(true);
const errorsOf = (r: typeof before) => r.diagnostics.filter(d => d.severity === 'error');
const transition = after ? {
  ok: after.ok && after.summary.total === before.summary.total && after.summary.passed === before.summary.passed,
  total: after.summary.total, passed: after.summary.passed, before: { total: before.summary.total, passed: before.summary.passed },
  errors: errorsOf(after).map(d => `${d.code}${d.scenario ? ` ${d.scenario}` : ''}: ${d.message}`),
} : undefined;

const files = [...new Set(changes.map(c => c.file))];
const writable = !!transition?.ok && !questions.length;
if (WRITE && writable) {
  for (const f of files) writeFileSync(join(root, f), readFileSync(join(work, f), 'utf8'));
  if (!already) writeFileSync(join(root, 'profile.yaml'), withAdopt(profileText, decision.id));
}
cleanup();

// ---------- отчёт ----------
const out = (s: string) => { if (!JSON_OUT) console.log(s); };
if (errorsOf(before).length) for (const d of errorsOf(before)) report.add(d, `✖ ${d.message}`);
out(`Решение ${decision.id}: ${decision.title}${already ? ' — уже включено в profile.yaml' : ''}`);
for (const c of changes) out(`  ${c.file}:${c.line}  ${c.scenario ?? ''}: ${c.field} — ${c.before} → ${c.after}`);
if (!changes.length && !questions.length && !errorsOf(before).length) out('  старой формы нет — сценарии не меняются');
for (const q of questions) report.add({ code: 'adopt.question', source: 'adopt', severity: 'warning', message: q.message,
  ...(q.file && { location: { file: q.file, ...(q.line && { line: q.line }) } }), ...(q.scenario && { scenario: q.scenario }), ...(q.field && { field: q.field }) },
  `  ? ${q.file ?? ''}${q.line ? `:${q.line}` : ''} ${q.scenario ?? ''}: ${q.message}`);
if (transition) {
  out(`Проверка перехода: check с ${decision.id} — ${transition.ok ? 'пройдена' : 'не пройдена'}: сценариев ${transition.passed}/${transition.total} (до перехода ${transition.before.passed}/${transition.before.total})`);
  if (!transition.ok) report.add({ code: 'adopt.transition', source: 'adopt', severity: 'error',
    message: `после перехода check с ${decision.id} не проходит или проходит другой набор сценариев: ${transition.errors.slice(0, 3).join('; ') || `${transition.passed}/${transition.total} против ${transition.before.passed}/${transition.before.total}`}` });
}
const written = WRITE && writable;
if (WRITE && written) out(`Записано: ${[...files, ...(already ? [] : ['profile.yaml (adopt)'])].join(', ') || 'нечего'}`);
if (WRITE && !written) report.add({ code: 'adopt.write', source: 'adopt', severity: 'error', message: 'ничего не записано: есть вопросы или проверка перехода не пройдена' },
  '✖ ничего не записано: есть вопросы или проверка перехода не пройдена');
if (!WRITE && writable && (changes.length || !already)) out(`Записать: npx specscript adopt ${decision.id} --write`);
report.finish({ result: { decision: decision.id, already, changes, questions: questions.length, ...(transition && { transition }), written } });
