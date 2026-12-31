// Покрытие модели сценариями: матрица «состояние × команда», ветки, фабрики,
// представления и чтение, уведомления, эффекты агента. Пробел — coverage.*.
import { decide, branchesOf, createsOf, agentParams, sharedRefusals,                                   } from '../lib.js';
import { hasNotify } from '../cel-go.js';
import { expressionIndex } from '../expr-scope.js';
import { position,                    } from '../compile-model.js';
                                                
                                                    

// Что проверили успешные сценарии (ключи — как у симулятора).
                       
                                                                                  
                                               
                                          
                                                
                                                                
                                                        
  

// skipped: поля, которые пишет код агента (симулятор их не знает): Агрегат.Команда -> поле -> сценарии.
export function coverage(report        , ir    , targets                          , covered         ,
  scenarios            , passed             , skipped                                    ) {
  const { log, summary } = report;
  let index                                                ;
  const exprs = () => (index ??= expressionIndex(ir));
  const { cells: coveredCells, branches: coveredBranches, views: coveredViews, viewErrors: coveredViewErrors, reads: coveredReads, notes: coveredNotes } = covered;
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
      return d.kind === 'transition' ? (agg.commands[c].delete ? '✕ удалена' : `→ ${d.to.join(' | ')}`)
        : d.kind === 'forbidden' ? `✗ ${d.error}`
        : d.kind === 'terminal' ? '✗ (правило)'
        : d.kind === 'otherwise' ? `✗ ${d.error} (по умолчанию)`
        : '?';
    };

    log(`\nМатрица ${name}  (→ переход, ✗ ошибка,${cmds.some(c => agg.commands[c].delete) ? ' ✕ запись удаляется,' : ''}${agg.terminalError ? ` ✗ (правило) — ${agg.terminalError} для конечных,` : ''} ? не решено, * есть сценарий)\n`);
    const w = Math.max(...states.flatMap(s => cmds.map(c => cell(s, c).length)), ...cmds.map(c => c.length)) + 4;
    const sw = Math.max(...states.map(x => x.length)) + 2;
    log(''.padEnd(sw) + cmds.map(c => c.padEnd(w)).join(''));
    for (const s of states)
      log(s.padEnd(sw) + cmds.map(c => (cell(s, c) + (coveredCells.has(`${name}|${s}×${c}`) ? ' *' : '')).padEnd(w)).join(''));

    // команда, поведение которой не зависит от статуса (из всех незавершённых, статус не меняет и не читает):
    // одного сценария достаточно для всех её ячеек
    const live = states.filter(s => !agg.terminal.includes(s));
    // статус читается и через вычисляемые поля (@derived, в том числе цепочкой): self.editable ← self.status
    // пути — по общему разбору (expr-scope.ts): self — именно запись агрегата, а не одноимённая переменная
    const readsStatus = (paths             , seen = new Set        ())          => [...paths].some(p => {
      const [root, field] = p.split('.');
      if (root !== 'self' || !field) return false;
      if (field === agg.stateField) return true;
      if (agg.derived?.[field] === undefined || seen.has(field)) return false;
      seen.add(field);
      return readsStatus(exprs().where(x => x.owner.kind === 'derived' && x.owner.aggregate === name && x.owner.name === field).paths, seen);
    });
    const independent = (c        ) => {
      const cmd = agg.commands[c];
      return live.every(s => cmd.from.includes(s)) && !Object.keys(cmd.forbidden ?? {}).length
        && branchesOf(cmd).every(b => !b.to) && !readsStatus(exprs().command(name, c).paths);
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
    // отказ по умолчанию — одно правило: одного сценария на команду достаточно
    for (const c of cmds) for (const r of sharedRefusals(agg, c)) {
      if (r.kind !== 'otherwise' || agg.commands[c].standard || r.states.some(s => coveredCells.has(`${name}|${s}×${c}`))) continue;
      const text = `${c}: отказ по умолчанию ${r.error} (${r.states.join(', ')})`;
      uncovered.push(text);
      gap('cell', text, { command: `${name}.${c}` });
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
      // один результат: «записи нет или она не видна» — такой же отказ, как у чтения по id
      if (v.single && !coveredViewErrors.has(`${key}:NotFound`)) missingView(key, `${vName}: нет сценария отказа NotFound (записи нет или она не видна)`);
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
      const ok = scenarios.filter(sc => passed.has(sc.id) && sc.when?.command === cName && !('error' in sc.then));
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
}
