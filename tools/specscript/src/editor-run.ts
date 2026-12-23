// Запуск сценариев и предпросмотр автомата для редактора (lsp.ts): по модели и текстам из редактора, без записи в проект.
// Считает тот же код, что у остальных команд: check (scenarioEvidence), play (ход команды), книга (statusHtml).
import { loadScenarioSet, scenarioEvidence, type LoadedScenarios, type ScenarioEvidence } from './check.ts';
import type { SourcePoint } from './command-ir.ts';
import { analyzeModel } from './analyze-model.ts';
import { reportFor } from './diagnostics.ts';
import { labelOf } from './labels.ts';
import { parseIR, type IR } from './lib.ts';
import { createPlay, type Item, type Play, type Played } from './play.ts';
import { buildBook } from './reading/book.ts';
import { FLOW_CSS } from './reading/diagrams.ts';
import { MODEL_CSS, statusHtml } from './reading/model-views.ts';
import { PAGE_CSS } from './reading/page-css.ts';
import { reachability } from './reading/reachability.ts';
import { MAP_JS, READER_CSS } from './reading/reader.ts';
import { transitionIndex } from './reading/transitions.ts';
import { loadProfile } from './rel.ts';
import { scAnchor } from './scenario-names.ts';

export type Listed = { file: string; title: string; error?: string; scenarios: { id: string; title: string; point: SourcePoint }[] };
export type Outcome = { id: string; ok: boolean; errors: { message: string; point?: SourcePoint }[]; output: string };
// ход команды считается отдельно (несколько мс на действие): при большом запуске — только у не прошедших и не больше
const TRACED = 20;
export const STATES_CSS = PAGE_CSS + FLOW_CSS + MODEL_CSS + READER_CSS, STATES_JS = MAP_JS;

// texts — файлы сценариев по порядку; model — IR той же версии текста (как в out/model.ir.json)
export function createRunner(model: IR, texts: ReadonlyMap<string, string>) {
  const ir = parseIR(JSON.stringify(model), 'модель из редактора'), report = reportFor('check', true), paths = [...texts.keys()], profile = loadProfile();
  const files = paths.length ? loadScenarioSet(report, paths, ir, texts) : [];
  let run: ScenarioEvidence | undefined, play: Play | undefined;
  const evidence = () => run ??= scenarioEvidence(ir, files);
  const itemsOf = (id: string) => {
    play ??= createPlay(ir, structuredClone(files), profile.project?.timezone);
    return play.items.filter(i => i.scenario === id);
  };
  const errorOf = (path: string) => { const d = report.diagnostics.find(d => d.severity === 'error' && d.location?.file === path); return d?.message ?? 'сценарии не читаются'; };
  const inOrder = (f: LoadedScenarios) => {
    const flows = new Map((f.flows ?? []).map((x, k) => [x.index, { id: x.id, title: x.title, point: f.flowPoints![k] }]));
    let k = 0;
    return Array.from({ length: f.scenarios.length + flows.size }, (_, i) => flows.get(i) ?? { id: f.scenarios[k].id, title: f.scenarios[k].title, point: f.points[k++] });
  };

  const list = (): Listed[] => paths.map(path => {
    const f = files.find(x => x.path === path);
    return f ? { file: path, title: f.title, scenarios: inOrder(f) } : { file: path, title: path, error: errorOf(path), scenarios: [] };
  });

  // errors — ошибки вне сценариев: образцы модели, файлы с ошибкой записи
  function check(ids?: readonly string[]): { results: Outcome[]; errors: string[] } {
    const wanted = ids && new Set(ids), all = evidence().errors, chosen = files.flatMap(inOrder).filter(s => !wanted || wanted.has(s.id));
    let left = TRACED;
    const results = chosen.map((s): Outcome => {
      const errors = all.filter(d => d.scenario === s.id).map(d => ({ message: d.message, point: d.location?.line ? d.location as SourcePoint : undefined }));
      const traced = chosen.length <= TRACED || errors.length > 0 && left-- > 0;
      const steps = !traced ? [] : itemsOf(s.id).map(i => {
        try { return trace(i, play!.run(i)); } catch (e) { return `${titleOf(i)}\n  ${String((e as Error).message)}`; }   // ход — пояснение: его сбой не меняет итог проверки
      });
      return { id: s.id, ok: !errors.length, errors, output: [`${errors.length ? '✖' : '✔'} ${s.id} — ${s.title}`, ...errors.map(e => `  ✖ ${e.message}`), ...steps].join('\n') };
    });
    return { results, errors: [...all.filter(d => !d.scenario).map(d => d.message), ...paths.filter(p => !files.some(f => f.path === p)).map(p => `${p}: ${errorOf(p)}`)] };
  }
  const titleOf = (i: Item) => `${i.step ? `Шаг ${i.step}. ` : ''}${labelOf(ir, i.command)}`;
  // ход команды — то же, что показывает specscript play
  function trace(i: Item, r: Played): string {
    const lines = (list: { label: string; before?: string; after: string }[]) => list.map(l => `    ${l.label}: ${l.before === undefined ? '' : `${l.before} → `}${l.after}`);
    const bad = { done: '', refused: 'отказ: ', violation: 'нарушена гарантия модели: ', undecided: '', invalid: 'не вычислено: ' }[r.outcome.kind];
    return [titleOf(i),
      ...r.checks.map(c => `  ${c.ok ? '✓' : '✕'} ${c.text || c.address}${c.ok ? '' : ` — ${c.error}`}`),
      ...r.branches.map(b => `  ${'  '.repeat(b.depth)}${b.label}${b.creates ? ` создаёт — ${b.creates}` : b.from || b.to ? `: ${[b.from, b.to ?? b.from].filter(Boolean).join(' → ')}` : ''}${b.when ? `, если ${b.when}` : ''}`),
      ...r.changes.flatMap(c => [`  Изменено: ${c.record}`, ...lines(c.lines)]), ...r.created.flatMap(c => [`  Создано: ${c.record}`, ...lines(c.lines)]),
      ...r.events.flatMap(e => [`  Событие: ${e.label}`, ...lines(e.lines)]), ...r.notified.map(n => `  Уведомление ${n.to}: ${n.text}`), ...r.withdrawn.map(w => `  Отозвано уведомление: ${w}`),
      `  Итог: ${bad}${r.outcome.text}${r.outcome.nested ? ' — отказала вызванная команда' : ''}`].join('\n');
  }

  // Автомат агрегата — тем же рендером, что в книге. anchors — куда ведут ссылки на сценарии
  function machine(aggregate: string): { title: string; body: string; anchors: Map<string, SourcePoint>; failed: number } {
    const { facts, acts, failed } = evidence(), book = buildBook(ir, files.map(f => ({ path: f.path, file: f })), profile), anchors = new Map<string, SourcePoint>();
    for (const s of files.flatMap(inOrder)) anchors.set(scAnchor(s.id), s.point);
    const body = statusHtml(ir, aggregate, book.pages.flatMap(p => p.steps ?? [p]), transitionIndex(facts, files, acts), reachability(ir, analyzeModel(ir), aggregate));
    return { title: labelOf(ir, aggregate), body, anchors, failed: failed.length };
  }
  return { list, check, machine };
}
export type Runner = ReturnType<typeof createRunner>;
