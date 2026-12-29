// Окружение сетевого прогона: своя база, процессы стенда и сервера, сроки ожидания, журналы и уборка.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { askControl, controlled, type Controlled } from './e2e-control.ts';
import { DATABASE, databaseFile, SERVER, writeSources } from './e2e-go.ts';
import { EnvironmentError, GUARD, type E2EScenario } from './e2e-plan.ts';
import { addresses, freePort, goBuild, migrations, Peer, ready, type Cleanup } from './e2e-process.ts';
import type { Dict } from './lib.ts';
import { goPath } from './rel.ts';

export { newRunId, type Cleanup } from './e2e-process.ts';

// Дверь к брокеру: сервис знает только её адрес. Закрыта — соединения нет, как при недоступном брокере; общий брокер при этом работает.
export class Gate {
  private server: Server | undefined;
  private readonly sockets = new Set<Socket>();
  addr = '';
  private readonly target: { host: string; port: number };
  constructor(brokers: string) {
    const m = /^(.+):(\d+)$/.exec(brokers.split(',')[0].trim());
    if (!m) throw new EnvironmentError('SPEC_KAFKA_BROKERS — не адрес вида узел:порт');
    this.target = { host: m[1], port: Number(m[2]) };
  }
  async reserve() { this.addr = `127.0.0.1:${await freePort()}`; }
  async open() {
    if (this.server) return;
    const s = createServer(c => {
      const up = connect(this.target);
      for (const x of [c, up]) { this.sockets.add(x); x.on('error', () => { c.destroy(); up.destroy(); }); x.on('close', () => this.sockets.delete(x)); }
      c.pipe(up).pipe(c);
    });
    await new Promise<void>((ok, no) => { s.once('error', e => no(new EnvironmentError(`адрес брокера: ${e.message}`))); s.listen(Number(this.addr.split(':')[1]), '127.0.0.1', ok); });
    this.server = s;
  }
  async close() {
    const s = this.server;
    if (!s) return;
    this.server = undefined;
    const closed = new Promise<void>(r => s.close(() => r()));
    for (const x of this.sockets) x.destroy();
    await closed;
  }
}

// Временная база без сервера и стенда (e2e --tests): её держит отдельный процесс. Прогон убит — он удаляет базу сам
export async function testDatabase(id: string, started: (close: () => Promise<Cleanup>) => void): Promise<string> {
  const { admin, own, name } = addresses(id), dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-')), cwd = resolve(goPath());
  let peer: Peer | undefined, closing: Promise<Cleanup> | undefined;
  const close = () => closing ??= (async () => {
    let reason: string | undefined;
    if (peer) {
      if (peer.exited) reason = `процесс базы завершился раньше: ${name} могла остаться`;
      else try { await peer.ask({ Op: 'drop' }); } catch (e) { reason = `база ${name}: ${(e as Error).message}`; }
      await peer.stop();
    }
    rmSync(dir, { recursive: true, force: true });
    return reason ? { status: 'failed', reason } : { status: 'done' };
  })();
  started(close);
  const main = join(dir, 'main.go'), overlay = join(dir, 'overlay.json'), bin = join(dir, 'database');
  writeFileSync(main, databaseFile());
  writeFileSync(overlay, JSON.stringify({ Replace: { [join(cwd, 'cmd', DATABASE, 'main.go')]: main } }));
  await goBuild(['build', '-overlay', overlay, '-o', bin, `./cmd/${DATABASE}`], cwd);
  if (closing) throw new EnvironmentError('прогон прерван');
  peer = new Peer('временная база', bin, [], cwd, { ...process.env, SPEC_E2E_ADMIN: admin, SPEC_E2E_URL: own, SPEC_E2E_DB: name, SPEC_E2E_DIR: dir });
  const p = peer;
  try { await p.ask({ Op: 'create' }); } catch (e) { peer = undefined; await p.stop(); throw e; }   // не создана — удалять нечего
  return own;
}

// server — тестовый сервер: им управляет прогон (часы, id, правила); нет — работает main проекта
export type Env = { base: string; stand: Peer; server?: Peer; schema: string; restart: () => Promise<void>;   // запустить сервер заново
  halt: (crash?: boolean) => Promise<void>;   // остановить; crash — как при аварии
  crashed: () => Promise<void>;   // дождаться, пока сервер умрёт сам
  log: () => string;
  // штатный сервер под управлением прогона: часы, проходы таймеров; ids — и номера записей. Нет — всё идёт само
  control?: { ask: (m: Dict) => Promise<Dict>; ids: boolean };
  unclean: string[];   // штатный сервер завершился не сам или с ошибкой
  events: boolean; gate?: Gate;   // проверяется доставка в брокер; дверь к нему — у штатного сервера
   close: () => Promise<Cleanup> };

