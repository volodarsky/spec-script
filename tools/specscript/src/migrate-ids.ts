// specscript migrate ids [--write] — разовый переход готового проекта на числовые ключи (profile: storage.keys: bigint) и @idKey("uuid"):
// переписывает id агрегатов в сценариях (given, when, then, query, read) и образцах модели (@sample, @sampleFor).
//   Что такое id, определяется по модели: поле id, @ref, @refs, параметры-ссылки, when.on, then.ids — а не по совпадению текста.
//   Новая запись — «агрегат_число»: kno_case_1, sub_task_3 (префикс — имя агрегата или profile: storage.idPrefix); так же
//   и у @idKey("uuid"). Каждому прежнему id — одна запись во всех файлах, числа — по порядку. Справочники не трогаются.
//   id созданного командой (в then) — следующий по порядку после id этого вида в given: тот же выдадут симулятор и Go-тесты.
//   Строка без типа в модели (поле события, получатель уведомления), равная известному id, заменяется «по значению»;
//   id внутри текста (ссылка, составной ключ) — тоже. Все такие замены выводятся списком на проверку.
// --write проверяет результат на копии: если сценарии проходили, а после замен не проходят, файлы не меняются.
// Без --write — только отчёт. Запускается из корня проекта после `specscript ir`.

import { readFileSync, writeFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { isMap, isSeq, isScalar, type Node } from 'yaml';
import { scenarioDocument } from './scenario-yaml.ts';
import { loadIR, idKinds, idPrefixes, idNumber } from './lib.ts';
import { checkCopy, projectCopy } from './project-copy.ts';
import { idWalker, type Access, type Ctx, type Created } from './scenario-ids.ts';

const ir: any = loadIR('out/model.ir.json');
const KINDS = idKinds(ir), PREFIX = idPrefixes(ir);
// запись «агрегат_число» и число за ней
const note = (type: string, n: number) => `${PREFIX[type]}_${n}`;
const noteNumber = (type: string, id: string): number | undefined => {
  const m = new RegExp(`^${PREFIX[type]}_(\\d+)$`).exec(id);
  return m ? Number(m[1]) : idNumber(KINDS[type], id);   // число без префикса и UUID из сценария — тоже уже ключ
};
const WRITE = process.argv.includes('--write');
if (!Object.values(KINDS).some(k => k !== 'text')) {
  console.log('✖ переписывать нечего: id всех агрегатов — строки. Сначала включите profile.yaml: storage.keys: bigint (или @idKey("uuid") в модели).');
  process.exit(1);
}

// ---------- вхождения ----------
// место в файле, где стоит строка: type — вид id по модели (нет — строка без вида), ctx — сценарий (given, созданные командой)
type Occ = { file: string; start: number; end: number; old: string; type?: string; ctx: Ctx; byValue?: true };
const occs: Occ[] = [];
const texts = new Map<string, string>();
const lineOf = (file: string, off: number) => texts.get(file)!.slice(0, off).split('\n').length;
const at = (o: Occ) => `${o.file}:${lineOf(o.file, o.start)}  ${o.ctx.scenario ? o.ctx.scenario + ': ' : ''}${o.ctx.where}`;
const agg = (t: string) => ir.aggregates[t];
const refOf = (f: any): string | undefined => (typeof f?.type === 'string' && f.type.startsWith('ref:') ? f.type.slice(4) : undefined);

// узлы YAML с позициями в тексте — тот же обход, что у проверки записи id (src/scenario-ids.ts)
const yamlNodes: Access<Node> = {
  map: n => (isMap(n) ? n.items.map(p => [String((p.key as any)?.value), p.value as Node] as [string, Node]) : undefined),
  seq: n => (isSeq(n) ? (n.items as Node[]) : undefined),
  scalar: n => (isScalar(n) && (typeof n.value === 'string' || typeof n.value === 'number') ? n.value : undefined),
};
let FILE = '';
const walk = idWalker<Node>(ir, yamlNodes, (n, v, type, ctx) => {
  if (n.range && v !== '') occs.push({ file: FILE, start: n.range[0], end: n.range[1], old: String(v), type, ctx });
});

const files = existsSync('spec') ? readdirSync('spec').filter(f => f.endsWith('.scenarios.yaml')).sort().map(f => `spec/${f}`) : [];
// ---------- образцы модели: @sample(#{ … }) и @sampleFor(Статус, #{ … }) перед model Имя ----------
const tsp = existsSync('tsp') ? readdirSync('tsp').filter(f => f.endsWith('.tsp')).sort().map(f => `tsp/${f}`) : [];
for (const file of tsp) {
  const text = readFileSync(file, 'utf8');
  texts.set(file, text);
  for (const m of text.matchAll(/@sample(?:For)?\(/g)) {
    let i = m.index! + m[0].length, depth = 1, inStr = false;
    for (; i < text.length && depth; i++) {
      const ch = text[i];
      if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; }
      else if (ch === '"') inStr = true; else if (ch === '(') depth++; else if (ch === ')') depth--;
    }
    const start = m.index! + m[0].length, end = i - 1;
    const model = /\bmodel\s+(\w+)/.exec(text.slice(end))?.[1], a = model && agg(model);
    if (!a) continue;
    const span = text.slice(start, end);
    // поле: "значение"  и  поле: #["a", "b"]
    for (const km of span.matchAll(/(\w+)\s*:\s*(?:"((?:[^"\\]|\\.)*)"|#\[([^\]]*)\])/g)) {
      const key = km[1], f = key === 'id' ? { type: `ref:${model}` } : a.fields[key];
      const one = refOf(f), many = f?.type === 'list' ? refOf(f.of) : undefined;
      const base = start + km.index!;
      if (km[2] !== undefined && one) {
        const s = base + km[0].lastIndexOf(`"${km[2]}"`);
        occs.push({ file, start: s, end: s + km[2].length + 2, old: km[2], type: one, ctx: { scenario: '', where: `образец ${model}.${key}` } });
      } else if (km[2] !== undefined && a.fields[key]?.type === 'string') {
        // строка без вида: id может быть её частью (составной ключ) — разберётся общий проход
        const s = base + km[0].lastIndexOf(`"${km[2]}"`);
        occs.push({ file, start: s, end: s + km[2].length + 2, old: km[2], ctx: { scenario: '', where: `образец ${model}.${key}` } });
      } else if (km[3] !== undefined && many) {
        const lb = base + km[0].indexOf('#[') + 2;
        for (const sm of km[3].matchAll(/"((?:[^"\\]|\\.)*)"/g))
          occs.push({ file, start: lb + sm.index!, end: lb + sm.index! + sm[0].length, old: sm[1], type: many, ctx: { scenario: '', where: `образец ${model}.${key}` } });
      }
    }
  }
}
// ---------- сценарии ----------
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  texts.set(file, text);
  FILE = file;
  const list = scenarioDocument(text, file, { ir }).tree.get('scenarios', true) as Node;
  for (const sc of yamlNodes.seq(list) ?? []) walk.scenario(sc);
}

