// specscript migrate strict [--write] [--json] — перевод сценариев в строгие формы 1.17 (план 1.17, D2; до 1.17 —
// specscript adopt moment-strict | inputs-strict). Момент (at, строки examples) — к RFC 3339 с поясом проекта; пропущенное
// обязательное поле тела, которое HTTP отклонит (scenario.http-input), — явным нулевым значением (прямой вызов брал его же).
// Без --write — отчёт: какие значения изменятся (было → стало), что не переводится автоматически (вопрос человеку) и
// проверка перехода: check на изменённых сценариях проходит целиком, набор сценариев тот же. С --write —
// та же проверка, затем запись сценариев (меняются только нужные значения: форма файла и комментарии сохраняются) и
// удаление из профиля прежних ключей adopt и api.scenarioInputs. Есть вопрос или проверка не прошла — ничего не пишется.
// Работает на копии проекта (каталог во временной папке): исходные файлы до записи не меняются.
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseDocument, isMap, isScalar, isSeq, type Node, type Document } from 'yaml';
import { reportFor, type Diagnostic } from './diagnostics.ts';
import { copyHandlerFiles } from './handlers.ts';
import { momentProblem } from './moment.ts';
import { loadProfile } from './rel.ts';
import { scenarioDocument, type MomentIssue } from './scenario-yaml.ts';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'specscript.ts');
const args = process.argv.slice(2);
const JSON_OUT = args.includes('--json'), WRITE = args.includes('--write');
const report = reportFor('migrate', JSON_OUT);
const unknown = args.filter(a => a !== '--json' && a !== '--write');
if (unknown.length) {
  report.add({ code: 'cli.option', source: 'cli', severity: 'error', message: `неизвестная опция ${unknown.join(' ')}: specscript migrate strict [--write] [--json]` },
    `✖ specscript migrate strict: неизвестная опция ${unknown.join(' ')}`);
  report.finish();
  process.exit(1);
}

type Change = { file: string; line: number; scenario?: string; field: string; before: string; after: string };
type Question = { file?: string; line?: number; scenario?: string; field?: string; message: string };
const changes: Change[] = [], questions: Question[] = [];

// ---------- копия проекта: без сгенерированного, Go и зависимостей (ссылка) ----------
const root = process.cwd();
const work = mkdtempSync(join(tmpdir(), 'specscript-migrate-'));
const SKIP = new Set(['node_modules', 'go', 'out', 'web', 'dist', '.git']);
for (const e of readdirSync(root, { withFileTypes: true })) if (!SKIP.has(e.name)) cpSync(join(root, e.name), join(work, e.name), { recursive: true });
if (existsSync(join(root, 'node_modules'))) symlinkSync(resolve(root, 'node_modules'), join(work, 'node_modules'), 'dir');
const cleanup = () => rmSync(work, { recursive: true, force: true });

