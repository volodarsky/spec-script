// Проверяем служебные ключи до нормализации: иначе опечатка в ожидании может исчезнуть
// и из симулятора, и из Go-теста. Поля конкретных агрегатов проверяет check по IR.
import { LineCounter, isNode, parseDocument, visit } from 'yaml';
import type { Dict, IR } from './lib.ts';
import { InputError } from './diagnostics.ts';
import { irHasBig, inInt64, outOfInt64 } from './bigint.ts';
import type { SourcePoint } from './command-ir.ts';
import { expandScenarios } from './scenario-examples.ts';
import { scenarioNames } from './scenario-names.ts';
import { momentProblem, MOMENT_EXAMPLE } from './moment.ts';

const object = (v: unknown): v is Dict => v !== null && typeof v === 'object' && !Array.isArray(v);
const identifier = (v: unknown) => typeof v === 'string' || (typeof v === 'number' && Number.isSafeInteger(v));
const domainKey = (name: string) => /^[A-Z]/.test(name);
type Fail = (key: string, message: string) => never;

function keys(obj: Dict, allowed: string[], fail: Fail, domain = false) {
  for (const k of Object.keys(obj))
    if (!allowed.includes(k) && !(domain && domainKey(k))) fail(k, `неизвестный ключ «${k}»`);
}

function states(obj: Dict, fail: Fail, allowEmpty = false) {
  for (const [k, v] of Object.entries(obj)) {
    if (!domainKey(k)) continue;
    if (v !== null && !object(v) && !(Array.isArray(v) && (allowEmpty || v.length) && v.every(object)))
      fail(k, allowEmpty ? 'объект или список объектов' : 'объект или непустой список объектов');
  }
}

// then.unchanged (1.13, F02): что осталось как до действия — { Вид: [поля] | all | { id: [поля] | all }, others: true }.
// Вид, поля и id проверяет check по модели и данным перед действием.
const UNCHANGED_FORM = '{ Вид: [поля] | all | { id: [поля] | all }, others: true }';
function unchangedForm(u: unknown, fail: Fail) {
  if (!object(u) || !Object.keys(u).length) fail('unchanged', `нужен объект ${UNCHANGED_FORM}`);
  const fields = (x: unknown, f: Fail) => {
    if (x === 'all') return;
    if (!Array.isArray(x) || !x.length || !x.every(v => typeof v === 'string' && v)) f('', 'all или непустой список полей');
    const twice = (x as string[]).find((v, i) => (x as string[]).indexOf(v) !== i);
    if (twice) f('', `поле «${twice}» указано дважды`);
  };
  for (const [k, v] of Object.entries(u as Dict)) {
    const f: Fail = (kk, m) => fail(`unchanged.${k}${kk ? `.${kk}` : ''}`, m);
    if (k === 'others') { if (v !== true) f('', 'others: true — все записи, которых нет в then'); continue; }
    if (!domainKey(k)) f('', `неизвестный ключ «${k}»: вид записи (с большой буквы) или others`);
    if (object(v)) {
      if (!Object.keys(v).length) f('', 'нужны id записей: { id: all | [поля] }');
      for (const [id, x] of Object.entries(v)) fields(x, (kk, m) => f(id + (kk ? `.${kk}` : ''), m));
    } else fields(v, f);
  }
}

