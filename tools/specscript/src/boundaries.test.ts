// node --test: граница «check прошёл ⇒ Go собирается и ничего не теряется». Не примеры из обращений, а весь класс:
// имена берутся из самого сгенерированного кода, изменения модели проверяются на базе с прежними записями.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..'), dirs: string[] = [];
const HAS_GO = spawnSync('go', ['version']).status === 0;
after(() => { if (!process.env.SPEC_KEEP) dirs.forEach(d => rmSync(d, { recursive: true, force: true })); });
const run = (dir: string, cmd: string, args: string[]) => { const r = spawnSync(cmd, args, { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 }); return { ok: r.status === 0, out: r.stdout + r.stderr }; };
const spec = (dir: string, ...args: string[]) => run(dir, process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...args]);
const HEAD = 'import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\nenum Actor { Clerk, System }\nenum St { Open, Done }\n';
const AGG = '@aggregate @initial(St.Open) @terminal(St.Done)', CLOSE = '@commands(Pay) interface C { @by(Actor.Clerk) @from(St.Open) @to(St.Done) Close(): void; }\n';
const setModel = (dir: string, model: string) => writeFileSync(join(dir, 'tsp/main.tsp'), HEAD + model);
function project(model: string, storage = 'postgres') {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-boundary-'));
  dirs.push(dir);
  for (const d of ['tsp', 'spec', 'go/impl', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), `project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: ${storage} }\napi: { kind: http }\n`);
  writeFileSync(join(dir, 'go/impl/effects.go'), 'package impl\n\nimport "specdev/t/domain"\n\nfunc Effects() domain.Effects { return domain.Effects{} }\n');
  writeFileSync(join(dir, 'go/go.mod'), `module specdev/t\n\ngo 1.24\n\nrequire specdev/specscript v0.0.0\n\nreplace specdev/specscript => ${join(TOOLS, 'runtime')}\n`);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), `title: t\nsections: { s: { title: Раздел } }\nscenarios:\n - { id: s/close, section: s, title: a, given: { Pay: { id: pay_1, status: Open } }, when: { Close: {}, by: Clerk }, then: { Pay: { status: Done } } }\n`);
  setModel(dir, model);
  return dir;
}
const step = (dir: string, ...args: string[]) => { const r = spec(dir, ...args); assert.ok(r.ok, r.out); return r.out; };

