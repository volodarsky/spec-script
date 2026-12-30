// Общее у прогонов с настоящими процессами (e2e и e2e --services): процесс с запросами строками JSON, порты, адреса баз, миграции,
// сборка Go и готовность сервера. От модели текущего проекта не зависит.
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { parseJsonExact } from './bigint.ts';
import { EnvironmentError, redact } from './e2e-plan.ts';
import { authSchemes } from './http.ts';
import type { Dict } from './lib.ts';
import { loadProfile, migrationsOf, projectOf, type Profile } from './rel.ts';

const run = promisify(execFile);

// Состояния группы процессов: на Linux — каждого потока и без ps (в урезанных образах его нет), иначе — процесса
async function groupStates(group: number): Promise<string[]> {
  if (process.platform !== 'linux') return (await run('ps', ['-axo', 'pgid=,stat='], { maxBuffer: 1 << 26 })).stdout.split('\n').map(l => l.trim().split(/\s+/)).filter(([g]) => Number(g) === group).map(([, s]) => s!);
  // после имени в скобках: состояние, родитель, группа; процесс мог завершиться, пока читаем
  const stat = (path: string) => { try { const t = readFileSync(path, 'utf8'); return t.slice(t.lastIndexOf(')') + 2).split(' '); } catch { return []; } };
  const list = (path: string) => { try { return readdirSync(path); } catch { return []; } };
  return list('/proc').filter(p => /^\d+$/.test(p) && Number(stat(`/proc/${p}/stat`)[2]) === group).flatMap(p => list(`/proc/${p}/task`).flatMap(t => stat(`/proc/${p}/task/${t}/stat`)[0] ?? []));
}

