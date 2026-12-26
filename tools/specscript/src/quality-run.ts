// quality --metrics: сколько SQL-запросов и выделений памяти стоит прогон сценариев. Код проекта для этого не меняется:
// запросы считает посредник между тестами и Postgres (по протоколу), память — профиль Go с точностью до выделения.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type SqlCount = { total: number; reads: number; writes: number; transactions: number; other: number };
export type Runs<T> = { runs: T[] } | { skipped: string };
export type RunMetrics = { scenarios: string | null; sql: Runs<SqlCount>; memory: Runs<{ objects: number; bytes: number }> };

const kindOf = (sql: string): keyof SqlCount => {
  const word = /^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*([a-z]+)/i.exec(sql)?.[1].toLowerCase() ?? '';
  // WITH … INSERT/UPDATE/DELETE — запись
  if (word === 'with') return /\b(insert\s+into|update\s+\S+\s+set|delete\s+from)\b/i.test(sql) ? 'writes' : 'reads';
  return word === 'select' ? 'reads' : ['insert', 'update', 'delete', 'merge'].includes(word) ? 'writes'
    : ['begin', 'start', 'commit', 'rollback', 'savepoint', 'release', 'end'].includes(word) ? 'transactions' : 'other';
};

// Сообщения клиента Postgres одного соединения: простой запрос (Q) и выполнение подготовленного (P, B, E). Первое сообщение —
// без кода типа. Текст запроса берётся из разбора (P), к которому привязан портал (B).
export function sqlCounter(count: SqlCount, seen?: (sql: string) => void) {
  const statements = new Map<string, string>(), portals = new Map<string, string>();
  let buf: Buffer = Buffer.alloc(0), started = false;
  const add = (sql: string) => { count.total++; count[kindOf(sql)]++; seen?.(sql); };
  const text = (b: Buffer, from: number): [string, number] => { const end = b.indexOf(0, from); return [b.toString('utf8', from, end), end + 1]; };
  return (chunk: Buffer) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    for (;;) {
      const head = started ? 1 : 0;
      if (buf.length < head + 4) return;
      const size = head + buf.readUInt32BE(head);
      if (buf.length < size) return;
      const code = started ? String.fromCharCode(buf[0]) : '', body = buf.subarray(head + 4, size);
      buf = buf.subarray(size);
      if (!started) { started = body.readUInt32BE(0) >>> 16 === 3; continue; }   // иначе — запрос TLS или отмены: старт ещё впереди
      if (code === 'Q') add(text(body, 0)[0]);
      else if (code === 'P') { const [name, at] = text(body, 0); statements.set(name, text(body, at)[0]); }
      else if (code === 'B') { const [portal, at] = text(body, 0); portals.set(portal, statements.get(text(body, at)[0]) ?? ''); }
      else if (code === 'E') add(portals.get(text(body, 0)[0]) ?? '');
    }
  };
}

const go = (cwd: string, args: string[], env: Record<string, string | undefined> = {}) => new Promise<string>((ok, fail) => {
  const p = spawn('go', args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  p.stdout.setEncoding('utf8').on('data', d => out += d); p.stderr.setEncoding('utf8').on('data', d => err += d);
  p.on('error', fail).on('close', code => code === 0 ? ok(out) : fail(new Error((err.trim() || out.trim()).split('\n').find(l => /FAIL|Error|error|:\d+:/.test(l)) ?? `go ${args[0]}: код ${code}`)));
});

async function sqlRun(goDir: string, url: URL): Promise<SqlCount> {
  const count: SqlCount = { total: 0, reads: 0, writes: 0, transactions: 0, other: 0 }, sockets = new Set<Socket>();
  const proxy = createServer(client => {
    const db = connect({ host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || 5432) }), see = sqlCounter(count);
    for (const s of [client, db]) { sockets.add(s); s.setNoDelay(true); s.on('error', () => { client.destroy(); db.destroy(); }).on('close', () => sockets.delete(s)); }
    client.on('data', see);
    client.pipe(db).pipe(client);
  });
  await new Promise<void>((ok, fail) => { proxy.once('error', fail).listen(0, '127.0.0.1', ok); });
  try {
    const via = new URL(url);
    via.hostname = '127.0.0.1'; via.port = String((proxy.address() as AddressInfo).port); via.searchParams.set('sslmode', 'disable');
    await go(goDir, ['test', '-p', '1', '-count=1', './tests/'], { SPEC_PG_URL: via.href, SPEC_VIA: undefined });
  } finally { for (const s of sockets) s.destroy(); proxy.close(); }
  return count;
}

