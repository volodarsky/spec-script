// Матрица поддержки (D1 плана 1.63): каждая конструкция корпуса × каждый инструмент. Инструмент исполняется на настоящем проекте,
// ячейка — по содержанию его ответа, а не по коду выхода: «подтверждено» — сказал всё, что конструкция делает.
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commandPlan, planProblems } from '../exec-plan.ts';
import { loadIR } from '../lib.ts';
import type { Case, Tool } from './corpus.ts';
import { guaranteeTable } from './guarantees.ts';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '../..'), BIN = join(TOOLS, 'bin/specscript.ts');
export const TOOL_NAMES: Record<Tool, string> = { plan: 'план исполнения', check: 'симулятор', go: 'Go, память', http: 'Go, HTTP', postgres: 'Go, Postgres', coverage: 'coverage', impact: 'impact', explain: 'explain', diff: 'diff', routes: 'routes', book: 'книга' };
export const TOOL_LIST = Object.keys(TOOL_NAMES) as Tool[];
/** ok — подтверждено, defect — ответ неполон или неверен, na — конструкции здесь нечего показывать, skipped — не запускалось. */
export type Cell = { status: 'ok' | 'defect' | 'na' | 'skipped'; note?: string };
export type Row = { id: string; construct: string; cells: Record<Tool, Cell> };
export type Reports = Partial<Record<Tool, any>>;

const run = (cwd: string, cmd: string, args: string[], env: NodeJS.ProcessEnv = {}) => new Promise<{ code: number | null; out: string; err: string }>(done => {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env } });
  let out = '', err = '';
  p.stdout.setEncoding('utf8').on('data', x => { out += x; }); p.stderr.setEncoding('utf8').on('data', x => { err += x; });
  p.on('error', e => done({ code: -1, out, err: String(e) })); p.on('close', code => done({ code, out, err }));
});
const cli = async (dir: string, ...args: string[]) => { const r = await run(dir, process.execPath, [BIN, ...args, '--json']); try { return JSON.parse(r.out); } catch { return { ok: false, crash: `${r.out}${r.err}`.slice(0, 600) }; } };
const profile = (storage: string) => `project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { ${storage} }\napi: { kind: http }\n`;

