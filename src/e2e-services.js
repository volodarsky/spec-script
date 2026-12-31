// specscript e2e --services services.yaml — обмен событиями между настоящими сервисами: процессы из их main, у каждого своя база, один
// брокер на прогон. Проверяются записи, число выполненных команд и отказы; путь каждого события виден по стадиям (services-trace.ts).
//   --list         сценарии и сверка контрактов, без запуска
//   --scenario id  только этот сценарий (можно несколько раз)
//   --report-dir   отчёт файлом services.json
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { parseJsonExact, wireOf } from './bigint.js';
import { fingerprint } from './generation.js';
import { InputError, reportFor } from './diagnostics.js';
import { EnvironmentError, GUARD, redact } from './e2e-plan.js';
import { addresses, freePort, goBuild, mainEnv, migrations, newRunId, Peer, ready,              } from './e2e-process.js';
import { eventRoutes, uncheckedText } from './event-routes.js';
import { upgrades, upgradesText } from './event-upgrade.js';
import { keyOf } from './rel.js';
import { columnOf, loadServicesFile, resolveValue, routeFor, schemaOf, ServicesError,                                                                                               } from './services-file.js';
import { HELPER, helperFile } from './services-go.js';
import { eventsOf, journalOf, pathName, rowsOf, settled, UNCLEAR, stageText, walk,                               } from './services-trace.js';

const report = reportFor('e2e', process.argv.includes('--json'));
const invalid = (message        )        => { throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message }); };
const progress = (s        ) => { process.stderr.write(s + '\n'); };
const sleep = (ms        ) => new Promise(r => setTimeout(r, ms));
const PARTITIONS = 3;

                                                                                                                                                            
                                                                                                                                         
                                                            
                                                                  
                                                                                                                                                                                                
                                                                                     

// Запущенные сервисы одного прогона
class Stand {
           file              ;
           helper      ;
                   id        ;
                   admin        ;
                   brokers        ;
                   bins                      ;
                   peers = new Map              ();
           bases = new Map                ();
          ran = new Set        ();
  crashed = new Set        ();   // убиты посреди сообщения: после запуска оно придёт снова
  x           = { logs: {}, messages: [], epochs: {} };
  constructor(file              , helper      , id        , admin        , brokers        , bins                      ) { this.file = file; this.helper = helper; this.id = id; this.admin = admin; this.brokers = brokers; this.bins = bins; }
  spec(name        ) { return this.file.services.find(s => s.name === name) ; }
  project(name        ) { return this.x.epochs[name].at(-1) .project; }
  off() { return new Set(this.file.services.map(s => s.name).filter(n => !this.peers.has(n))); }
          db(name        ) { return `${this.id}_${name}`; }
          versions(s             ) { return s.next ? [s.now, s.next] : [s.now]; }

