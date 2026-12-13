// Проверка модели и сценариев + матрица «состояние × команда».
// Запуск: node src/check.ts [--strict] [--json] [файлы сценариев...]

import { loadProfile, buildRel, stubPlan, extraReserved } from './rel.js';
import { readdirSync } from 'node:fs';
import {
  loadIR, loadScenarios, cel, celValue, scenarioInteger, withDerived, instantiate, decide, branchesOf, createsOf, intRange, ownerOf, viewOwnerOf, agentParams, BUILTIN_ERRORS,
                                                                                                                                                  
  NORMALIZE, setJsonFields, dateOf, createdIdOf, eachesOf, idKinds, idLooksLike, derivedId, nextId, resolveScenarioIds, showIds, idPrefixes, idNumber, formatNumber, DEFAULT_AT, givenNumberSeq,                   NoWorkCalendarError, setWorkCalendar,
} from './lib.js';
import { eventSource } from './events.js';
import { notifyRules, relsOf, relOrMany, hasNotify, ruleCall } from './cel-go.js';
import { commandDependencies, dependencies, summaryExpressions, visitAggregate,                  } from './dependencies.js';
import { reportFor,             } from './diagnostics.js';
import { CODES } from './codes.js';
import { compileModel, position,                    } from './compile-model.js';
                                                   
import { scenarioNames } from './scenario-names.js';

const irPath = 'out/model.ir.json';
if (import.meta.main) {
  const args = process.argv.slice(2);
  const report = reportFor('check', args.includes('--json'), args.includes('--strict'));
  const paths = args.filter(a => a !== '--strict' && a !== '--json');
  const unknown = paths.find(a => a.startsWith('-'));
  if (unknown) report.error(`неизвестная опция: ${unknown}`, 'cli', 'cli.option');
  else {
    const model = await compileModel(report, undefined, irPath);
    if (model) {
      try { check(report, loadScenarioSet(report, paths), model.targets, loadIR(irPath)); }
      catch (e) { report.error(e, 'scenario', 'check.execution'); }
    }
  }
  report.finish();
}

                                                                                     
export function loadScenarioSet(report        , paths           = []) {
  const files                    = [];
  try {
    if (!paths.length) paths = readdirSync('spec').filter(f => f.endsWith('.scenarios.yaml')).sort().map(f => `spec/${f}`);
  } catch (e) { report.error(e, 'scenario', 'scenario.directory', 'spec'); return files; }
  const register = scenarioNames();
  for (const path of paths) {
    const points                = [];
    try { files.push({ path, points, ...loadScenarios(path, points, register) }); }
    catch (e) { report.error(e, 'scenario', 'scenario.load', path); }
  }
  return files;
}

                                                                                   
                                                  
                                             
                                       
                                                                                                  
                                                                                                                                           
                                                                    

// Вход уже переведён в единицы домена, включая id и @scale. Повторные
// команды одной последовательности выполняются в мире предыдущего шага.
export function traceCommand(ir    , sc                 , args        )        {
  const trace        = { args, steps: [] };
  const results = new Map                     ();
  const file = { path: '', points: [], title: '', sections: { [sc.section]: { title: '' } }, scenarios: [sc] };
  check(reportFor('check', true), [file], undefined, ir, results, trace);
  const failure = results.get(sc.id);
  if (failure && 'reason' in failure) throw new Error(`${sc.id}: ${failure.reason}`);
  if (trace.steps.length !== args.length) throw new Error(`${sc.id}: неполная трасса симулятора`);
  return trace;
}

// Сравнение наблюдает фактические результаты до проверки then. Проверка
// ожиданий и матрица относятся к check, а не к сравнению двух моделей.
export function simulate(ir    , files                   ) {
  const results = new Map                     ();
  check(reportFor('check', true), structuredClone(files), undefined, ir, results);
  return results;
}

