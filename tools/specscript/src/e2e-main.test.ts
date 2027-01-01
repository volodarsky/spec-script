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
	"io"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"specdev/lab/app"
	"specdev/lab/domain"
	"specdev/lab/impl"
	"specdev/specscript/filert"
	"specdev/specscript/specrt"
)

func main() {
	cfg, err := app.FromEnv(os.Getenv)
	if err != nil { panic(err) }
	var pool *pgxpool.Pool
	opt := app.Options{
		Resources: app.Resources{Documents: &filert.Mem{}}, // обязательное хранилище — в памяти
		ActorRoutes: impl.Routes, Policy: specrt.AllowAll,
		Files: func(up *filert.Uploads) { 
			up.Spaces["documents"].Keep = time.Hour
			up.Spaces["previews"].Scan = func(context.Context, filert.Upload, io.Reader) (filert.Verdict, error) { return filert.Clean(), nil }
		},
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
// как вызвать маршруты, которые пишет проект; ожидания — из сценариев команды
const ROUTES = `const color = { status: 204, request: a => ({ body: new URLSearchParams({ color: a.args.color }) }) };
export default { routes: {
  'POST /labels/{id}/recolor': color, 'PUT /labels/{id}/color': color,
  'GET /healthz': { scenario: 'label/recolor', check: async c => { const r = await c.request({ as: null }); c.expect('готов без участника', r.status, 200); c.expect('тела нет', r.bytes.length, 0); } },
  'GET /docs': { scenario: 'label/recolor', check: async c => { c.expect('книги в сборке нет', (await c.request({ as: null })).status, 404); } },
} };
`;

test('e2e --main: календарь в given; участник, которого заводит вход; управляемые часы; маршруты проекта', { skip: !docker && 'нет Docker и SPEC_PG_URL' }, async () => {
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
    const run = (...ids: string[]) => cli(['--main', './cmd/lab', ...ids.flatMap(x => ['--scenario', x])]);
    const cli = (args: string[]) => new Promise<{ d: any; err: string }>(res => {
      const p = spawn(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--json', ...args], { cwd: root, env: { ...process.env, SPEC_TOOLS: TOOLS } }); let out = '', err = '';
      p.stdout.setEncoding('utf8').on('data', d => { out += d; }); p.stderr.setEncoding('utf8').on('data', d => { err += d; }); p.on('close', () => res({ d: JSON.parse(out), err }));
    });
    writeFileSync(join(root, 'routes.ts'), ROUTES);
    const profile = join(root, 'profile.yaml'), own = readFileSync(profile, 'utf8');
    writeFileSync(profile, `${own}\ne2e:\n  required:\n    Label.Recolor: { http-main-routes: all }\n`);
    const a = await run('main/year', 'main/seen');
    assert.ok(a.d.result, JSON.stringify(a.d.diagnostics) + a.err.slice(-3000));
    assert.deepEqual(a.d.result.scenarios.map((s: any) => [s.id, s.status]), [['main/seen', 'passed'], ['main/year', 'passed']], JSON.stringify(a.d.diagnostics) + a.err.slice(-3000));

    // часы, проходы таймеров и файлы — у прогона: сценарии идут на штатном сервере так же, как на тестовом
    const b = await run('time/close-at', 'paper/add-draft', 'label/recolor');
    assert.deepEqual(b.d.result.environment.clock, 'controlled');
    assert.deepEqual(b.d.result.scenarios.filter((x: any) => x.status !== 'passed' && x.status !== 'not_applicable').map((x: any) => [x.id, x.status, x.reason]), [], b.err.slice(-3000));

    // маршруты проекта: команда — её сценариями, остальное — своей проверкой; обязательная проверка пройдена
    const c = await cli(['--main', './cmd/lab', '--routes', 'routes.ts', '--report-dir', 'out/e2e-routes']), of = (x: any) => Object.fromEntries(x.d.result.scenarios.map((r: any) => [r.id, r.status]));
    assert.equal(c.d.result.outcome.status, 'passed', JSON.stringify(c.d.diagnostics) + c.err.slice(-3000));
    assert.deepEqual(c.d.result.scenarios.filter((x: any) => x.status !== 'passed').map((x: any) => [x.id, x.status, x.reason]), []);
    assert.equal(of(c)['label/recolor~put-labels-id-color'], 'passed');
    assert.equal(of(c)['label/recolor-color~put-labels-id-color'], 'passed');
    assert.equal(of(c)['label/recolor~get-healthz'], 'passed');

    // сломан один ручной маршрут: сценарии по сгенерированным идут, а прикладная проверка красная — с причиной, операцией и командой повтора
    const impl = join(root, 'go/impl/routes.go');
    writeFileSync(impl, readFileSync(impl, 'utf8').replace('Color: r.FormValue("color")', 'Color: r.PathValue("color")'));
    const d = await cli(['--main', './cmd/lab', '--routes', 'routes.ts', '--report-dir', 'out/e2e-routes']), must = d.d.result.outcome.reasons.find((r: any) => r.code === 'e2e.required');
    assert.equal(d.d.result.outcome.status, 'failed');
    assert.equal(must.check, 'Label.Recolor на слое http-main-routes');
    assert.match(must.message, /label\/recolor~put-labels-id-color — не совпал.*повторить: npx specscript e2e --http --main \.\/cmd\/lab --routes routes\.ts --scenario label\/recolor~/);
    assert.match(readFileSync(join(root, 'out/e2e-routes/e2e.html'), 'utf8'), /href="#operation=Label\.Recolor"/);

    // маршрут объявлен, а проверки нет — «проверено не полностью», обязательная операция — ошибка
    writeFileSync(join(root, 'routes.ts'), 'export default { routes: {} };\n');
    const e = await cli(['--main', './cmd/lab', '--routes', 'routes.ts']);
    assert.ok(Object.values(of(e)).every(x => x === 'skipped'));
    assert.match(e.d.result.outcome.reasons.find((r: any) => r.code === 'e2e.required').message, /нет проверки в routes\.ts/);
    // main без signal.NotifyContext: SIGTERM обрывает запросы — прогон об этом говорит
    assert.ok(a.d.diagnostics.some((x: any) => /SIGTERM не обработан/.test(x.message)));

    // база изменила исходные данные: сбой назван до запуска команды — запись и поле, без значений
    writeFileSync(join(root, 'migrations/9998_spoil.sql'), `CREATE FUNCTION lab.spoil() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.name := 'секрет'; RETURN NEW; END $$;
CREATE TRIGGER spoil BEFORE INSERT ON lab.label FOR EACH ROW EXECUTE FUNCTION lab.spoil(); ALTER TABLE lab.label ENABLE ALWAYS TRIGGER spoil;\n`);
    const f = await cli(['--http', '--scenario', 'label/by-name']), text = JSON.stringify(f.d);
    assert.equal(f.d.result.scenarios[0].status, 'error');
    assert.match(f.d.result.scenarios[0].reason, /в базе не то, что в given: Label \S+: name; Label \S+: name/);
    assert.ok(!text.includes('секрет'));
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
