// Штатный сервер (e2e --main) на проекте с производственным календарём и входом по заголовкам: issues #31–#33.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const TOOLS = resolve(import.meta.dirname, '..'), LAB = resolve(TOOLS, '../lab');
const docker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0 || !!process.env.SPEC_PG_URL;
// точка входа заводит участника, которого не знает: запись видна как событие
const MAIN = `package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"specdev/lab/app"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/specscript/filert"
)

func main() {
	cfg, err := app.FromEnv(os.Getenv)
	if err != nil { panic(err) }
	var pool *pgxpool.Pool
	opt := app.Options{
		Resources: app.Resources{Documents: &filert.Mem{}}, // обязательное хранилище — в памяти
		ActorRoutes: impl.Routes,
		Files: func(up *filert.Uploads) { up.Spaces["documents"].Keep = time.Hour },
		Setup: func(_ context.Context, db *pgxpool.Pool, _ *domain.Service) error { pool = db; return nil },
		Wrap: func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if id := r.Header.Get("X-Actor-Id"); id != "" {
					if _, err := pool.Exec(r.Context(), "INSERT INTO outbox (name, aggregate, aggregate_id, data) SELECT 'StaffSeen', 'Staff', $1, '{}' WHERE NOT EXISTS (SELECT 1 FROM TABLE_STAFF WHERE COLUMN_STAFF = $1)", id); err != nil { panic(err) }
				}
				next.ServeHTTP(w, r)
			})
		},
	}
	if err := app.Run(context.Background(), slog.Default(), cfg, impl.Effects(), opt); err != nil { panic(err) }
}
`;

test('e2e --main: календарь в given; участник, которого заводит вход', { skip: !docker && 'нет Docker и SPEC_PG_URL' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-main-')), root = join(dir, 'tools/lab');
  try {
    cpSync(LAB, root, { recursive: true, filter: p => !/\/(node_modules|html)(\/|$)/.test(p.slice(LAB.length)) });
    symlinkSync(TOOLS, join(dir, 'tools/specscript'), 'dir'); mkdirSync(join(root, 'node_modules/@specdev'), { recursive: true }); symlinkSync(TOOLS, join(root, 'node_modules/@specdev/specscript'), 'dir');
    mkdirSync(join(root, 'go/cmd/lab'), { recursive: true });
    writeFileSync(join(root, 'go/cmd/lab/main.go'), MAIN.replace('TABLE_STAFF', 'staff').replace('COLUMN_STAFF', 'employee_id'));
    const spec = join(root, 'spec/case.scenarios.yaml');
    writeFileSync(spec, readFileSync(spec, 'utf8').replace('  - id: tasks/of-case\n', `  - id: main/seen
    section: main
    title: Читает сотрудник, записи которого нет
    given: { Case: { status: Open }, Task: { id: task_11, status: New } }
    query: { TasksOfCase: { caseId: case_1 }, by: Clerk, as: "7" }
    then: { ids: [task_11] }

  - id: main/year
    section: main
    title: Календарь среди исходных данных, итог от времени не зависит
    given: { WorkCalendar: { id: "2026", status: Active, holidays: [2026-11-04] }, Case: { status: Open }, Task: { id: task_11, status: New } }
    query: { TasksOfCase: { caseId: case_1 }, by: Clerk }
    then: { ids: [task_11] }

  - id: tasks/of-case\n`));
    const run = (...ids: string[]) => new Promise<{ d: any; err: string }>(res => {
      const p = spawn(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--main', './cmd/lab', '--json', ...ids.flatMap(x => ['--scenario', x])], { cwd: root, env: { ...process.env, SPEC_TOOLS: TOOLS } }); let out = '', err = '';
      p.stdout.setEncoding('utf8').on('data', d => { out += d; }); p.stderr.setEncoding('utf8').on('data', d => { err += d; }); p.on('close', () => res({ d: JSON.parse(out), err }));
    });
    const a = await run('main/year', 'main/seen');
    assert.deepEqual(a.d.result.scenarios.map((s: any) => [s.id, s.status]), [['main/seen', 'passed'], ['main/year', 'passed']], JSON.stringify(a.d.diagnostics) + a.err.slice(-3000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('сбой подготовки на стенде: в причине — место и текст t.Fatal, даже если ответ пришёл раньше журнала', async () => {
  const cwd = process.cwd();
  process.chdir(LAB);   // модуль при загрузке читает profile.yaml проекта
  try {
    const { Peer } = await import('./e2e-process.ts');
    const code = `const { writeSync } = require('fs'); process.stdin.once('data', () => { writeSync(3, '{"failed":"подготовка или наблюдение оборвались"}\\n'); setTimeout(() => console.log('=== RUN\\n    zz_e2e_test.go:12: ERROR: нет колонки "id" (SQLSTATE 42703)\\n--- FAIL: сценарий'), 60); })`;
    const p = new Peer('стенд', process.execPath, ['-e', code], cwd, process.env);
    await assert.rejects(p.ask({ Op: 'given' }), /^\w*Error: стенд: подготовка или наблюдение оборвались: zz_e2e_test\.go:12: ERROR: нет колонки "id" \(SQLSTATE 42703\)$/);
    await p.stop();
  } finally { process.chdir(cwd); }
});
