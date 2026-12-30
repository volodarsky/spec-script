// specscript explore — поиск контрпримеров (F03). От каждого сценария команды — его мир и действие; варианты входа
// (explore-inputs.ts), повтор той же команды и цепочки разных команд по матрице исполняются в симуляторе. Находка —
// нарушенная гарантия модели (D2): инвариант после успеха, постусловие, «не решено» (нет правила для статуса × команды
// или подходящей ветки), ошибка вычисления. Ожидания then исходного сценария к вариантам не применяются: другой вход —
// другое поведение. Находка сокращается (D4), к ней — отличия от сценария, команда повтора и черновик сценария (D5–D6);
// в spec/ ничего не пишется.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { stringify as stringifyYaml } from 'yaml';
import { loadScenarioSet, traceCommand, stepDetail, traceFlow, type LoadedScenarios } from './check.ts';
import { compileModel } from './compile-model.ts';
import { CODES } from './codes.ts';
import { InputError, reportFor, type Report } from './diagnostics.ts';
import { confirm, smallSet, unseen, UNSEEN, written } from './explore-confirm.ts';
import { mutantRead, searchReads } from './explore-reads.ts';
import { givenVariations, nextCommands, OUTSIDER, stepVariations, type Action, type Change, type Variation } from './explore-inputs.ts';
import { labelOf, momentText, moneyLabel, shownValue } from './labels.ts';
import { DEFAULT_AT, givenIds, loadIR, ownerOf, resolveScenarioIds, type CommandScenario, type Dict, type IR, type Scenario, type ScenarioIds, type StepsScenario } from './lib.ts';
import { hold } from './held.ts';
import { loadProfile } from './rel.ts';
import type { SourcePoint } from './command-ir.ts';
import { difference, shrink } from './parity-cases.ts';
import { addressId, isNumbered } from './addresses.ts';
import { comparable, unorderedLists, type Unordered } from './parity-compare.ts';
import { markProblem } from './generation.ts';
import { relatedCommands } from './impact.ts';
import { agentParams, parseIR } from './lib.ts';
import { loadProperties, PROPERTIES } from './properties.ts';
import { crossSequences, propertyCheck, scenariosOf, worldAfter, type PropertyCheck, type PropertyResult } from './explore-properties.ts';
import { ARITHMETIC, live, type Step, type World } from './simulator/simulator.ts';
import type { ExploreRun, ExploreStep, Fixture } from './parity-go.ts';
import { execFileSync } from 'node:child_process';
import { canonInt, parseJsonExact } from './bigint.ts';

export type Kind = 'invariant' | 'ensures' | 'undecided' | 'evaluation' | 'go' | 'mutant' | 'property';
export type Guarantee = { kind: Kind; id: string; text: string };
// шаг последовательности: команда над записью сценария (on — id записи, у первого шага — как в сценарии)
// step — номер шага сценария с шагами, который повторяется как есть (шаги до изменённого)
export type Move = Action & { command: string; on?: string; step?: number };
type Run = { guarantee?: Guarantee; step?: number; outcome: string[]; skipped?: string; status?: string; steps?: Step[]; data?: PropertyData };
// записи нарушенного свойства (поля, которые оно читает, и статус): исходные данные сценария и после шага нарушения
export type PropertyData = { record: string; before: Record<string, Record<string, Dict>>; after: Record<string, Record<string, Dict>> };
export type Finding = {
  scenario: string; command: string; guarantee: Guarantee; step: number; changed: Change[]; sequence: Move[];
  outcome: string[]; also: number; draft: string; backend?: string; go?: string[];
  flowStep?: number;   // сценарий с шагами: номер изменённого шага
  mutant?: string[];   // --mutants: исход мутанта на той же последовательности
  differ?: string;     // --mutants: первое различие модели и мутанта
  kind?: string;       // мутант с key (diff): вид различия — ключ находки
  steps?: [Step, Step];   // мутант с key (diff): шаг различия у модели и мутанта
  data?: PropertyData; // --property: записи до цепочки и после нарушения
  weakThen?: true;     // --mutants, команда: различает уже сам сценарий — его then этого не проверяет
  read?: { input: string[]; filled: string };   // --mutants: представление или чтение по id — отличия от сценария и готовый файл черновика
  repeat?: string;                        // --mutants: команда, которая найдёт это снова
  verified?: boolean; problem?: string;   // --mutants: черновик загружен, проходит на модели и падает на мутации; иначе — почему нет
  given?: Dict;        // связанные записи (план 1.17, D6): given сценария с изменённым полем — как в файле
};

// на чём найдена находка мутанта: по этому черновик подтверждается прогоном
const contexts = new WeakMap<Finding, { sc: CommandScenario; point?: SourcePoint; target?: string }>();

// ожидание шага цепочки: в наблюдении шагов (traceFlow) then не сверяется — пустой успех для формы
const NO_THEN = { states: {}, created: [], events: [] } as any;
const KIND_TEXT: Record<Kind, string> = { invariant: 'инвариант', ensures: 'постусловие', undecided: 'не решено', evaluation: 'ошибка вычисления', go: 'Go ≠ модель', mutant: 'мутант отличим', property: 'свойство' };

// текст гарантии по модели (D9): подпись, иначе код и выражение
export function guaranteeOf(ir: IR, kind: Kind, id: string): Guarantee {
  if (kind === 'invariant') {
    const [t, inv] = [id.slice(0, id.indexOf('.')), id.slice(id.indexOf('.') + 1)];
    if (ARITHMETIC[inv]) return { kind, id, text: `у ${t} ${ARITHMETIC[inv]}` };
    const x = ir.aggregates[t]?.invariants?.find(i => i.id === inv);
    return { kind, id, text: `инвариант ${id}${x ? `: ${labelOf(ir, `${t}.${inv}`, x.expr)}` : ''}` };
  }
  if (kind === 'ensures') {
    const [cmd, e] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
    const t = ownerOf(ir, cmd.split('.').pop()!) ?? cmd.split('.')[0];
    const x = ir.aggregates[t]?.commands[cmd.split('.').pop()!]?.ensures?.find(i => i.id === e);
    return { kind, id, text: `постусловие ${id}${x ? `: ${labelOf(ir, `${cmd}.${e}`, x.expr)}` : ''}` };
  }
  return { kind, id, text: `${KIND_TEXT[kind]}: ${id}` };
}

// ошибка исполнения варианта: «не решено» и ошибка вычисления — находки; остальное — пропуск с причиной
export function classify(e: unknown): { kind: Kind; id: string } | { skipped: string } {
  const text = String((e as Error)?.message ?? e).replace(/^[^:]*: /, '');
  const undecided = /модель не определяет (\S+ × \S+)/.exec(text) ?? /(ни одна ветка \S+ не подошла)/.exec(text);
  if (undecided) return { kind: 'undecided', id: undecided[1] };
  // мир сценария не рассчитан на этот вход (нет связанной записи для уведомления) или значение вне точных целых
  // симулятора — ограничение входа, а не гарантия модели
  if (/в given нет|вне точного диапазона целых|Invalid time value/.test(text)) return { skipped: text };
  if (e instanceof InputError && e.diagnostic.code === 'scenario.evaluation') return { kind: 'evaluation', id: text.replace(/^ошибка вычисления: /, '') };
  return { skipped: text };
}

const whenOf = (sc: CommandScenario, m: Move) => ({ ...sc.when, command: m.command, args: m.args, actor: m.actor, as: m.as, at: m.at,
  on: m.on ?? (m.command === sc.when.command && m.step === undefined ? sc.when.on : undefined) });

// цепочка как сценарий с шагами; участник вне @by — ожидаемый отказ ActorNotAllowed (иначе это ошибка сценария)
const flowOf = (ir: IR, sc: CommandScenario, seq: Move[]) => ({ id: sc.id, section: sc.section, title: sc.title, given: sc.given,
  rules: sc.rules, index: 0, steps: seq.map(m => ({ when: whenOf(sc, m),
    then: ir.aggregates[ownerOf(ir, m.command)!].commands[m.command].actors.includes(m.actor) ? NO_THEN : { error: 'ActorNotAllowed' } })) }) as unknown as StepsScenario;

// исполнение последовательности в симуляторе: один шаг и повтор той же команды — трассой команды, цепочка — как
// сценарий с шагами (мир шага — после прошлого)
export function sequenceSteps(ir: IR, sc: CommandScenario, point: SourcePoint | undefined, seq: Move[]): Step[] {
  const same = seq.every(m => isDeepStrictEqual({ ...m, args: undefined }, { ...seq[0], args: undefined }) && m.command === sc.when.command);
  return same
    ? traceCommand(ir, { ...sc, when: whenOf(sc, seq[0]) }, seq.map(m => m.args), point).steps
    : traceFlow(ir, flowOf(ir, sc, seq), point).map(o => (o as any).step);
}
const facts = (ir: IR, props: PropertyCheck, w: World) => Object.fromEntries([...props.kinds].filter(t => Object.keys(w[t] ?? {}).length).map(t => [t,
  Object.fromEntries(Object.entries(w[t]!).map(([id, r]) => [id, Object.fromEntries(props.fields(t).filter(k => r[k] !== undefined).map(k => [k, r[k]]))]))]));
export function runSequence(ir: IR, sc: CommandScenario, point: SourcePoint | undefined, seq: Move[], props?: PropertyCheck): Run {
  try {
    const steps = sequenceSteps(ir, sc, point, seq);
    const outcome: string[] = [];
    for (const [i, st] of steps.entries()) {
      if (st.violation) return { guarantee: guaranteeOf(ir, 'invariant', st.violation), step: i + 1, outcome: [...outcome, `нарушен ${st.violation}`] };
      if (st.ensures) return { guarantee: guaranteeOf(ir, 'ensures', st.ensures), step: i + 1, outcome: [...outcome, `нарушено ${st.ensures}`] };
      outcome.push(st.error ? `отказ ${st.error}` : 'выполнена');
      const b = props?.broken(st, seq[i].at);
      if (b) return { guarantee: { kind: 'property', id: b.property.id, text: `свойство ${b.property.id}` }, step: i + 1,
        outcome: [...outcome.slice(0, i), `выполнена; нарушено свойство у ${b.property.aggregate} ${b.record}`],
        data: { record: b.record, before: facts(ir, props!, stepDetail.get(steps[0])!.before()), after: facts(ir, props!, b.after) } };
    }
    const t = ownerOf(ir, seq.at(-1)!.command)!, last = steps.at(-1)!;
    const id = Object.keys(last.states[t] ?? {})[0];
    return { outcome, steps, status: seq.length === 1 && id ? last.states[t][seq[0].on ?? sc.when.on ?? id]?.[ir.aggregates[t].stateField] : undefined };
  } catch (e) {
    const c = classify(e);
    if ('skipped' in c) return { outcome: [], skipped: c.skipped };
    // шаги до ошибки (трасса их отдаёт): номер шага ошибки и исходы прошлых — для сравнения версий (diff) и текста
    const partial = (e as any)?.partial as (Step | undefined)[] | undefined;
    if (!partial) return { guarantee: guaranteeOf(ir, c.kind, c.id), step: seq.length, outcome: [KIND_TEXT[c.kind]] };
    const done = partial.filter(Boolean).slice(0, seq.length - 1);
    return { guarantee: guaranteeOf(ir, c.kind, c.id), step: done.length + 1, outcome: [...done.map(st => (st!.error ? `отказ ${st!.error}` : 'выполнена')), KIND_TEXT[c.kind]] };
  }
}

