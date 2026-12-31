// Реализация декораторов SpecScript: они только запоминают данные.
// Проверки модели — в $onValidate: компилятор TypeSpec вызывает его после разбора,
// поэтому ошибки видны и в редакторе (LSP), и в tsp compile.

import { createTypeSpecLibrary, paramMessage } from '@typespec/compiler';
import { buildIR } from '../src/ir.js';

export const $lib = createTypeSpecLibrary({
  name: 'specscript',
  diagnostics: {
    model: { severity: 'error', messages: { default: paramMessage`${'msg'}` } },
  },
});

export function $onValidate(program) {
  let problems;
  // сбой самой проверки — ошибкой модели с текстом, а не падением компилятора TypeSpec
  try { problems = buildIR(program).problems; }
  catch (e) { problems = [{ message: `проверка модели: ${e?.message ?? e}`, target: program.getGlobalNamespaceType() }]; }
  for (const p of problems)
    $lib.reportDiagnostic(program, { code: 'model', format: { msg: p.message }, target: p.target });
}

export const key = name => Symbol.for(`specscript.${name}`);

const set = (name, value = true) => (ctx, target) => ctx.program.stateMap(key(name)).set(target, value);

// Повторяемые декораторы TypeSpec вызывает снизу вверх,
// поэтому добавляем в начало — получается порядок, как в исходнике.
const push = (ctx, name, target, value) => {
  const m = ctx.program.stateMap(key(name));
  m.set(target, [value, ...(m.get(target) ?? [])]);
};

const num = n => Number(n?.asNumber?.() ?? n);

// убранный декоратор (retired.tsp): данные — как у замены, и отметка, по которой сборка сообщает о замене
const retired = (ctx, t) => ctx.program.stateMap(key('retired')).set(t, true);