  /** Чистое окружение сценария: базы, темы и группы заново, все сервисы — прежних версий. */
  async reset() {
    await this.halt();
    const all = this.file.services.flatMap(s => this.versions(s)), used = all.flatMap(p => [...p.messages.map(m => m.topic), ...p.consumers.flatMap(c => [c.topic, ...(c.errors ? [c.errors] : [])])]);
    await this.helper.ask({ Op: 'reset', Partitions: PARTITIONS, Topics: [...new Set(used)], Groups: [...new Set(all.flatMap(p => p.consumers.map(c => c.group)))],
      DBs: this.file.services.map(s => ({ Key: s.name, Name: addresses(this.db(s.name), this.admin).name, Schema: s.now.profile.storage?.schema ?? '', Migrations: migrations(s.now.migrations), SQL: schemaOf(s.now), Seed: s.seed ? readFileSync(s.seed, 'utf8') : '' })) }, 100_000);
    this.x = { logs: Object.fromEntries(this.file.services.map(s => [s.name, []])), messages: [], epochs: Object.fromEntries(this.file.services.map(s => [s.name, [{ from: 0, project: s.now, version: 'now'          }]])) };
    this.ran = new Set(); this.crashed = new Set();
    // записи seed — до прогона
    await this.observe();
    for (const s of this.file.services) this.x.epochs[s.name][0].from = (this.x.logs[s.name].at(-1)?.n ?? 0) + 1;
    await Promise.all(this.file.services.map(s => this.start(s.name)));
  }
  async start(name        ) {
    const p = this.project(name), env = mainEnv(p.profile, p.ir), url = addresses(this.db(name), this.admin).own;
    // порт мог занять другой процесс между выбором и запуском: тогда — другой порт
    for (let attempt = 1; ; attempt++) {
      const addr = `127.0.0.1:${await freePort()}`, peer = new Peer(name, '/bin/sh', ['-c', GUARD, this.bins.get(p) ], p.go, { ...process.env, ...env(url, addr, this.brokers), ...this.spec(name).env });
      this.peers.set(name, peer); this.ran.add(name);
      try { await ready(peer, `http://${addr}`); this.bases.set(name, `http://${addr}`); return; } catch (e) {
        await this.stop(name);
        if (attempt < 3 && /address already in use/.test((e         ).message)) continue;
        throw e;
      }
    }
  }
  /** Штатно: сервис выходит из группы сам. Убитого участника брокер ждал бы ещё 45 секунд. */
  async stop(name        )                   { const p = this.peers.get(name); this.peers.delete(name); return p ? p.stop(12_000) : false; }
  async halt()                    { const names = [...this.peers.keys()], forced = await Promise.all(names.map(n => this.stop(n))); return names.filter((_, i) => forced[i]).map(n => `${n} не остановился сам`); }
  async observe() {
    const got = await this.helper.ask({ Op: 'observe' });
    this.x.logs = got.logs                    ; this.x.messages.push(...got.messages                        );
    for (const [name, p] of this.peers) if (p.exited) throw new EnvironmentError(`${name}: процесс завершился${p.log()}`);
  }
  async until(done                                  )                   {
    for (const end = Date.now() + this.file.timeoutMs; ;) {
      await this.observe();
      if (await done()) return true;
      if (Date.now() > end) return false;
      await sleep(50);
    }
  }
  groups(name        ) { const cs = this.project(name).consumers; return new Map(cs.map(c => [c.group, cs.filter(x => x.group === c.group)])); }
  async offsets(name        ) { const out                        = {}; for (const [g, cs] of this.groups(name)) out[g] = (await this.helper.ask({ Op: 'offsets', Group: g, Topics: cs.map(c => c.topic) })).offsets         ; return out; }
  async rewind(name        ) { for (const [g, cs] of this.groups(name)) await this.helper.ask({ Op: 'rewind', Group: g, Topics: cs.map(c => c.topic) }); }
  /** Приём дочитал свои темы, а прогон увидел всё, что он отложил; иначе — чего не хватает. */
  async caught(name        )                              {
    let left           = [];
    const done = await this.until(async () => {
      left = Object.values(await this.offsets(name)).flat().filter(o => o.committed < o.end).map(o => `${o.topic}, раздел ${o.partition} — ${o.committed} из ${o.end}`);
      if (left.length) return false;
      for (const [g, cs] of this.groups(name)) {
        const topics = [...new Set(cs.flatMap(c => c.errors ?? []))];
        if (topics.length) for (const o of (await this.helper.ask({ Op: 'offsets', Group: g, Topics: topics })).offsets         ) if (this.x.messages.filter(m => m.topic === o.topic && m.partition === o.partition).length < o.end) left.push(`${o.topic}, раздел ${o.partition}`);
      }
      return !left.length;
    });
    return done ? undefined : `${name}: темы не прочитаны за ${this.file.timeoutMs / 1000} с: ${left.join('; ')}`;
  }
  /** Запуск и смерть процесса между записью команды в базу и закреплением места в теме. */
  async crash(name        )                                                                             {
    const before = this.x.logs[name].at(-1)?.n ?? 0;
    try {
      await this.helper.ask({ Op: 'hold', Key: name });
      await this.start(name);
      const peer = this.peers.get(name) ;
      if (!await this.until(async () => Number((await this.helper.ask({ Op: 'waiting', Key: name })).waiting) > 0)) { await this.stop(name); return { problem: `${name}: за ${this.file.timeoutMs / 1000} с ни одна команда по сообщению не выполнена — прерывать нечего` }; }
      await peer.freeze();
      await this.helper.ask({ Op: 'release', Key: name });
      await peer.kill(); this.peers.delete(name); this.crashed.add(name);
    } finally { await this.helper.ask({ Op: 'unhold', Key: name }); }
    for (const g of this.groups(name).keys()) await this.helper.ask({ Op: 'forget', Group: g });
    await this.observe();
    const offsets = Object.values(await this.offsets(name)).flat(), saw           = [];
    for (const m of this.x.messages) for (const c of this.project(name).consumers) if (c.topic === m.topic) {
      const row = rowsOf(this.x, name, c.name, m).find(r => r.n > before && r.row.outcome === 'ok'), at = offsets.find(o => o.topic === m.topic && o.partition === m.partition);
      saw.push(`${m.topic}/${m.partition}/${m.offset}: ${row ? `запись ${row.n}` : 'записи нет'}, закреплено ${at ? at.committed : 'неизвестно'}`);
      if (row && at && at.committed <= m.offset) return { crash: { topic: m.topic, partition: m.partition, offset: m.offset, journal: String(row.row.id), committed: at.committed } };
    }
    return { problem: `${name}: остановлен, но записанной команды с незакреплённым местом нет (${saw.join('; ') || 'сообщений для него в темах нет'}; строк журнала после запуска: ${this.x.logs[name].filter(r => r.n > before).length})` };
  }
  async upgrade(name        ) {
    const on = this.peers.has(name), next = this.spec(name).next ;
    await this.stop(name); await this.observe();
    await this.helper.ask({ Op: 'migrate', DBs: [{ Key: name, Migrations: migrations(next.migrations) }] }, 100_000);
    this.x.epochs[name].push({ from: (this.x.logs[name].at(-1)?.n ?? 0) + 1, project: next, version: 'next' });
    if (on) await this.start(name);
  }
  async diagnostics() {
    const offsets                          = {};
    for (const s of this.file.services) if (this.project(s.name).consumers.length) try { offsets[s.name] = await this.offsets(s.name); } catch (e) { offsets[s.name] = redact((e         ).message); }
    return { logs: Object.fromEntries([...this.peers].map(([n, p]) => [n, p.log().trim()])), offsets };
  }
}

