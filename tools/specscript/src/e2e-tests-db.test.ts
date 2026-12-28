// e2e --tests postgres: своя база у каждого прогона, исходная не тронута, уборка при прерывании и убитом прогоне.
// Нужны Go и Postgres (SPEC_PG_URL или Docker). node --test src/e2e-tests-db.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TOOLS = join(import.meta.dirname, '..'), VET = join(TOOLS, '../../examples/vetclinic'), ok = (c: string, a: string[]) => spawnSync(c, a, { stdio: 'ignore' }).status === 0;
const skip = !ok('go', ['version']) ? 'нет Go' : !process.env.SPEC_PG_URL && !ok('docker', ['info']) ? 'нет Postgres' : false;
const PROBE = `package main

import (
  "context"
  "fmt"
  "os"

  "github.com/jackc/pgx/v5"
)

func main() {
  ctx := context.Background()
  c, err := pgx.Connect(ctx, os.Args[1])
  if err == nil {
    for _, q := range os.Args[2:] {
      rows, e := c.Query(ctx, q)
      if e == nil {
        for rows.Next() { v, _ := rows.Values(); fmt.Println(v...) }
        e = rows.Err()
      }
      if e != nil { err = e; break }
    }
  }
  if err != nil { fmt.Fprintln(os.Stderr, err); os.Exit(1) }
}
`;

test('e2e --tests postgres: исходная база цела, прогоны не делят базу, прерванный и убитый прибирают за собой', { skip }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-tests-db-')), env = { ...process.env, SPEC_TOOLS: TOOLS };
  const admin = process.env.SPEC_PG_URL || execFileSync(join(TOOLS, 'scripts/pg.sh'), { encoding: 'utf8' }).trim(), own = `spec_trust_${process.pid}`, role = `${own}_reader`;
  const at = (db: string, user?: string) => { const u = new URL(admin); u.pathname = `/${db}`; if (user) { u.username = user; u.password = 'x'; } return String(u); };
  cpSync(VET, dir, { recursive: true, filter: p => !/\/(node_modules|web|html)(\/|$)/.test(p.slice(VET.length)) });
  symlinkSync(join(VET, 'node_modules'), join(dir, 'node_modules'), 'dir');
  writeFileSync(join(dir, 'go/go.mod'), readFileSync(join(dir, 'go/go.mod'), 'utf8').replaceAll('../../../tools/specscript/runtime', join(TOOLS, 'runtime')));
  mkdirSync(join(dir, 'go/cmd/probe')); writeFileSync(join(dir, 'go/cmd/probe/main.go'), PROBE);
  const probe = join(dir, 'probe');
  execFileSync('go', ['build', '-o', probe, './cmd/probe'], { cwd: join(dir, 'go') });
  const sql = (url: string, ...q: string[]) => execFileSync(probe, [url, ...q], { encoding: 'utf8' }).trim();
  t.after(() => { try { sql(admin, `DROP DATABASE IF EXISTS ${own} WITH (FORCE)`, `DROP ROLE IF EXISTS ${role}`); } finally { rmSync(dir, { recursive: true, force: true }); } });
  sql(admin, `CREATE DATABASE ${own}`, `CREATE ROLE ${role} LOGIN PASSWORD 'x' NOCREATEDB`);
  sql(at(own), 'CREATE TABLE control (x int)', 'INSERT INTO control VALUES (7)');
  // имена баз всех прогонов: номер процесса — в id прогона
  const bases = (pid: number) => sql(admin, `SELECT datname FROM pg_database WHERE datname LIKE 'spec\\_e2e\\_${pid}\\_%'`).split('\n').filter(Boolean);
  const start = (url: string, ...a: string[]) => {
    const p = spawn(process.execPath, [join(TOOLS, 'src/e2e.ts'), 'out/model.ir.json', ...a, '--json'], { cwd: dir, env: { ...env, SPEC_PG_URL: url } });
    let out = ''; p.stdout.setEncoding('utf8').on('data', b => { out += b; }); p.stderr.resume();
    return { p, done: new Promise<{ code: number | null; out: any }>(res => p.on('close', code => res({ code, out: out ? JSON.parse(out) : undefined }))) };
  };
  const pay = ['--scenario', 'inv/pay-part', '--scenario', 'inv/pay-zero'];
  const until = async (f: () => boolean, what: string) => { for (const end = Date.now() + 60_000; !f();) { assert.ok(Date.now() < end, what); await new Promise(r => setTimeout(r, 100)); } };

  // два режима одновременно от одной исходной базы и учётная запись без права создавать базы
  const [a, b, c] = await Promise.all([start(at(own), '--tests', 'postgres', ...pay), start(at(own), '--tests', 'postgres-http', ...pay), start(at(own, role), '--tests', 'postgres', ...pay)].map(x => x.done));
  for (const x of [a, b]) assert.deepEqual([x.code, x.out.result.scenarios.map((s: any) => s.status), x.out.result.run.cleanup], [0, ['passed', 'passed'], { status: 'done' }], JSON.stringify(x.out.diagnostics));
  assert.notEqual(a.out.result.run.id, b.out.result.run.id);
  assert.deepEqual([c.code, c.out.diagnostics[0].code, c.out.result.run.cleanup.status], [1, 'e2e.environment', 'done']);
  assert.match(c.out.diagnostics[0].message, /CREATEDB/);

  // прерван и убит посреди работы: база уже создана
  const cut = start(at(own), '--tests', 'postgres'), dead = start(at(own), '--tests', 'postgres');
  await Promise.all([[cut, 'SIGINT'], [dead, 'SIGKILL']].map(async ([x, signal]: any) => { await until(() => bases(x.p.pid).length === 1, 'база прогона не появилась'); x.p.kill(signal); }));
  const stopped = await cut.done; await dead.done;
  assert.deepEqual([stopped.code !== 0, stopped.out.result.run.interrupted, stopped.out.result.run.cleanup], [true, true, { status: 'done' }]);
  assert.deepEqual(bases(cut.p.pid!), []);
  await until(() => !bases(dead.p.pid!).length, 'база убитого прогона осталась');
  assert.equal(sql(at(own), "SELECT x, (SELECT count(*) FROM pg_tables WHERE schemaname = 'public') FROM control"), '7 1');
});