async function memoryRun(goDir: string, module: string, dir: string): Promise<{ objects: number; bytes: number }> {
  const bin = join(dir, 'tests.bin'), prof = join(dir, 'mem.prof');
  await go(goDir, ['test', '-count=1', '-p', '1', '-parallel', '1', `-o=${bin}`, `-memprofile=${prof}`, '-memprofilerate=1', './tests/'], { SPEC_PG_URL: undefined, SPEC_VIA: undefined });
  // только выделения под вызовами кода проекта: обвязка тестов и разбор ожиданий — не его цена
  const sum = async (index: string) => {
    const out = await go(goDir, ['tool', 'pprof', '-top', '-nodecount=0', '-nodefraction=0', '-edgefraction=0', `-sample_index=${index}`, '-unit=B',
      `-focus=^${module.replace(/[.\\+*?[\]^$(){}|]/g, '\\$&')}/(domain|impl|app)[./]`, bin, prof]);
    const n = /^Showing nodes accounting for (\d+)B?,/m.exec(out)?.[1];
    if (!n) throw new Error('в профиле нет выделений кода проекта');
    return Number(n);
  };
  const [objects, bytes] = await Promise.all([sum('alloc_objects'), sum('alloc_space')]);
  return { objects, bytes };
}

const RUNS = 3;   // разброс: сравниваются только прогоны, которые не перекрываются
const attempt = async <T>(n: number, run: () => Promise<T>): Promise<Runs<T>> => {
  const runs: T[] = [];
  try { for (let i = 0; i < n; i++) runs.push(await run()); } catch (e) { return { skipped: `прогон сценариев не удался: ${(e as Error).message}` }; }
  return { runs };
};

export async function measureRuns(goDir: string, module: string, postgres: boolean, url = process.env.SPEC_PG_URL): Promise<RunMetrics> {
  const spec = existsSync('spec') ? readdirSync('spec').filter(f => f.endsWith('.scenarios.yaml')).sort() : [];
  if (!spec.length || !existsSync(join(goDir, 'tests'))) { const skipped = 'нет тестов из сценариев'; return { scenarios: null, sql: { skipped }, memory: { skipped } }; }
  const hash = createHash('sha256');
  for (const f of spec) hash.update(f + '\0').update(readFileSync(join('spec', f))).update('\0');
  let target: URL | undefined;
  try { target = url && /^postgres(ql)?:/.test(url) ? new URL(url) : undefined; } catch { target = undefined; }
  const dir = mkdtempSync(join(tmpdir(), 'specscript-metrics-'));
  try {
    const sql = (): Promise<Runs<SqlCount>> | Runs<SqlCount> => !postgres ? { skipped: 'проект без Postgres' } : !url ? { skipped: 'нет SPEC_PG_URL: нужна отдельная база для тестов' }
      : !target?.hostname ? { skipped: 'SPEC_PG_URL — не адрес вида postgres://' } : attempt(RUNS, () => sqlRun(goDir, target!));
    // счёт, а не время: два прогона друг другу не мешают
    const [m, q] = await Promise.all([attempt(RUNS, () => memoryRun(goDir, module, dir)), sql()]);
    return { scenarios: hash.digest('hex'), sql: q, memory: m };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