// ---------- новые id ----------
// известные прежние id по видам агрегатов (из мест, где вид id задаёт модель)
const known = new Map<string, Set<string>>();   // прежний id -> виды агрегатов
for (const o of occs) if (o.type && KINDS[o.type] !== 'text') (known.get(o.old) ?? known.set(o.old, new Set()).get(o.old)!).add(o.type);
// прежний предсказуемый id созданного («<id>-r», «<агрегат>-new») мог нигде не стоять как id — он тоже известен
for (const o of occs) for (const [t, l] of o.ctx.created ?? []) if (KINDS[t] !== 'text') {
  const was = l.factory ? `${t.toLowerCase()}-new` : l.mainId !== undefined ? `${l.mainId}-r` : undefined;
  if (was) (known.get(was) ?? known.set(was, new Set()).get(was)!).add(t);
}
// id созданного командой сценария: вид создаётся командой, а в given такого id нет
const isLocal = (o: Occ, type: string): Created | undefined => {
  const l = o.ctx.created?.get(type);
  const among = (ids?: Set<string>) => !!ids && [...ids].some(id => canon(type, id) === canon(type, o.old));
  if (!l || among(o.ctx.given?.[type])) return;
  // ссылка на запись того же вида из параметра («предыдущая версия») — не сама созданная запись (#8)
  return ownId(o, type) || !among(o.ctx.inputs?.[type]) ? l : undefined;
};
const ownId = (o: Occ, type: string) => o.ctx.where === `then.created: ${type}.id`;
const mapped = new Map<string, string>();   // «Вид|прежний id» -> новая запись
// один id в разных записях: в сценарии — case_1, у образца в IR — число или UUID
const canon = (type: string, id: string): string => {
  const n = noteNumber(type, id);
  return n !== undefined ? note(type, n) : mapped.get(`${type}|${id}`) ?? id;
};
// соответствие прошлых запусков: проект, переведённый не до конца, доводится — прежний id помнится, даже если как id его уже нигде нет
const MEMO = 'out/migrate-ids.json';
const memo: Record<string, string> = existsSync(MEMO) ? JSON.parse(readFileSync(MEMO, 'utf8')) : {};
for (const [k, v] of Object.entries(memo)) {
  const [type, old] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
  if (!PREFIX[type] || noteNumber(type, v) === undefined) continue;   // вид или префикс с тех пор изменился
  mapped.set(k, v);
  (known.get(old) ?? known.set(old, new Set()).get(old)!).add(type);
}
// строка без вида: равна известному id ровно одного вида — это он
const ambiguous: Occ[] = [];
for (const o of occs) if (!o.type) {
  const ts = known.get(o.old);
  // (голое число — не признак id: «по значению» его не трогаем)
  if (ts?.size === 1 && !/^\d+$/.test(o.old)) { o.type = [...ts][0]; o.byValue = true; }
  else if (ts && ts.size > 1 && ![...ts].every(t => noteNumber(t, o.old) !== undefined)) ambiguous.push(o);   // уже в новом виде — не вопрос
}
const taken: Record<string, Set<number>> = {}, counter: Record<string, number> = {};
for (const [k, v] of mapped) { const t = k.slice(0, k.indexOf('|')); (taken[t] ??= new Set()).add(noteNumber(t, v)!); }
const typedOccs = occs.filter(o => o.type && KINDS[o.type] !== 'text');
// id, за которым уже стоит число (kno_case_5, "5", UUID из сценария), число сохраняет
for (const o of typedOccs) if (!isLocal(o, o.type!)) {
  const n = noteNumber(o.type!, o.old);
  if (n !== undefined) { mapped.set(`${o.type}|${o.old}`, note(o.type!, n)); (taken[o.type!] ??= new Set()).add(n); }
}
const newId = (type: string, old: string) => {
  const k = `${type}|${old}`, key = noteNumber(type, old);
  if (key !== undefined) return note(type, key);   // уже ключ (в том числе id образца безымянной записи) — номер тот же
  if (!mapped.has(k)) {
    let n: number;
    do n = counter[type] = (counter[type] ?? 0) + 1; while (taken[type]?.has(n));
    (taken[type] ??= new Set()).add(n);
    mapped.set(k, note(type, n));
  }
  return mapped.get(k)!;
};
for (const o of typedOccs) if (!isLocal(o, o.type!)) newId(o.type!, o.old);

