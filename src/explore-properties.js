// Межагрегатные свойства в explore (--property, план после 1.23, этап I): условие на CEL о записи и её связях, которое
// должно выполняться после каждой успешной команды — «у оплаченного счёта приём завершён». Инвариант языка видит только
// свою запись; свойство задаётся для одного поиска, в модель и в Go не попадает. Имена — как в @readGuard, без actor:
// self, связи (поле и @hasMany), now.
import { InputError } from './diagnostics.js';
import { createCelTyped } from './cel-typed.js';
import { withInputs } from './cel-go.js';
import { stepDetail } from './check.js';
import { nextCommands,             } from './explore-inputs.js';
import { hold } from './held.js';
import { propertyScope } from './expr-scope.js';
import { createsOf, DEFAULT_AT, eachesOf, ownerOf, refParams,                                                         } from './lib.js';
                                                  
import { expandRules } from './rules.js';
import { createSimulator, live,                       } from './simulator/simulator.js';

                                                                       
                                                                                                        
                                                                         
                                                                           // проверки исходных данных — отдельно от проверок после команд
                                                                                       
                                                             

const bad = (message        )        => { throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message: `--property: ${message}` }); };

// мир после шага: записи до него и созданные им (step.states — без созданных)
export function worldAfter(step      )        {
  const w        = Object.fromEntries(Object.entries(step.states).map(([t, r]) => [t, Object.fromEntries(live(r))]));
  for (const { type, state } of step.created) (w[type] ??= {})[state.id] = state;
  return w;
}

// areas — область поиска каждого свойства (commands в spec/properties.yaml): от сценариев каких команд начинать; нет — от всех,
// которые меняют записи свойства. Проверяются на каждом шаге все свойства, где бы поиск ни начался
export function propertyCheck(ir    , texts          , areas                           = []) {
  const typed = createCelTyped(withInputs(ir)), kinds = new Set        (), own                = [], shown = new Map                     ();
  const show = (type        , field        ) => { if (ir.aggregates[type]?.fields[field]) (shown.get(type) ?? shown.set(type, new Set()).get(type) ).add(field); };
  const properties = [...new Set(texts)].map((text)           => {
    const mine = new Set        ();
    own.push(mine);
    const m = /^\s*([A-Za-z_]\w*)\s*:\s*([\s\S]*\S)\s*$/.exec(text);
    if (!m) return bad(`нужно «Агрегат: условие», получено «${text}»`);
    const [, aggregate, written] = m                                       , agg = ir.aggregates[aggregate];
    if (!agg) return bad(`нет агрегата ${aggregate}`);
    let expr = written;
    try {
      expr = expandRules(written, (agg       ).rules ?? {});
      const scope = propertyScope(withInputs(ir), aggregate), r = typed.resolve(expr, scope, { k: 'bool' });
      if (r.type.k !== 'bool') return bad(`«${written}» — не условие (нужно да или нет)`);
      mine.add(aggregate);
      const target = (name        ) => agg.relations?.[name]?.aggregate ?? agg.hasMany?.[name]?.aggregate;
      for (const name of r.roots.keys()) if (target(name)) mine.add(target(name) );
      for (const s of r.steps) { if (s.target) mine.add(s.target); show(s.owner, s.member); }
      for (const rel of Object.values(agg.relations ?? {})) if (rel.field && mine.has(rel.aggregate)) show(aggregate, rel.field);
      for (const k of mine) kinds.add(k);
    } catch (e) { if (e instanceof InputError) throw e; return bad(`«${written}»: ${(e         ).message}`); }
    return { id: `${aggregate}: ${written}`, aggregate, expr };
  });
  // команда может нарушить свойство, если сама, вызовами или созданием меняет записи его видов
  const reaching = (kinds                     ) => {
    const reach = new Map                 ();
    const affects = (command        )          => {
      if (reach.has(command)) return reach.get(command) ;
      reach.set(command, false);   // цикл вызовов
      const type = ownerOf(ir, command), branches = (type && ir.aggregates[type] .commands[command]?.branches) || [];
      const hit = kinds.has(type ?? '') || branches.some(b => createsOf(b).some(c => kinds.has(c.aggregate))
        || [...(b.invokes ?? []), ...eachesOf(b)].some(i => affects(i.command)));
      reach.set(command, hit);
      return hit;
    };
    return affects;
  };
  const areaOf = (names          , affects                              ) => new Set(names.flatMap(name => {
    const [type, command, ...rest] = name.split('.')                     , agg = ir.aggregates[type];
    if (!agg || rest.length || (command !== undefined && !agg.commands[command])) return bad(`commands: нет ${command === undefined ? 'вида' : 'команды'} ${name}`);
    const found = (command === undefined ? Object.keys(agg.commands) : [command]).filter(affects);
    return found.length ? found : bad(`commands: ${name} не меняет записей свойства`);
  }));
  const searches = properties.map((_, i) => {
    const all = reaching(own[i] ), names = areas[i];
    if (!names) return all;
    const area = areaOf(names, all);
    return (command        ) => area.has(command);
  });
  const affects = (command        ) => searches.some(f => f(command));
  const sim = createSimulator(hold({ ...ir, properties }      ));
  const results                   = properties.map(p => ({ property: p.id, checked: 0, unverified: 0, reasons: [], given: [], initial: { checked: 0, unverified: 0, reasons: [] } }));
  const unknown = (r                                           , why        ) => { r.unverified++; if (!r.reasons.includes(why) && r.reasons.length < 5) r.reasons.push(why); };
  const test = (world       , p          , id        , at        )                   => {
    try { sim.at(at); return sim.holds(world, p.aggregate, id, p.id, at); }
    catch (e) { return (e         ).message.replace(/^[^:]*CEL[^:]*: /, ''); }
  };
  return {
    kinds, properties, results, affects,
    // свойство, которое шаг нарушил: до него оно выполнялось или записи не было. Нарушено уже до шага — не его вина
    broken(step      , at = DEFAULT_AT)                     {
      if (step.error) return;
      const after = worldAfter(step), before = stepDetail.get(step)?.before() ?? {};
      let found                    ;
      for (const [i, p] of properties.entries()) for (const id of Object.keys(after[p.aggregate] ?? {})) {
        const r = results[i] , v = test(after, p, id, at);
        if (typeof v === 'string') { unknown(r, v); continue; }
        r.checked++;
        if (v || found || (before[p.aggregate]?.[id] && test(before, p, id, at) === false)) continue;
        found = { property: p, record: id, before, after };
      }
      return found;
    },
    // Исходные данные сценария (любого: команда, запрос, чтение; у сценария с шагами — до первого шага) сами противоречат
    // свойству. Мир — как строит его check. Ответ — почему данные не построить
    given(sc          )                     {
      let problem                    ;
      sim.begin(sc);
      const world = sim.buildWorld(sc, m => { problem ??= m; }), at = (sc.when ?? sc.query ?? sc.read)?.at ?? DEFAULT_AT;
      if (!world) return problem ?? 'исходные данные не построены';
      for (const [i, p] of properties.entries()) {
        const r = results[i] ;
        let broken = false;
        for (const id of Object.keys(world[p.aggregate] ?? {})) {
          const v = test(world, p, id, at);
          if (typeof v === 'string') { unknown(r.initial, v); continue; }
          r.initial.checked++;
          if (!v) broken = true;
        }
        if (broken) r.given.push(sc.id);
      }
      return;
    },
    // поля, которые читает свойство, и статусы — для показа исходных данных
    fields: (type        ) => [...new Set([ir.aggregates[type] .stateField, ...(shown.get(type) ?? [])])],
  };
}