// шаг-команда сценария с шагами как отдельное действие: шаги-команды до него повторяются как есть
export function stepAction(f: StepsScenario, n: number): { sc: CommandScenario; prefix: Move[] } {
  const st = f.steps[n];
  return { sc: { id: f.id, section: f.section, title: f.title, given: f.given, rules: f.rules, when: st.when, then: st.then } as CommandScenario,
    prefix: f.steps.slice(0, n).flatMap((x, i) => (x.when ? [{ command: x.when.command, args: x.when.args, actor: x.when.actor,
      as: x.when.as, at: x.when.at ?? DEFAULT_AT, ...(x.when.on !== undefined ? { on: x.when.on } : {}), step: i }] : [])) };
}

// D4: шаги — меньше (как shrink parity), целое — ближе к значению сценария (двоичный поиск до границы)
export function minimize(seq: Move[], changed: Change[], same: (s: Move[]) => boolean) {
  let xs = shrink(seq, s => s.length > 0 && same(s));
  const out = changed.map(c => ({ ...c }));
  const exact = (v: unknown): v is number | bigint => typeof v === 'bigint' || Number.isSafeInteger(v);
  for (const c of out) {
    if (c.dim !== 'param' || !exact(c.from) || !exact(c.to)) continue;
    let near = BigInt(c.from), far = BigInt(c.to);
    const at = (n: bigint) => xs.map(m => (m.args[c.key!] === canonInt(far) ? { ...m, args: { ...m.args, [c.key!]: canonInt(n) } } : m));
    if (same(at(near))) continue;
    while (far - near > 1n || near - far > 1n) {
      const mid = near + (far - near) / 2n;
      const candidate = at(mid);
      if (same(candidate)) { xs = candidate; far = mid; } else near = mid;
    }
    if (c.to !== canonInt(far)) { c.why = `${c.why}; сокращено до ближайшего к сценарию`; c.to = canonInt(far); }
  }
  return { sequence: xs, changed: out };
}

// значение для людей (D9): деньги — в рублях и копейках, перечисление — подписью, время — в поясе проекта
function changeText(ir: IR, type: string, command: string, c: Change, tz: string) {
  if (c.dim === 'param') {
    const f = ir.aggregates[type].commands[command].params[c.key!];
    const show = (v: unknown) => shownValue(ir, f, v, { timezone: tz });
    return `${moneyLabel(labelOf(ir, `${type}.${command}.${c.key}`, c.key), f)}: ${show(c.to)} вместо ${show(c.from)}`;
  }
  const who = (v: unknown) => (v === OUTSIDER ? 'посторонний' : v === undefined ? '—' : String(v));
  if (c.dim === 'role') return `роль: ${labelOf(ir, `${ir.roleEnum ?? 'Role'}.${c.to}`, String(c.to))} вместо ${labelOf(ir, `${ir.roleEnum ?? 'Role'}.${c.from}`, String(c.from))}`;
  if (c.dim === 'as') return `участник: ${who(c.to)} вместо ${who(c.from)}`;
  if (c.dim === 'given') {
    const [t, id, field] = c.key!.split('.');
    const f = ir.aggregates[t]?.fields?.[field];
    const show = (v: unknown) => (v === OUTSIDER ? 'посторонний' : Array.isArray(v) && !v.length ? 'пусто' : f ? shownValue(ir, f, v, { timezone: tz }) : String(v));
    return `${labelOf(ir, t, t)} ${id}: ${labelOf(ir, `${t}.${field}`, field)} — ${show(c.to)} вместо ${show(c.from)}`;
  }
  return `время: ${momentText(String(c.to), tz)} вместо ${momentText(String(c.from), tz)}`;
}

// D6: черновик сценария — исходный сценарий (YAML), действие или шаги находки; then — решение человека
export function draftOf(ir: IR, raw: Dict | undefined, sc: CommandScenario, seq: Move[], f: { guarantee: Guarantee; outcome: string[]; mutant?: string[] }, n: number, target?: string, flowStep?: number) {
  const scaled = (type: string, cmd: string, k: string, v: unknown) => {
    return written(ir.aggregates[type]?.commands[cmd]?.params[k], v);
  };
  // запись изменённого действия: у сценария с шагами — его шаг; шаги до него — как в сценарии (с then)
  const rawSteps = (raw?.steps ?? []) as Dict[];
  const rawWhen = ((flowStep !== undefined ? rawSteps[flowStep - 1]?.when : raw?.when) ?? {}) as Dict;
  const baseAt = seq.findIndex(m => m.step === undefined && m.command === sc.when.command);
  const when = (m: Move, first: boolean) => {
    const type = ownerOf(ir, m.command)!, base = first ? rawWhen : {};
    const args = Object.fromEntries(Object.entries(m.args).map(([k, v]) => [k,
      first && isDeepStrictEqual(v, sc.when.args[k]) && base[m.command]?.[k] !== undefined ? base[m.command][k] : scaled(type, m.command, k, v)]));
    const w: Dict = { [m.command]: args, by: m.actor };
    if (m.as !== undefined) w.as = first && m.as === sc.when.as && base.as !== undefined ? base.as : m.as;
    // время и запись сценария — как в нём записаны (или не записаны): по умолчанию — те же
    if (m.at !== (sc.when.at ?? DEFAULT_AT)) w.at = m.at;
    else if (rawWhen.at !== undefined) w.at = rawWhen.at;
    if (m.on !== undefined && m.on !== target && m.on !== sc.when.on) w.on = m.on;
    else if (rawWhen.on !== undefined) w.on = rawWhen.on;
    return w;
  };
  const head = f.mutant
    ? [`# черновик explore: ${f.guarantee.text}`, `# модель: ${f.outcome.join(' → ')}`, `# мутант: ${f.mutant.join(' → ')}`,
      '# решение — человека: верно ли поведение модели на этом входе; если да — then по модели, сценарий убьёт мутацию']
    : [`# черновик explore: ${f.guarantee.text}`, `# модель: ${f.outcome.join(' → ')}`,
      '# решение — человека: правило (сценарий отказа или успеха), ошибка модели или ошибка кода; then — по решению'];
  const body: Dict = { id: `${sc.id}~${f.mutant ? 'mutant' : 'explore'}-${n}`, section: sc.section, title: `Черновик: ${sc.title}`, given: raw?.given ?? sc.given };
  if (seq.length === 1 && seq[0].step === undefined) Object.assign(body, { when: when(seq[0], baseAt === 0), then: {} });
  else body.steps = seq.map((m, i) => (m.step !== undefined && rawSteps[m.step] ? rawSteps[m.step] : { when: when(m, i === baseAt), then: {} }));
  return `${head.join('\n')}\n${stringifyYaml([body], { lineWidth: 0 })}`;
}

// mutant — поиск входа, на котором мутант (копия IR с мутацией) и модель дают разный результат (D7); type — сценарии
// всего вида (у команды мутации своих сценариев нет: её достигают цепочки)
// names — как назвать две модели в тексте различия (diff: «текущая», «база»), flip — мутант в тексте первым; key — различия, которые считаются разными
// находками (diff: команда, исходы шага и место записи), без key — одна находка на мутанта
export type Mutant = { id: string; description: string; ir: IR; n?: number; names?: [string, string]; flip?: boolean; key?: (d: MutantDifference, seq: Move[]) => string;
  accept?: (f: Finding) => boolean; tired?: boolean };   // accept — годится ли находка; нет — поиск идёт дальше, пока не tired
// steps — сам шаг различия у модели и у мутанта, если он выполнен в обеих
export type MutantDifference = { step: number; text: string; mutant: string[]; model: string[]; path?: string; steps?: [Step, Step] };
export type Options = { observe?: (c: Candidate) => void; pairs?: true; seed: number; budget: number; depth: number; command?: string; scenario?: string; go?: boolean; mutant?: Mutant; type?: string;
  properties?: PropertyCheck;   // --property: межагрегатные свойства
  first?: boolean;     // хватит первой находки (coverage --find)
  seconds?: number;    // предел времени (--time-limit)
  progress?: (done: number, actions: number, tried: number) => void };   // ход поиска; первый вызов — до начала

// первое различие модели и мутанта на последовательности: исход шага, затем записи, события, уведомления (как parity)
export function mutantDiff(ir: IR, m: Mutant, sc: CommandScenario, point: SourcePoint | undefined, seq: Move[], r = runSequence(ir, sc, point, seq)): MutantDifference | undefined {
  if (r.skipped) return;
  const x = runSequence(m.ir, sc, point, seq);
  if (x.skipped) return;
  const [a, b] = m.names ?? ['модель', 'мутант'];
  const pair = (u: string, v: string) => (m.flip ? `${b} ${v}, ${a} ${u}` : `${a} ${u}, ${b} ${v}`);
  for (let i = 0; i < Math.max(r.outcome.length, x.outcome.length); i++)
    if (r.outcome[i] !== x.outcome[i]) return { step: i + 1, text: `шаг ${i + 1}: ${pair(`— ${r.outcome[i] ?? 'нет шага'}`, `— ${x.outcome[i] ?? 'нет шага'}`)}`, mutant: x.outcome, model: r.outcome };
  if (!r.steps || !x.steps) return;
  for (const [i, st] of r.steps.entries()) {
    const d = difference(comparable(ir, st as unknown as Dict, false), comparable(ir, x.steps[i] as unknown as Dict, false));
    if (d) return { step: i + 1, text: `шаг ${i + 1}: ${d.path}: ${m.flip ? `${b} ${show(d.actual)} → ${a} ${show(d.expected)}` : `${a} ${show(d.expected)} → ${b} ${show(d.actual)}`}`, mutant: x.outcome, model: r.outcome, path: placeOf(d.path), ...(!st.error && !x.steps[i].error ? { steps: [st, x.steps[i]] as [Step, Step] } : {}) };
  }
}

