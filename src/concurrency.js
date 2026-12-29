// explore --concurrency (D3 плана 1.89, прототип): две команды одновременно на Postgres в заданном порядке запросов.
// Пары — из analyze --transactions или --pair. Состояние — из given сценариев: на нём каждая команда по отдельности проходит. Расписание — одна
// пауза: первая команда ждёт перед своим запросом N, вторая идёт до конца или до блокировки, затем первая продолжает. Номера перебираются все.
// Находка — итог, которого не даёт ни один из двух порядков «по очереди». Повтор транзакции после взаимной блокировки — не находка, он посчитан.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { parseJsonExact } from './bigint.js';
import { loadScenarioSet } from './check.js';
import { InputError,             } from './diagnostics.js';
import { DEFAULT_AT, givenIds, instantiate, ownerOf, resolveScenarioIds,                                          } from './lib.js';
import { allCommands } from './effects.js';
import { difference } from './parity-cases.js';
                                              
                                                                                 
import { transactions } from './transactions.js';

                                    
                                                                                // stale — конфликт виден только там, где по очереди одна меняет исход другой
                                                                                                                                   // meets — по очереди одна меняет исход другой
                                                                                                                                                                                                                 
                                                                                                              
                                                                                                                                                                                                
/** Прошли ли команды подряд на этих данных: исход каждой по модели. undefined — сценарий на таких данных не выполнить. */
                                                                                        

export function pairsOf(ir    )         {
  const x = transactions(ir), out = new Map              ();
  const add = (commands                  , why        ) => { const k = commands.join('|'), was = out.get(k); if (!was) out.set(k, { commands, why }); else if (!was.why.includes(why)) was.why += `; ${why}`; };
  for (const s of x.stale) { add(s.commands, 'решают по прочитанному без блокировки'); out.get(s.commands.join('|')) .stale = true; }
  for (const c of x.crossed) add(c.commands, 'запирают записи в разном порядке');
  for (const l of x.loops) add([l.path[0], l.path[0]], 'запирают записи в порядке списка');
  return [...out.values()];
}