// созданный командой: следующий по порядку после id этого вида в given сценария
const localId = (o: Occ, l: Created): string => {
  const given = [...(o.ctx.given?.[l.crType] ?? [])].map(old => noteNumber(l.crType, newId(l.crType, old)) ?? 0);
  const max = Math.max(0, ...given), was = noteNumber(l.crType, o.old);
  // ветка создаёт несколько записей вида: ссылка на вторую — уже верный номер
  if (!ownId(o, l.crType) && was !== undefined && was > max && was <= max + l.count) return note(l.crType, was);
  return note(l.crType, max + 1 + (ownId(o, l.crType) ? o.ctx.nth ?? 0 : 0));
};
// ---------- правки ----------
type Edit = { start: number; end: number; text: string; unchanged: boolean };
const edits = new Map<string, Map<number, Edit>>();
const byValue = new Map<string, number>();
let changed = 0;
// Общий узел набора, шаблона или ячейки посещается для каждого использования.
// Меняем диапазон один раз, а неоднозначность обнаруживаем до первой записи.
function edit(o: Occ, text: string, unchanged = false) {
  const file = edits.get(o.file) ?? new Map<number, Edit>();
  const prev = file.get(o.start);
  if (prev && prev.text !== text) throw new Error(`${at(o)}: общему значению нужны разные id — ${prev.text} и ${text}`);
  if (prev) return false;
  file.set(o.start, { start: o.start, end: o.end, text, unchanged });
  edits.set(o.file, file);
  if (unchanged) return false;
  changed++;
  return true;
}
for (const o of typedOccs) {
  const l = isLocal(o, o.type!);
  const id = l ? localId(o, l) : newId(o.type!, o.old);
  // в YAML запись — без кавычек, в образце модели — строка
  const src = texts.get(o.file)!.slice(o.start, o.end), text = o.file.endsWith('.tsp') ? JSON.stringify(id) : id;
  // Даже если первая строка уже содержит требуемый id, другая строка
  // может вычислить иной номер для созданного агрегата в том же then.
  if (!edit(o, text, src === text || src === JSON.stringify(id))) continue;
  if (o.byValue) byValue.set(`${o.type} ${o.old} → ${id}`, (byValue.get(`${o.type} ${o.old} → ${id}`) ?? 0) + 1);
}
// id внутри текста (ключ, ссылка, сообщение — то, что модель собирает из id): заменяется, если это id одного вида; всё — на проверку
const olds = [...known.keys()].filter(x => x.length >= 3 && [...known.get(x)!].some(t => noteNumber(t, x) === undefined));
const inside: string[] = [], insideDone: string[] = [];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const re = olds.length ? new RegExp(`(?<![\\w-])(?:${olds.sort((a, b) => b.length - a.length).map(esc).join('|')})(?![\\w-])`, 'g') : undefined;
if (re) for (const o of occs) if (!o.type && !known.has(o.old) && o.old.search(re) >= 0) {
  let unsure = false;
  const text = o.old.replace(re, m => {
    const ts = known.get(m)!;
    if (ts.size !== 1) { unsure = true; return m; }
    const type = [...ts][0], l = isLocal({ ...o, old: m } as Occ, type);
    return l ? localId({ ...o, old: m } as Occ, l) : newId(type, m);
  });
  const here = `${at(o)}: ${JSON.stringify(o.old)}`;
  if (unsure || text === o.old) { inside.push(here); continue; }
  if (!edit(o, JSON.stringify(text))) continue;
  insideDone.push(`${here} → ${JSON.stringify(text)}`);
}

