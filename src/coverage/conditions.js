// Исходы условий (coverage --conditions, B1 плана после 1.41): у каждого условия модели и каждой его части — было ли оно
// истинно и ложно в подтверждённых сценариях. Источник один — симулятор: в Go и по сети внутренние условия не видны.
//   части — операнды &&, ||, !, ?: и имена @rule и @let. Часть, до которой вычисление не дошло (a || b при истинном a),
//   исхода не получает; ошибка вычисления — отдельный исход, а не «ложно».
// Правило, использованное в нескольких местах, считается в каждом месте отдельно: адрес места + путь внутри условия.
import { parse,              } from '@marcbachmann/cel-js';
                                    
                                                    
import { modelValues } from '../lib.js';
import { ruleCall } from '../cel-go.js';
import { expandRules,            } from '../rules.js';
import { siteAddresses } from '../addresses.js';
import { analyzeModel } from '../analyze-model.js';

                                                 
                                                                                     
// path — «» у условия целиком, иначе «1.2»; name — @rule или @let, которым часть записана, means — его запись
                                                                                                                                                       
// values, reached — только у условия целиком и только для --mcdc: значения элементарных частей этого вычисления и до каких оно дошло само
                                                                                                                          
                                                                                                                                                        
                       // исходы, которые должны встретиться: у гарантии записи и последней ветки ложный не требуется

const flat = (n         , op        )            => (n.op === op ? (n.args             ).flatMap(x => flat(x, op)) : [n]);

function partOf(text        , names       , path = '', seen           = [])       {
  const build = (n         , at        )       => {
    const own = text.slice(n.start, n.end), base = { path: at, text: own, expr: expandRules(own, names) };
    const kids = (xs           ) => xs.map((x, i) => build(x, at ? `${at}.${i + 1}` : String(i + 1)));
    if (n.op === '||' || n.op === '&&') return { ...base, op: n.op === '||' ? 'or' : 'and', kids: kids(flat(n, n.op)) };
    if (n.op === '!_') return { ...base, op: 'not', kids: kids([n.args]) };
    if (n.op === '?:') return { ...base, op: 'if', kids: kids(n.args) };
    if (n.op === 'id' && Object.hasOwn(names, n.args) && !seen.includes(n.args))
{ const inner = partOf((names[n.args]       ).src ?? names[n.args].expr, names, at, [...seen, n.args]); return { ...inner, text: own, name: n.args, means: inner.means ?? inner.text }; }
    return { ...base, op: 'leaf', kids: [] };
  };
  return build(parse(text).ast, path);
}

export function conditionSites(ir    )                    {
  const out = new Map              (), address = siteAddresses(ir);
  for (const [an, a] of Object.entries     (ir.aggregates)) {
    const add = (site        , kind               , operation        , expr        , c      , error         , location              , need            = ['true', 'false']) => {
      const names        = { ...a.rules, ...c?.lets }, external = !!ruleCall(ir, expr);
      const text = (ir       ).checkWritten?.[site] ?? c?.letSrc?.[expr] ?? (ir       ).exprSrc?.[an]?.[expr] ?? expr;
      let part       = { path: '', op: 'leaf', text: expr ? text : 'иначе', expr, kids: [] };
      if (expr && !external) try { part = partOf(text, names); } catch { /* запись не разобрана — только условие целиком */ }
      out.set(site, { site, address: address.get(site) ?? site, kind, operation, ...(error ? { error } : {}), part, whole: external || !expr, need,
        ...((location ?? (ir       ).checkSources?.[site]) ? { location: location ?? (ir       ).checkSources[site] } : {}) });
    };
    (a.read?.guards ?? []).forEach((g        , i        ) => add(`${an}.@readGuard#${i}`, 'readGuard', an, g, undefined, 'NotFound'));
    for (const i of a.invariants ?? []) add(`${an}.@invariant.${i.id}`, 'invariant', an, i.expr, undefined, undefined, undefined, ['true']);
    for (const [n, t] of [...Object.entries     (a.commands), ...Object.entries     (a.views ?? {})]) {
      const op = `${an}.${n}`;
      (t.guards ?? []).forEach((g     , i        ) => add(`${op}.@guard#${i}`, g.param ? 'param' : 'guard', op, g.expr, t, g.error, (ir       ).checkSources?.[`${op}.@guard#${i}`] ?? ir.commandSources?.[op]?.declaration));
      // последняя ветка: без условия («иначе») или с ним — ложной она не бывает: иначе команде нечего выполнить
      const bs = t.branches ?? [];
      if (bs.length > 1) bs.forEach((b     , i        ) => add(`${op}#${i}`, 'branch', op, b.when ?? '', t, undefined, ir.commandSources?.[op]?.branches[i] ?? undefined, i === bs.length - 1 ? ['true'] : undefined));
    }
  }
  return out;
}