// варианты одного сценария: одно измерение, повтор, цепочки; по порядку — сначала детерминированные (D3)
export function sequencesOf(ir: IR, files: LoadedScenarios[], sc: CommandScenario, base: Run, initial: Dict | undefined, world: Dict, opt: Options, prefix: Move[] = []) {
  const type = ownerOf(ir, sc.when.command)!;
  const action: Move = { command: sc.when.command, args: sc.when.args, actor: sc.when.actor, as: sc.when.as, at: sc.when.at ?? DEFAULT_AT };
  // у сценария с шагами — сначала его шаги до этого (мир — после них)
  const out: { sequence: Move[]; changed: Change[] }[] = [];
  const push = (x: { sequence: Move[]; changed: Change[] }) => out.push({ sequence: [...prefix, ...x.sequence], changed: x.changed });
  const run = (seq: Move[]) => runSequence(ir, sc, undefined, [...prefix, ...seq]);
  const vs = stepVariations(ir, type, sc.when.command, { self: initial, world: world as any, action }, { seed: opt.seed, random: opt.budget });
  const fixed = vs.filter(v => !/^случайное/.test(v.changed[0].why)), random = vs.filter(v => /^случайное/.test(v.changed[0].why));
  for (const v of fixed) push({ sequence: [{ ...action, ...v.action }], changed: v.changed });
  // два измерения сразу (coverage --suggest, второй проход): условию нужны и другая роль, и другой участник
  if (opt.pairs) {
    const order = ['role', 'as', 'at', 'param'], single = fixed.filter(v => v.changed.length && v.changed.every(c => c.dim === v.changed[0].dim));
    const rank = (v: Variation) => order.indexOf(v.changed[0].dim), pairs: { sequence: Move[]; changed: Change[] }[] = [];
    for (const a of single) for (const b of single) if (rank(a) < rank(b))
      pairs.push({ sequence: [{ ...action, actor: a.changed[0].dim === 'role' ? a.action.actor : action.actor, as: a.changed[0].dim === 'as' ? a.action.as : b.changed[0].dim === 'as' ? b.action.as : action.as,
        at: a.changed[0].dim === 'at' ? a.action.at : b.changed[0].dim === 'at' ? b.action.at : action.at, args: b.changed[0].dim === 'param' ? b.action.args : action.args }], changed: [...a.changed, ...b.changed] });
    pairs.slice(0, opt.budget).forEach(push);
    return out;
  }
  // повтор — та же команда 2 и 3 раза
  if (!sc.when.command || !ir.aggregates[type].commands[sc.when.command].factory)
    for (const n of [2, 3]) push({ sequence: Array(n).fill(action), changed: [] });
  // цепочка — следующая команда, разрешённая статусом после шага, и одна запрещённая; параметры — из её сценария
  // пример следующей команды — успешный сценарий участника из @by (сценарий отказа даёт отказ, а не цепочку)
  const example = (name: string) => {
    const all = ownerOf(ir, name) === type ? scenariosOf(files, name) : [];
    return all.find(s => !('error' in s.then) && ir.aggregates[type].commands[name].actors.includes(s.when.actor)) ?? all[0];
  };
  const target = initial?.id as string | undefined;
  // участник следующего шага — из её сценария и из списков связи в мире после прошлого шага (D3.3): у чужого
  // сценария свой филиал, и его участник здесь посторонний
  const chains = (seq: Move[], left: number) => {
    const now = afterOf(ir, sc, [...prefix, ...seq], type);
    if (!now?.status || !target || left <= 0) return;
    for (const { name } of nextCommands(ir, type, now.status)) {
      const ex = example(name);
      if (!ex) continue;
      const first: Move = { command: name, on: target, args: ex.when.args, actor: ex.when.actor, as: ex.when.as, at: action.at };
      const vs = stepVariations(ir, type, name, { self: now.self, world: now.world as any, action: first });
      const members = vs.filter(v => v.changed[0].dim === 'as' && v.action.as !== OUTSIDER).map(v => ({ ...first, ...v.action }));
      // параметр на границе условия в этом мире (например, сумма — ровно остаток): пример чужого сценария может не подойти
      const edge = vs.filter(v => v.changed[0].dim === 'param' && /self\..* = 0$/.test(v.changed[0].why)).slice(0, 1).map(v => ({ ...first, ...v.action }));
      let deeper: Move[] | undefined;
      for (const m of [...[first, ...members].slice(0, 3), ...edge]) {
        const next = [...seq, m];
        push({ sequence: next, changed: [] });
        const r = run(next);
        if (!deeper && !r.guarantee && !r.skipped && r.outcome.at(-1) === 'выполнена') deeper = next;
      }
      if (deeper) chains(deeper, left - 1);
    }
  };
  if (base.status && !ir.aggregates[type].commands[sc.when.command].factory) chains([action], opt.depth - 1);
  // цепочка до шага: в мире сценария сначала другая команда, разрешённая статусом записи, затем действие сценария —
  // так запись попадает в статус, которого в given нет (оплаченный счёт там, где есть управляющий)
  const status0 = initial?.[ir.aggregates[type].stateField] as string | undefined;
  if (status0 && target && opt.depth > 1) for (const { name, allowed } of nextCommands(ir, type, status0)) {
    const ex = example(name), cmd = ir.aggregates[type].commands[name];
    if (!allowed || !ex) continue;
    const first: Move = { command: name, on: target, args: ex.when.args, actor: ex.when.actor, as: ex.when.as, at: action.at };
    const same = cmd.actors.includes(action.actor) ? [{ ...first, actor: action.actor, as: action.as }] : [];
    const members = stepVariations(ir, type, name, { self: initial, world: world as any, action: first })
      .filter(v => v.changed[0].dim === 'as' && v.action.as !== OUTSIDER).map(v => ({ ...first, ...v.action }));
    for (const m of [...same, first, ...members].slice(0, 3))
      if (run([m]).outcome.at(-1) === 'выполнена') push({ sequence: [m, { ...action, on: target }], changed: [] });
  }
  for (const v of random) push({ sequence: [{ ...action, ...v.action }], changed: v.changed });
  return out.slice(0, Math.max(opt.budget, fixed.length));
}
// записи мира без удалённых
const alive = (states: Step['states']): Dict => Object.fromEntries(Object.entries(states).map(([t, r]) => [t, Object.fromEntries(live(r))]));
// запись и мир после последовательности (для следующего шага цепочки)
function afterOf(ir: IR, sc: CommandScenario, seq: Move[], type: string) {
  try {
    const obs = traceFlow(ir, flowOf(ir, sc, seq));
    const st = (obs.at(-1) as any).step;
    if (!st || st.error || st.violation || st.ensures) return;
    const id = seq.at(-1)!.on ?? sc.when.on ?? Object.keys(st.states[type] ?? {})[0];
    const self = st.states[type]?.[id];
    return self ? { self, world: alive(st.states), status: self[ir.aggregates[type].stateField] as string } : undefined;
  } catch { return; }
}