// Процесс с запросами и ответами строками JSON: stdin — запросы, четвёртый поток — ответы, stdout и stderr — журнал.
export class Peer {
  readonly name: string;
  private readonly child: ChildProcess;
  private readonly waiting: { ok: (v: Dict) => void; no: (e: Error) => void }[] = [];
  private tail = '';
  private readonly done: Promise<void>;
  exited = false;
  code: number | null = null;   // с чем завершился сам; сигнал — null
  constructor(name: string, cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
    this.name = name;
    // своя группа: Ctrl-C в терминале получает только прогон, он и останавливает процессы по порядку
    this.child = spawn(cmd, args, { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    const keep = (b: string) => { this.tail = (this.tail + b).slice(-8000); };
    this.child.stdout!.setEncoding('utf8').on('data', keep); this.child.stderr!.setEncoding('utf8').on('data', keep);
    this.child.stdin!.on('error', () => { /* процесс уже завершён: причину даст exit */ });
    this.done = new Promise(res => {
      const end = (why: string) => {
        this.exited = true;
        for (const w of this.waiting.splice(0)) w.no(new EnvironmentError(`${name}: ${why}${this.log()}`));
        res();
      };
      this.child.on('error', e => end(e.message));
      this.child.on('close', (code, signal) => { this.code = code; end(`процесс завершился (${signal ?? code})`); });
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
      if (got.failed) {
        // текст t.Fatal идёт журналом, а ответ — своим потоком и может его обогнать
        await new Promise(r => setTimeout(r, 200));
        const why = redact(this.tail).split('\n').filter(l => /^\s*\S+\.go:\d+: /.test(l)).at(-1)?.trim();
        throw new EnvironmentError(`${this.name}: ${redact(String(got.failed))}${why ? `: ${why}` : this.log()}`);
      }
      return got;
    } finally { clearTimeout(timer); }
  }
  gone(ms: number): Promise<boolean> { let t: NodeJS.Timeout; return Promise.race([this.done.then(() => true), new Promise<boolean>(r => { t = setTimeout(() => r(false), ms); })]).finally(() => clearTimeout(t)); }
  // как при аварии: всей группе процессов сразу, без завершения работы
  async kill() { if (!this.exited) { try { process.kill(-this.child.pid!, 'SIGKILL'); } catch { /* уже нет */ } await this.done; } }
  /** Процесс замер: ничего больше не отправит, пока его не завершат. Сигнал принимает один поток, остальные до этого ещё работают — ждём, пока остановятся все. */
  async freeze(ms = 10_000) {
    if (this.exited) return;
    const pid = this.child.pid!;
    process.kill(-pid, 'SIGSTOP');
    for (const end = Date.now() + ms; ;) {
      const states = await groupStates(pid);
      if (states.every(s => /^[TtZX]/.test(s))) return;
      if (Date.now() > end) throw new EnvironmentError(`${this.name}: процесс не остановился за ${ms / 1000} с (${states.join(' ')})`);
      await new Promise(r => setTimeout(r, 5));
    }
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

export const freePort = () => new Promise<number>((ok, no) => {
  const s = createServer();
  s.on('error', no);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)); });
});

// миграции проекта — файлами из storage.migrations.dir, как их применяет развёртывание
export function migrations(dir = migrationsOf(loadProfile()).dir): Dict[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort()
    .map(f => ({ Version: Number(f.slice(0, 4)), Name: f.slice(5, -4), SQL: readFileSync(join(dir, f), 'utf8') }));
}

// Адрес, от которого создаётся база прогона, и адрес самой базы. Исходную базу прогон не читает и не чистит
export function addresses(id: string, known = process.env.SPEC_PG_URL): { admin: string; own: string; name: string } {
  const admin = known || (() => {
    try { return execFileSync(join(process.env.SPEC_TOOLS!, 'scripts/pg.sh'), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
    catch (e) { throw new EnvironmentError(`Postgres не запущен: нужен Docker или SPEC_PG_URL (${String((e as any).stderr ?? (e as Error).message).trim()})`); }
  })();
  let own: URL;
  try { own = new URL(admin); } catch { throw new EnvironmentError('SPEC_PG_URL — не адрес вида postgres://…'); }
  const name = `spec_e2e_${id.replace(/[^a-z0-9]/g, '_')}`;
  own.pathname = `/${name}`;
  return { admin, own: String(own), name };
}
export async function goBuild(args: string[], cwd: string) {
  try { await run('go', args, { cwd, maxBuffer: 16 << 20 }); }
  catch (e) { throw new EnvironmentError(`сборка Go: ${String((e as any).stderr || (e as Error).message).trim()}`); }
}

export type Cleanup = { status: 'done' | 'failed'; reason?: string };

// готовность — ответ на запрос (сервер слушает порт только после соединения с базой), а не строка журнала
export async function ready(server: Peer, base: string, ms = 20_000) {
  const until = Date.now() + ms;
  for (;;) {
    if (server.exited) throw new EnvironmentError(`сервер не запустился${server.log()}`);
    try { await (await fetch(base + '/', { signal: AbortSignal.timeout(2000) })).arrayBuffer(); return; } catch { /* ещё не слушает */ }
    if (Date.now() > until) throw new EnvironmentError(`сервер не ответил за ${ms / 1000} с${server.log()}`);
    await new Promise(r => setTimeout(r, 50));
  }
}

export const newRunId = () => `${process.pid}_${randomBytes(4).toString('hex')}`;

/** Переменные штатного main проекта: база, адрес, брокеры; вход заголовками включается, если профиль держит его за переменной. */
export function mainEnv(profile: Profile, ir: any) {
  const project = projectOf(profile), headers = authSchemes(profile, ir)?.find(s => s.kind === 'headers');
  const E = (k: string) => `${profile.project?.envPrefix ?? String(project.name).toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_${k}`;
  const on = (headers as any)?.enabled as { env?: string } | undefined;
  return (url: string, addr: string, brokers: string): Record<string, string> => ({ [E('DATABASE_URL')]: url, [E('HTTP_ADDR')]: addr, [E('KAFKA_BROKERS')]: brokers, ...(on?.env ? { [on.env]: '1' } : {}) });
}
