// Окружение сетевого прогона: своя база, процессы стенда и сервера, сроки ожидания, журналы и уборка.
import { execFile, execFileSync, spawn,                   } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer,                          } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
                                          
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { parseJsonExact } from './bigint.js';
import { DATABASE, databaseFile, SERVER, writeSources } from './e2e-go.js';
import { EnvironmentError, GUARD, redact,                  } from './e2e-plan.js';
                                     
import { goPath, loadProfile, migrationsOf } from './rel.js';

const run = promisify(execFile);

// Процесс с запросами и ответами строками JSON: stdin — запросы, четвёртый поток — ответы, stdout и stderr — журнал.
export class Peer {
           name        ;
                   child              ;
                   waiting                                                      = [];
          tail = '';
                   done               ;
  exited = false;
  constructor(name        , cmd        , args          , cwd        , env                   ) {
    this.name = name;
    // своя группа: Ctrl-C в терминале получает только прогон, он и останавливает процессы по порядку
    this.child = spawn(cmd, args, { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    const keep = (b        ) => { this.tail = (this.tail + b).slice(-8000); };
    this.child.stdout .setEncoding('utf8').on('data', keep); this.child.stderr .setEncoding('utf8').on('data', keep);
    this.child.stdin .on('error', () => { /* процесс уже завершён: причину даст exit */ });
    this.done = new Promise(res => {
      const end = (why        ) => {
        this.exited = true;
        for (const w of this.waiting.splice(0)) w.no(new EnvironmentError(`${name}: ${why}${this.log()}`));
        res();
      };
      this.child.on('error', e => end(e.message));
      this.child.on('close', (code, signal) => end(`процесс завершился (${signal ?? code})`));
    });
    createInterface({ input: this.child.stdio[3]           }).on('line', line => {
      const w = this.waiting.shift();
      try { w?.ok(parseJsonExact(line)        ); } catch (e) { w?.no(new EnvironmentError(`${name}: ответ не разобрать: ${(e         ).message}`)); }
    });
  }
  log() { const t = redact(this.tail.trim()).split('\n').slice(-12).join('\n'); return t ? `\n${t}` : ''; }
  async ask(m      , ms = 30_000)                {
    if (this.exited) throw new EnvironmentError(`${this.name}: процесс не работает${this.log()}`);
    let timer                            ;
    try {
      const got = await Promise.race([
        new Promise      ((ok, no) => { this.waiting.push({ ok, no }); this.child.stdin .write(JSON.stringify(m) + '\n'); }),
        new Promise       ((_, no) => { timer = setTimeout(() => no(new EnvironmentError(`${this.name}: нет ответа ${ms / 1000} с${this.log()}`)), ms); }),
      ]);
      if (got.failed) {
        // текст t.Fatal идёт журналом, а ответ — своим потоком и может его обогнать
        await new Promise(r => setTimeout(r, 200));
        const why = redact(this.tail).split('\n').filter(l => /^\s*\S+\.go:\d+: /.test(l)).at(-1)?.trim();
        throw new EnvironmentError(`${this.name}: ${redact(String(got.failed))}${why ? `: ${why}` : this.log()}`);
      }
      return got;
    } finally { clearTimeout(timer); }
  }
  gone(ms        )                   { let t                ; return Promise.race([this.done.then(() => true), new Promise         (r => { t = setTimeout(() => r(false), ms); })]).finally(() => clearTimeout(t)); }
  // как при аварии: всей группе процессов сразу, без завершения работы
  async kill() { if (!this.exited) { try { process.kill(-this.child.pid , 'SIGKILL'); } catch { /* уже нет */ } await this.done; } }
  // мягко — закрытым stdin, затем SIGTERM и SIGKILL; возвращает, понадобилась ли сила
  async stop(ms = 8000)                   {
    if (this.exited) return false;
    const within = (t        ) => Promise.race([this.done.then(() => true), new Promise         (r => setTimeout(() => r(false), t))]);
    this.child.stdin .end();
    if (await within(ms)) return false;
    this.child.kill('SIGTERM');
    if (!await within(2000)) { this.child.kill('SIGKILL'); await this.done; }
    return true;
  }
}

const freePort = () => new Promise        ((ok, no) => {
  const s = createServer();
  s.on('error', no);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address()                    ; s.close(() => ok(port)); });
});