// последовательность, которую симулятор прошёл без нарушения гарантии: кандидат сверки с Go (--go)
export type Pending = { sc: CommandScenario; raw: unknown; point?: SourcePoint; sequence: Move[]; changed: Change[]; steps: Step[]; target?: string; draftAt: number; flowStep?: number };
// кандидат перебора без оценки (coverage --suggest): sc и raw — уже с изменённым given
export type Candidate = Omit<Pending, 'steps' | 'draftAt'>;
// на что ушло время: действия сценариев одной команды, их последовательности и секунды
export type Spent = { command: string; actions: number; sequences: number; seconds: number };
export function explore(ir: IR, files: LoadedScenarios[], opt: Options, tz = 'UTC') {
  const findings: Finding[] = [], skipped: { scenario: string; reason: string }[] = [], pending: Pending[] = [];
  let tried = 0, scenarios = 0;
  const until = opt.seconds ? performance.now() + opt.seconds * 1000 : Infinity;   // предел времени: действия, до которых не дошли, — в unsearched
  let late = false;   // предел времени достигнут внутри действия
  // поиск — по списку действий: до начала видно, сколько их. Со свойством — только команды, которые меняют его записи
  const tasks: { scenario: string; command?: string; run: () => void }[] = [];
  const planned = (sc: CommandScenario, type: string, run: () => void) => { if (!props || props.affects(sc.when.command)) tasks.push({ scenario: sc.id, command: `${type}.${sc.when.command}`, run }); };
  const truncated: string[] = [];   // --property: цепочек больше бюджета — проверены первые
  const seen = new Map<string, Finding>(), props = opt.properties;
  // нашёлся готовый сценарий, который различает мутацию сам, — новый вход не лучше (с key ищутся различия разных видов)
  const enough = () => !!opt.mutant?.tired || findings.length > 0 && (!!opt.first || !!opt.mutant && !opt.mutant.key && findings.some(f => f.weakThen));
  // поиск от одного действия: sc — сценарий (у сценария с шагами — его шаг-команда), prefix — шаги до него
  const search = (sc: CommandScenario, raw: Dict | undefined, point: SourcePoint | undefined, prefix: Move[], flowStep?: number, legend?: Map<string, Set<string>>) => {
    if (enough()) return;
    const type = ownerOf(ir, sc.when.command)!, t0 = ir.aggregates[type];
    let initial: Dict | undefined, world: Dict = {}, base: Run;
    try {
      if (!prefix.length) {
        const trace = traceCommand(ir, sc, [sc.when.args], point), st = trace.steps[0];
        initial = trace.initial;
        Object.assign(world, alive(st.states));
        base = { outcome: [st.error ? `отказ ${st.error}` : 'выполнена'],
          status: initial && !st.error ? st.states[type]?.[initial.id]?.[t0.stateField] : initial?.[t0.stateField] };
      } else {
        // мир перед шагом — после шагов до него; запись — when.on шага или первая этого вида
        const last = (traceFlow(ir, flowOf(ir, sc, prefix), point).at(-1) as any).step as Step;
        world = alive(last.states);
        initial = world[type]?.[sc.when.on ?? Object.keys(world[type] ?? {})[0]];
        const r = runSequence(ir, sc, point, [...prefix, { command: sc.when.command, args: sc.when.args, actor: sc.when.actor, as: sc.when.as, at: sc.when.at ?? DEFAULT_AT }]);
        if (r.skipped) throw new Error(r.skipped);
        base = { outcome: r.outcome, status: r.outcome.at(-1) === 'выполнена' ? 'выполнена' : undefined };
      }
    } catch (e) { if (!props || !skipped.some(s => s.scenario === sc.id)) skipped.push({ scenario: sc.id, reason: String((e as Error).message) }); return; }
    scenarios++;
    const target = initial?.id as string | undefined;
    const sequences = sequencesOf(ir, files, sc, base, initial, world, opt, prefix);
    const own: Move = { command: sc.when.command, args: sc.when.args, actor: sc.when.actor, as: sc.when.as, at: sc.when.at ?? DEFAULT_AT };
    // сам сценарий: различие уже есть, а then его не проверяет — новый вход не нужен
    if (opt.mutant && !opt.first) sequences.unshift({ sequence: [...prefix, own], changed: [] });
    if (props) {
      const action = { command: sc.when.command, args: sc.when.args, actor: sc.when.actor, as: sc.when.as, at: sc.when.at ?? DEFAULT_AT, ...(target ? { on: target } : {}) };
      const as = (xs: Move[]) => [...prefix, ...xs];
      const first = runSequence(ir, sc, point, as([action])).steps, before = first && stepDetail.get(first[prefix.length])?.before();
      if (before) {
        const cross = crossSequences(ir, files, sc, action, before, props.kinds, { depth: opt.depth, limit: opt.budget }, xs => {
          const r = runSequence(ir, sc, point, as(xs)), last = r.steps?.at(-1);
          return last && !last.error ? { world: worldAfter(last) } : {};
        });
        if (cross.truncated && !truncated.includes(sc.id)) truncated.push(sc.id);
        // действие сценария само по себе и короткие цепочки — раньше вариаций
        sequences.unshift({ sequence: as([action]), changed: [] }, ...cross.sequences.map(x => ({ sequence: as(x), changed: [] })));
      }
    }
    for (const { sequence, changed } of sequences) {
      if (enough()) return;
      if (performance.now() > until) { late = true; return; }
      tried++;
      if (opt.observe) { opt.observe({ sc, raw, point, sequence, changed, target, flowStep }); continue; }
      const r = runSequence(ir, sc, point, sequence, props);
      if (r.skipped) { if (!skipped.some(s => s.scenario === sc.id)) skipped.push({ scenario: sc.id, reason: r.skipped }); continue; }
      if (opt.mutant) {
        const m = opt.mutant, d = mutantDiff(ir, m, sc, point, sequence, r);
        if (!d) continue;
        const kind = m.key?.(d, sequence) ?? '';
        const key = `mutant\u0000${m.id}\u0000${kind}`, prior = seen.get(key);
        // готовый сценарий, который различает сам, лучше нового входа, найденного раньше
        const itself = !changed.length && isDeepStrictEqual(sequence, [...prefix, own]);
        if (prior && !(itself && !prior.weakThen) && prior.sequence.length <= sequence.length) { prior.also++; continue; }
        const min = minimize(sequence, changed, x => { const y = mutantDiff(ir, m, sc, point, x); return !!y && (m.key?.(y, x) ?? '') === kind; });
        const again = runSequence(ir, sc, point, min.sequence), dd = mutantDiff(ir, m, sc, point, min.sequence, again)!;
        const at = min.sequence[dd.step - 1];
        const f: Finding = { scenario: sc.id, command: `${ownerOf(ir, at.command)}.${at.command}`, guarantee: { kind: 'mutant', id: m.id, text: `мутант отличим: ${m.description} (${m.id})` },
          step: dd.step, changed: min.changed, sequence: min.sequence, outcome: again.outcome, mutant: dd.mutant, differ: dd.text, ...(itself ? { weakThen: true as const } : {}),
          also: prior ? prior.also + 1 : 0, draft: '', ...(flowStep ? { flowStep } : {}), ...(m.key ? { kind, steps: dd.steps } : {}) };
        f.draft = draftOf(ir, raw, sc, f.sequence, f, m.n ?? 1, target, flowStep);
        contexts.set(f, { sc, point, target });
        if (opt.mutant.accept?.(f) === false) continue;
        if (prior) findings[findings.indexOf(prior)] = f; else findings.push(f);
        seen.set(key, f);
        continue;
      }
      if (!r.guarantee) {
        if (opt.go && r.steps) pending.push({ sc, raw, point, sequence, changed, steps: r.steps, target, draftAt: 0, flowStep });
        continue;
      }
      const command = `${ownerOf(ir, sequence[r.step! - 1].command)}.${sequence[r.step! - 1].command}`;
      const key = `${r.guarantee.kind}\u0000${r.guarantee.id}\u0000${command}`;
      const prior = seen.get(key);
      if (prior && prior.sequence.length <= sequence.length) { prior.also++; continue; }
      const g = r.guarantee;
      const min = minimize(sequence, changed, x => runSequence(ir, sc, point, x, props).guarantee?.id === g.id);
      const again = runSequence(ir, sc, point, min.sequence, props);
      const f: Finding = { scenario: sc.id, command, guarantee: r.guarantee, step: again.step ?? r.step!, changed: min.changed,
        sequence: min.sequence, outcome: again.outcome, also: prior ? prior.also + 1 : 0, draft: '', ...(flowStep ? { flowStep } : {}), ...(again.data ? { data: again.data } : {}) };
      f.draft = draftOf(ir, raw, sc, f.sequence, f, prior ? findings.indexOf(prior) + 1 : findings.length + 1, target, flowStep);
      if (prior) findings[findings.indexOf(prior)] = f; else findings.push(f);
      seen.set(key, f);
    }
    // связанные записи (план 1.17, D6): то же действие при изменённом поле записи по ссылке в given; черновик — с этим given
    if (prefix.length) return;
    const action: Move = { command: sc.when.command, args: sc.when.args, actor: sc.when.actor, as: sc.when.as, at: sc.when.at ?? DEFAULT_AT };
    for (const v of givenVariations(ir, type, sc.when.command, sc.given as Dict, { self: initial, world: world as any, action }, legend, opt.pairs, opt.pairs || !!opt.mutant)) {
      if (enough()) return;
      const given = v.patch(sc.given as Dict), rawGiven = raw?.given ? v.patch(raw.given, true) : given;
      if (!given || !rawGiven) continue;
      tried++;
      const sc2 = { ...sc, given } as CommandScenario, raw2 = { ...(raw ?? {}), given: rawGiven }, seq = [{ ...action, ...v.action }];
      if (opt.observe) { opt.observe({ sc: sc2, raw: raw2, point, sequence: seq, changed: v.changed, target }); continue; }
      const r = runSequence(ir, sc2, point, seq, props);
      if (r.skipped) continue;
      if (opt.mutant) {
        const m = opt.mutant, d = mutantDiff(ir, m, sc2, point, seq, r);
        if (!d) continue;
        const kind = m.key?.(d, seq) ?? '';
        const key = `mutant\u0000${m.id}\u0000${kind}`, prior = seen.get(key);
        if (prior) { prior.also++; continue; }
        const f: Finding = { scenario: sc.id, command: `${type}.${sc.when.command}`, guarantee: { kind: 'mutant', id: m.id, text: `мутант отличим: ${m.description} (${m.id})` },
          step: d.step, changed: v.changed, sequence: seq, outcome: r.outcome, mutant: d.mutant, differ: d.text, also: 0, draft: '', given: rawGiven, ...(m.key ? { kind, steps: d.steps } : {}) };
        f.draft = draftOf(ir, raw2, sc2, seq, f, m.n ?? 1, target);
        contexts.set(f, { sc: sc2, point, target });
        if (opt.mutant.accept?.(f) === false) continue;
        findings.push(f); seen.set(key, f);
        continue;
      }
      if (!r.guarantee) {
        if (opt.go && r.steps) pending.push({ sc: sc2, raw: raw2, point, sequence: seq, changed: v.changed, steps: r.steps, target, draftAt: 0 });
        continue;
      }
      const command = `${type}.${sc.when.command}`, key = `${r.guarantee.kind}\u0000${r.guarantee.id}\u0000${command}`;
      const prior = seen.get(key);
      if (prior) { prior.also++; continue; }
      const f: Finding = { scenario: sc.id, command, guarantee: r.guarantee, step: r.step!, changed: v.changed, sequence: seq, outcome: r.outcome, also: 0, draft: '', given: rawGiven, ...(r.data ? { data: r.data } : {}) };
      f.draft = draftOf(ir, raw2, sc2, seq, f, findings.length + 1, target);
      findings.push(f); seen.set(key, f);
    }
  };
  // исходные данные против свойства: все выбранные сценарии, в том числе запросы, чтения и команды других видов — поиск
  // цепочек ниже берёт только команды, которые меняют записи свойства
  const initial = (sc: Scenario, ids: Map<string, ScenarioIds>) => {
    const why = ids.get(sc.id)?.errors[0] ?? props!.given(sc);
    if (why) skipped.push({ scenario: sc.id, reason: why });
  };
  const picked = (id: string, commands: (string | undefined)[]) => (opt.scenario === undefined || id === opt.scenario)
    && (opt.command === undefined || commands.some(c => c && `${ownerOf(ir, c)}.${c}` === opt.command));
  for (const file of files) {
    const ids = resolveScenarioIds(ir, file);
    if (props) {
      for (const sc of file.scenarios) if (picked(sc.id, [sc.when?.command])) tasks.push({ scenario: sc.id, run: () => initial(sc, ids) });
      for (const f of file.flows ?? []) if (picked(f.id, f.steps.map(st => st.when?.command))) tasks.push({ scenario: f.id, run: () => initial({ ...f, ...f.steps[0] } as unknown as Scenario, ids) });
    }
    // в порядке файла: одиночные, затем с шагами (шаги-команды по порядку)
    for (const [i, sc0] of file.scenarios.entries()) {
      if (!sc0.when) continue;
      const sc = sc0 as CommandScenario;
      if (opt.scenario !== undefined && sc.id !== opt.scenario) continue;
      const type = ownerOf(ir, sc.when.command);
      if (!type) continue;
      if (opt.command !== undefined && `${type}.${sc.when.command}` !== opt.command) continue;
      if (opt.type !== undefined && type !== opt.type) continue;
      const wrong = ids.get(sc.id)?.errors[0];
      if (wrong !== undefined) { if (!props) tasks.push({ scenario: sc.id, run: () => { skipped.push({ scenario: sc.id, reason: wrong }); } }); continue; }
      planned(sc, type, () => search(sc, file.rawScenarios?.[i] as Dict | undefined, file.points[i], [], undefined, ids.get(sc.id)?.legend));
    }
    for (const [k, f] of (file.flows ?? []).entries()) {
      if (opt.scenario !== undefined && f.id !== opt.scenario) continue;
      const wrong = ids.get(f.id)?.errors[0];
      if (wrong !== undefined) { if (!props) tasks.push({ scenario: f.id, run: () => { skipped.push({ scenario: f.id, reason: wrong }); } }); continue; }
      for (const [n, st] of f.steps.entries()) {
        if (!st.when) continue;
        const type = ownerOf(ir, st.when.command);
        if (!type || (opt.command !== undefined && `${type}.${st.when.command}` !== opt.command) || (opt.type !== undefined && type !== opt.type)) continue;
        const { sc, prefix } = stepAction(f, n);
        planned(sc, type, () => search(sc, file.rawFlows?.[k] as Dict | undefined, file.flowPoints?.[k], prefix, n + 1));
      }
    }
  }
  const actions = tasks.filter(t => t.command).length, unsearched: { scenario: string; command: string }[] = [];
  opt.progress?.(0, actions, 0);
  let done = 0;
  const spent = new Map<string, Spent>();
  for (const t of tasks) {
    if (!t.command) { t.run(); continue; }
    const from = performance.now(), before = tried;
    late = from > until;
    if (!late) {
      t.run();
      const s = spent.get(t.command) ?? { command: t.command, actions: 0, sequences: 0, seconds: 0 };
      spent.set(t.command, { ...s, actions: s.actions + 1, sequences: s.sequences + tried - before, seconds: s.seconds + (performance.now() - from) / 1000 });
    }
    if (late) unsearched.push({ scenario: t.scenario, command: t.command });
    opt.progress?.(++done, actions, tried);
  }
  return { findings, skipped, tried, scenarios, pending, seen, truncated, actions, unsearched, spent: [...spent.values()].sort((a, b) => b.seconds - a.seconds), text: (f: Finding) => findingText(ir, f, tz) };
}

