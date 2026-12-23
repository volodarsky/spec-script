// Окружение сетевого прогона: своя база, процессы стенда и сервера, сроки ожидания, журналы и уборка.
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { parseJsonExact } from './bigint.ts';
import { SERVER, writeSources } from './e2e-go.ts';
import { EnvironmentError, redact, type E2EScenario } from './e2e-plan.ts';
import type { Dict } from './lib.ts';
import { loadProfile, migrationsOf } from './rel.ts';

const run = promisify(execFile);

// Процесс с запросами и ответами строками JSON: stdin — запросы, четвёртый поток — ответы, stdout и stderr — журнал.
class Peer {
  readonly name: string;
  private readonly child: ChildProcess;
  private readonly waiting: { ok: (v: Dict) => void; no: (e: Error) => void }[] = [];
  private tail = '';
  private readonly done: Promise<void>;
  exited = false;
  constructor(name: string, cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
    this.name = name;
    // своя группа: Ctrl-C в терминале получает только прогон, он и останавливает процессы по порядку
    this.child = spawn(cmd, args, { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    const keep = (b: Buffer) => { this.tail = (this.tail + b).slice(-8000); };
    this.child.stdout!.on('data', keep); this.child.stderr!.on('data', keep);
    this.child.stdin!.on('error', () => { /* процесс уже завершён: причину даст exit */ });
    this.done = new Promise(res => {
      const end = (why: string) => {
        this.exited = true;
        for (const w of this.waiting.splice(0)) w.no(new EnvironmentError(`${name}: ${why}${this.log()}`));
        res();
      };
      this.child.on('error', e => end(e.message));
      this.child.on('close', (code, signal) => end(`процесс завершился (${signal ?? code})`));
    });
    createInterface({ input: this.child.stdio[3] as Duplex }).on('line', line => {
      const w = this.waiting.shift();
      try { w?.ok(parseJsonExact(line) as Dict); } catch (e) { w?.no(new EnvironmentError(`${name}: ответ не разобрать: ${(e as Error).message}`)); }
    });
  }
  log() { const t = redact(this.tail.trim()).split('\n').slice(-12).join('\n'); return t ? `\n${t}` : ''; }
  async ask(m: Dict, ms = 30_000): Promise<Dict> {
    if (this.exited) throw new EnvironmentError(`${this.name}: процесс не работает${this.log()}`);
    let timer: NodeJS.Timeout | undefined;
    try {
      const got = await Promise.race([
        new Promise<Dict>((ok, no) => { this.waiting.push({ ok, no }); this.child.stdin!.write(JSON.stringify(m) + '\n'); }),
        new Promise<never>((_, no) => { timer = setTimeout(() => no(new EnvironmentError(`${this.name}: нет ответа ${ms / 1000} с${this.log()}`)), ms); }),
      ]);
      if (got.failed) throw new EnvironmentError(`${this.name}: ${redact(String(got.failed))}${this.log()}`);
      return got;
    } finally { clearTimeout(timer); }
  }
  // мягко — закрытым stdin, затем SIGTERM и SIGKILL; возвращает, понадобилась ли сила
  async stop(ms = 8000): Promise<boolean> {
    if (this.exited) return false;
    const within = (t: number) => Promise.race([this.done.then(() => true), new Promise<boolean>(r => setTimeout(() => r(false), t))]);
    this.child.stdin!.end();
    if (await within(ms)) return false;
    this.child.kill('SIGTERM');
    if (!await within(2000)) { this.child.kill('SIGKILL'); await this.done; }
    return true;
  }
}

const freePort = () => new Promise<number>((ok, no) => {
  const s = createServer();
  s.on('error', no);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); });
});

// миграции проекта — файлами из storage.migrations.dir, как их применяет развёртывание
function migrations(): Dict[] {
  const { dir } = migrationsOf(loadProfile());
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort()
    .map(f => ({ Version: Number(f.slice(0, 4)), Name: f.slice(5, -4), SQL: readFileSync(join(dir, f), 'utf8') }));
}

export type Cleanup = { status: 'done' | 'failed'; reason?: string };
// server — тестовый сервер: им управляет прогон (часы, id, правила); нет — работает main проекта
export type Env = { base: string; stand: Peer; server?: Peer; schema: string; restart: () => Promise<void>;   // запустить сервер заново
  close: () => Promise<Cleanup> };

// Штатный main не следит за stdin, поэтому рядом — сторож: закрытый stdin (прогон закончился или убит) — SIGTERM всей группе.
const GUARD = '"$0" </dev/null & p=$!; { cat >/dev/null; kill -TERM $p; } <&0 & wait $p; s=$?; trap "" TERM; kill -TERM 0; exit $s';

