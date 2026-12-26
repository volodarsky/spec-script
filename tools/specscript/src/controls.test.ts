// Контрольные поломки (D2 плана 1.70): в копии проекта ломается сам код — потеряно событие, снята блокировка, искажён ответ HTTP,
// пропущена миграция. Каждую поломку обязана заметить своя проверка проекта, а исправный проект — пройти все.
// Нужны Go и SPEC_PG_URL (у каждой копии — своя схема). node --test src/controls.test.ts
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { CORPUS } from './support/corpus.ts';
import { project } from './support/matrix.ts';

const TOOLS = join(import.meta.dirname, '..'), pg = process.env.SPEC_PG_URL;
const skip = spawnSync('go', ['version']).status !== 0 ? 'нет Go' : !pg ? 'нет SPEC_PG_URL' : false;
const root = mkdtempSync(join(tmpdir(), 'specscript-controls-')), base = join(root, 'base');
after(() => rmSync(root, { recursive: true, force: true }));

const run = (cwd: string, cmd: string, args: string[], env: NodeJS.ProcessEnv = {}) => new Promise<{ ok: boolean; out: string }>(done => {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env } });
  let out = '';
  for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', x => { out += x; });
  p.on('close', code => done({ ok: code === 0, out }));
});
const cli = async (dir: string, ...args: string[]) => { const r = await run(dir, process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...args]); assert.ok(r.ok, `${args.join(' ')}: ${r.out}`); };

// проверки проекта — те, что запускает verify; у прогонов одной копии схема общая, поэтому они идут по очереди
type Check = 'сценарии' | 'сценарии по HTTP' | 'сценарии на Postgres' | 'хранилище';
const CHECKS: Record<Check, [string, NodeJS.ProcessEnv]> = {
  сценарии: ['./tests', { SPEC_PG_URL: '', SPEC_VIA: '' }], 'сценарии по HTTP': ['./tests', { SPEC_PG_URL: '', SPEC_VIA: 'http' }],
  'сценарии на Postgres': ['./tests', { SPEC_VIA: '' }], хранилище: ['./pg', { SPEC_VIA: '' }],
};
type Break = { name: string; edit: (dir: string) => void; caught: Partial<Record<Check, RegExp>> };   // caught — кто заметил и что сказал; остальные молчат
const swap = (file: string, from: string, to: string) => (dir: string) => {
  const path = join(dir, 'go', file), text = readFileSync(path, 'utf8');
  assert.equal(text.split(from).length, 2, `${file}: «${from}» должно встретиться один раз`);
  writeFileSync(path, text.replace(from, () => to));
};
const all = (out: RegExp) => ({ сценарии: out, 'сценарии по HTTP': out, 'сценарии на Postgres': out });
const answer = (edit: Break['edit'], name: string, out: RegExp): Break => ({ name: `ответ HTTP: ${name}`, edit, caught: { 'сценарии по HTTP': out } });