// ещё один id того же вида: число, UUID или строка с номером на конце
export const nextId = (id        )         => /^\d+$/.test(id) ? String(BigInt(id) + 7n) : /^[0-9a-f-]{36}$/i.test(id) ? id.slice(0, -4) + ((parseInt(id.slice(-4), 16) + 0x77) & 0xffff).toString(16).padStart(4, '0') : `${id}-2`;
const idOf = (ir    , t        , d      ) => String(d.id ?? instantiate(ir.aggregates[t], d[ir.aggregates[t].stateField], d).id);
function merged(ir    , a       , b       )        {
  const out = structuredClone(a);
  for (const [t, xs] of Object.entries(b)) { const has = new Set(givenIds(ir, out, t)); for (const x of xs) if (!has.has(idOf(ir, t, x))) (out[t] ??= []).push(structuredClone(x)); }
  return out;
}
const stepOf = (ir    , sc                 )           => {
  const t = ownerOf(ir, sc.when.command) ;
  return { command: sc.when.command, role: sc.when.actor, as: sc.when.as ?? '', at: sc.when.at ?? DEFAULT_AT, args: sc.when.args, on: ir.aggregates[t].commands[sc.when.command].factory ? '' : String(sc.when.on ?? givenIds(ir, sc.given       , t)[0] ?? '') };
};
/** Состояния, на которых пару стоит столкнуть: обе команды по отдельности проходят; первыми — те, где по очереди одна мешает другой. */
export function casesOf(ir    , { commands: [a, b] }      , scenarios                   , simulate          , limit = 3)                                     {
  const of = (op        ) => scenarios.filter(s => `${ownerOf(ir, s.when.command)}.${s.when.command}` === op), [as, bs] = [of(a), of(b)];
  for (const [op, xs] of [[a, as], [b, bs]]         ) if (!xs.length) return { cases: [], reason: `нет сценариев ${op}` };
  const seen = new Set        (), out         = [], [type, name] = a.split('.'), agg = ir.aggregates[type], cmd = agg.commands[name];
  const add = (sa                 , given       , steps                      , from        ) => {
    const k = JSON.stringify([given, steps]);
    if (seen.has(k) || out.filter(c => c.meets).length >= limit) return;
    seen.add(k);
    const sc = { ...sa, given }                   , run = (...xs            ) => simulate(sc, xs), ok = (r           ) => r?.every(x => x === '');
    if (!ok(run(steps[0])) || !ok(run(steps[1]))) return;
    const [ab, ba] = [run(...steps), run(steps[1], steps[0])];
    if (ab && ba) out.push({ given, steps, ...(sa.rules ? { rules: sa.rules } : {}), from, meets: !ok(ab) || !ok(ba) });
  };
  // границы параметров: пустая строка, ноль, обратный признак — у одной команды, у другой, у обеих
  const edges = (sa                 , c      ) => { for (const k of Object.keys({ ...c.steps[0].args, ...c.steps[1].args })) { const edge = (s          )           => { const v = s.args[k]; return { ...s, args: { ...s.args, ...(typeof v === 'string' && v ? { [k]: '' } : typeof v === 'number' && v ? { [k]: 0 } : typeof v === 'boolean' ? { [k]: !v } : {}) } }; }, [x, y] = c.steps; for (const steps of [[edge(x), edge(y)], [edge(x), y], [x, edge(y)]]                          ) add(sa, c.given, steps, `${c.from}, ${k} на границе`); } };
  for (const sa of as) for (const sb of bs) {
    const from = sa === sb ? sa.id : `${sa.id} и ${sb.id}`, x = stepOf(ir, sa), y = stepOf(ir, sb), ga = sa.given         , gb = sb.given         ;
    if (sa !== sb || cmd.factory) for (const g of [merged(ir, ga, gb), merged(ir, gb, ga)]) add(sa, g, [x, y], from);
    if (sa !== sb || a !== b) continue;
    // та же команда: две связи с записями одного вида — наоборот
    const ids = Object.values(cmd.relations ?? {}).filter(r => !r.many && x.args[r.param] !== undefined);
    for (const [i, p] of ids.entries()) for (const q of ids.slice(i + 1)) if (p.aggregate === q.aggregate) add(sa, ga, [x, { ...x, args: { ...x.args, [p.param]: x.args[q.param], [q.param]: x.args[p.param] } }], `${from}, ${p.param} и ${q.param} наоборот`);
    if (cmd.factory) continue;
    // та же команда над второй такой же записью; если вид ссылается сам на себя — ещё и друг на друга
    const own = (ga[type] ?? []).find(d => idOf(ir, type, d) === x.on), other = nextId(x.on);
    if (!own) continue;
    const twin       = { ...structuredClone(own), id: other };
    for (const u of agg.unique ?? []) { const v = twin[u.field] ?? instantiate(agg, twin[agg.stateField], twin)[u.field]; if (v !== undefined) twin[u.field] = typeof v === 'string' ? `${v}-2` : Number(v) + 1; }
    const links = Object.values(agg.relations ?? {}).filter(r => r.aggregate === type && r.field && !r.many);
    for (const l of links) add(sa, { ...ga, [type]: [...ga[type].map(d => (d === own ? { ...d, id: x.on, [l.field ]: other } : d)), { ...twin, [l.field ]: x.on }] }, [x, { ...x, on: other }], `${from}, две записи ${type} ссылаются друг на друга`);
    add(sa, { ...ga, [type]: [...ga[type], twin] }, [x, { ...x, on: other }], `${from}, вторая запись ${type}`);
  }
  if (!out.some(c => c.meets)) for (const c of [...out].slice(0, 12)) edges(as.find(s => c.from.startsWith(s.id)) ?? as[0], c);
  out.sort((p, q) => Number(q.meets) - Number(p.meets));
  return out.length ? { cases: out.slice(0, limit) } : { cases: [], reason: 'из сценариев не собрать состояния, на котором обе команды проходят по отдельности' };
}

