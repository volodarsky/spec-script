// Окружение сетевого прогона: своя база, процессы стенда и сервера, сроки ожидания, журналы и уборка.
import { execFile, execFileSync, spawn,                   } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
                                          
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { parseJsonExact } from './bigint.js';
import { SERVER, writeSources } from './e2e-go.js';
import { redact,                  } from './e2e-plan.js';
                                     
import { loadProfile, migrationsOf } from './rel.js';

export class EnvironmentError extends Error {}
const run = promisify(execFile);

// Процесс с запросами и ответами строками JSON: stdin — запросы, четвёртый поток — ответы, stdout и stderr — журнал.
class Peer {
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
    this.child.stdout .on('data', keep); this.child.stderr .on('data', keep);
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
      if (got.failed) throw new EnvironmentError(`${this.name}: ${redact(String(got.failed))}${this.log()}`);
      return got;
    } finally { clearTimeout(timer); }
  }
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

                                                                     
// server — тестовый сервер: им управляет прогон (часы, id, правила); нет — работает main проекта
                                                                                                                                        
                                  

// Штатный main не следит за stdin, поэтому рядом — сторож: закрытый stdin (прогон закончился или убит) — SIGTERM всей группе.
const GUARD = '"$0" </dev/null & p=$!; { cat >/dev/null; kill -TERM $p; } <&0 & wait $p; s=$?; trap "" TERM; kill -TERM 0; exit $s';

// main — пакет Go с точкой запуска проекта (./cmd/vetclinic) и его переменные; нет — тестовый сервер
                                                                                               
export async function startEnv(id        , xs               , log                     , started                                         , main       )               {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-'));
  const peers         = [];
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
    rmSync(dir, { recursive: true, force: true });
    return problems.length ? { status: 'failed', reason: problems.join('; ') } : { status: 'done' };
  })();
  started(close);   // прервать можно и во время запуска
  try {
    const admin = process.env.SPEC_PG_URL || (() => {
      try { return execFileSync(join(process.env.SPEC_TOOLS , 'scripts/pg.sh'), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
      catch (e) { throw new EnvironmentError(`Postgres не запущен: нужен Docker или SPEC_PG_URL (${String((e       ).stderr ?? (e         ).message).trim()})`); }
    })();
    let own     ;
    try { own = new URL(admin); } catch { throw new EnvironmentError('SPEC_PG_URL — не адрес вида postgres://…'); }
    const name = `spec_e2e_${id.replace(/[^a-z0-9]/g, '_')}`;
    own.pathname = `/${name}`;
    log('Сборка стенда и сервера');
    const { cwd, overlay } = writeSources(dir, xs);
    const bin = { stand: join(dir, 'stand'), server: join(dir, 'server') };
    const build = async (args          ) => {
      try { await run('go', args, { cwd, maxBuffer: 16 << 20 }); }
      catch (e) { throw new EnvironmentError(`сборка Go: ${String((e       ).stderr || (e         ).message).trim()}`); }
    };
    await build(['test', '-overlay', overlay, '-c', '-o', bin.stand, './tests']);
    await build(main ? ['build', '-o', bin.server, main.pkg] : ['build', '-overlay', overlay, '-o', bin.server, `./cmd/${SERVER}`]);
    const env = { ...process.env, SPEC_VIA: '' };
    stand = new Peer('стенд', bin.stand, ['-test.run=^TestSpecScriptE2E$', '-test.timeout=0'], join(cwd, 'tests'),
      { ...env, SPEC_PG_URL: String(own), SPEC_E2E_ADMIN: admin, SPEC_E2E_DB: name, SPEC_E2E_DIR: dir });
    peers.push(stand);
    const chain = migrations();
    await stand.ask({ Op: 'init', Migrations: chain }, 60_000);
    created = true;
    const result = { base: '', stand, schema: chain.length ? `миграции: ${chain.length}` : 'схема модели, миграций нет', close }       ;
    let running                  ;
    result.restart = async () => {
      if (running) { await running.stop(12_000); peers.splice(peers.indexOf(running), 1); running = undefined; }
      // порт мог занять другой процесс между выбором и запуском: тогда — другой порт
      for (let attempt = 1; ; attempt++) {
        const addr = `127.0.0.1:${await freePort()}`;
        const server = main ? new Peer('сервер', '/bin/sh', ['-c', GUARD, bin.server], cwd, { ...env, ...main.env(String(own), addr) })
          : new Peer('сервер', bin.server, [], cwd, { ...env, SPEC_E2E_URL: String(own), SPEC_E2E_ADDR: addr });
        peers.push(server);
        try { await ready(server, `http://${addr}`); } catch (e) {
          await server.stop();
          if (attempt < 3 && /address already in use/.test((e         ).message)) continue;
          throw e;
        }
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