const BREAKS: Break[] = [
  { name: 'исправный проект', edit: () => {}, caught: {} },
  { name: 'событие не публикуется', edit: swap('domain/cases/zz_commands.go', 'out.Events = append(out.Events, specrt.Event{Name: "TaskAdded"', '_ = append(out.Events, specrt.Event{Name: "TaskAdded"'), caught: all(/add_ok/) },
  { name: 'событие не дошло до outbox', edit: swap('pg/zz_store.go', 'FROM unnest(', 'FROM (SELECT WHERE false) none, unnest('), caught: { 'сценарии на Postgres': /add_ok/ } },
  { name: 'запись читается без блокировки', edit: swap('pg/zz_case.go', 'query += " FOR UPDATE"', 'query += ""'), caught: { хранилище: /TestGetLocks\/Case[\s\S]*Case прочитан без блокировки/ } },
  answer(swap('api/zz_case.go', 'x.Total,', 'x.Total + 1,'), 'другое значение', /add_ok/),
  answer(swap('api/zz_case.go', '`json:"total"`', '`json:"sum"`'), 'другое имя поля', /add_ok/),
  answer(swap('api/zz_case.go', 'writeTask(w, http.StatusCreated, n)', '_ = n\n\t\t\tspecrt.WriteJSON(w, http.StatusCreated, struct{}{})'), 'пустое тело', /add_ok[\s\S]*ответ на команду/),
  answer(swap('api/zz_case.go', '\t\twriteCase(w, http.StatusOK, x)\n\t}\n}\n\n// cmdAddTask', '\t\tx.Status = "Open"\n\t\twriteCase(w, http.StatusOK, x)\n\t}\n}\n\n// cmdAddTask'), 'запись до команды', /case_close[\s\S]*ответ на команду/),
  answer(swap('api/zz_case.go', '\t\twriteCase(w, http.StatusOK, x)\n\t}\n}\n\n// cmdAddTask', '\t\twriteCase(w, http.StatusAccepted, x)\n\t}\n}\n\n// cmdAddTask'), 'другой код', /case_close/),
  answer(swap('api/zz_case.go', '\tw.Header().Set("ETag", specrt.ETag(x.Version))\n', ''), 'нет версии в ETag', /case_close[\s\S]*ответ на команду/),
  { name: 'миграция пропущена', edit: dir => rmSync(join(dir, 'migrations', readdirSync(join(dir, 'migrations')).find(f => /^0002_/.test(f))!)), caught: { хранилище: /есть в модели, нет после миграций: column cases\.extra/ } },
];

before(async () => {
  if (skip) return;
  const c = CORPUS.find(x => x.id === 'creates')!, main = join(base, 'tsp/main.tsp');
  // Task — без начального статуса: его создаёт только команда дела; тестам хранилища всё равно нужен образец
  project(base, { ...c, model: c.model.replace('@aggregate @initial(TS.New) ', '@aggregate ') }, 'kind: postgres, schema: controls_base');
  assert.doesNotMatch(readFileSync(main, 'utf8'), /@initial\(TS/);
  await cli(base, 'gen');
  await cli(base, 'evolve', '--write', 'init');
  // второе изменение модели — чтобы было что пропустить
  const text = readFileSync(main, 'utf8');
  writeFileSync(main, text.replace('ownerId: string; total: int64;', 'ownerId: string; total: int64; extra?: string;'));
  assert.notEqual(readFileSync(main, 'utf8'), text);
  await cli(base, 'evolve', '--write', 'extra');
  await cli(base, 'gen');
  assert.ok((await run(join(base, 'go'), 'go', ['mod', 'tidy'])).ok);
});

test('каждую поломку замечает своя проверка, исправный проект проходит все', { skip, concurrency: 4 }, async t => {
  await Promise.all(BREAKS.map((b, i) => t.test(b.name, async () => {
    const dir = join(root, String(i)), schema = `controls_${i}`;
    cpSync(base, dir, { recursive: true, verbatimSymlinks: true });
    for (const f of readdirSync(join(dir, 'go'), { recursive: true, encoding: 'utf8' })) if (f.endsWith('.go')) {
      const path = join(dir, 'go', f), text = readFileSync(path, 'utf8');
      // m_chain, m_model, m_twice — схемы теста миграций: база одна на все копии
      writeFileSync(path, text.replaceAll('controls_base', schema).replaceAll('"m_', `"m${i}_`));
    }
    b.edit(dir);
    for (const [check, [pkg, env]] of Object.entries(CHECKS) as [Check, [string, NodeJS.ProcessEnv]][]) {
      const r = await run(join(dir, 'go'), 'go', ['test', '-count=1', pkg], env), want = b.caught[check];
      assert.doesNotMatch(r.out, /\[build failed\]/, r.out);
      assert.equal(r.ok, !want, `${check}: ${want ? 'поломка не замечена' : r.out.slice(-1500)}`);
      if (want) assert.match(r.out, want, check);
    }
  })));
});