// вход находки для людей: отличия от сценария и действие (или последовательность)
export function inputLines(ir: IR, f: Pick<Finding, 'command' | 'sequence' | 'changed'>, tz: string) {
  const type = f.command.split('.')[0], cmd = f.sequence[0].command;
  const diff = f.changed.map(c => changeText(ir, ownerOf(ir, cmd) ?? type, cmd, c, tz));
  const steps = f.sequence.map((m, i) => `${i + 1}. ${m.command} ${JSON.stringify(m.args)} — ${m.actor}${m.as ? ` (${m.as === OUTSIDER ? 'посторонний' : m.as})` : ''}${m.at ? `, ${momentText(m.at, tz)}` : ''}`);
  return [...(diff.length ? [`отличия от сценария: ${diff.join('; ')}`] : []),
    ...(f.sequence.length > 1 ? [`последовательность:`, ...steps.map(s => `  ${s}`)] : [`действие: ${steps[0].slice(3)}`])];
}
function findingText(ir: IR, f: Finding, tz: string) {
  if (f.read) return [`${f.scenario}: ${f.guarantee.text}`, ...(f.read.input.length ? f.read.input : ['исходный сценарий уже различает: усильте then']).map(x => `  ${x}`), `  модель: ${f.outcome[0]}`, `  мутант: ${f.mutant![0]}`].join('\n');
  // --property: записи свойства — до цепочки и после нарушения
  const data = (title: string, w: PropertyData['before']) => [`  ${title}:`, ...Object.entries(w).flatMap(([t, rs]) => Object.entries(rs).map(([id, r]) =>
    `    ${labelOf(ir, t, t)} ${id}: ${Object.entries(r).map(([k, v]) => `${moneyLabel(labelOf(ir, `${t}.${k}`, k), ir.aggregates[t].fields[k])} — ${shownValue(ir, ir.aggregates[t].fields[k], v, { timezone: tz })}`).join(', ')}`))];
  return [`${f.scenario}${f.flowStep ? `, шаг ${f.flowStep}` : ''}: ${f.guarantee.text}`,
    ...(f.weakThen ? ['  исходный сценарий уже различает: усильте then — новый не нужен'] : []),
    ...(f.data ? data('исходные данные', f.data.before) : []), ...inputLines(ir, f, tz).map(s => `  ${s}`), ...(f.data ? data(`после шага ${f.step}`, f.data.after) : []),
    `  модель: ${f.outcome.join(' → ')}`, ...(f.mutant ? [`  мутант: ${f.mutant.join(' → ')}`, `  различие: ${f.differ}`] : []), ...(f.go ? [`  Go (${f.backend === 'postgres' ? 'Postgres' : 'память'}): ${f.go.join(' → ')}`] : []), ...(f.also ? [`  ещё входов ${f.mutant ? 'отличают мутанта' : 'с той же гарантией'}: ${f.also}`] : [])].join('\n');
}

// ---------- сверка с Go (--go, --postgres; D1, D2) ----------
type Probe = { explore: (runs: ExploreRun[], url?: string) => Dict[][] };
// запись шага без on — как в симуляторе: своя у действия сценария, иначе первая данная запись вида команды
// (у сценария с шагами шаг до изменённого может быть командой другого вида — запись цели ему чужая)
export const goStep = (ir: IR, sc: CommandScenario, target: string | undefined, m: Move, st: Step | undefined): ExploreStep => {
  const type = ownerOf(ir, m.command)!, own = ownerOf(ir, sc.when.command) === type;
  const on = m.on ?? (m.command === sc.when.command && m.step === undefined ? sc.when.on : undefined)
    ?? (own && m.step === undefined ? target : undefined) ?? givenIds(ir, sc.given as any, type)[0];
  return { command: m.command, role: m.actor, as: m.as ?? '', at: m.at ?? DEFAULT_AT, on: String(on ?? ''), args: m.args, withdraw: st?.withdrawn ?? [] };
};
// первое различие по шагам — как у parity: результат, записи, созданные, события, уведомления, stray
function goDiff(ir: IR, sim: Step[], go: Dict[], unordered: Unordered) {
  for (const [i, st] of sim.entries()) {
    const d = difference(comparable(ir, st as unknown as Dict, false, unordered), comparable(ir, go[i], true, unordered));
    if (d) return { step: i + 1, ...d };
  }
}
// место различия без id записи: одна находка на поле, а не на каждую запись
const placeOf = (path: string) => path.replace(/^(states\.[^.]+)\.[^.]+/, '$1').replace(/^created\[\d+\]/, 'created');
const goOutcome = (go: Dict[]) => go.map(o => (o.ensures ? `нарушено ${o.ensures}` : o.error ? `отказ ${o.error}` : 'выполнена'));
const show = (x: unknown) => JSON.stringify(x) ?? 'отсутствует';
const BACKEND = (b: string) => (b === 'postgres' ? 'Postgres' : 'память');

// команды, чьё поведение задаёт impl/ (агент): в симуляторе — ответ сценария, с Go не сверяются (как parity)
function hookPaths(ir: IR) {
  const hooks = Object.entries(ir.aggregates).flatMap(([type, a]) =>
    Object.entries(a.commands).flatMap(([name, cmd]) => (agentParams(cmd).length ? [`${type}.${name}`] : [])));
  return new Map(relatedCommands(ir, hooks, new Map()).map(c => [c.command, c.path]));
}

export function compareGo(ir: IR, pending: Pending[], probe: Probe, fixtureOf: (sc: CommandScenario) => number, backends: [string, string][],
  found: { findings: Finding[]; seen: Map<string, Finding>; skipped: { scenario: string; reason: string }[] }) {
  const opaque = hookPaths(ir);
  const items = pending.filter(p => {
    const hook = p.sequence.map(m => opaque.get(`${ownerOf(ir, m.command)}.${m.command}`)).find(Boolean);
    if (hook && !found.skipped.some(x => x.scenario === p.sc.id)) found.skipped.push({ scenario: p.sc.id, reason: `сверка с Go: последовательности с эффектом impl/ не сверены: ${hook.join(' → ')}` });
    return !hook;
  });
  const runOf = (p: Pending, seq: Move[], steps: Step[]): ExploreRun => ({ fixture: fixtureOf(p.sc), steps: seq.map((m, n) => goStep(ir, p.sc, p.target, m, steps[n])) });
  let compared = 0;
  for (const [backend, url] of backends) {
    const unordered = backend === 'postgres' ? unorderedLists(ir, loadProfile()) : {};
    const observed = probe.explore(items.map(p => runOf(p, p.sequence, p.steps)), url);
    compared += items.length;
    for (const [k, p] of items.entries()) {
      const d = goDiff(ir, p.steps, observed[k], unordered);
      if (!d) continue;
      const id = `${backend}: ${placeOf(d.path)}`;
      const m0 = p.sequence[d.step - 1], command = `${ownerOf(ir, m0.command)}.${m0.command}`;
      const key = `go\u0000${id}\u0000${command}`, prior = found.seen.get(key);
      if (prior && prior.sequence.length <= p.sequence.length) { prior.also++; continue; }
      // то же различие (поле, стенд) — на последовательности короче или ближе к сценарию
      const check = (s: Move[]) => {
        const r = runSequence(ir, p.sc, p.point, s);
        if (r.guarantee || r.skipped || !r.steps) return;
        const o = probe.explore([runOf(p, s, r.steps)], url)[0];
        const x = goDiff(ir, r.steps, o, unordered);
        return x && `${backend}: ${placeOf(x.path)}` === id ? { r, o, x } : undefined;
      };
      const min = minimize(p.sequence, p.changed, s => !!check(s));
      const again = check(min.sequence) ?? { r: { outcome: [] as string[] }, o: observed[k], x: d };
      const g: Guarantee = { kind: 'go', id, text: `Go ≠ модель (${BACKEND(backend)}), шаг ${again.x.step}: ${again.x.path}: модель ${show(again.x.expected)} → Go ${show(again.x.actual)}` };
      const f: Finding = { scenario: p.sc.id, command, guarantee: g, step: again.x.step, changed: min.changed, sequence: min.sequence,
        outcome: again.r.outcome, also: prior ? prior.also + 1 : 0, draft: '', backend, go: goOutcome(again.o), ...(p.flowStep ? { flowStep: p.flowStep } : {}) };
      f.draft = draftOf(ir, p.raw as Dict | undefined, p.sc, f.sequence, f, prior ? found.findings.indexOf(prior) + 1 : found.findings.length + 1, p.target, p.flowStep);
      if (prior) found.findings[found.findings.indexOf(prior)] = f; else found.findings.push(f);
      found.seen.set(key, f);
    }
  }
  return compared;
}

// ---------- команда ----------
const integer = (s: string, max: number, what: string) => {
  if (/^\d+$/.test(s) && Number(s) <= max) return Number(s);
  throw new InputError({ code: 'cli.option', source: CODES['cli.option'].source, severity: 'error', message: `${what}: нужно целое от 0 до ${max}: ${s}` });
};
const replayError = (message: string): never => {
  throw new InputError({ code: 'explore.replay', source: 'explore', severity: 'error', message });
};
const modelHash = (ir: IR) => { const { commandSources, checkSources, checkWritten, ...plan } = ir; return createHash('sha256').update(JSON.stringify(plan)).digest('hex'); };

