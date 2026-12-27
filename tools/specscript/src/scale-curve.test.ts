// Число запросов от числа записей (D3 плана 1.70): scripts/measure-scale.ts. node --test src/scale-curve.test.ts
// Обычный прогон сходится с ожидаемым; лишнее чтение на каждую запись списка — нет, и названо место, где оно растёт.
// Полная кривая 1–1000 — отдельный шаг CI. Нужны Go и SPEC_PG_URL; базы свои.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const TOOLS = join(import.meta.dirname, '..');
const skip = spawnSync('go', ['version']).status !== 0 ? 'нет Go' : !process.env.SPEC_PG_URL ? 'нет SPEC_PG_URL' : false;
const pg = (suffix: string, ...a: string[]) => spawnSync(join(TOOLS, 'scripts/pg.sh'), a, { cwd: TOOLS, encoding: 'utf8', env: { ...process.env, SPEC_PG_SUFFIX: suffix } });

test('запросы растут как ожидается, лишнее чтение видно по числу и месту', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-curve-'));
  const measure = async (suffix: string, ...a: string[]) => {
    const db = pg(suffix), out = join(dir, `${suffix}.json`);
    assert.equal(db.status, 0, db.stderr);
    const p = spawn(process.execPath, ['scripts/measure-scale.ts', '--rounds', '1', '--sizes', '1,20', '--check', '--out', out, ...a], { cwd: TOOLS, env: { ...process.env, SPEC_PG_URL: db.stdout.trim() } });
    let err = '';
    p.stdout.resume();
    p.stderr.setEncoding('utf8').on('data', x => { err += x; });
    const code = await new Promise(ok => p.on('close', ok));
    return { code, err, report: JSON.parse(readFileSync(out, 'utf8')) };
  };
  try {
    const [usual, extra] = await Promise.all([measure('_curve'), measure('_curve_extra', '--ops', 'list', '--n-plus-one')]);
    assert.deepEqual([usual.code, usual.err], [0, '']);
    const growth = usual.report.growth.map((g: any) => [g.op, g.perRecord, g.place.replace(/ \(.*/, '')]);
    assert.deepEqual(growth, [['each', 1, 'Case.Retitle: вызов у каждой записи Task'], ['each', 1, 'Case.Retitle → Task.Annotate: сохранение Task'],
      ['repeat', 0.211, 'Case.RepeatTasks: id новой записи Task']]);   // id берутся всё большими пачками: на 20 записей — на 4 запроса больше, чем на одну
    assert.equal(extra.code, 1);
    assert.match(extra.err, /list, записей 20: запросов 26, ожидалось 6/);
    assert.deepEqual(extra.report.growth.map((g: any) => [g.op, g.perRecord, g.place]), [['list', 1, 'Task.TasksOfCase: отбор списка Task']]);
    assert.match(extra.report.growth[0].go, /^go\/pg\/zz_task\.go:\d+$/);
  } finally { rmSync(dir, { recursive: true, force: true }); for (const s of ['_curve_extra', '_curve']) pg(s, 'drop', TOOLS); }
});