// вход через провайдера: его адреса — в окружении сервера, клиент с адресом возврата — когда адрес сервера известен
export type AuthEnv = { env: (addr: string) => Record<string, string>; ready: (addr: string) => Promise<void>; close: () => Promise<void> };
// main — пакет Go с точкой запуска проекта (./cmd/vetclinic) и его переменные; нет — тестовый сервер
export type Main = { pkg: string; env: (url: string, addr: string) => Record<string, string> };
export async function startEnv(id: string, xs: E2EScenario[], log: (s: string) => void, started: (close: () => Promise<Cleanup>) => void, main?: Main, auth?: AuthEnv): Promise<Env> {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-e2e-'));
  const peers: Peer[] = [];
  let closing: Promise<Cleanup> | undefined, stand: Peer | undefined, created = false;
  // уборка один раз, в обратном порядке: сервер (держит соединения), стенд (удаляет базу), временные файлы
  const close = () => closing ??= (async () => {
    const problems: string[] = [];
    for (const p of [...peers].reverse()) if (p !== stand && await p.stop()) problems.push(`${p.name} не остановился сам`);
    if (stand) {
      if (stand.exited) { if (created) problems.push('стенд завершился раньше: база прогона могла остаться'); }
      else try { await stand.ask({ Op: 'stop' }); } catch (e) { problems.push((e as Error).message); }
      await stand.stop();
    }
    if (auth) try { await auth.close(); } catch (e) { problems.push((e as Error).message); }
    rmSync(dir, { recursive: true, force: true });
    return problems.length ? { status: 'failed', reason: problems.join('; ') } : { status: 'done' };
  })();
  started(close);   // прервать можно и во время запуска
  try {
    const admin = process.env.SPEC_PG_URL || (() => {
      try { return execFileSync(join(process.env.SPEC_TOOLS!, 'scripts/pg.sh'), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
      catch (e) { throw new EnvironmentError(`Postgres не запущен: нужен Docker или SPEC_PG_URL (${String((e as any).stderr ?? (e as Error).message).trim()})`); }
    })();
    let own: URL;
    try { own = new URL(admin); } catch { throw new EnvironmentError('SPEC_PG_URL — не адрес вида postgres://…'); }
    const name = `spec_e2e_${id.replace(/[^a-z0-9]/g, '_')}`;
    own.pathname = `/${name}`;
    log('Сборка стенда и сервера');
    const { cwd, overlay } = writeSources(dir, xs);
    const bin = { stand: join(dir, 'stand'), server: join(dir, 'server') };
    const build = async (args: string[]) => {
      try { await run('go', args, { cwd, maxBuffer: 16 << 20 }); }
      catch (e) { throw new EnvironmentError(`сборка Go: ${String((e as any).stderr || (e as Error).message).trim()}`); }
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
    const result = { base: '', stand, schema: chain.length ? `миграции: ${chain.length}` : 'схема модели, миграций нет', close } as Env;
    let running: Peer | undefined;
    result.restart = async () => {
      if (running) { await running.stop(12_000); peers.splice(peers.indexOf(running), 1); running = undefined; }
      // порт мог занять другой процесс между выбором и запуском: тогда — другой порт
      for (let attempt = 1; ; attempt++) {
        const addr = `127.0.0.1:${await freePort()}`;
        const login = auth?.env(addr) ?? {};
        const server = main ? new Peer('сервер', '/bin/sh', ['-c', GUARD, bin.server], cwd, { ...env, ...main.env(String(own), addr), ...login })
          : new Peer('сервер', bin.server, [], cwd, { ...env, SPEC_E2E_URL: String(own), SPEC_E2E_ADDR: addr, ...(auth ? { SPEC_E2E_AUTH: 'oidc' } : {}), ...login });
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

// готовность — ответ на запрос (сервер слушает порт только после соединения с базой), а не строка журнала
async function ready(server: Peer, base: string, ms = 20_000) {
  const until = Date.now() + ms;
  for (;;) {
    if (server.exited) throw new EnvironmentError(`сервер не запустился${server.log()}`);
    try { await (await fetch(base + '/', { signal: AbortSignal.timeout(2000) })).arrayBuffer(); return; } catch { /* ещё не слушает */ }
    if (Date.now() > until) throw new EnvironmentError(`сервер не ответил за ${ms / 1000} с${server.log()}`);
    await new Promise(r => setTimeout(r, 50));
  }
}

export const newRunId = () => `${process.pid}_${randomBytes(4).toString('hex')}`;