const whole = (v         ) => /^-?\d+$/.test(String(v));
const same = (want         , got         , moment         , int         ) => want === null || got === null || got === undefined ? (want ?? null) === (got ?? null)
  : moment ? new Date(String(want)).getTime() === new Date(String(got)).getTime() : int && whole(want) && whole(got) ? BigInt(String(want)) === BigInt(String(got)) : typeof want === 'object' ? isDeepStrictEqual(want, got) : String(want) === String(got);
/** Запись — как её оставила последняя транзакция. */
function recordProblems(stand       , r             , ids                     )           {
  const p = stand.project(r.service), t = p.tables.find(x => x.role === 'root' && x.aggregate === r.aggregate) , id = String(resolveValue(r.id, ids)), what = `${r.service}: ${r.aggregate} ${id}`;
  const last = stand.x.logs[r.service].findLast(e => e.table === t.name && String(e.row[keyOf(t).column]) === id);
  if (!last || last.op === 'DELETE') return [`${what}: записи нет`];
  return Object.entries(r.fields).flatMap(([f, v]) => {
    const c = columnOf(p, r.aggregate, f), want = resolveValue(v, ids);
    if (typeof c === 'string') return [`${what}: ${c}`];
    const raw = last.row[c.column], got = c.flag && typeof raw === 'boolean' ? c.flag[raw ? 0 : 1] : raw;
    return same(want, got, c.moment, p.ir.aggregates[r.aggregate].fields[f].type === 'int') ? [] : [`${what}: ${f} — ожидалось ${String(want)}, стало ${String(got ?? null)}`];
  });
}

