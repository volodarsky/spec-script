// Сборка IR из скомпилированной программы TypeSpec + проверки модели.
// Используется дважды: в $onValidate библиотеки (ошибки в редакторе) и в tsp-to-ir.ts (запись IR).

import { getSourceLocation, isErrorModel, getDoc,                                                                            } from '@typespec/compiler';
import { relative } from 'node:path';
import { getNamespaceFullName } from '@typespec/compiler';
import { IR_VERSION, normalizeCommand,                                                         } from './command-ir.js';
import { RECORD_GENERATION, deleteCommands, erasable, refsTo, refText } from './deletes.js';
import { createCelGo, pascal, withInputs, relsOf, relOrMany, guaranteedHas, notifyRules,                     ruleCall } from './cel-go.js';
import { eventSource, branchEmissions, markEventParams } from './events.js';
import { eachesOf, branchesOf, createsOf, agentParams } from './lib.js';
import { storageIR } from './storage-ir.js';
import { FILE_PARAMS, FILE_TYPES, fileSize } from './files.js';
import { decoratorProblems, entriesOf, itemsOf } from './decorator-rules.js';
import { retiredDecorators } from './retired-decorators.js';
import { DICTIONARY_TEXTS } from './dictionary-texts.js';
import { expandRules, mapExprs,            } from './rules.js';
import { commandDependencies, dependencies, freeIdentifiers, visitCommand } from './dependencies.js';
import { sitesAt, eventFieldType,                 } from './expr-scope.js';
import { KindMismatch, refOf, writeConflict } from './cel-typed.js';
import { oneById } from './sql-filter.js';
import { placeIn, reasonOf, sameFault } from './cel-place.js';

// Тип Go одинаков у обоих диапазонов. В API и событиях поле без @bigint может потерять точность.
const fullInt = (t   )          => t.k === 'ptr' || t.k === 'list' ? fullInt(t.of) : t.k === 'int' && !!t.big;

// встроенные скаляры TypeSpec, которые знает модель: свой скаляр сводится к ним
const BUILTIN_SCALARS = new Set(['string', 'int64', 'int32', 'int16', 'boolean', 'plainDate', 'utcDateTime']);

                                                       


function point(target                  )              {
  const { file, pos } = getSourceLocation(target);
  const { line, character } = file.getLineAndCharacterOfPosition(pos);
  return { file: relative(process.cwd(), file.path).replaceAll('\\', '/'), line: line + 1, column: character + 1 };
}

function commandSource(op           )                {
  const source                = { declaration: point(op.node?.id ?? op), branches: [] };
  // TypeSpec применяет повторяемые декораторы в обратном порядке.
  for (const d of [...op.decorators].reverse()) {
    if (!d.node) continue;
    switch (d.decorator.name) {
      case 'branch': source.branches.push(point(d.node)); break;
      case 'creates': (source.creates ??= []).push(point(d.node)); break;
      case 'effect': (source.effects ??= {})[String(d.args[0].jsValue)] = point(d.node); break;
      case 'emits': source.emits = point(d.node); break;
      case 'let': (source.lets ??= {})[String(d.args[0]?.jsValue)] ??= point(d.node); break;
      case 'ensures': (source.ensures ??= {})[String(d.args[0]?.jsValue)] ??= point(d.node); break;
      case 'eventField': {
        const key = `${(d.args[0]       )?.value?.name ?? (d.args[0]       )?.jsValue?.name}.${String(d.args[1]?.jsValue)}`;
        (source.eventFields ??= {})[key] ??= point(d.node);
        break;
      }
    }
  }
  return source;
}

