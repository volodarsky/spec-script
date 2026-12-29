// Отчёты CLI прежнего выпуска и кандидата на одних входах (D4 плана 1.89): форма, а затем смысл — статусы, коды, решения, числа.
//   node reports.mjs collect <каталог> <проект: examples/vetclinic | tools/lab> [<cli> [<прежние>]]   — из каталога проекта, его установленным пакетом;
//        с <прежние> замер команды сравнивается с их замером (explain --was): отчёт прежнего выпуска читается новым
//   node reports.mjs compare <прежние> <новые> <прежний выпуск> [<проект>]         — код 1, если отличие не объяснено в reports-expected.json
// Новое поле — не отличие. Пропавшее поле, другой тип, другое значение — отличие. Тексты для человека контрактом не являются.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
// Чего не сравнивать — поимённо: всё остальное значимо, и новое поле со временем или путём должно попасть сюда, а не пройти незамеченным.
export const IGNORED = [
  [/(^|\.)(message|text|hint)$/, 'текст для человека'],
  [/(^|\.)(durationMs|startedAt)$/, 'время прогона'],
  [/^report\.result\.run\.(id|args|revision|dirty|code|source\.copy)$/, 'сам прогон'],
  [/^report\.result\.(tools|model|scenariosHash)$/, 'отпечатки: с версией инструментов меняются'],
  [/^report\.result\.environment\.schema$/, 'имя базы прогона'],
  [/^report\.result\.metrics\.(build\.(runs\[\d+\]|medianMs)|run\.memory\.runs\[\d+\]\.(objects|bytes))$/, 'замеры времени и памяти'],
  [/^report\.result\.(cost|compared)\.(memory|time)\./, 'замеры времени и памяти'],
  [/^report\.result\.(commit|cost\.run\.(specscript|commit))$/, 'коммит HEAD и версия инструментов: у выпусков разные'],
  [/\.(requests\[\d+\]\.path|repeat)$/, 'адрес и команда повтора'],
];
// Целое в отчёте — по цифрам: 9007199254740993 и …992 после обычного разбора равны
const parse = text => JSON.parse(text, (_k, v, c) => (typeof v === 'number' && Number.isInteger(v) && !Number.isSafeInteger(v) && c?.source ? BigInt(c.source) : v));
const kind = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'bigint' ? 'number' : typeof v);
const show = v => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? String(x) : x))?.slice(0, 160);

/** Отличия нового от прежнего: { path, kind: lost | type | value | item, before, after }. */
export function differences(before, after, path = 'report', out = []) {
  if (IGNORED.some(([re]) => re.test(path))) return out;
  if (after === undefined) out.push({ path, kind: 'lost', before });
  else if (kind(before) !== kind(after)) out.push({ path, kind: 'type', before, after });
  else if (Array.isArray(before)) {
    if (before.length === after.length) before.forEach((x, i) => differences(x, after[i], `${path}[${i}]`, out));
    else {
      // число изменилось: совпавшие по значению — парами, остальные — пропавшие и новые
      const rest = [...after];
      for (const x of before) { const i = rest.findIndex(y => !differences(x, y).length); if (i >= 0) rest.splice(i, 1); else out.push({ path: `${path}[]`, kind: 'item', before: x }); }
      for (const y of rest) out.push({ path: `${path}[]`, kind: 'item', after: y });
    }
  } else if (kind(before) === 'object') for (const k of Object.keys(before)) differences(before[k], after[k], `${path}.${k}`, out);
  else if (before !== after) out.push({ path, kind: 'value', before, after });
  return out;
}
/** expected: { base, report, path (регулярное выражение), why, project — если отличие только у него }. Объяснение, которому ничего не соответствует, — тоже отличие: оно устарело. */
export function judge(found, expected) {
  const used = new Set(), left = found.filter(d => { const e = expected.find(x => x.report === d.report && new RegExp(x.path).test(d.path)); if (e) used.add(e); return !e; });
  return { left, explained: [...used], stale: expected.filter(e => !used.has(e)) };
}

// Один вопрос — один отчёт. since — с какого выпуска команда или флаг есть
const PROJECT = { 'examples/vetclinic': { field: 'Invoice.paid', command: 'Visit.Complete', run: 'inv/pay-part', cost: ['Invoice.Pay', 'inv/pay-part'] }, 'tools/lab': { field: 'Deal.status', command: 'Deal.CreateDeal', run: 'sim/factory-same-pool', cost: ['Deal.CreateDeal', 'sim/factory-same-pool'] } };
const pair = (a, b, ...was) => ['routes', join(HERE, 'reports', a), join(HERE, 'reports', b), ...was.flatMap(w => ['--was', join(HERE, 'reports', w)])];
export const reports = (project, was = '') => { const p = PROJECT[project], cost = ['explain', p.cost[0], '--scenario', p.cost[1], '--postgres', '--rounds', '3']; return [
  // замеры — первыми и по одному: им мешают соседи, а второму нужен первый
  { name: 'cost', args: cost, raw: true }, { name: 'cost-was', args: [...cost, '--was', was] }, { name: 'quality', args: ['quality', '--metrics'] },
  { name: 'check', args: ['check', '--strict'] }, { name: 'analyze', args: ['analyze', '--transactions'] }, { name: 'contexts', args: ['contexts'] }, { name: 'lint', args: ['lint'] },
  { name: 'coverage', args: ['coverage', '--mcdc'] }, { name: 'impact', args: ['impact', p.field] }, { name: 'explain', args: ['explain', p.command, '--checks'] },
  { name: 'diff', args: ['diff', '--base', 'HEAD'] }, { name: 'parity', args: ['parity', '--include-reads', '--cases', '4', '--seed', '27'] }, { name: 'e2e', args: ['e2e', '--http', '--scenario', p.run] },
  { name: 'routes-same', args: pair('sender-992.json', 'receiver-992.json') }, { name: 'routes-off-by-one', args: pair('sender-993.json', 'receiver-992.json') },
  { name: 'routes-upgrade', args: pair('sender-993.json', 'receiver-993.json', 'sender-992.json', 'receiver-992.json') }, { name: 'routes-units', args: pair('sender-rub.json', 'receiver-usd.json') },
]; };

