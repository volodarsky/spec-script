// Замер команды в сценарии (explain --scenario): node explain-cost-run.ts out/model.ir.json '{"command":…}' → JSON в stdout.
// Временная база, тесты проекта с измерителем (measure-ops.ts); файлы проекта не меняются. Что из этого следует — explain-cost.ts.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { testDatabase, type Cleanup } from './e2e-env.ts';
import { splitRequest, type CommandCost, type CostOptions } from './explain-cost.ts';
import { fingerprint, markProblem, profileHash, scenariosHash, testsProblem } from './generation.ts';
import { httpEnabled, httpRoutes } from './http.ts';
import { loadIR, type IR } from './lib.ts';
import { buildOps, countOps, queryPlaces, timeOps, type Cost } from './measure-ops.ts';
import { placeReader } from './query-places.ts';
import { buildRel, goPath, loadProfile } from './rel.ts';
import { testName } from './scenario-names.ts';

type Task = CostOptions & { command: string; index: number };
class Refused extends Error {}
const fail = (message: string): never => { throw new Refused(message); };
const quantile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * p) - 1)];
const git = (...a: string[]) => { const r = spawnSync('git', a, { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : undefined; };

async function measure(ir: IR, o: Task): Promise<CommandCost> {
  const profile = loadProfile(), [aggregate, name] = o.command.split('.');
  if (profile.storage?.kind !== 'postgres') fail('замер — на Postgres: в profile.yaml storage.kind не postgres');
  const route = httpEnabled(profile) ? httpRoutes(ir).commands.find(r => r.agg === aggregate && r.cmd === name) : undefined;
  if (!route) fail('замер — запросом HTTP, а у команды нет маршрута (api.kind: http; команды System и @internalCommand снаружи не вызываются)');
  const stale = markProblem(ir) ?? testsProblem(scenariosHash());
  if (stale) fail(`${stale}; выполните specscript gen`);
  const work = mkdtempSync(join(tmpdir(), 'specscript-cost-')), only = `^${testName(o.scenario)}$`, go = resolve(goPath());   // пути -overlay — полные
  const at = new RegExp(`^POST .*${route!.path.split('/').map(s => (/^\{.*\}$/.test(s) ? '[^/]+' : s.replace(/[.*+?^$()|[\]\\]/g, '\\$&'))).join('/')}$`);
  let close: (() => Promise<Cleanup>) | undefined;
  const stop = () => { void close?.().finally(() => { rmSync(work, { recursive: true, force: true }); process.exit(130); }); };
  process.once('SIGINT', stop).once('SIGTERM', stop);
  try {
    const url = await testDatabase(`cost_${process.pid}`, c => { close = c; }), bin = await buildOps(go, work, { places: true });
    const counted = (await countOps(bin, go, work, url, only)).filter(c => at.test(c.op)), cost: Cost | undefined = counted[o.index];
    if (!cost) fail(`в прогоне ${o.scenario} нет запроса ${route!.path}: команду вызывает не клиент HTTP`);
    if (cost.queries.length !== cost.sql.total) throw new Error(`запросов ${cost.sql.total}, текстов ${cost.queries.length}`);
    const traced = (await queryPlaces(bin, go, work, url, only)).get(cost.key) ?? [], placeOf = placeReader(ir, goPath());
    // места — из другого прохода: не те же запросы в том же порядке — мест нет, а не чужие
    const places = traced.length === cost.queries.length && traced.every((t, i) => t.sql === cost.queries[i]) ? traced.map(placeOf) : undefined;
    const us = (await timeOps(bin, go, work, url, o.rounds, new Map(), only)).get(cost.key) ?? [];
    const tables = new Map(buildRel(ir, profile).tables.map(t => [t.name, t.aggregate])), commit = git('rev-parse', 'HEAD');
    return { format: 1, scenario: o.scenario, ...(o.step === undefined ? {} : { step: o.step }), request: cost.op, code: cost.code, ...splitRequest(cost.queries, tables, places),
      rows: cost.rows, memory: { objects: cost.objects, bytes: cost.bytes }, response: { bytes: cost.answer }, time: { samples: us.length, medianUs: quantile(us, 0.5), ...(us.length >= 20 ? { p95Us: quantile(us, 0.95) } : {}) },
      run: { specscript: JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version, ...(commit ? { commit, dirty: !!git('status', '--porcelain', '--', '.') } : {}), storage: 'postgres', database: 'temporary', trace: false, machine: cpus()[0].model, profile: profileHash(profile as any), model: fingerprint(ir, profile as any), ...(cost.postgres ? { postgres: cost.postgres } : {}), go: spawnSync('go', ['env', 'GOVERSION'], { encoding: 'utf8' }).stdout.trim() } };
  } finally {
    process.off('SIGINT', stop).off('SIGTERM', stop);
    const left = await close?.();
    rmSync(work, { recursive: true, force: true });
    if (left?.status === 'failed') console.error(left.reason);
  }
}

const answer = (x: unknown) => new Promise<void>(ok => process.stdout.write(JSON.stringify(x), () => ok()));
try { await answer({ cost: await measure(loadIR(process.argv[2]), JSON.parse(process.argv[3])) }); }
catch (e) { await answer(e instanceof Refused ? { refused: e.message } : { error: (e as Error).message }); process.exitCode = 1; }