function expectations(then: Dict, op: string, input: Dict, fail: Fail) {
  // гарантии — только у команды: запрос и чтение ничего не пишут
  if (op !== 'when') for (const k of ['unchanged', 'eventsInOrder'])
    if (k in then) fail(k, `${k} — только у команды: запрос и чтение ничего не пишут`);
  if ('error' in then) {
    if (typeof then.error !== 'string' || !then.error) fail('error', 'нужно имя ошибки');
    for (const k of Object.keys(then)) if (k !== 'error' && k !== 'unchanged') fail(k, `then.error несовместим с «${k}»`);
    if ('unchanged' in then) unchangedForm(then.unchanged, fail);
    return;
  }
  if (op === 'query') {
    keys(then, ['ids', 'items', 'rows', 'result', 'count', 'more'], fail);
    const results = ['ids', 'items', 'rows', 'result', 'count'].filter(k => k in then);
    if (results.length !== 1) fail(results[1] ?? '', 'укажите ровно одно из ids, items, rows, result, count или error');
    if ('more' in then && (!('ids' in then) || typeof then.more !== 'boolean')) fail('more', 'true или false, только вместе с ids');
    if ('count' in then && (!Number.isSafeInteger(then.count) || then.count < 0)) fail('count', 'нужно целое число от нуля');
    if ('ids' in then && !(Array.isArray(then.ids) && then.ids.every(identifier))) fail('ids', 'нужен список id');
    if ('result' in then && !object(then.result)) fail('result', 'нужен объект с полями результата');
    for (const k of ['items', 'rows'])
      if (k in then && !(Array.isArray(then[k]) && then[k].every(object))) fail(k, 'нужен список объектов');
    return;
  }
  if (op === 'read') {
    const name = Object.keys(input).find(domainKey)!;
    keys(then, [name], fail);
    if (!object(then[name])) fail('', `ожидались поля ${name} или error`);
    return;
  }
  keys(then, ['created', 'deleted', 'events', 'notified', 'withdrawn', 'unchanged', 'eventsInOrder'], fail, true);
  if ('deleted' in then) {
    if (!object(then.deleted) || !Object.keys(then.deleted).length) fail('deleted', 'удалённые записи — { Вид: id } или { Вид: [id, id] }');
    for (const [k, v] of Object.entries(then.deleted as Dict)) {
      if (!domainKey(k)) fail(`deleted.${k}`, `неизвестный ключ «${k}»: вид записи (с большой буквы)`);
      const ids = Array.isArray(v) ? v : [v];
      if (!ids.length || !ids.every(identifier)) fail(`deleted.${k}`, 'id или непустой список id');
      if (new Set(ids.map(String)).size !== ids.length) fail(`deleted.${k}`, 'id повторяется');
    }
  }
  if ('unchanged' in then) unchangedForm(then.unchanged, fail);
  if ('eventsInOrder' in then) {
    if (then.eventsInOrder !== true) fail('eventsInOrder', 'eventsInOrder: true — события в порядке записи в events');
    if (!Array.isArray(then.events) || then.events.length < 2) fail('eventsInOrder', 'порядок — у двух и больше событий в events');
  }
  states(then, fail);
  if ('created' in then) {
    if (!object(then.created)) fail('created', 'нужен объект с агрегатами');
    const createdFail: Fail = (k, msg) => fail(`created.${k}`, msg);
    keys(then.created, [], createdFail, true);
    states(then.created, createdFail);
  }
  if ('events' in then) {
    if (!Array.isArray(then.events)) fail('events', 'нужен список событий');
    for (const e of then.events) {
      if (typeof e === 'string' && e) continue;
      if (!object(e) || Object.keys(e).length !== 1 || !object(Object.values(e)[0]))
        fail('events', 'событие — имя или { Имя: { поля } }');
    }
  }
  if ('withdrawn' in then && !(Array.isArray(then.withdrawn) && then.withdrawn.every(identifier)))
    fail('withdrawn', 'нужен список ключей');
  if ('notified' in then && !(Array.isArray(then.notified) && then.notified.every((n: unknown) => object(n) && typeof n.to === 'string' && typeof n.text === 'string')))
    fail('notified', 'нужен список уведомлений [{ to: id, text: "…", link?, key? }]');
}

const options = {
  when: ['by', 'as', 'on', 'at'],
  query: ['by', 'as', 'at', 'limit', 'after', 'sort', 'count'],
  read: ['by', 'as', 'at'],
};

function givenData(data: Dict, rules: boolean, fail: Fail) {
  keys(data, rules ? ['rules'] : [], fail, true);
  if ('rules' in data && !object(data.rules)) fail('rules', 'нужен объект { имя: true | false } или { имя: { поля расчёта } }');
  for (const [rule, v] of Object.entries(data.rules ?? {}))
    if (typeof v !== 'boolean' && !object(v)) fail(`rules.${rule}`, 'true или false (расчёт — { поле: значение })');
  states(data, fail, true);
}

