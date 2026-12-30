// Чего не показали сценарии: specscript coverage (план после 1.23, этап C). Пять видов примеров считаются порознь —
// один успешный сценарий ячейки не доказывает ни остальных веток, ни отказов:
//   cells     — решённые ячейки «статус × команда» (как в матрице check: переход или запрет);
//   variants  — рёбра статусной модели: статус, команда, ветка, куда ведёт; и способы создания записи;
//   keep      — варианты, где команда статус не меняет;
//   checks    — у каждой проверки два исхода: пройдена и отказала именно она.
// Встроенные команды справочников — отдельно: их поведение проверяют инструменты, а не сценарии проекта.
// У пробела — причина: примера нет; ветка невозможна или статус недостижим (доказал analyze); условие не разобрано.
                                    
import { decide, sharedRefusals } from '../lib.js';
                                                                     
                                                    
                                                    
                                       
import { siteAddresses } from '../addresses.js';
import { conditionTrees, statusGraph } from '../reading/status.js';
import { transitionIndex,              } from '../reading/transitions.js';

                                                       
// none — примера нет; impossible — ветка не выбирается никогда; unreachable — до статуса нет пути от создания;
// unknown — примера нет, а analyze разобрал условия команды не полностью: возможно, ветка и невозможна
                                                                       
                       
                                                                           
                                                                                                         
                                                             
                                                                         
                                                                               
                 
                                                                                               
                         
                                                                                   
  
                                 
                    
                                                                 
                                                             
                                                                                                                                  
                 
                                                                                                             
                     
  

const short = (w         ) => ({ scenario: w.scenario, ...(w.step ? { step: w.step } : {}) });

// один и тот же вариант в двух версиях модели (--base)
export const missingKey = (m                                                                           ) => [m.kind, m.operation, m.from ?? '', m.to ?? '', m.address ?? m.error ?? ''].join('|');

// shown — куда записать показанные варианты
export function coverageReport(ir    , ev                  , files                   , a          , only         , shown              )                      {
  const ix = transitionIndex(ev.facts, files), adr = siteAddresses(ir), trees = conditionTrees(ir);
  const partial = new Set(a.limited.map(l => l.command));
  return Object.entries     (ir.aggregates).filter(([n]) => !only || n === only).map(([name, agg]) => {
    const g = statusGraph(ir, name, trees), missing            = [];
    const share = ()        => ({ covered: 0, total: 0 });
    const r                    = { aggregate: name, cells: share(), transitions: share(), creation: share(), keep: share(), checks: { total: 0, passed: 0, refused: 0 }, standard: share(), missing };
    const count = (s       , ok         ) => { s.total++; if (ok) s.covered++; return ok; };
    const place = (op        , branch         ) => { const s = ir.commandSources?.[op]; return s && ((branch !== undefined && s.branches[branch]) || s.declaration); };
    const reason = (op        , branch        , from         )         => a.excluded.has(`${op}#${branch}`) ? 'impossible'
      : from !== undefined && !a.paths.has(`${name}.${from}`) ? 'unreachable' : partial.has(op) ? 'unknown' : 'none';

    // ---------- ячейки: те же, что в матрице check ----------
    for (const s of g.statuses) for (const cn of g.commands) {
      const c = agg.commands[cn], d = decide(agg, s, cn)       ;
      if (c.standard || c.timer || (d.kind !== 'transition' && d.kind !== 'forbidden')) continue;
      if (count(r.cells, ev.cells.has(`${name}|${s}×${cn}`))) { if (d.kind === 'forbidden') shown?.add(missingKey({ kind: 'cell', operation: `${name}.${cn}`, from: s, error: d.error })); continue; }
      // непоказанный переход назовут варианты ниже; здесь — только запрет
      if (d.kind === 'forbidden') missing.push({ kind: 'cell', operation: `${name}.${cn}`, from: s, error: d.error, reason: a.paths.has(`${name}.${s}`) ? 'none' : 'unreachable', location: place(`${name}.${cn}`) });
    }

    // ---------- отказ по умолчанию: одно правило команды, примера в любом из его статусов достаточно ----------
    for (const cn of g.commands) for (const x of agg.commands[cn].standard || agg.commands[cn].timer ? [] : sharedRefusals(agg, cn)) {
      if (x.kind !== 'otherwise') continue;
      const from = x.states.find(s => a.paths.has(`${name}.${s}`)), key = { kind: 'cell'         , operation: `${name}.${cn}`, from: from ?? x.states[0], error: x.error };
      r.pairs = (r.pairs ?? 0) + x.states.length;
      if (count(r.otherwise ??= share(), x.states.some(s => ev.cells.has(`${name}|${s}×${cn}`)))) { shown?.add(missingKey(key)); continue; }
      missing.push({ ...key, reason: from ? 'none' : 'unreachable', location: place(`${name}.${cn}`) });
    }

    // ---------- варианты: переход, сохранение статуса ----------
    const edges = g.statuses.flatMap(from => g.commands.flatMap(command => {
      const cell = g.cells[from][command];
      return cell.kind === 'transition' ? cell.ways.map(w => ({ from, command, ...w })) : [];
    }));
    const seen = edges.map(e => ix.edge(name, e       ));
    edges.forEach((e, i) => {
      const op = `${name}.${e.command}`, kept = !e.to || e.to === e.from, std = !!agg.commands[e.command].standard;
      if (count(std ? r.standard : kept ? r.keep : r.transitions, seen[i].length > 0) || std) {
        if (!std) shown?.add(missingKey({ kind: kept ? 'keep' : 'transition', operation: op, from: e.from, to: e.to ?? e.from, address: adr.get(`${op}#${e.branch}`) }));
        return;
      }
      // ближе всего — та же ветка из другого статуса: вход уже есть; затем — другая ветка из этого же статуса
      const at = (f                          ) => edges.findIndex((x, j) => x.command === e.command && f(x) && seen[j].length > 0);
      const same = at(x => x.branch === e.branch), other = at(x => x.from === e.from);
      const near = same >= 0 ? { ...short(seen[same][0]), why: `та же ветка из статуса ${edges[same].from}` }
        : other >= 0 ? { ...short(seen[other][0]), why: `тот же статус, другая ветка (→ ${edges[other].to ?? e.from})` } : undefined;
      missing.push({ kind: kept ? 'keep' : 'transition', operation: op, from: e.from, to: e.to ?? e.from, branch: e.branch, ...(e.when ? { when: e.when } : {}),
        address: adr.get(`${op}#${e.branch}`),
        // ветка показана из другого статуса — значит, возможна: неполный разбор условий уже не важен
        reason: ((x        ) => (x === 'unknown' && same >= 0 ? 'none' : x))(reason(op, e.branch, e.from)), ...(near ? { near } : {}), location: place(op, e.branch) });
    });

    // ---------- создание: фабрики и creates других агрегатов ----------
    for (const c of g.creation) {
      const op = `${c.aggregate}.${c.command}`, std = !!ir.aggregates[c.aggregate].commands[c.command].standard;
      if (count(std ? r.standard : r.creation, ix.creation(name, c).length > 0) || std) {
        if (!std) shown?.add(missingKey({ kind: 'creation', operation: op, to: c.to, address: adr.get(`${op}#${c.branch}`) }));
        continue;
      }
      missing.push({ kind: 'creation', operation: op, to: c.to, branch: c.branch, ...(c.createWhen ?? c.when ? { when: c.createWhen ?? c.when } : {}),
        address: adr.get(`${op}#${c.branch}`), reason: reason(op, c.branch), location: place(op, c.branch) });
    }

    // ---------- проверки: пройдена и отказала — порознь ----------
    for (const c of ev.checks) {
      const target = c.command ?? c.view;
      if (c.aggregate !== name || (c.command && agg.commands[c.command].standard) || (c.view && agg.views?.[c.view]?.standard)) continue;
      r.checks.total++;
      const near = c.passed[0] ? { scenario: c.passed[0], why: 'проверка пройдена: измените вход' } : undefined;
      for (const kind of ['passed', 'refused']         ) {
        if (c[kind].length) { r.checks[kind]++; shown?.add(missingKey({ kind, operation: target ? `${name}.${target}` : name, address: c.address })); continue; }
        missing.push({ kind, operation: target ? `${name}.${target}` : name, address: c.address, error: c.error, expr: c.written, reason: 'none',
          ...(kind === 'refused' && near ? { near } : {}), location: c.location });
      }
    }
    return r;
  });
}