/** Запрос коротко: что и с какой таблицей; у чтения — с какой блокировкой. */
export function statementText(sql        )         {
  const s = sql.replace(/\s+/g, ' ').trim(), verb = /^\w+/.exec(s)?.[0].toUpperCase() ?? '', table = /\b(?:FROM|INTO|UPDATE)\s+("?[a-z_][\w."]*)/i.exec(s)?.[1], lock = /\bFOR (?:NO KEY UPDATE|KEY SHARE|UPDATE|SHARE)\b/i.exec(s)?.[0];
  return [verb, table, lock].filter(Boolean).join(' ');
}
/** Поля с номером по шаблону (@number): вид → поля. Номер выдаёт последовательность базы: кто первый взял, тот первый, а у отказа он пропадает. */
export const numbersOf = (ir    )                           => Object.fromEntries(Object.entries     (ir.aggregates).map(([t, a]) => [t, Object.entries     (a.fields).filter(([, f]) => f.number).map(([k]) => k)]                      ).filter(([, xs]) => xs.length));
// Выданные номера — по происхождению: «номер записи, созданной командой 1». Два одинаковых номера не трогаем: это уже ошибка, а не порядок
function plainNumbers(x          , numbers                          )           {
  const given = new Map                  ();
  for (const [i, c] of x.created.entries()) for (const f of numbers[c.type] ?? []) { const v = c.state?.fields?.[f]; if (typeof v === 'string' && v) given.set(v, [...given.get(v) ?? [], `№${c.by}.${c.type}.${x.created.slice(0, i).filter(y => y.by === c.by && y.type === c.type).length}`]); }
  const unique = [...given].filter(([, names]) => names.length === 1);
  if (!unique.length) return x;
  let text = JSON.stringify({ states: x.states, created: x.created, events: x.events, notified: x.notified, journal: x.journal });
  for (const [v, [name]] of unique.sort(([a], [b]) => b.length - a.length)) text = text.replaceAll(JSON.stringify(v).slice(1, -1), name);
  return { ...x, ...parseJsonExact(text) };
}
const canon = (o          , numbers                          ) => { const x = plainNumbers(o, numbers); const by = (v           ) => [...v].sort((p, q) => { const [a, b] = [JSON.stringify(p), JSON.stringify(q)]; return a < b ? -1 : a > b ? 1 : 0; }); return { errors: x.errors, states: x.states, created: by(x.created), events: by(x.events), notified: by(x.notified), journal: by(x.journal) }; };
const outcomeText = (e        ) => (!e ? 'выполнена' : e.startsWith('!') ? `сбой: ${e.slice(1)}` : `отказ ${e}`);

                                                                                                                                                                                                           
export function judge(xs            , numbers                           = {})         {
  const serial = xs.filter(x => x.pause < 0), legal = serial.map(x => canon(x, numbers)), rest = xs.filter(x => x.pause >= 0 && x.executed), out         = { schedules: rest.length, blocked: rest.filter(x => x.blocked).length, retries: rest.filter(x => x.retried.some(n => n > 0)).length };
  const late = xs.find(x => x.timeout); if (late) out.late = late.timeout;
  const say = (x          )                   => [outcomeText(x.errors[0]), outcomeText(x.errors[1])];
  for (const x of rest) {
    if (x.timeout) continue;
    const got = canon(x, numbers), broken = x.errors.some(e => e.startsWith('!')) && !serial.some(s => s.errors.some(e => e.startsWith('!')));
    if (!broken && legal.some(l => isDeepStrictEqual(l, got))) continue;
    // показать отличие от ближайшего порядка: с теми же исходами, если такой есть
    const near = legal.find(l => isDeepStrictEqual(l.errors, got.errors)) ?? legal[0], d = difference(near, got) ?? { path: 'errors', expected: near.errors, actual: got.errors };
    out.found ??= { kind: broken ? 'failure' : 'not-serial', schedule: { first: x.first, pause: x.pause }, before: statementText(x.statements[x.first][x.pause] ?? ''), outcome: say(x), serial: serial.map(say), path: d.path, expected: d.expected, actual: d.actual };
  }
  return out;
}

                                                                            
/** Лишние записи given — долой, пока то же расписание даёт находку того же вида. */
export function smaller(ir    , f         , simulate          , sc                 , stand       )          {
  const targets = new Set(f.steps.map(s => `${ownerOf(ir, s.command)}|${s.on}`)), all = Object.entries(f.given).flatMap(([t, xs]) => xs.map(x => ({ t, x }))).filter(({ t, x }) => !targets.has(`${t}|${idOf(ir, t, x)}`));
  const less = (drop                          )        => Object.fromEntries(Object.entries(f.given).map(([t, xs]) => [t, xs.filter(x => !drop.some(d => d.x === x))]).filter(([, xs]) => (xs          ).length));
  const passes = (given       ) => f.steps.every(s => simulate({ ...sc, given }                   , [s])?.[0] === '');
  const tries = all.filter(d => passes(less([d])));
  if (!tries.length) return f;
  const again = (cs         ) => stand(cs.map(given => ({ given, steps: f.steps, rules: f.rules, from: f.from, meets: true })), [{ first: 0, pause: -1 }, { first: 1, pause: -1 }, f.schedule]).map(xs => { const r = judge(xs, numbersOf(ir)).found; return r?.kind === f.kind ? r : undefined; });
  const spare = again(tries.map(d => less([d]))).flatMap((r, i) => (r ? [tries[i]] : []));
  if (!spare.length) return f;
  const given = less(spare), r = passes(given) ? again([given])[0] : undefined;
  if (r) return { ...f, given, ...r };
  const one = less([spare[0]]), alone = again([one])[0];
  return alone ? { ...f, given: one, ...alone } : f;
}