// Сценарии команды, по порядку файлов: спрашивает каждый шаг поиска, а сценариев тысячи. Набор файлов поиск не меняет; дополнили — пересчитать
const byCommand = new WeakMap                                                                         ();
export function scenariosOf(files                   , command        )                    {
  const size = files.reduce((n, f) => n + f.scenarios.length, 0);
  let x = byCommand.get(files);
  if (x?.size !== size) {
    byCommand.set(files, x = { size, of: new Map() });
    for (const f of files) for (const s of f.scenarios                     ) if (s.when) x.of.set(s.when.command, [...x.of.get(s.when.command) ?? [], s]);
  }
  return x .of.get(command) ?? [];
}

// Цепочки через связанные виды: свойство счёта и приёма ломает и команда приёма. Команды видов свойства — над записями
// мира по их статусу (и создание — фабрикой), параметры — из сценариев; ссылка на запись, которой в мире нет, — на
// имеющуюся того же вида. Вширь: сначала короткие; limit — сколько цепочек проверить.
                                                                  
export function crossSequences(ir    , files                   , sc                 , action           , start       , kinds                     ,
  opt                                  , run                                         )                                                   {
  const out                = [], own = ownerOf(ir, sc.when.command) ;
  const move = (world       , type        , name        , on         )                        => {
    const cmd = ir.aggregates[type] .commands[name] , all = scenariosOf(files, name), ex = all.find(x => !('error' in x.then) && cmd.actors.includes(x.when.actor)) ?? all[0];
    if (!ex) return;
    const args = { ...ex.when.args };
    for (const r of refParams(cmd       )) {
      const target = Object.values(cmd.relations ?? {}).find(x => x.param === r.name)?.aggregate, ids = Object.keys(world[target ?? ''] ?? {});
      if (!ids.length || args[r.name] === undefined) continue;
      args[r.name] = r.many ? (args[r.name]             ).map(x => (ids.includes(String(x)) ? x : ids[0])) : ids.includes(String(args[r.name])) ? args[r.name] : ids[0];
    }
    return { command: name, ...(on !== undefined ? { on } : {}), args, actor: ex.when.actor, as: ex.when.as, at: action.at };
  };
  const moves = (world       ) => [...kinds].sort().flatMap(type => {
    const agg = ir.aggregates[type] ;
    const made = Object.entries(agg.commands).filter(([, c]) => c.factory).map(([name]) => move(world, type, name));
    const over = Object.entries(world[type] ?? {}).flatMap(([id, r]) => nextCommands(ir, type, String(r[agg.stateField]))
      .filter(c => c.allowed).map(c => move(world, type, c.name, id)));
    return [...over, ...made].filter(m => !!m);
  });
  // команда другого вида раньше действия сценария; затем — после него, до depth шагов
  let level                = [];
  for (const m of moves(start)) if (opt.depth > 1 && !(ownerOf(ir, m.command) === own && !ir.aggregates[own] .commands[m.command] .factory)) level.push([m, action]);
  let queue                = [[action]];
  for (let depth = 1; depth < opt.depth && queue.length; depth++) {
    const next                = [];
    for (const seq of queue) {
      if (out.length + level.length >= opt.limit) return { sequences: [...out, ...level].slice(0, opt.limit), truncated: true };
      const world = run(seq).world;
      if (world) for (const m of moves(world)) { level.push([...seq, m]); next.push([...seq, m]); }
    }
    out.push(...level); level = []; queue = next;
  }
  out.push(...level);
  return { sequences: out.slice(0, opt.limit), truncated: out.length > opt.limit };
}
