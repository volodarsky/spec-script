// Независимое влияние условий (coverage --mcdc, M2 плана 1.49): есть ли у каждой элементарной части условия два прогона, где
// меняется её значение — и вместе с ним итог всего условия. «Истинно и ложно» (--conditions) этого не доказывает: часть могла
// меняться, пока итог решали другие.
//   строгая пара     — остальные части в обоих прогонах одинаковы;
//   маскирующая пара — остальные отличаются, но в каждом из двух прогонов итог решает эта часть: измени её одну — изменится и он.
// Повтор одной записи внутри условия — одна часть: её вхождения меняются вместе. Часть, до которой вычисление не дошло
// (a || b при истинном a), вычислена отдельно в том же контексте — CEL без побочных эффектов; такая пара помечена restored.
// Ошибка вычисления — «неизвестно»: пары, где итог от неё зависит, не считаются.
                                                    
                                    
import { canonicalExpr } from '../plan-diff.js';
                                                                
import { conditionSites,                                                     } from './conditions.js';

                                    // undefined — неизвестно
                                                                                                                // all — все прогоны с такими же значениями
                                                                                                                                    
                         
                                                                                                
                                                  
                                                                                                                        
                                                          
                                                                                             
                                                                                                                                      
                                                                                                                                 
                                                                                                                  
                                                                               
  
// чего в знаменателе нет: условие из одной части (хватает --conditions), ложный итог не требуется, встроенные команды справочников,
// слишком много частей для перебора, условие не разбирается на части
                                                                                                               
                                                                                                                             
                                                                                    // --matrix: пар на слое, из них с решением в трассе
const LIMIT = 14;

const keyOf = (p      ) => { try { return canonicalExpr(p.expr); } catch { return p.expr.replace(/\s+/g, ' ').trim(); } };
                                                  
export function leavesOf(root      )         {
  const out = new Map              ();
  const walk = (p      ) => {
    if (p.kids.length) return p.kids.forEach(walk);
    if (/^(true|false)$/.test(p.expr.trim())) return;
    const key = keyOf(p), was = out.get(key);
    if (was) was.parts.push(p); else out.set(key, { key, parts: [p] });
  };
  walk(root);
  return [...out.values()];
}

/** Итог условия по значениям частей; неизвестное остаётся неизвестным, пока его не решит другая часть. */
export function decide(p      , value                        )        {
  const kids = () => p.kids.map(k => decide(k, value));
  if (p.op === 'not') { const [x] = kids(); return x === undefined ? x : !x; }
  if (p.op === 'and' || p.op === 'or') { const stop = p.op === 'or', xs = kids(); return xs.includes(stop) ? stop : xs.includes(undefined) ? undefined : !stop; }
  if (p.op === 'if') { const [c, a, b] = kids(); return c === undefined ? (a === b ? a : undefined) : c ? a : b; }
  const constant = p.expr.trim();
  return constant === 'true' ? true : constant === 'false' ? false : value(keyOf(p));
}
/** Решает ли часть итог при таких значениях остальных. */
export function influences(root      , values                            , key        )          {
  const of = (v         ) => decide(root, k => (k === key ? v : values.get(k))), a = of(true), b = of(false);
  return a !== undefined && b !== undefined && a !== b;
}
/** Есть ли вообще значения, при которых часть решает итог. */
export function canInfluence(root      , leaves        , key        )          {
  const others = leaves.map(l => l.key).filter(k => k !== key);
  for (let n = 0; n < 2 ** others.length; n++) if (influences(root, new Map(others.map((k, i) => [k, !!(n >> i & 1)])), key)) return true;
  return false;
}

const valuesOf = (leaves        , x      ) => new Map(leaves.map(l => { const o = x.values [l.parts[0].path]; return [l.key, o === 'true' ? true : o === 'false' ? false : undefined]         ; }));
const sites = new WeakMap                                                 ();
/** Какие части решали итог в этих наблюдениях и при каком своём значении: «место|путь|true!». Для поиска недостающих половин пар.
 *  Части, которых не вычислить (!has(x) || условие(x) без x), вправе быть любыми: пару с такой половиной засчитает или нет mcdc. */
export function decisive(ir    , looks        )              {
  if (!sites.has(ir)) sites.set(ir, new Map([...conditionSites(ir)].map(([id, x]) => [id, { part: x.part, leaves: x.whole ? [] : leavesOf(x.part) }])));
  const out = new Set        ();
  for (const x of looks) if (x.path === '' && x.values && x.outcome !== 'error') {
    const { part, leaves } = sites.get(ir) .get(x.site) , values = valuesOf(leaves, x);
    if (leaves.length > LIMIT || decide(part, k => values.get(k)) !== (x.outcome === 'true')) continue;
    const free = leaves.filter(l => values.get(l.key) === undefined).map(l => l.key);
    const possible = (key        ) => { for (let n = 0; n < 2 ** free.length; n++) if (influences(part, new Map([...values, ...free.map((k, i) => [k, !!(n >> i & 1)]         )]), key)) return true; return false; };
    for (const l of leaves) if (values.get(l.key) !== undefined && possible(l.key)) out.add(`${x.site}|${l.parts[0].path}|${values.get(l.key)}!`);
  }
  return out;
}

