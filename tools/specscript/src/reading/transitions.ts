// Свидетельства переходов (1.27): по фактам исполнения из прогона сценариев (check.ts: scenarioEvidence) — какие
// сценарии и шаги подтвердили ребро статусной модели и способ создания. Ребро — агрегат, команда, исходный статус,
// номер ветки (с нуля, как в модели) и конечный статус; создание фабрикой — команда и ветка, creates — ещё и место в
// creates ветки. Ничего не восстанавливается по тексту условий, событиям или совпадению статусов.
import { observationKeys, type Act, type LoadedScenarios, type Witnessed } from '../check.ts';
import type { Fact } from '../simulator/simulator.ts';
import type { Creation, Edge } from './status.ts';

// role — роль сценария; у вложенного вызова роли нет, initiator — роль команды сценария, которая его вызвала
export type Witness = { scenario: string; step?: number; role?: string; initiator?: string };
export type TransitionIndex = {
  edge(aggregate: string, e: Edge): Witness[];
  creation(aggregate: string, c: Creation): Witness[];
  title(scenario: string): string;
  acts: Act[]; files: LoadedScenarios[];   // действия сценариев по порядку — для путей по автомату (paths.ts)
};

const edgeKey = (aggregate: string, command: string, from: string, branch: number, to?: string) => ['edge', aggregate, command, from, branch, to ?? ''].join('|');
const factoryKey = (aggregate: string, command: string, branch: number) => ['factory', aggregate, command, branch].join('|');
const createsKey = (source: string, command: string, branch: number, index: number, target: string) => ['creates', source, command, branch, index, target].join('|');

// устойчивый адрес ветки: по нему исполнение на слоях (matrix.ts) находит карточку на схеме
export const branchKey = (f: Fact) => f.kind === 'transition' ? edgeKey(f.aggregate, f.command, f.from, f.branch, f.to)
  : f.kind === 'factory' ? factoryKey(f.aggregate, f.command, f.branch) : createsKey(f.aggregate, f.command, f.branch, f.index, f.target);
export const edgeAddress = (aggregate: string, e: Edge) => edgeKey(aggregate, e.command, e.from, e.branch, e.to);
export const creationAddress = (aggregate: string, c: Creation) => c.factory ? factoryKey(aggregate, c.command, c.branch) : createsKey(c.aggregate, c.command, c.branch, c.index ?? 0, aggregate);

export function transitionIndex(facts: Witnessed[], files: LoadedScenarios[], acts: Act[] = []): TransitionIndex {
  // порядок книги: файлы по порядку, внутри — как записано (многошаговые — на своих местах), шаги — по номеру
  const order = new Map<string, number>();
  for (const k of observationKeys(files)) if (!order.has(k.scenario)) order.set(k.scenario, order.size);
  const by = new Map<string, Witness[]>();
  for (const f of facts) {
    const key = branchKey(f);
    const w: Witness = { scenario: f.scenario, ...(f.step ? { step: f.step } : {}), ...(f.role ? { role: f.role } : {}), ...(f.initiator ? { initiator: f.initiator } : {}) };
    const list = by.get(key) ?? [];
    // один пример на одном ребре в рамках шага — один раз (вызов в цикле); разные шаги и роли остаются
    if (!list.some(x => x.scenario === w.scenario && x.step === w.step && x.role === w.role && x.initiator === w.initiator)) list.push(w);
    by.set(key, list);
  }
  const rank = (w: Witness) => order.get(w.scenario) ?? Number.MAX_SAFE_INTEGER;
  for (const list of by.values()) list.sort((a, b) => rank(a) - rank(b) || (a.step ?? 0) - (b.step ?? 0) || (a.role ? 0 : 1) - (b.role ? 0 : 1));
  const get = (key: string) => by.get(key) ?? [];
  const titles = new Map<string, string>();
  for (const file of files) for (const sc of [...file.scenarios, ...(file.flows ?? [])]) titles.set(sc.id, sc.title);
  return {
    acts, files,
    title: id => titles.get(id) ?? id,
    edge: (aggregate, e) => get(edgeAddress(aggregate, e)),
    creation: (aggregate, c) => get(creationAddress(aggregate, c)),
  };
}

// сколько разных сценариев среди примеров (шаги одного сценария — один сценарий)
export const scenarioCount = (ws: Witness[]) => new Set(ws.map(w => w.scenario)).size;