function check(report        , files                   , targets                                      , ir    ,
  results                           , trace        ) {
  const { log, strict, summary } = report;
  if (summary.errors) return;
  summary.total = files.reduce((n, f) => n + f.scenarios.length, 0);
  // запись id «агрегат_число» (числовые ключи) -> id домена; чужой префикс там, где модель знает вид id, — ошибка сценария
  const IDS = new Map                     ();
  if (!trace) for (const f of files) for (const [id, x] of resolveScenarioIds(ir, f, loadProfile(), !!results)) IDS.set(id, x);

  // @number: номера по порядку в пределах сценария — как в Go-тестах (хранилище пустое, последовательность с 1); год — текущий
  let NUMSEQ = new Map                ();
  const numbered = (type        , state      ) => {
    for (const [f, fd] of Object.entries     (ir.aggregates[type].fields)) if (fd.number) {
      const n = (NUMSEQ.get(`${type}.${f}`) ?? 0) + 1;
      NUMSEQ.set(`${type}.${f}`, n);
      state[f] = formatNumber(String(fd.number), n);
    }
    return state;
  };
  const KINDS = idKinds(ir);
  // цели заготовок Postgres-тестов — то же правило, что у стенда (rel.ts: stubPlan)
  // ключи настраиваемых полей, занятые полями модели (только с Postgres: в памяти ключи не делятся)
  const EXTRA_RESERVED = loadProfile().storage?.kind === 'postgres' ? extraReserved(buildRel(ir, loadProfile())) : {};
  const reservedIn = (agg        , v         )           => {
    const r = EXTRA_RESERVED[agg];
    return r && v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).filter(k => k in r.keys) : [];
  };
  const reservedText = (agg        , k        ) => `ключ «${k}» занят полем модели ${EXTRA_RESERVED[agg].keys[k]} (storage.tables.${agg}.extra)`;
  const PG = loadProfile().storage?.kind === 'postgres';
  const STUB_TARGETS = loadProfile().storage?.kind === 'postgres' ? stubPlan(ir, buildRel(ir, loadProfile())).targets : new Set        ();   // вид id агрегата: строка, число из базы (storage.keys: bigint), UUID (@externalId)
  let current                                                                           ;
  const earlyRemarks           = [];   // замечания, найденные при прогоне сценариев
  // id в сообщении — как они записаны в сценарии (kno_case_1); у числа — подписью в скобках
  const PREFIX = idPrefixes(ir);
  // id домена -> как его пишут в сценарии (kno_case_1): по виду агрегата
  const asWritten = (type                    , id         )         => {
    const n = type && PREFIX[type] ? idNumber(KINDS[type], String(id)) : undefined;
    return n !== undefined ? `${PREFIX[type ]}_${n}` : String(id);
  };
  const refType = (f     )                     => [f?.type, f?.of?.type].find((x     ) => typeof x === 'string' && x.startsWith('ref:'))?.slice(4);
  // системный справочник назван по таблице (с 0.5.0): прежнее имя <Enum>Dict в сценарии — подсказка с новым
  const dictRenamed = (msg        )         => {
    const name = /нет (?:агрегата|команды|представления) (\w+)/.exec(msg)?.[1];
    if (name) for (const [n, a] of Object.entries     (ir.aggregates)) for (const e of a.dictionary?.enums ?? (a.dictionary?.enum ? [a.dictionary.enum] : []))
      if (name.includes(`${e}Dict`) && `${e}Dict` !== n) return ` — системный справочник назван по таблице: ${name.replace(`${e}Dict`, n)}`;
    // «в given нет DictCaseType»: в сценарии агрегат мог остаться под прежним именем
    const missing = /в given нет (\w+)/.exec(msg)?.[1], d = missing && (ir.aggregates       )[missing]?.dictionary;
    const was = d ? (d.enums ?? (d.enum ? [d.enum] : [])).map((e        ) => `${e}Dict`).filter((x        ) => x !== missing) : [];
    if (was.length) return ` — системный справочник назван по таблице: прежнее имя в сценарии (${was.join(', ')}) замените на ${missing}`;
    return '';
  };
  // значения наборов (Record<unknown>) по ключу — строкой, как в Go
  setJsonFields([...new Set(Object.values     (ir.aggregates).flatMap(a => Object.entries     (a.fields).filter(([, f]) => f.type === 'json').map(([n]) => n)))]);
  const fail = (id        , msg        , code                                                                                                                                          = 'scenario.check', location              ) => {
    msg += dictRenamed(msg);
    // «Агрегат.поле = …» или «Событие.поле = …»: вид id, который ждёт поле
    const m = /(\w+)\.(\w+) = /.exec(msg), a = m && (ir.aggregates       )[m[1]];
    const f = m && (a ? a.fields[m[2]] : (ir       ).events?.[m[1]]?.[m[2]]);
    const t = m && a && m[2] === 'id' ? m[1] : [f?.type, f?.of?.type].find((x     ) => typeof x === 'string' && x.startsWith('ref:'))?.slice(4);
    const message = showIds(IDS.get(id)?.legend, msg, t ? PREFIX[t] : undefined);
    if (results && !results.has(id)) results.set(id, { reason: message });
    report.add({ code, message: current ? message : `${id}: ${message}`, severity: 'error',
      source: CODES[code].source, location, ...current });
    const line = `  ✖ ${id}: ${message}`;
    failed.push(line);
    log(line);
  };
  const failed           = [];   // ошибки ещё раз — в конце, рядом с итогом (вывод длинный)
  // null в сценарии — «поля нет» (необязательное поле без значения)
  // во вложенных объектах тоже: поле со значением null — то же, что его нет (как в Go-тестах через HTTP)
  const noNulls = (x         )          => Array.isArray(x) ? x.map(noNulls)
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, noNulls(v)])) : x;
  const same = (a         , b         ) => JSON.stringify(noNulls(a) ?? null) === JSON.stringify(noNulls(b) ?? null);
  // then.items: объект — перечисленные поля (рекурсивно), список — та же длина и элементы по порядку
  const partial = (g     , w     )          =>
    Array.isArray(w) ? Array.isArray(g) && g.length === w.length && w.every((x, i) => partial(g[i], x))
    : w && typeof w === 'object' ? !!g && typeof g === 'object' && !Array.isArray(g) && Object.entries(w).every(([k, x]) => partial(g[k], x))
    : same(g, w);

  const violated = (agg           , state      ) =>
    agg.invariants.filter(inv => !cel(inv.expr, { self: withDerived(agg, state) }));

  // id связанных агрегатов: ссылка — одно, @refs — список (из поля или параметра команды)
  const relIds = (r     , self      , input      )           => {
    const v = r.param ? input[r.param] : self[r.field];
    return r.many ? [...(v ?? [])] : v != null ? [v] : [];
  };

  // @hasMany: агрегаты, которые ссылаются на этот (поле — id или список id), по порядку id — как в Go
  const backRefs = (world       , h                                                      , id        )         =>
    Object.values(world[h.aggregate] ?? {}).filter(x => (h.list ? (x[h.field] ?? []).includes(id) : x[h.field] === id))
      .sort((a, b) => (a.id === b.id ? 0 : a.id < b.id ? -1 : 1));

  // Агрегат для CEL: вычисляемые поля и — если выражения читают связи как поля значения (t.unit.headIds, kase.subTasks) —
  // сами связанные агрегаты (на два шага от агрегата контекста: как загрузчики в Go).
  // Вложенная команда получает свой загрузчик, не меняя окружение родительской команды.
  const nameOf = new Map                   (Object.entries(ir.aggregates).map(([n, a]) => [a, n]));
  function loader(world       , fields                     ) {
    return function full(type        , state      , depth = 2)       {
      const agg = ir.aggregates[type], out = withDerived(agg, state);
      if (depth <= 0) return out;
      for (const [rn, r] of Object.entries(agg.relations ?? {})) if (fields.has(rn)) {
        const xs = relIds(r, state, {}).map(id => world[r.aggregate]?.[id]).filter(Boolean).map(x => full(r.aggregate, x , depth - 1));
        if (r.many) out[rn] = xs; else if (xs.length) out[rn] = xs[0];
      }
      for (const [hn, h] of Object.entries(agg.hasMany ?? {})) if (fields.has(hn))
        out[hn] = backRefs(world, h, state.id).map(x => full(h.aggregate, x, depth - 1));
      return out;
    };
  }

  // контекст CEL: self + связанные агрегаты по имени связи (и своего вида — другой агрегат того же вида)
  const ctx = (agg           , self      , world       , loads                     , full                           , cmd          , input       = {})       => {
    const out       = { self: full(nameOf.get(agg) , self) };
    for (const [name, r] of Object.entries(relsOf(agg, cmd))) {
      if (!loads.has(name)) continue;
      const found = relIds(r, self, input).map(id => world[r.aggregate]?.[id]).filter(Boolean).map(s => full(r.aggregate, s ));
      if (r.many) out[name] = found;
      else if (found.length) out[name] = found[0];
    }
    for (const [hn, h] of Object.entries(agg.hasMany ?? {})) if (loads.has(hn))
      out[hn] = backRefs(world, h, self.id).map(x => full(h.aggregate, x));
    return out;
  };

  function reachable(agg           )              {
    // начальный, статусы, в которых агрегат создают фабрики, и статусы создания (creates.status) в командах любых агрегатов
    const name = Object.keys(ir.aggregates).find(n => ir.aggregates[n] === agg);
    const starts = [agg.initial, ...Object.values(agg.commands).filter(c => c.factory).flatMap(c => branchesOf(c).map(b => b.to )),
      ...Object.values(ir.aggregates).flatMap(x => Object.values(x.commands)).flatMap(c => branchesOf(c))
        .flatMap(createsOf).filter(cr => cr.aggregate === name).map(cr => cr.status)];
    const seen = new Set(starts);
    const queue = [...seen];
    while (queue.length) {
      const s = queue.shift() ;
      for (const c of Object.values(agg.commands))
        if (c.from.includes(s))
          for (const b of branchesOf(c)) if (b.to && !seen.has(b.to)) { seen.add(b.to); queue.push(b.to); }
    }
    return seen;
  }

  // ---------- 1. образцы ----------
  if (!results) log(`\nОбразцы: ${irPath}\n`);
  if (targets) for (const [name, agg] of Object.entries(ir.aggregates))
    for (const status of agg.fields[agg.stateField].values ) {
      const bad = violated(agg, instantiate(agg, status));
      if (bad.length) {
        const target = targets.aggregates.get(name);
        fail(`${name}.${status}`, `образец нарушает ${bad.map(i => i.id).join(', ')}`, 'model.sample', target && position(target));
      }
      else log(`  ✔ ${name}.${status}`);
    }

  // ---------- 2. given ----------
  function buildWorld(sc          )               {
    const world        = {};
    let ok = true;
    for (const [type, list] of Object.entries(sc.given)) for (const data of list) {
      const agg = ir.aggregates[type];
      if (!agg) { fail(sc.id, `given: нет агрегата ${type}`); ok = false; continue; }
      for (const [k, v] of Object.entries(data)) {
        const f = agg.fields[k];
        if (!f) { fail(sc.id, `given: у ${type} нет поля «${k}»`); ok = false; }
        else if (f.type === 'json' && reservedIn(type, v).length) {
          fail(sc.id, `given: ${type}.${k}: ${reservedIn(type, v).map(x => reservedText(type, x)).join('; ')} — в базе значение пропадёт: задайте поле модели`); ok = false;
        }
        else if (f.type === 'enum' && k !== agg.stateField && v !== null && !f.values .includes(v          )) {
          fail(sc.id, `given: ${type}.${k} = «${v}» — не значение ${(f       ).enum} (${f.values .join(', ')})`); ok = false;
        }
        // список значений enum — каждое из списка
        else if (f.type === 'list' && (f       ).of?.type === 'enum' && Array.isArray(v)) for (const x of v) if (!(f       ).of.values.includes(x)) {
          fail(sc.id, `given: ${type}.${k}: «${x}» — не значение ${(f       ).of.enum} (${(f       ).of.values.join(', ')})`); ok = false;
        }
      }
      const status = data[agg.stateField];
      if (!agg.fields[agg.stateField].values .includes(status)) { fail(sc.id, `given: у ${type} неизвестный статус «${status}»`); ok = false; continue; }
      if (!reachable(agg).has(status)) { fail(sc.id, `given: ${type}.${status} недостижим`); ok = false; }
      const s = instantiate(agg, status, data);
      // @number без значения в given — номер из числа id; последовательность продолжится после наибольшего
      for (const [f, fd] of Object.entries     (agg.fields)) if (fd.number && !(f in data)) {
        const n = givenNumberSeq(KINDS[type], String(s.id), list.indexOf(data));
        s[f] = formatNumber(String(fd.number), n);
        NUMSEQ.set(`${type}.${f}`, Math.max(NUMSEQ.get(`${type}.${f}`) ?? 0, n));
      }
      if (!idLooksLike(KINDS[type], String(s.id))) { fail(sc.id, `given: ${type}.id = «${s.id}» — ${KINDS[type] === 'number' ? 'id этого агрегата — число из базы (profile: storage.keys: bigint): в сценарии и образце — число' : 'id этого агрегата — UUID (@externalId): в сценарии и образце — UUID'}`); ok = false; }
      if (world[type]?.[s.id]) { fail(sc.id, `given: два ${type} с id ${s.id} — укажите id`); ok = false; continue; }
      (world[type] ??= {})[s.id] = s;
      for (const inv of violated(agg, s)) { fail(sc.id, `given: ${type} ${s.id} нарушает ${inv.id}`); ok = false; }
    }
    // системные справочники (@dictionary на enum): значения есть всегда — как строки, которые создаёт схема базы
    for (const [type, agg] of Object.entries     (ir.aggregates)) for (const v of agg.dictionary?.values ?? [])
      if (!world[type]?.[v.id]) (world[type] ??= {})[v.id] = { ...zeroState(agg), ...v, [agg.stateField]: 'Active' };
    // связи: если агрегат нужного вида есть в given, ссылка должна указывать на него
    for (const [type, byId] of Object.entries(world)) for (const state of Object.values(byId))
      for (const [name, r] of Object.entries(relsOf(ir.aggregates[type])))
        if (r.aggregate !== type && world[r.aggregate] && !r.many) // @refs: в given — только те, что нужны команде (проверяется при прогоне)
          for (const id of relIds(r, state, {}))
            if (!world[r.aggregate][id])
              fail(sc.id, `given: ${type}.${r.field} = ${id}, а в given ${r.aggregate}: ${Object.keys(world[r.aggregate]).join(', ')} (связь ${name})`);
    for (const [t, a] of Object.entries(ir.aggregates)) for (const u of a.unique ?? []) {
      const seenV = new Map                ();
      for (const x of Object.values(world[t] ?? {})) {
        if (x[u.field] === undefined || x[u.field] === null) continue;
        const k = JSON.stringify(x[u.field]);
        if (seenV.has(k)) { fail(sc.id, `given: у ${t} ${asWritten(t, seenV.get(k))} и ${asWritten(t, x.id)} одно значение ${u.field} = ${asWritten(refType(a.fields[u.field]), x[u.field])} (оно уникально)`); ok = false; }
        seenV.set(k, x.id);
      }
    }
    // @uniqueBy: набор полей не повторяется среди подходящих под условие (пустое значение ни с чем не совпадает) — как в базе
    for (const [t, a] of Object.entries(ir.aggregates)) for (const u of (a       ).uniqueBy ?? []) {
      const seenV = new Map                ();
      for (const x of Object.values(world[t] ?? {})) {
        if (!u.fields.every((f        ) => x[f] !== undefined && x[f] !== null)) continue;
        if (u.when && !cel(u.when, { self: withDerived(a, x) })) continue;
        const k = JSON.stringify(u.fields.map((f        ) => x[f]));
        if (seenV.has(k)) {
          fail(sc.id, `given: у ${t} ${asWritten(t, seenV.get(k))} и ${asWritten(t, x.id)} одинаковые ${u.fields.join(' + ')} = ${u.fields.map((f        ) => asWritten(refType(a.fields[f]), x[f])).join(' + ')}${u.when ? ` (среди тех, где ${u.when})` : ''} — набор уникален (@uniqueBy, иначе ${u.error}): задайте разные значения`);
          ok = false;
        }
        seenV.set(k, x.id);
      }
    }
    return ok ? world : null;
  }


  // ---------- 3. прогон по модели ----------
                
                                                                                                           
                           
                                                                                              

  // Данные события — по правилу из events.ts, по состоянию после команды.
  function eventData(event        , about        , cmd     , state      , input      )       {
    const whole = withDerived(ir.aggregates[about], state);
    return Object.fromEntries(Object.keys((ir       ).events[event] ?? {}).map(f => {
      const src = eventSource(ir, about, cmd, f);
      return [f, !src ? undefined : src.kind === 'id' ? state.id : src.kind === 'input' ? input[src.name] : whole[src.name]];
    }));
  }

  const ZERO                          = { int: 0, boolean: false, string: '', plainDate: '', utcDateTime: '', json: {} };
  // внешние правила (@externalRule) сценария: заглушка given.rules, по умолчанию выполнено
  let RULES                          = {};
  const guardOk = (expr        , c      ) => { const rc = ruleCall(ir, expr); return rc ? (RULES[rc.name] ?? true) !== rc.negated : cel(expr, c); };
  // время команды и запроса (now) — when.at / query.at сценария, иначе одно для всех
  let NOW = DEFAULT_AT;
  // список — пустой (в Go nil); необязательный — отсутствует
  const zeroParams = (params                                                       = {})       =>
    Object.fromEntries(Object.entries(params).filter(([, p]) => !p.optional && (p.type in ZERO || p.type === 'list')).map(([k, p]) => [k, p.type === 'list' ? [] : ZERO[p.type]]));
  // новый агрегат фабрики — как в Go: нулевые значения, пустые списки, необязательных нет
  const zeroState = (agg           )       => Object.fromEntries(Object.entries(agg.fields).flatMap(([k, f]) =>
    f.optional ? [] : f.type === 'list' ? [[k, []]] : f.type in ZERO ? [[k, ZERO[f.type]]] : String(f.type).startsWith('ref:') ? [[k, '']] : []));

  // @unique: значение поля не повторяется среди агрегатов вида (после команды, с созданными)
  function uniqueError(world       , created           )                     {
    for (const [t, a] of Object.entries(ir.aggregates)) for (const u of a.unique ?? []) {
      const all = [...Object.values(world[t] ?? {}), ...created.filter(c => c.type === t).map(c => c.state)];
      const vals = all.map(x => x[u.field]).filter(v => v !== undefined && v !== null);
      if (new Set(vals.map(v => JSON.stringify(v))).size !== vals.length) return u.error;
    }
    // @uniqueBy: набор полей не повторяется среди подходящих под условие (пустое значение ни с чем не совпадает)
    for (const [t, a] of Object.entries(ir.aggregates)) for (const u of (a       ).uniqueBy ?? []) {
      const all = [...Object.values(world[t] ?? {}), ...created.filter(c => c.type === t).map(c => c.state)]
        .filter(x => u.fields.every((f        ) => x[f] !== undefined && x[f] !== null) && (!u.when || cel(u.when, { self: withDerived(a, x) })));
      if (new Set(all.map(x => JSON.stringify(u.fields.map((f        ) => x[f])))).size !== all.length) return u.error;
    }
  }

  // id — агрегат команды; у фабрики не нужен (агрегат создаётся)
  // @trim, @lowerAscii на параметре — до всего остального
  const normalized = (params                                 , args      )       => {
    const out = { ...args };
    for (const [p, pd] of Object.entries     (params ?? {})) {
      if (pd.optional && out[p] === null) delete out[p];   // null у необязательного параметра — значения нет (ограничения не проверяются)
      if (pd.normalize && typeof out[p] === 'string') out[p] = pd.normalize.reduce((x        , f        ) => NORMALIZE[f](x), out[p]);
    }
    return out;
  };

  // производственный календарь: года — агрегаты @workCalendar из мира сценария (id — год)
  const calendarFrom = (world       ) => setWorkCalendar(y => (ir       ).workCalendar ? world[(ir       ).workCalendar]?.[String(y)]        : undefined);

  function run(world       , type        , id                    , cmdName        , args      , actor       = { id: '', role: 'System' })          {
    calendarFrom(world);
    try { return run0(world, type, id, cmdName, args, actor); }
    catch (e) { if (e instanceof NoWorkCalendarError) return { error: 'NoWorkCalendar' }; throw e; }
  }

  function run0(world       , type        , id                    , cmdName        , args      , actor      )          {
    const agg = ir.aggregates[type];
    const cmd = agg.commands[cmdName];
    const factory = !!cmd.factory;
    // как в Go: вызванная команда (invokes, invokesEach) выполняется от имени системы и проверяет свой @by
    if (!cmd.actors.includes(actor.role)) return { error: 'ActorNotAllowed' };
    // неуказанный параметр — нулевое значение по типу, как в Go (необязательный — отсутствует)
    args = normalized(cmd.params, args);
    // настраиваемые поля: ключ, занятый полем модели, — отказ (в базе значение пропало бы)
    for (const [p, pd] of Object.entries(cmd.params)) if (pd.type === 'json' && reservedIn(type, args[p]).length) return { error: 'InvalidInput' };
    // целые int32, int16 — в своём диапазоне (как в Go: InvalidInput)
    for (const [p, pd] of Object.entries(cmd.params)) {
      const r = pd.type === 'int' ? intRange(pd.bits) : undefined, v = args[p];
      if (r && v != null && (Number(v) < r[0] || Number(v) > r[1])) return { error: 'InvalidInput' };
    }
    const input = { ...zeroParams(cmd.params), ...args };
    const { loads, fields } = commandDependencies(cmd);
    const full = loader(world, fields);
    let state      , c      ;
    if (factory) {
      const base       = { input, actor, now: NOW };
      for (const [name, r] of Object.entries     (cmd.relations ?? {})) {
        if (!loads.has(name)) continue;
        if (r.optional && input[r.param] == null) continue;   // необязательный @ref без параметра — связи нет
        const ids           = r.many ? input[r.param] ?? [] : [input[r.param]];
        if (ids.some(x => !world[r.aggregate]?.[x])) return { error: 'NotFound' };   // нет агрегата по id из параметра
        const got = ids.map(x => full(r.aggregate, world[r.aggregate][x]));
        base[name] = r.many ? got : got[0];
      }
      c = base;
      for (const g of cmd.guards ?? []) if (!guardOk(g.expr, c)) return { error: g.error };
      id = cmd.factory .id ? String(celValue(cmd.factory .id, c)) : KINDS[type] === 'text' ? derivedId(type, '') : nextId(KINDS[type], Object.keys(world[type] ?? {}));
      if (world[type]?.[id]) return { error: 'AlreadyExists' };
      state = numbered(type, { ...zeroState(agg), id });
    } else {
      state = world[type][id ];
      const d = decide(agg, state[agg.stateField], cmdName);
      if (d.kind === 'undecided') return { undecided: `${type}.${state[agg.stateField]} × ${cmdName}` };
      if (d.kind !== 'transition') return { error: d.error, refusedCell: `${type}|${state[agg.stateField]}×${cmdName}` };
      // связанный агрегат нужен, только если на него ссылаются выражения команды (как в Go: загружается только тогда)
      // по параметру — нет агрегата с таким id: NotFound, как в Go; по полю — неполный given
      for (const [name, r] of Object.entries(relsOf(agg, cmd)))
        if (loads.has(name))
          for (const rid of relIds(r, state, input))
            if (!world[r.aggregate]?.[rid]) return { error: r.param ? 'NotFound' : `в given нет ${r.aggregate} ${rid} (нужен связи «${name}»)` };
      c = { ...ctx(agg, state, world, loads, full, cmd, input), input, actor, now: NOW };
      for (const g of cmd.guards ?? []) if (!guardOk(g.expr, c)) return { error: g.error };
    }

    const all = branchesOf(cmd);
    const i = all.findIndex(b => !b.when || cel(b.when, c));
    if (i < 0) return { error: `ни одна ветка ${cmdName} не подошла` };
    const branch = all[i];

    const next        = structuredClone(world);
    (next[type] ??= {});
    const me = next[type][id ] = { ...state, [agg.stateField]: branch.to ?? state[agg.stateField] };
    // эффекты считаются по состоянию до команды
    // необязательное поле из необязательного значения (input.x, где x не передан) — поля нет, как nil в Go
    const optValue = (f        , e        ) => {
      try { return celValue(e, c) ?? undefined; } catch (err     ) {   // null — «нет значения», как отсутствующее поле
        if (agg.fields[f]?.optional && /^[\w.]+$/.test(e) && /No such key/.test(String(err?.message))) return undefined;
        throw err;
      }
    };
    const effects = Object.fromEntries(Object.entries(branch.set ?? {}).map(([f, e]) => [f, optValue(f, e)]));
    Object.assign(me, effects);
    // фабрика: creates видит self — новый агрегат после set
    const cc = factory ? { ...c, self: withDerived(agg, me) } : c;
    const events       = [];
    const created            = [];
    const branches = [`${type}.${cmdName}#${i}`];
    const cells = [`${type}|${factory ? '*' : state[agg.stateField]}×${cmdName}`]; // в том числе ячейки вызванных команд

    for (const inv of branch.invokes ?? []) {
      // вызовы команд связанных агрегатов — по порядку, та же транзакция: ошибка любого откатывает всё.
      // У фабрики — по связи параметра; when и args видят новый агрегат после set (cc), он уже в мире (вызванная может сослаться на него)
      if (inv.when && !celValue(inv.when, cc)) continue;
      const r = relsOf(agg, cmd)[inv.relation];
      const subArgs = Object.fromEntries(Object.entries(inv.args ?? {}).map(([p, e]) => [p, celValue(e, cc)]));
      const subId = relIds(r, state, input)[0];
      const sub = run(next, r.aggregate, subId, inv.command, subArgs);
      if (!('world' in sub)) return sub;
      Object.assign(next, sub.world);
      events.push(...sub.events);
      created.push(...sub.created);
      branches.push(...sub.branches);
      cells.push(...sub.cells);
    }
    for (const ie of eachesOf(branch)) {
      // каждый из @refs или @hasMany — его собственной командой, по очереди, в той же транзакции; eachWhen — каким из них
      const r = relOrMany(agg, cmd, ie.relation) ;
      const ids = r.hasMany ? backRefs(world, { aggregate: r.aggregate, ...r.hasMany }, state.id).map(x => x.id          ) : relIds(r, state, input);
      for (const rid of ids) {
        if (!next[r.aggregate]?.[rid]) return { error: 'NotFound' };
        const item = full(r.aggregate, next[r.aggregate][rid]);
        if (ie.when && !cel(ie.when, { ...c, item })) continue;
        const subArgs = Object.fromEntries(Object.entries(ie.args ?? {}).map(([p, e]) => [p, celValue(e, { ...c, item })]));
        const sub = run(next, r.aggregate, rid, ie.command, subArgs);
        if (!('world' in sub)) return sub;
        Object.assign(next, sub.world);
        events.push(...sub.events);
        created.push(...sub.created);
        branches.push(...sub.branches);
        cells.push(...sub.cells);
      }
    }

    // упрощение: аргументы команды с именами полей записываются в состояние (настоящие эффекты — позже)
    // только параметры эффекта агента (модель их не читает): параметр, который читают выражения (input.wagons), — данные
    // команды, а не новое значение поля; Go его не копирует
    const agentArgs = new Set(agentParams(cmd));
    if (!createsOf(branch).length || factory) for (const [k, v] of Object.entries(args)) if (agg.fields[k] && !(k in effects) && agentArgs.has(k)) me[k] = v;
    const made                                    = [];
    // создаваемые — по порядку записи; creates.when — по состоянию до команды, у фабрики — по новому агрегату после set (cc)
    const named       = {}, cc0 = cc;   // созданные по имени (as): следующие creates читают их
    for (const cr of createsOf(branch)) {
      const cc = { ...cc0, ...named };
      if (cr.when && !celValue(cr.when, cc)) continue;
      const target = ir.aggregates[cr.aggregate];
      const copied = Object.fromEntries((cr.copy ?? []).map(k => [k, state[k]]));
      const nid = cr.id ? String(celValue(cr.id, cc)) : KINDS[cr.aggregate] === 'text' ? derivedId(cr.aggregate, state.id)
        : nextId(KINDS[cr.aggregate], [...Object.keys(next[cr.aggregate] ?? {}), ...made.filter(m => m.type === cr.aggregate).map(m => String(m.state.id))]);
      // как в Go: нулевые значения, затем копия, ссылка, set (не образец)
      const s       = { ...zeroState(target), ...structuredClone(copied), id: nid, [target.stateField]: cr.status, ...(cr.link ? { [cr.link]: state.id } : {}) };
      // необязательное поле из необязательного значения (self.executorId без значения) — поля нет, как nil в Go
      for (const [k, e] of Object.entries(cr.set ?? {})) {
        let v         ;
        try { v = celValue(e, cc); } catch (err     ) {
          if (target.fields[k]?.optional && /^[\w.]+$/.test(e) && /No such key/.test(String(err?.message))) v = undefined; else throw err;
        }
        if (v == null) delete s[k]; else s[k] = v;   // null — поля нет
      }
      // одноимённый параметр — в созданный, только если поле не задано в creates.set (как в Go)
      if (!factory) for (const [k, v] of Object.entries(args)) if (target.fields[k] && !(k in (cr.set ?? {}))) s[k] = v;
      if (cr.backlink) me[cr.backlink] = agg.fields[cr.backlink].type === 'list' ? [...(me[cr.backlink]          ?? []), s.id] : s.id;
      if (next[cr.aggregate]?.[nid] || (cr.aggregate === type && nid === id)) return { error: 'AlreadyExists' };
      made.push({ type: cr.aggregate, state: numbered(cr.aggregate, s), emits: cr.emits ?? [] });
      if (cr.as) named[cr.as] = made[made.length - 1].state;
    }
    for (const e of branch.emits) events.push({ name: e, data: eventData(e, type, cmd, me, c.input) });
    // события о созданных — после событий самого агрегата, по порядку создания
    for (const m of made) for (const e of m.emits) events.push({ name: e, data: eventData(e, m.type, cmd, m.state, c.input) });
    // вызовы подменили next[type] копией из своего мира: свой агрегат — с изменениями после них (backlink и т. п.), как в Go
    next[type][id ] = me;
    // фабрика: новый агрегат — первый из созданных, а не изменённый
    if (factory) { delete next[type][id ]; created.unshift({ type, state: me }); }
    created.push(...made.map(({ type: t, state: st }) => ({ type: t, state: st })));
    const ue = uniqueError(next, created);
    if (ue) return { error: ue };
    return { world: next, created, events, branches, cells };
  }

  // ---------- уведомления (@notify, @unnotify) ----------
  // По событиям команды, по состоянию после неё (созданные агрегаты — тоже). Порядок: события, правила, получатели.
  const coveredNotes = new Set        ();   // "notify#i" / "unnotify#i" — правило сработало в сценарии, который его проверяет
  function notesOf(events      , world       , created           )                                                                              {
    const notes         = [], withdrawn           = [], fired           = [];
    const find = (agg        , id        ) => created.find(c => c.type === agg && c.state.id === id)?.state ?? world[agg]?.[id];
    for (const e of events) {
      const R = notifyRules(ir, e.name);
      if (!R.notes.length && !R.withdraws.length) continue;
      const full = loader(world, R.fields);
      const c       = { event: e.data, now: NOW };   // now — время команды (at сценария)
      for (const rn of R.rels) {
        const r = ir.eventRelations [e.name][rn], rid = e.data[r.field];
        if (rid == null) continue;   // необязательное поле без значения — связи нет (в CEL — под has)
        const s = find(r.aggregate, rid);
        if (!s) return { error: `в given нет ${r.aggregate} ${rid} (нужен уведомлению о ${e.name}: связь «${rn}»)` };
        c[rn] = full(r.aggregate, s);
      }
      for (const w of R.withdraws) if (!w.when || cel(w.when, c)) {
        const key = String(celValue(w.key, c));
        withdrawn.push(key); fired.push(`unnotify#${ir.unnotify .indexOf(w)}`);
        // уведомление, выпущенное событием этой же команды раньше, снимается тоже — до отправки (как в Go: одна транзакция)
        for (let i = notes.length - 1; i >= 0; i--) if (notes[i].key === key) notes.splice(i, 1);
      }
      for (const n of R.notes) {
        if (n.when && !cel(n.when, c)) continue;
        fired.push(`notify#${ir.notify .indexOf(n)}`);
        // необязательный получатель (to — поле?): нет значения — нет получателя
        let to         ;
        try { to = celValue(n.to, c); } catch (e     ) { if (n.opt && /No such key/.test(String(e?.message))) continue; throw e; }
        if (to == null) continue;
        const text = String(celValue(n.text, c));
        const link = n.link ? String(celValue(n.link, c)) : '', key = n.key ? String(celValue(n.key, c)) : '';
        for (const id of [...new Set((Array.isArray(to) ? to : [to])            )]) if (id) notes.push({ to: id, text, link, key, event: e.name, class: n.class ?? '' });
      }
    }
    return { notes, withdrawn, fired };
  }

  // ---------- запрос к представлению ----------
  const coveredViews = new Set        ();   // "Type.View"
  const coveredViewErrors = new Set        (); // "Type.View:Error"

  // Порядок как в Go: ключи @orderBy, затем id; строки — побайтно.
  const cmpVal = (a     , b     ) => (a === b ? 0 : a < b ? -1 : 1);
  // порядок представления: ключи @orderBy, затем id (числовой ключ — как число: 9 раньше 10, как в Go и Postgres)
  // поле связанной записи («clinic.name», o.rel) — из записи, на которую ссылается строка (нет ссылки или записи — пусто)
  function rowCmp(type        , keys                                                , world        ) {
    const num = KINDS[type] === 'number';
    const idCmp = (x        , y        ) => (num ? (x.length - y.length || cmpVal(x, y)) : cmpVal(x, y));
    const val = (r      , k                              ) => k.rel ? (r[k.rel.field] == null ? undefined : world?.[k.rel.aggregate]?.[String(r[k.rel.field])]?.[k.rel.target]) : r[k.field];
    return (a      , b      ) => {
      for (const k of keys) {
        const x = val(a, k), y = val(b, k);
        if (x == null || y == null) { if (x == null && y == null) continue; return x == null ? 1 : -1; }   // пустые — в конце
        const c = cmpVal(x, y); if (c) return k.desc ? -c : c;
      }
      return idCmp(String(a.id), String(b.id));
    };
  }
  function order(type        , list        , keys                                                , world        )         {
    return [...list].sort(rowCmp(type, keys, world));
  }

  // Контекст CEL для чтения: self, его связи и обратные связи (@hasMany) — те, на которые ссылается выражение.
  // Связь по полю, которой нет в given, — неполный сценарий.
  function readCtx(type        , self      , world       , exprs             )                                    {
    const { roots, fields } = dependencies(exprs);
    const agg = ir.aggregates[type];
    for (const [name, r] of Object.entries(relsOf(agg)))
      if (roots.has(name))
        for (const rid of relIds(r, self, {}))
          if (!world[r.aggregate]?.[rid]) return { error: `в given нет ${r.aggregate} ${rid} (нужен связи «${name}» у ${type} ${self.id})` };
    return { ctx: ctx(agg, self, world, roots, loader(world, fields)) };
  }

                                                                                  // all — без страниц (счётчик); sort — @sortable
  function runQuery(world       , type        , view        , args      , actor      , page       = {})                                                                                       {
    calendarFrom(world);
    try { return runQuery0(world, type, view, args, actor, page); }
    catch (e) { if (e instanceof NoWorkCalendarError) return { error: 'NoWorkCalendar' }; throw e; }
  }

  // сводка: ключ — поле или day/month/year от даты (момента — в поясе проекта); итоги — как в Go и SQL
  // ISO-неделя (2026-W05) и квартал (2026-Q1) даты ГГГГ-ММ-ДД — как specrt.ISOWeek / specrt.Quarter
  function isoWeek(d        )         {
    const t = new Date(d + 'T00:00:00Z'), day = (t.getUTCDay() + 6) % 7;   // понедельник — 0
    t.setUTCDate(t.getUTCDate() - day + 3);                                // четверг этой недели — её год
    const y = t.getUTCFullYear(), first = new Date(Date.UTC(y, 0, 4));
    const w = 1 + Math.round(((t.getTime() - first.getTime()) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
    return `${y}-W${String(w).padStart(2, '0')}`;
  }
  const quarterOf = (d        ) => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
  // среднее, взвешенное: Σ(значение × вес) × 10^shift / Σ вес, половина — от нуля (как specrt.Weighted)
  function weightedRound(num        , den        , shift        )         {
    const n = num * 10n ** BigInt(shift), neg = (n < 0n) !== (den < 0n), a = n < 0n ? -n : n, d = den < 0n ? -den : den;
    const q = (2n * a + d) / (2n * d);
    return scenarioInteger(neg ? -q : q);
  }

  // сводка: ключи и итоги — поля или выражения над записью, её правилами и связями (как в Go); строки — по ключам, пустые — в конце
  function summarize(type        , S                                                 , picked        , base      , world       )                             {
    const agg = ir.aggregates[type];
    const exprs = summaryExpressions(S);
    const dateOfAny = (x         , moment         ) => (moment ? dateOf(String(x)) : String(x));
    const keyOf = (k                         , self      , c      ) => {
      const x = k.field ? self[k.field] : celValue(k.expr , c);
      if (x == null || !k.fn) return x ?? null;
      // момент (…T…Z) — дата в поясе проекта; дата — как есть
      const d = dateOfAny(x, k.field ? agg.fields[k.field].type === 'utcDateTime' : /T/.test(String(x)));
      return k.fn === 'day' ? d : k.fn === 'month' ? d.slice(0, 7) : k.fn === 'week' ? isoWeek(d) : k.fn === 'quarter' ? quarterOf(d) : Number(d.slice(0, 4));
    };
    const val = (t                           , self      , c      ) => (t.field ? self[t.field] : celValue(t.expr , c));
    const groups = new Map              ();
    const acc = new Map                                                  ();
    const med = new Map                                ();
    for (const self of picked) {
      const rc = readCtx(type, self, world, exprs);
      if ('error' in rc) return rc;
      const c = { ...rc.ctx, ...base };
      const kv = S.keys.map(k => keyOf(k, self, c)), gk = JSON.stringify(kv);
      let row = groups.get(gk);
      if (!row) {
        row = Object.fromEntries(S.keys.map((k, i) => [k.name, kv[i]]));
        for (const t of S.totals) row[t.name] = t.fn === 'count' ? 0 : t.fn === 'sum' ? 0n : null;
        groups.set(gk, row);
        acc.set(row, Object.fromEntries(S.totals.filter(t => t.fn === 'avg' || t.fn === 'avgWeighted').map(t => [t.name, { sum: 0n, n: 0n }])));
        med.set(row, Object.fromEntries(S.totals.filter(t => t.fn === 'median').map(t => [t.name, []            ])));
      }
      for (const t of S.totals) {
        if (t.fn === 'count') { if (!t.cond || cel(t.cond, c)) row[t.name]++; continue; }
        const x = val(t, self, c);
        if (x == null) continue;
        if (t.fn === 'sum') row[t.name] += BigInt(x          );
        else if (t.fn === 'avg') { const a = acc.get(row) [t.name]; a.sum += BigInt(x       ); a.n += 1n; }
        else if (t.fn === 'median') med.get(row) [t.name].push(BigInt(x       ));
        else if (t.fn === 'avgWeighted') {
          const w = celValue(t.weight , c);
          if (w == null) continue;
          const a = acc.get(row) [t.name]; a.sum += BigInt(x       ) * BigInt(w       ); a.n += BigInt(w       );
        }
        else if (row[t.name] == null || (t.fn === 'min' ? x < row[t.name] : x > row[t.name])) row[t.name] = scenarioInteger(x          );
      }
    }
    // Промежуточная сумма может выйти за диапазон number и вернуться в него.
    for (const t of S.totals) if (t.fn === 'sum')
      for (const row of groups.values()) row[t.name] = scenarioInteger(row[t.name]);
    // среднее: сумма × 10^shift / количество (вес), половина — от нуля (как round() в Postgres и specrt)
    for (const [row, a] of acc) for (const [n, { sum, n: cnt }] of Object.entries(a)) {
      const t = S.totals.find(x => x.name === n) ;
      row[n] = cnt ? weightedRound(sum, cnt, t.shift ?? 0) : null;
    }
    // медиана: чётное число значений — среднее двух средних; точность поля строки, половина — от нуля (как specrt.Median)
    for (const [row, m] of med) for (const [n, vs] of Object.entries(m)) {
      if (!vs.length) continue;
      vs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const mid = vs.length % 2 ? [vs[(vs.length - 1) / 2]] : [vs[vs.length / 2 - 1], vs[vs.length / 2]];
      const t = S.totals.find(x => x.name === n) ;
      row[n] = weightedRound(mid.reduce((s, v) => s + v, 0n), BigInt(mid.length), t.shift ?? 0);
    }
    // пустой ключ ("" и нет значения) — в конце (как Go: specrt.CompareGroupKey, и SQL: NULLIF(…, '') NULLS LAST)
    const empty = (x         ) => x == null || x === '';
    return [...groups.values()].sort((a, b) => {
      for (const k of S.keys) {
        const x = a[k.name], y = b[k.name];
        if (empty(x) || empty(y)) { if (empty(x) && empty(y)) continue; return empty(x) ? 1 : -1; }
        const c = cmpVal(x, y); if (c) return c;
      }
      return 0;
    });
  }

  function runQuery0(world       , type        , view        , args      , actor      , page      )                                                                                       {
    const agg = ir.aggregates[type], v = agg.views [view];
    const input = { ...zeroParams(v.params), ...normalized(v.params, args) };
    const base       = { input, actor, now: NOW };
    // связи параметров — только те, на которые ссылаются проверки (как в Go: загружаются только тогда)
    const { roots, fields } = dependencies((v.guards ?? []).map(g => g.expr));
    const full = loader(world, fields);
    for (const [name, r] of Object.entries(v.relations ?? {})) {
      if (!roots.has(name)) continue;
      const ids           = r.many ? input[r.param] ?? [] : [input[r.param]];
      const found = ids.map(id => world[r.aggregate]?.[id]);
      if (found.some(x => !x)) return { error: 'NotFound' };   // нет агрегата по id из параметра
      const got = found.map(x => full(r.aggregate, x ));
      base[name] = r.many ? got : got[0];
    }
    for (const g of v.guards ?? []) if (!cel(g.expr, base)) return { error: g.error };
    const picked         = [];
    for (const self of Object.values(world[type] ?? {})) {
      if (v.filter) {
        const rc = readCtx(type, self, world, v.filter);
        if ('error' in rc) return rc;
        if (!cel(v.filter, { ...rc.ctx, ...base })) continue;
      }
      picked.push(self);
    }
    // порядок: sort из запроса (@sortable) или @orderBy
    let keys = v.order;
    if (page.sort !== undefined && page.sort.trim()) {
      keys = page.sort.split(',').map(p => p.trim()).map(p => (p.startsWith('-') ? { field: p.slice(1), desc: true } : { field: p }));
      if (!v.sortable || keys.some(k => !v.sortable .includes(k.field)) || new Set(keys.map(k => k.field)).size !== keys.length) return { error: 'InvalidInput' };
    }
    // сводка (@groupBy, @totals): группы по ключам, итоги; строки — по ключам (пустые — в конце)
    if (v.summary) {
      const rows = summarize(type, v.summary, picked, base, world);
      return 'error' in rows ? rows : { ids: [], rows };
    }
    let sorted = order(type, picked, keys, world), more                     ;
    // страница (@page): после записи after (по порядку представления), не больше limit (по умолчанию size, не больше max)
    if (v.page && !page.all) {
      if (page.after !== undefined) {
        const ax = world[type]?.[page.after];
        if (!ax) return { error: `after: ${page.after} — нет в given` };
        const cmp = rowCmp(type, keys);
        sorted = sorted.filter(x => cmp(x, ax) > 0);
      }
      const lim = Math.min(page.limit ?? v.page.size, v.page.max);
      more = sorted.length > lim;
      sorted = sorted.slice(0, lim);
    }
    if (!v.projection) return { ids: sorted.map(x => x.id), ...(more !== undefined ? { more } : {}) };
    // проекция: поля считаются по агрегату после фильтра и порядка
    const pexprs = Object.values(v.projection.fields);
    const items         = [];
    for (const self of sorted) {
      const rc = readCtx(type, self, world, pexprs);
      if ('error' in rc) return rc;
      items.push(Object.fromEntries(Object.entries(v.projection.fields).map(([f, e]) => [f, celValue(e, { ...rc.ctx, ...base })])));
    }
    return { ids: sorted.map(x => x.id), items, ...(more !== undefined ? { more } : {}) };
  }

  function checkQuery(sc               ) {
    const type = viewOwnerOf(ir, sc.query.view);
    if (!type) { fail(sc.id, `нет представления ${sc.query.view}`, 'scenario.view'); return; }
    const v = ir.aggregates[type].views [sc.query.view];
    const denied = !v.actors.includes(sc.query.actor);
    if (!results && denied && !('error' in sc.then && sc.then.error === 'ActorNotAllowed'))
      fail(sc.id, `${sc.query.actor} не может смотреть ${sc.query.view} (разрешено: ${v.actors.join(', ')}; отказ — then: { error: ActorNotAllowed })`);
    for (const [k, x] of Object.entries(sc.query.args)) {
      const p = v.params[k];
      if (!p) fail(sc.id, `у ${sc.query.view} нет параметра «${k}»`);
      else if (p.type === 'enum' && !p.values.includes(x)) fail(sc.id, `${sc.query.view}.${k} = «${x}» — не значение ${p.enum} (${p.values.join(', ')})`);
    }
    for (const [k, p] of Object.entries     (v.params))
      if (!p.optional && p.type !== 'boolean' && !(k in sc.query.args)) fail(sc.id, `не передан параметр «${k}» представления ${sc.query.view}`);
    const world = buildWorld(sc       );
    if (!world) return;
    // ссылка из given на агрегат с @externalId или на значение справочника, которых в given нет: в Postgres создаётся запись-заготовка,
    // и представление по этому агрегату её увидит (в памяти и в симуляторе её нет)
    for (const [t, byId] of Object.entries(world)) for (const state of Object.values(byId)) for (const r of Object.values     ((ir.aggregates[t]       ).relations ?? {}))
      if (r.aggregate === type && STUB_TARGETS.has(type)) for (const rid of [state[r.field]].flat().filter(Boolean))
        if (!world[type]?.[rid          ]) earlyRemarks.push(`${sc.id}: given ${t}.${r.field} ссылается на ${type}, которого нет в given, а представление — по ${type}: в Postgres в списке появится запись-заготовка — добавьте ${type} в given`);
    if (sc.query.sort !== undefined && !v.sortable) fail(sc.id, `sort — у представления с @sortable; у ${sc.query.view} его нет`);
    if ((sc.query.limit !== undefined || sc.query.after !== undefined) && !v.page) fail(sc.id, `limit и after — у представления с @page; у ${sc.query.view} его нет`);
    if (sc.query.count && !v.count) fail(sc.id, `count — у представления с @count; у ${sc.query.view} его нет`);
    if (!results && !!sc.query.count !== ('count' in sc.then) && !('error' in sc.then)) fail(sc.id, `счётчик: query.count: true и then: { count: N } — вместе`);
    if (!results && 'more' in sc.then && sc.then.more !== undefined && !v.page) fail(sc.id, `then.more — у представления с @page; у ${sc.query.view} его нет`);
    const out      = denied ? { error: 'ActorNotAllowed' } : runQuery(world, type, sc.query.view, { ...sc.query.args }, { id: sc.query.as ?? '', role: sc.query.actor }, sc.query.count ? { all: true } : { limit: sc.query.limit, after: sc.query.after, sort: sc.query.sort });
    if (results) {
      // Идентификаторы исходных строк проекции не входят в её результат.
      if ('error' in out) observe(sc, world, out);
      else if (sc.query.count) observe(sc, world, { count: out.ids.length });
      else if (out.items) observe(sc, world, { items: out.items, more: out.more });
      else observe(sc, world, out);
      return;
    }
    if (!('error' in out) && !('error' in sc.then)) cover(coveredViews, `${type}.${sc.query.view}`);
    if ('error' in sc.then) {
      if (!('error' in out)) fail(sc.id, `ожидалась ошибка ${sc.then.error}, а модель показывает [${out.ids.join(', ')}]`);
      else if (out.error !== sc.then.error) fail(sc.id, `ожидалась ошибка ${sc.then.error}, модель даёт ${out.error}`);
      else cover(coveredViewErrors, `${type}.${sc.query.view}:${out.error}`);
    } else if ('error' in out) fail(sc.id, `ожидался список, а модель даёт ошибку ${out.error}${out.error === 'NotFound' ? ' — нет агрегата по id из параметра: добавьте его в given' : ''}`);
    else if ('count' in sc.then) {
      if (out.ids.length !== sc.then.count) fail(sc.id, `then.count: ${sc.then.count}, модель: ${out.ids.length}`);
    } else if ('items' in sc.then || 'rows' in sc.then) {
      // строки результата: проекция или сводка; в сценарии items и rows — одно и то же (сравниваются указанные поля, по порядку)
      const want         = (sc.then       ).items ?? (sc.then       ).rows, got                     = out.items ?? out.rows;
      if (!got) { fail(sc.id, `then.items / then.rows — у проекции (@project) или сводки (@groupBy); ${sc.query.view} отдаёт агрегаты: then: { ids: [...] }`); return; }
      if (got.length !== want.length) fail(sc.id, `then: ${want.length} строк(и), модель даёт ${got.length}: ${JSON.stringify(got)}`);
      else want.forEach((w, i) => {
        for (const [k, x] of Object.entries(w))
          if (!(k in got[i])) fail(sc.id, `then[${i}]: в строке нет поля «${k}»`);
          else if (!partial(got[i][k], x)) fail(sc.id, `then[${i}].${k} = ${JSON.stringify(x)}, модель даёт ${JSON.stringify(got[i][k])}`);
      });
    } else if (out.items || out.rows) fail(sc.id, `${sc.query.view} — ${out.rows ? 'сводка' : 'проекция'}: then: { rows: [{ поля }, ...] } (или items)`);
    else if (out.ids.join(',') !== sc.then.ids.join(','))
      fail(sc.id, `then: ids [${sc.then.ids.join(', ')}], модель даёт [${out.ids.join(', ')}]`);
    else if (sc.then.more !== undefined && out.more !== sc.then.more)
      fail(sc.id, `then.more: ${sc.then.more}, модель: ${out.more ? 'страница не последняя' : 'дальше записей нет'}`);
  }

  // ---------- чтение по id ----------
  const coveredReads = new Set        ();   // "Type:ok" / "Type:NotFound" / ...
  function checkRead(sc              ) {
    const { type, id, actor } = sc.read;
    const agg = ir.aggregates[type];
    if (!agg) { fail(sc.id, `read: нет агрегата ${type}`, 'scenario.read'); return; }
    const world = buildWorld(sc       );
    if (!world) return;
    const out = (()                                      => {
      const rule = agg.read;
      if (actor === 'System' || rule?.none || (rule?.actors && !rule.actors.includes(actor))) return { error: 'ActorNotAllowed' };
      const self = world[type]?.[id];
      if (!self) return { error: 'NotFound' };
      for (const g of rule?.guards ?? []) {
        const rc = readCtx(type, self, world, g);
        if ('error' in rc) return rc;
        if (!cel(g, { ...rc.ctx, actor: { id: sc.read.as ?? '', role: actor } })) return { error: 'NotFound' };   // чужое неотличимо от несуществующего
      }
      return { state: withDerived(agg, self) };
    })();
    if (results) { observe(sc, world, out); return; }
    cover(coveredReads, `${type}:${'error' in out ? out.error : 'ok'}`);
    if ('error' in sc.then) {
      if (!('error' in out)) fail(sc.id, `ожидалась ошибка ${sc.then.error}, а чтение проходит`);
      else if (out.error !== sc.then.error) fail(sc.id, `ожидалась ошибка ${sc.then.error}, модель даёт ${out.error}`);
    } else if ('error' in out) fail(sc.id, `ожидалось чтение, а модель даёт ошибку ${out.error}`);
    else for (const [k, v] of Object.entries(sc.then.fields))
      if (!same(out.state[k], v)) fail(sc.id, `then: ${type}.${k} = ${JSON.stringify(v)}, модель даёт ${JSON.stringify(out.state[k])}`);
  }

  // ---------- проход по сценариям ----------
  const coveredCells = new Set        ();    // "Type|Status×Command"
  const coveredBranches = new Set        (); // "Type.Command#i"
  // Зачёт только после сравнения всех ожиданий сценария, включая события и уведомления.
  const observations                          = [];
  const cover = (set             , key        ) => observations.push([set, key]);
  const passed = new Set        ();
  // Поля, которые в сценарии меняются, но модель их не меняет: это делает код агента, проверяют Go-тесты.
  // Поле, которое по сценарию не меняется, симулятор проверяет и у команды с кодом агента.
  // поля, которые пишет код агента: симулятор их не знает, проверяют Go-тесты. Агрегат.Команда -> поле -> сценарии
  const skipped = new Map                               ();
  const skip = (cmd        , field        , id        ) => {
    const m = skipped.get(cmd) ?? new Map                  ();
    m.set(field, [...(m.get(field) ?? []), id]);
    skipped.set(cmd, m);
  };

  // Поля, которые команда меняет формально (модель знает как) — остальные меняет агент.
  function formalFields(cmd         , agg           , args      ) {
    const own = new Set        ([agg.stateField, ...Object.keys(args)]); // аргументы с именем поля — приближение эффекта агента
    const created = new Set        (['id']);
    for (const b of branchesOf(cmd)) {
      Object.keys(b.set ?? {}).forEach(f => own.add(f));
      for (const cr of createsOf(b)) {
        const t = ir.aggregates[cr.aggregate];
        [t.stateField, cr.link, ...(cr.copy ?? []), ...Object.keys(cr.set ?? {}), ...Object.keys(args)].forEach(f => { if (f) created.add(f); });
        if (cr.backlink) own.add(cr.backlink);
      }
      if (b.invokes.length || b.invokesEach.length) own.add('*related'); // связанные агрегаты меняются их собственными командами — формально
    }
    if (cmd.factory) own.forEach(f => created.add(f));   // фабрика: её агрегат — созданный
    return { own, created };
  }

  for (const file of files) {
    log(`\nСценарии: ${file.path}\n`);
    for (const [i, sc] of file.scenarios.entries()) {
      current = { scenario: sc.id, location: file.points[i], command: sc.when?.command };
      const before = summary.errors;
      observations.length = 0;
      try { checkScenario(sc, file); } catch (e     ) {
        // Ошибка вычисления относится к одному сценарию, остальные проверяются.
        const key = /No such key: (\w+)/.exec(String(e?.message ?? e))?.[1];
        const cmd = sc.when?.command, owner = cmd ? ownerOf(ir, cmd) : undefined;
        const isParam = key && cmd && owner && ir.aggregates[owner].commands[cmd].params[key];
        fail(sc.id, key && isParam ? `у команды ${cmd} в сценарии нет параметра ${key} (необязательный — в модели через has(input.${key}))`
          : key ? `нет значения «${key}» (необязательное поле — в модели через has(….${key}))`
          : `ошибка вычисления: ${String(e?.message ?? e).split('\n')[0]}`, 'scenario.evaluation');
      }
      if (summary.errors === before) {
        for (const [set, key] of observations) set.add(key);
        passed.add(sc.id);
        log(`  ✔ ${sc.id}`);
      }
    }
  }

  function observe(sc          , world       , result      ) {
    if (results?.has(sc.id)) return;
    if (result.error && !ir.errors.includes(result.error) && !BUILTIN_ERRORS.includes(result.error)) {
      results?.set(sc.id, { reason: result.error });
      return;
    }
    const input = { world, action: sc.when ?? sc.query ?? sc.read, rules: RULES };
    results?.set(sc.id, { input, result: noNulls(result) });
  }

  function checkScenario(sc     , file     ) {
    NUMSEQ = new Map();
    RULES = sc.rules ?? {};
    for (const [k, v] of Object.entries(RULES)) if (!(ir       ).rules?.[k] || typeof v !== 'boolean') fail(sc.id, `given.rules.${k} — ${(ir       ).rules?.[k] ? 'true или false' : `нет внешнего правила ${k} (@externalRule)`}`);
    NOW = (sc.when ?? sc.query)?.at ?? DEFAULT_AT;
    for (const e of IDS.get(sc.id)?.errors ?? []) fail(sc.id, e);
    if (!file.sections?.[sc.section]) fail(sc.id, `нет раздела «${sc.section}»`, 'scenario.section');
    if (!results && 'error' in sc.then && !(ir       ).errors.includes(sc.then.error) && !BUILTIN_ERRORS.includes(sc.then.error))
      fail(sc.id, `then.error: нет ошибки ${sc.then.error} (ошибки модели — @error; встроенные: ${BUILTIN_ERRORS.join(', ')})`);
    if (sc.query) { checkQuery(sc); return; }
    if (sc.read) { checkRead(sc); return; }

    const type = ownerOf(ir, sc.when.command);
    if (!type) { fail(sc.id, `нет команды ${sc.when.command}`, 'scenario.command'); return; }
    const agg = ir.aggregates[type];
    const cmd = agg.commands[sc.when.command];
    const denied = !cmd.actors.includes(sc.when.actor);
    if (!results && denied && !('error' in sc.then && sc.then.error === 'ActorNotAllowed'))
      fail(sc.id, `${sc.when.actor} не может выполнять ${sc.when.command} (разрешено: ${cmd.actors.join(', ')}; отказ — then: { error: ActorNotAllowed })`);
    const factory = !!cmd.factory;
    // actor.id пишется в ссылку на участника (@participant), а as: нет — id пустой: в памяти проходит, в Postgres ключ "" не число
    if (!results && ir.participant && !sc.when.as && !('error' in sc.then)) {
      const writes = (t        , set                  ) => Object.entries        ((set ?? {})       )
        .filter(([f, e]) => dependencies(e).paths.has('actor.id') && refType(ir.aggregates[t]?.fields[f]) === ir.participant).map(([f]) => `${t}.${f}`);
      const hit = branchesOf(cmd).flatMap((b     ) => [...writes(type, b.set), ...createsOf(b).flatMap((cr     ) => writes(cr.aggregate, cr.set))]);
      // замечание, а не ошибка: при ключе-коде участника и необязательной ссылке пустой id в Postgres станет NULL (КНО);
      // при числовом ключе запись упадёт — invalid input syntax for type bigint: ""
      if (hit.length) earlyRemarks.push(`${sc.id}: ${sc.when.command} пишет actor.id в ссылку на участника ${ir.participant} (${[...new Set(hit)].join(', ')}), а as: нет — id пустой; при числовом ключе участника запись в Postgres не пройдёт: задайте as:`);
    }
    if (!factory && !sc.given[type]) { fail(sc.id, `${sc.when.command} — команда ${type}, но в given нет ${type}`); return; }
    if (factory && sc.when.on) fail(sc.id, `when.on у фабрики не нужен: агрегат создаётся`);
    for (const [k, v] of Object.entries(sc.when.args)) {
      const p = cmd.params[k];
      if (!p) fail(sc.id, `у ${sc.when.command} нет параметра «${k}»`);
      else if (p.type === 'enum' && (typeof v !== 'string' || !p.values?.includes(v))) fail(sc.id, `${sc.when.command}.${k} = «${v}» — не значение ${p.enum} (${p.values?.join(', ')})`);
      else if (!results && p.type === 'json' && reservedIn(type, v).length && (!('error' in sc.then) || sc.then.error !== 'InvalidInput'))
        fail(sc.id, `${sc.when.command}.${k}: ${reservedIn(type, v).map(x => reservedText(type, x)).join('; ')} — команда откажет InvalidInput: задайте поле модели`);
      else if (p.type === 'list' && p.of?.type === 'enum' && Array.isArray(v))
        for (const x of v) if (!p.of.values?.includes(x)) fail(sc.id, `${sc.when.command}.${k}: «${x}» — не значение ${p.of.enum} (${p.of.values?.join(', ')})`);
    }

    const world = buildWorld(sc);
    const targetId = world && !factory ? (sc.when.on ?? Object.keys(world[type])[0]) : undefined;
    if (world && !factory && !world[type][targetId ]) fail(sc.id, `when.on: в given нет ${type} ${sc.when.on}`);
    else if (world) {
      const execute = (w       , args      )          => denied ? { error: 'ActorNotAllowed' }
        : run(w, type, targetId, sc.when.command, args, { id: sc.when.as ?? '', role: sc.when.actor });
      if (trace) {
        let current = world;
        const refs = Object.entries        (sc.given).flatMap(([t, records]) => records.map(data => {
          const a = ir.aggregates[t];
          return { t, id: String(data.id ?? a.examples?.[data[a.stateField]]?.id ?? a.examples?.base?.id) };
        }));
        if (targetId) trace.initial = withDerived(agg, world[type][targetId]);
        for (const args of trace.args) {
          const out = execute(current, args);
          if ('undecided' in out) throw new Error(`модель не определяет ${out.undecided}`);
          const step       = { states: {}, created: [], events: [], notified: [], withdrawn: [] };
          if ('error' in out) {
            if (!ir.errors.includes(out.error) && !BUILTIN_ERRORS.includes(out.error)) throw new Error(out.error);
            step.error = out.error;
          } else {
            const nt = notesOf(out.events, out.world, out.created);
            if ('error' in nt) throw new Error(nt.error);
            current = out.world;
            step.events = out.events;
            step.notified = nt.notes;
            step.withdrawn = nt.withdrawn;
            for (const { type: t, state } of out.created) {
              (current[t] ??= {})[state.id] = state;
              step.created.push({ type: t, state: withDerived(ir.aggregates[t], state) });
            }
          }
          // При отказе проверяем и откат: сравниваем всё исходное состояние.
          for (const { t, id } of refs)
            (step.states[t] ??= {})[id] = withDerived(ir.aggregates[t], current[t][id]);
          if ('world' in out) {
            for (const { type: t, state } of out.created) refs.push({ t, id: state.id });
            for (const { t, id } of refs) {
              const bad = violated(ir.aggregates[t], current[t][id]);
              if (bad.length) step.violation = `${t}.${bad[0].id}`;
            }
          }
          trace.steps.push(step);
        }
        return;
      }
      const out = execute(world, sc.when.args);

      if (results) {
        if ('undecided' in out) results.set(sc.id, { reason: `модель не определяет ${out.undecided}` });
        else if ('error' in out) observe(sc, world, { error: out.error });
        else {
          const nt = notesOf(out.events, out.world, out.created);
          if ('error' in nt) { results.set(sc.id, { reason: nt.error }); return; }
          // then видит и вычисляемые поля. Не включаем в результат команды
          // справочники и остальные исходные данные, которые она не меняла.
          const states        = {};
          for (const [t, records] of Object.entries(out.world)) for (const [id, state] of Object.entries(records)) {
            if ((t === type && id === targetId) || !same(state, world[t]?.[id]))
              (states[t] ??= {})[id] = withDerived(ir.aggregates[t], state);
          }
          const created = out.created.map(({ type, state }) => ({ type, state: withDerived(ir.aggregates[type], state) }));
          observe(sc, world, { states, created, events: out.events, notified: nt.notes, withdrawn: nt.withdrawn });
        }
        return;
      }

      if ('undecided' in out) fail(sc.id, `модель не определяет ${out.undecided}`);
      else if ('error' in sc.then) {
        if (!('error' in out)) fail(sc.id, `ожидалась ошибка ${sc.then.error}, а модель выполняет команду успешно`);
        else if (out.error !== sc.then.error) fail(sc.id, `ожидалась ошибка ${sc.then.error}, модель даёт ${out.error}`);
        else if (out.refusedCell) cover(coveredCells, out.refusedCell);
      } else if ('error' in out) fail(sc.id, `ожидался успех, а модель даёт ошибку ${out.error}${out.error === 'NotFound' ? ' — нет агрегата по id из параметра: добавьте его в given' : ''}`);
      else {
        const agentFx = agentParams(cmd).length > 0;
        const formal = formalFields(cmd, agg, sc.when.args);
        for (const [t, list] of Object.entries        (sc.then.states)) list.forEach((data, i) => {
          // агрегат в then — по id, иначе по порядку в given
          const tid = data.id ?? Object.keys(world[t] ?? {})[i];
          const raw = out.world[t]?.[tid];
          if (!raw) { fail(sc.id, `then: ${t} ${tid ?? `#${i + 1}`} нет в сценарии`); return; }
          const got = withDerived(ir.aggregates[t], raw);   // вычисляемые поля (@derived) — тоже проверяются
          const name = Object.keys(world[t]).length > 1 ? `${t} ${tid}` : t;
          for (const [k, v] of Object.entries(data))
            if (same(got[k], v)) continue;
            else if (agentFx && t === type && tid === targetId && !formal.own.has(k)) skip(`${type}.${sc.when.command}`, k, sc.id);
            else
              fail(sc.id, `then: ${name}.${k} = ${JSON.stringify(v)}, модель даёт ${JSON.stringify(got[k])}`);
        });
        // созданные одного вида — по порядку: then.created: Вид: [ … ]
        const nthOf = (t        , n        ) => out.created.filter(y => y.type === t)[n];
        for (const t of new Set(out.created.map(m => m.type))) {
          const got = out.created.filter(m => m.type === t).length, want = sc.then.created.filter((x                  ) => x.type === t).length;
          if (!want) fail(sc.id, `команда создаёт ${t}, но в then.created его нет`);
          else if (got !== want) fail(sc.id, `then.created: ${t} — ${want}, модель создаёт ${got}`);
        }
        // id созданного без id в then.created — Go-тест вычислит его так же; не вычислить — ошибка здесь, а не в gen
        for (const x of sc.then.created) if (!x.data.id) {
          try {
            const want = createdIdOf(ir, sc, type, x.type, x.nth), m = nthOf(x.type, x.nth);
            if (m && m.state.id !== want) fail(sc.id, `then.created: id созданного ${x.type} — ${m.state.id}, а Go-тест ищет ${want}: укажите id в then.created`);
          } catch (e     ) { fail(sc.id, `then.created: ${e.message}`); }
        }
        for (const x of sc.then.created) {
          const m = nthOf(x.type, x.nth);
          if (!m) { if (!x.nth) fail(sc.id, `в then.created есть ${x.type}, но команда его не создаёт`); continue; }
          const st = withDerived(ir.aggregates[x.type], m.state);
          for (const [k, v] of Object.entries(x.data))
            if (same(st[k], v)) continue;
            else if (agentFx && !formal.created.has(k)) skip(`${type}.${sc.when.command}`, `created.${k}`, sc.id);
            else
              fail(sc.id, `then.created: ${x.type}.${k} = ${JSON.stringify(v)}, модель даёт ${JSON.stringify(st[k])}`);
        }

        for (const [t, byId] of Object.entries(out.world)) for (const s of Object.values(byId))
          for (const inv of violated(ir.aggregates[t], s)) fail(sc.id, `после команды ${t} ${s.id} нарушает ${inv.id}`);
        // Postgres: ссылка, которую команда записала (новая запись или изменённое поле), должна вести на запись — внешний ключ;
        // заготовки тестов есть только у справочников, участника и ключей-кодов (STUB_TARGETS). В памяти это проходит молча.
        if (PG) for (const [t, st] of [...Object.entries(out.world).flatMap(([t, byId]) => Object.values(byId).map(x => [t, x]         )),
          ...out.created.map(c => [c.type, c.state]         )]) {
          const before = world[t]?.[st.id          ];
          for (const r of Object.values     (ir.aggregates[t].relations ?? {})) {
            if (!r.field || r.enum || STUB_TARGETS.has(r.aggregate) || r.aggregate === ir.participant) continue;
            const v = st[r.field], was = before?.[r.field];
            if (v == null || v === '' || JSON.stringify(v) === JSON.stringify(was)) continue;
            for (const ref of (Array.isArray(v) ? v : [v]).map(String))
              if (!out.world[r.aggregate]?.[ref] && !out.created.some(c => c.type === r.aggregate && String(c.state.id) === ref)
                && !(Array.isArray(was) && was.map(String).includes(ref)))
                fail(sc.id, `${t}${before ? ` ${st.id}` : ' (создан)'}.${r.field} = ${ref}, а ${r.aggregate} ${ref} нет в given — в Postgres внешний ключ не пройдёт: добавьте ${r.aggregate} в given`);
          }
        }
        for (const [t, byId] of Object.entries(out.world)) for (const s of Object.values(byId))
          for (const [f, fd] of Object.entries     (ir.aggregates[t].fields)) {
            const r = fd.type === 'int' ? intRange(fd.bits) : fd.type === 'list' && fd.of?.type === 'int' ? intRange(fd.of.bits) : undefined, v = s[f];
            if (r && v != null && [v].flat().some((x         ) => Number(x) < r[0] || Number(x) > r[1])) fail(sc.id, `после команды ${t} ${s.id}: ${f} = ${v} — вне диапазона int${fd.bits} (колонка ${fd.bits === 32 ? 'integer' : 'smallint'})`);
          }
        for (const m of out.created)
          for (const inv of violated(ir.aggregates[m.type], m.state))
            fail(sc.id, `созданный ${m.type} нарушает ${inv.id}`);

        // уведомления: считаются всегда (связь без агрегата в given — неполный сценарий, как в Go), сравниваются — если указаны
        const nt = notesOf(out.events, out.world, out.created);
        if ('error' in nt) fail(sc.id, nt.error);
        else {
          if (sc.then.notified) {
            nt.fired.filter(f => f.startsWith('notify#')).forEach(f => cover(coveredNotes, f));
            const show = (n      ) => `${n.to}: «${n.text}»`;
            if (nt.notes.length !== sc.then.notified.length) fail(sc.id, `then.notified: ${sc.then.notified.length}, модель даёт ${nt.notes.length}: [${nt.notes.map(show).join(', ')}]`);
            else sc.then.notified.forEach((w      , i        ) => {
              for (const [k, v] of Object.entries(w))
                if (!(k in nt.notes[i])) fail(sc.id, `then.notified[${i}]: нет поля «${k}» (есть: to, text, link, key, event, class)`);
                else if (!same((nt.notes[i]        )[k], v)) fail(sc.id, `then.notified[${i}].${k} = ${JSON.stringify(v)}, модель даёт ${JSON.stringify((nt.notes[i]        )[k])}`);
            });
          }
          if (sc.then.withdrawn) {
            nt.fired.filter(f => f.startsWith('unnotify#')).forEach(f => cover(coveredNotes, f));
            const exp = [...new Set        (sc.then.withdrawn)].sort().join(', '), got = [...new Set(nt.withdrawn)].sort().join(', ');
            if (exp !== got) fail(sc.id, `then.withdrawn: [${exp}], модель даёт [${got}]`);
          }
        }

        const exp = sc.then.events.map((e                  ) => e.name).sort().join(', '), got = out.events.map(e => e.name).sort().join(', ');
        if (exp !== got) fail(sc.id, `then: события [${exp}], модель даёт [${got}]`);
        const seen                         = {}; // одноимённые события — по порядку появления
        for (const e of sc.then.events) {
          const k = seen[e.name] = (seen[e.name] ?? -1) + 1;
          const o = out.events.filter(x => x.name === e.name)[k];
          if (o && e.data) for (const [k, v] of Object.entries(e.data)) {
            if (!(k in o.data)) fail(sc.id, `then: у события ${e.name} нет поля «${k}»`);
            else if (!same(o.data[k], v)) fail(sc.id, `then: ${e.name}.${k} = ${JSON.stringify(v)}, модель даёт ${JSON.stringify(o.data[k])}`);
          }
        }
        out.branches.forEach(b => cover(coveredBranches, b));
        out.cells.forEach(c => cover(coveredCells, c));
      }
    }
  }

  current = undefined;
  summary.passed = passed.size;
  if (!targets) return;

  // ---------- 4. матрица и покрытие ----------
  const gap = (kind                                                                                           , message        , info                                                                               ) => {
    summary.gaps++;
    const { command, branch } = info;
    const src = command && ir.commandSources?.[command];
    const location = src ? (branch !== undefined && src.branches[branch]) || src.declaration : info.location;
    report.add({ code: `coverage.${kind}`, message, source: 'coverage', severity: 'warning', ...info, location });
  };
  for (const [name, agg] of Object.entries(ir.aggregates)) {
    const states = agg.fields[agg.stateField].values ;
    const cmds = Object.entries(agg.commands).filter(([, c]) => !c.timer && !c.factory).map(([n]) => n);
    const factories = Object.entries(agg.commands).filter(([, c]) => c.factory);
    const cell = (s        , c        ) => {
      const d = decide(agg, s, c);
      return d.kind === 'transition' ? `→ ${d.to.join(' | ')}`
        : d.kind === 'forbidden' ? `✗ ${d.error}`
        : d.kind === 'terminal' ? '✗ (правило)'
        : '?';
    };

    log(`\nМатрица ${name}  (→ переход, ✗ ошибка,${agg.terminalError ? ` ✗ (правило) — ${agg.terminalError} для конечных,` : ''} ? не решено, * есть сценарий)\n`);
    const w = Math.max(...states.flatMap(s => cmds.map(c => cell(s, c).length)), ...cmds.map(c => c.length)) + 4;
    const sw = Math.max(...states.map(x => x.length)) + 2;
    log(''.padEnd(sw) + cmds.map(c => c.padEnd(w)).join(''));
    for (const s of states)
      log(s.padEnd(sw) + cmds.map(c => (cell(s, c) + (coveredCells.has(`${name}|${s}×${c}`) ? ' *' : '')).padEnd(w)).join(''));

    // команда, поведение которой не зависит от статуса (из всех незавершённых, статус не меняет и не читает):
    // одного сценария достаточно для всех её ячеек
    const live = states.filter(s => !agg.terminal.includes(s));
    const independent = (c        ) => {
      const cmd = agg.commands[c];
      return live.every(s => cmd.from.includes(s)) && !Object.keys(cmd.forbidden ?? {}).length
        && branchesOf(cmd).every(b => !b.to) && !commandDependencies(cmd).paths.has(`self.${agg.stateField}`);
    };
    for (const c of cmds) if (independent(c) && live.some(s => coveredCells.has(`${name}|${s}×${c}`)))
      live.forEach(s => coveredCells.add(`${name}|${s}×${c}`));
    const open           = [], uncovered           = [], uncoveredBranches           = [];
    for (const state of states) for (const c of cmds) {
      const { kind } = decide(agg, state, c);
      const text = `${state} × ${c}`;
      if (kind === 'undecided') {
        open.push(text);
        gap('undecided', text, { command: `${name}.${c}`, state });
      } else if (!agg.commands[c].standard && (kind === 'transition' || kind === 'forbidden') && !coveredCells.has(`${name}|${state}×${c}`)) {
        uncovered.push(text);
        gap('cell', text, { command: `${name}.${c}`, state });
      }
    }
    for (const [c, cmd] of Object.entries(agg.commands)) {
      if (cmd.standard || !(cmd.timer || cmd.branches.length > 1 || cmd.branches[0].when)) continue;
      for (const [i, b] of cmd.branches.entries()) if (!coveredBranches.has(`${name}.${c}#${i}`)) {
        const text = `${c}: ветка → ${b.to ?? 'без смены статуса'}${b.when ? ` (${b.when})` : ' (иначе)'}`;
        uncoveredBranches.push(text);
        gap('branch', text, { command: `${name}.${c}`, branch: i });
      }
    }

    if (factories.length) {
      log(`\nСоздание ${name} (фабрики — без статуса до команды):`);
      for (const [c, cmd] of factories)
        log(`  ${c}  → ${[...new Set(branchesOf(cmd).map(b => b.to))].join(' | ')}${coveredCells.has(`${name}|*×${c}`) ? ' *' : ''}`);
      for (const [c, cmd] of factories) if (!cmd.standard && !coveredCells.has(`${name}|*×${c}`)) {
        uncovered.push(`создание × ${c}`);
        gap('factory', `создание × ${c}`, { command: `${name}.${c}` });
      }
    }
    log(`\nВопросы к вам (${open.length}):`);
    open.forEach(q => log(`  ? ${q}`));
    log(`Решено, но нет сценария (${uncovered.length + uncoveredBranches.length}):`);
    [...uncovered, ...uncoveredBranches].forEach(q => log(`  - ${q}`));
  }

  // ---------- представления: сценарии ----------
  const viewGaps           = [];
  const missingView = (key        , message        ) => {
    viewGaps.push(message);
    const target = targets.views.get(key) ?? targets.aggregates.get(key);
    gap(targets.views.has(key) ? 'view' : 'read', message, { location: target && position(target) });
  };
  for (const [aName, agg] of Object.entries(ir.aggregates))
    for (const [vName, v] of Object.entries(agg.views ?? {})) {
      const key = `${aName}.${vName}`;
      if (!(v       ).standard && !coveredViews.has(key)) missingView(key, `${vName}: нет сценария`);
      for (const g of v.guards ?? []) if (!coveredViewErrors.has(`${key}:${g.error}`)) missingView(key, `${vName}: нет сценария отказа ${g.error}`);
    }
  // правило чтения: есть сценарий чтения и, если есть условие, — сценарий отказа
  for (const [aName, agg] of Object.entries(ir.aggregates)) {
    if (!agg.read || agg.read.none) continue;
    if (!coveredReads.has(`${aName}:ok`)) missingView(aName, `чтение ${aName}: нет сценария read`);
    if (agg.read.guards && !coveredReads.has(`${aName}:NotFound`)) missingView(aName, `чтение ${aName}: нет сценария отказа по условию (NotFound)`);
  }
  if (Object.values(ir.aggregates).some(a => Object.keys(a.views).length || a.read)) {
    log(`\nПредставления без сценария (${viewGaps.length}):`);
    viewGaps.forEach(q => log(`  - ${q}`));
  }

  // ---------- уведомления: каждое правило проверено сценарием ----------
  if (hasNotify(ir)) {
    const missingNotes = [
      ...(ir.notify ?? []).map((n, i) => [`notify#${i}`, `${n.event}: кому ${n.to}${n.when ? ` (если ${n.when})` : ''} — нет сценария с then.notified`]         ),
      ...(ir.unnotify ?? []).map((n, i) => [`unnotify#${i}`, `${n.event}: снять ${n.key} — нет сценария с then.withdrawn`]         ),
    ].filter(([k]) => !coveredNotes.has(k));
    for (const [key, message] of missingNotes) {
      const target = targets.notifications.get(key);
      gap('notification', message, { location: target && position(target) });
    }
    log(`\nУведомления без сценария (${missingNotes.length}):`);
    missingNotes.forEach(([, q]) => log(`  - ${q}`));
  }

  // ---------- 5. эффекты, которые пишет агент ----------
  // Команда с параметрами без формальных эффектов (set) реализуется агентом в impl/.
  // Компилятор не заметит, если агент забудет параметр, — заметить может только сценарий.
  // Правила: (а) хотя бы один успешный сценарий проверяет что-то кроме статуса;
  //          (б) параметр с именем поля агрегата проверяется хотя бы одним сценарием.
  const agentCmds                                                           = [];
  for (const [aName, agg] of Object.entries(ir.aggregates))
    for (const [cName, cmd] of Object.entries(agg.commands)) {
      const params = agentParams(cmd);
      if (!params.length) continue;
      const warnings           = [];
      agentCmds.push({ name: `${aName}.${cName}`, params, warnings });
      const ok = files.flatMap(f => f.scenarios).filter(sc => passed.has(sc.id) && sc.when?.command === cName && !('error' in sc.then));
      const asserted = new Set(ok.flatMap(sc => {
        const t = sc.then       ;
        return [...(t.states?.[aName] ?? []).flatMap((d      ) => Object.keys(d)), ...(t.created ?? []).flatMap((x     ) => Object.keys(x.data))];
      }).filter(f => f !== agg.stateField));
      if (!asserted.size)
        warnings.push('ни один сценарий не проверяет, что команда меняет (кроме статуса)');
      for (const p of params) {
        const isField = agg.fields[p] || branchesOf(cmd).flatMap(createsOf).some(cr => ir.aggregates[cr.aggregate]?.fields[p]);
        if (isField && !asserted.has(p)) warnings.push(`параметр «${p}» совпадает с полем, но ни один сценарий не проверяет его запись`);
        if (!isField && asserted.size) {
          // параметр не совпадает с полем — проверим, что хотя бы сценарий передаёт его
          const passed = ok.some(sc => p in sc.when .args);
          if (!passed) warnings.push(`параметр «${p}» не передаётся ни в одном успешном сценарии`);
        }
      }
    }
  // один раздел: команда, её порт в impl/, поля, которые проверяют только Go-тесты, и «!» — чего не хватает в сценариях (вопрос человеку)
  const unchecked = agentCmds.reduce((n, c) => n + c.warnings.length, 0);
  for (const c of agentCmds) for (const message of c.warnings) gap('effect', message, { command: c.name });
  log(`\nЭффекты агента — код в impl/ (${agentCmds.length}, без проверки: ${unchecked}):`);
  for (const c of agentCmds) {
    const [an, cn] = c.name.split('.');
    log(`  ${c.name}(${c.params.join(', ')}) → порт ${an}Effects.${cn}`);
    for (const [f, ids] of skipped.get(c.name) ?? []) log(`    ${f} — проверяют Go-тесты (симулятор пропускает): ${ids.join(', ')}`);
    c.warnings.forEach(w => log(`    ! ${w}`));
  }

  // ---------- замечания: не ошибки сценариев, но стоит посмотреть ----------
  const remarks           = [...earlyRemarks];
  // числовые ключи: id агрегата в тексте уведомления — человеку покажется число или UUID, а не номер
  {
    const idFields = (ev        )           => Object.entries     ((ir       ).events?.[ev] ?? {}).filter(([f, fd]) => {
      const ref = typeof fd?.type === 'string' && fd.type.startsWith('ref:') ? fd.type.slice(4) : undefined;
      const byName = Object.keys(ir.aggregates).find(a => f === a[0].toLowerCase() + a.slice(1) + 'Id');
      const t = ref ?? byName;
      return !!t && KINDS[t] !== undefined && KINDS[t] !== 'text';
    }).map(([f]) => f);
    const noteIds = ((ir       ).notify ?? []).flatMap((n     ) => idFields(n.event)
      .filter(f => dependencies(n.text).paths.has(`event.${f}`))
      .map(f => `${n.event}: в тексте — event.${f}: получатель увидит ${KINDS[Object.keys(ir.aggregates).find(a => f === a[0].toLowerCase() + a.slice(1) + 'Id') ?? ''] === 'uuid' ? 'UUID' : 'ключ из базы'}, а не номер для людей`));
    noteIds.forEach((w        ) => remarks.push(`уведомление ${w}`));
    // вычисляемый id при числовых ключах: id задаёт база. Если он не давал создать второй такой же агрегат — нужна уникальность
    for (const [an, a] of Object.entries     (ir.aggregates)) if (KINDS[an] !== 'text' && !a.key && (ir       ).workCalendar !== an)
      for (const [cn, c] of Object.entries     (a.commands)) if (c.factory?.id) remarks.push(`${an}.${cn}: @factory id — при числовых ключах id задаёт база: уберите id; если он не давал создать второй такой же агрегат — @uniqueBy`);
    for (const [an, a] of Object.entries     (ir.aggregates)) for (const [cn, c] of Object.entries     (a.commands))
      for (const cr of branchesOf(c).flatMap(createsOf)) if (cr.id && KINDS[cr.aggregate] !== 'text' && !(ir.aggregates[cr.aggregate]       ).key && (ir       ).workCalendar !== cr.aggregate)
        remarks.push(`${an}.${cn}: creates.id — при числовых ключах id задаёт база: уберите id (ссылка на созданного — backlink); если он не давал создать второй такой же — @uniqueBy`);
  }
  // общий справочник: один код в нескольких enum назван по-разному — в таблице одно название
  const dictConflicts = Object.values     (ir.aggregates).flatMap(a => a.dictionary?.conflicts ?? []);
  dictConflicts.forEach(w => remarks.push(`справочник ${w}`));
  // набор значений (json): правила читают его ключи — это поля, которые модель знает по имени (в конфигурации — «системные»)
  for (const [an, a] of Object.entries     (ir.aggregates)) for (const [f, fd] of Object.entries     (a.fields)) if (fd.type === 'json') {
    const keys = new Set        (), prefix = `self.${f}.`;
    visitAggregate(a, e => {
      for (const p of dependencies(e).paths) if (p.startsWith(prefix)) keys.add(p.slice(prefix.length).split('.')[0]);
    });
    if (keys.size) remarks.push(`${an}.${f}: правила читают ключи ${[...keys].join(', ')} — их состав задаёт конфигурация, а не модель: держите их «системными»`);
  }
  for (const message of remarks) report.add({ source: 'model', severity: 'warning', code: 'model.remark', message });
  if (remarks.length) { log(`\nЗамечания (${remarks.length}):`); remarks.forEach(w => log(`  ! ${w}`)); }
  if (failed.length) log(`\nНе прошли:\n${failed.join('\n')}`);
  if (strict && summary.gaps) {
    const message = `нерешённые вопросы и пробелы в покрытии: ${summary.gaps} (см. выше)`;
    report.add({ source: 'coverage', code: 'coverage.strict', severity: 'error', message }, `  ✖ --strict: ${message}`);
  }
  log(`\nСценариев пройдено: ${summary.passed}/${summary.total}; пробелов: ${summary.gaps}`);
  log(`\nОшибок: ${summary.errors}\n`);
}
