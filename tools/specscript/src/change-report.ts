// diff --report-dir: одно изменение правила глазами diff, impact, explore, coverage, quality и матрицы исполнения (--matrix). Своих расчётов нет:
// каждая команда запускается со своими параметрами, её JSON лежит рядом, а число в сводке — это место в этом JSON (path).
// Команда не отработала или её не с чем сравнить — в разделе причина (status failed | skipped), а не ноль.
// Свидетельства отбираются по имени операции: общее событие двух операций их не объединяет.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { impact } from './impact.ts';
import { CSS, esc, versionRow, type Version } from './diff-page.ts';
import { missingText, type Missing } from './coverage/report.ts';
import { NAMES } from './e2e-plan.ts';
import type { Matrix } from './matrix.ts';

type Num = { label: string; value: number; path: string };
type Item = { text: string; scenario?: string; step?: number; where?: string; proof?: { text: string; href: string } };
export type Section = {
  id: 'static' | 'scenarios' | 'neighbours' | 'guarantees' | 'coverage' | 'execution' | 'metrics'; title: string;
  run: string; file?: string;                              // чем получено: команда и её отчёт в каталоге
  status: 'done' | 'failed' | 'skipped'; reason?: string;
  params?: Record<string, number>; numbers: Num[]; items: Item[]; notes: string[];
};
export type RuleChange = { command: string; label: string; changes: { part: string; before: string[]; after: string[] }[]; sections: Section[] };
export type ChangeReport = { project: string; base: Version; current: Version; commands: RuleChange[]; metrics: Section };
type Json = { ok: boolean; result?: any; diagnostics: { code: string; severity: string; message: string }[] };
export type Input = {
  dir: string; project: string; base: Version; current: Version; against?: string; inputs: string; seed: number; budget: number;
  diff: any; diagnostics: readonly object[];             // result и диагностика этого же запуска diff
  impactOf: (command: string) => ReturnType<typeof impact>;
  scenarios: Map<string, { title: string }>;
  matrix?: { report: Matrix; dir: string; stale?: string };   // dir — каталог матрицы: там её страница
};

const BIN = join(dirname(fileURLToPath(import.meta.url)), '../bin/specscript.ts');
const SNAPSHOT = 'out/model.ir.json';
const quote = (s: string) => /^[\p{L}\p{N}_./~^@:-]+$/u.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
const line = (args: string[]) => `npx specscript ${args.map(quote).join(' ')}`;