const bad = (message        )        => { throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message }); };
const refuse = (message        )        => { throw new InputError({ code: 'explore.replay', source: 'explore', severity: 'error', message }); };
                                                                                                                       

export async function concurrency(report        , o                                                                      , { ir, hash, dir, simulate, hooks, url }     ) {
  if (o.save && existsSync(o.save)) bad(`--save ${o.save}: файл уже есть`);
  const { compileRace } = await import('./concurrency-go.js');
  const base = (c      )                  => { const t = ownerOf(ir, c.steps[0].command) ; return { id: 'race', section: 's', title: 'race', given: c.given, rules: c.rules, when: whenOf(c.steps[0], ir, t), then: { states: {}, created: [], events: [] } }                              ; };
  const stand        = (cases, schedules = []) => {
    const fixtures            = cases.map(c => { const sc = base(c), t = ownerOf(ir, c.steps[1].command) ; return { sc, raw: sc, also: { ...sc, when: whenOf(c.steps[1], ir, t) }                    }; });
    return compileRace(dir, fixtures, url)(cases.map((c, i)          => ({ fixture: i, steps: c.steps, schedules })));
  };
  if (o.replay) return again(report, o.replay, ir, hash, stand);
  const files = loadScenarioSet(report, [], ir), scenarios                    = [];
  for (const f of files) { const ids = resolveScenarioIds(ir, f); for (const s of f.scenarios) if (s.when && !ids.get(s.id)?.errors.length) scenarios.push(s                   ); }
  if (report.summary.errors) return;
  const known = new Set(allCommands(ir)), budget = Number(o.budget ?? '30');
  if (!Number.isInteger(budget) || budget < 1 || budget > 1000) bad(`--budget: нужно целое от 1 до 1000: ${o.budget}`);
  const pairs = o.pair?.length ? o.pair.map((p)       => { const cs = p.split(',').map(x => x.trim()); if (cs.length !== 2) bad(`--pair ${p}: две команды через запятую (Folder.Close,Doc.Publish)`); for (const c of cs) if (!known.has(c)) bad(`--pair: нет команды ${c}`); return { commands: cs                    , why: 'названа в --pair' }; }) : pairsOf(ir);
  const checked            = [], findings            = [], queue                              = [];
  for (const [i, p] of pairs.entries()) {
    const hook = p.commands.map(c => hooks.get(c)).find(Boolean), { cases, reason } = hook ? { cases: [], reason: `эффект impl/: ${hook.join(' → ')}` } : casesOf(ir, p, scenarios, simulate);
    const room = Math.max(0, budget - queue.length), taken = cases.slice(0, room);
    const idle = !!taken.length && !taken.some(c => c.meets), quiet = 'по очереди исходы команд те же: данных, на которых одна мешает другой, из сценариев не собрать';
    checked.push({ commands: p.commands, why: p.why, status: taken.length && !(idle && p.stale) ? 'clean' : 'unchecked', ...(reason ? { reason } : idle ? { reason: quiet } : taken.length < cases.length ? { reason: `предел --budget ${budget}: состояний проверено ${taken.length} из ${cases.length}` } : {}), cases: taken.length, schedules: 0, blocked: 0, retries: 0 });
    for (const c of taken) queue.push({ pair: i, c });
  }
  const seen = queue.length ? stand(queue.map(x => x.c)) : [];
  for (const [i, { pair, c }] of queue.entries()) {
    const r = judge(seen[i], numbersOf(ir)), at = checked[pair];
    at.schedules += r.schedules; at.blocked += r.blocked; at.retries += r.retries;
    if (r.late) { at.reason = `стенд не дождался: ${r.late}`; if (at.status === 'clean') at.status = 'unchecked'; }
    if (!r.found || at.status === 'found') continue;
    at.status = 'found';
    findings.push(smaller(ir, { commands: at.commands, given: c.given, steps: c.steps, ...(c.rules ? { rules: c.rules } : {}), from: c.from, ...r.found }, simulate, base(c), stand));
  }
  for (const f of findings) say(report, ir, f);
  if (o.save && findings.length) writeFileSync(o.save, JSON.stringify({ version: 5, model: hash, irVersion: ir.irVersion, ...findings[0], result: findings[0].kind, kind: 'concurrency' }, null, 2) + '\n', { flag: 'wx' });
  report.log(pairs.length ? 'Пары команд:' : 'Пар, где возможен конфликт, анализ не нашёл (analyze --transactions); свою пару можно назвать: --pair Агрегат.Команда,Агрегат.Команда');
  for (const c of checked) report.log(`  ${c.commands[0] === c.commands[1] ? `${c.commands[0]} дважды` : c.commands.join(' и ')} (${c.why}): ${{ found: 'НАХОДКА', clean: 'расхождений нет', unchecked: 'не проверена' }[c.status]}${c.schedules ? ` — расписаний ${c.schedules}, с ожиданием блокировки ${c.blocked}, с повтором транзакции ${c.retries}` : ''}${c.reason ? `; ${c.reason}` : ''}`);
  const tried = checked.reduce((n, c) => n + c.schedules, 0);
  report.log(`Расписаний: ${tried}; находок: ${findings.length}; не проверено пар: ${checked.filter(c => c.status === 'unchecked').length}`);
  return { schemaVersion: 1, model: hash, tried, conflicts: findings, pairs: checked };
}
function whenOf(s          , ir    , type        ) { return { command: s.command, args: s.args, actor: s.role, ...(s.as ? { as: s.as } : {}), at: s.at, ...(ir.aggregates[type].commands[s.command].factory ? {} : { on: s.on }) }; }