// ---------- отчёт и запись ----------
const results = new Map<string, string>();
for (const [file, changes] of [...edits].sort()) {
  const es = [...changes.values()].filter(e => !e.unchanged);
  if (!es.length) continue;
  console.log(`${file}: замен ${es.length}`);
  let t = texts.get(file)!;
  for (const e of es.sort((a, b) => b.start - a.start)) t = t.slice(0, e.start) + e.text + t.slice(e.end);
  results.set(file, t);
}
if (WRITE && results.size) {
  // сценарии проходили, а после замен не проходят — ошибка замены: не пишем. Не проходили и раньше (ключи только что
  // включили) — это и есть переход: пишем, остальное покажет check
  const work = projectCopy(process.cwd());
  try {
    if (checkCopy(work).ok) {
      for (const [file, t] of results) writeFileSync(join(work, file), t);
      const after = checkCopy(work);
      if (!after.ok) {
        const errors = after.diagnostics.filter(d => d.severity === 'error');
        console.log(`\n✖ ничего не записано: сейчас сценарии проходят, а после замен — нет (${errors.length}):`);
        for (const d of errors.slice(0, 20)) console.log(`  ✖ ${d.scenario ? `${d.scenario}: ` : ''}${d.message}`);
        process.exitCode = 1;
      }
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
  if (process.exitCode) process.exit();
  for (const [file, t] of results) writeFileSync(file, t);
}
const perType: Record<string, number> = {};
for (const k of new Set([...mapped].map(([k, v]) => `${k.slice(0, k.indexOf('|'))}|${v}`))) { const t = k.split('|')[0]; perType[t] = (perType[t] ?? 0) + 1; }
console.log(`\nВсего замен: ${changed}; id по видам: ${Object.entries(perType).map(([t, n]) => `${t} — ${n}`).join(', ') || 'нет'}`);
if (byValue.size) {
  console.log(`\nЗаменено по значению (вида у строки в модели нет, но она равна id) — проверьте (${byValue.size}):`);
  [...byValue].slice(0, 40).forEach(([k, n]) => console.log(`  ! ${k}  ×${n}`));
  if (byValue.size > 40) console.log(`  … и ещё ${byValue.size - 40}`);
}
if (ambiguous.length) {
  console.log(`\nНе заменено: строка равна id агрегатов разных видов (${ambiguous.length}):`);
  ambiguous.slice(0, 40).forEach(o => console.log(`  ? ${at(o)}: ${JSON.stringify(o.old)}`));
}
if (insideDone.length) {
  console.log(`\nЗаменено внутри текста (ссылка, ключ, сообщение) — проверьте (${insideDone.length}):`);
  insideDone.slice(0, 60).forEach(x => console.log(`  ! ${x}`));
  if (insideDone.length > 60) console.log(`  … и ещё ${insideDone.length - 60}`);
}
if (inside.length) {
  console.log(`\nНе заменено: прежний id — часть текста, вид агрегата неясен (${inside.length}) — поправьте руками:`);
  inside.slice(0, 60).forEach(x => console.log(`  ? ${x}`));
  if (inside.length > 60) console.log(`  … и ещё ${inside.length - 60}`);
}
if (WRITE) writeFileSync(MEMO, JSON.stringify(Object.fromEntries([...mapped].filter(([k, v]) => !k.endsWith(`|${v}`)).sort()), null, 2) + '\n');
console.log(!results.size ? '\nМенять нечего.' : WRITE ? `\nЗаписано. Дальше: specscript check — остальное (id в выражениях модели, id созданных вложенными командами) он покажет.`
  : `\nЭто отчёт, файлы не изменены. Записать: specscript migrate ids --write`);