// вход через провайдера: его адреса — в окружении сервера, клиент с адресом возврата — когда адрес сервера известен
export type AuthEnv = { env: (addr: string) => Record<string, string>; ready: (addr: string) => Promise<void>; close: () => Promise<void> };
// main — пакет Go с точкой запуска проекта (./cmd/vetclinic) и его переменные; нет — тестовый сервер
// clock — чьи часы: scenario — прогона, system — сервера (тогда и таймеры идут по расписанию); background — фоновые задачи проекта
export type Main = { pkg: string; clock: 'scenario' | 'system'; background: boolean; env: (url: string, addr: string, brokers: string) => Record<string, string> };
export async function startEnv(id: string, xs: E2EScenario[], log: (s: string) => void, started: (close: () => Promise<Cleanup>) => void, main?: Main, auth?: AuthEnv, brokers?: string, web?: { dist: string; env: Record<string, string> }, observe = false): Promise<Env> {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-'));
  const peers: Peer[] = [];
  const gate = main && brokers ? new Gate(brokers) : undefined;
  const unclean: string[] = [];
  // SIGTERM — обычная остановка в развёртывании: сервис обязан завершиться сам и без ошибки
  const ended = (p: Peer, forced: boolean) => { if (main && (forced || p.code)) unclean.push(forced ? 'не завершился сам после SIGTERM' : p.code === 143 ? 'SIGTERM не обработан: запросы и фоновые задачи обрываются (signal.NotifyContext в main)' : `завершился с кодом ${p.code}`); };
  let closing: Promise<Cleanup> | undefined, stand: Peer | undefined, created = false;
  // уборка один раз, в обратном порядке: сервер (держит соединения), стенд (удаляет базу), временные файлы
  const close = () => closing ??= (async () => {
    const problems: string[] = [];
    for (const p of [...peers].reverse()) if (p !== stand) { const forced = await p.stop(); ended(p, forced); if (forced) problems.push(`${p.name} не остановился сам`); }
    if (stand) {
      if (stand.exited) { if (created) problems.push('стенд завершился раньше: база прогона могла остаться'); }
      else try { await stand.ask({ Op: 'stop' }); } catch (e) { problems.push((e as Error).message); }
      await stand.stop();
    }
    await gate?.close();
    if (auth) try { await auth.close(); } catch (e) { problems.push((e as Error).message); }
    rmSync(dir, { recursive: true, force: true });
    return problems.length ? { status: 'failed', reason: problems.join('; ') } : { status: 'done' };
  })();
  started(close);   // прервать можно и во время запуска
  try {
    const { admin, own: url, name } = addresses(id);
    log('Сборка стенда и сервера');
    const own: Controlled | undefined = main && (main.clock === 'scenario' || !main.background) ? controlled(resolve(goPath()), dir, main) : undefined;
    const { cwd, overlay } = writeSources(dir, xs, observe, own?.replace);
    const bin = { stand: join(dir, 'stand'), server: join(dir, 'server') };
    await goBuild(['test', ...(observe ? ['-vet=off'] : []), '-overlay', overlay, '-c', '-o', bin.stand, './tests'], cwd);
    await goBuild(main ? ['build', ...(own ? ['-overlay', overlay] : []), '-o', bin.server, main.pkg] : ['build', '-overlay', overlay, '-o', bin.server, `./cmd/${SERVER}`], cwd);
    const env = { ...process.env, SPEC_VIA: '' };
    stand = new Peer('стенд', bin.stand, ['-test.run=^TestSpecScriptE2E$', '-test.timeout=0', '-test.v'], join(cwd, 'tests'),
      { ...env, SPEC_PG_URL: url, SPEC_E2E_ADMIN: admin, SPEC_E2E_DB: name, SPEC_E2E_DIR: dir });
    peers.push(stand);
    const chain = migrations();
    await stand.ask({ Op: 'init', Migrations: chain }, 60_000);
    created = true;
    await gate?.reserve();
    if (brokers) await stand.ask({ Op: 'watch', Brokers: brokers }, 45_000);
    const result = { base: '', stand, schema: chain.length ? `миграции: ${chain.length}` : 'схема модели, миграций нет', close, unclean } as Env;
    let running: Peer | undefined, socket = '', starts = 0;
    if (own && main?.clock === 'scenario') result.control = { ids: own.ids, ask: m => askControl(socket, m, () => running?.log() ?? '') };
    result.gate = gate; result.events = !!brokers;
    result.log = () => running?.log() ?? '';
    result.halt = async crash => {
      if (!running) return;
      if (crash) await running.kill();
      else ended(running, await running.stop(12_000));
      peers.splice(peers.indexOf(running), 1); running = undefined;
    };
    result.crashed = async () => { if (running && !await running.gone(20_000)) throw new EnvironmentError(`сервер не остановился на сбое${running.log()}`); if (running) peers.splice(peers.indexOf(running), 1); running = undefined; };
    result.restart = async () => {
      await result.halt();
      // порт мог занять другой процесс между выбором и запуском: тогда — другой порт
      for (let attempt = 1; ; attempt++) {
        const addr = `127.0.0.1:${await freePort()}`;
        const login = auth?.env(addr) ?? {};
        socket = join(dir, `s${starts++}`);   // адрес сокета короткий: в macOS у него предел 104 байта
        const server = main ? new Peer('сервер', '/bin/sh', ['-c', GUARD, bin.server], cwd, { ...env, ...main.env(url, addr, gate?.addr ?? ''), SPEC_E2E_CONTROL: socket, ...login, ...web?.env })
          : new Peer('сервер', bin.server, [], cwd, { ...env, SPEC_E2E_URL: url, SPEC_E2E_ADDR: addr, SPEC_E2E_BROKERS: brokers ?? '', SPEC_E2E_RUN: name, SPEC_E2E_WEB: web?.dist ?? '', ...(auth ? { SPEC_E2E_AUTH: 'oidc' } : {}), ...login });
        peers.push(server);
        try { await ready(server, `http://${addr}`); } catch (e) {
          await server.stop();
          if (attempt < 3 && /address already in use/.test((e as Error).message)) continue;
          throw e;
        }
        await auth?.ready(addr);
        running = server; result.base = `http://${addr}`;
        if (!main) result.server = server;
        return;
      }
    };
    if (!main) await result.restart();   // main проекта — на каждый сценарий: таймеры стартуют вместе с ним
    return result;
  } catch (e) { await close(); throw e; }
}