function say(report        , ir    , f         ) {
  const show = (v         ) => JSON.stringify(v) ?? 'отсутствует', name = (i        ) => `${ownerOf(ir, f.steps[i].command)}.${f.steps[i].command}`, x = f.schedule.first, y = 1 - x;
  const both = f.commands[0] === f.commands[1] ? `${f.commands[0]} дважды` : f.commands.join(' и '), message = `${both} одновременно: ${f.kind === 'failure' ? 'сбой, которого по очереди нет' : 'итог, которого по очереди не бывает'}`;
  report.add({ code: 'explore.finding', source: 'explore', severity: 'error', command: f.commands[0], message }, `✖ ${message}`);
  const list = Object.entries(f.given).flatMap(([t, xs]) => xs.map(d => `${t} ${idOf(ir, t, d)} (${d[ir.aggregates[t].stateField]})`));
  report.log([`  Дано: ${list.join(', ')} — из ${f.from}`, ...f.steps.map((s, i) => `  ${i + 1}. ${name(i)}${s.on ? ` над ${s.on}` : ''}, ${s.role}${s.as ? ` ${s.as}` : ''}${Object.keys(s.args).length ? `, ${show(s.args)}` : ''}`),
    `  Порядок: команда ${x + 1} ждёт перед своим запросом ${f.schedule.pause} (${f.before}); команда ${y + 1} идёт до конца или до блокировки; команда ${x + 1} продолжает`,
    `  Итог: 1 — ${f.outcome[0]}, 2 — ${f.outcome[1]}`, ...f.serial.map((s, i) => `  По очереди ${i ? '2, 1' : '1, 2'}: 1 — ${s[0]}, 2 — ${s[1]}`), `  Отличие: ${f.path}: ${show(f.expected)} → ${show(f.actual)}`].join('\n'));
}