/** Локальные имена сгенерированного Go: переменные, параметры, пакеты. */
function generatedNames() {
  const names = new Set<string>(), ROOTS = ['../../examples/vetclinic/go/domain', '../lab/go/domain'];
  for (const root of ROOTS) for (const f of readdirSync(join(TOOLS, root), { recursive: true, encoding: 'utf8' }).filter(f => /zz_\w+\.go$/.test(f))) {
    const src = readFileSync(join(TOOLS, root, f), 'utf8'), code = src.replace(/\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|`[^`]*`/g, '');
    for (const m of code.matchAll(/([\w, ]+?)\s*:=/g)) for (const x of m[1].split(',')) names.add(x.trim().split(/\s+/).at(-1)!);
    for (const m of code.matchAll(/\bvar (\w+)/g)) names.add(m[1]);
    for (const m of code.matchAll(/\bfunc\b[^\n{]*/g)) for (const p of m[0].matchAll(/[(,]\s*(\w+)(?=[ ,])/g)) names.add(p[1]);
    for (const m of src.matchAll(/^\t(?:\w+ )?"[^"\n]*?(\w+)"$/gm)) names.add(m[1]);
  }
  // self, input… — имена языка: занять их модель не может; set<Поле> и ev<Событие>_ — от имён самих моделей
  return [...names].filter(n => /^[a-z]\w*$/.test(n) && !/^set[A-Z]|^ev[A-Z]|SortCols$|List(All|Rows)?$|^(sum|avg|med|t)[A-Z]/.test(n) && !['self', 'input', 'actor', 'now', 'item', 'in', 'true', 'false', 'null'].includes(n)).sort();
}

test('имена из сгенерированного Go — именами связей и @let: Go собирается', { skip: !HAS_GO }, () => {
  const names = generatedNames();
  for (const n of ['picked', 'err', 'cmpK', 'k0', 'after', 'res']) assert.ok(names.includes(n), `имя ${n} не найдено — проверка ослабла`);
  const own = ['id', 'status', 'num', 'pid'];
  const model = `@error model Bad {}
${AGG} @sample(#{ id: "pay_1", num: 1, pid: "pay_1"${names.map((_, i) => `, f${i}: "pay_1"`).join('')} })
model Pay { id: string; @status status: St; num: int64; pid: string; ${names.map((n, i) => `@ref(Pay, "${n}") f${i}: string;`).join(' ')} }
@commands(Pay) interface C { @by(Actor.Clerk, Actor.System) @from(St.Open) @to(St.Done) Close(): void;
${names.map((n, i) => `@by(Actor.Clerk) @from(St.Open) @guard("${n}.num > 1", Bad) @branch(#{ to: St.Done, set: #{ num: "${n}.num" }, invokes: #[#{ command: "${n}.Close", args: #{} }] }) R${i}(): void;`).join('\n')}
}
@views(Pay) interface V {
${names.map((n, i) => `@by(Actor.Clerk) @filter("${n}.num > 1") @page(5) @count @sortable("num") @orderBy("id") P${i}(): Pay[];
@by(Actor.Clerk) @guard("${n}q.num > 1", Bad) @filter("self.pid == input.q") @orderBy("${n}.num") O${i}(@ref(Pay, "${n}q") q: string): Pay[];`).join('\n')}
}
`;
  const lets = `@error model Bad {}
${AGG} @sample(#{ id: "pay_1", num: 1, pid: "pay_1" })
model Pay { id: string; @status status: St; num: int64; pid: string; @refs(Pay, "all") allIds: string[]; }
@commands(Pay) interface C { @by(Actor.Clerk) @from(St.Open) @to(St.Done) Close(): void;
${names.filter(n => !own.includes(n) && !n.endsWith('_') && n !== 'all').map((n, i) => `@by(Actor.Clerk) @from(St.Open) @let("${n}", "self.num + 1", "x") @guard("${n} > 1", Bad) @branch(#{ to: St.Done, set: #{ num: "${n}" } }) L${i}(): void;`).join('\n')}
}
@views(Pay) interface V {
${names.map((n, i) => `@by(Actor.Clerk) @guard("${n}.all(z, z.num > 1)", Bad) @filter("self.num > 1") @orderBy("id") M${i}(@refs(Pay, "${n}") q: string[]): Pay[];
@by(Actor.Clerk) @guard("!has(input.q) || ${n}.num > 1", Bad) @filter("self.num > 1") @orderBy("id") Z${i}(@ref(Pay, "${n}") q?: string): Pay[];`).join('\n')}
}
`;
  for (const m of [model, lets]) {
    const dir = project(m, 'memory').toString();
    step(dir, 'gen');
    run(join(dir, 'go'), 'go', ['mod', 'tidy']);
    const go = run(join(dir, 'go'), 'go', ['build', '-gcflags=-e', './domain/...']);
    assert.ok(go.ok, go.out.slice(0, 3000));
  }
});

const pay = (fields: string) => `model R { ${fields} }\n${AGG} @sample(#{ id: "pay_1" })\nmodel Pay { id: string; @status status: St; r?: R; }\n${CLOSE}`;

test('новое обязательное поле в необязательной структуре: evolve спрашивает значение, структура прежних записей не исчезает', () => {
  const dir = project(pay('b: int64;'));
  step(dir, 'gen');
  step(dir, 'evolve', '--write', 'init');
  setModel(dir, pay('a: int64; b: int64; c?: int64;'));   // новое — первым: раньше по нему одному судили, есть ли структура
  step(dir, 'gen');
  assert.match(readFileSync(join(dir, 'go/pg/zz_pay.go'), 'utf8'), /if r\.RA != nil \|\| r\.RB != nil \{/);
  const ask = spec(dir, 'evolve', '--write', 'a');
  assert.equal(ask.ok, false, ask.out);
  assert.match(ask.out, /backfill: \{ Pay\.r\.a: <SQL> \}/);
  assert.doesNotMatch(ask.out, /Pay\.r\.c/);   // необязательное — без вопроса
  writeFileSync(join(dir, 'migrations/next.yaml'), 'backfill: { Pay.r.a: "7" }\n');
  step(dir, 'evolve', '--write', 'a');
  assert.match(readFileSync(join(dir, 'migrations/0002_a.sql'), 'utf8'), /UPDATE pays SET r_a = 7 WHERE r_a IS NULL AND \(r_b IS NOT NULL\);/);
  // необязательное стало обязательным внутри структуры: колонка та же, но у прежних записей значения нет
  setModel(dir, pay('a: int64; b: int64; c: int64;'));
  step(dir, 'gen');
  assert.match(spec(dir, 'evolve').out, /Pay\.r\.c стало обязательным в структуре r/);
});

test('снимок миграций до 1.49.1 — без отметок структуры: сам по себе не изменение и без лишних вопросов', () => {
  const dir = project(pay('b: int64; n?: int64;')), snap = join(dir, 'migrations/snapshot.json');
  step(dir, 'gen');
  step(dir, 'evolve', '--write', 'init');
  const s = JSON.parse(readFileSync(snap, 'utf8'));
  assert.equal(s.rel.tables[0].columns.find((c: any) => c.name === 'r_b').struct, 'r');
  for (const t of s.rel.tables) for (const c of t.columns) delete c.struct;
  writeFileSync(snap, JSON.stringify(s));
  step(dir, 'evolve', '--check');
});

test('то, что Postgres или HTTP не примет, называет check, а не gen и не потеря данных', () => {
  const list = spec(project(pay('b: int64; tags: string[];')), 'check');
  assert.equal(list.ok, false);
  assert.match(list.out, /Pay\.r\.tags: список внутри структуры R/);
  assert.ok(spec(project(pay('b: int64; tags: string[];'), 'memory'), 'check').ok, 'в памяти список внутри структуры хранится');
  const params = (cmd: string, view = '') => spec(project(`model R { b: int64; }\nmodel Deep { n: int64; r: R; }\n${AGG} @sample(#{ id: "pay_1" })\nmodel Pay { id: string; @status status: St; b: int64; }
@commands(Pay) interface C { @by(Actor.Clerk) @from(St.Open) @to(St.Done) Close(${cmd}): void; }
@views(Pay) interface V { @by(Actor.Clerk) @filter("self.b > 0") @orderBy("id") L(${view}): Pay[]; }\n`, 'memory'), 'check').out;
  assert.match(params('r?: R'), /tsp\/main\.tsp:\d+:\d+: Pay\.Close\(r\): структура R параметром в запросе не поддержана/);
  assert.doesNotMatch(params('rs: R[]'), /список структур/, 'список структур из простых значений — в теле команды (1.63)');
  assert.match(params('rs: Deep[]'), /Pay\.Close\(rs\): список структур Deep: поле «r»/);
  assert.match(params('ns?: string[]'), /Pay\.Close\(ns\): необязательный список/);
  assert.match(params('', 'r: R'), /Pay\.L\(r\): структура R в строке запроса/);
  assert.match(params('', 'ns: int64[]'), /Pay\.L\(ns\): в строке запроса — только список строк/);
});