// миграции проекта — файлами из storage.migrations.dir, как их применяет развёртывание
function migrations()         {
  const { dir } = migrationsOf(loadProfile());
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort()
    .map(f => ({ Version: Number(f.slice(0, 4)), Name: f.slice(5, -4), SQL: readFileSync(join(dir, f), 'utf8') }));
}

// Дверь к брокеру: сервис знает только её адрес. Закрыта — соединения нет, как при недоступном брокере; общий брокер при этом работает.
export class Gate {
          server                    ;
                   sockets = new Set        ();
  addr = '';
                   target                                ;
  constructor(brokers        ) {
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
    await new Promise      ((ok, no) => { s.once('error', e => no(new EnvironmentError(`адрес брокера: ${e.message}`))); s.listen(Number(this.addr.split(':')[1]), '127.0.0.1', ok); });
    this.server = s;
  }
  async close() {
    const s = this.server;
    if (!s) return;
    this.server = undefined;
    const closed = new Promise      (r => s.close(() => r()));
    for (const x of this.sockets) x.destroy();
    await closed;
  }
}

// Адрес, от которого создаётся база прогона, и адрес самой базы. Исходную базу прогон не читает и не чистит
function addresses(id        )                                               {
  const admin = process.env.SPEC_PG_URL || (() => {
    try { return execFileSync(join(process.env.SPEC_TOOLS , 'scripts/pg.sh'), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
    catch (e) { throw new EnvironmentError(`Postgres не запущен: нужен Docker или SPEC_PG_URL (${String((e       ).stderr ?? (e         ).message).trim()})`); }
  })();
  let own     ;
  try { own = new URL(admin); } catch { throw new EnvironmentError('SPEC_PG_URL — не адрес вида postgres://…'); }
  const name = `spec_e2e_${id.replace(/[^a-z0-9]/g, '_')}`;
  own.pathname = `/${name}`;
  return { admin, own: String(own), name };
}
async function goBuild(args          , cwd        ) {
  try { await run('go', args, { cwd, maxBuffer: 16 << 20 }); }
  catch (e) { throw new EnvironmentError(`сборка Go: ${String((e       ).stderr || (e         ).message).trim()}`); }
}

// Временная база без сервера и стенда (e2e --tests): её держит отдельный процесс. Прогон убит — он удаляет базу сам
export async function testDatabase(id        , started                                         )                  {
  const { admin, own, name } = addresses(id), dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-')), cwd = resolve(goPath());
  let peer                  , closing                              ;
  const close = () => closing ??= (async () => {
    let reason                    ;
    if (peer) {
      if (peer.exited) reason = `процесс базы завершился раньше: ${name} могла остаться`;
      else try { await peer.ask({ Op: 'drop' }); } catch (e) { reason = `база ${name}: ${(e         ).message}`; }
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
                                                                                                                                        
                                                                                   
                                                                     
                    
                                                                                                     
                                   

// вход через провайдера: его адреса — в окружении сервера, клиент с адресом возврата — когда адрес сервера известен
                                                                                                                                            
// main — пакет Go с точкой запуска проекта (./cmd/vetclinic) и его переменные; нет — тестовый сервер
                                                                                                                
export async function startEnv(id        , xs               , log                     , started                                         , main       , auth          , brokers         , web                                                , observe = false)               {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-'));
  const peers         = [];
  const gate = main && brokers ? new Gate(brokers) : undefined;
  let closing                              , stand                  , created = false;
  // уборка один раз, в обратном порядке: сервер (держит соединения), стенд (удаляет базу), временные файлы
  const close = () => closing ??= (async () => {
    const problems           = [];
    for (const p of [...peers].reverse()) if (p !== stand && await p.stop()) problems.push(`${p.name} не остановился сам`);
    if (stand) {
      if (stand.exited) { if (created) problems.push('стенд завершился раньше: база прогона могла остаться'); }
      else try { await stand.ask({ Op: 'stop' }); } catch (e) { problems.push((e         ).message); }
      await stand.stop();
    }
    await gate?.close();
    if (auth) try { await auth.close(); } catch (e) { problems.push((e         ).message); }
    rmSync(dir, { recursive: true, force: true });
    return problems.length ? { status: 'failed', reason: problems.join('; ') } : { status: 'done' };
  })();
  started(close);   // прервать можно и во время запуска
  try {
    const { admin, own, name } = addresses(id);
    log('Сборка стенда и сервера');
    const { cwd, overlay } = writeSources(dir, xs, observe);
    const bin = { stand: join(dir, 'stand'), server: join(dir, 'server') };
    await goBuild(['test', ...(observe ? ['-vet=off'] : []), '-overlay', overlay, '-c', '-o', bin.stand, './tests'], cwd);
    await goBuild(main ? ['build', '-o', bin.server, main.pkg] : ['build', '-overlay', overlay, '-o', bin.server, `./cmd/${SERVER}`], cwd);
    const env = { ...process.env, SPEC_VIA: '' };
    stand = new Peer('стенд', bin.stand, ['-test.run=^TestSpecScriptE2E$', '-test.timeout=0', '-test.v'], join(cwd, 'tests'),
      { ...env, SPEC_PG_URL: own, SPEC_E2E_ADMIN: admin, SPEC_E2E_DB: name, SPEC_E2E_DIR: dir });
    peers.push(stand);
    const chain = migrations();
    await stand.ask({ Op: 'init', Migrations: chain }, 60_000);
    created = true;
    await gate?.reserve();
    if (brokers) await stand.ask({ Op: 'watch', Brokers: brokers }, 45_000);
    const result = { base: '', stand, schema: chain.length ? `миграции: ${chain.length}` : 'схема модели, миграций нет', close }       ;
    let running                  ;
    result.gate = gate; result.events = !!brokers;
    result.log = () => running?.log() ?? '';
    result.halt = async crash => {
      if (!running) return;
      if (crash) await running.kill(); else await running.stop(12_000);
      peers.splice(peers.indexOf(running), 1); running = undefined;
    };
    result.crashed = async () => { if (running && !await running.gone(20_000)) throw new EnvironmentError(`сервер не остановился на сбое${running.log()}`); if (running) peers.splice(peers.indexOf(running), 1); running = undefined; };
    result.restart = async () => {
      await result.halt();
      // порт мог занять другой процесс между выбором и запуском: тогда — другой порт
      for (let attempt = 1; ; attempt++) {
        const addr = `127.0.0.1:${await freePort()}`;
        const login = auth?.env(addr) ?? {};
        const server = main ? new Peer('сервер', '/bin/sh', ['-c', GUARD, bin.server], cwd, { ...env, ...main.env(own, addr, gate?.addr ?? ''), ...login, ...web?.env })
          : new Peer('сервер', bin.server, [], cwd, { ...env, SPEC_E2E_URL: own, SPEC_E2E_ADDR: addr, SPEC_E2E_BROKERS: brokers ?? '', SPEC_E2E_RUN: name, SPEC_E2E_WEB: web?.dist ?? '', ...(auth ? { SPEC_E2E_AUTH: 'oidc' } : {}), ...login });
        peers.push(server);
        try { await ready(server, `http://${addr}`); } catch (e) {
          await server.stop();
          if (attempt < 3 && /address already in use/.test((e         ).message)) continue;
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

// готовность — ответ на запрос (сервер слушает порт только после соединения с базой), а не строка журнала
async function ready(server      , base        , ms = 20_000) {
  const until = Date.now() + ms;
  for (;;) {
    if (server.exited) throw new EnvironmentError(`сервер не запустился${server.log()}`);
    try { await (await fetch(base + '/', { signal: AbortSignal.timeout(2000) })).arrayBuffer(); return; } catch { /* ещё не слушает */ }
    if (Date.now() > until) throw new EnvironmentError(`сервер не ответил за ${ms / 1000} с${server.log()}`);
    await new Promise(r => setTimeout(r, 50));
  }
}

export const newRunId = () => `${process.pid}_${randomBytes(4).toString('hex')}`;