// Наблюдатель симулятора: части вычисляются в том же контексте и порядке, что само условие (CEL без побочных эффектов).
// Итог частей не совпал с итогом условия — частям не верим, остаётся только условие целиком.
export function observer(ir    , record                   , vectors = false) {
  const sites = conditionSites(ir), { celValue } = modelValues(ir);
  return (site        , ctx                         , ok         ) => {
    const s = sites.get(site);
    if (!s) return;
    const looks         = [];
    const see = (p      )          => {
      const o = value(p);
      looks.push({ site, path: p.path, outcome: o });
      return o;
    };
    const value = (p      )          => {
      if (p.op === 'not') { const o = see(p.kids[0]); return o === 'error' ? o : o === 'true' ? 'false' : 'true'; }
      if (p.op === 'if') {
        const o = see(p.kids[0]);
        return o === 'error' ? o : see(p.kids[o === 'true' ? 1 : 2]);
      }
      if (p.op === 'or' || p.op === 'and') {
        const stop = p.op === 'or' ? 'true' : 'false';
        let failed = false;   // ошибка операнда не решает: в CEL её перекрывает следующий, если он решает сам
        for (const k of p.kids) { const o = see(k); if (o === stop) return stop; if (o === 'error') failed = true; }
        return failed ? 'error' : p.op === 'or' ? 'false' : 'true';
      }
      try { const v = celValue(p.expr, ctx       ); return v === true ? 'true' : v === false ? 'false' : 'error'; } catch { return 'error'; }
    };
    if (!s.whole && see(s.part) === ok) {
      if (vectors) {
        const root = looks.at(-1) , seen = new Map(looks.map(l => [l.path, l.outcome])), values                          = {};
        const walk = (p      )       => { if (p.kids.length) p.kids.forEach(walk); else values[p.path] = seen.get(p.path) ?? value(p); };
        walk(s.part);
        Object.assign(root, { values, reached: Object.keys(values).filter(k => seen.has(k)) });
      }
      looks.forEach(record);
    }
    else record({ site, path: '', outcome: ok });
  };
}

// исходы условий при исполнении run (coverage --suggest): любые прогоны симулятора внутри, без сверки ожиданий.
// Здесь, а не в check.ts: тот исполняется командой check ещё до конца своей загрузки
const observers = new WeakMap                                 (), vectorObservers = new WeakMap                                 ();
let watching                                                         ;
export const watchingOf = (ir    ) => (watching?.ir === ir ? (watching.vectors ? vectorObservers : observers).get(ir) : undefined);
export function observed   (ir    , run         , vectors = false)                              {
  const was = watching, looks         = [], known = vectors ? vectorObservers : observers;
  if (!known.has(ir)) known.set(ir, observer(ir, l => watching?.looks.push(l), vectors));
  watching = { ir, looks, vectors };
  try { return { value: run(), looks }; } finally { watching = was; }
}

                                                                             
                                                                               
                                 
                                                                                                                
                                                                                                                  
                                                    
                                                                                                                               
                                                                                                       
                                                                                       
                                                      
  

// какие исходы нужны части, если целому нужны не все: && ложно при любом ложном операнде, || истинно при любом истинном;
// до последнего операнда доходит, только если решает он один, — его исход и есть исход целого
function below(p      , need           , i        )            {
  if (p.op === 'not') return need.map(o => (o === 'true' ? 'false' : 'true'));
  if (p.op === 'and' && !need.includes('false')) return ['true'];
  if (p.op === 'or' && !need.includes('true')) return ['false'];
  if ((p.op === 'and' || p.op === 'or') && i === p.kids.length - 1) return need;
  return p.op === 'if' && i > 0 ? need : ['true', 'false'];
}