export function changeReport(d: Input): ChangeReport {
  mkdirSync(d.dir, { recursive: true });
  const save = (file: string, x: unknown) => writeFileSync(join(d.dir, file), JSON.stringify(x, null, 1) + '\n');
  // explore пишет снимок модели, а diff его менять не должен
  const kept = existsSync(SNAPSHOT) ? readFileSync(SNAPSHOT) : undefined;
  const run = (args: string[], file: string): Json => {
    const r = spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
    let json: Json;
    try { json = JSON.parse(r.stdout); }
    catch { json = { ok: false, diagnostics: [{ code: '', severity: 'error', message: (r.stderr || r.error?.message || `код ${r.status}`).trim().split('\n')[0] }] }; }
    save(file, json);
    return json;
  };
  const failure = (j: Json) => (j.result ? undefined : j.diagnostics.find(x => x.severity === 'error')?.message ?? 'команда не дала результата');
  try {
    const baseRev = d.base.rev, words = d.diff.described.commands.filter((c: any) => !c.descriptionOnly);
    const diffArgs = ['diff', '--base', baseRev, ...(d.inputs === 'scenarios' ? ['--inputs', 'scenarios'] : ['--seed', String(d.seed), '--budget', String(d.budget)]), '--json'];
    const errors = d.diagnostics.filter((x: any) => x.severity === 'error').length;
    save('diff.json', { version: 1, command: 'diff', ok: !errors, strict: false, summary: { errors, warnings: d.diagnostics.length - errors }, diagnostics: d.diagnostics, result: d.diff });
    // до explore: измерения относятся к снимку и коду, которые лежат в проекте
    const qArgs = ['quality', '--metrics', ...(d.against ? ['--against', d.against] : []), '--json'];
    const metrics: Section = { id: 'metrics', title: 'Сгенерированный код', run: line(qArgs), status: 'done', numbers: [], items: [], notes: [] };
    if (!d.against) Object.assign(metrics, { status: 'skipped', reason: 'нет отчёта базы: сохраните на базе quality --metrics --json и передайте его в --against' });
    else {
      const q = run(qArgs, 'quality.json'), why = failure(q), cmp = q.result?.metricsComparison;
      metrics.file = 'quality.json';
      if (why || !cmp) Object.assign(metrics, { status: 'failed', reason: why ?? 'измерений нет' });
      else if ('skipped' in cmp) Object.assign(metrics, { status: 'skipped', reason: `измерения не сравниваются: ${cmp.skipped}` });
      else {
        metrics.numbers = [{ label: 'показателей изменилось', value: cmp.changes.length, path: 'result.metricsComparison.changes' }];
        metrics.items = cmp.changes.map((x: any) => ({ text: `${x.part}.${x.metric}: ${x.before} → ${x.after}` }));
      }
      for (const x of q.diagnostics) metrics.notes.push(x.message);
    }
    if (d.matrix) save('matrix.json', d.matrix.report);
    // какие слои исполнили операцию: числа — из operations матрицы, со страницы матрицы с фильтром по операции — те же
    const execution = (name: string): Section => {
      const s: Section = { id: 'execution', title: 'Исполнение на слоях', run: d.matrix ? line(d.matrix.report.args) : 'npx specscript e2e --merge <отчёт>… --report-dir <каталог>', status: 'done', numbers: [], items: [], notes: [] };
      if (!d.matrix) return Object.assign(s, { status: 'skipped', reason: 'матрица не подключена: соберите её (e2e --merge) и передайте каталог в --matrix' });
      s.file = 'matrix.json';
      if (d.matrix.stale) return Object.assign(s, { status: 'skipped', reason: d.matrix.stale });
      const m = d.matrix.report, i = m.operations.findIndex(o => o.operation === name), op = m.operations[i];
      if (!op) return Object.assign(s, { status: 'skipped', reason: 'ни один сценарий эту команду не исполняет' });
      const page = existsSync(join(d.matrix.dir, 'e2e.html')) ? relative(resolve(d.dir), join(resolve(d.matrix.dir), 'e2e.html')).split(sep).map(encodeURIComponent).join('/') : undefined;
      const at = (q: Record<string, string>) => `${page}#${new URLSearchParams(q)}`, label = (id: string) => m.layers.find(l => l.layer === id)!.name;
      s.numbers = [{ label: 'сценариев исполняют команду', value: op.scenarios, path: `operations.${i}.scenarios` },
        ...op.layers.map((l, k) => ({ label: `${label(l.layer)}: прошли из ${l.applicable}${l.failed ? `, не прошли ${l.failed}` : ''}`, value: l.passed, path: `operations.${i}.layers.${k}.passed` })),
        ...(op.refusals ? [{ label: `отказы из модели через сервер: прошли из ${op.refusals.total}`, value: op.refusals.passed, path: `operations.${i}.refusals.passed` }] : [])];
      const bad = (r: Matrix['scenarios'][number]) => Object.values(r.layers).some(v => ['failed', 'error', 'blocked'].includes(v));
      const rows = m.scenarios.filter(r => r.steps.some(x => x.operation === name));
      s.items = [...rows.filter(bad), ...rows.filter(r => !bad(r))].map(r => {
        const step = r.steps.find(x => x.operation === name)!.step;
        return { text: Object.entries(r.layers).map(([k, v]) => `${label(k)} — ${NAMES[v]}`).join('; ') || 'ни в одном прогоне не выбран', scenario: r.id, ...(r.steps.length > 1 && { step }),
          ...(page && { proof: { text: 'в матрице', href: at({ scenario: r.id, ...(r.steps.length > 1 && { step: String(step) }) }) } }) };
      });
      s.notes = ['Считаются сценарии, где команда — действие шага; статус — у сценария целиком. Вызванные команды сюда не входят.',
        ...m.runs.filter(r => r.stale).map(r => `Прежний прогон не учтён${r.path ? ` (${r.path})` : ''}: ${r.stale}`)];
      return s;
    };
    const covArgs = ['coverage', '--base', baseRev, '--json'];
    const cov = words.length ? run(covArgs, 'coverage.json') : undefined;

    const commands = words.map((c: any): RuleChange => {
      const name: string = c.command, i = d.diff.described.commands.indexOf(c), sections: Section[] = [];

      const im = d.impactOf(name), op = im.operations.findIndex(o => o.operation === name), o = im.operations[op];
      save(`impact-${name}.json`, { version: 1, command: 'impact', ok: true, strict: false, summary: { errors: 0, warnings: 0 }, diagnostics: [], result: im });
      const callers = im.affected.filter(a => a.kind === 'command');
      sections.push({ id: 'static', title: 'Зависимости по модели', run: line(['impact', name, '--json']), file: `impact-${name}.json`, status: 'done',
        numbers: [{ label: 'вызывают эту команду', value: im.affected.length, path: 'result.affected' },
          ...(o ? [{ label: 'переходов', value: o.transitions.length, path: `result.operations.${op}.transitions` }, { label: 'полей записывает', value: o.writes.length, path: `result.operations.${op}.writes` },
            { label: 'событий', value: o.events.length, path: `result.operations.${op}.events` }] : [])],
        items: [...callers.map(a => ({ text: `вызывает ${a.target}` })), ...(o?.events ?? []).map(e => ({ text: `публикует ${e}` })), ...(o?.writes ?? []).map(w => ({ text: `записывает ${w}` }))],
        notes: ['Возможное влияние по тексту модели. Что из этого произошло, показывают разделы ниже.', ...im.limits] });

      const related = d.diff.commands.findIndex((x: any) => x.command === name);
      const own = (s: any) => d.diff.commands[related]?.scenarios.some((x: any) => x.id === s.scenario && (s.step === undefined || x.step === undefined || x.step === s.step));
      const skippedObs = d.diff.observations.skipped.filter(own);
      sections.push({ id: 'scenarios', title: 'Сценарии на двух версиях', run: line(diffArgs), file: 'diff.json', status: 'done',
        numbers: [{ label: 'сценариев выполняют команду', value: d.diff.commands[related]?.scenarios.length ?? 0, path: `result.commands.${related}.scenarios` },
          { label: 'дали другой итог', value: c.scenarios.length, path: `result.described.commands.${i}.scenarios` }],
        items: c.scenarios.map((s: any) => ({ text: s.text, scenario: s.scenario, ...(s.step ? { step: s.step } : {}) })),
        notes: skippedObs.map((s: any) => `Не сравнили ${s.scenario}${s.step ? ` (шаг ${s.step})` : ''}: ${s.reason}`) });

      const b = d.diff.behavior, bi = b?.commands.findIndex((x: any) => x.command === name) ?? -1;
      const near: Section = { id: 'neighbours', title: 'Соседние входы на двух версиях', run: line(diffArgs), file: 'diff.json', status: 'done', numbers: [], items: [], notes: [] };
      if (bi < 0) Object.assign(near, { status: 'skipped', reason: b ? 'поиск не выполнялся: у команды нет сценария, от которого искать' : 'поиск отключён (--inputs scenarios)' });
      else {
        near.params = { seed: b.seed, budget: b.budget, depth: b.depth };
        near.numbers = [{ label: 'проверено последовательностей', value: b.commands[bi].tried, path: `result.behavior.commands.${bi}.tried` },
          { label: 'видов различий', value: c.differences.length, path: `result.described.commands.${i}.differences` }];
        near.items = c.differences.map((n: number) => b.differences[n]).map((x: any) => ({ scenario: x.scenario, ...(x.flowStep ? { step: x.flowStep } : {}),
          text: `${x.input.join('; ')}. ${x.differ}${x.also ? `. Ещё входов с этим различием: ${x.also}` : ''}` }));
        near.notes = ['Это выборка: отсутствие различий не доказывает, что их нет.', ...b.skipped.filter((s: any) => d.diff.commands[related]?.scenarios.some((x: any) => x.id === s.scenario)).map((s: any) => `Не проверено от ${s.scenario}: ${s.reason}`)];
      }
      sections.push(near);

      const exArgs = ['explore', '--command', name, '--seed', String(d.seed), '--budget', String(d.budget), '--json'];
      const guard: Section = { id: 'guarantees', title: 'Гарантии модели на текущей версии', run: line(exArgs), status: 'done', numbers: [], items: [], notes: [] };
      if (d.inputs === 'scenarios') Object.assign(guard, { status: 'skipped', reason: 'поиск отключён (--inputs scenarios)' });
      else {
        const ex = run(exArgs, `explore-${name}.json`), why = failure(ex);
        guard.file = `explore-${name}.json`;
        if (why) Object.assign(guard, { status: 'failed', reason: why });
        else {
          const r = ex.result;
          guard.params = { seed: r.seed, budget: r.budget, depth: r.depth };
          guard.numbers = [{ label: 'проверено последовательностей', value: r.tried, path: 'result.tried' }, { label: 'нарушений', value: r.findings.length, path: 'result.findings' }];
          guard.items = r.findings.map((f: any) => ({ text: `${f.guarantee.text}: ${f.outcome.join(' → ')}`, scenario: f.scenario, ...(f.flowStep ? { step: f.flowStep } : {}) }));
          guard.notes = ['Это выборка: отсутствие нарушений не доказывает, что их нет.', ...r.skipped.map((s: any) => `Не проверено${s.scenario ? ` от ${s.scenario}` : ''}: ${s.reason}`)];
        }
      }
      sections.push(guard);

      const gaps: Section = { id: 'coverage', title: 'Каких примеров нет', run: line(covArgs), file: 'coverage.json', status: 'done', numbers: [], items: [], notes: [] };
      const why = cov && failure(cov);
      if (!cov || why) Object.assign(gaps, { status: 'failed', reason: why });
      else {
        const ai = cov.result.aggregates.findIndex((a: any) => a.aggregate === name.split('.')[0]);
        const missing: Missing[] = (cov.result.aggregates[ai]?.missing ?? []).filter((m: Missing) => m.operation === name);
        const fresh = cov.result.compared.gaps.filter((g: any) => g.operation === name).length;
        const at = `[operation=${name}]`;
        gaps.numbers = [{ label: 'вариантов без примера', value: missing.length, path: `result.aggregates.${ai}.missing${at}` }, { label: 'из них новых', value: fresh, path: `result.compared.gaps${at}` }];
        gaps.items = missing.map(m => ({ text: missingText(m)[0].trim().replace(/^- /, ''), ...(m.near ? { scenario: m.near.scenario, ...(m.near.step ? { step: m.near.step } : {}) } : {}) }));
      }
      sections.push(gaps, execution(name));
      return { command: name, label: c.label, changes: c.words.map((w: any) => ({ part: w.part, before: w.before, after: w.after })), sections };
    });

    const report: ChangeReport = { project: d.project, base: d.base, current: d.current, commands, metrics };
    save('report.json', report);
    writeFileSync(join(d.dir, 'report.html'), changePage(report, d.dir, d.scenarios));
    return report;
  } finally { if (kept) writeFileSync(SNAPSHOT, kept); else rmSync(SNAPSHOT, { force: true }); }
}

