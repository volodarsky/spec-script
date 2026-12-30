// Выбор сценариев e2e по изменениям (--affected --base). Сценарий запись given получает прямо в базу, поэтому изменение
// доходит до него только через то, что он исполняет: операции шагов, вызванные ими команды, запись и её проверки.
// Зависимости — объединение по обеим моделям: у удалённого правила потребители есть только в базе.
// Чьё влияние по модели не определить (код impl/, миграции, профиль, генератор), то расширяет прогон до полного.
import { consumers } from './events-contract.js';
import { isDeepStrictEqual } from 'node:util';
                                                  
                                                          
                                                 
import { graph } from './impact.js';
import { ruleNode } from './impact-effects.js';
import { ownerOf, viewOwnerOf,         } from './lib.js';
import { canonicalExpr, planDiff } from './plan-diff.js';
                                        

// tests — режим e2e --tests: вместо сервера исполняется пакет <goDir>/tests, и ручные тесты с их данными — часть прогона
                                                                                                          
                                                                       
                                                                       
                        
                                                                                                                    
                                                                          
                                                                                
                                                               
                                                                
                                     
  
                                                                          
                                                                                  

// ---------- файлы ----------
// goDir — каталог Go, nested — вложенные проекты JS (свой package.json), sqlDir и migrations — из профиля
                                                                                             