function validate(doc: Dict, location: (path: (string | number)[]) => SourcePoint, register = scenarioNames(), points?: SourcePoint[], moments?: MomentIssue[]) {
  // label — как назвать сценарий в тексте; scenario — его id в отчёте, только если это строка
  const at = (prefix: (string | number)[], label = '', scenario?: string): Fail => (k, msg) => {
    const path = [...prefix, ...(k ? k.split('.') : [])];
    const field = path.slice(label ? 2 : 0).join('.');
    const loc = location(path);
    throw new InputError({ source: 'scenario', code: 'scenario.structure', severity: 'error', message: msg,
      location: loc, scenario, field: field || undefined },
      `${loc.file}:${loc.line}: ${label ? `${label}: ` : ''}${field ? `${field} — ` : ''}${msg}`);
  };
  const bad = at([]);
  if (!object(doc)) bad('', 'файл сценариев — объект: title, sections, scenarios');
  keys(doc, ['title', 'intro', 'sections', 'fixtures', 'scenarios'], bad);
  doc.scenarios ??= [];
  if (!Array.isArray(doc.scenarios)) bad('scenarios', 'нужен список сценариев (- id: …)');
  if (doc.sections != null && !object(doc.sections)) bad('sections', 'нужен объект { <ключ>: { title, text? } }');
  for (const [name, s] of Object.entries(doc.sections ?? {})) {
    if (!object(s)) bad(`sections.${name}`, 'нужно описание раздела');
    else keys(s, ['title', 'text'], at(['sections', name]));
  }
  if ('fixtures' in doc && !object(doc.fixtures)) bad('fixtures', 'нужен объект с именованными наборами данных');
  for (const [name, data] of Object.entries(doc.fixtures ?? {})) {
    const fail = at(['fixtures', name]);
    if (!name.trim() || !object(data) || !Object.keys(data).length) fail('', 'нужны имя и непустой набор данных given');
    else givenData(data, true, fail);
  }
  for (const [i, s] of doc.scenarios.entries()) {
    const real = typeof s?.id === 'string' && s.id ? s.id : undefined;
    const id = real ?? `сценарий №${i + 1}`;
    const where = (block?: string) => at(['scenarios', i, ...(block ? [block] : [])], id, real);
    const fail = where();
    if (!object(s)) fail('', 'ожидался объект (id, title, given, when | query | read, then)');
    if (s.id === undefined || s.id === null || s.id === '') fail('id', 'нет id');
    if (!real) fail('id', `id — непустая строка, а не ${JSON.stringify(s.id)}`);
    const point = location(['scenarios', i, 'id']);
    register(s.id, point);
    points?.push(point);
    keys(s, ['id', 'section', 'title', 'why', 'given', 'when', 'query', 'read', 'then', 'steps'], fail);
    // правило да/нет проверяет только команда; ответ расчёта ({ поле: значение }) нужен и запросу
    const givenOk = (commands: boolean, queries: boolean) => {
      if (s.given == null) return;
      if (!object(s.given)) fail('given', 'ожидался объект');
      const answers = queries && object(s.given.rules) && Object.values(s.given.rules).every(object);
      givenData(s.given, commands || answers, where('given'));
    };
    if ('steps' in s) {
      // многошаговый (F01): шаги вместо одного действия; время шага не раньше прошлого
      for (const k of [...Object.keys(options), 'then']) if (k in s) fail(k, `«${k}» — у шага: при steps действие и ожидание задаются в каждом шаге`);
      if (!Array.isArray(s.steps) || s.steps.length < 2) fail('steps', 'нужен список хотя бы из двух шагов (один шаг — обычная запись when | query | read и then)');
      let last: { at: string; ms: number; n: number } | undefined;
      const stepOps = s.steps.map((step: Dict, n: number) => {
        if (!object(step)) at(['scenarios', i, 'steps', n], id, real)('', 'шаг — объект: when | query | read, then, title?');
        return (Object.keys(options) as string[]).find(k => k in step);
      });
      givenOk(stepOps.includes('when'), stepOps.includes('query'));
      for (const [n, step] of s.steps.entries()) {
        const stepAt = (block?: string) => at(['scenarios', i, 'steps', n, ...(block ? [block] : [])], id, real);
        if (!object(step)) stepAt()('', 'шаг — объект: when | query | read, then, title?');
        keys(step, ['title', ...Object.keys(options), 'then'], stepAt());
        if ('title' in step && (typeof step.title !== 'string' || !step.title)) stepAt()('title', 'нужна строка');
        const op = action(step, stepAt, `шаг ${n + 1}: `);
        expect(step, op, stepAt);
        const t = step[op].at;
        if (typeof t === 'string' && !momentProblem(t)) {
          const ms = Date.parse(t);
          if (last && ms < last.ms) stepAt(op)('at', `«${t}» раньше времени шага ${last.n + 1} («${last.at}»): время сценария не идёт назад`);
          last = { at: t, ms, n };
        }
      }
    } else {
      // одиночный: действие, given, ожидание — порядок проверок как до steps
      const op = action(s, where, '');
      givenOk(op === 'when', op === 'query');
      expect(s, op, where);
    }
  }

  function expect(s: Dict, op: keyof typeof options, where: (block?: string) => Fail) {
    if (!object(s.then)) where()('then', 'ожидался объект с результатом');
    expectations(s.then, op, s[op], where('then'));
  }

  // действие и ожидание — у одиночного сценария (s) или у шага; where — путь блока; what — «шаг N: » для сообщений
  function action(s: Dict, where: (block?: string) => Fail, what: string): keyof typeof options {
    const fail = where();
    const ops = (Object.keys(options) as (keyof typeof options)[]).filter(k => k in s);
    if (ops.length !== 1) fail('', `${what}нужно одно из when (команда), query (представление), read (чтение по id)`);
    const op = ops[0], input = s[op];
    if (!object(input)) fail(op, 'ожидался объект');
    keys(input, options[op], where(op), true);
    const names = Object.keys(input).filter(domainKey);
    if (names.length !== 1) fail(op, 'укажите ровно одну команду, представление или агрегат');
    const value = input[names[0]];
    if (op === 'read' ? !identifier(value) : value !== null && !object(value))
      fail(`${op}.${names[0]}`, op === 'read' ? 'нужен id' : 'параметры — объект');
    if (typeof input.by !== 'string' || !input.by) fail(`${op}.by`, 'нужна роль');
    if ('at' in input) {
      // один разбор момента для симулятора и часов Go (R53): иначе «2026-03-05» в JS — полночь UTC, в Go — нулевое время.
      // Не строка — ошибка всегда (как с 1.8.0). Строка не момент RFC 3339 — уровень по модели (lib.ts: loadScenarios):
      // часы не читает операция сценария — at ни на что не влияет, предупреждение; читает — ошибка (решение R53: по операции)
      if (typeof input.at !== 'string') fail(`${op}.at`, `«${JSON.stringify(input.at)}» — нужна строка; нужен момент с поясом, например ${MOMENT_EXAMPLE}`);
      const problem = momentProblem(input.at);
      if (problem) try { fail(`${op}.at`, `«${input.at}» — ${problem}; нужен момент с поясом, например ${MOMENT_EXAMPLE}`); }
        catch (e) { if (!moments || !(e instanceof InputError)) throw e; moments.push(Object.assign(e, { op, operation: names[0] })); }
    }
    for (const k of ['as', 'on', 'after']) if (k in input && !identifier(input[k])) fail(`${op}.${k}`, 'нужен id');
    if ('count' in input && typeof input.count !== 'boolean') fail('query.count', 'true или false');
    if ('sort' in input && typeof input.sort !== 'string') fail('query.sort', 'нужна строка');
    if ('limit' in input && (!Number.isSafeInteger(input.limit) || input.limit < 1)) fail('query.limit', 'целое больше 0');
    return op;
  }
}