const STATUS = { done: 'выполнено', failed: 'не выполнено', skipped: 'не проверялось' };

export function changePage(r: ChangeReport, dir: string, scenarios: Map<string, { title: string }>) {
  const file = resolve('out/html/scenarios.html'), book = existsSync(file) ? relative(resolve(dir), file) : undefined;
  const scenario = (x: Item) => {
    const id = esc(x.scenario!), title = scenarios.get(x.scenario!)?.title, step = x.step ? `, шаг ${x.step}` : '';
    const name = book ? `<a href="${esc(book)}#sc-${x.scenario!.replace(/[^a-zA-Z0-9-]+/g, '-')}">${id}</a>` : id;
    // play: действие сценария открывается по #<сценарий>[/шаг]
    const play = `http://127.0.0.1:4173/#${encodeURIComponent(x.scenario! + (x.step ? `/${x.step}` : ''))}`;
    return `<br><span class="muted">${name}${step}${title ? ` — ${esc(title)}` : ''} · <a href="${esc(play)}">открыть в play</a>${x.proof ? ` · <a href="${esc(x.proof.href)}">${esc(x.proof.text)}</a>` : ''}</span>`;
  };
  const section = (s: Section) => `<h3>${esc(s.title)}</h3>` +
    (s.status === 'done' ? '' : `<p class="note"><b>${STATUS[s.status]}</b>: ${esc(s.reason)}</p>`) +
    (s.numbers.length ? `<div class="summary">${s.numbers.map(n => `<div title="${esc(`${s.file}: ${n.path}`)}"><b>${n.value}</b>${esc(n.label)}</div>`).join('')}</div>` : '') +
    (s.items.length ? list(s.items) : '') + s.notes.map(n => `<p class="muted">${esc(n)}</p>`).join('') +
    `<p class="muted">${s.params ? `Параметры поиска: ${Object.entries(s.params).map(([k, v]) => `${k} ${v}`).join(', ')}. ` : ''}` +
    `${s.file ? `<a href="${esc(encodeURIComponent(s.file))}">${esc(s.file)}</a> · ` : ''}<code>${esc(s.run)}</code></p>`;
  const list = (items: Item[]) => {
    const li = (x: Item) => `<li>${esc(x.text)}${x.scenario ? scenario(x) : ''}</li>`, rest = items.slice(5);
    return `<ul>${items.slice(0, 5).map(li).join('')}</ul>${rest.length ? `<details><summary>Ещё ${rest.length}</summary><ul>${rest.map(li).join('')}</ul></details>` : ''}`;
  };
  const body = [`<header><h1>Изменение правила: что известно</h1><div class="sub">${esc(r.project)} · specscript diff --report-dir</div></header>`,
    `<table><tr><th>Версия</th><th>Ревизия</th><th>Коммит</th><th>Дата коммита</th></tr>${versionRow(r.base)}${versionRow(r.current)}</table>`,
    '<p class="note">Каждое число взято из отчёта команды, указанной под разделом. Ссылки «открыть в play» работают, пока запущен <code>npx specscript play --port 4173</code>: откроется вход сценария, его можно изменить.</p>'];
  if (r.commands.length > 1) body.push(`<nav aria-label="Команды">${r.commands.map(c => `<a href="#cmd-${esc(c.command)}">${esc(c.label)}</a>`).join('')}</nav>`);
  if (!r.commands.length) body.push('<p>Команд с изменёнными правилами нет.</p>');
  for (const c of r.commands) body.push(`<section class="card" id="cmd-${esc(c.command)}"><h2>${esc(c.label)} <span class="muted">${esc(c.command)}</span></h2>` +
    (c.changes.length ? c.changes.map(w => `<h3>${esc(w.part)}</h3><div class="pair">${w.before.map(x => `<span>было</span><span class="was">${esc(x)}</span>`).join('')}${w.after.map(x => `<span>стало</span><span class="now">${esc(x)}</span>`).join('')}</div>`).join('')
      : '<p class="muted">Текст команды не изменился: изменилось поведение вызванной команды или выражение без подписи.</p>') +
    c.sections.map(section).join('') + '</section>');
  body.push(`<section class="card" id="metrics">${section(r.metrics)}</section>`);
  return `<!DOCTYPE html>\n<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Изменение правила — ${esc(r.project)}</title>` +
    `<link rel="icon" href="data:,"><style>${CSS}</style></head><body><main>\n${body.join('\n')}\n</main></body></html>\n`;
}