export function mcdc(ir    , seen        , by                                                            = {})             {
  const vectors = new Map                ();
  for (const s of seen) if (s.path === '' && s.values && (!by.role || s.role === by.role)) (vectors.get(s.site) ?? vectors.set(s.site, []).get(s.site) ).push(s);
  const excluded = { single: 0, notRequired: 0, standard: 0, large: 0, whole: 0 }, list              = [];
  for (const s of conditionSites(ir).values()) {
    if (by.operation && s.operation !== by.operation) continue;
    const [an, n] = s.operation.split('.');
    if (s.whole) { excluded.whole++; continue; }
    const leaves = leavesOf(s.part);
    if (leaves.length < 2) { excluded.single++; continue; }
    if (!s.need.includes('false')) { excluded.notRequired += leaves.length; continue; }
    if ((ir.aggregates[an].commands       )[n]?.standard && !by.operation) { excluded.standard += leaves.length; continue; }
    if (leaves.length > LIMIT) { excluded.large += leaves.length; continue; }
    // одинаковые наблюдения — одно: первый сценарий, где они встретились
    const uniq = new Map                ();
    for (const x of vectors.get(s.site) ?? []) {
      if (x.outcome === 'error') continue;
      const values = valuesOf(leaves, x);
      const reached = new Set(leaves.filter(l => l.parts.some(p => x.reached .includes(p.path))).map(l => l.key)), decision = x.outcome === 'true';
      if (decide(s.part, k => values.get(k)) !== decision) continue;   // части не объясняют итог — такому прогону не верим
      const id = leaves.map(l => values.get(l.key)).join();
      const same = uniq.get(id);
      if (same) same.all.push(x); else uniq.set(id, { values, reached, decision, at: x, all: [x] });
    }
    const all = [...uniq.values()], command = !!ir.aggregates[an].commands[n];
    // слой подтверждает половину любым прогоном с теми же значениями частей; решения в трассе есть только у команд
    const half = (v        ) => {
      const out = new Map                                            ();
      for (const x of v.all) for (const [layer, proof] of by.proof .of(x, command && s.kind !== 'invariant')) if (!out.has(layer) || proof === 'decision' && out.get(layer) .proof === 'result') out.set(layer, { proof, scenario: x.scenario });
      return out;
    };
    const layersOf = (a        , b        )              => {
      const [x, y] = [half(a), half(b)];
      return by.proof .layers.flatMap(l => { const p = x.get(l.layer), q = y.get(l.layer); return p && q ? [{ ...l, proof: p.proof === 'decision' && q.proof === 'decision' ? 'decision'          : 'result'         , scenarios: [p.scenario, q.scenario]                     }] : []; });
    };
    const witness = (v        )          => ({ scenario: v.at.scenario, ...(v.at.step ? { step: v.at.step } : {}), ...(v.at.role ? { role: v.at.role } : {}),
      values: Object.fromEntries(leaves.map(l => [l.parts[0].text.replace(/\s+/g, ' '), v.values.get(l.key) ?? null])), decision: v.decision });
    for (const l of leaves) {
      const base = { site: s.site, address: s.address, kind: s.kind, operation: s.operation, ...(s.location ? { location: s.location } : {}),
        paths: l.parts.map(p => p.path), written: l.parts[0].text.replace(/\s+/g, ' '), ...(l.parts[0].name ? { name: l.parts[0].name } : {}) };
      const decisive = all.filter(v => v.values.get(l.key) !== undefined && influences(s.part, v.values, l.key)), of = (x         ) => decisive.filter(v => v.values.get(l.key) === x);
      let best                                                                                           ;
      const rank = (x                                                         ) => (x.strict ? 0 : 4) + (x.absent ? 2 : 0) + (x.restored ? 1 : 0);
      const own = (v        ) => v.values.get(l.key), others = leaves.filter(o => o.key !== l.key);
      for (const a of all) for (const b of all) if (own(a) === true && own(b) === false && a.decision !== b.decision) {
        const [da, db] = [decisive.includes(a), decisive.includes(b)], same = others.every(o => a.values.get(o.key) === b.values.get(o.key));
        // !has(x) || условие(x): без x вторую часть не вычислить. Остальные известные одинаковы, и прогон, где известно всё,
        // показывает, что итог решает эта часть
        const absent = !same && (da || db) && others.every(o => a.values.get(o.key) === b.values.get(o.key) || (da ? b : a).values.get(o.key) === undefined);
        if (!(da && db) && !absent) continue;
        const x = { a, b, strict: absent || same, absent, restored: others.some(o => [a, b].some(v => !v.reached.has(o.key) && v.values.get(o.key) !== undefined)) };
        if (!best || rank(x) < rank(best)) best = x;
      }
      if (best) { list.push({ ...base, status: best.strict ? 'strict' : 'masking', pair: [witness(best.a), witness(best.b)], ...(best.restored ? { restored: true          } : {}), ...(best.absent ? { absent: true          } : {}), ...(by.proof ? { layers: layersOf(best.a, best.b) } : {}) }); continue; }
      if (!canInfluence(s.part, leaves, l.key)) { list.push({ ...base, status: 'impossible' }); continue; }
      const was = new Set(all.map(v => v.values.get(l.key)).filter(v => v !== undefined));
      list.push({ ...base, status: 'missing', reason: !all.length ? 'unseen' : was.size < 2 ? 'one-value' : 'no-pair', decisive: ([true, false]         ).filter(x => of(x).length).map(x => String(x)                    ) });
    }
  }
  const n = (x                     ) => list.filter(i => i.status === x).length;
  return { parts: list.length, strict: n('strict'), masking: n('masking'), impossible: n('impossible'), missing: n('missing'), excluded, influences: list,
    ...(by.proof ? { layers: by.proof.layers.map(l => { const own = list.flatMap(i => i.layers?.filter(x => x.layer === l.layer) ?? []); return { ...l, pairs: own.length, decisions: own.filter(x => x.proof === 'decision').length }; }) } : {}) };
}

