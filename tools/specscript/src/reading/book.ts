// Книга сценариев (1.9.0): одна модель документации для Markdown и HTML — главы (файлы spec/), разделы, страницы
// сценариев с действием одного из трёх видов (команда, запрос, чтение по id) и индекс по полному ключу операции.
// Источник — IR, раскрытые сценарии (examples, fixtures) и профиль; ничего не исполняется и не читается из out/*.md.
// Каждый шаг render — отдельный процесс: каждый вызывает loadBook() сам (публичного снимка книги рядом с IR нет).

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadIR, loadScenarios, ownerOf, viewOwnerOf, idNotation, givenIds, thenIds, stepWorlds, type Dict, type IR, type Scenario, type ScenarioFile, type StepsScenario } from '../lib.ts';
import { useIdNotation } from './facts.ts';
import { scenarioNames, scAnchor } from '../scenario-names.ts';
import { loadProfile, type Profile } from '../rel.ts';
import { InputError } from '../diagnostics.ts';
import type { SourcePoint } from '../command-ir.ts';

export type SpecFile = { path: string; file: ScenarioFile };
export type OperationKind = 'command' | 'query' | 'read';

export type ScenarioPage = {
  id: string;                 // id сценария (устойчивый: из YAML или строки examples)
  anchor: string;             // sc-<id> — прежний адрес в scenarios.md/.html
  title: string;
  why?: string;
  chapter: number;            // индекс главы в book.chapters
  section: string;            // ключ раздела в файле
  written: string[];          // ключи then, записанные в сценарии (events: [] — явно, отсутствие — умолчание разбора)
  path: string;               // spec/<файл>.scenarios.yaml (без номера строки: он у формы examples другой)
  kind: OperationKind;
  aggregate?: string;         // агрегат операции; нет — операции нет в модели (сценарий её назовёт как есть)
  operation: string;          // имя команды или представления; для чтения — 'read'
  key: string;                // <агрегат>.<операция> — индекс операций и ссылки модели
  actor: string;
  as?: string; at?: string; on?: string;
  error?: string;             // ожидаемый отказ
  scenario: Scenario;         // разобранный сценарий (не меняется книгой); у шага — given перед шагом (по ожиданиям прошлых)
  // многошаговый (F01, D14): страница сценария — шаги по порядку (страницы шагов); у страницы шага — номер и свой заголовок
  steps?: ScenarioPage[];
  step?: number;
  stepTitle?: string;
};
/** Глава по файлу: spec/invoice.scenarios.yaml → invoice; она же — заголовок, если у файла нет title. */
export const chapterKey = (path: string) => path.replace(/^.*\//, '').replace(/\.scenarios\.yaml$/, '');
export type Section = { key: string; anchor: string; title: string; text?: string; pages: ScenarioPage[] };
export type Chapter = { index: number; key: string; anchor: string; path: string; title: string; intro?: string; sections: Section[]; pages: ScenarioPage[] };
export type Book = {
  ir: IR;
  project: { name: string; lang: string; timezone: string };
  chapters: Chapter[];
  pages: ScenarioPage[];                       // все страницы в авторском порядке: главы по имени файла, внутри — как записано
  byKey: Map<string, ScenarioPage[]>;          // <агрегат>.<операция> -> примеры по порядку книги
  byId: Map<string, ScenarioPage>;
};

// Порядок файлов — по коду символов имени (не localeCompare: не зависит от локали машины).
export const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// root — каталог проекта; путь в книге — относительно него (spec/<файл>), без абсолютных путей машины
export function readSpecFiles(root = '.', ir = loadIR(join(root, 'out/model.ir.json'))): SpecFile[] {
  const register = scenarioNames();   // id уникальны во всех файлах: на них ссылаются якоря
  return readdirSync(join(root, 'spec')).filter(f => f.endsWith('.scenarios.yaml')).sort(byName)
    .map(f => {
      const path = `spec/${f}`, points: SourcePoint[] = [], file = loadScenarios(join(root, 'spec', f), points, register, ir);
      sectionsExist(path, file, points);
      return { path, file };
    });
}

const anchorPart = (s: string) => s.replace(/[^a-zA-Z0-9-]+/g, '-');
// якоря главы и раздела — как в scenarios.md 1.8 (ch-<файл>, ch-<файл>-<раздел>)
export const chapterAnchor = (path: string) => `ch-${anchorPart(path.replace(/^.*\//, '').replace(/\.scenarios\.yaml$/, ''))}`;

/** Страница без раздела в книгу не попадёт: сценарий пропал бы молча. */
function sectionsExist(path: string, file: ScenarioFile, points: SourcePoint[]): void {
  const at = [...file.scenarios.map((sc, i) => ({ sc, point: points[i] })), ...(file.flows ?? []).map((sc, i) => ({ sc, point: file.flowPoints?.[i] }))];
  const lost = at.find(x => !file.sections?.[x.sc.section]);
  if (!lost) return;
  const { sc, point } = lost, line = point?.line;
  const why = !file.sections ? 'в файле нет разделов: добавьте sections: { <ключ>: { title } }, у сценария — section: <ключ>'
    : sc.section === undefined ? 'не указан раздел (section)' : `нет раздела «${sc.section}» в sections файла`;
  throw new InputError({ code: 'scenario.section', source: 'scenario', severity: 'error', message: why, scenario: sc.id, location: { file: path, ...(line ? { line } : {}) } },
    `${path}${line ? `:${line}` : ''}: ${sc.id}: ${why}`);
}

export function buildBook(ir: IR, files: SpecFile[], profile: Profile | undefined): Book {
  const p: any = profile?.project ?? {};
  useIdNotation(ir, idNotation(ir, profile));   // id в книге — как в сценарии (facts.ts)
  const chapters: Chapter[] = [], pages: ScenarioPage[] = [];
  files.forEach(({ path, file }, index) => {
    const anchor = chapterAnchor(path);
    // в порядке файла: многошаговые — на своих местах (index)
    const flows = new Map((file.flows ?? []).map((f, k) => [f.index, k]));
    const own: ScenarioPage[] = [];
    for (let i = 0, k = 0; i < file.scenarios.length + flows.size; i++) {
      const fk = flows.get(i);
      if (fk !== undefined) own.push(flowPage(ir, file.flows![fk], index, path, file.rawFlows?.[fk]));
      else { own.push(pageOf(ir, file.scenarios[k], index, path, file.rawScenarios?.[k])); k++; }
    }
    const sections = Object.entries(file.sections ?? {}).map(([key, s]) => ({ key, anchor: `${anchor}-${anchorPart(key)}`, title: s.title,
      ...(s.text ? { text: s.text } : {}), pages: own.filter(x => x.section === key) }));
    chapters.push({ index, key: chapterKey(path), anchor, path, title: file.title ?? chapterKey(path),
      ...(file.intro ? { intro: file.intro } : {}), sections, pages: own });
    pages.push(...own);
  });
  const byKey = new Map<string, ScenarioPage[]>();
  // примеры операции: у многошагового — его шаги (у каждого своя операция)
  for (const x of pages.flatMap(p => p.steps ?? [p])) byKey.set(x.key, [...(byKey.get(x.key) ?? []), x]);
  return { ir, project: { name: String(p.name ?? ''), lang: String(p.lang ?? 'ru'), timezone: String(p.timezone ?? 'UTC') },
    chapters, pages, byKey, byId: new Map(pages.map(x => [x.id, x])) };
}

function pageOf(ir: IR, sc: Scenario, chapter: number, path: string, raw?: unknown): ScenarioPage {
  // ключи then, записанные автором (events: [] — явная проверка, а не умолчание разбора; R62)
  const then = (raw as any)?.then;
  const written = then && typeof then === 'object' && !Array.isArray(then) ? Object.keys(then) : [];
  const base = { id: sc.id, written, anchor: scAnchor(sc.id), title: sc.title, ...(sc.why ? { why: sc.why } : {}), chapter, section: sc.section, path, scenario: sc,
    ...('error' in sc.then ? { error: sc.then.error } : {}) };
  if (sc.read) {
    const aggregate = ir.aggregates[sc.read.type] ? sc.read.type : undefined;
    return { ...base, kind: 'read', ...(aggregate ? { aggregate } : {}), operation: 'read', key: `${sc.read.type}.read`, actor: sc.read.actor,
      ...opt(sc.read, ['as', 'at']) };
  }
  if (sc.query) {
    const aggregate = viewOwnerOf(ir, sc.query.view);
    return { ...base, kind: 'query', ...(aggregate ? { aggregate } : {}), operation: sc.query.view, key: `${aggregate ?? '?'}.${sc.query.view}`,
      actor: sc.query.actor, ...opt(sc.query, ['as', 'at']) };
  }
  const aggregate = ownerOf(ir, sc.when.command);
  return { ...base, kind: 'command', ...(aggregate ? { aggregate } : {}), operation: sc.when.command, key: `${aggregate ?? '?'}.${sc.when.command}`,
    actor: sc.when.actor, ...opt(sc.when, ['as', 'at', 'on']) };
}
// Многошаговый: страница сценария и страницы шагов. Исходное шага — given с ожиданиями прошлых успешных шагов
// (изменённые поля then, созданные); как и вся книга — из записи сценария, ничего не исполняется.
function flowPage(ir: IR, f: StepsScenario, chapter: number, path: string, raw?: any): ScenarioPage {
  const worlds = stepWorlds(ir, f);
  let given: Record<string, Dict[]> = structuredClone(f.given);
  const steps = f.steps.map((st, n) => {
    const sc = { id: f.id, section: f.section, title: f.title, ...(f.why ? { why: f.why } : {}), ...(f.rules ? { rules: f.rules } : {}), given,
      ...(st.when ? { when: st.when } : st.query ? { query: st.query } : { read: st.read }), then: st.then } as unknown as Scenario;
    const page: ScenarioPage = { ...pageOf(ir, sc, chapter, path, raw?.steps?.[n]), anchor: `${scAnchor(f.id)}.${n + 1}`, step: n + 1,
      title: `${f.title} — шаг ${n + 1}`, ...(st.title ? { stepTitle: st.title } : {}) };
    delete page.why;
    if (st.when && !('error' in st.then)) given = afterStep(ir, given, st.then, worlds[n], worlds[n + 1]);
    return page;
  });
  const first = steps[0];
  return { ...first, id: f.id, anchor: scAnchor(f.id), title: f.title, ...(f.why ? { why: f.why } : {}), written: [],
    scenario: f as unknown as Scenario, steps, step: undefined, stepTitle: undefined, error: undefined };
}
// given после успешного шага: ожидаемые значения записей (then — по тем же id, что check и Go) и созданные записи
function afterStep(ir: IR, given: Record<string, Dict[]>, then: any, before: Record<string, Record<string, Dict>>, after?: Record<string, Record<string, Dict>>) {
  const next = structuredClone(given);
  for (const [t, list] of Object.entries<Dict[]>(then.states ?? {})) {
    const ids = thenIds(ir, given, t, list), have = givenIds(ir, given, t);
    list.forEach((d, i) => { const j = ids[i] === undefined ? -1 : have.indexOf(String(ids[i])); if (j >= 0) next[t][j] = { ...next[t][j], ...d }; });
  }
  for (const x of then.deleted ?? []) next[x.type] = (next[x.type] ?? []).filter((_, i) => givenIds(ir, given, x.type)[i] !== String(x.id));
  const fresh: Record<string, string[]> = {};
  for (const [t, recs] of Object.entries(after ?? {})) fresh[t] = Object.keys(recs).filter(id => !before[t]?.[id]);
  for (const x of then.created ?? []) {
    const id = x.data.id ?? fresh[x.type]?.shift();
    (next[x.type] ??= []).push({ ...x.data, ...(id !== undefined ? { id } : {}) });
  }
  return next;
}
const opt = (o: any, keys: string[]) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, String(o[k])]));

// из каталога проекта: IR из out/, сценарии из spec/, профиль
export function loadBook(): Book {
  const ir = loadIR('out/model.ir.json');
  return buildBook(ir, readSpecFiles('.', ir), loadProfile());
}
