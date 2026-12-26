// Прототип (D5 плана 1.63): цена одной команды — возможные обращения из плана рядом с тем, что было в конкретном прогоне.
//   SPEC_PG_URL=… node ../../tools/specscript/scripts/explain-cost.ts Invoice.Pay --scenario inv/pay-part [--rounds 50] [--json]   (из каталога проекта)
// План — что команда может прочитать и записать по модели. SQL, строки, выделения и время — наблюдение: запрос HTTP из теста этого
// сценария целиком, вместе с доступными командами в ответе. Подготовка записей не входит. Файлы проекта не меняются.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { commandPlan, renderPlan } from '../src/exec-plan.ts';
import { loadIR } from '../src/lib.ts';
import { buildRel, loadProfile, projectOf } from '../src/rel.ts';
import { testName } from '../src/scenario-names.ts';
import { buildOps, countOps, timeOps } from './measure-ops.ts';

const { values: o, positionals: [command] } = parseArgs({ allowPositionals: true, options: { scenario: { type: 'string' }, rounds: { type: 'string', default: '50' }, json: { type: 'boolean' } } });
const url = process.env.SPEC_PG_URL, [aggregate, name] = (command ?? '').split('.');
const stop = (m: string): never => { console.error(m); process.exit(1); };
if (!command || !o.scenario) stop('explain-cost.ts <Агрегат.Команда> --scenario <id> [--rounds N] [--json]');
if (!url) stop('нужен SPEC_PG_URL (scripts/pg.sh): стоимость наблюдается на Postgres');
const ir = loadIR('out/model.ir.json'), profile = loadProfile();
if (!ir.aggregates[aggregate]?.commands[name]) stop(`нет команды ${command}`);
if (projectOf(profile).goDir !== 'go') stop('прототип понимает только проект с кодом в go/');

// таблица -> агрегат: чьи это записи
const tables = new Map(buildRel(ir, profile).tables.map((t: any) => [t.name, t.aggregate as string]));
const kind = (sql: string) => {
  if (/^\s*(begin|commit|rollback|savepoint|release|set)\b/i.test(sql)) return { at: 'транзакция', what: 'начало и конец' };
  const m = /\b(?:INSERT INTO|UPDATE|DELETE FROM|FROM)\s+"?(?:\w+\.)?(\w+)"?/i.exec(sql), t = m?.[1] ?? '';
  const what = /^\s*(insert|update|delete)/i.test(sql) ? 'запись' : /for update/i.test(sql) ? 'чтение с блокировкой' : 'чтение';
  return { at: tables.get(t) ?? (t || 'прочее'), what };
};
const plan = commandPlan(ir, aggregate, name), work = mkdtempSync(join(tmpdir(), 'specscript-cost-')), only = `^${testName(o.scenario!)}$`;
const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * p) - 1)];
try {
  const bin = await buildOps(process.cwd(), work), costs = await countOps(bin, process.cwd(), work, url!, only), times = await timeOps(bin, process.cwd(), work, url!, Number(o.rounds), new Map(), only);
  if (!costs.length) stop(`у сценария ${o.scenario} нет запросов HTTP (сценарий есть? у команды есть маршрут?)`);
  const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  const ops = costs.map(c => {
    if (c.queries.length !== c.sql.total) throw new Error(`${c.key}: запросов ${c.sql.total}, текстов ${c.queries.length}`);
    const by = new Map<string, number>();
    for (const s of c.queries) { const k = kind(s), key = `${k.at}: ${k.what}`; by.set(key, (by.get(key) ?? 0) + 1); }
    const us = times.get(c.key) ?? [];
    return { op: c.op, code: c.code, sql: c.sql, by: Object.fromEntries(by), rows: c.rows, objects: c.objects, bytes: c.bytes, samples: us.length, medianUs: q(us, 0.5), p95Us: us.length >= 20 ? q(us, 0.95) : undefined, queries: c.queries };
  });
  const run = { version, profile: 'profile.yaml', storage: profile.storage?.kind, scenario: o.scenario, trace: false, machine: cpus()[0].model };
  if (o.json) console.log(JSON.stringify({ command, run, plan, ops }, null, 1));
  else {
    console.log(`Возможные обращения (по модели):\n${renderPlan(plan)}\n`);
    console.log(`Наблюдалось: specscript ${version}, ${run.storage}, сценарий ${o.scenario}, без трассировки, ${run.machine}`);
    for (const x of ops) {
      console.log(`  ${x.op} → ${x.code}: SQL ${x.sql.total} (чтений ${x.sql.reads}, записей ${x.sql.writes}, транзакции ${x.sql.transactions}), строк ответа ${x.rows}, выделений памяти ${x.objects} (${Math.round(x.bytes / 1024)} КБ)`);
      console.log(`  время: медиана ${(x.medianUs / 1000).toFixed(2)} мс${x.p95Us ? `, P95 ${(x.p95Us / 1000).toFixed(2)} мс` : ''}, повторов ${x.samples}`);
      for (const [k, n] of Object.entries(x.by)) console.log(`    ${n} × ${k}`);
    }
  }
} finally { rmSync(work, { recursive: true, force: true }); }