export function mcdcText(r            , missingOnly         )           {
  const out = [`Независимое влияние частей условий (симулятор): показано ${r.strict + r.masking} из ${r.parts - r.impossible} — строгих пар ${r.strict}, маскирующих ${r.masking}`];
  if (r.impossible) out.push(`Не влияют никогда (перебор значений частей): ${r.impossible}`);
  const why                                           = [['single', 'условий из одной части (им хватает --conditions)'], ['notRequired', 'частей гарантий записи и последних веток (ложный итог не требуется)'],
    ['standard', 'частей встроенных команд справочников'], ['large', `частей условий длиннее ${LIMIT} частей`], ['whole', 'условий, которые не делятся на части']];
  const left = why.filter(([k]) => r.excluded[k]).map(([k, t]) => `${r.excluded[k]} ${t}`);
  if (left.length) out.push(`Не считались: ${left.join('; ')}`);
  const pairs = r.strict + r.masking;
  for (const l of r.layers ?? []) out.push(`На слое «${l.name}»: ${l.pairs} из ${pairs}${l.decisions ? `, решение видно в трассе — у ${l.decisions}` : ''}`);
  if (r.layers && !r.layers.length) out.push('В матрице нет ни одного слоя, кроме симулятора');
  const at = (w         ) => `${w.scenario}${w.step ? `, шаг ${w.step}` : ''}`;
  let site = '';
  for (const i of r.influences) {
    if (missingOnly && i.status !== 'missing' && i.status !== 'impossible') continue;
    if (i.site !== site) { site = i.site; out.push('', i.address); }
    const text = i.pair ? `${at(i.pair[0])} — ${i.pair[0].decision ? 'истинно' : 'ложно'}; ${at(i.pair[1])} — ${i.pair[1].decision ? 'истинно' : 'ложно'} (${i.status === 'strict' ? 'строгая пара' : 'маскирующая пара'}${i.restored ? ', часть значений вычислена отдельно' : ''}${i.absent ? '; в одном прогоне другую часть не вычислить — значения нет' : ''})`
      : i.status === 'impossible' ? 'итог от неё не зависит ни при каких значениях остальных'
      : i.reason === 'unseen' ? 'условие не вычислялось' : i.reason === 'one-value' ? 'была только истинной или только ложной'
      : 'была истинной и ложной, но итог решали другие части';
    const need = i.status === 'missing' && i.decisive?.length ? `; не хватает примера, где она ${i.decisive.includes('true') ? 'ложна' : 'истинна'} и решает итог` : '';
    out.push(`  ${i.pair ? '✔' : '·'} ${i.written}: ${text}${need}`);
    if (i.layers) out.push(`      ${i.layers.length ? i.layers.map(l => `${l.name} — ${l.proof === 'decision' ? 'решение в трассе' : 'итог шага'}`).join('; ') : 'ни на одном слое обе половины не исполнены'}`);
  }
  return out;
}