// ---------- мутанты (--mutants, D7) ----------
export type MutantResult = { id: string; description: string; status: 'distinguished' | 'not-distinguished' | 'not-searched' | 'killed' | 'invalid' | 'error';
  tried: number; known?: boolean; equivalent?: string; reason?: string };
// команда, в которой мутация: вид.команда[#ветка]…; у представлений и правил чтения — нет
function mutantCommand(ir: IR, id: string) {
  const [type, cmd] = id.slice(id.indexOf(':') + 1).split('.');
  const name = cmd?.replace(/#.*$/, '');
  return name && ir.aggregates[type]?.commands[name] ? { type, command: name } : undefined;
}
// выжившие мутации модели (как mutate: известные и эквивалентные — тоже: их и проверяем) или --only; по каждой —
// поиск по сценариям её команды (нет их — по сценариям вида: команду достигают цепочки); файлы — копия на поиск
export async function exploreMutants(report: Report, ir: IR, files: LoadedScenarios[], opt: Options, only: string | undefined, tz: string) {
  const { modelMutations, runModel, loadExceptions } = await import('./mutate.ts');
  let ms = modelMutations(ir);
  const want = only?.split(',').map(x => x.trim()).filter(Boolean);
  if (want) {
    const unknown = want.filter(id => !ms.some(m => m.id === id));
    if (unknown.length) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: `нет мутации ${unknown.map(id => { const to = isNumbered(id) && addressId(ir, id); return id + (to ? ` — теперь ${to}` : ''); }).join(', ')} (список — specscript mutate --json)` });
    ms = ms.filter(m => want.includes(m.id));
  }
  if (opt.command) ms = ms.filter(m => { const c = mutantCommand(ir, m.id); return c && `${c.type}.${c.command}` === opt.command; });
  const results = runModel(ir, structuredClone(files), ms, loadExceptions());
  const mutants: MutantResult[] = [], findings: Finding[] = [], skipped: { scenario: string; reason: string }[] = [];
  const drafts: { id: string; loaded: LoadedScenarios[]; size: number; filled: string }[] = [], irs: { id: string; ir: IR }[] = [];
  let tried = 0, scenarios = 0;
  for (const res of results) {
    const base = { id: res.id, description: res.description, ...(res.known ? { known: true } : {}), ...(res.status === 'equivalent' ? { equivalent: res.why } : {}) };
    if (res.status === 'killed' || res.status === 'invalid' || res.status === 'error') {
      // убитые сценариями — не цель; называем только выбранные явно
      if (want) mutants.push({ ...base, status: res.status, tried: 0, reason: res.status === 'killed' ? `убита сценариями: ${res.scenarios?.join(', ')}` : res.message ?? res.status });
      continue;
    }
    const where = mutantCommand(ir, res.id);
    const mut = structuredClone(ir), m = ms.find(m => m.id === res.id)!, read = where ? undefined : mutantRead(ir, res.id);
    m.apply(mut);
    if (read) {
      const r = searchReads(ir, mut, read, structuredClone(files), res.id, [m.expr!], opt.budget, mutants.length + 1), f = r.finding;
      tried += r.tried; scenarios += r.scenarios;
      if (f) { drafts.push({ id: f.id, loaded: f.loaded, size: f.filled.length, filled: f.filled }); irs.push({ id: res.id, ir: mut }); }
      if (f) findings.push({ verified: true, scenario: f.scenario, command: `${read.type}.${read.view ?? '@readGuard'}`, guarantee: { kind: 'mutant', id: res.id, text: `мутант отличим: ${res.description}` }, step: 1, changed: [], sequence: [f.action],
        outcome: [f.model], also: 0, draft: f.draft, mutant: [f.mutant], differ: f.weakThen ? 'исходный сценарий уже различает — then этого не проверяет' : f.input.join('; '), read: { input: f.input, filled: f.filled } });
      mutants.push({ ...base, status: f ? 'distinguished' : 'not-distinguished', tried: r.tried, ...(r.reason ? { reason: r.reason } : {}) });
      continue;
    }
    if (!where) { mutants.push({ ...base, status: 'not-searched', tried: 0, reason: 'мутация не в команде, представлении или правиле чтения' }); continue; }
    const mutant: Mutant = { id: res.id, description: res.description, ir: mut, n: mutants.length + 1 };
    // then видит не каждое различие (пустая строка и нет значения для него одно): такой вход пропускаем и ищем дальше;
    // не нашли лучше — остаётся первый, с причиной
    const check = (f: Finding) => {
      const at = contexts.get(f)!, own = ownerOf(ir, at.sc.when.command), types = f.sequence.map(m => ownerOf(ir, m.command)!);
      const x = confirm(ir, mut, f.draft, files, types, f.sequence.map((m, i) => m.on ?? (types[i] === own && m.step === undefined ? at.target : undefined)), runSequence(ir, at.sc, at.point, f.sequence).steps, runSequence(mut, at.sc, at.point, f.sequence).steps);
      return x;
    };
    let blind: Finding | undefined, hidden = 0;
    mutant.accept = f => {
      if ((check(f) as { problem?: string }).problem !== UNSEEN) return true;
      blind ??= f; mutant.tired = ++hidden >= 30;
      return false;
    };
    let r = explore(ir, structuredClone(files), { ...opt, command: `${where.type}.${where.command}`, mutant }, tz);
    const own = r.scenarios > 0;
    if (!r.scenarios && opt.scenario === undefined) r = explore(ir, structuredClone(files), { ...opt, command: undefined, type: where.type, mutant }, tz);
    tried += r.tried; scenarios += r.scenarios;
    for (const s of r.skipped) if (!skipped.some(x => x.scenario === s.scenario)) skipped.push(s);
    if (!r.findings.length && blind) r.findings.push(blind);
    for (const f of r.findings) {
      const x = check(f);
      f.verified = !('problem' in x);
      if ('problem' in x) { f.problem = f === blind ? unseen(mutantDiff(ir, mutant, contexts.get(f)!.sc, contexts.get(f)!.point, f.sequence)?.path) : x.problem; continue; }
      drafts.push({ id: x.id, loaded: x.loaded, size: x.filled.length, filled: x.filled }); irs.push({ id: res.id, ir: mut });
      f.draft = [...f.draft.split('\n').filter(l => /^# (черновик|модель|мутант)/.test(l)), '# then — ответ текущей модели, а не требование: верно ли это поведение, решает человек', stringifyYaml([x.body], { lineWidth: 0 })].join('\n');
    }
    findings.push(...r.findings);
    mutants.push({ ...base, status: r.findings.length ? 'distinguished' : 'not-distinguished', tried: r.tried,
      // у команды нет своего сценария: поиск — только цепочками из сценариев агрегата, а для них нужен пример команды
      ...(!r.findings.length && !own && opt.scenario === undefined ? { reason: `у ${where.type}.${where.command} нет сценария: напишите хотя бы один — поиск начнёт с него` } : {}) });
  }
  // повтор — той же мутацией и тем же поиском; версия и модель — чтобы узнать, тот же ли это ответ
  const tools = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string, model = modelHash(ir).slice(0, 12);
  const repeat = (id: string) => `npx specscript explore --mutants --only '${id.replaceAll("'", "'\\''")}' --seed ${opt.seed} --budget ${opt.budget} --depth ${opt.depth}${opt.scenario === undefined ? '' : ` --scenario '${opt.scenario}'`}`;
  const mark = (id: string) => `# повтор: ${repeat(id)}\n# specscript ${tools}, модель ${model}\n`;
  for (const f of findings) { f.repeat = repeat(f.guarantee.id); f.draft = f.draft.replace('\n', () => `\n${mark(f.guarantee.id)}`); }
  return { findings, skipped, tried, scenarios, pending: [] as Pending[], seen: new Map<string, Finding>(), truncated: [] as string[], actions: 0, unsearched: [] as { scenario: string; command: string }[], spent: [] as Spent[], mutants, set: smallSet(drafts, irs), files: new Map(drafts.map((d, i) => [d.id, mark(irs[i].id) + d.filled])), text: (f: Finding) => findingText(ir, f, tz) };
}

// две команды одновременно (--concurrency): свои пары, состояния и расписания; отсюда — модель, симулятор и база
async function raceMain(report: Report, o: Dict, dir: string) {
  const other = Object.keys(o).filter(k => !['concurrency', 'pair', 'budget', 'save', 'replay', 'json', 'postgres'].includes(k));
  if (other.length) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: `--concurrency: с --${other.join(', --')} не сочетается` });
  if (o.replay && (o.pair || o.budget || o.save)) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: '--replay задаёт пару, состояние и расписание' });
  if (loadProfile().storage?.kind !== 'postgres') throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: '--concurrency требует storage.kind: postgres' });
  const model = await compileModel(report, undefined, 'out/model.ir.json');
  if (!model || report.summary.errors) return;
  const ir = loadIR('out/model.ir.json'), stale = markProblem(parseIR(JSON.stringify(model.ir), 'текущая модель'));
  if (stale) throw new InputError({ code: 'explore.snapshot', source: 'explore', severity: 'error', message: `${stale}; выполните specscript gen` });
  const url = process.env.SPEC_PG_URL || execFileSync(join(process.env.SPEC_TOOLS!, 'scripts/pg.sh'), { encoding: 'utf8' }).trim();
  // исходы подряд: пусто — выполнена, код — отказ; нарушенная гарантия или ошибка вычисления — состояние не годится
  const simulate = (sc: CommandScenario, steps: { command: string; args: Dict; role: string; as: string; at: string; on: string }[]) => {
    const r = runSequence(ir, sc, undefined, steps.map(s => ({ command: s.command, args: s.args, actor: s.role, as: s.as || undefined, at: s.at, on: s.on || undefined, step: 0 }) as unknown as Move));
    return r.guarantee || r.skipped ? undefined : r.outcome.map(x => (x === 'выполнена' ? '' : x.replace(/^отказ /, '')));
  };
  const { concurrency } = await import('./concurrency.ts');
  return concurrency(report, o, { ir, hash: modelHash(ir), dir, simulate, hooks: hookPaths(ir), url });
}