async function collect(dir, project, cli = resolve('node_modules/.bin/specscript'), before = dir) {
  const hash = createHash('sha256');
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(join(HERE, 'reports')).sort()) hash.update(f).update(readFileSync(join(HERE, 'reports', f)));
  // модель и сценарии — исходники: снимок IR каждый выпуск строит сам
  for (const d of ['tsp', 'spec']) for (const f of readdirSync(d).sort()) hash.update(f).update(readFileSync(join(d, f)));
  const queue = reports(project, resolve(before, 'cost.raw')), one = async ({ name, args, raw }) => {
    const { code, stdout, stderr } = await new Promise(done => execFile(cli, [...args, '--json'], { encoding: 'utf8', maxBuffer: 1 << 28 }, (e, stdout, stderr) => done({ code: e ? e.code ?? 1 : 0, stdout, stderr })));
    let report; try { report = JSON.parse(stdout); } catch { /* команды или --json у выпуска ещё нет */ }
    if (raw && report) writeFileSync(join(dir, `${name}.raw`), stdout);
    // текст отчёта — как напечатан: большие целые не округляем
    writeFileSync(join(dir, `${name}.json`), report ? `{"code":${code},"report":${stdout.trim()}}\n` : JSON.stringify({ code, unsupported: (stderr || stdout).trim().split('\n').slice(0, 2).join(' ') }) + '\n');
  };
  for (const x of queue.splice(0, 2)) await one(x);
  await Promise.all([0, 1, 2].map(async () => { for (let x; (x = queue.shift());) await one(x); }));
  writeFileSync(join(dir, 'inputs.txt'), hash.digest('hex') + '\n');
}
export function compare(before, after, base, expected, project) {
  let missing = 0;
  const found = [], notes = [], inputs = d => readFileSync(join(d, 'inputs.txt'), 'utf8').trim();
  if (inputs(before) !== inputs(after)) notes.push('входы разные: модель или сценарии изменил переход (migrate)');
  for (const f of readdirSync(before).filter(x => x.endsWith('.json')).sort()) {
    const name = f.slice(0, -5), a = parse(readFileSync(join(before, f), 'utf8')), b = existsSync(join(after, f)) ? parse(readFileSync(join(after, f), 'utf8')) : { unsupported: 'отчёта нет' };
    if (a.unsupported) { notes.push(`${name}: у ${base} отчёта нет — ${a.unsupported}`); missing++; continue; }
    if (b.unsupported) { found.push({ report: name, path: 'report', kind: 'lost', after: b.unsupported }); continue; }
    if (a.code !== b.code) found.push({ report: name, path: 'code', kind: 'value', before: a.code, after: b.code });
    found.push(...differences(a.report, b.report).map(d => ({ report: name, ...d })));
  }
  return { ...judge(found, expected.filter(e => e.base === base && (!e.project || e.project === project))), notes, missing, total: readdirSync(before).filter(x => x.endsWith('.json')).length };
}

if (import.meta.main) {
  const [what, a, b, base, project] = process.argv.slice(2);   // collect: четвёртым — другой исполняемый файл
  if (what === 'collect') await collect(resolve(a), b, base);
  else {
    const r = compare(a, b, base, JSON.parse(readFileSync(join(HERE, 'reports-expected.json'), 'utf8')), project);
    for (const n of r.notes) console.log(`  ○ ${n}`);
    for (const e of r.explained) console.log(`  ожидаемо, ${e.report}: ${e.why}`);
    for (const d of r.left.slice(0, 40)) console.log(`✖ отчёт ${d.report}, ${d.path} (${{ lost: 'поле пропало', type: 'другой тип', value: 'другое значение', item: 'другой состав' }[d.kind]}): ${show(d.before) ?? 'нет'} → ${show(d.after) ?? 'нет'}`);
    if (r.left.length > 40) console.log(`✖ и ещё отличий: ${r.left.length - 40}`);
    for (const e of r.stale) console.log(`✖ объяснение устарело, ${e.report} ${e.path}: ${e.why}`);
    if (r.left.length || r.stale.length) process.exit(1);
    console.log(`  отчёты CLI: ${r.total - r.missing} из ${r.total} — смысл как на ${base}`);
  }
}