export function project(dir: string, c: Case, storage: string) {
  for (const d of ['tsp', 'spec', 'go/impl', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), profile(storage));
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\n\n${c.model}`);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), c.scenarios);
  writeFileSync(join(dir, 'go/impl/effects.go'), c.impl ?? 'package impl\n\nimport "specdev/t/domain"\n\nfunc Effects() domain.Effects { return domain.Effects{} }\n');
  writeFileSync(join(dir, 'go/go.mod'), `module specdev/t\n\ngo 1.24\n\nrequire specdev/specscript v0.0.0\n\nreplace specdev/specscript => ${join(TOOLS, 'runtime')}\n`);
}

/** Ответы всех инструментов на один случай. go — есть ли Go; pg — адрес базы: у случая в ней своя схема. */
export async function collect(root: string, c: Case, has: { go: boolean; pg?: string }): Promise<Reports> {
  const dir = join(root, c.id);
  project(dir, c, 'kind: memory');
  const check = await cli(dir, 'check'), gen = await run(dir, process.execPath, [BIN, 'gen']), out: Reports = { check };
  if (!check.ok || gen.code !== 0) return { ...out, gen: `${gen.out}${gen.err}` } as Reports;
  const ir = loadIR(join(dir, 'out/model.ir.json')), [agg, name] = c.op.split('.');
  if (c.kind === 'command') { const p = commandPlan(ir, agg, name); out.plan = { ops: [...p.prologue, ...p.branches.flatMap(b => b.ops), ...p.finish].map(o => o.kind), problems: planProblems(ir, p) }; }
  // база сравнения — эта же модель в Git; правка — в копии
  const old = join(root, `${c.id}-diff`);
  cpSync(dir, old, { recursive: true, verbatimSymlinks: true });
  const git = (...a: string[]) => run(old, 'git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', ...a]);
  writeFileSync(join(old, '.gitignore'), 'node_modules\n');
  await git('init', '-q'); await git('add', '-A'); await git('commit', '-qm', 'base');
  const main = join(old, 'tsp/main.tsp'), text = readFileSync(main, 'utf8');
  if (text.split(c.edit.from).length !== 2) throw new Error(`${c.id}: правка «${c.edit.from}» должна подходить к модели ровно один раз`);
  writeFileSync(main, text.replace(c.edit.from, c.edit.to));
  const book = readFileSync(join(dir, 'out/model.md'), 'utf8');
  const jobs: [Tool, () => Promise<any>][] = [
    ['diff', async () => { const r = await cli(old, 'diff', '--base', 'HEAD', '--inputs', 'scenarios'); return { ...r, text: (await run(old, process.execPath, [BIN, 'diff', '--base', 'HEAD', '--inputs', 'scenarios'])).out }; }],
    ['coverage', () => cli(dir, 'coverage')],
    ['impact', async () => ({ op: c.kind === 'command' ? await cli(dir, 'impact', c.op) : undefined, reads: c.reads ? await cli(dir, 'impact', c.reads) : undefined })],
    ...(c.kind === 'command' ? [['explain', async () => ({ ...await cli(dir, 'explain', c.op), text: (await run(dir, process.execPath, [BIN, 'explain', c.op])).out })] as [Tool, () => Promise<any>]] : []),
    ['routes', () => cli(dir, 'routes')],
    ['book', async () => ({ section: section(book, name) })],
    ...(has.go ? [['go', async () => { await run(join(dir, 'go'), 'go', ['mod', 'tidy']); const test = (via: string) => run(join(dir, 'go'), 'go', ['test', '-count=1', '-v', './tests'], { SPEC_PG_URL: '', SPEC_VIA: via });
      const [go, http] = await Promise.all([test(''), test('http')]); if (!c.skip?.http) out.http = http; return go; }] as [Tool, () => Promise<any>]] : []),
  ];
  await Promise.all(jobs.map(async ([tool, job]) => { out[tool] = await job(); }));
  if (has.go && has.pg) {
    const own = join(root, `${c.id}-pg`);
    project(own, c, `kind: postgres, schema: support_${c.id.replaceAll('-', '_')}`);
    const g = await run(own, process.execPath, [BIN, 'gen']), tidy = await run(join(own, 'go'), 'go', ['mod', 'tidy']);
    const tests = await run(join(own, 'go'), 'go', ['test', '-count=1', '-v', './tests'], { SPEC_PG_URL: has.pg });
    out.postgres = { gen: g.code, tidy: tidy.code, tests, parity: await run(own, process.execPath, [BIN, 'parity', '--postgres', '--include-reads', '--cases', '10', '--seed', '1', '--json'], { SPEC_PG_URL: has.pg }).then(r => { try { return JSON.parse(r.out); } catch { return { ok: false, crash: `${r.out}${r.err}`.slice(0, 600) }; } }) };
  }
  return out;
}
/** Раздел операции в out/model.md: от её якоря до следующего. */
const section = (book: string, name: string) => { const from = book.indexOf(`<a id="${name.toLowerCase()}"></a>`), to = book.indexOf('<a id="', from + 8); return from < 0 ? '' : book.slice(from, to < 0 ? undefined : to); };

const scenarioIds = (c: Case) => [...c.scenarios.matchAll(/\bid: ([a-z]+\/[a-z]+)/g)].map(m => m[1]);
const lost = (want: string[], got: string[]) => want.filter(x => !got.includes(x));
const passed = (c: Case, t: { code: number | null; out: string; err: string }) => { const gone = scenarioIds(c).filter(id => !new RegExp(`--- PASS: \\S*${id.replace('/', '_')} `).test(t.out)); return t.code !== 0 ? `go test: ${`${t.out}${t.err}`.slice(-400)}` : gone.length ? `не исполнены: ${gone.join(', ')}` : undefined; };

/** Чего инструмент не сказал о конструкции; undefined — сказал всё. */
export function judge(c: Case, tool: Tool, r: any): string | undefined {
  if (r === undefined) return 'нет ответа';
  if (r.crash) return r.crash;
  const direct = Object.entries(c.events).filter(([, by]) => by.includes(c.op)).map(([e]) => e), all = Object.keys(c.events);
  switch (tool) {
    case 'plan': { const gone = lost([...c.steps, ...(direct.length ? ['publish'] : [])], r.ops); return r.problems.length ? r.problems.join('; ') : gone.length ? `в плане нет: ${gone.join(', ')}` : undefined; }
    case 'check': return r.ok && r.summary.passed === scenarioIds(c).length ? undefined : JSON.stringify(r.diagnostics ?? r).slice(0, 600);
    case 'go': case 'http': return passed(c, r);
    case 'explain': {
      const gone = (c.explain ?? []).filter(b => !b.test(r.text)).map(String);
      if (c.unique && !r.result?.operation?.unique.some((u: any) => u.error === c.unique)) gone.push(c.unique);
      return gone.length ? `не сказано: ${gone.join(', ')}` : undefined;
    }
    case 'postgres': return r.gen || r.tidy ? 'gen или go mod tidy не прошли' : passed(c, r.tests) ?? (r.parity.crash ? r.parity.crash : !r.parity.ok || r.parity.result.failures.length ? `parity: ${JSON.stringify(r.parity.diagnostics).slice(0, 400)}` : !(r.parity.result.steps + (r.parity.result.reads?.steps ?? 0) > 0) ? 'parity ничего не сравнил' : undefined);
    case 'coverage': {
      const gaps = (r.result?.aggregates ?? []).flatMap((a: any) => a.missing).filter((m: any) => m.operation === c.op || m.operation === c.op.split('.')[1]);
      const nested = c.steps.includes('invoke') && !r.result.processes.some((p: any) => p.operation === c.op && p.examples.rollback);
      return !r.ok ? JSON.stringify(r.diagnostics) : gaps.length ? `пробелы при полных сценариях: ${JSON.stringify(gaps)}` : nested ? 'процесс с вложенным вызовом и отменой не найден' : undefined;
    }
    case 'impact': {
      const out: string[] = [];
      if (r.op) {
        const o = r.op.result?.operations?.[0] ?? { events: [], writes: [] }, ev = lost(direct, o.events), w = lost(c.writes, o.writes), extra = lost(o.events, all);
        if (ev.length) out.push(`нет событий ${ev.join(', ')}`);
        if (w.length) out.push(`нет записей ${w.join(', ')}`);
        if (c.unique && !o.errors?.includes(c.unique)) out.push(`не назван отказ ${c.unique}`);
        if (extra.length) out.push(`лишние события ${extra.join(', ')}`);
        for (const x of c.calls ?? []) if (!o.limits?.some((l: string) => l.includes(x))) out.push(`не названа вызванная ${x}`);
      }
      if (r.reads && !r.reads.result?.affected?.some((x: any) => x.target === c.op)) out.push(`${c.reads}: не названа ${c.op}`);
      return out.length ? out.join('; ') : undefined;
    }
    case 'diff': return !r.result ? JSON.stringify(r.diagnostics) : c.edit.seen.test(r.text) ? undefined : `правка не названа: ${r.text.slice(0, 400)}`;
    case 'routes': {
      const out: string[] = [];
      for (const [event, by] of Object.entries(c.events)) {
        const steps = (r.result?.processes ?? []).find((p: any) => p.event === event)?.steps ?? [], got = steps.map((s: any) => s.command);
        if (JSON.stringify([...got].sort()) !== JSON.stringify([...by].sort())) out.push(`${event}: пишут ${by.join(', ')}, названы ${got.join(', ') || 'никто'}`);
        for (const s of steps) if (!s.events.includes(event)) out.push(`${s.command}: в сводке нет ${event}`);
      }
      return out.length ? out.join('; ') : undefined;
    }
    case 'book': { const gone = c.book.filter(b => !b.test(r.section)); return gone.length ? `в разделе нет: ${gone.join(', ')}` : undefined; }
  }
}
export function rowOf(c: Case, reports: Reports): Row {
  return { id: c.id, construct: c.construct, cells: Object.fromEntries(TOOL_LIST.map((tool): [Tool, Cell] => {
    if (c.skip?.[tool]) return [tool, { status: 'na', note: c.skip[tool] }];
    if (reports[tool] === undefined && (tool === 'go' || tool === 'http' || tool === 'postgres') && reports.check?.ok) return [tool, { status: 'skipped' }];
    const problem = judge(c, tool, reports[tool]);
    return [tool, problem ? { status: 'defect', note: problem } : { status: 'ok' }];
  })) as Record<Tool, Cell> };
}
const MARK = { ok: '✔', defect: '✖ дефект', na: '—', skipped: 'не запускалось' };
/** Документ docs/support.md. */
export function table(rows: Row[]): string {
  const notes = rows.flatMap(r => TOOL_LIST.filter(t => r.cells[t].status === 'na').map(t => `- ${r.construct}, ${TOOL_NAMES[t]} — ${r.cells[t].note}`));
  return `# Что какой инструмент видит

<!-- Сгенерировано: node scripts/support.ts --write. Не править руками: src/support.test.ts сверяет таблицу с прогоном. -->

Для каждой конструкции — маленькая модель со сценариями (\`src/support/corpus.ts\`). Инструмент запускается на ней, и его ответ сверяется с тем,
что конструкция делает: какие записи создаёт и меняет, какие события пишет, чем отказывает (\`src/support/matrix.ts\`). Таблица — итог этого прогона.

| Конструкция | ${TOOL_LIST.map(t => TOOL_NAMES[t]).join(' | ')} |
|---|${TOOL_LIST.map(() => '---').join('|')}|
${rows.map(r => `| ${r.construct} | ${TOOL_LIST.map(t => MARK[r.cells[t].status]).join(' | ')} |`).join('\n')}

✔ — подтверждено; ✖ — ответ неполон или неверен; «—» — конструкции здесь нечего показывать.

${notes.join('\n')}

## Доставка, миграции, одновременные команды

Одной моделью и одним ответом это не проверить: нужны база, брокер, несколько процессов или прежний выпуск. За каждой гарантией — тест (\`src/support/guarantees.ts\`); пути — от \`tools/specscript\`.
Таблица говорит, чем гарантия проверяется, а не чем кончился последний прогон. Итог — у команды:

\`\`\`bash
node scripts/support.ts --guarantees              # нет базы или брокера — «не запускалось» с причиной, а не «подтверждено»
node scripts/support.ts --guarantees --strict     # не запускалось — тоже ошибка
node scripts/support.ts --guarantees --broken     # каждая поломка — в копии репозитория: тест обязан её заметить
\`\`\`

${guaranteeTable()}

Замечают ли поломку сами проверки проекта — \`src/controls.test.ts\` (нужен Postgres). В копии проекта ломается код, и каждую поломку называет своя проверка:

| Поломка | Кто замечает |
|---|---|
| событие не публикуется | сценарии — в памяти, по HTTP и на Postgres |
| событие не дошло до outbox | сценарии на Postgres |
| команда читает запись без блокировки | \`TestGetLocks\` |
| ответ команды по HTTP: другое значение или имя поля, пустое тело, запись до команды, другой код, нет версии | сценарии по HTTP |
| миграция пропущена | \`TestMigrationsMatchModel\` |

Проверить один случай: \`node scripts/support.ts creates-each\`. Конструкции, которых в таблице нет, этой проверкой не охвачены.
`;
}
