// node --test: сигнал команде specscript получает и программа, которую она запустила (M1 плана 1.82). Раньше команда завершалась сразу, а
// прогон продолжал работать без родителя.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';

const BIN = join(import.meta.dirname, '../bin/specscript.ts');
const childOf = (pid: number) => { try { return Number(execFileSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).split('\n')[0]) || undefined; } catch { return undefined; } };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async <T>(f: () => T | undefined | false, what: string): Promise<T> => { for (const end = Date.now() + 15_000; ;) { const x = f(); if (x) return x; assert.ok(Date.now() < end, what); await new Promise(r => setTimeout(r, 20)); } };

// запуск программы, после которого команда ещё 300 мс не возвращается к своему коду: сигнал приходит в самый неудобный момент
const SLOW = 'data:text/javascript,' + encodeURIComponent(`import cp from 'node:child_process'; import { syncBuiltinESMExports } from 'node:module';
const spawn = cp.spawn; cp.spawn = (...a) => { const c = spawn(...a); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300); return c; }; syncBuiltinESMExports();`);

for (const [when, load] of [['', []], [' сразу после запуска', ['--import', SLOW]]] as const) for (const [signal, code] of [['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]] as const) test(`${signal}${when}: программа завершена вместе с командой, код — не 0`, async () => {
  const p = spawn(process.execPath, [...load, BIN, 'lsp', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  try {
    const child = await until(() => childOf(p.pid!), 'программа запущена'), done = new Promise<number | null>(r => p.on('exit', r));
    p.kill(signal);
    assert.equal(await done, code);
    await until(() => !alive(child), 'программа завершена');
  } finally { p.kill('SIGKILL'); }
});