const REASON                         = { none: 'нет примера', impossible: 'ветка невозможна (analyze)', unreachable: 'статус недостижим от создания (analyze)', unknown: 'нет примера; условия команды разобраны не полностью' };
export function missingText(m         , note         )           {
  const what = m.kind === 'cell' ? `${m.from} × ${m.operation}: запрет ${m.error}`
    : m.kind === 'creation' ? `создание → ${m.to}: ${m.address}`
    : m.kind === 'transition' || m.kind === 'keep' ? `${m.from} → ${m.to}: ${m.address}${m.when ? ` (${m.when})` : ''}`
    : `${m.kind === 'refused' ? 'отказ' : 'проход'}: ${m.address} (${m.expr})`;
  return [`  - ${what} — ${REASON[m.reason]}${note ? `; ${note}` : ''}${m.location ? `  ${m.location.file}:${m.location.line}` : ''}`];
}
export function coverageText(list                     )           {
  const out           = [], pct = (s       ) => `${s.covered}/${s.total}`;
  for (const r of list) {
    const parts = [['ячейки', r.cells], ['переходы', r.transitions], ['создание', r.creation], ['статус сохраняется', r.keep]]                     ;
    if (r.otherwise) parts.splice(1, 0, ['отказ по умолчанию', r.otherwise]);
    if (!parts.some(([, s]) => s.total) && !r.checks.total && !r.standard.total) continue;
    out.push(`${r.aggregate}: ${[...parts.filter(([, s]) => s.total).map(([t, s]) => `${t} ${pct(s)}`),
      ...(r.checks.total ? [`проверки: проход ${r.checks.passed}/${r.checks.total}, отказ ${r.checks.refused}/${r.checks.total}`] : []),
      ...(r.standard.total ? [`встроенные команды ${pct(r.standard)}`] : [])].join(' · ')}`);
    for (const m of r.missing) {
      out.push(...missingText(m));
      if (m.found?.scenario) out.push(`      найден вход от сценария ${m.found.scenario}${m.found.flowStep ? `, шаг ${m.found.flowStep}` : ''}`, ...m.found.input .map(l => `        ${l}`), `      модель: ${m.found.outcome .join(' → ')}${m.found.outcome .length > 1 ? `; пробел — на шаге ${m.found.step}` : ''}`);
      else if (m.found) out.push(`      поиск не нашёл вход: проверено ${m.found.tried}`);
      if (!m.found?.scenario && m.near && (m.reason === 'none' || m.reason === 'unknown')) out.push(`      начать с ${m.near.scenario}${m.near.step ? `, шаг ${m.near.step}` : ''}: ${m.near.why}`);
    }
  }
  return out;
}