async function again(report        , path        , ir    , hash        , stand       ) {
  let rp     ;
  try { rp = parseJsonExact(readFileSync(path, 'utf8')); } catch (e) { return refuse(`файл повтора ${path}: ${(e         ).message}`); }
  if (rp?.version !== 5 || rp.kind !== 'concurrency' || !Array.isArray(rp.steps) || rp.steps.length !== 2 || !rp.given || !Number.isInteger(rp.schedule?.pause)) return refuse('неверный файл повтора explore --concurrency');
  const lost = rp.steps.find((s          ) => !ownerOf(ir, s.command))?.command ?? Object.keys(rp.given).find(t => !ir.aggregates[t]);
  if (lost) return refuse(`в модели нет ${lost}`);
  // модель другая — например, исправленная: запросы сдвинулись, поэтому кроме сохранённого расписания — все
  const same = rp.model === hash, c       = { given: rp.given, steps: rp.steps, rules: rp.rules, from: rp.from, meets: true };
  const r = judge(stand([c], same ? [{ first: 0, pause: -1 }, { first: 1, pause: -1 }, rp.schedule] : [])[0], numbersOf(ir));
  if (r.found) say(report, ir, { commands: rp.commands, given: rp.given, steps: rp.steps, from: rp.from, ...r.found });
  else if (r.late || !r.schedules) report.add({ code: 'explore.execution', source: 'explore', severity: 'error', message: r.late ?? 'расписание не исполнено' }, `✖ повтор не состоялся: ${r.late ?? 'команда закончилась раньше паузы — расписание не исполнено'}`);
  else report.log(`Находка не повторилась${same ? '' : ` на изменённой модели: расписаний ${r.schedules}, с ожиданием блокировки ${r.blocked}, с повтором транзакции ${r.retries} — итог всегда как по очереди`}`);
  return { schemaVersion: 1, model: hash, tried: r.schedules, conflicts: r.found ? [{ commands: rp.commands, given: rp.given, steps: rp.steps, from: rp.from, ...r.found }] : [], replay: true, reproduced: !!r.found };
}