export function conditionCoverage(ir    , seen        , by                                        = {})                      {
  const hits = new Map                ();
  for (const s of seen) if (!by.role || s.role === by.role) { const k = `${s.site}|${s.path}`; hits.get(k)?.push(s) ?? hits.set(k, [s]); }
  const out                      = [], excluded = analyzeModel(ir).excluded;
  for (const s of conditionSites(ir).values()) {
    if (by.operation && s.operation !== by.operation) continue;
    const standard = !!(ir.aggregates[s.operation.split('.')[0]].commands       )[s.operation.split('.')[1]]?.standard, never = s.kind === 'branch' && excluded.has(s.site);
    const walk = (p      , need           ) => {
      const all = hits.get(`${s.site}|${p.path}`) ?? [];
      const of = (o         )           => {
        const xs = all.filter(x => x.outcome === o);
        return { scenarios: [...new Set(xs.map(x => (x.step ? `${x.scenario}#шаг${x.step}` : x.scenario)))].sort(), roles: [...new Set(xs.flatMap(x => x.role ?? []))].sort(), times: xs.length };
      };
      const t = of('true'), f = of('false');
      const unseen = (['true', 'false']         ).filter(o => !(o === 'true' ? t : f).times), free = unseen.filter(o => !need.includes(o));
      const constant = /^(true|false)$/.test(p.expr.trim());
      out.push({ site: s.site, address: s.address, kind: s.kind, operation: s.operation, ...(s.error ? { error: s.error } : {}), ...(s.location ? { location: s.location } : {}),
        path: p.path, written: p.text, ...(p.name ? { name: p.name, means: p.means } : {}), true: t, false: f, failed: of('error'),
        missing: constant || never ? [] : unseen.filter(o => need.includes(o)), ...(free.length ? { assumed: free } : {}),
        ...(never && !p.path ? { impossible: ['true'         ] } : {}), ...(standard ? { standard } : {}) });
      p.kids.forEach((k, i) => walk(k, below(p, need, i)));
    };
    walk(s.part, s.need);
  }
  return out;
}

// all — выбрана одна операция: встроенные команды справочников тоже построчно (иначе — только число, как в coverage)
export function conditionsText(list                     , missingOnly         , all = false)           {
  const own = all ? list : list.filter(c => !c.standard), standard = list.length - own.length;
  const share = (xs                     ) => `${xs.filter(c => !c.missing.length).length} из ${xs.length}`;
  const lines = [`Исходы условий (симулятор): условия — ${share(own.filter(c => !c.path))}, их части — ${share(own.filter(c => c.path))} показаны полностью`,
    ...(standard ? [`встроенные команды справочников: ${share(list.filter(c => c.standard))} (построчно — с --operation)`] : [])];
  const n = (o          ) => (o.scenarios.length ? `${o.scenarios.length} (${o.scenarios.slice(0, 2).join(', ')}${o.scenarios.length > 2 ? ', …' : ''})` : 'нет');
  let operation = '';
  for (const c of own) {
    if (missingOnly && !c.missing.length) continue;
    if (c.operation !== operation) lines.push('', operation = c.operation);
    const text = `${c.written}${c.means ? ` (${c.means})` : ''}`.replace(/\s+/g, ' '), error = c.failed.times ? `; ошибка вычисления: ${n(c.failed)}` : '';
    const one = (o                  ) => (c.assumed?.includes(o) ? 'не требуется' : n(c[o]));
    const never = c.impossible ? 'ветка невозможна (analyze)' : !c.true.times && !c.false.times ? 'не вычислялось' : `истинно: ${one('true')}; ложно: ${one('false')}`;
    lines.push(`  ${'  '.repeat(c.path ? c.path.split('.').length : 0)}${c.missing.length ? '·' : '✔'} ${c.path ? '' : `${c.address.replace(`${c.operation}.`, '')}: `}${text} — ${never}${error}`);
  }
  return lines;
}