// Дробные числа без кавычек сохраняем строками для @scale: 60.00 и 60 — разные записи.
// moments — куда сложить моменты сценария не в форме RFC 3339 (строки); без него такой момент — ошибка
export type MomentIssue = InputError & { op?: 'when' | 'query' | 'read'; operation?: string };
type ScenarioOptions = {
  points?: SourcePoint[];
  register?: ReturnType<typeof scenarioNames>;
  moments?: MomentIssue[];
  ir?: IR;
};
export function scenarioDocument(text: string, file?: string, { points, register, moments, ir }: ScenarioOptions = {}) {
  const lines = new LineCounter();
  const d = parseDocument(text, { lineCounter: lines });
  const pos = (offset: number) => {
    const { line, col } = lines.linePos(offset);
    return { file: file ?? 'YAML', line, column: col };
  };
  if (d.errors.length) {
    const e = d.errors[0];
    throw new InputError({ source: 'scenario', code: 'scenario.yaml', severity: 'error', location: pos(e.pos[0]), message: e.message },
      `${file ? `${file}: ` : ''}${e.message}`);
  }
  let allowBig: boolean | undefined;
  visit(d, { Scalar(_key, node) {
    if (node.type !== 'PLAIN' || typeof node.value !== 'number') return;
    if (/^[+-]?\d+\.\d+$/.test(node.source ?? '')) node.value = node.source;
    else if (!Number.isSafeInteger(node.value)) {
      // модель с @bigint: целое по цифрам записи (тип поля проверит загрузка сценария), вне int64 — ошибка
      const exact = (allowBig ??= irHasBig(ir)) && /^[+-]?\d+$/.test(node.source ?? '') ? BigInt((node.source as string).replace(/^\+/, '')) : undefined;
      if (exact !== undefined && inInt64(exact)) { node.value = exact; return; }
      const location = pos(node.range![0]), message = exact !== undefined ? outOfInt64(node.source as string) : `«${node.source}» — число вне точного диапазона целых сценария`;
      throw new InputError({ source: 'scenario', code: 'scenario.integer', severity: 'error', location, message },
        `${location.file}:${location.line}: ${message}`);
    }
  } });
  if (file) expandScenarios(d, pos);
  const doc = d.toJS();
  const location = (path: (string | number)[]) => {
    for (let i = path.length; i >= 0; i--) {
      const node = d.getIn(path.slice(0, i), true);
      if (isNode(node) && node.range) return pos(node.range[0]);
    }
    return pos(0);
  };
  if (file) validate(doc, location, register, points, moments);
  return { doc, tree: d };
}

export function parseScenarioYaml(text: string, file?: string, points?: SourcePoint[], register?: ReturnType<typeof scenarioNames>): any {
  return scenarioDocument(text, file, { points, register }).doc;
}