async function main(report: Report, argv: string[], dir: string) {
  let o;
  try {
    ({ values: o } = parseArgs({ args: argv, options: {
      json: { type: 'boolean' }, scenario: { type: 'string' }, command: { type: 'string' }, seed: { type: 'string' },
      budget: { type: 'string' }, depth: { type: 'string' }, save: { type: 'string' }, replay: { type: 'string' },
      go: { type: 'boolean' }, postgres: { type: 'boolean' }, mutants: { type: 'boolean' }, only: { type: 'string' }, drafts: { type: 'string' },
      property: { type: 'string', multiple: true }, properties: { type: 'boolean' }, 'time-limit': { type: 'string' }, concurrency: { type: 'boolean' }, pair: { type: 'string', multiple: true } } }));
  } catch (e) { throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: (e as Error).message }); }
  if (o.concurrency) return raceMain(report, o, dir);
  if (o.pair) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: '--pair — вместе с --concurrency' });
  if (o.only !== undefined && !o.mutants) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: '--only — вместе с --mutants' });
  if (o.drafts !== undefined && (!o.mutants || existsSync(o.drafts))) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: o.mutants ? `--drafts ${o.drafts}: уже есть — нужен новый каталог` : '--drafts — вместе с --mutants' });
  if (o.mutants && (o.go || o.postgres || o.replay)) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: '--mutants — только модель (мутации Go — specscript mutate --go); повтор находки мутанта — explore --replay без --mutants' });
  if (o.property && (o.go || o.postgres || o.mutants || o.replay)) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: '--property — поиск по модели: без --go, --postgres, --mutants и --replay' });
  if (o.properties && (o.property || o.go || o.postgres || o.mutants || o.replay)) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: `--properties — согласованные свойства из ${PROPERTIES}: без --property, --go, --postgres, --mutants и --replay` });
  if (o.replay && (o.scenario || o.command || o.seed || o.budget || o.depth)) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: '--replay задаёт сценарий, последовательность и seed' });
  const opt: Options = { seed: integer(o.seed ?? '1', 0xffffffff, '--seed'), budget: integer(o.budget ?? '60', 10000, '--budget'),
    depth: Math.max(1, integer(o.depth ?? '3', 5, '--depth')), command: o.command, scenario: o.scenario, go: !!(o.go || o.postgres) };
  if (o['time-limit'] !== undefined) {
    if (o.mutants || o.replay) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: '--time-limit — для поиска по модели: без --mutants и --replay' });
    opt.seconds = integer(o['time-limit'], 86400, '--time-limit');   // 0 — без предела
  }
  const model = await compileModel(report, undefined, 'out/model.ir.json');
  if (!model || report.summary.errors) return;
  const ir = loadIR('out/model.ir.json');
  const hash = modelHash(ir);
  if (o.property) opt.properties = propertyCheck(ir, o.property);
  const agreed = o.properties ? loadProperties(ir) : undefined;
  if (o.properties && !agreed) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: `--properties: нет файла ${PROPERTIES}` });
  if (agreed) opt.properties = agreed.check;
  const nameOf = (id: string) => { const a = agreed?.agreed[agreed.check.properties.findIndex(p => p.id === id)]; return a && `${a.id} — ${a.title}`; };
  // Go — полной генерацией из этой же модели (как parity): иначе сверка шла бы с кодом прошлой модели
  if (opt.go) {
    const stale = markProblem(parseIR(JSON.stringify(model.ir), 'текущая модель'));
    if (stale) throw new InputError({ code: 'explore.snapshot', source: 'explore', severity: 'error', message: `${stale}; выполните specscript gen` });
    if (o.postgres && loadProfile().storage?.kind !== 'postgres') throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: '--postgres требует storage.kind: postgres' });
  }
  const backends: [string, string][] = opt.go ? [['memory', '']] : [];
  if (o.postgres) {
    const url = process.env.SPEC_PG_URL || execFileSync(join(process.env.SPEC_TOOLS!, 'scripts/pg.sh'), { encoding: 'utf8' }).trim();
    if (!url) throw new Error('нет адреса тестовой базы');
    backends.push(['postgres', url]);
  }
  const probeOf = async (fixtures: Fixture[]): Promise<Probe> => (await import('./parity-go.ts')).compileProbe(dir, [], [], [], fixtures);
  let tz = 'UTC';
  try { tz = (loadProfile() as any).project?.timezone ?? 'UTC'; } catch { /* пояс по умолчанию */ }

  if (o.replay) {
    let rp: any;
    try { rp = parseJsonExact(readFileSync(o.replay, 'utf8')); } catch (e) { return replayError(`файл повтора ${o.replay}: ${(e as Error).message}`); }
    if (rp?.version !== 4 || rp.kind !== 'explore' || typeof rp.scenario !== 'string' || !Array.isArray(rp.sequence) || !rp.sequence.length || !rp.guarantee?.id)
      return replayError('неверный файл повтора explore');
    if (rp.model !== hash) return replayError('модель изменилась после сохранения находки: повтор — на модели, где она найдена (сравните находку заново: explore --scenario)');
    const isFlow = Array.isArray(rp.raw?.steps);
    if (!(isFlow ? Number.isSafeInteger(rp.flowStep) : rp.raw?.when) || rp.raw.id !== rp.scenario) return replayError('нет исходного сценария в файле повтора');
    const path = join(dir, 'replay.scenarios.yaml');
    writeFileSync(path, JSON.stringify({ title: 'Повтор', sections: { replay: { title: 'Повтор' } }, scenarios: [{ ...rp.raw, section: 'replay' }] }));
    const [file] = loadScenarioSet(report, [path], ir);
    if (report.summary.errors || !file) return;
    const problem = resolveScenarioIds(ir, file).get(rp.scenario)?.errors[0];
    if (problem) return replayError(`${rp.scenario}: ${problem}`);
    // сценарий с шагами: действие — его изменённый шаг; шаги до него — в последовательности
    const flow = file.flows?.[0], st = flow?.steps[rp.flowStep - 1];
    if (isFlow && !st?.when) return replayError('нет исходного шага в файле повтора');
    const sc = (isFlow ? { id: flow!.id, section: flow!.section, title: flow!.title, given: flow!.given, rules: flow!.rules, when: st!.when, then: st!.then }
      : file.scenarios[0]) as CommandScenario;
    const r = runSequence(ir, sc, undefined, rp.sequence, rp.guarantee.kind === 'property' ? propertyCheck(ir, [String(rp.guarantee.id)]) : undefined);
    const f: Finding = { scenario: rp.scenario, command: rp.command, guarantee: rp.guarantee, step: rp.step, changed: rp.changed ?? [], sequence: rp.sequence,
      outcome: r.outcome, also: 0, draft: rp.draft ?? '', ...(r.data ? { data: r.data } : {}), ...(isFlow ? { flowStep: rp.flowStep } : {}) };
    if (rp.guarantee.kind === 'mutant') {
      // находка мутанта: та же мутация модели (по id), та же последовательность — модель и мутант снова расходятся
      const { modelMutations } = await import('./mutate.ts');
      // повтор 1.24 и раньше — с номером: модель та же, поэтому перевод точный
      const mm = modelMutations(ir).find(x => x.id === addressId(ir, String(rp.guarantee.id)));
      if (!mm) return replayError(`в модели нет мутации ${rp.guarantee.id}`);
      const mut = structuredClone(ir);
      mm.apply(mut);
      const d = mutantDiff(ir, { id: mm.id, description: mm.description, ir: mut }, sc, undefined, rp.sequence, r);
      if (d) {
        Object.assign(f, { mutant: d.mutant, differ: d.text, step: d.step });
        const message = findingText(ir, f, tz);
        report.add({ code: 'explore.finding', source: 'explore', severity: 'error', scenario: f.scenario, command: f.command, message }, `✖ ${message}`);
        return { replay: true, seed: rp.seed, model: hash, tried: 1, findings: [f], skipped: [] };
      }
      report.log(`Находка не воспроизводится: ${rp.guarantee.text}`);
      return { replay: true, seed: rp.seed, model: hash, tried: 1, findings: [], skipped: [], reproduced: false };
    }
    if (rp.guarantee.kind === 'go') {
      // находка Go: тот же стенд; последовательность — та же, различие — на том же поле
      const backend = String(rp.backend ?? 'memory');
      // --postgres включает и память: находка памяти повторяется с любым из флагов
      if (backend === 'postgres' ? !o.postgres : !opt.go) return replayError(`для этого повтора нужен ${backend === 'postgres' ? '--postgres' : '--go'}`);
      const target = String(rp.target ?? '');
      const found = { findings: [] as Finding[], seen: new Map<string, Finding>(), skipped: [] as { scenario: string; reason: string }[] };
      if (!r.guarantee && !r.skipped && r.steps) {
        const probe = await probeOf([{ sc, raw: rp.raw }]);
        compareGo(ir, [{ sc, raw: rp.raw, sequence: rp.sequence, changed: rp.changed ?? [], steps: r.steps, target: target || undefined, draftAt: 0,
          ...(isFlow ? { flowStep: rp.flowStep } : {}) }],
          probe, () => 0, backends.filter(([b]) => b === backend), found);
      }
      const same = found.findings.find(x => x.guarantee.id === rp.guarantee.id);
      if (same) {
        const message = findingText(ir, same, tz);
        report.add({ code: 'explore.finding', source: 'explore', severity: 'error', scenario: same.scenario, command: same.command, message }, `✖ ${message}`);
        return { replay: true, seed: rp.seed, model: hash, tried: 1, findings: [same], skipped: found.skipped };
      }
      report.log(`Находка не воспроизводится: ${rp.guarantee.text}`);
      return { replay: true, seed: rp.seed, model: hash, tried: 1, findings: [], skipped: found.skipped, reproduced: false };
    }
    if (r.guarantee && r.guarantee.id === rp.guarantee.id && r.guarantee.kind === rp.guarantee.kind) {
      const message = findingText(ir, f, tz);
      report.add({ code: 'explore.finding', source: 'explore', severity: 'error', scenario: f.scenario, command: f.command, message }, `✖ ${message}`);
      return { replay: true, seed: rp.seed, model: hash, tried: 1, findings: [f], skipped: [] };
    }
    report.log(`Находка не воспроизводится: ${rp.guarantee.text}; модель: ${r.skipped ?? r.outcome.join(' → ')}`);
    return { replay: true, seed: rp.seed, model: hash, tried: 1, findings: [], skipped: [], reproduced: false };
  }

  hold(ir);
  const files = loadScenarioSet(report, [], ir);
  if (report.summary.errors) return;
  if (opt.command && !ownerOf(ir, opt.command.split('.')[1] ?? '')) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: `нет команды ${opt.command}` });
  // у поиска по свойствам — объём до начала и ход (в stderr): видно, завершится ли он
  if (opt.properties) {
    const start = performance.now(), s = (ms: number) => `${Math.round(ms / 1000)} с`;
    let told = start;
    opt.progress = (done, all, tried) => {
      const now = performance.now();
      if (!done) report.log(`Поиск: действий сценариев ${all}, на каждое — до ${opt.budget} вариаций и до ${opt.budget} цепочек через связанные записи, всего примерно до ${all * 2 * opt.budget}${opt.seconds ? `; предел времени ${opt.seconds} с` : ''}`);
      else if (now - told >= 15_000 && done < all) {
        told = now;
        process.stderr.write(`… действий ${done} из ${all}, последовательностей ${tried}, прошло ${s(now - start)}, осталось примерно ${s((now - start) / done * (all - done))}\n`);
      }
    };
  }
  let mutants: MutantResult[] | undefined, set: { id: string; kills: string[] }[] = [], filled = new Map<string, string>();
  const r = o.mutants ? await exploreMutants(report, ir, files, opt, o.only, tz).then(x => ((mutants = x.mutants), (set = x.set), (filled = x.files), x)) : explore(ir, files, opt, tz);
  if (opt.scenario !== undefined && !r.scenarios && !r.skipped.length && !o.mutants
    && !(opt.properties && files.some(f => [...f.scenarios, ...f.flows ?? []].some(s => s.id === opt.scenario)))) throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: `нет сценария команды ${opt.scenario}` });
  // согласованные свойства — только их находки: остальные гарантии ищет обычный explore, часть его находок уже принята
  if (agreed) {
    const other = r.findings.filter(f => f.guarantee.kind !== 'property').length;
    r.findings = r.findings.filter(f => f.guarantee.kind === 'property');
    if (other) report.log(`Находки других гарантий (${other}) здесь не показаны: specscript explore`);
  }
  let compared = 0;
  if (opt.go && r.pending.length) {
    // фикстура — на объект сценария: вариант связанных записей (D6) — тот же id, свой given
    const fixtures: Fixture[] = [], index = new Map<CommandScenario, number>();
    for (const p of r.pending) if (!index.has(p.sc)) index.set(p.sc, fixtures.push({ sc: p.sc, raw: p.raw, point: p.point }) - 1);
    const probe = await probeOf(fixtures);
    compared = compareGo(ir, r.pending, probe, sc => index.get(sc)!, backends, r);
  }
  for (const f of r.findings) {
    const eq = mutants?.find(m => m.id === f.guarantee.id)?.equivalent;
    const agreedName = nameOf(f.guarantee.id);
    const message = (agreedName ? `${agreedName}\n  ` : '') + r.text(f) + (f.problem ? `\n  черновик не подтверждён: ${f.problem}` : '') + (eq ? `\n  в mutations.yaml мутация отмечена эквивалентной («${eq}»): этот вход показывает обратное` : '');
    report.add({ code: 'explore.finding', source: 'explore', severity: 'error', scenario: f.scenario, command: f.command, message }, `✖ ${message}\n${f.draft.replace(/^/gm, '    ')}`);
  }
  const saved = r.findings.find(f => !f.read);   // черновик запроса — уже готовый файл: повтор — mutate --only
  if (o.save && saved) {
    const f = saved;
    const file = files.find(x => x.scenarios.some(s => s.id === f.scenario) || (x.flows ?? []).some(s => s.id === f.scenario))!;
    const i = file.scenarios.findIndex(s => s.id === f.scenario), k = (file.flows ?? []).findIndex(s => s.id === f.scenario);
    const target = r.pending.find(p => p.sc.id === f.scenario)?.target;
    writeFileSync(o.save, JSON.stringify({ version: 4, kind: 'explore', model: hash, irVersion: ir.irVersion, seed: opt.seed,
      raw: f.flowStep ? file.rawFlows?.[k] : f.given ? { ...(file.rawScenarios?.[i] as Dict), given: f.given } : file.rawScenarios?.[i], ...(target ? { target } : {}), ...f }, null, 2) + '\n', { flag: 'wx' });
    report.log(`Повтор: specscript explore --replay ${o.save}`);
  }
  for (const s of r.skipped) report.log(`Пропуск ${s.scenario}: ${s.reason}`);
  if (mutants) {
    for (const m of mutants) if (m.status === 'not-distinguished')
      report.log(`Не отличена на ${m.tried} входах: ${m.id} — ${m.description}${m.equivalent ? ` (в mutations.yaml — эквивалентная: ${m.equivalent})` : m.reason ? `; ${m.reason}` : '; кандидат в equivalent — причину пишет человек'}`);
    else if (m.status !== 'distinguished') report.log(`Не искали: ${m.id} — ${m.reason}`);
    const n = (s: string) => mutants!.filter(m => m.status === s).length;
    report.log(`Мутаций: ${mutants.length}; отличено: ${n('distinguished')}; не отличено: ${n('not-distinguished')}; последовательностей: ${r.tried}; seed ${opt.seed}`);
    if (set.length) report.log(`Черновиков, которые обнаружат их вместе: ${set.length} из ${filled.size} — ${set.map(x => `${x.id} (${x.kills.length})`).join(', ')}`);
    if (o.drafts && set.length) {
      mkdirSync(o.drafts, { recursive: true });
      for (const [i, x] of set.entries()) writeFileSync(join(o.drafts, `${String(i + 1).padStart(2, '0')}-${x.id.replace(/[^\p{L}\p{N}]+/gu, '-')}.scenarios.yaml`), filled.get(x.id)!);
      report.log(`Черновики: ${o.drafts} — then записан по ответу модели, решение за человеком`);
    }
    return { seed: opt.seed, budget: opt.budget, depth: opt.depth, model: hash, scenarios: r.scenarios, tried: r.tried, findings: r.findings, skipped: r.skipped, mutants, set };
  }
  const properties: PropertyResult[] | undefined = opt.properties?.results;
  for (const p of properties ?? []) {
    const agreedName = nameOf(p.property);
    report.log(`Свойство ${agreedName ? `${agreedName}\n  ` : ''}${p.property}: проверок ${p.checked}${p.unverified ? `; не проверено ${p.unverified}: ${p.reasons.join('; ')}` : ''}`);
    report.log(`  исходные данные: проверок ${p.initial.checked}${p.initial.unverified ? `; не проверено ${p.initial.unverified}: ${p.initial.reasons.join('; ')}` : ''}`);
    // согласованное: ни разу не проверено или спорит с данными сценариев — ошибка, а не замечание (на части сценариев
    // отсутствие проверок ни о чём не говорит)
    const fault = (code: 'properties.unchecked' | 'properties.given', text: string) => {
      const message = `${agreedName}: ${text}`;
      report.add({ code, source: 'explore', severity: 'error', message }, `✖ ${message}`);
    };
    if (agreedName) {
      if (!p.checked && opt.command === undefined && opt.scenario === undefined && !r.unsearched.length) fault('properties.unchecked', 'ни одной проверки — нужен сценарий с такими записями и связями');
      if (p.given.length) fault('properties.given', `не выполняется уже в исходных данных: ${p.given.join(', ')} — неверны given или само свойство`);
      continue;
    }
    if (!p.checked) report.log('  ни одной проверки: в сценариях нет таких записей или их связей');
    if (p.given.length) report.log(`  не выполняется уже в исходных данных: ${p.given.join(', ')} — проверьте given или само свойство`);
  }
  if (properties) report.log(`Предел поиска: цепочки до ${opt.depth} ${opt.depth === 1 ? 'шага' : 'шагов'}, на сценарий — до ${opt.budget} вариаций и до ${opt.budget} цепочек через связанные записи${r.truncated.length ? ` (предел достигнут у ${r.truncated.length} сценариев: увеличьте --budget)` : ''}. «Находок нет» — только в этих пределах`);
  if (r.unsearched.length) {
    const byCommand = new Map<string, number>();
    for (const u of r.unsearched) byCommand.set(u.command, (byCommand.get(u.command) ?? 0) + 1);
    const top = [...byCommand].sort((a, b) => b[1] - a[1]);
    const message = `предел времени ${opt.seconds} с достигнут: поиск не завершён у действий сценариев — ${r.unsearched.length} из ${r.actions} (${top.slice(0, 5).map(([c, n]) => `${c} ${n}`).join(', ')}${top.length > 5 ? ` и ещё команд: ${top.length - 5}` : ''})`;
    report.add({ code: 'explore.limit', source: 'explore', severity: 'warning', message }, `! ${message}`);
    if (process.env.SPEC_VERIFY_GAPS) appendFileSync(process.env.SPEC_VERIFY_GAPS, `${opt.properties ? 'согласованные свойства' : 'explore'}: ${message}\n`);
  }
  // долгий поиск — на какие команды ушло время: по этому списку сужают commands
  const total = r.spent.reduce((n, x) => n + x.seconds, 0);
  if (r.unsearched.length || (properties && total >= 15)) {
    const share = (x: Spent) => `${x.command} — ${Math.round(x.seconds)} с (${Math.round(x.seconds / total * 100)} %), действий ${x.actions}, последовательностей ${x.sequences}`;
    report.log(['Время поиска по командам:', ...r.spent.slice(0, 10).map(x => `  ${share(x)}`), ...(r.spent.length > 10 ? [`  и ещё команд: ${r.spent.length - 10}`] : [])].join('\n'));
  }
  report.log(`Сценариев команд: ${r.scenarios}; последовательностей: ${r.tried}${opt.go ? `; сверено с Go: ${compared} (${backends.map(([b]) => BACKEND(b)).join(', ')})` : ''}; seed ${opt.seed}; находок: ${r.findings.length}`);
  return { seed: opt.seed, budget: opt.budget, depth: opt.depth, model: hash, scenarios: r.scenarios, tried: r.tried,
    ...(opt.go ? { backends: backends.map(([b]) => b), compared } : {}), ...(properties ? { properties, truncated: r.truncated } : {}), ...(properties || opt.seconds ? { actions: r.actions } : {}), ...(opt.seconds ? { limit: { seconds: opt.seconds, unsearched: r.unsearched, spent: r.spent.map(x => ({ ...x, seconds: Math.round(x.seconds * 1000) / 1000 })) } } : {}), findings: r.findings, skipped: r.skipped };
}

if (import.meta.main) {
  const argv = process.argv.slice(3);   // первый — снимок IR (out/model.ir.json): его читает генератор пробы Go
  const report = reportFor('explore', argv.includes('--json'));
  const dir = mkdtempSync(join(tmpdir(), 'specscript-explore-'));
  try { report.finish({ result: await main(report, argv, dir) }); }
  catch (e) { report.error(e, e instanceof InputError ? e.diagnostic.source : 'explore', 'explore.execution'); report.finish(); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}