export function buildIR(program         , source = 'tsp') {
  const dictEditable = new Set         ();   // свойства моделей полей системных справочников (@editable — только у них)
  const key = (n        ) => Symbol.for(`specscript.${n}`);
  const get = (n        , t      ) => program.stateMap(key(n)).get(t);
  const all = (n        ) => [...program.stateMap(key(n)).entries()]                 ;
  const has = (n        , t      ) => program.stateMap(key(n)).has(t);
  const name = (t                   ) => t.name ;
  // значение enum внутри #{ ... } приходит как EnumValue { value: EnumMember }
  const enumVal = (v     )         => (v?.valueKind === 'EnumValue' ? v.value.name : v);

  const problems            = [];
  // где записана каждая проверка (@guard, ограничение параметра) — для покрытия проверок; ключ — объект проверки в IR
  const guardNodes = new WeakMap             ();
  const guardPoints = (op        , guards                      ) => guards?.forEach((g, i) => {
    const n = guardNodes.get(g);
    if (n) (ir.checkSources ??= {})[`${op}.@guard#${i}`] = point(n);
    if (typeof (g       ).expr === 'string') (ir.checkWritten ??= {})[`${op}.@guard#${i}`] = (g       ).expr;
  });
  // « (файл:строка)» — второе место в сообщении
  const placeOf = (target           ) => { const p = point(target); return p ? ` (${p.file}:${p.line})` : ''; };
  const srcOf = new Map                ();   // развёрнутое выражение -> как написано (@rule)
  const orig = (e        ) => srcOf.get(e) ?? e;
  const report = (message        , target     ) => {
    for (const [x, o] of srcOf) if (message.includes(`«${x}»`)) message = message.replaceAll(`«${x}»`, `«${o}»`);
    // правило с ошибкой используют несколько команд: место одно — сообщение одно
    if (target?.file && problems.some(p => p.message === message && p.target?.file === target.file && p.target.pos === target.pos)) return;
    problems.push({ message, target });
  };

  // Ошибка в CEL: место внутри строки. Ошибку самого @rule или @let показывает его определение — один раз, а не каждое
  // место использования
                                                                                                  
  const ruleText = new Map                ();   // «Агрегат.правило» -> выражение, как написано
  const celProblem = (e     , expr        , node     , say                        = m => m, by     ) => {
    const rules        = by ? ir.aggregates[by.owner]?.rules ?? {} : {}, lets        = by?.command ? ir.aggregates[by.owner].commands[by.command].lets ?? {} : {};
    const seen = new Set        ();
                                                                                                
    const guilty = (text        )                     => {
      let names          ;
      try { names = freeIdentifiers(text).map(r => r.name).filter(n => Object.hasOwn(rules, n) || Object.hasOwn(lets, n)); } catch { return; }
      for (const name of names) if (!seen.has(name)) {
        seen.add(name);
        const kind = Object.hasOwn(lets, name) ? 'let' : 'rule', x = (kind === 'let' ? lets : rules)[name].expr;
        const written = kind === 'let' ? (lets[name]       ).src ?? x : ruleText.get(`${by .owner}.${name}`) ?? x;
        try { by .cg.translate(x, by .scope); } catch (y     ) { if (sameFault(e, expr, y, x)) return guilty(written) ?? { e: y, name, kind, expr: x, written }; }
      }
    };
    const g = by && guilty(orig(expr));
    if (!g) return report(say(e.message), placeIn(node, orig(expr), expr, e.at));
    const at = g.kind === 'let' ? letNode(ops.get(`${by .owner}.${by .command}`) , g.name) : decNode(aggModels.get(by .owner) , 'rule', ([n]) => n === g.name);
    report(`${by .owner}${g.kind === 'let' ? `.${by .command}` : ''}: @${g.kind} «${g.name}» — ${reasonOf(g.e, g.expr)}`, placeIn(at, g.written, g.expr, g.e.at));
  };

  // узел конкретного декоратора — чтобы ошибка подсвечивалась на нём, а не на всей модели
  const decOf = (g                  ) => (g.first ? 'guardFirst' : 'guard');
  const decNode = (t      , dec        , match                           ) =>
    ((t       ).decorators ?? []).find((d     ) =>
      d.decorator.name === dec && (!match || match(d.args.map((a     ) => a.jsValue))))?.node ?? t;
  // @eventField(<событие>, "<поле>", …) — по паре «событие, поле»: у разных событий бывают одноимённые поля.
  // Все вхождения — по порядку в исходнике: при повторе ошибка — на втором.
  const eventFieldNodes = (t      , event        , field        )        =>
    ((t       ).decorators ?? []).filter((d     ) => d.decorator.name === 'eventField'
      && (d.args[0]?.value?.name ?? d.args[0]?.jsValue?.name) === event && d.args[1]?.jsValue === field)
      .map((d     ) => d.node).filter(Boolean).sort((x     , y     ) => x.pos - y.pos);
  // все вхождения декоратора с первым аргументом name — по порядку в исходнике
  const decNodes = (t      , dec        , name        )        => ((t       ).decorators ?? [])
    .filter((d     ) => d.decorator.name === dec && d.args[0]?.jsValue === name).map((d     ) => d.node).filter(Boolean).sort((x     , y     ) => x.pos - y.pos);
  // @let(«имя», …): по порядку в исходнике — повтор на втором
  const letNode = (t      , name        , nth = 0) => {
    const nodes = ((t       ).decorators ?? []).filter((d     ) => d.decorator.name === 'let' && d.args[0]?.jsValue === name)
      .map((d     ) => d.node).filter(Boolean).sort((x     , y     ) => x.pos - y.pos);
    return nodes[Math.min(nth, nodes.length - 1)] ?? t;
  };
  const eventFieldNode = (t      , event        , field        , nth = 0) => {
    const nodes = eventFieldNodes(t, event, field);
    return nodes[Math.min(nth, nodes.length - 1)] ?? t;
  };

  const ir      = { _comment: `Сгенерировано из ${source}. Не редактировать.`, irVersion: IR_VERSION, aggregates: {}, types: {}, enums: {}, events: {}, errors: [] };

  // описания из /** ... */ — для читаемого вида модели (src/render-model.ts): "Invoice", "Invoice.email", "Invoice.SetEmail"
  const docs                         = {};
  // названия из @label — те же ключи
  const labels                         = {};
  const doc = (k        , t      ) => {
    const d = getDoc(program, t       ); if (d) docs[k] = d.replace(/\s+/g, ' ').trim();
    const l = get('label', t); if (l) labels[k] = l;
  };

  // Тип поля в IR: string | int | plainDate | enum | list | model
  function fieldType(t      )      {
    switch (t.kind) {
      // целое: int64 — без ограничения; int32, int16 — ширина колонки (integer, smallint) и проверка диапазона, в Go — int64
      case 'Scalar': {
        // свой скаляр (scalar Rub extends int64): тип — встроенный базовый, @unit и @scale — ближайшие по цепочке
        let b      = t, unit                    , scale                    , big = false;
        while (b.baseScalar && !BUILTIN_SCALARS.has(b.name)) {
          unit ??= get('unit', b); scale ??= get('scale', b); big ||= has('bigint', b); b = b.baseScalar;
        }
        const base = b.name === 'int32' ? { type: 'int', bits: 32 } : b.name === 'int16' ? { type: 'int', bits: 16 } : { type: b.name === 'int64' ? 'int' : b.name };
        return { ...base, ...(unit !== undefined ? { unit } : {}), ...(scale !== undefined ? { scale } : {}), ...(big && b.name === 'int64' ? { big: true } : {}) };
      }
      case 'Enum':
        ir.enums[t.name] = [...t.members.values()].map(name);
        doc(t.name, t);
        for (const mb of t.members.values()) doc(`${t.name}.${mb.name}`, mb);
        return { type: 'enum', enum: t.name, values: ir.enums[t.name] };
      case 'Model':
        if (t.indexer && t.name === 'Array') return { type: 'list', of: fieldType(t.indexer.value) };
        if (t.indexer && t.name === 'Record') return { type: 'json' };   // набор значений, состав которого задают данные: jsonb
        addType(t);
        return { type: 'model', model: t.name };
      default: return { type: t.kind };
    }
  }
  // @scale(n) — целое с фиксированной точкой: в IR у поля scale (хранится целым, значение × 10^n)
  const scaleOf = (p      ) => (get('scale', p) !== undefined ? { scale: get('scale', p) } : {});
  // целый тип поля: встроенный или свой скаляр поверх него (scalar Rub extends int64)
  const intBase = (t     )      => { while (t?.kind === 'Scalar' && !BUILTIN_SCALARS.has(t.name) && t.baseScalar) t = t.baseScalar; return t?.kind === 'Scalar' && ['int16', 'int32', 'int64'].includes(t.name) ? t : undefined; };
  // @bigint на поле или параметре: целое int64 — во весь диапазон (у списка — элементы); проверка места — ниже
  const bigOf = (p      , ft     ) => (!has('bigint', p) ? ft : ft.type === 'int' && !ft.bits ? { ...ft, big: true }
    : ft.type === 'list' && ft.of?.type === 'int' && !ft.of.bits ? { ...ft, of: { ...ft.of, big: true } } : ft);
  // File языка (specscript.tsp): по происхождению, а не по имени — в проекте может быть и своя модель File
  const isFile = (t     )          => t?.kind === 'Model' && t.name === 'File' && t.namespace?.name === 'SpecScript';
  const fileId = (p     )          => { while (p?.sourceProperty) p = p.sourceProperty; return p?.name === 'fileId' && isFile(p.model); };
  const propType = (p     ) => ({ ...bigOf(p, { ...fieldType(p.type), ...scaleOf(p) }), ...(p.optional ? { optional: true } : {}), ...(fileId(p) ? { file: true } : {}) });
  // @ref, @refs у поля вложенной структуры: связи нет, но удаление (@delete) обязано видеть и такую ссылку
  const nestedRefs                                                    = [];
  function addType(m       ) {
    if (ir.types[m.name] || has('aggregate', m)) return;
    ir.types[m.name] = {};
    doc(m.name, m);
    for (const [pname, p] of m.properties) doc(`${m.name}.${pname}`, p);
    for (const [pname, p] of m.properties)
      ir.types[m.name][pname] = propType(p);
    for (const [pname, p] of m.properties) {
      const to = get('ref', p) ?? get('refs', p);
      if (to?.aggregate.kind === 'Model') nestedRefs.push({ type: m.name, field: pname, target: to.aggregate.name });
    }
  }
  const propsOf = (m       ) => Object.fromEntries([...m.properties].map(([pname, p]) =>
    [pname, propType(p)]));
  // Параметр-файл (@file) — четыре параметра команды: проверки, сценарии и Go видят обычные значения. Содержимое — в хранилище.
  const files                                                                                                        = [];
  function fileParams(where        , agg        , op           , cmd              ) {
    const own = [...op.parameters.properties.values()].filter(p => isFile(p.type) || has('file', p));
    if (!own.length) return;
    const [p] = own, at = decNode(p, 'file'), o = get('file', p), outside = !cmd.internal && !has('timer', op) && cmd.actors.some(a => a !== 'System');
    for (const x of own) if (isFile(x.type)) cmd.params[x.name] = { type: 'model', model: 'File' };   // при ошибке ниже остаётся как есть
    const say = (m        , node      = at) => report(`${where}.${p.name}: ${m}`, node);
    if (!isFile(p.type)) return say('@file — параметр должен быть типа File');
    if (own.length > 1) return report(`${where}: файл у команды один — ${own.map(x => x.name).join(', ')}`, own[1]);
    if (p.optional) return say('файл обязателен: команда без файла — отдельная команда', p);
    for (const d of ['ref', 'refs', 'normalize', 'paramCheck', 'scale']) if (has(d, p)) return say('у файла ограничения задаёт только @file', p);
    if (o && !outside && (typeof o.open !== 'string' || Object.keys(o).length > 1)) return say('@file — у команды без HTTP (@internalCommand, @timer, участник System) файл создаёт сам сервис: в @file можно указать только open — кому его открыть');
    if (!o && outside) return say('нужен @file(#{ resource, max, types }): откуда файл, предел и принимаемые виды', p);
    if (o && cmd.httpImpl) return report(`${where}: @httpImpl вместе с @file — маршрут с файлом генерируется`, decNode(op, 'httpImpl'));
    const taken = [...op.parameters.properties.keys()].filter(n => n !== p.name && (FILE_PARAMS                     ).includes(n));
    if (taken.length) return report(`${where}: параметр ${taken[0]} — имя занято файлом (${FILE_PARAMS.join(', ')})`, op.parameters.properties.get(taken[0]) );
    cmd.params = Object.fromEntries([...op.parameters.properties].flatMap(([n, x]) => x === p ? [...(p.type         ).properties].map(([f, y]) => [f, propType(y)]) : [[n, propType(x)]]));
    for (const [f, y] of (p.type         ).properties) doc(`${where}.${f}`, y);
    if (get('label', p)) labels[`${where}.fileId`] = get('label', p);
    if (!o) return;
    if (!outside) { cmd.fileOpen = o.open; files.push({ where, agg, op, param: p, at, resource: '', open: o.open }); return; }
    const max = fileSize(o.max), types           = Array.isArray(o.types) ? o.types : [];
    if (typeof o.resource !== 'string' || !o.resource) return say('@file — resource: имя хранилища из resources профиля');
    if (max === undefined) return say('@file — max: предел размера, например "500KB", "20MB", "1GB"');
    if (!types.length) return say('@file — types: принимаемые виды, например #["application/pdf", "image/jpeg"]');
    const unknown = types.find(t => !FILE_TYPES.includes(t));
    if (unknown !== undefined) return say(`@file — вид «${unknown}» по содержимому не узнать; есть ${FILE_TYPES.join(', ')}. Другой вид — своим маршрутом (@httpImpl)`);
    if (new Set(types).size !== types.length) return say('@file — types: вид назван дважды');
    if (o.open !== undefined && typeof o.open !== 'string') return say('@file — open: имя представления');
    cmd.file = { resource: o.resource, max, types, ...(o.open !== undefined ? { open: o.open } : {}) };
    files.push({ where, agg, op, param: p, at, resource: o.resource, open: o.open });
    const check = (param        , kind        , value     , expr        , error        ) => {
      const g = { expr, error, param };
      guardNodes.set(g, at);
      ((cmd.params[param]       ).checks ??= []).push({ kind, value, error });
      fileErrors.add(error);
      return g;
    };
    return [
      check('contentType', 'oneOf', types, `input.contentType in [${types.map(t => `'${t}'`).join(', ')}]`, 'FileTypeNotAllowed'),
      check('size', 'atLeast', 1, 'input.size >= 1', 'FileEmpty'),
      check('size', 'atMost', max, `input.size <= ${max}`, 'FileTooLarge'),
    ];
  }
  const fileErrors = new Set        ();   // стандартные ошибки файла
  const FILE_ERRORS                         = { FileTypeNotAllowed: 'Файлы такого вида не принимаются', FileEmpty: 'Файл пустой', FileTooLarge: 'Файл больше допустимого' };

  // ---------- справочники (@dictionary): агрегат со стандартными полями, командами ведения и представлением ----------
  const DICT = DICTIONARY_TEXTS.ru;
  const DICT_LABELS                         = { id: 'код', status: 'действует', title: 'название', sortOrder: 'порядок', description: 'описание', validFrom: 'действует с', validTo: 'действует по' };
  const dictFields = (n        )      => {
    ir.enums[`${n}Status`] = ['Active', 'Inactive'];
    for (const [f, l] of Object.entries(DICT_LABELS)) labels[`${n}.${f}`] ??= l;
    labels[`${n}Status.Active`] ??= 'действует'; labels[`${n}Status.Inactive`] ??= 'не действует';
    return {
      id: { type: 'string' }, status: { type: 'enum', enum: `${n}Status`, values: ir.enums[`${n}Status`] },
      title: { type: 'string' }, sortOrder: { type: 'int', bits: 32 }, description: { type: 'string', optional: true },
      validFrom: { type: 'plainDate', optional: true }, validTo: { type: 'plainDate', optional: true },
    };
  };
  const dictErrors = new Set        ();   // стандартные ошибки справочников
  const dictBy        = [];   // участники, ведущие справочники (@by стандартных команд)
  const dicts                   = [];
  // ---------- агрегаты ----------
  const aggModels = new Map               ();
  for (const [t] of all('aggregate')) {
    const m = t         ;
    aggModels.set(m.name, m);
    doc(m.name, m);
    for (const [pname, p] of m.properties) doc(`${m.name}.${pname}`, p);
    const dict = get('dictionary', m);
    if (dict) { dictBy.push(dict.by); dicts.push([m.name, m]); }
    const fields      = dict ? dictFields(m.name) : {}, relations      = {};
    let stateField                     = dict ? 'status' : undefined;
    for (const [pname, p] of m.properties) {
      if (dict && fields[pname]) { report(`${m.name}.${pname}: у справочника это стандартное поле — объявлять не нужно`, p); continue; }
      if (dict && has('status', p)) { report(`${m.name}.${pname}: @status у справочника не нужен — статус (Active | Inactive) стандартный`, p); continue; }
      // version — номер изменения агрегата в Go (Version, ETag): поле с этим именем Go не получит (R36)
      if (pname === 'version') { report(`${m.name}.version: имя занято версией агрегата — в Go у агрегата есть Version (номер изменения, ETag в HTTP): назовите поле иначе`, p); }
      fields[pname] = propType(p);
      if (has('status', p)) stateField = pname;
      // @number: номер из последовательности — при создании
      if (get('number', p) !== undefined) {
        const tplN = String(get('number', p));
        if (fields[pname].type !== 'string' || p.optional) report(`${m.name}.${pname}: @number — обязательное строковое поле`, p);
        else if (!/\{seq(:\d+)?\}/.test(tplN)) report(`${m.name}.${pname}: @number — в шаблоне нужен {seq} или {seq:N} (ещё можно {yyyy})`, p);
        else fields[pname].number = tplN;
      }
      const ref = get('ref', p);
      if (ref) {
        // поле enum — @ref(<этот enum>): связь со строкой его системного справочника (тип поля остаётся enum; агрегат — ниже)
        const isEnum = fields[pname].type === 'enum';
        if (isEnum !== (ref.aggregate.kind === 'Enum')) report(`${m.name}.${pname}: @ref — ${isEnum ? `у поля enum — @ref(${fields[pname].enum}, …): строка его справочника` : 'агрегат (модель), а enum — только у поля этого enum'}`, p);
        else if (isEnum && ref.aggregate.name !== fields[pname].enum) report(`${m.name}.${pname}: @ref(${ref.aggregate.name}) — поле ${fields[pname].enum}: нужен @ref(${fields[pname].enum}, …)`, p);
        if (!isEnum) fields[pname].type = `ref:${ref.aggregate.name}`;
        relations[ref.name] = { aggregate: ref.aggregate.name, field: pname, ...(p.optional ? { optional: true } : {}), ...(isEnum ? { enum: fields[pname].enum } : {}) };
      }
      const refs = get('refs', p);
      if (refs) {
        if (fields[pname].type !== 'list' || fields[pname].of.type !== 'string') report(`${m.name}.${pname}: @refs — поле должно быть string[]`, p);
        else fields[pname].of.type = `ref:${refs.aggregate.name}`;
        relations[refs.name] = { aggregate: refs.aggregate.name, field: pname, many: true };
      }
    }
    const unique        = [];
    for (const [pname, p] of m.properties) {
      const err = get('unique', p);
      if (!err) continue;
      if (!isErrorModel(program, err)) report(`${m.name}.${pname}: @unique — ошибка ${err.name} не @error`, p);
      if (['list', 'model'].includes(fields[pname].type)) report(`${m.name}.${pname}: @unique — только простое поле`, p);
      if (pname === 'id') report(`${m.name}.id: id и так уникален`, p);
      unique.push({ field: pname, error: err.name });
    }
    if (!stateField) report(`${m.name}: нет поля с @status`, m);
    else if (fields[stateField].type !== 'enum') report(`${m.name}.${stateField}: @status должен быть enum`, m);

    // образцы: значения enum -> имена; значение enum-поля должно быть из его списка
    // момент и дата конструктором TypeSpec — utcDateTime.fromISO("…"), plainDate.fromISO("…") — то же, что строка; остальные конструкторы отвергает wrongKind
    const isoOf = (v     )      => (v?.valueKind === 'ScalarValue' && v.entityKind === 'Value' && v.value?.name === 'fromISO' && v.value.args[0]?.valueKind === 'StringValue' ? v.value.args[0] : undefined);
    const plain = (v     )      =>
      v?.valueKind === 'EnumValue' ? v.value.name
      : v?.valueKind === 'ScalarValue' && v.entityKind === 'Value' ? isoOf(v)?.value
      : Array.isArray(v) ? v.map(plain)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
      : v;
    // поля образца — вглубь: вложенные модели и списки; ошибка — на самом поле
    const sampleFields = (v     , shape                     , dec        , path        , at     ) => {
      for (const { key, value, node } of entriesOf(v) ?? []) {
        if (Object.hasOwn(shape, key)) sampleValue(value, shape[key], dec, path + key, node ?? at);
        else report(`${m.name}: @${dec} — нет поля «${path}${key}» (есть: ${Object.keys(shape).join(', ')})`, node ?? at);
      }
    };
    // вид значения против типа поля: иначе симулятор примет, а Go не разберёт образец (#18). Числа с @scale и @bigint — и строкой
    const KIND                                   = {
      string: ['StringValue', 'нужна строка'], plainDate: ['StringValue', 'нужна дата строкой: "2026-12-24"'], utcDateTime: ['StringValue', 'нужен момент строкой: "2026-12-24T09:00:00+03:00"'],
      int: ['NumericValue', 'нужно целое число'], boolean: ['BooleanValue', 'нужно true или false'], json: ['ObjectValue', 'нужен набор значений: #{ … }, пустой — #{}'],
      list: ['ArrayValue', 'нужен список: #[ … ]'], model: ['ObjectValue', 'нужна структура: #{ … }'],
    };
    const wrongKind = (v     , f     , path        , at     )          => {
      const kind = isoOf(v)?.valueKind ?? v?.valueKind, k = KIND[String(f.type).startsWith('ref:') ? 'string' : f.type];
      if (!kind || !k || kind === 'NullValue' || k[0] === kind || (f.type === 'int' && kind === 'StringValue' && (f.scale !== undefined || f.big))) return false;
      report(`${m.name}.${path}: в образце значение другого типа — ${k[1]}`, at);
      return true;
    };
    const sampleValue = (v     , f     , dec        , path        , at     )       => {
      if (wrongKind(v, f, path, at)) return;
      if (f.type === 'list') itemsOf(v)?.forEach((x, i) => sampleValue(x, f.of, dec, `${path}[${i}]`, x.node ?? at));
      else if (f.type === 'model') sampleFields(v, ir.types[f.model] ?? {}, dec, `${path}.`, at);
      else if (f.type === 'enum' && v.valueKind !== 'NullValue') {
        const member = v.valueKind === 'EnumValue', given = member ? v.value.name : v.value;
        if ((member && v.value.enum.name !== f.enum) || !f.values.includes(given))
          report(`${m.name}.${path}: в образце «${given}» — не значение ${f.enum} (${f.values.join(', ')})`, at);
      }
    };
    for (const d of m.decorators) if (['sample', 'sampleFor'].includes(d.decorator.name))
      sampleFields(d.args.at(-1)?.value, fields, d.decorator.name, '', d.node ?? m);
    const invs        = get('invariant', m) ?? [];
    const examples      = {};
    if (get('sample', m)) examples.base = plain(get('sample', m));
    // образец справочника по умолчанию: обязательное поле-enum — первое значение (нулевое "" не пройдёт CHECK в базе)
    const enumDefaults = dict ? Object.fromEntries(Object.entries     (fields).filter(([n, f]) => f.type === 'enum' && !f.optional && n !== 'status').map(([n, f]) => [n, f.values[0]])) : {};
    if (dict) examples.base = { id: 'code-1', title: 'Значение', sortOrder: 0, ...enumDefaults, ...(examples.base ?? {}) };
    for (const s of get('sampleFor', m) ?? []) examples[s.state.name] = plain(s.value);

    ir.aggregates[m.name] = {
      fields, stateField,
      initial: dict ? 'Active' : get('initial', m)?.name,
      terminal: (get('terminal', m) ?? []).map(name),
      ...(get('terminalError', m) ? { terminalError: get('terminalError', m).name } : {}),
      ...(get('otherwise', m) ? { otherwise: get('otherwise', m).name } : {}),
      ...(Object.keys(relations).length ? { relations } : {}),
      ...(unique.length ? { unique } : {}),
      ...(get('derived', m) ? { derived: Object.fromEntries(get('derived', m).map((d     ) => { if (d.label) labels[`${m.name}.${d.name}`] = d.label; return [d.name, d.expr]; })) } : {}),
      ...(get('rule', m) ? { rules: Object.fromEntries(get('rule', m).map((r     ) => { if (r.label) labels[`${m.name}.${r.name}`] = r.label; return [r.name, { expr: r.expr }]; })) } : {}),
      examples,
      // $onValidate и запись IR используют один Program. Раскрытие правил и
      // замены данных не должны менять данные декораторов между проходами.
      // инварианты базы — после остальных: от порядка зависит, о каком нарушении сообщается первым
      invariants: [...invs.filter((i     ) => !i.database), ...invs.filter((i     ) => i.database)].map((i     ) => ({ id: i.id, expr: i.expr })),
      commands: {},
    };
    const agg = ir.aggregates[m.name];
    // чтение по id: кто и при каком условии
    if (has('noRead', m)) agg.read = { none: true };
    else if (get('readBy', m) || get('readGuard', m)) agg.read = {
      ...(get('readBy', m) ? { actors: get('readBy', m).map(name) } : {}),
      ...(get('readGuard', m) ? { guards: get('readGuard', m).map((g     ) => g.expr) } : {}),
      ...(get('readGuard', m)?.some((g     ) => g.name) ? { guardNames: get('readGuard', m).map((g     ) => g.name ?? null) } : {}),
    };
    (get('readGuard', m) ?? []).forEach(({ expr: g }                  , i        ) => {
      (ir.checkSources ??= {})[`${m.name}.@readGuard#${i}`] = point(decNode(m, 'readGuard', ([e]) => e === g));
      (ir.checkWritten ??= {})[`${m.name}.@readGuard#${i}`] = g;
    });
    if (has('noDelete', m) || dict) agg.noDelete = true;
    if (dict) agg.dictionary = { table: dict.table };
    // ключ агрегата
    const keyDec = get('idKey', m), keyNode = decNode(m, 'idKey');
    if (keyDec) {
      const extra = Object.keys(keyDec).filter(k => !['kind', 'column', 'surrogate'].includes(k));
      if (extra.length) report(`${m.name}: @idKey — нет настроек ${extra.join(', ')} (есть column, surrogate)`, keyNode);
      else if (dict) report(`${m.name}: @idKey у справочника не нужен — его ключ — code`, keyNode);
      else if (keyDec.column !== undefined && (typeof keyDec.column !== 'string' || !/^[a-z][a-z0-9_]*$/.test(keyDec.column))) report(`${m.name}: @idKey — column: имя колонки, латиница в нижнем регистре, цифры и _`, keyNode);
      else if (keyDec.surrogate !== undefined && typeof keyDec.surrogate !== 'boolean') report(`${m.name}: @idKey — surrogate: true или false`, keyNode);
      else if (keyDec.surrogate && keyDec.kind === 'number') report(`${m.name}: @idKey("number", surrogate) — число и так ключ; суррогат нужен строке или UUID`, keyNode);
      else if (keyDec.surrogate && keyDec.kind === 'uuid') { if (keyDec.column) report(`${m.name}: @idKey("uuid", surrogate) — колонка UUID — external_uuid, column не задаётся`, keyNode); else agg.externalId = true; }
      else if (keyDec.surrogate && (!keyDec.column || keyDec.column === 'id')) report(`${m.name}: @idKey("text", surrogate) — column: колонка id домена (например employee_id): id — суррогатный ключ`, keyNode);
      else agg.key = { kind: keyDec.kind, column: keyDec.column ?? 'id', ...(keyDec.surrogate ? { surrogate: true } : {}) };
    }
    if (dict) agg.key = { column: 'code', kind: 'text' };
    // ограничения и индексы уровня базы: @uniqueBy, @invariant с database: true, @indexBy
    const simple = (f        , dec        ) => {
      const fd = fields[f];
      if (!fd) report(`${m.name}: @${dec} — нет поля «${f}»`, decNode(m, dec));
      else if (['list', 'model'].includes(fd.type)) report(`${m.name}: @${dec} «${f}» — только простое поле`, decNode(m, dec));
      return !!fd;
    };
    for (const u of get('uniqueBy', m) ?? []) {
      if (!isErrorModel(program, u.error)) report(`${m.name}: @uniqueBy — ошибка ${u.error.name} не @error`, decNode(m, 'uniqueBy'));
      if (!Array.isArray(u.fields) || !u.fields.length) { report(`${m.name}: @uniqueBy — список полей: #["поле", …]`, decNode(m, 'uniqueBy')); continue; }
      if (u.fields.every((f        ) => simple(f, 'uniqueBy'))) (agg.uniqueBy ??= []).push({ fields: u.fields, error: u.error.name, ...(u.when ? { when: u.when } : {}) });
    }
    for (const c of invs) if (c.database) (agg.checks ??= []).push({ id: c.id, expr: c.expr });
    for (const x of get('indexBy', m) ?? []) {
      if (!Array.isArray(x.fields) || !x.fields.length) { report(`${m.name}: @indexBy — список полей: #["поле", "-поле"]`, decNode(m, 'indexBy')); continue; }
      const fs = x.fields.map((f        ) => (f.startsWith('-') ? { field: f.slice(1), desc: true } : { field: f }));
      if (fs.every((f     ) => simple(f.field, 'indexBy'))) (agg.indexes ??= []).push({ fields: fs, ...(x.when ? { when: x.when } : {}) });
    }
    if (has('noRead', m) && (get('readBy', m) || get('readGuard', m))) report(`${m.name}: @noRead вместе с @readBy/@readGuard`, m);
    for (const a of get('readBy', m) ?? []) { doc(a.enum.name, a.enum); doc(`${a.enum.name}.${a.name}`, a); }
    for (const h of get('hasMany', m) ?? []) {
      if (relations[h.name]) report(`${m.name}: @hasMany «${h.name}» — имя уже занято связью`, m);
      (agg.hasMany ??= {})[h.name] = { aggregate: h.aggregate.name, field: h.field };
    }
  }
  // системный справочник: коды — значения enum, названия — из @label; строки создаёт схема базы.
  // Несколько enum с одной таблицей — один справочник: строки — объединение кодов.
  {
    const byTable = new Map                      ();
    for (const [t, d] of all('dictionary')) if (t.kind === 'Enum') byTable.set(d.table, [...(byTable.get(d.table) ?? []), [t, d]]);
    for (const [table, group] of byTable) {
      const [t, d] = group[0];
      // агрегат назван по таблице: dict_case_kind -> DictCaseKind (одно правило — и для одного enum, и для нескольких)
      const n = table.split('_').filter(Boolean).map((p        ) => p[0].toUpperCase() + p.slice(1)).join('');
      if (ir.aggregates[n]) { report(`@dictionary(${t.name}): имя агрегата ${n} занято`, t); continue; }
      for (const [t2, d2] of group) if (d2.by !== d.by) report(`@dictionary("${table}"): у ${t2.name} другой участник — справочник один, ведёт его один участник`, t2);
      const fm = group.map(([, x]) => x.fields).find(Boolean);
      for (const [t2, d2] of group) if (d2.fields && d2.fields !== fm) report(`@dictionary("${table}"): у ${t2.name} другая модель полей — поля справочника задаются одной моделью`, t2);
      // свои поля: задаёт модель (@dictionaryValue у значений enum), приложение не меняет
      const own                      = {}, editable           = [];
      for (const [pname, p] of fm?.properties ?? []) {
        dictEditable.add(p);
        const ft = bigOf(p, { ...fieldType(p.type), ...scaleOf(p) });
        if (!['string', 'int', 'boolean'].includes(ft.type) || p.optional) report(`${fm.name}.${pname}: поле системного справочника — обязательное string, int или boolean`, p);
        else { own[pname] = ft; doc(`${n}.${pname}`, p); if (has('editable', p)) editable.push(pname); }
      }
      // название и описание справочника: у одного enum — его; модель полей (третий параметр, может быть пустой) — важнее;
      // у общего справочника без модели их нет (название одного из enum ввело бы в заблуждение)
      if (group.length === 1) doc(n, t);
      if (fm) doc(n, fm);
      const dl = group.map(([x]) => get('dictionaryLabels', x)).find(Boolean);   // @dictionaryLabels — у любого enum справочника
      if (dl?.title) labels[n] = dl.title;
      const conflicts           = [];   // один код в нескольких enum с разными названиями — берётся первое
      const values        = [];
      for (const [t2] of group) {
        doc(t2.name, t2);
        ir.enums[t2.name] ??= [...t2.members.values()].map(name);
        for (const mem of t2.members.values()) {
          doc(`${t2.name}.${mem.name}`, mem);
          const given = get('dictionaryValue', mem) ?? {};
          for (const k of Object.keys(given)) if (!own[k]) report(`${t2.name}.${mem.name}: @dictionaryValue — нет поля «${k}» (поля справочника — модель fields в @dictionary)`, mem);
          const attrs      = {};
          for (const [k, ft] of Object.entries     (own)) {
            const v = given[k], ok = ft.type === 'string' ? typeof v === 'string' : ft.type === 'boolean' ? typeof v === 'boolean' : typeof v === 'number' && Number.isInteger(v);
            if (v === undefined) report(`${t2.name}.${mem.name}: нет значения поля «${k}» — @dictionaryValue(#{ ${k}: … })`, mem);
            else if (!ok) report(`${t2.name}.${mem.name}: @dictionaryValue.${k} — ожидалось ${ft.type}`, mem);
            attrs[k] = v;
          }
          const same = values.find(v => v.id === mem.name);
          const title = labels[`${t2.name}.${mem.name}`] ?? mem.name;
          if (same && same.title !== title) conflicts.push(`${table}: код ${mem.name} — «${same.title}» и «${title}» (${t2.name}); в справочнике — «${same.title}»`);
          if (same) { for (const k of Object.keys(own)) if (same[k] !== attrs[k]) report(`@dictionary("${table}"): код ${mem.name} есть в нескольких enum с разным значением «${k}»`, mem); continue; }
          values.push({ id: mem.name, title: labels[`${t2.name}.${mem.name}`] ?? mem.name, sortOrder: values.length + 1, ...attrs });
        }
      }
      aggModels.set(n, t       );
      dictBy.push(d.by); dicts.push([n, t]);
      ir.aggregates[n] = {
        fields: { ...dictFields(n), ...own }, stateField: 'status', initial: 'Active', terminal: [], examples: { base: { ...values[0] } }, invariants: [], commands: {},
        noDelete: true, key: { column: 'code', kind: 'text' }, dictionary: { table, enum: t.name, ...(group.length > 1 ? { enums: group.map(([x]) => x.name) } : {}), ...(Object.keys(own).some(f => !editable.includes(f)) ? { system: Object.keys(own).filter(f => !editable.includes(f)) } : {}), ...(editable.length ? { editable } : {}), ...(conflicts.length ? { conflicts } : {}), values },
      };
    }
  }
  // @workCalendar: производственный календарь — один агрегат вида «год», поля holidays и workdays: plainDate[]
  for (const [t] of all('workCalendar')) {
    const m = t         , a = ir.aggregates[m.name];
    if (!a) { report(`${m.name}: @workCalendar — только у @aggregate`, m); continue; }
    if (ir.workCalendar) { report(`${m.name}: @workCalendar — календарь уже ${ir.workCalendar}, нужен один`, m); continue; }
    for (const f of ['holidays', 'workdays'])
      if (a.fields[f]?.type !== 'list' || a.fields[f].of?.type !== 'plainDate' || a.fields[f].optional)
        report(`${m.name}: @workCalendar — нужно поле ${f}: plainDate[] (${f === 'holidays' ? 'нерабочие дни' : 'рабочие субботы и воскресенья'})`, m);
    ir.workCalendar = m.name;
  }

  // @participant: участник команд (actor.id) — запись этого агрегата; actor.id пишется только в ссылку на него
  let participantNode                   ;
  for (const [t] of all('participant')) {
    const m = t         ;
    if (!ir.aggregates[m.name]) { report(`${m.name}: @participant — только у @aggregate`, m); continue; }
    if (ir.participant) { report(`${m.name}: @participant — участник уже ${ir.participant}, нужен один`, m); continue; }
    ir.participant = m.name; participantNode = m;
  }

  // @hasMany: поле агрегата-цели — id (string, @ref; может быть необязательным — без значения запись ничья)
  // или список id (string[], @refs)
  for (const [aName, a] of Object.entries     (ir.aggregates))
    for (const [hn, h] of Object.entries     (a.hasMany ?? {})) {
      const t = ir.aggregates[h.aggregate], f = t?.fields[h.field];
      const ok = f && (f.type === 'string' || f.type.startsWith?.('ref:') || !f.optional && f.type === 'list' && (f.of.type === 'string' || String(f.of.type).startsWith('ref:')));
      if (!t) report(`${aName}: @hasMany «${hn}» — ${h.aggregate} не @aggregate`, aggModels.get(aName));
      else if (!ok) report(`${aName}: @hasMany «${hn}» — у ${h.aggregate} нужно поле «${h.field}» с id: string (можно необязательное) или обязательное string[]`, aggModels.get(aName));
      else h.list = f.type === 'list' || undefined;
      if (!h.list) delete h.list;
    }

  // Параметры команды и представления: нормализация (@trim, @lowerAscii) и ограничения (@nonEmpty, @atMost, …) —
  // проверки ввода встают перед @guard, по порядку параметров.
  const ruledParams = new Set      ();   // параметры команд и представлений: только у них действуют @trim, @nonEmpty и т. п.
  const paramRules = (where        , op           , t     , before        = []) => {
    for (const p of op.parameters.properties.values()) ruledParams.add(p);
      for (const [pname, p] of op.parameters.properties) {
        const nz = get('normalize', p);
        if (!nz) continue;
        if (t.params[pname].type !== 'string') report(`${where}.${pname}: @${nz[0]} — только у строкового параметра`, p);
        else t.params[pname].normalize = nz;
      }
      const paramGuards        = [...before];
      for (const [pname, p] of op.parameters.properties) for (const raw of get('paramCheck', p) ?? []) {
        const ch = { ...raw };
        const pd = t.params[pname], at = `${where}.${pname}: @${ch.kind}`;
        const str = pd.type === 'string', list = pd.type === 'list', int = pd.type === 'int', v = `input.${pname}`;
        const strList = list && pd.of?.type === 'string';
        if (!isErrorModel(program, ch.error)) { report(`${at} — ошибка ${ch.error.name} не @error`, p); continue; }
        let expr                    ;
        if (ch.kind === 'nonEmpty') expr = str ? (pd.normalize?.includes('trim') ? `size(${v}) > 0` : `size(${v}.trim()) > 0`) : list ? `size(${v}) > 0` : undefined;
        else if (ch.kind === 'atMost' || ch.kind === 'atLeast') {
          const o = ch.kind === 'atMost' ? '<=' : '>=';
          expr = int ? `${v} ${o} ${ch.value}` : str || list ? `size(${v}) ${o} ${ch.value}` : undefined;
        } else if (ch.kind === 'matches') expr = str ? `${v}.matches(${JSON.stringify(ch.value)})` : strList ? `${v}.all(v, v.matches(${JSON.stringify(ch.value)}))` : undefined;
        else if (ch.kind === 'oneOf') {
          const vals        = Array.isArray(ch.value) ? ch.value.map(enumVal) : [];
          const en = pd.type === 'enum';   // перечисление: значения — его члены (Actor.Parent или 'Parent')
          const ok = vals.length && (str ? vals.every(x => typeof x === 'string') : int ? vals.every(x => typeof x === 'number')
            : en ? vals.every(x => pd.values.includes(x)) : false);
          expr = ok ? `${v} in [${vals.map(x => (typeof x === 'string' ? `'${x.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` : x)).join(', ')}]` : undefined;
          if (ok) ch.value = vals;
        }
        if (!expr) { report(`${at} — не подходит к типу параметра (nonEmpty: строка, список; atMost/atLeast: число, строка, список; matches: строка, список строк; oneOf: строка, число или перечисление и список его значений)`, p); continue; }
        if ([ch.value].flat().some(x => (typeof x === 'bigint' || typeof x === 'number') && !Number.isSafeInteger(Number(x)))) {
          report(`${at} — значение вне точного диапазона целых модели`, p);
          continue;
        }
        if (pd.optional) expr = `!has(${v}) || ${expr}`;
        const pg = { expr, error: ch.error.name, param: pname };
        guardNodes.set(pg, decNode(p, ch.kind));
        paramGuards.push(pg);
        (pd.checks ??= []).push({ kind: ch.kind, ...(ch.value !== undefined ? { value: typeof ch.value === 'bigint' ? Number(ch.value) : ch.value } : {}), error: ch.error.name });
      }
      // сначала форма ввода (по порядку параметров), потом правила бизнеса (@guard)
      // @guardFirst — до статуса, значит, и до формы ввода
      const own = t.guards ?? [], early = own.filter((g     ) => g.first), rest = own.filter((g     ) => !g.first);
      if (paramGuards.length || early.length) t.guards = [...early, ...paramGuards, ...rest];
  };

  // Все варианты invokesEach приводим к упорядоченному списку.
  const eachOf = (b     ) => {
    const one = (e     ) => {
      const [relation, command] = String(e?.command ?? '').split('.');
      return { relation, command, args: { ...e?.args }, ...(e?.when ? { when: e.when } : {}) };
    };
    return [b.invokesEach].flat().map(e => one(typeof e === 'string' ? { command: e } : e));
  };

  // ---------- команды ----------
  const ops = new Map                   (); // "Agg.Cmd" -> операция
  for (const [t, aggModel] of all('commands')) {
    if (t.kind !== 'Interface') continue;
    const agg = ir.aggregates[aggModel.name];
    if (!agg) { report(`@commands(${aggModel.name}): это не @aggregate`, t); continue; }

    for (const [opName, op] of t.operations) {
      // команду в сценарии, Go и API называют без агрегата: вторая с тем же именем подменила бы параметры первой
      const twin = [...ops.keys()].find(k => k.split('.')[1] === opName);
      if (twin) { report(`${aggModel.name}.${opName}: имя уже занято командой ${twin}${placeOf(ops.get(twin) )}. Имена команд не повторяются во всей модели: назовите иначе, например ${opName}${aggModel.name}`, op); continue; }
      ops.set(`${aggModel.name}.${opName}`, op);
      doc(`${aggModel.name}.${opName}`, op);
      const cmd               = { actors: (get('by', op) ?? []).map(name), from: (get('from', op) ?? []).map(name), params: {} };
      if (get('to', op)) cmd.to = get('to', op).name;
      if (has('keepStatus', op)) cmd.keepStatus = true;
      if (has('delete', op)) {
        const d = get('delete', op), at = `${aggModel.name}.${opName}: @delete`;
        if (d.mode === 'hard' && agg.noDelete && !agg.dictionary) report(`${at}("hard") стирает строку из базы, а на ${aggModel.name} стоит @noDelete: удаляйте мягко — @delete("soft") — или уберите @noDelete`, decNode(op, 'delete'));
        if (has('factory', op)) report(`${at} — у @factory записи ещё нет: удалять нечего`, decNode(op, 'delete'));
        if (agg.dictionary) report(`${at} — значения справочника не удаляются: их выключают (статус Inactive)`, decNode(op, 'delete'));
        if ([...op.parameters.properties.values()].some(p => isFile(p.type))) report(`${at} вместе с @file не поддержано: файл принимает команда, которая запись меняет`, decNode(op, 'delete'));
        cmd.delete = { mode: d.mode, ...(d.inUse ? { inUse: d.inUse.name } : {}) };
        // статус удаляемой записи менять незачем: без @to и @branch он прежний
        if (!cmd.to && !has('branch', op)) cmd.keepStatus = true;
      }
      if (has('hold', op)) cmd.hold = [...get('hold', op)];
      if (has('timer', op)) {
        cmd.timer = true;
        // @timer(#{ view, every, at? }) — проход генерируется; проверки — ниже, когда известны представления
        const o = get('timer', op);
        if (o && typeof o === 'object') cmd.timerRun = { view: o.view, every: o.every, ...(o.at !== undefined ? { at: o.at } : {}) };
      }
      if (has('internalCommand', op)) cmd.internal = true;
      if (has('httpImpl', op)) {
        cmd.httpImpl = true;
        // модель тела запроса: в OpenAPI — тело и ответ как у обычной команды; тип — в ir.types (как у проекции)
        const body = get('httpImpl', op);
        if (body && typeof body === 'object') {
          if (has('aggregate', body) || has('event', body)) report(`${aggModel.name}.${opName}: @httpImpl(${body.name}) — тело запроса — модель-структура, не агрегат и не событие`, decNode(op, 'httpImpl'));
          else { fieldType(body); cmd.httpBody = body.name; }
        }
        if (cmd.internal || has('timer', op)) report(`${aggModel.name}.${opName}: @httpImpl — у команды без HTTP (@internalCommand, @timer) не нужен`, decNode(op, 'httpImpl'));
      }
      cmd.params = propsOf({ properties: new Map([...op.parameters.properties].filter(([, p]) => !isFile(p.type))) }         );
      for (const p of op.parameters.properties.values()) if (has('serverSet', p)) {
        if (isFile(p.type)) report(`${aggModel.name}.${opName}.${p.name}: @serverSet — не у файла: имя, вид и размер сервис и так берёт из принятого содержимого`, decNode(p, 'serverSet'));
        else cmd.params[p.name].server = true;
      }
      const fileChecks = fileParams(`${aggModel.name}.${opName}`, aggModel.name, op, cmd) ?? [];
      if (has('transactional', op)) cmd.consistency = 'transaction';
      if (get('forbidden', op)) cmd.forbidden = Object.fromEntries(get('forbidden', op).map((f     ) => [f.state.name, f.error.name]));
      if (get('otherwise', op)) cmd.otherwise = get('otherwise', op).name;
      if (get('guard', op)) cmd.guards = get('guard', op).map((g     ) => {
        const x = { expr: g.expr, error: g.error.name, ...(g.name !== undefined ? { name: g.name } : {}), ...(g.first ? { first: true          } : {}) };
        const node = decNode(op, decOf(g), ([e, , n]) => e === g.expr && n === g.name);
        guardNodes.set(x, node);
        if (g.first && has('factory', op)) report(`${aggModel.name}.${opName}: @guardFirst — проверка до статуса записи, а у @factory записи ещё нет: нужен @guard`, node);
        return x;
      });
      if (get('emits', op)) cmd.emits = get('emits', op).map(name);
      if (get('effect', op)) cmd.set = Object.fromEntries(get('effect', op).map((e     ) => [e.field, e.expr]));
      for (const ef of get('eventField', op) ?? []) {
        const set = (cmd.eventSet ??= {})[ef.event.name] ??= {};
        if (ef.field in set) report(`${aggModel.name}.${opName}: @eventField(${ef.event.name}, "${ef.field}") — задано дважды`, eventFieldNode(op, ef.event.name, ef.field, 1));
        set[ef.field] = ef.expr;
      }
      for (const l of get('let', op) ?? []) {
        const lets = cmd.lets ??= {};
        if (Object.hasOwn(lets, l.name)) { report(`${aggModel.name}.${opName}: @let «${l.name}» — задано дважды`, letNode(op, l.name, 1)); continue; }
        lets[l.name] = { expr: l.expr, label: l.label };
      }
      for (const e of get('ensures', op) ?? []) {
        const list = cmd.ensures ??= [];
        if (list.some((x     ) => x.id === e.id)) { report(`${aggModel.name}.${opName}: @ensures «${e.id}» — задано дважды`, decNodes(op, 'ensures', e.id)[1] ?? op); continue; }
        list.push({ id: e.id, expr: e.expr });
      }
      if (has('factory', op)) cmd.factory = Object.fromEntries(Object.entries(get('factory', op)).filter(([k]) => k === 'id'));
      // @ref на параметре: связанный агрегат по id из параметра (в CEL — по имени связи), читается в той же транзакции;
      // нет агрегата с таким id — NotFound
      for (const [pname, p] of op.parameters.properties) {
        const ref = get('ref', p);
        if (!ref) continue;
        // необязательный параметр — связь есть, только если он передан: в CEL — под has(input.<параметр>)
        const isEnum = cmd.params[pname].type === 'enum';   // параметр enum — @ref(<этот enum>): строка его системного справочника
        if (cmd.params[pname].type !== 'string' && !isEnum) { report(`${aggModel.name}.${opName}.${pname}: @ref — параметр должен быть string (или enum системного справочника)`, p); continue; }
        if (isEnum !== (ref.aggregate.kind === 'Enum') || (isEnum && ref.aggregate.name !== cmd.params[pname].enum)) {
          report(`${aggModel.name}.${opName}.${pname}: @ref — ${isEnum ? `у параметра ${cmd.params[pname].enum} — @ref(${cmd.params[pname].enum}, …)` : 'агрегат (модель)'}`, p); continue;
        }
        if (!isEnum) cmd.params[pname].type = `ref:${ref.aggregate.name}`;
        (cmd.relations ??= {})[ref.name] = { aggregate: ref.aggregate.name, param: pname, ...(cmd.params[pname].optional ? { optional: true } : {}), ...(isEnum ? { enum: cmd.params[pname].enum } : {}) };
      }
      // @refs на параметре: связь «выбранные агрегаты» в CEL команды
      for (const [pname, p] of op.parameters.properties) {
        const refs = get('refs', p);
        if (!refs) continue;
        if (cmd.params[pname].type !== 'list' || cmd.params[pname].of?.type !== 'string') { report(`${aggModel.name}.${opName}.${pname}: @refs — параметр должен быть string[]`, p); continue; }
        (cmd.relations ??= {})[refs.name] = { aggregate: refs.aggregate.name, param: pname, many: true };
      }
      for (const [pname, p] of op.parameters.properties) doc(`${aggModel.name}.${opName}.${pname}`, p);
      paramRules(`${aggModel.name}.${opName}`, op, cmd, fileChecks);
      for (const a of get('by', op) ?? []) { doc(a.enum.name, a.enum); doc(`${a.enum.name}.${a.name}`, a); }
      // @creates — один или несколько (по порядку записи)
      const crs        = get('creates', op) ?? [];
      if (crs.length) cmd.creates = crs.map((cr     ) => ({ aggregate: cr.aggregate.name, status: cr.state.name, ...cr.opts,
        ...(cr.opts?.set && { set: { ...cr.opts.set } }) }));
      const branches = get('branch', op);
      if (branches) cmd.branches = branches.map((b     ) => ({
        ...(b.name !== undefined ? { name: b.name } : {}),
        // чужую форму when и emits называет decorator-rules.ts, с местом; здесь — чтобы до неё дошло
        ...(b.when ? { when: String(b.when) } : {}),
        to: enumVal(b.to),
        emits: [b.emits ?? []].flat(),
        ...(b.set ? { set: { ...b.set } } : {}),
        // invokes: "связь.Команда" (+ args), один { command: "связь.Команда", args? } или список таких — по порядку
        ...(b.invokes ? { invokes: (typeof b.invokes === 'string' ? [{ command: b.invokes, args: b.args }] : [b.invokes].flat())
          .map((i     ) => ({ relation: String(i?.command ?? '').split('.')[0], command: String(i?.command ?? '').split('.')[1], args: { ...i?.args }, ...(i?.when ? { when: i.when } : {}) })) } : {}),
        // invokesEach — по @refs или @hasMany: #{ command, when?, args? }, как вызов в invokes (when — каким из них; в CEL — item).
        // строка "связь.Команда" — без условия и параметров; eachArgs и eachWhen убраны (0.15)
        ...(b.invokesEach ? { invokesEach: eachOf(b) } : {}),
        // creates — один #{ … } или список #[ … ]: создаются по порядку записи
        // createsEach — те же creates со списком items: после одиночных, по записи на элемент
        ...(b.creates || b.createsEach ? { creates: [...[b.creates ?? []].flat(), ...[b.createsEach ?? []].flat().map((x     ) => ({ ...x, items: String(x?.items ?? '') }))]
          .map((x     ) => ({ ...x, status: enumVal(x?.status), ...(x?.set && { set: { ...x.set } }) })) } : {}),
      }));

      // --- структурные проверки ---
      const states = agg.fields[agg.stateField]?.values ?? [];
      const where = `${aggModel.name}.${opName}`;
      const branchNode = (b     ) => decNode(op, 'branch', ([o]) => o?.when === b.when && enumVal(o?.to) === b.to);
      if (!cmd.actors.length) report(`${where}: нет @by`, op);
      if (cmd.factory) {
        // фабрика: агрегата ещё нет — статус создания вместо @from; без to — начальный
        for (const k of ['from', 'forbidden', 'otherwise', 'keepStatus', 'timer'])
          if (has(k, op)) report(`${where}: @${k} — у фабрики нет (агрегата ещё нет)`, decNode(op, k));
        if (!cmd.branches && !cmd.to) cmd.to = agg.initial;
        for (const b of cmd.branches ?? []) {
          b.to ??= agg.initial;
          // invokes — по связям параметров (@ref на параметре): после записи нового агрегата, в той же транзакции
        }
      } else {
        if (!cmd.from.length) report(`${where}: нет @from`, op);
        if (!cmd.to && !cmd.branches && !cmd.keepStatus) report(`${where}: нужен @to, @keepStatus или @branch`, op);
      }
      if (cmd.keepStatus && (cmd.to || cmd.branches)) report(`${where}: @keepStatus вместе с @to или @branch`, decNode(op, 'keepStatus'));
      if (cmd.to && cmd.branches) report(`${where}: одновременно @to и @branch`, decNode(op, 'to'));
      (ir.commandSources ??= {})[where] = commandSource(op);
      guardPoints(where, cmd.guards);
      const plan = normalizeCommand(cmd);
      const check = (s        , node     ) => { if (s && !states.includes(s)) report(`${where}: состояние ${s} не принадлежит ${aggModel.name}`, node); };
      // из конечного состояния (явно в @from) — без смены статуса или в другое конечное (Закрыта → Архивирована):
      // назад в работу из конечного нельзя
      const fromTerminal = cmd.from.filter((s        ) => agg.terminal.includes(s));
      if (fromTerminal.length && !cmd.keepStatus) {
        const tos = plan.branches.map(b => b.to);
        for (const s of fromTerminal) for (const t of tos) if (t && !agg.terminal.includes(t))
          report(`${where}: @from(${s}) — ${s} конечное: команда в нём не меняет статус или переводит в конечный, а ${t} — не конечный`, decNode(op, 'from'));
      }
      cmd.from.forEach((s        ) => check(s, decNode(op, 'from')));
      if (cmd.to) check(cmd.to, decNode(op, 'to'));
      Object.keys(cmd.forbidden ?? {}).forEach(s => check(s, decNode(op, 'forbidden', ([st]) => st?.name === s)));
      for (const [index, b] of plan.branches.entries()) {
        const raw = branches?.[index];
        if (raw && b.to) check(b.to, branchNode(b));
        if (cmd.factory && b.invokesEach.length) report(`${where}: invokesEach в фабрике не поддержан (invokes — по связи параметра)`, branchNode(b));
        if (eachesOf(b).some(e => !e.relation || !e.command)) report(`${where}: invokesEach — "связь.Команда" (или #{ command: "связь.Команда", when?, args? })`, branchNode(b));
        if (b.invokes.length) {
          for (const inv of b.invokes) {
            if (!inv.relation || !inv.command) { report(`${where}: invokes — "связь.Команда"`, branchNode(b)); continue; }
            // фабрика: агрегата ещё нет — только связи параметров (@ref на параметре)
            const rel = (cmd.factory ? cmd.relations ?? {} : { ...(agg.relations ?? {}), ...(cmd.relations ?? {}) })[inv.relation];
            if (!rel) report(cmd.factory && agg.relations?.[inv.relation] ? `${where}: invokes «${inv.relation}» — в фабрике только связи параметров (@ref на параметре команды)` : `${where}: нет связи «${inv.relation}»`, branchNode(b));
          }
        }
        for (const cr of createsOf(b)) if (!aggModels.has(cr.aggregate))
          report(`${where}: создаёт неизвестный агрегат ${cr.aggregate}`, branchNode(b));
        // имена созданных (as): идентификатор, разные в ветке, не совпадают со связями и переменными CEL
        const names = createsOf(b).map(cr => cr.as).filter((x)              => x !== undefined);
        for (const nm of names) {
          if (!/^[a-z][A-Za-z0-9]*$/.test(nm)) report(`${where}: creates.as «${nm}» — имя: латиница, с маленькой буквы`, branchNode(b));
          else if (['self', 'input', 'actor', 'now', 'item', 'project'].includes(nm) || { ...agg.relations, ...agg.hasMany, ...cmd.relations }[nm])
            report(`${where}: creates.as «${nm}» — имя занято (переменная CEL или связь)`, branchNode(b));
        }
        if (new Set(names).size !== names.length) report(`${where}: creates.as — имена созданных в ветке повторяются`, branchNode(b));
        // один вид несколько раз — у каждого имя (в then.created — списком, по порядку создания)
        for (const cr of createsOf(b)) if (cr.items === '') report(`${where}: createsEach — нужен список: items: "input.<параметр>", связь или поле-список`, branchNode(b));
        const kinds = createsOf(b).map(cr => cr.aggregate), twice = [...new Set(kinds.filter((k, i) => kinds.indexOf(k) !== i))];
        for (const k of twice) if (createsOf(b).filter(cr => cr.aggregate === k && !cr.as && cr.items === undefined).length > (createsOf(b).some(cr => cr.aggregate === k && cr.items !== undefined) ? 1 : 0))
          report(`${where}: ветка создаёт ${k} несколько раз — дайте каждому имя (as: "…"); в then.created — ${k}: [ … ] по порядку`, branchNode(b));
      }
      agg.commands[opName] = plan;
    }
  }

  // ---------- удаление (@delete) ----------
  // кто ссылается на удаляемую запись — известно, когда прочитаны все агрегаты
  const gone = new Set(deleteCommands(ir).map(d => d.aggregate));
  for (const r of nestedRefs) if (gone.has(r.target)) { const f = ir.types[r.type][r.field]; (f.type === 'list' ? f.of : f).refTo = r.target; }
  for (const d of deleteCommands(ir)) {
    const op = ops.get(`${d.aggregate}.${d.command}`) , at = `${d.aggregate}.${d.command}: @delete`;
    const refs = refsTo(ir, d.aggregate).map(r => `${r.aggregate}.${refText(r.path)}`);
    if (refs.length && !d.inUse) report(`${at} — на ${d.aggregate} ссылаются ${refs.join(', ')}: назовите отказ, когда ссылки есть, — @delete("${d.mode}", <ошибка>)`, decNode(op, 'delete'));
    if (!refs.length && d.inUse) report(`${at} — на ${d.aggregate} никто не ссылается: отказ ${d.inUse} не наступит, уберите его`, decNode(op, 'delete'));
    // способ у агрегата один: от него зависит, что хранит таблица и свободен ли id
    if (d.mode !== deleteCommands(ir).find(x => x.aggregate === d.aggregate) .mode) report(`${at} — у ${d.aggregate} есть и мягкое, и физическое удаление: мягко удалённую запись физически уже не удалить — оставьте одно`, decNode(op, 'delete'));
    if (d.mode !== 'hard') continue;
    if (ir.aggregates[d.aggregate].fields[RECORD_GENERATION]) report(`${d.aggregate}.${RECORD_GENERATION}: имя занято номером создания записи — у агрегата с @delete("hard") в Go есть RecordGeneration: назовите поле иначе`, decNode(op, 'delete'));
    // мягко удалённая запись остаётся строкой и ссылается дальше: стереть то, на что она указывает, база не даст
    const kept = [...new Set(refsTo(ir, d.aggregate).map(r => r.aggregate))].filter(x => x !== d.aggregate && gone.has(x) && !erasable(ir).has(x));
    if (kept.length) report(`${at}("hard") — на ${d.aggregate} ссылаются записи, которые удаляются мягко (${kept.join(', ')}): их строки остаются в базе вместе со ссылкой. Удаляйте физически и их — или ${d.aggregate} тоже мягко`, decNode(op, 'delete'));
  }

  // ---------- представления ----------
  const viewOps = new Map                   (); // "Agg.View" -> операция
  const allCmdNames = new Set(Object.values     (ir.aggregates).flatMap(a => Object.keys(a.commands)));
  const viewNames = new Set        ();
  for (const [t, aggModel] of all('views')) {
    if (t.kind !== 'Interface') continue;
    const agg = ir.aggregates[aggModel.name];
    if (!agg) { report(`@views(${aggModel.name}): это не @aggregate`, t); continue; }
    for (const [vName, op] of t.operations) {
      const where = `${aggModel.name}.${vName}`;
      viewOps.set(where, op);
      doc(where, op);
      if (allCmdNames.has(vName) || viewNames.has(vName)) report(`${where}: имя уже занято командой или другим представлением`, op);
      viewNames.add(vName);
      const fp = [...op.parameters.properties.values()].find(p => isFile(p.type) || has('file', p));
      if (fp) { report(`${where}.${fp.name}: файл принимает команда — у представления такого параметра не бывает`, fp); continue; }
      const v      = { actors: (get('by', op) ?? []).map(name), params: propsOf(op.parameters) };
      for (const [pname, p] of op.parameters.properties) {
        doc(`${where}.${pname}`, p);
        const ref = get('ref', p), refs = get('refs', p);
        if (ref) {
          if (v.params[pname].type !== 'string') { report(`${where}.${pname}: @ref — параметр должен быть string`, p); continue; }
          v.params[pname].type = `ref:${ref.aggregate.name}`;
          (v.relations ??= {})[ref.name] = { aggregate: ref.aggregate.name, param: pname };
        }
        if (refs) {
          if (v.params[pname].type !== 'list' || v.params[pname].of.type !== 'string') { report(`${where}.${pname}: @refs — параметр должен быть string[]`, p); continue; }
          (v.relations ??= {})[refs.name] = { aggregate: refs.aggregate.name, param: pname, many: true };
        }
      }
      for (const a of get('by', op) ?? []) { doc(a.enum.name, a.enum); doc(`${a.enum.name}.${a.name}`, a); }
      if (get('guard', op)) v.guards = get('guard', op).map((g     ) => {
        const x = { expr: g.expr, error: g.error.name, ...(g.name !== undefined ? { name: g.name } : {}) };
        guardNodes.set(x, decNode(op, decOf(g), ([e, , n]) => e === g.expr && n === g.name));
        if (g.first) report(`${where}: @guardFirst — только у команды: у представления нет статуса записи, нужен @guard`, decNode(op, 'guardFirst'));
        return x;
      });
      paramRules(where, op, v);
      guardPoints(where, v.guards);
      if (get('filter', op)) v.filter = get('filter', op);
      v.order = (get('orderBy', op) ?? []).map((f        ) => f.startsWith('-') ? { field: f.slice(1), desc: true } : { field: f });
      // постраничная выдача и счётчик (L-67): параметры after и limit — служебные
      const pg = get('page', op);
      if (pg) {
        if (!(pg.size >= 1 && pg.max >= pg.size && pg.max <= 10000)) report(`${where}: @page(size, max) — 1 ≤ size ≤ max ≤ 10000`, decNode(op, 'page'));
        v.page = { size: pg.size, max: pg.max };
      }
      if (get('count', op)) v.count = true;
      // сортировка по выбору клиента (L-73): поля — как у @orderBy; только со страницами (порядок приходит с запросом страницы)
      const so                       = get('sortable', op);
      if (so) {
        if (!pg) report(`${where}: @sortable — у представления со страницами (@page)`, decNode(op, 'sortable'));
        for (const f of so) {
          const fd = agg.fields[f];
          if (!fd) report(`${where}: @sortable — у ${aggModel.name} нет поля «${f}»`, decNode(op, 'sortable'));
          else if (['list', 'model', 'json'].includes(fd.type) || fd.optional && fd.type === 'boolean') report(`${where}: @sortable «${f}» — сортировать можно по простому полю (необязательное да/нет — нельзя)`, decNode(op, 'sortable'));
        }
        v.sortable = so;
      }
      for (const p of ['after', 'limit', 'sort']) if (v.params[p] && (pg || v.count)) report(`${where}: параметр «${p}» занят постраничной выдачей (@page) — назовите иначе`, op);
      if (!v.actors.length) report(`${where}: нет @by`, op);
      for (const k of ['from', 'to', 'branch', 'effect', 'emits', 'eventField', 'let', 'ensures', 'hold', 'keepStatus', 'delete', 'forbidden', 'otherwise', 'creates', 'timer', 'internalCommand', 'transactional', 'factory', 'httpImpl'])
        if (has(k, op)) report(`${where}: @${k} — у представления нет (оно только читает)`, decNode(op, k));
      // результат — список агрегатов этого вида или проекций (@project)
      const rt      = op.returnType;
      const elem = rt.kind === 'Model' && rt.name === 'Array' ? rt.indexer?.value : undefined;
      const proj = get('project', op);
      const gb                       = get('groupBy', op), tot = get('totals', op);
      if (gb || tot) {
        // сводка (L-74): группы и итоги — строки модели результата
        if (!tot) report(`${where}: @groupBy — вместе с @totals (что считать)`, op);
        if (proj || get('page', op) || get('count', op) || get('sortable', op)) report(`${where}: сводка (@groupBy, @totals) — без @project, @page, @count, @sortable`, op);
        if (elem?.kind !== 'Model' || has('aggregate', elem)) report(`${where}: результат сводки — список модели строки (не агрегата), например CaseFlowRow[]`, op);
        else {
          fieldType(elem);
          // ключ: [имя=]выражение или [имя=]day|month|year|week|quarter(выражение); поле записи (self.x) — колонкой в SQL,
          // иначе (правила, связи, ?:) — выражение, его считает Go
          const fieldsOf = ir.aggregates[aggModel.name]?.fields ?? {};
          const asField = (e        ) => { const f = /^(?:self\.)?(\w+)$/.exec(e)?.[1]; return f && fieldsOf[f] ? f : undefined; };
          const keys = (gb ?? []).map((k        ) => {
            const m = /^\s*(?:([a-zA-Z]\w*)\s*=(?!=)\s*)?([\s\S]+?)\s*$/.exec(k) ;
            const fm = /^(day|month|year|week|quarter)\(([\s\S]+)\)$/.exec(m[2]);
            const inner = (fm ? fm[2] : m[2]).trim(), field = asField(inner);
            const name = m[1] ?? fm?.[1] ?? field ?? /(\w+)$/.exec(/^[\w.]+$/.test(inner) ? inner : '')?.[1];
            if (!name) { report(`${where}: @groupBy «${k}» — задайте имя: "имя=выражение"`, decNode(op, 'groupBy')); return undefined; }
            return { name, ...(field ? { field } : { expr: inner }), ...(fm ? { fn: fm[1] } : {}) };
          }).filter(Boolean);
          // итог: count() | count(условие) | sum|min|max|avg|median(выражение) | avgWeighted(значение, вес)
          const topSplit = (x        ) => { let d = 0; for (let i = 0; i < x.length; i++) { const c = x[i]; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ',' && !d) return [x.slice(0, i).trim(), x.slice(i + 1).trim()]; } return [x.trim()]; };
          const totals = Object.entries     (tot ?? {}).map(([n, e]) => {
            const m = typeof e === 'string' ? /^\s*(count|sum|min|max|avg|median|avgWeighted)\(([\s\S]*)\)\s*$/.exec(e) : null;
            if (!m) { report(`${where}: @totals ${n} — count(), count(условие), sum|min|max|avg|median(выражение), avgWeighted(значение, вес)`, decNode(op, 'totals')); return undefined; }
            const arg = m[2].trim();
            if (m[1] === 'count') return { name: n, fn: 'count', ...(arg ? { cond: arg } : {}) };
            const [v, w] = topSplit(arg);
            if (!v || (m[1] === 'avgWeighted') !== (w !== undefined)) { report(`${where}: @totals ${n} — ${m[1] === 'avgWeighted' ? 'avgWeighted(значение, вес)' : `${m[1]}(выражение)`}`, decNode(op, 'totals')); return undefined; }
            const f = /^self\.(\w+)$/.exec(v)?.[1];
            return { name: n, fn: m[1], ...(f && fieldsOf[f] ? { field: f } : { expr: v }), ...(w !== undefined ? { weight: w } : {}) };
          }).filter(Boolean);
          v.summary = { model: elem.name, keys, totals };
        }
      } else if (proj) {
        const one = rt.kind === 'Model' && rt.name !== 'Array' ? rt : undefined, row = elem ?? one;   // Journey[] — список, Journey — один результат (#25)
        if (row?.kind !== 'Model' || has('aggregate', row)) report(`${where}: @project — результат — модель-проекция (не агрегат): список Journey[] или один Journey`, op);
        else {
          fieldType(row);   // тип проекции — в ir.types
          // строка — расчёт в impl/ целиком: @project("имя(self, input.x)")
          v.projection = typeof proj === 'string' ? { model: row.name, fields: {}, call: proj } : { model: row.name, fields: { ...proj } };
          if (typeof proj === 'string' && !one) report(`${where}: @project("${proj}") — расчёт в impl/ даёт один результат: ${row.name}, а не ${row.name}[]`, decNode(op, 'project'));
          if (one) {
            v.single = true;
            for (const k of ['page', 'count', 'sortable', 'orderBy']) if (get(k       , op)) report(`${where}: @${k} — у представления с одним результатом не бывает (результат ${one.name}, а не ${one.name}[])`, decNode(op, k       ));
          }
        }
      } else {
        const okReturn = rt.kind === 'Intrinsic' && rt.name === 'void' || elem === aggModel;
        if (!okReturn) report(`${where}: результат представления — ${aggModel.name}[] (или проекция с @project)`, op);
      }
      for (const o of v.order) {
        // поле связанной записи (0.17): «связь.поле» по ссылке @ref — без страниц (ключ курсора — в другой таблице)
        const dot = o.field.indexOf('.');
        if (dot > 0) {
          const rn = o.field.slice(0, dot), tf = o.field.slice(dot + 1), r = agg.relations?.[rn], tg = r && ir.aggregates[r.aggregate];
          const tfd = tg?.fields?.[tf];
          if (!r || r.many) report(`${where}: @orderBy «${o.field}» — «${rn}» не связь @ref у ${aggModel.name} (связи: ${Object.entries     (agg.relations ?? {}).filter(([, x]) => !x.many).map(([n]) => n).join(', ') || 'нет'})`, decNode(op, 'orderBy'));
          else if (!tfd || tf.includes('.')) report(`${where}: @orderBy «${o.field}» — у ${r.aggregate} нет поля «${tf}»`, decNode(op, 'orderBy'));
          else if (['list', 'model', 'boolean'].includes(tfd.type) || tfd.type.startsWith('ref:')) report(`${where}: @orderBy «${o.field}» — сортировать можно по простому полю связанной записи (не да/нет)`, decNode(op, 'orderBy'));
          else if (get('page', op)) report(`${where}: @orderBy «${o.field}» — порядок по полю связанной записи пока без @page (курсор страницы — по полям самой записи)`, decNode(op, 'orderBy'));
          else o.rel = { name: rn, field: r.field, aggregate: r.aggregate, target: tf, optional: !!(r.optional || tfd.optional) };
          continue;
        }
        const f = agg.fields[o.field];
        if (!f) report(`${where}: @orderBy — у ${aggModel.name} нет поля «${o.field}»`, decNode(op, 'orderBy'));
        else if (['list', 'model'].includes(f.type) || f.optional && f.type === 'boolean') report(`${where}: @orderBy «${o.field}» — сортировать можно по простому полю (необязательное да/нет — нельзя)`, decNode(op, 'orderBy'));
      }
      (agg.views ??= {})[vName] = v;
    }
  }

  for (const [t] of all('codePattern')) if (!get('dictionary', t)) report(`${(t       ).name}: @codePattern — только у справочника (@dictionary на модели)`, t);
  for (const [t] of all('dictionaryValue')) if (!get('dictionary', (t       ).enum)) report(`${(t       ).enum.name}.${(t       ).name}: @dictionaryValue — только у значений enum с @dictionary`, t);
  for (const f of files) {
    const mine = files.filter(x => x.agg === f.agg);
    if (f.open !== mine[0].open) report(`${f.where}: @file — open у команд ${f.agg} должен быть один: кому открыть файл, решает запись`, f.at);
    if (!f.open) continue;
    const v = ir.aggregates[f.agg].views?.[f.open], ps = Object.values     (v?.params ?? {});
    if (!v) report(`${f.where}: @file — представления «${f.open}» у ${f.agg} нет`, f.at);
    else if (ps.length !== 2 || ps.some(x => x.type !== 'string' || x.optional) || v.projection || v.summary || v.page || v.single || !v.actors.some((a        ) => a !== 'System'))
      report(`${f.where}: @file — open «${f.open}»: нужно представление со списком записей и двумя параметрами-строками: id записи и номер файла`, f.at);
  }
  // внешние правила (@externalRule на op): параметры, описание; вызов — только целиком в @guard
  for (const [t] of all('externalRule')) {
    const op = t             ;
    if (op.kind !== 'Operation') { report('@externalRule — на op: @externalRule op имя(параметры): boolean;', t); continue; }
    // boolean — правило (в @guard); модель — расчёт (в @project представления с одним результатом)
    const rt = op.returnType, model = rt.kind === 'Model' && rt.name !== 'Array' && !has('aggregate', rt) ? rt : undefined, ft = fieldType(rt);
    if (ft.type !== 'boolean' && !(model && ft.type === 'model')) report(`${op.name}: @externalRule — результат boolean (правило для @guard) или модель, не агрегат (расчёт для @project)`, op);
    (ir       ).rules ??= {};
    (ir       ).rules[op.name] = { params: Object.fromEntries([...op.parameters.properties].map(([pn, p]) => [pn, propType(p)])), ...(ft.type === 'model' ? { result: model?.name ?? ft.model } : {}) };
    doc(`rule.${op.name}`, op);
  }
  // справочники: стандартные команды ведения и представление (standard: true — сценарии для них необязательны)
  for (const [n, t] of dicts) {
    const a = ir.aggregates[n], by = [get('dictionary', t).by.name];
    // поля, которые ведёт приложение: все, кроме кода, статуса и полей, заданных моделью (системный справочник)
    const own = Object.fromEntries(Object.entries     (a.fields).filter(([f]) => !['id', 'status', ...(a.dictionary.system ?? [])].includes(f)));
    // встроенные проверки: период действия и формат кода (@codePattern)
    const period = { expr: "!has(input.validFrom) || !has(input.validTo) || input.validFrom <= input.validTo", error: 'DictionaryPeriodInvalid' };
    dictErrors.add('DictionaryPeriodInvalid');
    docs.DictionaryPeriodInvalid ??= DICT.period;
    const pattern = t.kind === 'Model' ? get('codePattern', t) : undefined;
    if (pattern !== undefined) { dictErrors.add('DictionaryCodeInvalid'); docs.DictionaryCodeInvalid ??= DICT.code; }
    const codeGuard = pattern !== undefined ? [{ expr: `input.code.matches('${String(pattern).replaceAll('\\', '\\\\').replaceAll("'", "\\'")}')`, error: 'DictionaryCodeInvalid', param: 'code' }] : [];
    const set = Object.fromEntries(Object.keys(own).map(f => [f, `input.${f}`]));
    // подписи команд: @dictionaryLabels или по умолчанию (на страницах прав, в журнале и истории — не коды команд)
    const dl = get('dictionaryLabels', t) ?? {};
    if (t.kind === 'Model' && dl.title) labels[n] = dl.title;
    for (const k of Object.keys(dl)) if (!['title', 'create', 'update', 'active'].includes(k)) report(`@dictionaryLabels: ключ «${k}» — есть title, create, update, active`, t);
    const add = (cn        , cmd     ) => {
      if (allCmdNames.has(cn) || viewNames.has(cn) || a.commands[cn]) { report(`${n}: имя ${cn} занято — оно нужно стандартной команде справочника`, t); return; }
      a.commands[cn] = normalizeCommand({ ...cmd, standard: true }); ops.set(`${n}.${cn}`, t       ); allCmdNames.add(cn);
      labels[`${n}.${cn}`] ??= cn.startsWith('Create') ? (dl.create ?? 'Добавить значение') : cn.startsWith('Update') ? (dl.update ?? 'Исправить значение') : (dl.active ?? 'Действует / не действует');
      docs[`${n}.${cn}`] ??= cn.startsWith('Create') ? DICT.create
        : cn.startsWith('Update') ? DICT.update
        : DICT.active;
    };
    if (!a.dictionary.enum) add(`Create${n}`, { actors: by, from: [], factory: { id: 'input.code' }, guards: [...codeGuard, period],
      params: { code: { type: 'string', normalize: ['trim'] }, ...structuredClone(own) }, branches: [{ to: 'Active', emits: [], set }] });
    add(`Update${n}`, { actors: by, from: ['Active', 'Inactive'], keepStatus: true, guards: [period], params: structuredClone(own), branches: [{ emits: [], set }] });
    add(`Set${n}Active`, { actors: by, from: ['Active', 'Inactive'], params: { active: { type: 'boolean' } },
      branches: [{ when: 'input.active', to: 'Active', emits: [] }, { when: '!input.active', to: 'Inactive', emits: [] }] });
    const vn = `${n}List`;
    if (allCmdNames.has(vn) || viewNames.has(vn)) report(`${n}: имя ${vn} занято — оно нужно представлению справочника`, t);
    else {
      (a.views ??= {})[vn] = { actors: [...get('dictionary', t).by.enum.members.keys()], params: {}, filter: 'true', order: [{ field: 'sortOrder' }, { field: 'id' }], standard: true };
      viewOps.set(`${n}.${vn}`, t       ); viewNames.add(vn);
      docs[`${n}.${vn}`] ??= DICT.list;
    }
  }
  // декоратор параметра не на параметре команды или представления — не действует: ошибка, а не тишина
  for (const [t, v] of [...all('normalize'), ...all('paramCheck')]) if (!ruledParams.has(t))
    report(`@${Array.isArray(v) ? (typeof v[0] === 'string' ? v[0] : v[0]?.kind) : 'ограничение'} — только у параметра команды или представления (у поля модели и события не действует)`, t);

  // ---------- события и ошибки ----------
  const eventModels = new Map               ();
  for (const [t] of all('event')) {
    const m = t         ;
    ir.events[m.name] = propsOf(m); doc(m.name, t); eventModels.set(m.name, m);
    // @ref на поле события: связанный агрегат в CEL уведомления (@notify)
    for (const [pname, p] of m.properties) {
      if (get('refs', p)) report(`${m.name}.${pname}: @refs у поля события не поддержан (связь уведомления — @ref)`, p);
      // у поля события @ref может быть несколько: один id — разные агрегаты (ребёнок и его учётная запись)
      for (const ref of get('refAll', p) ?? []) {
        if (ir.events[m.name][pname].type !== 'string') { report(`${m.name}.${pname}: @ref — поле должно быть string`, p); continue; }
        if (ref.name === 'event') { report(`${m.name}.${pname}: @ref — имя связи «event» занято данными события`, p); continue; }
        if (ir.eventRelations?.[m.name]?.[ref.name]) { report(`${m.name}.${pname}: @ref — связь «${ref.name}» у события уже есть`, p); continue; }
        ((ir.eventRelations ??= {})[m.name] ??= {})[ref.name] = { aggregate: ref.aggregate.name, field: pname, ...(p.optional ? { optional: true } : {}) };
      }
    }
  }
  // ---------- сообщения других сервисов (@message): кто их принимает — профиль, events.consume ----------
  for (const [t] of all('message')) {
    const m = t         ;
    if (has('event', m) || has('aggregate', m)) { report(`${m.name}: @message — отдельная модель, не событие и не агрегат`, m); continue; }
    (ir.messages ??= {})[m.name] = propsOf(m); doc(m.name, m);
  }
  // ---------- уведомления: @notify / @unnotify на событии ----------
  for (const [dec, keys, need] of [['notify', ['when', 'to', 'text', 'link', 'key', 'class'], ['to', 'text']], ['unnotify', ['when', 'key'], ['key']]]         )
    for (const [t, list] of all(dec)) {
      const m = t         ;
      if (!has('event', m)) { report(`${m.name}: @${dec} — только у события (@event)`, m); continue; }
      for (const o of list         ) {
        // значения перечислений внутри (class: NotificationClass.Critical) — по имени: сами объекты циклические
        const key = (v     ) => JSON.stringify(v, (_k, x) => (x?.valueKind === 'EnumValue' ? `${x.value.enum.name}.${x.value.name}` : x));
        const node = decNode(m, dec, ([x]) => key(x) === key(o));
        const bad = Object.keys(o ?? {}).filter(k => !(keys                     ).includes(k));
        if (bad.length) report(`${m.name}: @${dec} — неизвестные ключи: ${bad.join(', ')} (есть: ${keys.join(', ')})`, node);
        // class — значение перечисления модели (NotificationClass.Critical) или строка: не CEL
        let cls                                         = {};
        if (o?.class !== undefined) {
          if (o.class?.valueKind === 'EnumValue') cls = { class: o.class.value.name, classEnum: o.class.value.enum.name };
          else if (typeof o.class === 'string' && /^[A-Za-z][\w-]*$/.test(o.class)) cls = { class: o.class };
          else report(`${m.name}: @notify — class: значение перечисления (NotificationClass.Critical) или слово латиницей`, node);
          if (cls.classEnum) { const en = o.class.value.enum; fieldType(en); }
        }
        const miss = need.filter(k => typeof o?.[k] !== 'string');
        if (miss.length) { report(`${m.name}: @${dec} — нужны ${miss.join(', ')} (CEL строкой)`, node); continue; }
        (ir[dec] ??= []).push({ event: m.name, ...Object.fromEntries(keys.filter(k => k !== 'class' && typeof o[k] === 'string').map(k => [k, o[k]])), ...cls, _node: node });
      }
    }
  for (const ns of program.getGlobalNamespaceType().namespaces.values())
    for (const m of ns.models.values()) if (isErrorModel(program, m)) { ir.errors.push(m.name); doc(m.name, m); }
  for (const e of dictErrors) if (!ir.errors.includes(e)) ir.errors.push(e);
  for (const e of fileErrors) if (!ir.errors.includes(e)) { ir.errors.push(e); labels[e] = FILE_ERRORS[e]; }   // своя @error — со своей подписью
  // enum ролей (@by): в Go это domain.Role — имя Actor занято структурой «кто выполняет»
  const byMembers = [...[...ops.values(), ...viewOps.values()].flatMap(op => get('by', op) ?? []), ...[...aggModels.values()].flatMap(m => get('readBy', m) ?? []), ...dictBy];
  const roleEnums = new Set(byMembers.map((a     ) => a.enum.name));
  if (roleEnums.size > 1) report(`@by: роли из разных enum (${[...roleEnums].join(', ')}) — нужен один`, program.getGlobalNamespaceType());
  if (roleEnums.size) {
    ir.roleEnum = [...roleEnums][0];
    ir.roles = [...byMembers[0].enum.members.keys()];   // все роли (actor.role в CEL)
  }
  // участники — из @by команд и представлений и из @readBy (роль, которая только читает по id, — тоже участник)
  // (в конце, после ролей из @by: порядок ролей — часть контракта API, X-Actor)
  // имена, которые занимает сгенерированный Go (пакет domain): агрегат, модель или enum с таким именем не соберётся
  const GO_RESERVED = ['Service', 'Store', 'UnitOfWork', 'Effects', 'Rules', 'Journal', 'MemStore', 'Notifications', 'Numbers', 'Outbox', 'Subscribers', 'TimeZone'];
  for (const n of [...Object.keys(ir.aggregates), ...Object.keys(ir.types ?? {}), ...Object.keys(ir.enums ?? {})])
    if (GO_RESERVED.includes(n)) problems.push({ message: `${n}: имя занято сгенерированным кодом (domain.${n}) — назовите иначе (например, ${n === 'Service' ? 'PriceItem' : n + 'Item'})`, target: undefined });
  // имена методов сервиса (20, R05) — после IR, с профилем: go-names.ts (compile-model.ts)
  // @ref на enum — только на системный справочник этого enum
  for (const [an, a] of Object.entries     (ir.aggregates))
    for (const [where, r] of [...Object.entries     (a.relations ?? {}).map(([rn, r]) => [`${an}.${r.field}`, r]),
      ...Object.entries     (a.commands).flatMap(([cn, c]) => Object.values     (c.relations ?? {}).map(r => [`${an}.${cn}.${r.param}`, r]))]                   ) {
      if (!r.enum) continue;
      const dn = Object.keys(ir.aggregates).find(n => { const d = ir.aggregates[n].dictionary; return d?.enum && [d.enum, ...(d.enums ?? [])].includes(r.enum); });
      if (!dn) problems.push({ message: `${where}: @ref(${r.enum}) — у ${r.enum} нет системного справочника (@dictionary на enum)`, target: undefined });
      else r.aggregate = dn;
    }
  // Одна единица — один масштаб (06): по эффективному типу каждого места, где единица получает масштаб, — скаляра
  // с @unit или @scale (единица и масштаб по цепочке: наследник Money получает RUB) и поля или параметра с @scale
  // поверх типа с единицей. Нет @scale — целые единицы, а не «неизвестно». Конфликт — с обоими местами, в любом
  // порядке объявления; значения не пересчитываются.
  const unitScale = new Map                                                   ();
  const scaleText = (n                    ) => (n === undefined ? 'без @scale (целые)' : `@scale(${n})`);
  const unitAt = (u        , scale                    , at        , node     ) => {
    const seen = unitScale.get(u);
    if (!seen) { unitScale.set(u, { scale, at }); return; }
    if (seen.scale !== scale) report(`единица «${u}»: ${at} — ${scaleText(scale)}, а ${seen.at} — ${scaleText(seen.scale)}: одна единица — один масштаб (сохранённые значения не пересчитываются: выберите масштаб, в котором они записаны, или другую единицу)`, node);
  };
  // @scale(n): только целое поле (int16/int32/int64, не список), n — от 1 до 6
  for (const [t, n] of all('scale')) {
    const p      = t, scalar = p.kind === 'Scalar', ty = scalar ? p : p.type, at = scalar ? `scalar ${p.name}` : `${p.model?.name ? p.model.name + '.' : ''}${p.name}`;
    if (!intBase(ty)) report(`${at}: @scale — только у целого ${scalar ? 'типа' : 'поля'} (int32, int64), не у ${(scalar ? ty.baseScalar?.name : ty?.name) ?? ty?.kind}`, decNode(t, 'scale'));
    if (!Number.isInteger(n) || n < 1 || n > 6) report(`${at}: @scale(${n}) — знаков после запятой от 1 до 6`, decNode(t, 'scale'));
    // поле своего типа с @scale: тот же n — можно (повтор), другой — ошибка
    const own = !scalar && ty?.kind === 'Scalar' ? fieldType(ty).scale : undefined;
    if (own !== undefined && own !== n) report(`${at}: @scale(${n}) — у типа ${ty.name} @scale(${own}): масштаб задаёт тип`, decNode(t, 'scale'));
    // масштаб единицы у наследника скаляра и у поля поверх типа с единицей (тип без своего масштаба)
    else if (intBase(ty)) {
      const u = ty?.kind === 'Scalar' ? fieldType(ty).unit : undefined;
      if (u !== undefined && (!scalar ? own === undefined : get('unit', p) === undefined)) unitAt(u, scalar ? fieldType(p).scale : n, at, decNode(t, 'scale'));
    }
  }
  // @unit: только на скаляре поверх целого
  for (const [t, u] of all('unit')) {
    const s      = t;
    if (!intBase(s)) { report(`scalar ${s.name}: @unit — только у скаляра поверх целого (scalar ${s.name} extends int64)`, decNode(t, 'unit')); continue; }
    if (typeof u !== 'string' || !/^\S(.*\S)?$/.test(u)) { report(`scalar ${s.name}: @unit — имя единицы непустой строкой`, decNode(t, 'unit')); continue; }
    unitAt(u, fieldType(s).scale, `scalar ${s.name}`, decNode(t, 'unit'));
  }
  // @bigint: только int64 (свой скаляр поверх него) — у поля, параметра или списка таких целых
  for (const [t] of all('bigint')) {
    const p      = t, scalar = p.kind === 'Scalar', ty = scalar ? p : p.type?.kind === 'Model' && p.type.indexer && p.type.name === 'Array' ? p.type.indexer.value : p.type;
    const at = scalar ? `scalar ${p.name}` : `${p.model?.name ? p.model.name + '.' : ''}${p.name}`;
    if (intBase(ty)?.name !== 'int64') report(`${at}: @bigint — только у целого int64 (или своего скаляра поверх int64, списка таких целых), не у ${(scalar ? intBase(ty)?.name ?? ty.baseScalar?.name : intBase(ty)?.name ?? ty?.name) ?? ty?.kind}`, decNode(t, 'bigint'));
  }
  // @serverSet: только параметр команды; в теле @httpImpl такого поля быть не может — его прислал бы клиент
  {
    const params = new Map                 ([...ops].flatMap(([key, op]) => [...op?.parameters?.properties.values() ?? []].map(p => [p, `${key}.${p.name}`]         )));
    for (const [t] of all('serverSet')) if (!params.has(t)) report(`${(t       ).name}: @serverSet — только у параметра команды`, decNode(t, 'serverSet'));
    for (const [key, op] of ops) {
      const [an, cn] = key.split('.'), body = ir.aggregates[an]?.commands[cn]?.httpBody, bodyFields = body ? ir.types[body] : undefined;
      for (const p of op?.parameters?.properties.values() ?? []) if (has('serverSet', p) && bodyFields && Object.hasOwn(bodyFields, p.name))
        report(`${key}.${p.name}: значение ставит сервер (@serverSet), а тело ${body} принимает его от клиента — уберите поле из ${body}`, decNode(p, 'serverSet'));
    }
  }
  for (const [t] of all('editable')) if (![...dictEditable].includes(t)) report(`${(t       ).name}: @editable — только у поля модели fields системного справочника`, t);

  markEventParams(ir);

  // creates задаёт обязательные поля без нулевого значения: enum и ссылку ("" — не значение enum и не id) —
  // через set, link, copy или одноимённый параметр эффекта агента (не фабрики; поле пишет код impl/, R17); иначе Go
  // откажет на проверке созданного
  for (const [an, a] of Object.entries     (ir.aggregates)) for (const [cn, c] of Object.entries     (a.commands)) for (const b of branchesOf(c)) for (const cr of createsOf(b)) {
    const t = ir.aggregates[cr.aggregate];
    if (!t) continue;
    for (const [f, fd] of Object.entries     (t.fields)) {
      if (fd.optional || f === 'id' || f === t.stateField || !(fd.type === 'enum' || String(fd.type).startsWith('ref:'))) continue;
      // одноимённый параметр: у команды с хуком (impl/ получает вход и созданную запись) поле может заполнить хук —
      // даже если параметр участвует в CEL (R24); без хука параметр сам ничего не пишет (R17)
      const given = f in (cr.set ?? {}) || cr.link === f || (cr.copy ?? []).includes(f) || (!c.factory && c.params?.[f] && agentParams(c).length > 0);
      if (!given) problems.push({ message: `${an}.${cn}: ${cr.aggregate} создаётся без обязательного поля «${f}» (${fd.type === 'enum' ? `значение ${fd.enum}` : 'ссылка'}) — задайте его в set: пустого значения у него нет`, target: ops.get(`${an}.${cn}`) });
    }
    // copy — одноимённое поле как есть: тот же тип, единица, масштаб и вид ссылки (как запись значения в поле)
    for (const f of cr.copy ?? []) {
      const from = a.fields[f], to = t.fields[f], at = `${an}.${cn}: copy ${f}`;
      const say = (m        ) => problems.push({ message: `${at}: ${m}`, target: ops.get(`${an}.${cn}`) });
      if (!from || !to) { say(`нет поля ${!from ? `${an}.${f}` : `${cr.aggregate}.${f}`}`); continue; }
      // тип целиком, рекурсивно по элементам списка: конкретная модель, enum, вид ссылки (R06) — в Go одно и то же поле
      // копируется как есть (*Clone(&x.f)), иначе не соберётся
      const shape = (x     )         => x.type === 'list' ? `${shape(x.of)}[]` : x.type === 'model' ? x.model : x.type === 'enum' ? x.enum : String(x.type);
      const unit = (x     )                     => (x.type === 'list' ? unit(x.of) : x.unit), scale = (x     )                     => (x.type === 'list' ? scale(x.of) : x.scale);
      if (shape(from) !== shape(to)) say(`${an}.${f} — ${shape(from)}, а ${cr.aggregate}.${f} — ${shape(to)}`);
      else if (unit(from) && unit(to) && unit(from) !== unit(to)) say(`${an}.${f} в ${unit(from)}, а ${cr.aggregate}.${f} — в ${unit(to)}`);
      else if ((scale(from) ?? 0) !== (scale(to) ?? 0)) say(`${an}.${f} — ${scale(from) ? `@scale(${scale(from)})` : 'без @scale'}, а ${cr.aggregate}.${f} — ${scale(to) ? `@scale(${scale(to)})` : 'без @scale'}: значение не пересчитывается`);
      // обязательность — в обе стороны: copy переносит значение как есть (R06); преобразование — явным set
      else if (from.optional && !to.optional) say(`${an}.${f} необязательное, а ${cr.aggregate}.${f} — обязательное: задайте его в creates.set значением и на случай, когда его нет (has(self.${f}) ? self.${f} : …), вместо copy`);
      // в необязательное — только если в Go то же представление: список и Record<unknown> без указателя (nil — нет значения, R23)
      else if (!from.optional && to.optional && !(from.type === 'list' || from.type === 'json')) say(`${an}.${f} обязательное, а ${cr.aggregate}.${f} — необязательное: задайте его в creates.set (${f}: "self.${f}") вместо copy`);
    }
  }
  ir.actors = [...new Set([...Object.values     (ir.aggregates).flatMap(a =>
    [...Object.values     (a.commands), ...Object.values     (a.views ?? {})].flatMap(c => c.actors)),
    ...Object.values     (ir.aggregates).flatMap(a => a.read?.actors ?? [])])];

  for (const [aName, a] of Object.entries     (ir.aggregates))
    for (const [cName, c] of Object.entries     (a.commands)) {
      const op = ops.get(`${aName}.${cName}`) ;
      const simple = !get('branch', op);
      for (const b of c.branches) {
        for (const { event: e, created } of branchEmissions(aName, b)) if (!ir.events[e])
          report(`${aName}.${cName}: неизвестное событие ${e}`,
            simple ? decNode(op, created ? 'creates' : 'emits') : decNode(op, 'branch', ([o]) => o?.emits?.includes(e) || [o?.creates, o?.createsEach].flat().some((x     ) => x?.emits?.includes(e))));
        for (const inv of b.invokes ?? []) {
          const rel = { ...(a.relations ?? {}), ...(c.relations ?? {}) }[inv.relation];
          if (rel && ir.aggregates[rel.aggregate] && !ir.aggregates[rel.aggregate].commands[inv.command])
            report(`${aName}.${cName}: у ${rel.aggregate} нет команды ${inv.command}`, decNode(op, 'branch', ([o]) => o?.when === b.when));
        }
      }
    }

  // ---------- @timer(#{ view, every, at }): проход генерируется — представление того же агрегата, для System ----------
  for (const [aName, a] of Object.entries     (ir.aggregates)) for (const [cName, c] of Object.entries     (a.commands)) {
    const tr = c.timerRun;
    if (!tr) continue;
    const node = ops.get(`${aName}.${cName}`) , where = `${aName}.${cName}: @timer`;
    const v = a.views?.[tr.view];
    if (typeof tr.view !== 'string' || !v) report(`${where} — view: представление ${aName} («кому пора»), а не ${tr.view}`, decNode(node, 'timer'));
    else {
      if (!v.actors.includes('System')) report(`${where} — представление ${tr.view} читает система: добавьте System в его @by`, decNode(node, 'timer'));
      if (Object.values     (v.params ?? {}).some(p => !p.optional)) report(`${where} — у представления ${tr.view} обязательные параметры: проходу их взять неоткуда`, decNode(node, 'timer'));
      if (v.projection || v.summary) report(`${where} — представление ${tr.view} должно давать записи ${aName} целиком (без @project и сводки)`, decNode(node, 'timer'));
    }
    if (!['minute', 'hour', 'day'].includes(tr.every)) report(`${where} — every: minute, hour или day`, decNode(node, 'timer'));
    if (tr.at !== undefined && (tr.every !== 'day' || typeof tr.at !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(tr.at))) report(`${where} — at: "ЧЧ:ММ" и только при every: "day"`, decNode(node, 'timer'));
    if (!c.actors.includes('System')) report(`${where} — проход выполняет система: добавьте System в @by`, decNode(node, 'timer'));
    if (Object.values     (c.params ?? {}).some(p => !p.optional)) report(`${where} — у команды обязательные параметры: проходу их взять неоткуда (пишите проход в impl/)`, decNode(node, 'timer'));
    if (c.factory) report(`${where} — у фабрики прохода нет: команда — над записью из представления`, decNode(node, 'timer'));
  }

  // ---------- @rule: имена условий -> выражения (исходный текст — в ir.exprSrc для читаемого вида) ----------
  for (const [aName, a] of Object.entries     (ir.aggregates)) {
    const rules        = a.rules ?? {};
    const m = aggModels.get(aName) ;
    const taken = new Set(['self', 'input', 'actor', 'item', ...Object.keys(a.relations ?? {}), ...Object.keys(a.hasMany ?? {}),
      ...Object.values     (a.commands).flatMap(c => Object.keys(c.relations ?? {})), ...Object.values     (a.views ?? {}).flatMap(v => Object.keys(v.relations ?? {}))]);
    for (const rn of Object.keys(rules)) {
      const node = decNode(m, 'rule', ([n]) => n === rn);
      if (!/^[a-z][A-Za-z0-9]*$/.test(rn)) report(`${aName}: @rule «${rn}» — имя: латиница с маленькой буквы (как у поля)`, node);
      if (taken.has(rn)) report(`${aName}: @rule «${rn}» — имя занято (self, input, actor, item или связь)`, node);
    }
    // Все определения, а не только используемые: иначе дубль молча терялся (оставалось последнее), а ошибка
    // в неиспользуемом правиле впервые появлялась в diff или parity, которые разбирают все правила.
    const ruleNodes = ((m       ).decorators ?? []).filter((d     ) => d.decorator.name === 'rule' && d.node)
      .sort((x     , y     ) => x.node.pos - y.node.pos);
    const byName = new Map               ();
    for (const d of ruleNodes) { const n = d.args[0]?.jsValue; if (typeof n === 'string') byName.set(n, [...(byName.get(n) ?? []), d.node]); }
    for (const [rn, nodes] of byName) if (nodes.length > 1) for (const n of nodes)
      report(`${aName}: @rule «${rn}» объявлено ${nodes.length} раза — оставьте одно определение`, n);
    const refsOf = new Map                  ();
    for (const [rn, r] of Object.entries(rules)) {
      try { refsOf.set(rn, [...new Set(freeIdentifiers(r.expr).map(x => x.name).filter(x => Object.hasOwn(rules, x)))]); }
      catch (e     ) { report(`${aName}: @rule «${rn}» — ошибка в выражении CEL «${r.expr}»: ${e.message}`, placeIn(decNode(m, 'rule', ([n]) => n === rn), r.expr, r.expr)); }
    }
    // цикл — с путём, один раз на цикл, даже если правило нигде не используется
    const state = new Map                         (), cycles = new Set        ();
    const visit = (rn        , path          ) => {
      if (state.get(rn) === 'done') return;
      if (state.get(rn) === 'open') {
        const loop = [...path.slice(path.indexOf(rn)), rn], key = [...loop.slice(0, -1)].sort().join(',');
        if (!cycles.has(key)) { cycles.add(key); report(`${aName}: @rule «${rn}» ссылается на себя (${loop.join(' → ')})`, decNode(m, 'rule', ([n]) => n === rn)); }
        return;
      }
      state.set(rn, 'open');
      for (const next of refsOf.get(rn) ?? []) visit(next, [...path, rn]);
      state.set(rn, 'done');
    };
    for (const rn of Object.keys(rules)) visit(rn, []);
    for (const [rn, r] of Object.entries(rules)) ruleText.set(`${aName}.${rn}`, r.expr);
    if (!Object.keys(rules).length || cycles.size) continue;   // цикл уже показан: раскрытие дало бы ту же ошибку ещё раз
    const src                         = {};
    try {
      const rule = (e        ) => {
        const x = expandRules(e, rules);
        if (x !== e) { src[x] = e; srcOf.set(x, e); }
        return x;
      };
      mapExprs(a, rule);
      // @ensures — не выражение исполнения команды (не входит в её чтения), но правила в нём — те же
      for (const c of Object.values     (a.commands)) for (const e of c.ensures ?? []) e.expr = rule(e.expr);
    } catch (e     ) { report(`${aName}: ${e.message}`, m); }
    if (Object.keys(src).length) (ir.exprSrc ??= {})[aName] = src;
  }

  // ---------- @let: локальные значения команды -> выражения в её CEL (как @rule: всё в команде — по состоянию до
  // неё, поэтому значение в каждом месте одно и то же; невыбранная ветка его не вычисляет). Само выражение — в cmd.lets
  // (с раскрытыми @rule): его тип проверяется отдельно, в месте `<команда>.@let.<имя>` (expr-scope.ts) ----------
  for (const [aName, a] of Object.entries     (ir.aggregates)) for (const [cName, c] of Object.entries     (a.commands)) {
    const lets        = c.lets ?? {};
    if (!Object.keys(lets).length) continue;
    const op = ops.get(`${aName}.${cName}`) , where = `${aName}.${cName}`;
    const taken                                                  = [
      ['поле', a.fields], ['параметр', c.params], ['связь', { ...a.relations, ...a.hasMany, ...c.relations }],
      ['@rule', a.rules], ['@derived', a.derived]];
    for (const ln of Object.keys(lets)) {
      const node = letNode(op, ln);
      if (!/^[a-z][A-Za-z0-9]*$/.test(ln)) report(`${where}: @let «${ln}» — имя: латиница с маленькой буквы (как у поля)`, node);
      if (['self', 'result', 'input', 'actor', 'now', 'item', 'event'].includes(ln)) report(`${where}: @let «${ln}» — имя занято (self, result, input, actor, now, item, event)`, node);
      for (const [kind, names] of taken) if (names && Object.hasOwn(names, ln)) report(`${where}: @let «${ln}» — имя занято: ${kind} «${ln}»`, node);
      for (const fn of Object.keys((ir       ).rules ?? {})) if (new RegExp(`\\b${fn}\\s*\\(`).test(lets[ln].expr))
        report(`${where}: @let «${ln}» — внешнее правило ${fn}() вызывают в @guard, а не в @let`, node);
      // @rule в @let — раскрываются, как везде
      try {
        const x = expandRules(lets[ln].expr, a.rules ?? {});
        if (x !== lets[ln].expr) { srcOf.set(x, lets[ln].expr); (lets[ln]       ).src = lets[ln].expr; lets[ln].expr = x; }
      } catch (e     ) { report(`${where}: ${e.message}`, node); }
    }
    // цикл — с путём, у первого в нём
    for (const ln of Object.keys(lets))
      try { expandRules(ln, lets, [], '@let'); } catch (e     ) { report(`${where}: ${e.message}`, letNode(op, ln)); }
    if (problems.length) continue;
    // поле целиком (input.note, self.x, связь.поле) — без скобок: has(note) -> has(input.note)
    const bare = (x        ) => /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)+$/.test(x);
    // как написано — у самой команды: одинаковый раскрытый текст в другом месте агрегата (фильтр представления)
    // не должен показываться именем значения этой команды
    const src                         = {};
    // значение из других значений (цикла нет — проверено): в cmd.lets — тоже раскрытое
    const written = Object.fromEntries(Object.entries(lets).map(([n, l]) => [n, l.expr]));
    for (const [ln, l] of Object.entries(lets)) {
      const x = expandRules(written[ln], lets, [ln], '@let', bare);
      // как написано — у самого значения: тот же раскрытый текст в проверке команды показывается названием
      if (x !== written[ln]) { (l       ).src ??= written[ln]; srcOf.set(x, (l       ).src); l.expr = x; }
    }
    try {
      visitCommand(c, e => {
        if (typeof e !== 'string') return e;
        const x = expandRules(e, lets, [], '@let', bare);
        if (x !== e) { src[x] = orig(e); srcOf.set(x, orig(e)); }
        return x;
      });
      for (const en of c.ensures ?? []) {
        const x = expandRules(en.expr, lets, [], '@let', bare);
        if (x !== en.expr) { src[x] = orig(en.expr); srcOf.set(x, orig(en.expr)); en.expr = x; }
      }
    } catch (e     ) { report(`${where}: ${e.message}`, op); }
    if (Object.keys(src).length) c.letSrc = src;
  }

  // ---------- CEL: типы и поля проверяются тем же транслятором, что генерирует Go ----------
  if (!problems.length) {
    const cg = createCelGo(withInputs(ir), pascal);
    let hint = (e        ) => e;
    let owner = '', command                    ;   // чьи выражения проверяются: @rule агрегата и @let команды
    const at = sitesAt(ir);
    // место выражения: область имён, ожидаемый тип и проверенное снаружи условие — из expr-scope.ts
    // ссылка известного вида пишется в ссылку на другой агрегат: откуда (значение) → куда (место по сайту)
    // path — место внутри значения: «[].amount» (поле элемента списка)
    const destOf = (site        , path = '')         => {
      let m                         ;
      if ((m = site.match(/\.@eventField\.(\w+)\.(\w+)$/))) return `поле ${m[2]}${path} события ${m[1]}`;
      if ((m = site.match(/^(\w+)\.\w+(?:#\d+)?\.creates#\d+\.set\.(\w+)$/))) return `поле ${m[2]}${path} создаваемой записи`;
      if ((m = site.match(/\.(invokes|invokesEach)#\d+\.args\.(\w+)$/))) return `параметр ${m[2]}${path} вызова`;
      if ((m = site.match(/\.set\.(\w+)$/))) return `поле ${m[1]}${path}`;
      return path ? `назначение ${path}` : 'назначение';
    };
    const celAt = (s            , node     , want         ) => {
      try {
        const { type } = cg.translate(s.expr, s.scope, s.want, s.assume);
        if (s.want && s.site.includes('.@eventField.') && fullInt(type) && !fullInt(s.want))
          report(`${s.site}: «${s.expr}» передаёт весь диапазон int64, добавьте @bigint на поле события`, node);
      }
      catch (e     ) {
        if (e instanceof KindMismatch) {
          const op = s.owner.kind === 'command' ? `${s.owner.aggregate}.${s.owner.name}: ` : '';
          return report(`${op}${e.value}, а ${destOf(s.site, e.path)} ${e.wants}`, placeIn(node, orig(s.expr), s.expr, (e       ).at));
        }
      }
      celCheck(s.expr, s.scope, node, want ?? (s.want && cg.goOf(s.want)), s.want, s.assume);
    };
    const celCheck = (expr        , scope       , node     , want         , wantT    , assume         ) => {
      try {
        const t = cg.translate(expr, scope, wantT, assume);
        if (want && cg.goOf(t.type) !== want && want !== '*' + cg.goOf(t.type)) report(`CEL «${expr}»: ожидался ${want}, получено ${cg.goOf(t.type)}`, placeIn(node, orig(expr), expr));
      } catch (e     ) { celProblem(e, expr, node, hint, { cg, scope, owner, command }); }
    };
    for (const [aName, a] of Object.entries     (ir.aggregates)) {
      const m = aggModels.get(aName) ;
      owner = aName; command = undefined;

      // связь в @derived (и @invariant) — понятной ошибкой: они вычисляются без хранилища
      const noRels = (e        ) => {
        const v = e.match(/неизвестная переменная «(\w+)»/)?.[1];
        return v && (a.relations?.[v] || a.hasMany?.[v]) ? `${aName}: «${v}» — связь: в @derived и @invariant связи недоступны (вычисляются без хранилища); правило по связям — @rule или выражение в команде, представлении, @notify` : e;
      };
      hint = noRels;
      for (const inv of a.invariants) celAt(at(`${aName}.@invariant.${inv.id}`, inv.expr), decNode(m, 'invariant', ([id]) => id === inv.id));
      (a.uniqueBy ?? []).forEach((u     , i        ) => { if (u.when) celAt(at(`${aName}.@uniqueBy#${i}.when`, u.when), decNode(m, 'uniqueBy')); });
      (a.indexes ?? []).forEach((x     , i        ) => { if (x.when) celAt(at(`${aName}.@indexBy#${i}.when`, x.when), decNode(m, 'indexBy')); });
      for (const [d, e] of Object.entries        (a.derived ?? {})) celAt(at(`${aName}.@derived.${d}`, e), decNode(m, 'derived', ([n]) => n === d));
      hint = (e        ) => e;
      for (const [cName, c] of Object.entries     (a.commands)) {
        const op = ops.get(`${aName}.${cName}`) , op0 = `${aName}.${cName}`;
        const before = problems.length;
        command = cName;
        // фабрика: self нет (агрегат ещё создаётся), связи — только по параметрам; creates видит self — новый агрегат
        // @hasMany — только чтение, по состоянию до команды (в фабрике агрегата ещё нет — и связанных с ним тоже)
        for (const rn of Object.keys(c.relations ?? {})) if (a.hasMany?.[rn]) report(`${aName}.${cName}: связь параметра «${rn}» — имя уже занято @hasMany агрегата`, op);
        const selfHint = (e        ) => c.factory && e.includes('неизвестная переменная «self»') ? `${aName}.${cName}: в фабрике нет self — агрегат ещё создаётся (поля — из input; self — новый агрегат после set — есть только в creates и invokes)`
          : e.includes('неизвестная переменная «result»') ? `${aName}.${cName}: result — запись после команды: только в @ensures (в @guard, when, @effect и @let — состояние до команды, self)` : e;
        // result — имя записи после команды в @ensures: у команды с постусловием параметр или связь так не называются
        if (c.ensures?.length) for (const [kind, names] of [['параметр', c.params], ['связь', { ...a.relations, ...a.hasMany, ...c.relations }]]         )
          if (names && Object.hasOwn(names, 'result')) report(`${aName}.${cName}: ${kind} «result» — имя занято записью после команды (@ensures): переименуйте`, op);
        hint = selfHint;
        for (const [gi, g] of (c.guards ?? []).entries()) {
          const node = g.param ? op : decNode(op, decOf(g), ([e]) => e === orig(g.expr));
          const rc = ruleCall(ir, g.expr);
          if (!rc) { celAt(at(`${op0}.@guard#${gi}`, g.expr), node); continue; }
          if ((ir       ).rules[rc.name].result) { report(`${aName}.${cName}: ${rc.name}() — расчёт, а не правило: результат ${(ir       ).rules[rc.name].result}, его отдаёт @project("${rc.name}(…)") представления`, node); continue; }
          // внешнее правило: аргументы — по типам параметров op
          const rp = Object.entries     ((ir       ).rules[rc.name].params);
          if (rc.args.length !== rp.length) report(`${aName}.${cName}: ${rc.name}() — ${rp.length} аргумент(ов): ${rp.map(([pn]) => pn).join(', ')}`, node);
          else rc.args.forEach(e => celAt(at(`${op0}.@guard#${gi}`, e), node));
        }
        if (c.factory?.id) celAt(at(`${op0}.@factory.id`, c.factory.id), decNode(op, 'factory'));
        // @ensures: bool по self (до), result (после), input, actor, now; связей нет
        for (const e of c.ensures ?? []) {
          const nodes = decNodes(op, 'ensures', e.id);
          hint = (m        ) => {
            const step = m.match(/(«[\w.]+» — переход по связи .*)$/)?.[1];
            if (step) return `${aName}.${cName}: @ensures «${e.id}» — ${step}`;
            const v = m.match(/неизвестная переменная «(\w+)»/)?.[1];
            return v && (relsOf(a, c)[v] || a.hasMany?.[v] || c.relations?.[v]) ? `${aName}.${cName}: @ensures «${e.id}» — «${v}» — связь: в постусловии только сама запись (self — до команды, result — после), input, actor, now и @let без связей`
              : v === 'self' && c.factory ? `${aName}.${cName}: @ensures «${e.id}» — в фабрике self нет (записи до команды не было): только result` : m;
          };
          celAt(at(`${op0}.@ensures.${e.id}`, e.expr), nodes[0] ?? op);
          hint = selfHint;
        }
        // @hold: одиночная связь, которую команда читает и сама не запирает вызовом
        const deps = c.hold && commandDependencies(c), held = new Set        ();
        for (const h of c.hold ?? []) {
          const node = decNode(op, 'hold'), say = (m        ) => report(`${aName}.${cName}: @hold «${h}» — ${m}`, node), r = relOrMany(a, c, h);
          if (held.has(h)) say('задано дважды');
          else if (!r || c.factory && !c.relations?.[h]) say(`нет такой связи (@ref ${c.factory ? 'параметра' : 'команды или агрегата'})`);
          else if (r.many || r.hasMany) say('это список: держать можно одну связанную запись (@ref)');
          else if (deps .invoked.has(h)) say('не нужен: команда вызывает команду этой записи (invokes) и уже заперла её');
          else if (!deps .loads.has(h)) say('команда эту запись не читает: держать нечего');
          held.add(h);
        }
        if (c.hold && !c.hold.length) report(`${aName}.${cName}: @hold — назовите связь: @hold("clinic")`, decNode(op, 'hold'));
        // @let: тип выводится из выражения; необязательное значение — только поле целиком (has(имя) при использовании)
        for (const [ln, l] of Object.entries     (c.lets ?? {})) {
          const node = letNode(op, ln), s = at(`${op0}.@let.${ln}`, l.expr);
          try {
            const t = cg.translate(s.expr, s.scope);
            if (t.type.k === 'ptr' && !/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)+$/.test(l.expr.trim()))
              report(`${aName}.${cName}: @let «${ln}» — необязательное значение: только поле целиком (input.note), иначе задайте значение по умолчанию через has()`, node);
          } catch (e     ) {
            // виновато значение, на которое ссылается это, или @rule — ошибка на нём
            const text = l.src ?? l.expr;
            const own = !freeIdentifiers(text).some(r => Object.hasOwn(c.lets, r.name) || Object.hasOwn(a.rules ?? {}, r.name));
            if (own) report(`${aName}.${cName}: @let «${ln}» — ${hint(reasonOf(e, l.expr))}`, placeIn(node, text, l.expr, e.at));
            else celProblem(e, l.expr, node, m => `${aName}.${cName}: @let «${ln}» — ${hint(m)}`, { cg, scope: s.scope, owner: aName, command: cName });
          }
        }
        for (const [bi, b] of c.branches.entries()) {
          const br = `${op0}#${bi}`;
          const simple = !get('branch', op);
          const node = simple ? decNode(op, 'creates') : decNode(op, 'branch', ([o]) => o?.when === (b.when && orig(b.when)) && enumVal(o?.to) === b.to);
          if (b.when) celAt(at(`${br}.when`, b.when), node);
          // when ветки уже проверен: has() в нём открывает необязательные связи и значения в set, creates и args
          for (const [f, e] of Object.entries        (b.set ?? {})) {
            // общий @effect команды с ветками — на нём, а не на каждой ветке
            const shared = decNode(op, 'effect', ([fl, x]) => fl === f && x === orig(e)), where = simple ? decNode(op, 'effect', ([fl]) => fl === f) : shared === op ? node : shared;
            if (!a.fields[f]) report(`${aName}.${cName}: ${simple ? '@effect' : 'set'} — у ${aName} нет поля «${f}»`, where);
            else celAt(at(`${br}.set.${f}`, e), where);
          }
          for (const [inv, each, ii] of [...(b.invokes ?? []).map((i     , k        ) => [i, false, k]), ...eachesOf(b).map((e, k) => [e, true, k])]                            ) {
            if (!inv) continue;
            const rel = each ? relOrMany(a, c, inv.relation) : (c.factory ? c.relations ?? {} : relsOf(a, c))[inv.relation];
            const key = each ? 'invokesEach' : 'invokes';
            if (!rel) { report(`${aName}.${cName}: ${key} — нет связи «${inv.relation}»`, node); continue; }
            if (!!rel.many !== each) { report(`${aName}.${cName}: ${key} «${inv.relation}» — ${rel.many ? 'это @refs: нужен invokesEach' : 'это @ref: нужен invokes'}`, node); continue; }
            // Проверяем гарантию после раскрытия @rule в обоих условиях.
            if (!each && rel.optional) {
              const path = rel.param ? `input.${rel.param}` : `self.${rel.field}`;
              if (![b.when, inv.when].some(w => guaranteedHas(w).has(path)))
                report(`${aName}.${cName}: invokes «${inv.relation}» — необязательная связь: добавьте has(${path}) в when ветки или вызова (условием через &&)`, node);
            }
            const target = ir.aggregates[rel.aggregate]?.commands[inv.command];
            if (!target) { report(`${aName}.${cName}: у ${rel.aggregate} нет команды ${inv.command}`, node); continue; }
            // вызванная команда выполняется от имени системы (Go — ActorSystem): без System в @by она всегда отказала бы
            if (!(target.actors ?? []).includes('System'))
              report(`${aName}.${cName}: ${key} ${inv.relation}.${inv.command} — вызванная команда выполняется от имени системы: добавьте System в @by команды ${rel.aggregate}.${inv.command} (сейчас ${(target.actors ?? []).join(', ') || '—'})`, node);
            // фабрика: when и args вызова видят self — новый агрегат после set (как creates)
            const is = `${br}.${key}#${ii}`;
            if (inv.when) celAt(at(`${is}.when`, inv.when), node);
            for (const [p, e] of Object.entries        (inv.args ?? {})) {
              if (!target.params[p]) report(`${aName}.${cName}: у ${inv.command} нет параметра «${p}»`, node);
              else celAt(at(`${is}.args.${p}`, e), node);
            }
            for (const p of Object.keys(target.params ?? {}))
              if (!(p in (inv.args ?? {})) && !target.params[p].optional) report(`${aName}.${cName}: не передан параметр «${p}» в ${inv.command}`, node);
          }
          // созданные раньше в ветке — по имени (as): risk.id в set, id, when следующих
          const conditional = new Set        ();
          for (const [ci, cr] of createsOf(b).entries()) {
            const cs = `${br}.creates#${ci}`;
            if (cr.items !== undefined) {
              // список — первым: без его типа о item сказать нечего
              const n = problems.length, s = at(`${cs}.items`, cr.items);
              celAt(s, node);
              if (problems.length > n) continue;
              const t = cg.translate(s.expr, s.scope, undefined, s.assume).type;
              if (t.k !== 'list') { report(`${aName}.${cName}: createsEach — items «${orig(cr.items)}» не список`, node); continue; }
              if (agentParams(c).length) { report(`${aName}.${cName}: createsEach у команды с эффектом агента (impl/: параметры ${agentParams(c).join(', ')}) — порт принимает одного созданного: задайте эти поля в set или разделите команду`, node); continue; }
            }
            for (const [f, e] of Object.entries        (cr.set ?? {})) {
              const field = ir.aggregates[cr.aggregate]?.fields[f];
              if (!field) report(`${aName}.${cName}: у ${cr.aggregate} нет поля «${f}»`, node);
              else celAt(at(`${cs}.set.${f}`, e), node);
            }
            if (cr.id) celAt(at(`${cs}.id`, cr.id), node);
            // у фабрики when видит новый агрегат после set (self), у обычной команды — состояние до команды
            if (cr.when) celAt(at(`${cs}.when`, cr.when), node);
            // После раскрытия @rule: запрещена ссылка на условно созданного, но не строка с его именем.
            if (conditional.size && problems.length === before) {
              const { roots } = dependencies([cr.id, cr.when, ...Object.values(cr.set ?? {})]);
              for (const name of conditional) if (roots.has(name))
                report(`${aName}.${cName}: ${cr.aggregate} читает «${name}», а он создаётся по условию (when) — его может не быть`, node);
            }
            if (cr.as && cr.when) conditional.add(cr.as);
            if (cr.link && !ir.aggregates[cr.aggregate]?.fields[cr.link]) report(`${aName}.${cName}: creates.link — у ${cr.aggregate} нет поля «${cr.link}»`, node);
            if (cr.backlink && !a.fields[cr.backlink]) report(`${aName}.${cName}: creates.backlink — у ${aName} нет поля «${cr.backlink}»`, node);
            else if (cr.backlink) {
              const bf = a.fields[cr.backlink], one = (f     ) => f?.type === 'string' || f?.type === `ref:${cr.aggregate}`;
              if (!(one(bf) || (bf.type === 'list' && one(bf.of)))) report(`${aName}.${cName}: creates.backlink «${cr.backlink}» — поле с id созданного: string, @ref(${cr.aggregate}) или их список`, node);
              // новая запись пишется раньше созданных ею: в базе ещё нет строки, на которую она указывает, — от стёртой не отличить
              else if (a.commands[cName].factory && erasable(ir).has(cr.aggregate) && (bf.type === 'list' ? bf.of : bf).type !== 'string')
                report(`${aName}.${cName}: creates.backlink «${cr.backlink}» — новая запись сразу ссылается на ${cr.aggregate}, а записи ${cr.aggregate} стираются (@delete("hard")): так пока нельзя. Сделайте поле обычной строкой или свяжите записи отдельной командой`, node);
            }
          }
        }
        // эффект агента (порт в impl/) принимает одного созданного: виды созданных у команды — не больше одного
        {
          const kinds = [...new Set(branchesOf(c).flatMap(createsOf).map(cr => cr.aggregate))];
          const params = kinds.length > 1 && problems.length === before ? agentParams(c) : [];
          if (params.length)
            report(`${aName}.${cName}: эффект агента (impl/: параметры ${params.join(', ')}) у команды, которая создаёт разные агрегаты (${kinds.join(', ')}) — порт принимает одного созданного: уберите параметр или разделите команду`, op);
        }
        hint = (e        ) => e;
        // поля событий: из чего заполняются и совпадает ли тип
        const bare = (t        ) => t.replace(/^\*/, '');
        // @eventField: событие существует, поле у него есть, команда публикует его о самом агрегате
        const ownEvents = new Set(c.branches.flatMap((b     ) => b.emits ?? []));
        for (const [event, fields] of Object.entries                        (c.eventSet ?? {})) for (const f of Object.keys(fields)) {
          const at = eventFieldNode(op, event, f);
          if (!ir.events[event]) report(`${aName}.${cName}: @eventField — ${event} не событие (@event)`, at);
          else if (!(f in ir.events[event])) report(`${aName}.${cName}: @eventField — у события ${event} нет поля «${f}»`, at);
          else if (!ownEvents.has(event)) report(`${aName}.${cName}: @eventField(${event}) — команда не публикует ${event} о ${aName} (@emits или emits ветки)`, at);
        }
        for (const [bi, b] of c.branches.entries()) {
          const node = get('branch', op) ? decNode(op, 'branch', ([o]) => o?.when === (b.when && orig(b.when)) && enumVal(o?.to) === b.to) : decNode(op, 'emits');
          for (const { event, about, created } of branchEmissions(aName, b)) {
            const ab = ir.aggregates[about];
            for (const [f, ef] of Object.entries     (ir.events[event] ?? {})) {
              const src = eventSource(ir, about, c, f, created ? undefined : { event });
              if (!src) { report(`${aName}.${cName}: поле «${f}» события ${event} не из чего заполнить — нет такого поля у ${about} и параметра у ${cName}`, node); continue; }
              if (src.kind === 'expr') {
                // как set: по состоянию до команды, when ветки уже истинно
                celAt(at(`${op0}.@eventField.${event}.${f}`, src.expr, bi), eventFieldNode(op, event, f));
                continue;
              }
              // автоматический источник — тот, что выберет eventSource (без поиска запасного): его доменный тип
              const srcT                = src.kind === 'id' ? { k: 'string', ref: about }
                : src.kind === 'field' ? cg.fromField(ab.fields[src.name])
                : src.kind === 'derived' ? (() => { try { return cg.derivedType(about, src.name); } catch { return undefined; } })()
                : cg.fromField(c.params[src.name]);
              if (srcT === undefined) continue;   // ошибка в самом @derived уже показана на нём
              const st = cg.goOf(srcT), want = cg.goOf(cg.fromField(ef));
              if (bare(st) !== bare(want)) { report(`${aName}.${cName}: поле «${f}» события ${event} — ${want}, а источник (${src.kind} ${about}) — ${st}`, node); continue; }
              // единица и вид ссылки — как у явного @eventField (тип назначения — одно определение)
              const wantT = eventFieldType(ir, cg.fromField, event, f) ;
              const what = src.kind === 'id' ? `id ${about}` : src.kind === 'field' ? `поля ${about}.${src.name}` : src.kind === 'derived' ? `@derived ${about}.${src.name}` : `параметра ${cName}.${src.name}`;
              // одна проверка записи с явным @eventField (cel-typed.ts: writeConflict): нетипизированная ветвь (open) не
              // разрешает известную чужую ссылку (R04)
              const bad = writeConflict(srcT, wantT);
              if (fullInt(srcT) && !fullInt(wantT))
                report(`${aName}.${cName}: поле ${event}.${f} заполняется автоматически из ${what} во всём диапазоне int64, добавьте @bigint`, node);
              if (bad?.unit) report(`${aName}.${cName}: поле ${event}.${f} заполняется автоматически из ${what} — в ${bad.unit[0]}, а поле события — в ${bad.unit[1]}`, node);
              if (bad?.kind) report(`${aName}.${cName}: поле ${event}.${f} заполняется автоматически из ${what} — ссылка на ${bad.kind}, а поле события ссылается на ${refOf(wantT)}`, node);
            }
          }
        }
      }
    }
  }

  // ---------- CEL уведомлений ----------
  if (!problems.length) {
    const cg = createCelGo(withInputs(ir), pascal);
    const emitted = new Set(Object.entries     (ir.aggregates).flatMap(([an, a]) => Object.values     (a.commands)
      .flatMap(c => c.branches.flatMap((b     ) => branchEmissions(an, b).map(e => e.event)))));
    const at = sitesAt(ir);
    for (const kind of ['notify', 'unnotify']) for (const [ni, n] of (ir[kind] ?? []).entries()) {
      const node = n._node;
      if (!emitted.has(n.event)) report(`${n.event}: уведомление о событии, которое не публикует ни одна команда`, node);
      for (const [rn, r] of Object.entries     (ir.eventRelations?.[n.event] ?? {}))
        if (!ir.aggregates[r.aggregate]) report(`${n.event}.${r.field}: @ref — ${r.aggregate} не @aggregate`, node);
      // уведомление составляется после команды: удалённую ею запись уже не прочитать, и уведомления не было бы никогда
      const reads = new Set(notifyRules(ir, n.event).rels.map((rn        ) => ir.eventRelations[n.event][rn].aggregate));
      for (const d of deleteCommands(ir)) if (reads.has(d.aggregate) && ir.aggregates[d.aggregate].commands[d.command].branches.some((b     ) => b.emits.includes(n.event)))
        report(`${n.event}: уведомление читает ${d.aggregate}, а ${d.aggregate}.${d.command} эту запись удаляет — положите нужное в поля события (event.<поле>)`, node);
      // when уже проверено: has() в нём сужает необязательные значения в to, text, link, key
      const typeOf = (k        ) => {
        const s = at(`@${kind}#${ni}(${n.event}).${k}`, n[k]);
        try { return cg.goOf(cg.translate(s.expr, s.scope, undefined, s.assume).type); } catch (e     ) { celProblem(e, n[k], node); return undefined; }
      };
      for (const [k, want] of [['when', ['bool']], ['to', ['string', '*string', '[]string', '[]*string']], ['text', ['string']], ['link', ['string']], ['key', ['string']]]         ) {
        if (k !== 'when' && typeof n[k] !== 'string' && n[k] !== undefined) continue;
        if (n[k] === undefined) continue;
        const t = typeOf(k);
        if (t && !(want                     ).includes(t)) report(`CEL «${n[k]}»: ${k} — ожидался ${want.join(' или ')}, получено ${t}`, node);
        if (k === 'to' && t === '[]string') n.many = true;
        if (k === 'to' && t === '*string') n.opt = true;   // нет значения — нет получателя
        if (k === 'to' && t === '[]*string') n.optMany = true;   // список необязательных: без пустых
      }
    }
  }
  const notifications = new Map                          ();
  for (const kind of ['notify', 'unnotify']) for (const [i, n] of (ir[kind] ?? []).entries()) {
    notifications.set(`${kind}#${i}`, n._node);
    delete n._node;
  }

  // ---------- CEL представлений ----------
  if (!problems.length) {
    const cg = createCelGo(withInputs(ir), pascal);
    const at = sitesAt(ir);
    for (const [aName, a] of Object.entries     (ir.aggregates))
      for (const [vName, v] of Object.entries     (a.views ?? {})) {
        const op = viewOps.get(`${aName}.${vName}`) ;
        const vs = `${aName}.${vName}`;
        // связь параметра выборки (@ref на параметре) — только в @guard: в фильтре и проекции — связи агрегата
        const paramRel = (m        ) => {
          const n = m.match(/неизвестная переменная «(\w+)»/)?.[1];
          return n && v.relations?.[n] ? `${aName}.${vName}: связь параметра «${n}» доступна только в @guard выборки; в @filter/@project — связи агрегата (self.<поле> или его @ref)` : m;
        };
        const check = (site        , expr        , node     ) => {
          try {
            const t = cg.translate(expr, at(site, expr).scope);
            if (t.type.k !== 'bool') report(`CEL «${expr}»: ожидался bool, получено ${cg.goOf(t.type)}`, placeIn(node, orig(expr), expr));
          } catch (e     ) {
            celProblem(e, expr, node, m => m.includes('неизвестная переменная «self»') ? `${aName}.${vName}: в @guard представления нет self — проверка до выборки (условие на агрегаты — в @filter)` : paramRel(m),
              { cg, scope: at(site, expr).scope, owner: aName });
          }
        };
        // guard: связи параметров; filter: сам агрегат и его связи
        (v.guards ?? []).forEach((g     , i        ) => check(`${vs}.@guard#${i}`, g.expr, decNode(op, 'guard', ([e]) => e === orig(g.expr))));
        if (v.filter) check(`${vs}.@filter`, v.filter, decNode(op, 'filter'));
        if (v.single && !oneById(v)) report(`${vs}: один результат — отбор по id: в @filter нужно условие self.id == input.<обязательный параметр> (остальное — через &&)`, decNode(op, 'filter') ?? op);
        if (v.summary) {
          const pm = ir.types[v.summary.model], S = v.summary, af = a.fields;
          const names = [...S.keys.map((k     ) => k.name), ...S.totals.map((t     ) => t.name)];
          for (const n of new Set(names.filter((n        , i        ) => names.indexOf(n) !== i))) report(`${aName}.${vName}: сводка — имя «${n}» дважды`, op);
          const gbNode = decNode(op, 'groupBy'), totNode = decNode(op, 'totals');
          const typeOf = (site        , e        , node     ) => { try { return cg.translate(e, at(site, e).scope).type; } catch (err     ) { celProblem(err, e, node, paramRel); return undefined; } };
          for (const [ki, k] of S.keys.entries()) {
            if (k.expr) {
              // ключ-выражение: тип — как у поля строки; отрезок даты — от даты или момента (в поясе проекта)
              const t = typeOf(`${vs}.@groupBy#${ki}`, k.expr, gbNode), rf = pm[k.name];
              if (!t) continue;
              if (!rf) { report(`${aName}.${vName}: у ${S.model} нет поля «${k.name}» (ключ сводки)`, op); continue; }
              const base = t.k === 'ptr' ? (t       ).of : t;
              if (k.fn) {
                if (base.k !== 'string' || !(base.ts || base.date)) report(`${aName}.${vName}: @groupBy ${k.fn}(${k.expr}) — от даты или момента`, gbNode);
                const want = k.fn === 'year' ? 'int' : 'string';
                if (rf.type !== want || (t.k === 'ptr' && !rf.optional)) report(`${aName}.${vName}: ${S.model}.${k.name} — ${want}${t.k === 'ptr' ? ', необязательное' : ''} (как ключ сводки)`, op);
              } else {
                const g = cg.goOf(t), w = cg.goOf(cg.fromField(rf));
                if (g !== w && '*' + g !== w) report(`${aName}.${vName}: ${S.model}.${k.name} — ${g} (как ключ «${k.expr}»)`, op);
                else if (base.k === 'int' && base.unit && rf.unit && base.unit !== rf.unit) report(`${aName}.${vName}: ключ ${S.model}.${k.name} — в ${rf.unit}, а «${k.expr}» — в ${base.unit}`, gbNode);
              }
              continue;
            }
            const fd = af[k.field];
            if (!fd) { report(`${aName}.${vName}: @groupBy — у ${aName} нет поля «${k.field}»`, decNode(op, 'groupBy')); continue; }
            if (k.fn && !['plainDate', 'utcDateTime'].includes(fd.type)) report(`${aName}.${vName}: @groupBy ${k.fn}(self.${k.field}) — от даты или момента`, decNode(op, 'groupBy'));
            if (!k.fn && (['list', 'model', 'json', 'utcDateTime'].includes(fd.type))) report(`${aName}.${vName}: @groupBy «${k.field}» — по простому полю (момент — через day/month/year)`, decNode(op, 'groupBy'));
            // ссылка (@ref) — в строке сводки обычной строкой: id агрегата, как в API (при числовых ключах — внешний, UUID у @idKey("uuid"))
            const want = k.fn === 'year' ? 'int' : k.fn ? 'string' : String(fd.type).startsWith('ref:') ? 'string' : fd.type, rf = pm[k.name];
            if (!rf) report(`${aName}.${vName}: у ${S.model} нет поля «${k.name}» (ключ сводки)`, op);
            else if (rf.type !== want || (rf.enum ?? null) !== (k.fn ? null : fd.enum ?? null) || (!!fd.optional && !rf.optional))
              report(`${aName}.${vName}: ${S.model}.${k.name} — ${want}${fd.enum && !k.fn ? ` ${fd.enum}` : ''}${fd.optional ? ', необязательное' : ''} (как ключ сводки)`, op);
            else if (!k.fn && fd.unit && rf.unit && fd.unit !== rf.unit) report(`${aName}.${vName}: ключ ${S.model}.${k.name} — в ${rf.unit}, а ${aName}.${k.field} — в ${fd.unit}`, gbNode);
          }
          for (const [ti, t] of S.totals.entries()) {
            const rf = pm[t.name];
            if (t.field && (!af[t.field] || af[t.field].type !== 'int')) report(`${aName}.${vName}: @totals ${t.name} — ${t.fn} от целого поля ${aName}`, decNode(op, 'totals'));
            for (const [part, e] of [['expr', t.expr], ['weight', t.weight]]                                  ) {
              if (!e) continue;
              const ty = typeOf(`${vs}.total#${ti}.${part}`, e, totNode), base = ty?.k === 'ptr' ? (ty       ).of : ty;
              if (ty && base.k !== 'int') report(`${aName}.${vName}: @totals ${t.name} — ${t.fn} от целого, а «${e}» — ${cg.goOf(ty)}`, totNode);
            }
            // единица итога (08): sum, min, max, avg, median, avgWeighted — единица значения (поле или выражение, так же);
            // вес avgWeighted на единицу итога не влияет (Σ(значение × вес) / Σ вес); count — число без единицы. Неизвестная единица — как раньше.
            if (rf?.unit && t.fn !== 'count') {
              const vu = t.field ? af[t.field]?.unit : (() => { const ty = t.expr ? typeOf(`${vs}.total#${ti}.expr`, t.expr, totNode) : undefined; const b = ty?.k === 'ptr' ? (ty       ).of : ty; return b?.k === 'int' ? b.unit : undefined; })();
              if (vu && vu !== rf.unit) report(`${aName}.${vName}: итог ${S.model}.${t.name} — в ${rf.unit}, а ${t.fn}(${t.field ? `self.${t.field}` : t.expr}${t.weight ? `, ${t.weight}` : ''}) — в ${vu}`, totNode);
            }
            if (t.cond) check(`${vs}.total#${ti}.cond`, t.cond, decNode(op, 'totals'));
            if (!rf) report(`${aName}.${vName}: у ${S.model} нет поля «${t.name}» (итог сводки)`, op);
            else if (rf.type !== 'int' || (['min', 'max', 'avg', 'median', 'avgWeighted'].includes(t.fn) && !rf.optional)) report(`${aName}.${vName}: ${S.model}.${t.name} — int${['min', 'max', 'avg', 'median', 'avgWeighted'].includes(t.fn) ? ', необязательное (групп без значений — пусто)' : ''}`, op);
            // avg, median, avgWeighted: с точностью поля строки (@scale строки ≥ @scale поля): сдвиг — 10^(разница), половина — от нуля
            else if (t.fn === 'avg' || t.fn === 'median' || t.fn === 'avgWeighted') {
              // масштаб значения: у поля — его @scale; у выражения (правило, ?:) — как у поля строки: значение не пересчитывается
              const shift = t.field ? (rf.scale ?? 0) - (af[t.field]?.scale ?? 0) : 0;
              if (shift < 0) report(`${aName}.${vName}: ${S.model}.${t.name} — @scale не меньше, чем у ${aName}.${t.field} (${af[t.field ].scale})`, op);
              else if (shift) t.shift = shift;
            }
          }
          for (const f of Object.keys(pm)) if (!names.includes(f)) report(`${aName}.${vName}: ${S.model}.${f} — нет ни ключа, ни итога сводки с таким именем`, op);
        }
        if (v.projection?.call !== undefined) {
          // расчёт в impl/: вызов целиком, аргументы — по типам параметров op
          const node = decNode(op, 'project'), e = v.projection.call, rc = ruleCall(ir, e), r = rc && (ir       ).rules[rc.name];
          const calcs = Object.entries     ((ir       ).rules ?? {}).filter(([, x]) => x.result).map(([n]) => n);
          if (!rc || rc.negated || !r.result) report(`${vs}: @project("${orig(e)}") — ${rc && !r.result ? `${rc.name}() — правило да/нет, ему место в @guard` : 'нужен вызов расчёта целиком'}: @externalRule op имя(…): ${v.projection.model} (есть: ${calcs.join(', ') || 'нет'}); поля по отдельности — @project(#{ поле: "CEL" })`, node);
          else if (r.result !== v.projection.model) report(`${vs}: ${rc.name}() отдаёт ${r.result}, а представление — ${v.projection.model}`, node);
          else if (rc.args.length !== Object.keys(r.params).length) report(`${vs}: ${rc.name}() — ${Object.keys(r.params).length} аргумент(ов): ${Object.keys(r.params).join(', ')}`, node);
          else Object.values     (r.params).forEach((pd, i) => {
            const a = rc.args[i], want = cg.fromField(pd);
            try {
              const got = cg.goOf(cg.translate(a, at(`${vs}.@project`, a).scope, want).type);
              if (got !== cg.goOf(want) && '*' + got !== cg.goOf(want)) report(`CEL «${a}»: ожидался ${cg.goOf(want)} (${rc.name}: ${Object.keys(r.params)[i]}), получено ${got}`, placeIn(node, orig(a), a));
            } catch (x     ) { celProblem(x, a, node, paramRel); }
          });
        } else if (v.projection) {
          const pm = ir.types[v.projection.model];
          for (const [f, e] of Object.entries     (v.projection.fields)) {
            if (!pm[f]) { report(`${aName}.${vName}: @project — у ${v.projection.model} нет поля «${f}»`, decNode(op, 'project')); continue; }
            if (typeof e !== 'string') { report(`${aName}.${vName}: @project ${f} — CEL строкой`, decNode(op, 'project')); continue; }
            try {
              const t = cg.translate(e, at(`${vs}.@project.${f}`, e).scope, cg.fromField(pm[f]));
              if (fullInt(t.type) && !fullInt(cg.fromField(pm[f])))
                report(`${vs}: @project — ${v.projection.model}.${f} получает «${e}» во всём диапазоне int64, добавьте @bigint`, decNode(op, 'project'));
              if (cg.goOf(t.type) !== cg.goOf(cg.fromField(pm[f])) && '*' + cg.goOf(t.type) !== cg.goOf(cg.fromField(pm[f])))
                report(`CEL «${e}»: ожидался ${cg.goOf(cg.fromField(pm[f]))} (${v.projection.model}.${f}), получено ${cg.goOf(t.type)}`, placeIn(decNode(op, 'project'), orig(e), e));
            } catch (x     ) { celProblem(x, e, decNode(op, 'project'), paramRel); }
          }
          for (const [f, fd] of Object.entries     (pm)) if (!fd.optional && !(f in v.projection.fields)) report(`${aName}.${vName}: @project — нет поля «${f}» проекции ${v.projection.model}`, decNode(op, 'project'));
        }
      }
  }

  // ---------- CEL правила чтения ----------
  if (!problems.length) {
    const cg = createCelGo(withInputs(ir), pascal);
    const at = sitesAt(ir);
    for (const [aName, a] of Object.entries     (ir.aggregates))
      for (const [gi, g] of (a.read?.guards ?? []).entries()) {
        try {
          const t = cg.translate(g, at(`${aName}.@readGuard#${gi}`, g).scope);
          if (t.type.k !== 'bool') report(`CEL «${g}»: ожидался bool, получено ${cg.goOf(t.type)}`, decNode(aggModels.get(aName) , 'readGuard', ([e]) => e === orig(g)));
        } catch (e     ) { celProblem(e, g, decNode(aggModels.get(aName) , 'readGuard', ([x]) => x === orig(g)), undefined, { cg, scope: at(`${aName}.@readGuard#${gi}`, g).scope, owner: aName }); }
      }
  }

  // место, повторы и ключи опций — одни правила для всех декораторов
  decoratorProblems(program, report);
  const retired = retiredDecorators(program);
  for (const r of retired) report(`${r.before.split(/[(\s]/)[0]} убран (1.25): ${r.after}; вся модель — npx specscript migrate decorators --write`, r.node);

  // явные таблицы (SpecScript.Storage) — только если подключён tsp/storage.tsp
  const storage = storageIR(program, ir, report);
  if (storage.length) ir.storage = { tables: storage };
  if (Object.keys(docs).length) ir.docs = docs;
  if (Object.keys(labels).length) ir.labels = labels;
  // Группировка книги без contexts. Единственное пространство имён не делит модель на группы.
  const namespaces = [...aggModels].map(([key, m]) => [key, m.namespace ? getNamespaceFullName(m.namespace) : '']         );
  if (new Set(namespaces.map(([, ns]) => ns)).size > 1) ir.namespaces = Object.fromEntries(namespaces);

  // Узлы TypeSpec нужны для диагностик CLI, но не входят в сериализованный IR.
  // одно сообщение об одном месте — одна диагностика (18b): проверка по ветке повторяет ошибку общего выражения
  const once = new Map                      ();
  const unique = problems.filter(p => {
    const at = once.get(p.message) ?? once.set(p.message, new Set()).get(p.message) ;
    if (at.has(p.target)) return false;
    at.add(p.target);
    return true;
  });
  return { ir, problems: unique, retired, targets: { aggregates: aggModels, commands: ops, views: viewOps, notifications } };
}