// профиль копии — без прежних ключей adopt и api.scenarioInputs (с 1.17 они — ошибка профиля)
const PROFILE = join(root, 'profile.yaml');
const profileText = existsSync(PROFILE) ? readFileSync(PROFILE, 'utf8') : '';
const retired = (() => { const d = parseDocument(profileText); return [...(d.has('adopt') ? ['adopt'] : []), ...(d.hasIn(['api', 'scenarioInputs']) ? ['api.scenarioInputs'] : [])]; })();
if (existsSync(PROFILE)) writeFileSync(join(work, 'profile.yaml'), withoutRetired(profileText));
copyHandlerFiles(parseDocument(profileText).toJS()?.handlers, root, work);
function check(): { ok: boolean; summary: any; diagnostics: Diagnostic[] } {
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

// ---------- момент: к RFC 3339 с поясом проекта (так его понимала и прежняя форма: местное время пояса проекта) ----------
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
function fixMoment(d: Pick<Diagnostic, 'location' | 'scenario' | 'field' | 'message'>) {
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

// ---------- вход HTTP: явное нулевое значение пропущенного поля (прямой вызов брал то же значение) ----------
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


// профиль без прежних ключей: строки пары удаляются целиком (остальной профиль — как был, с комментариями)
function withoutRetired(text: string): string {
  const doc = parseDocument(text);
  const cuts: [number, number][] = [];
  const lineStart = (off: number) => text.lastIndexOf('\n', off - 1) + 1;
  const lineEnd = (off: number) => { const e = text.indexOf('\n', Math.max(off - 1, 0)); return e === -1 ? text.length : e + 1; };
  const pairOf = (map: any, key: string) => isMap(map) ? map.items.find((p: any) => isScalar(p.key) && p.key.value === key) : undefined;
  const cut = (p: any) => { const from = lineStart(p.key.range[0]), to = lineEnd(p.value?.range?.[1] ?? p.key.range[1]); cuts.push([from, to]); };
  const adopt = pairOf(doc.contents, 'adopt');
  if (adopt) cut(adopt);
  const api: any = pairOf(doc.contents, 'api'), inputs = api && pairOf(api.value, 'scenarioInputs');
  if (inputs && api.value.items.length === 1) cut(api);
  else if (inputs && api.value.flow) {
    // строчный объект: пара до следующего ключа (или с запятой перед ней, если последняя)
    const i = api.value.items.indexOf(inputs), next = api.value.items[i + 1];
    if (next) cuts.push([inputs.key.range[0], next.key.range[0]]);
    else { const prev = api.value.items[i - 1]; cuts.push([prev.value?.range?.[1] ?? prev.key.range[1], inputs.value.range[1]]); }
  } else if (inputs) cut(inputs);
  let out = text;
  for (const [a, b] of cuts.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + out.slice(b);
  return out;
}

// ---------- переход ----------
// 1. моменты — по сценариям копии (каждый файл целиком: check остановился бы на первом)
const momentFiles = existsSync(join(work, 'spec')) ? readdirSync(join(work, 'spec')).filter(x => x.endsWith('.scenarios.yaml')).sort() : [];
for (const f of momentFiles) {
  const file = `spec/${f}`, moments: MomentIssue[] = [];
  try { scenarioDocument(textOf(file), file, { moments }); } catch { /* прочие ошибки файла покажет check */ }
  for (const m of moments) fixMoment({ ...m.diagnostic, field: m.diagnostic.field ?? 'at' });
}
applyEdits();
// 2. входы HTTP — по ошибкам check (до пяти проходов: после правки поля может открыться следующее)
const before = check();
const errorsOf = (r: typeof before) => r.diagnostics.filter(d => d.severity === 'error');
const blocking = (r: typeof before) => errorsOf(r).filter(d => d.code !== 'scenario.http-input');
let current = before;
if (!blocking(before).length && !questions.length) {
  for (let round = 0; round < 5; round++) {
    const old = current.diagnostics.filter(d => d.code === 'scenario.http-input');
    if (!old.length) break;
    const n = changes.length + questions.length;
    for (const d of old) fixInput(d);
    applyEdits();
    if (questions.length || changes.length === n) break;
    current = check();
  }
}
const after = blocking(before).length || questions.length ? undefined : current === before && !changes.length ? before : check();
const transition = after ? {
  ok: after.ok && after.summary.total === before.summary.total,   // все проходят, набор тот же
  total: after.summary.total, passed: after.summary.passed, before: { total: before.summary.total, passed: before.summary.passed },
  errors: errorsOf(after).map(d => `${d.code}${d.scenario ? ` ${d.scenario}` : ''}: ${d.message}`),
} : undefined;

const files = [...new Set(changes.map(c => c.file))];
const writable = !!transition?.ok && !questions.length;
const written = WRITE && writable;
if (written) {
  for (const f of files) writeFileSync(join(root, f), readFileSync(join(work, f), 'utf8'));
  if (retired.length) writeFileSync(PROFILE, withoutRetired(profileText));
}
cleanup();

// ---------- отчёт ----------
const out = (s: string) => { if (!JSON_OUT) console.log(s); };
for (const d of blocking(before)) report.add(d, `✖ ${d.message}`);
out('Строгие формы сценариев (1.17): момент — RFC 3339 с поясом; вход — как его примет HTTP');
for (const c of changes) out(`  ${c.file}:${c.line}  ${c.scenario ?? ''}: ${c.field} — ${c.before} → ${c.after}`);
if (retired.length) out(`  profile.yaml: ${retired.join(', ')} — убрать (с 1.17 не нужен)`);
if (!changes.length && !questions.length && !retired.length && !blocking(before).length) out('  старой формы нет — сценарии не меняются');
for (const q of questions) report.add({ code: 'migrate.question', source: 'migrate', severity: 'warning', message: q.message,
  ...(q.file && { location: { file: q.file, ...(q.line && { line: q.line }) } }), ...(q.scenario && { scenario: q.scenario }), ...(q.field && { field: q.field }) },
  `  ? ${q.file ?? ''}${q.line ? `:${q.line}` : ''} ${q.scenario ?? ''}: ${q.message}`);
if (transition) {
  out(`Проверка перехода: check — ${transition.ok ? 'пройдена' : 'не пройдена'}: сценариев ${transition.passed}/${transition.total} (до правки входов ${transition.before.passed}/${transition.before.total})`);
  if (!transition.ok) report.add({ code: 'migrate.transition', source: 'migrate', severity: 'error',
    message: `после перехода check не проходит или проходит другой набор сценариев: ${transition.errors.slice(0, 3).join('; ') || `${transition.passed}/${transition.total} против ${transition.before.passed}/${transition.before.total}`}` });
}
if (written) out(`Записано: ${[...files, ...(retired.length ? ['profile.yaml'] : [])].join(', ') || 'нечего'}`);
if (WRITE && !written) report.add({ code: 'migrate.write', source: 'migrate', severity: 'error', message: 'ничего не записано: есть вопросы или проверка перехода не пройдена' },
  '✖ ничего не записано: есть вопросы или проверка перехода не пройдена');
if (!WRITE && writable && (changes.length || retired.length)) out('Записать: npx specscript migrate strict --write');
report.finish({ result: { changes, retired, questions: questions.length, ...(transition && { transition }), written } });