export function fileChange(f        , at        , on            )             {
  const inside = (d        ) => f.startsWith(`${d}/`), web = at.nested.find(inside);
  if (/\.tsp$|^spec\/[^/]*\.scenarios\.yaml$|^profile\.yaml$|^package\.json$/.test(f)) return { model: true };   // сравниваются по содержанию
  if (on.tests && inside(at.goDir)) { const c = testChange(f.slice(at.goDir.length + 1), f); if (c) return c; }
  if (/\.md$|^out\/|^mutations\.yaml$|^spec\/properties\.yaml$|(^|\/)\.(gitignore|gitattributes|editorconfig)$/.test(f)) return { ignored: 'в прогоне не участвует' };
  if (inside(at.goDir)) {
    if (/_test\.go$|\/testdata\//.test(f)) return { ignored: 'тесты Go: их исполняет --tests' };
    if (/(^|\/)zz_/.test(f)) return { model: true };
    if (inside(`${at.goDir}/cmd`) && !on.main) return { ignored: 'точка запуска проекта: её проверяет --main' };
    return { full: `код Go: ${f}` };
  }
  if (inside(at.migrations)) return { full: `миграция: ${f}` };
  if (inside(at.sqlDir)) return { full: `SQL проекта: ${f}` };
  if (on.ui && (f === on.ui.replace(/^\.\//, '') || web)) return { full: `экраны: ${f}` };
  if (web) return { ignored: 'экраны: их проверяет --ui' };
  return { full: `влияние неизвестно: ${f}` };
}

// Файл каталога Go, когда исполняются тесты пакета tests/. Какие сценарии он затрагивает, не узнать — исполняется весь пакет.
// Остальной код — по общим правилам.
function testChange(f        , path        )                         {
  if (/(^|\/)zz_[^/]*\.go$/.test(f)) return { model: true };
  if (/^tests\/[^/]+_test\.go$/.test(f)) return { full: `ручной тест: ${path}` };
  if (/_test\.go$/.test(f)) return { ignored: 'тест другого пакета: --tests исполняет только tests/, остальные — specscript verify' };
  if (f.startsWith('tests/') || /(^|\/)testdata\//.test(f)) return { full: `данные тестов: ${path}` };
  if (f.startsWith('cmd/')) return { full: `код Go: ${path}` };   // ручной тест может собирать и точку запуска
}

const text = (v         ) => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? String(x) : x) ?? '';
const plain = (v         ) => JSON.parse(text(v ?? null));
export function profileChange(was         , now         )           {
  const skip = ['contexts', 'render', 'handlers', 'e2e'];   // на работу сервера не влияют
  return [...new Set([...Object.keys(was), ...Object.keys(now)])].filter(k => !skip.includes(k) && !isDeepStrictEqual((was       )[k], (now       )[k])).sort();
}

// ---------- зависимости ----------
// Узлы: «Агрегат.Операция», «Агрегат.поле», правило, «Агрегат» — запись целиком
                                      // операция -> путь от изменения
function reacher(ir    ) {
  const edges = graph(ir), kinds = new Map                ();
  const commands = Object.entries(ir.aggregates).flatMap(([t, a]) => Object.keys(a.commands).map(c => `${t}.${c}`));
  const views = Object.entries(ir.aggregates).flatMap(([t, a]) => Object.keys(a.views).map(v => `${t}.${v}`));
  for (const c of commands) kinds.set(c, 'command');
  for (const v of views) kinds.set(v, 'view');
  const operations = new Set([...commands, ...views, ...Object.keys(ir.aggregates).map(t => `${t}.read`)]);
  const from = (node        , via         ) => (edges.get(node) ?? []).filter(e => !via || e.via === via).map(e => e.target);
  const about = (type        , via         ) => [...edges.keys()].filter(k => k.startsWith(`${type}.`)).flatMap(k => (edges.get(k) ?? []).filter(e => e.via !== 'calls' && (!via || e.via === via)).map(e => e.target));
  // запись агрегата видна его операциям и командам, которые её создают или меняют: ответ, чтение по id, проверки записи
  const own = (type        ) => [...operations].filter(o => o.startsWith(`${type}.`)).concat(about(type, 'writes'));
  const emitters = (type        ) => Object.entries(ir.eventRelations ?? {}).filter(([, r]) => Object.values(r).some(x => x.aggregate === type)).flatMap(([e]) => mentions([e]));
  // операции и агрегаты, в определении которых есть имя: тип, перечисление, событие, внешнее правило
  function mentions(names          )           {
    const re = new RegExp(`(?<!\\w)(${names.map(n => n.replace(/\W/g, '\\$&')).join('|')})(?!\\w)`), has = (v         ) => re.test(text(v));
    return Object.entries(ir.aggregates).flatMap(([t, a]) => {
      const { commands: cs, views: vs, examples: _, ...record } = a       ;
      return [...(has(record) ? [t] : []), ...Object.keys(cs).filter(c => has(cs[c])).map(c => `${t}.${c}`), ...Object.keys(vs).filter(v => has(vs[v])).map(v => `${t}.${v}`)];
    });
  }
  function next(node        )           {
    const [type, name] = node.split('.');
    if (!name) return ir.aggregates[type] ? [...own(type), ...about(type), ...emitters(type)] : [];
    const kind = kinds.get(node);
    if (kind === 'command') return from(node, 'calls');
    if (kind === 'view') return commands.filter(c => { const [t, n] = c.split('.'); return (ir.aggregates[t].commands[n]       ).timerRun?.view === name; });
    const a      = ir.aggregates[type];
    if (!a) return [];
    if (name.startsWith('@rule') || Object.hasOwn(a.rules ?? {}, name) && !Object.hasOwn(a.fields, name) && !Object.hasOwn(a.derived ?? {}, name)) return from(node);
    // поле, вычисляемое поле, гарантия записи, условие чтения
    return [...from(node), ...own(type), ...emitters(type)];
  }
  function reach(starts          , change        )        {
    const out        = new Map(), queue                       = starts.map(s => [s, s === change ? [change] : [change, s]]), seen = new Set(starts);
    for (const [node, path] of queue) {
      if (operations.has(node)) out.set(node, path);
      for (const t of next(node)) if (!seen.has(t)) { seen.add(t); queue.push([t, [...path, t]]); }
    }
    return out;
  }
  return { reach, mentions, operations };
}

                                                                                                                                       
// Часть модели, к которой относится место плана (planDiff); undefined — влияние не определить
function componentOf(path        , irs      )                               {
  const [root, type, group, name] = path.split('.');
  if (root === 'errors' || root === '_comment') return null;   // список кодов: сами отказы — у операций
  if (['types', 'enums', 'events', 'rules', 'eventRelations'].includes(root) && type) {
    const names = (ir    ) => { const all = [type]; if (root === 'types') for (const n of all) for (const [t, f] of Object.entries(ir.types ?? {})) if (!all.includes(t) && new RegExp(`"${n}"`).test(text(f))) all.push(t); return all; };
    return { name: `${root}.${type}`, starts: (ir, m) => m(names(ir)) };
  }
  if (root === 'notify' || root === 'unnotify') return { name: root, starts: (_, m) => m([...new Set(irs.flatMap(x => ((x       )[root] ?? [])                       ).map(r => r.event))]) };
  if (root !== 'aggregates' || !type) return;
  if (group === 'commands' || group === 'views') return name ? { name: `${type}.${name}`, starts: () => [`${type}.${name}`], direct: true }
    : { name: type, starts: () => [type], given: type };
  if (group === 'rules' && name) return { name: `${type}.${name}`, starts: ir => ir.aggregates[type] ? [ruleNode(ir, type, name)] : [] };
  if (group === 'examples') return { name: `${type}: образец`, starts: () => [], given: type };
  if ((group === 'fields' || group === 'derived') && name) return { name: `${type}.${name}`, starts: () => [`${type}.${name}`], given: type };
  return { name: group ? `${type}: ${group}` : type, starts: () => [type], given: type };
}

// ---------- сценарии ----------
const operationOf = (ir    , sc     ) => sc.when ? `${ownerOf(ir, sc.when.command)}.${sc.when.command}` : sc.query ? `${viewOwnerOf(ir, sc.query.view)}.${sc.query.view}` : `${sc.read.type}.read`;
// содержание сценария без текста для людей; раскрытое — с общими для файла частями
function contents(files                   )                       {
  const strip = (x     )          => { const { title, section, why, index, ...rest } = x ?? {}; return plain(rest.steps ? { ...rest, steps: rest.steps.map(({ title: _, ...s }     ) => s) } : rest); };
  return new Map(files.flatMap(f => [...f.scenarios, ...(f.flows ?? [])].map(x => [x.id, strip(x)]         )));
}

                             
                                                                                                 
                                                                                                          
                                                                                             
                                                                                 
                                                                                                
  

export function affected(x               )           {
  const { base, now, on } = x, full = [...(x.unknown ?? [])], ignored                      = [], notes           = [];
  for (const f of x.files) {
    const c = fileChange(f, x.layout, on);
    if ('full' in c) full.push(c.full);
    if ('ignored' in c) { const change = f.startsWith('out/') ? 'out/' : f; if (!ignored.some(i => i.change === change)) ignored.push({ change, why: c.ignored }); }
  }
  const sections = profileChange(base.profile, now.profile);
  if (sections.length) full.push(`profile.yaml: ${sections.join(', ')}`);
  if (x.generated) full.push('сгенерированный Go изменился при той же модели и профиле');

  // изменения модели — по частям: одно правило меняет много мест плана
  const components = new Map                   (), described = new Set        ();
  for (const c of planDiff(base.ir, now.ir)) {
    if (c.category === 'description') { described.add(c.path); continue; }
    const k = componentOf(c.path, [base.ir, now.ir]);
    if (k) components.set(k.name, k); else if (k === undefined) full.push(`модель: ${c.path}`);
  }
  if (described.size) { if (on.ui) full.push('подписи: по ним адаптер находит элементы экранов'); else ignored.push({ change: `подписи и описания: ${described.size}`, why: 'поведение сервера не меняют' }); }

  const sides = [reacher(now.ir), reacher(base.ir)], reached = new Map               ();
  for (const c of components.values()) {
    const all        = new Map();
    for (const [i, side] of sides.entries()) for (const [op, path] of side.reach(c.starts([now.ir, base.ir][i], side.mentions), c.name)) if (!all.has(op)) all.set(op, path);
    reached.set(c.name, all);
  }
  widen(x, components, reached, full);

  // сценарии: изменённые и новые — всегда, остальные — по исполняемым операциям и записям given
  const was = contents(base.files), current = contents(now.files), found = new Map               ();
  const add = (id        , why     ) => found.set(id, [...(found.get(id) ?? []), why]);
  for (const [id, sc] of current) if (!was.has(id)) add(id, { change: 'новый сценарий', path: [] }); else if (!isDeepStrictEqual(was.get(id), sc)) add(id, { change: 'сценарий изменён', path: [] });
  const operations = new Map(x.catalog.map(s => [s.id, s.steps.map(st => operationOf(now.ir, st.sc))]));
  for (const s of x.catalog) for (const c of components.values()) {
    const ops = operations.get(s.id) , hit = ops.flatMap((op, i) => reached.get(c.name) .has(op) ? [i + 1] : []);
    if (hit.length) add(s.id, { change: c.name, path: reached.get(c.name) .get(ops[hit[0] - 1]) , ...(s.flow && { steps: hit }) });
    else if (c.given && s.steps.some(st => Object.hasOwn((st.sc       ).given ?? {}, c.given ))) add(s.id, { change: c.name, path: [c.name, `given.${c.given}`] });
  }
  for (const [id, what] of x.simulated ?? []) if (!found.has(id) && current.has(id)) add(id, { change: `симулятор: ${what}`, path: [] });

  const removed = [...was.keys()].filter(id => !current.has(id)), gaps = gapsOf(x, components, reached, operations);
  const scenarios = x.catalog.filter(s => found.has(s.id)).map(s => ({ id: s.id, reasons: found.get(s.id) , layers: layersOf(x, operations.get(s.id) , found.get(s.id) ) }));
  if (ignored.some(i => /verify$/.test(i.why))) notes.push('изменены тесты других пакетов Go: проверьте npx specscript verify');
  if (ignored.some(i => /--tests$/.test(i.why))) notes.push('изменены тесты Go: проверьте прогоном с --tests');
  if (ignored.some(i => /--ui$/.test(i.why))) notes.push('изменены экраны: проверьте прогоном с --ui');
  for (const [layer, flag] of [['events', '--events'], ['auth', '--auth oidc']]         ) if (!(layer === 'events' ? on.events : on.oidc) && scenarios.some(s => s.layers.some(l => l.layer === layer)))
    notes.push(`${layer === 'events' ? 'изменения затрагивают события: доставку проверяет' : 'изменения затрагивают права: настоящий вход проверяет'} ${flag}`);
  const changes = [...components.keys()], idle = changes.filter(c => !reached.get(c) .size);
  for (const c of idle) if (!scenarios.some(s => s.reasons.some(r => r.change === c))) ignored.push({ change: c, why: 'ни одна операция этого не исполняет' });
  const status = full.length ? 'full' : scenarios.length ? 'selection' : changes.length > idle.length ? 'uncovered' : ignored.length || removed.length ? 'irrelevant' : 'unchanged';
  return { status, full: [...new Set(full)], changes, ignored, scenarios, gaps, removed, notes };
}

// Изменения модели, которые действуют на любой сценарий
function widen({ base, now, on }               , components                        , reached                    , full          ) {
  const auth = text([base.profile.api, now.profile.api]);
  for (const c of components.values()) {
    const ops = [...reached.get(c.name) .keys()], record = c.given && !c.name.endsWith(': образец');
    if (record && [base.ir.participant, now.ir.participant].includes(c.given)) full.push(`${c.name}: запись участника есть в каждом сценарии`);
    else if (on.oidc && (record && new RegExp(`(?<!\\w)${c.given}\\.`).test(auth) || ops.some(o => auth.includes(`"${o}"`)))) full.push(`${c.name}: по этим данным участник входит`);
    if (on.ui && (record || ops.some(o => { const [t, n] = o.split('.'); return n === 'read' || [base.ir, now.ir].some(ir => ir.aggregates[t]?.views[n]); }))) full.push(`${c.name}: экраны показывают данные через чтения и представления`);
    const timer = on.main && ops.find(o => { const [t, n] = o.split('.'); return [base.ir, now.ir].some(ir => (ir.aggregates[t]?.commands[n]       )?.timerRun); });
    if (timer) full.push(`${c.name}: у штатного сервера таймер ${timer} работает во время любого сценария`);
  }
}

// Изменено, а подтвердить нечем: операция без сценария через сервер, проверка без сценария с её отказом
function gapsOf({ base, now, catalog, checks }               , components                        , reached                    , operations                       )                   {
  const gaps                   = [], runs = (op        ) => catalog.filter(s => operations.get(s.id) .includes(op));
  const exists = (op        ) => { const [t, n] = op.split('.'), a = now.ir.aggregates[t]; return !!a && (n === 'read' || !!a.commands[n] || !!a.views[n]); };
  for (const c of components.values()) {
    const ops = [...reached.get(c.name) .keys()].filter(exists), own = c.direct ? ops.filter(o => o === c.name) : [];
    if (c.direct ? !own.length : !ops.length) continue;
    const all = ops.flatMap(runs);   // и через вызывающие команды
    if (!all.length) gaps.push({ operation: own[0] ?? c.name, change: c.name, reason: 'нет сценария' });
    else if (!all.some(s => s.applicable)) gaps.push({ operation: own[0] ?? c.name, change: c.name, reason: `через сервер не проверить: ${all[0].reason}` });
  }
  const written = (ir    , op        ) => { const [t, n] = op.split('.'), o      = ir.aggregates[t]?.commands[n] ?? ir.aggregates[t]?.views[n]; return new Set((o?.guards ?? []).map((g     ) => `${canonicalExpr(g.expr)}|${g.error}`)); };
  for (const k of checks ?? []) {
    const op = `${k.aggregate}.${k.command ?? k.view}`;
    if (k.refused.length || !components.has(op) || !(k.command ?? k.view) || written(base.ir, op).has(`${canonicalExpr(k.expr)}|${k.error}`)) continue;
    gaps.push({ operation: op, change: k.address, reason: `нет сценария с отказом ${k.error}` });
  }
  return gaps;
}

// Какие условия прогона касаются изменения: сеть — всегда, доставка — если меняется публикующая операция, вход — если права
function layersOf({ base, now }               , ops          , reasons       )          {
  const out          = [{ layer: 'http', why: 'операции сценария вызываются через сервер' }], names = new Set(reasons.flatMap(r => [r.change, ...r.path]));
  const parts = (ir    , op        , pick                     ) => { const [t, n] = op.split('.'); const c = ir.aggregates[t]?.commands[n]; return c ? plain(pick(c)) : null; };
  const emits = (c     ) => c.branches.map((b     ) => [b.emits, b.creates?.map((r     ) => r.emits)]);
  const touched = ops.filter(o => names.has(o)), kafka = now.profile.events?.broker === 'kafka', oidc = /"kind":"oidc"/.test(text(now.profile.api));
  const event = reasons.find(r => /^(events|eventRelations)\./.test(r.change))?.change ?? touched.find(o => text(emits(now.ir.aggregates[o.split('.')[0]]?.commands[o.split('.')[1]] ?? { branches: [] })).includes('"'));
  if (kafka && event) out.push({ layer: 'events', why: `${event}: публикует события` });
  const taken = kafka && !event ? consumers(now.ir, now.profile).find(c => touched.includes(`${c.aggregate}.${c.command}`)) : undefined;
  if (taken) out.push({ layer: 'events', why: `${taken.aggregate}.${taken.command}: вызывается сообщением темы ${taken.topic}` });
  const right = touched.find(o => !isDeepStrictEqual(parts(base.ir, o, c => c.actors), parts(now.ir, o, c => c.actors))) ?? reasons.find(r => / read$/.test(r.change))?.change;
  if (oidc && right) out.push({ layer: 'auth', why: `${right}: изменились права` });
  return out;
}

export function affectedText(x          , base        )           {
  const lines = [`Изменения относительно ${base}: ${x.changes.length ? x.changes.join(', ') : 'модель та же'}`];
  if (x.status === 'full') lines.push('Прогон расширен до полного — влияние по модели не определить:', ...x.full.map(r => `  ${r}`));
  if (x.status === 'unchanged') lines.push('Изменений нет: прогон не нужен');
  if (x.status === 'irrelevant') lines.push('На прогон изменения не влияют:', ...x.ignored.slice(0, 10).map(i => `  ${i.change} — ${i.why}`), ...(x.ignored.length > 10 ? [`  и ещё ${x.ignored.length - 10}`] : []));
  if (x.status === 'selection') {
    lines.push(`Затронуто сценариев: ${x.scenarios.length}`);
    for (const s of x.scenarios) lines.push(`  ${s.id} — ${s.reasons.slice(0, 3).map(r => r.path.length > 1 ? r.path.join(' → ') : r.change).join('; ')}${s.reasons.length > 3 ? ` и ещё ${s.reasons.length - 3}` : ''}`);
  }
  if (x.removed.length) lines.push(`Удалены сценарии: ${x.removed.join(', ')}`);
  return [...lines, ...x.notes.map(n => `○ ${n}`)];
}