export const $decorators = {
  SpecScript: {
    ownKey: (ctx, t, column, kind) => { retired(ctx, t); ctx.program.stateMap(key('idKey')).set(t, { kind: kind ?? 'text', column }); },
    externalId: (ctx, t) => { retired(ctx, t); ctx.program.stateMap(key('idKey')).set(t, { kind: 'uuid', surrogate: true }); },
    check: (ctx, t, id, expr) => { retired(ctx, t); push(ctx, 'invariant', t, { id, expr, database: true }); },

    aggregate: set('aggregate'),
    status: set('status'),
    event: set('event'),
    message: set('message'),
    notify: (ctx, t, opts) => push(ctx, 'notify', t, opts),
    unnotify: (ctx, t, opts) => push(ctx, 'unnotify', t, opts),
    timer: (ctx, t, opts) => ctx.program.stateMap(key('timer')).set(t, opts ?? true),
    internalCommand: set('internalCommand'),
    httpImpl: (ctx, target, body) => ctx.program.stateMap(key('httpImpl')).set(target, body ?? true),   // body — модель тела запроса
    transactional: set('transactional'),

    initial: (ctx, t, state) => ctx.program.stateMap(key('initial')).set(t, state),
    terminal: (ctx, t, ...states) => ctx.program.stateMap(key('terminal')).set(t, states),
    terminalError: (ctx, t, error) => ctx.program.stateMap(key('terminalError')).set(t, error),
    invariant: (ctx, t, id, expr, options) => push(ctx, 'invariant', t, { id, expr, database: options?.database }),
    derived: (ctx, t, name, expr, label) => push(ctx, 'derived', t, { name, expr, label }),
    trim: (ctx, t) => push(ctx, 'normalize', t, 'trim'),
    lowerAscii: (ctx, t) => push(ctx, 'normalize', t, 'lowerAscii'),
    lower: (ctx, t) => push(ctx, 'normalize', t, 'lower'),
    rule: (ctx, t, name, expr, label) => push(ctx, 'rule', t, { name, expr, label }),
    nonEmpty: (ctx, t, error) => push(ctx, 'paramCheck', t, { kind: 'nonEmpty', error }),
    atMost: (ctx, t, n, error) => push(ctx, 'paramCheck', t, { kind: 'atMost', value: num(n), error }),
    atLeast: (ctx, t, n, error) => push(ctx, 'paramCheck', t, { kind: 'atLeast', value: num(n), error }),
    matches: (ctx, t, pattern, error) => push(ctx, 'paramCheck', t, { kind: 'matches', value: pattern, error }),
    oneOf: (ctx, t, values, error) => push(ctx, 'paramCheck', t, { kind: 'oneOf', value: values, error }),
    file: (ctx, t, opts) => ctx.program.stateMap(key('file')).set(t, opts ?? {}),
    label: (ctx, t, name) => ctx.program.stateMap(key('label')).set(t, name),
    sample: (ctx, t, value) => ctx.program.stateMap(key('sample')).set(t, value),
    sampleFor: (ctx, t, state, value) => push(ctx, 'sampleFor', t, { state, value }),
    unique: (ctx, t, error) => ctx.program.stateMap(key('unique')).set(t, error),
    factory: (ctx, t, opts) => ctx.program.stateMap(key('factory')).set(t, opts ?? {}),
    // refAll — все @ref поля: у поля события их может быть несколько (разные агрегаты с одним id)
    ref: (ctx, t, aggregate, name) => { ctx.program.stateMap(key('ref')).set(t, { aggregate, name }); push(ctx, 'refAll', t, { aggregate, name }); },
    refs: (ctx, t, aggregate, name) => ctx.program.stateMap(key('refs')).set(t, { aggregate, name }),

    commands: (ctx, t, aggregate) => ctx.program.stateMap(key('commands')).set(t, aggregate),
    by: (ctx, t, ...actors) => ctx.program.stateMap(key('by')).set(t, actors),
    from: (ctx, t, ...states) => ctx.program.stateMap(key('from')).set(t, states),
    to: (ctx, t, state) => ctx.program.stateMap(key('to')).set(t, state),
    hold: (ctx, t, ...relations) => ctx.program.stateMap(key('hold')).set(t, relations),
    keepStatus: set('keepStatus'),
    delete: (ctx, t, mode, inUse) => ctx.program.stateMap(key('delete')).set(t, { mode: mode ?? 'soft', inUse }),
    otherwise: (ctx, t, error) => ctx.program.stateMap(key('otherwise')).set(t, error),
    forbidden: (ctx, t, state, error) => push(ctx, 'forbidden', t, { state, error }),
    guard: (ctx, t, expr, error, name) => push(ctx, 'guard', t, { expr, error, name }),
    guardFirst: (ctx, t, expr, error, name) => push(ctx, 'guard', t, { expr, error, name, first: true }),
    effect: (ctx, t, field, expr) => push(ctx, 'effect', t, { field, expr }),
    emits: (ctx, t, ...events) => ctx.program.stateMap(key('emits')).set(t, events),
    eventField: (ctx, t, event, field, expr) => push(ctx, 'eventField', t, { event, field, expr }),
    let: (ctx, t, name, expr, label) => push(ctx, 'let', t, { name, expr, label }),
    ensures: (ctx, t, id, expr) => push(ctx, 'ensures', t, { id, expr }),
    // несколько @creates на команде — складываются по порядку записи (как список creates в ветке)
    creates: (ctx, t, aggregate, state, opts) => push(ctx, 'creates', t, { aggregate, state, opts }),
    branch: (ctx, t, opts) => push(ctx, 'branch', t, opts),

    workCalendar: set('workCalendar'),
    participant: set('participant'),
    editable: set('editable'),
    scale: (ctx, t, n) => ctx.program.stateMap(key('scale')).set(t, num(n)),
    unit: (ctx, t, name) => ctx.program.stateMap(key('unit')).set(t, name),
    bigint: set('bigint'),
    serverSet: set('serverSet'),
    noDelete: set('noDelete'),
    externalRule: set('externalRule'),
    idKey: (ctx, t, kind, options) => ctx.program.stateMap(key('idKey')).set(t, { kind, ...(options ?? {}) }),
    dictionaryValue: (ctx, t, values) => ctx.program.stateMap(key('dictionaryValue')).set(t, values),
    codePattern: (ctx, t, pattern) => ctx.program.stateMap(key('codePattern')).set(t, pattern),
    dictionary: (ctx, t, table, by, fields) => {
      ctx.program.stateMap(key('dictionary')).set(t, { table, by, fields });
      if (t.kind === 'Model') ctx.program.stateMap(key('aggregate')).set(t, true);   // справочник-модель — агрегат
    },
    dictionaryLabels: (ctx, t, labels) => ctx.program.stateMap(key('dictionaryLabels')).set(t, labels),
    number: (ctx, t, template) => ctx.program.stateMap(key('number')).set(t, template),
    uniqueBy: (ctx, t, fields, error, when) => push(ctx, 'uniqueBy', t, { fields, error, when }),
    indexBy: (ctx, t, fields, when) => push(ctx, 'indexBy', t, { fields, when }),
    hasMany: (ctx, t, name, aggregate, field) => push(ctx, 'hasMany', t, { name, aggregate, field }),
    readBy: (ctx, t, ...actors) => ctx.program.stateMap(key('readBy')).set(t, actors),
    readGuard: (ctx, t, expr, name) => push(ctx, 'readGuard', t, { expr, name }),
    noRead: set('noRead'),
    project: (ctx, t, fields) => ctx.program.stateMap(key('project')).set(t, fields),
    views: (ctx, t, aggregate) => ctx.program.stateMap(key('views')).set(t, aggregate),
    filter: (ctx, t, expr) => ctx.program.stateMap(key('filter')).set(t, expr),
    orderBy: (ctx, t, ...fields) => ctx.program.stateMap(key('orderBy')).set(t, fields),
    page: (ctx, t, size, max) => ctx.program.stateMap(key('page')).set(t, { size: size ?? 50, max: max ?? Math.max(500, size ?? 50) }),
    count: (ctx, t) => ctx.program.stateMap(key('count')).set(t, true),
    sortable: (ctx, t, ...fields) => ctx.program.stateMap(key('sortable')).set(t, fields),
    groupBy: (ctx, t, ...keys) => ctx.program.stateMap(key('groupBy')).set(t, keys),
    totals: (ctx, t, totals) => ctx.program.stateMap(key('totals')).set(t, totals),
  },
  'SpecScript.Storage': {
    table: (ctx, t, aggregate, name) => ctx.program.stateMap(key('table')).set(t, { aggregate, name }),
    field: (ctx, t, path) => ctx.program.stateMap(key('field')).set(t, path),
    json: set('json'),
    dbDefault: (ctx, t, sql) => ctx.program.stateMap(key('dbDefault')).set(t, sql),
    index: (ctx, t, ...columns) => push(ctx, 'index', t, columns),
  },
};