async function call(stand       , s                         , ids                     )                                                                             {
  const p = stand.project(s.service), route = routeFor(p, s.aggregate, s.command), path = p.prefix + route.path.replace('{id}', encodeURIComponent(String(resolveValue(s.on, ids)))), name = `${s.service}: ${s.aggregate}.${s.command}`;
  await stand.observe();
  const before = stand.x.logs[s.service].at(-1)?.n ?? 0;
  // целое с @bigint по HTTP — строкой; ввод, который должен быть отвергнут, уходит как записан
  const args = resolveValue(s.args, ids), sent = s.error === 'InvalidInput' ? args : wireOf(p.ir.aggregates[s.aggregate].commands[s.command].params       , args, p.ir.types       );
  let r          , body     ;
  try {
    r = await fetch(stand.bases.get(s.service)  + path, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Actor': s.actor.role, 'X-Actor-Id': s.actor.id }, body: JSON.stringify(sent), signal: AbortSignal.timeout(stand.file.timeoutMs) });
    const text = await r.text();
    try { body = parseJsonExact(text); } catch { body = undefined; }
  } catch (e) { throw new EnvironmentError(`${name}: ${(e       ).cause?.code ?? (e         ).message}`); }
  const code = r.ok ? undefined : String(body?.error ?? r.status);
  if (code !== s.error) return { http: r.status, problem: `${name}: ожидалось ${s.error === undefined ? 'выполнение' : `отказ ${s.error}`}, ответ — ${code === undefined ? 'выполнена' : `отказ ${code}`}` };
  if (s.as && body?.id === undefined) return { http: r.status, problem: `${name}: в ответе нет id, а сценарий берёт его как ${s.as}` };
  if (s.as) ids.set(s.as, String(body.id));
  if (code !== undefined) return { http: r.status };
  await stand.observe();
  // других запросов у сервиса нет: его адрес знает только прогон. Таймеры и приём пишут журнал от имени системы
  const rows = journalOf(stand.x.logs[s.service]).filter(e => e.n > before && e.row.aggregate === s.aggregate && e.row.command === s.command && e.row.actor_role === s.actor.role && String(e.row.actor_id) === s.actor.id && e.row.outcome === 'ok');
  if (rows.length !== 1) return { http: r.status, problem: `${name}: запрос выполнен, а записей журнала о нём ${rows.length}: транзакцию запроса определить нельзя` };
  return { http: r.status, tx: rows[0].tx, journal: String(rows[0].row.id) };
}

/** Решение человека по отложенному сообщению: оно возвращается в исходную тему. */
async function resolve(stand       , s                            , ids                     , events                   )                                                                                   {
  const c = stand.project(s.service).consumers.find(x => x.name === s.consumer) , of = s.of === undefined ? undefined : String(resolveValue(s.of, ids)), what = `${s.service}.${s.consumer}`;
  const late = await stand.caught(s.service);
  if (late) return { problem: late };
  const mine = walk(events()).filter(w => w.delivery?.service === s.service && w.delivery.consumer === s.consumer && (of === undefined || w.event.aggregateId === of) && (s.event === undefined || w.event.event === s.event));
  const open = mine.filter(w => w.delivery .stage === 'refused' && w.delivery .error === UNCLEAR);
  if (open.length !== 1) return { problem: open.length ? `${what}: отложенных сообщений ${open.length} — уточните of или event: ${open.map(w => `${w.event.event} (of: ${w.event.aggregateId}, номер ${w.event.outbox})`).join(', ')}`
    : `${what}: сообщения с отказом ${UNCLEAR} нет${mine.length ? `; ${mine.map(w => `${w.event.event} — ${stageText(w)}`).join('; ')}` : ''}` };
  const { event, delivery } = open[0], source = stand.project(event.service).source, copies = stand.x.messages.filter(m => m.topic === event.topic && m.id === event.outbox && m.source === source).map(m => `${m.topic}/${m.partition}/${m.offset}`);
  const parked = () => stand.x.messages.filter(m => m.topic === c.errors && m.from !== undefined && copies.includes(m.from)), last = parked().at(-1) , count = parked().length;
  let decision         = s.repeat;
  if (s.entry !== undefined) {
    const rows = journalOf(stand.x.logs[s.service]).filter(r => r.row.outcome === 'ok' && typeof r.row.request_key === 'string'), row = rows.find(r => r.row.request_key === s.entry);
    if (!row) return { problem: `${what}: в журнале нет выполненной команды под ключом ${s.entry}; есть ${rows.map(r => r.row.request_key).filter(k => k.startsWith(`kafka:${s.consumer}:`)).slice(0, 5).join(', ') || 'ни одного прежнего ключа'}` };
    decision = `yes:${row.row.id}`;
  }
  const to = await stand.helper.ask({ Op: 'resend', Topic: last.topic, Partition: last.partition, Offset: last.offset, Decision: decision })                    ;
  copies.push(`${to.topic}/${to.partition}/${to.offset}`);
  const stuck = await stand.caught(s.service);
  if (stuck) return { problem: stuck };
  // решение не принято или после него команда отказала, хотя прежняя версия её уже выполнила
  const error = parked().length > count ? parked().at(-1) .error : undefined;
  if (error && (error === UNCLEAR || error === 'InvalidInput' || delivery .runs)) return { problem: `${what}: после решения ${decision} сообщение отложено снова — ${error}` };
  return { resolved: { from: { topic: last.topic, partition: last.partition, offset: last.offset }, to: { topic: to.topic, partition: to.partition, offset: to.offset }, decision } };
}

async function play(stand       , x          )                  {
  const began = performance.now(), problems           = [], notes           = [], steps               = [], ids = new Map                (), roots                                    = [];
  await stand.reset();
  // один обход на все запросы: событие с двумя причинами не считается дважды
  const events = () => { const seen = new Set        (); return roots.flatMap(r => eventsOf(stand.x, r.service, r.tx, seen)); };
  const settle = async () => {
    if (await stand.until(() => settled(events(), stand.off()))) return;
    const off = stand.off();
    for (const w of walk(events())) if (w.delivery ? w.delivery.stage === 'broker' && !off.has(w.delivery.service) : w.event.stage === 'outbox' && !off.has(w.event.service))
      problems.push(`${pathName(w)} — за ${stand.file.timeoutMs / 1000} с не дошло; последняя подтверждённая стадия: ${stageText(w)}`);
  };
  for (const s of x.steps) {
    const at = performance.now(), had = problems.length, result             = { kind: s.kind, service: s.service, ...(s.kind === 'call' ? { command: `${s.aggregate}.${s.command}` } : {}), status: 'passed', durationMs: 0 };
    if (s.kind === 'call') {
      const r = await call(stand, s, ids);
      result.http = r.http;
      if (r.journal) result.journal = r.journal;
      if (r.problem) problems.push(r.problem);
      if (r.tx) roots.push({ service: s.service, tx: r.tx });
    } else if (s.kind === 'stop') { if (await stand.stop(s.service)) notes.push(`${s.service} не остановился сам`); }
    else if (s.kind === 'start') {
      await stand.start(s.service);
      if (stand.crashed.delete(s.service)) { const late = await stand.caught(s.service); if (late) problems.push(late); }
    } else if (s.kind === 'crash') { const r = await stand.crash(s.service); if ('problem' in r) problems.push(r.problem); else result.crash = r.crash; }
    else if (s.kind === 'resolve') { const r = await resolve(stand, s, ids, events); if ('problem' in r) problems.push(r.problem); else result.resolved = r.resolved; }
    else if (s.kind === 'upgrade') await stand.upgrade(s.service);
    else {
      await stand.stop(s.service); await stand.rewind(s.service); await stand.start(s.service);
      const late = await stand.caught(s.service);
      if (late) problems.push(late);
    }
    if (problems.length === had) await settle();
    result.status = problems.length > had ? 'failed' : 'passed'; result.durationMs = Math.round(performance.now() - at);
    steps.push(result);
    if (problems.length) break;   // дальше состояние уже не то, о котором сценарий
  }
  const found = events(), all = walk(found);
  if (!problems.length) {
    for (const w of all) {
      if (w.delivery ? w.delivery.stage === 'broker' : w.event.stage === 'outbox') problems.push(`${pathName(w)} — не дошло; последняя подтверждённая стадия: ${stageText(w)}`);
      if (w.delivery && w.delivery.runs > 1) problems.push(`${pathName(w)} — команда выполнена ${w.delivery.runs} раза по одному сообщению`);
    }
    const done = all.flatMap(w => w.delivery ?? []), named = (c                                                         ) => done.filter(d => d.service === c.service && d.command === `${c.aggregate}.${c.command}`);
    for (const c of x.effects) { const n = named(c).reduce((a, d) => a + d.runs, 0); if (n !== c.count) problems.push(`${c.service}: ${c.aggregate}.${c.command} — ожидалось выполнений ${c.count}, было ${n}`); }
    for (const c of x.refused) { const n = named(c).filter(d => d.stage === 'refused' && d.error === c.error).length; if (n !== c.count) problems.push(`${c.service}: ${c.aggregate}.${c.command} — ожидалось отказов ${c.error}: ${c.count}, было ${n}`); }
    for (const c of x.repeated) { const n = named(c).filter(d => d.repeat).length; if (n !== c.count) problems.push(`${c.service}: ${c.aggregate}.${c.command} — ожидалось признанных повторов ${c.count}, было ${n}`); }
    for (const w of all) if (w.delivery?.stage === 'refused' && !x.refused.some(c => c.service === w.delivery .service && `${c.aggregate}.${c.command}` === w.delivery .command && c.error === w.delivery .error)) problems.push(`${pathName(w)} — отказ ${w.delivery.error}, а в then.refused его нет`);
    for (const r of x.records) problems.push(...recordProblems(stand, r, ids));
  }
  for (const w of all) {
    if (w.delivery?.forecast === 'mismatch' && w.delivery.stage === 'done') notes.push(`${pathName(w)}: по контрактам не сходится, а сообщение принято`);
    if (w.delivery?.forecast === 'ok' && w.delivery.error === 'InvalidInput') notes.push(`${pathName(w)}: по контрактам сходится, а получатель сообщение не разобрал`);
    if (w.event.copies > 1 && !w.delivery) notes.push(`${pathName(w)}: сообщений ${w.event.copies} — отправитель повторил отправку`);
  }
  return { id: x.id, title: x.title, status: problems.length ? 'failed' : 'passed', problems: problems.map(redact), notes, steps, events: found, durationMs: Math.round(performance.now() - began), ...(problems.length ? { diagnostics: await stand.diagnostics() } : {}) };
}

const git = (dir        , ...a          ) => { try { return execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return undefined; } };
const versionOf = (p         ) => { const revision = git(p.dir, 'rev-parse', 'HEAD'); return { source: p.source, model: fingerprint(p.ir, p.profile       ), ...(revision ? { revision, dirty: git(p.dir, 'status', '--porcelain', '--', '.') !== '' } : {}) }; };

async function main() {
  let opt;
  try { ({ values: opt } = parseArgs({ args: process.argv.slice(2), options: { services: { type: 'string' }, scenario: { type: 'string', multiple: true }, list: { type: 'boolean' }, json: { type: 'boolean' }, 'report-dir': { type: 'string' } } })); }
  catch (e) { return invalid(`--services: ${(e         ).message}`); }
  if (!opt.services) return invalid('--services: нужен файл с сервисами и сценариями');
  if (opt.list && opt['report-dir']) invalid('--list не запускает прогон: с --report-dir не сочетается');
  let file              ;
  try { file = loadServicesFile(opt.services); } catch (e) {
    if (!(e instanceof ServicesError)) throw e;
    throw new InputError({ code: 'e2e.services', source: 'e2e', severity: 'error', message: e.message, location: { file: opt.services } });
  }
  for (const id of opt.scenario ?? []) if (!file.scenarios.some(x => x.id === id)) invalid(`нет сценария ${id}`);
  const selected = opt.scenario ? file.scenarios.filter(x => opt.scenario .includes(x.id)) : file.scenarios;

  // контракты — до запуска: несовместимые сервисы запускать незачем
  const routes = eventRoutes(file.services.map(s => s.now.contract)), changes = file.services.some(s => s.next) ? upgrades(file.services.map(s => (s.next ?? s.now).contract), file.services.map(s => s.now.contract)) : [];
  const links = routes.routes.map(r => ({ from: r.from.service, event: r.from.event, to: r.to.service, command: r.to.command, topic: r.topic, status: r.status, problems: r.problems }));
  const head = { schemaVersion: 1, services: file.services.map(s => ({ name: s.name, contract: s.now.contract.service, now: versionOf(s.now), ...(s.next ? { next: versionOf(s.next) } : {}) })), routes: links, upgrades: changes };
  for (const u of routes.unchecked) report.add({ code: 'routes.unchecked', source: 'model', severity: 'error', message: uncheckedText(u) }, `✖ ${uncheckedText(u)}`);
  for (const r of links) if (r.status === 'mismatch') { const message = `${r.from}: ${r.event} → ${r.to}: ${r.command} — ${r.problems.join('; ')}`; report.add({ code: 'routes.mismatch', source: 'model', severity: 'error', message }, `✖ ${message}`); }
  report.log(`Сервисов: ${file.services.length}, связей по контрактам: ${links.filter(r => r.status !== 'skipped').length}`);
  if (changes.length) for (const line of upgradesText(changes)) report.log(line);
  if (opt.list) { for (const x of selected) report.log(`  ${x.id} — ${x.title}`); return { ...head, scenarios: selected.map(x => ({ id: x.id, title: x.title, steps: x.steps.length })) }; }
  if (report.summary.errors) return head;

  const id = newRunId(), started = new Date(), began = performance.now(), dir = mkdtempSync(join(tmpdir(), 'specscript-services-')), broker = `spec-e2e-kafka-${id.replaceAll('_', '-')}`;
  const removeBroker = () => { try { execFileSync('docker', ['rm', '-f', broker], { stdio: 'ignore' }); } catch { /* контейнера нет */ } };
  let helper                  , stand                   , closing                              , interrupted = false, container = false;
  // в обратном порядке: сервисы, базы и брокер (их убирает помощник), временный каталог
  const close = () => closing ??= (async ()                   => {
    const bad = await stand?.halt() ?? [];
    if (helper && !helper.exited) { try { await helper.ask({ Op: 'stop' }, 60_000); } catch (e) { bad.push((e         ).message); } await helper.stop(); }
    else if (container) { removeBroker(); if (helper) bad.push(`помощник завершился раньше: базы ${addresses(id, 'postgres://x/x').name}_… могли остаться`); }
    rmSync(dir, { recursive: true, force: true });
    return bad.length ? { status: 'failed', reason: bad.join('; ') } : { status: 'done' };
  })();
  const stop = () => { if (interrupted) return; interrupted = true; progress('Прерван: останавливаю сервисы, удаляю базы и брокер'); void close(); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  const results           = [];
  let fatal                    ;
  try {
    const { admin } = addresses(id), all = file.services.flatMap(s => s.next ? [s.now, s.next] : [s.now]), bins = new Map(all.map((p, i) => [p, join(dir, `service-${i}`)]));
    progress(`Сборка: программ ${all.length + 1}; брокер прогона`);
    const source = join(dir, 'helper.go'), overlay = join(dir, 'overlay.json'), first = file.services[0].now;
    writeFileSync(source, helperFile());
    writeFileSync(overlay, JSON.stringify({ Replace: { [join(first.go, 'cmd', HELPER, 'main.go')]: source } }));
    const port = await freePort();
    container = true;
    const kafka = () => { try { return execFileSync(join(process.env.SPEC_TOOLS , 'scripts/kafka.sh'), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, SPEC_KAFKA_NAME: broker, SPEC_KAFKA_PORT: String(port) } }).trim(); }
      catch (e) { throw new EnvironmentError(`брокер прогона не запущен: нужен Docker (${String((e       ).stderr ?? (e         ).message).trim()})`); } };
    await Promise.all([goBuild(['build', '-overlay', overlay, '-o', join(dir, 'helper'), `./cmd/${HELPER}`], first.go), ...all.map(p => goBuild(['build', '-o', bins.get(p) , p.main], p.go))]);
    if (interrupted) throw new EnvironmentError('прогон прерван');
    const brokers = kafka();
    helper = new Peer('помощник', join(dir, 'helper'), [], dir, { ...process.env, SPEC_E2E_ADMIN: admin, SPEC_E2E_BROKER: broker, SPEC_E2E_DIR: dir });
    await helper.ask({ Op: 'broker', Brokers: brokers });
    stand = new Stand(file, helper, id, admin, brokers, bins);
    for (const x of selected) {
      const skip = interrupted ? 'прогон прерван' : fatal && `прогон остановлен: ${fatal.split('\n')[0]}`;
      const blank = { id: x.id, title: x.title, notes: [], steps: [], events: [], durationMs: 0 };
      if (skip) { results.push({ ...blank, status: 'skipped', problems: [skip] }); continue; }
      try { results.push(await play(stand, x)); } catch (e) {
        const reason = redact((e         ).message);
        results.push({ ...blank, status: interrupted ? 'skipped' : 'error', problems: [interrupted ? 'прогон прерван' : reason] });
        if (!interrupted) fatal = reason;
      }
      show(results.at(-1) );
    }
  } catch (e) { if (!interrupted) fatal = redact((e         ).message); }
  const cleanup = await close();
  process.off('SIGINT', stop); process.off('SIGTERM', stop);
  const environment = (message        ) => report.add({ code: 'e2e.environment', source: 'e2e', severity: 'error', message }, `✖ ${message}`);
  if (fatal) environment(fatal);
  if (interrupted) environment('прогон прерван');
  if (cleanup.status === 'failed') environment(`не убрано за прогоном: ${cleanup.reason}`);
  for (const r of results) if (r.status === 'failed') report.add({ code: 'e2e.failed', source: 'e2e', severity: 'error', message: r.problems.join('; '), scenario: r.id });
  const count = (s                  ) => results.filter(r => r.status === s).length;
  report.log(`Сценариев: ${selected.length}, прошло ${count('passed')}, не прошло ${count('failed')}${count('error') ? `, сбой ${count('error')}` : ''}${count('skipped') ? `, не запускалось ${count('skipped')}` : ''}`);
  const result = { ...head, run: { id, file: basename(file.path), startedAt: started.toISOString(), durationMs: Math.round(performance.now() - began), interrupted, cleanup, timeoutMs: file.timeoutMs }, scenarios: results };
  if (opt['report-dir']) {
    mkdirSync(opt['report-dir'], { recursive: true });
    const to = join(opt['report-dir'], 'services.json');
    writeFileSync(to, JSON.stringify(result, null, 2) + '\n'); report.log(`Отчёт: ${relative('.', to) || to}`);
  }
  return result;
}
function show(r        ) {
  report.log(`${r.status === 'passed' ? '✔' : '✖'} ${r.id} — ${r.title} (${(r.durationMs / 1000).toFixed(1)} с)`);
  const list = walk(r.events);
  for (const w of list) if (w.delivery || !w.event.deliveries.length) report.log(`    ${pathName(w)} — ${stageText(w)}${w.delivery?.version === 'next' || w.event.version === 'next' ? ` (новые версии: ${[...new Set([w.event.version === 'next' && w.event.service, w.delivery?.version === 'next' && w.delivery.service].filter(Boolean))].join(', ')})` : ''}`);
  for (const p of r.problems) report.log(`    ✖ ${p}`);
  for (const n of r.notes) report.log(`    ⚠ ${n}`);
  // целиком журналы — в отчёте; на экране — только ошибки
  if (r.diagnostics) for (const [n, text] of Object.entries(r.diagnostics.logs)) { const bad = text.split('\n').filter(l => /"level":"ERROR"|^panic/.test(l)); if (bad.length) report.log(`    журнал ${n}: ${bad.at(-1)}`); }
}
let result         ;
try { result = await main(); } catch (e) { report.error(e, 'e2e', 'e2e.environment'); }
report.finish(result === undefined ? {} : { result });
