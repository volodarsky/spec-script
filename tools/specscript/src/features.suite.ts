// Конструкции языка end-to-end на маленьком проекте во временном каталоге: модель -> IR -> симулятор (check) -> Go (сборка).
// node --test src/features.suite.ts   (все тесты одним процессом; npm test — шардами src/features-N.test.ts; go build — если go есть в PATH)

import { readingDocs } from './dictionary-texts.ts';
import { test as nodeTest, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, readdirSync, rmSync, existsSync, cpSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Ajv } from 'ajv';
import { parse as parseYaml } from 'yaml';
import { writeMark } from './generation.ts';
import { canonInt } from './bigint.ts';
import { celValue, DEFAULT_AT, loadIR, loadScenarios } from './lib.ts';
import { commandPlan, planProblems, type CommandPlan } from './exec-plan.ts';
import { checkCoverage } from './coverage/checks.ts';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..');
// Шарды (npm test: src/features-N.test.ts — процессы параллельно). Тестовая база — у каждого шарда своя: адрес — база
// контейнера scripts/pg.sh (localhost, порт SPEC_PG_PORT или 55439) — шард берёт свою (SPEC_PG_SUFFIX), тесты делятся
// по кругу. Иначе (свой адрес, CI) — база одна: тесты с Postgres (SPEC_PG_URL, --postgres, verify, проекты
// storage: postgres) — все в шарде 0, по одному, а в других шардах адрес заменён заведомо нерабочим: тест, который всё
// же пошёл в базу, падает (его надо отнести к Postgres), а не мешает соседу и не пропускает Postgres молча. Режим
// выбирается только по адресу — одинаково во всех шардах. Без SPEC_TEST_SHARDS (node --test src/features.suite.ts) — все
// тесты в одном процессе.
const SHARDS = Number(process.env.SPEC_TEST_SHARDS ?? 1), SHARD = Number(process.env.SPEC_TEST_SHARD ?? 0);
const USES_PG = /SPEC_PG_URL|--postgres|'verify'|kind: postgres/;   // и проекты на Postgres: их Go-тесты идут в базу
const OWN_PG = SHARDS > 1 && !!process.env.SPEC_PG_URL && (() => {
  const u = new URL(process.env.SPEC_PG_URL!);
  return (u.hostname === 'localhost' || u.hostname === '127.0.0.1') && u.port === (process.env.SPEC_PG_PORT ?? '55439');
})();
if (OWN_PG) {
  const r = spawnSync(join(TOOLS, 'scripts/pg.sh'), { cwd: TOOLS, encoding: 'utf8', env: { ...process.env, SPEC_PG_SUFFIX: `_t${SHARD}` } });
  if (r.status !== 0) throw new Error(`шард ${SHARD}: своя база Postgres не создана: ${r.stderr}`);
  process.env.SPEC_PG_URL = r.stdout.trim();
} else if (SHARDS > 1 && SHARD > 0 && process.env.SPEC_PG_URL) process.env.SPEC_PG_URL = 'postgres://not-in-this-shard@127.0.0.1:1/none?sslmode=disable';
let order = 0;
const test = ((name: string, ...rest: any[]) => {
  const pg = USES_PG.test(String(rest.at(-1)));
  const shard = SHARDS < 2 ? 0 : OWN_PG ? order++ % SHARDS : pg ? 0 : 1 + (order++ % (SHARDS - 1));
  if (shard !== SHARD) return;
  return (nodeTest as any)(name, ...rest);
}) as typeof nodeTest;
const BIN = join(TOOLS, 'bin', 'specscript.ts');
const HAS_GO = spawnSync('go', ['version']).status === 0;
// На время перехода (этап 3, D4) каждое выражение каждой модели разбирают оба разбора: расхождение — ошибка модели.
process.env.SPECSCRIPT_DUAL_PARSE ??= '1';

const dirs: string[] = [];
after(() => { if (!process.env.SPEC_KEEP) for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

// проект: profile.yaml, tsp/main.tsp, spec/main.scenarios.yaml; @specdev/specscript — ссылкой на эти инструменты
function project(model: string, scenarios: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-features-'));
  dirs.push(dir);
  for (const d of ['tsp', 'spec', 'go', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi: { kind: http }\n');
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\n\n${model}`);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), scenarios);
  mkdirSync(join(dir, 'go/impl'));
  writeFileSync(join(dir, 'go/impl/effects.go'), 'package impl\n\nimport "specdev/t/domain"\n\nfunc Effects() domain.Effects { return domain.Effects{} }\n');
  writeFileSync(join(dir, 'go/go.mod'), `module specdev/t\n\ngo 1.24\n\nrequire specdev/specscript v0.0.0\n\nreplace specdev/specscript => ${join(TOOLS, 'runtime')}\n`);
  return dir;
}
const sh = (dir: string, cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { cwd: dir, encoding: 'utf8' });
  return { ok: r.status === 0, status: r.status, out: `${r.stdout}${r.stderr}` };
};
const specscript = (dir: string, ...args: string[]) => sh(dir, process.execPath, [BIN, ...args]);
// весь сгенерированный Go одной строкой (для проверок текста)
const goText = (dir: string): string => {
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.go') ? [join(d, e.name)] : []);
  return walk(join(dir, 'go')).map(f => readFileSync(f, 'utf8')).join('\n');
};
// Go: сборка и тесты из сценариев (в памяти). Зависимости — из кеша модулей (без сети); нет их — Go не проверяется.
// -p 1: пакеты делят одну базу (SPEC_PG_URL) и каждый очищает схему — параллельный запуск сносит данные соседа.
function goTest(dir: string) {
  if (!HAS_GO) return;
  const env = { ...process.env, GOPROXY: 'off', GOFLAGS: '-mod=mod' };
  const tidy = spawnSync('go', ['mod', 'tidy'], { cwd: join(dir, 'go'), encoding: 'utf8', env });
  if (tidy.status !== 0) return;
  const r = spawnSync('go', ['test', '-p', '1', '-count=1', './...'], { cwd: join(dir, 'go'), encoding: 'utf8', env });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
}
// Испорченная реализация в стенде (только тесты расхождений): Go от другой модели под отметкой текущей — как будто
// полная генерация дала этот код. У CLI обхода проверки актуальности нет: устаревший Go — parity.snapshot.
function forgeMark(dir: string) {
  writeMark(loadIR(join(dir, 'out/model.ir.json')), join(dir, 'go'), parseYaml(readFileSync(join(dir, 'profile.yaml'), 'utf8')));
}
const SCEN = (body: string) => `title: t\nsections: { s: { title: Раздел } }\nscenarios:\n${body}`;

test('представление: необязательный boolean-параметр — *bool из строки запроса', () => {
  const dir = project(`
enum Actor { Clerk, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1", archived: false })
model Item { id: string; @status status: S; archived: boolean; }
@views(Item)
interface ItemViews {
  @by(Actor.Clerk) @filter("!has(input.archived) || self.archived == input.archived")
  Items(archived?: boolean, q?: string): Item[];
}
`, `title: t
sections: { s: { title: Раздел } }
scenarios:
  - id: items/all
    section: s
    title: без параметра — все
    given: { Item: [{ id: c-1, status: Active, archived: false }, { id: c-2, status: Active, archived: true }] }
    query:
      Items: {}
      by: Clerk
    then: { ids: [c-1, c-2] }
  - id: items/archived
    section: s
    title: archived = true
    given: { Item: [{ id: c-1, status: Active, archived: false }, { id: c-2, status: Active, archived: true }] }
    query:
      Items: { archived: true }
      by: Clerk
    then: { ids: [c-2] }
`);
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  assert.match(goText(dir), /in\.Archived, err = q\.OptBool\("archived"\)/);
  goTest(dir);
});

const COMMON = `
enum Actor { Clerk, System }
enum S { Active }
@error model HasUsers {}
`;

const CLI_MODEL = COMMON + `
// Текст для читателя
@aggregate @initial(S.Active) @terminal()
@sample(#{id:"n-1",amount:6000})
model Note {id:string; @status status:S; @scale(2) amount:int64;}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("self.amount > 0", HasUsers)
  Edit():void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("self.amount > 0", HasUsers)
  Copy():void;
}
`;
const CLI_SCEN = SCEN(` - id: note/edit
   section: s
   title: Проверка
   given: {Note: {id: n-1, status: Active, amount: 60.00}} # сумма
   when: {Edit: {}, by: Clerk}
   then: {Note: {amount: 60.00}}
`);
const REPORT_SCHEMA = JSON.parse(readFileSync(join(TOOLS, 'docs/cli-report-v1.schema.json'), 'utf8'));
const validateReport = new Ajv().compile(REPORT_SCHEMA);
// Только для тестов: у диагностики и координат нет полей, не описанных в схеме.
const strictSchema = structuredClone(REPORT_SCHEMA);
strictSchema.definitions.diagnostic.additionalProperties = false;
strictSchema.definitions.diagnostic.properties.location.additionalProperties = false;
const validateStrict = new Ajv().compile(strictSchema);
function jsonCLI(dir: string, ...args: string[]) {
  const result = specscript(dir, ...args, '--json');
  const doc = JSON.parse(result.out);
  assert.equal(validateReport(doc), true, JSON.stringify(validateReport.errors));
  assert.equal(validateStrict(doc), true, JSON.stringify(validateStrict.errors));
  assert.equal(doc.command, args[0]);
  assert.equal(doc.strict, args.includes('--strict'));
  for (const severity of ['error', 'warning'])
    assert.equal(doc.summary[severity + 's'], doc.diagnostics.filter((d: any) => d.severity === severity).length);
  assert.equal(result.status, doc.ok ? 0 : 1, result.out);
  return doc;
}

test('ir --json: в stdout только отчёт; ошибка модели не подменяет снимок', () => {
  const dir = project(CLI_MODEL, 'scenarios: [');
  const file = join(dir, 'out/model.ir.json');
  const doc = jsonCLI(dir, 'ir');
  assert.ok(doc.ok, JSON.stringify(doc));
  const before = readFileSync(file, 'utf8');
  assert.equal(JSON.parse(before).irVersion, 1);
  assert.ok(jsonCLI(dir, 'ir', 'tsp/main.tsp', 'copy.json').ok);
  assert.equal(readFileSync(join(dir, 'copy.json'), 'utf8'), before);
  assert.equal(jsonCLI(dir, 'ir', '--unknown').diagnostics[0].code, 'cli.option');
  writeFileSync(join(dir, 'tsp/main.tsp'), 'model Broken { value: Unknown; }');
  const failed = jsonCLI(dir, 'ir');
  assert.equal(failed.ok, false);
  assert.equal(failed.diagnostics[0].location.file, 'tsp/main.tsp');
  assert.equal(readFileSync(file, 'utf8'), before);
});

test('коды ошибок ввода: каждая команда отвечает cli.option, цели и повтор — своими кодами, не кодом сбоя', () => {
  const dir = project(CLI_MODEL, CLI_SCEN);
  const code = (...args: string[]) => {
    const doc = jsonCLI(dir, ...args);
    assert.equal(doc.ok, false, JSON.stringify(doc));
    return doc.diagnostics.map((d: any) => `${d.code}/${d.source}`);
  };
  for (const command of ['ir', 'check', 'lint', 'fmt', 'analyze', 'contexts', 'parity', 'explore'])
    assert.deepEqual(code(command, '--bogus'), ['cli.option/cli'], command);
  for (const args of [['diff'], ['explain'], ['impact'], ['explain', 'a', 'b'], ['fmt', '--check', '--write'], ['parity', '--cases', 'x'],
    ['parity', '--replay', 'r.json', '--seed', '1'], ['parity', '--postgres']])
    assert.deepEqual(code(...args), ['cli.option/cli'], args.join(' '));
  assert.deepEqual(code('explain', 'Note.Nope'), ['explain.target/review']);
  assert.deepEqual(code('impact', 'Note.nope'), ['impact.target/review']);
  assert.deepEqual(code('parity', '--replay', 'missing.json'), ['parity.replay/parity']);
  writeFileSync(join(dir, 'r.json'), '{"version":2}');
  assert.deepEqual(code('parity', '--replay', 'r.json'), ['parity.replay/parity']);
  // снимка ещё нет: ни одна команда выше его не записала
  assert.ok(!existsSync(join(dir, 'out/model.ir.json')));
  assert.deepEqual(code('parity'), ['parity.snapshot/parity']);
  // ir обновляет только IR: Go не построен — тоже parity.snapshot; после gen — коды целей
  assert.ok(specscript(dir, 'ir').ok);
  assert.deepEqual(code('parity'), ['parity.snapshot/parity']);
  assert.ok(specscript(dir, 'gen').ok);
  assert.deepEqual(code('parity', '--scenario', 'note/nope'), ['cli.option/cli']);
  // проверки модели SpecScript приходят через TypeSpec одним кодом
  writeFileSync(join(dir, 'tsp/main.tsp'), readFileSync(join(dir, 'tsp/main.tsp'), 'utf8').replace('"self.amount > 0", HasUsers)\n  Copy', '"self.nope > 0", HasUsers)\n  Copy'));
  assert.ok(code('ir').includes('specscript/model/model'));
});

test('analyze: затенение отличается от отсутствия сценария, несовместимые проверки и тупик видны без YAML', () => {
  const dir = project(COMMON.replace('enum S { Active }', 'enum S { Open, Review, Large, Done, Lost }') + `
@aggregate @initial(S.Open) @terminal(S.Done)
@sample(#{id:"n-1"})
model Note {id:string; @status status:S;}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Open)
  @branch(#{when: "input.amount >= 100", to: S.Review})
  @branch(#{when: "input.amount > 200", to: S.Large})
  @branch(#{to: S.Done})
  Submit(amount:int64):void;
  @by(Actor.Clerk) @from(S.Open) @to(S.Done)
  @guard("input.amount > 0", HasUsers)
  @guard("input.amount <= 0", HasUsers)
  Approve(amount:int64):void;
}`, '');
  rmSync(join(dir, 'spec'), { recursive: true });
  const doc = jsonCLI(dir, 'analyze');
  assert.ok(doc.ok, JSON.stringify(doc));
  assert.deepEqual(doc.diagnostics.map((d: any) => [d.code, d.state ?? d.command]), [
    ['analysis.shadowed', 'Note.Submit'], ['analysis.guards', 'Note.Approve'],
    ['analysis.dead-end', 'Review'], ['analysis.unreachable', 'Large'], ['analysis.unreachable', 'Lost'],
  ]);
  const shadow = doc.diagnostics[0], tsp = join(dir, 'tsp/main.tsp'), source = readFileSync(tsp, 'utf8');
  assert.equal(shadow.branch, 1);
  assert.deepEqual(shadow.evidence.blockers, [0]);
  assert.deepEqual(shadow.evidence.example, { 'input.amount': '201' });
  assert.match(source.split('\n')[shadow.location.line - 1], /input.amount > 200/);
  assert.deepEqual(doc.diagnostics[2].evidence.path, ['Note.Open', 'Note.Review']);
  writeFileSync(tsp, source.replace('input.amount >= 100', 'input.amount >= 100 && input.amount <= 200'));
  const fixed = jsonCLI(dir, 'analyze');
  assert.ok(fixed.ok);
  assert.deepEqual(fixed.diagnostics.filter((d: any) => d.state === 'Large').map((d: any) => d.code), ['analysis.dead-end']);
  assert.ok(!fixed.diagnostics.some((d: any) => d.command === 'Note.Submit'));
  assert.ok(!existsSync(join(dir, 'out')));
});

test('analyze, check и parity: переход по форме за пределами int64 достижим', () => {
  const dir = project(COMMON.replace('enum S { Active }', 'enum S { Open, Done }') + `
@aggregate @initial(S.Open) @terminal(S.Done)
@sample(#{id:"n-1"})
model Note {id:string; @status status:S;}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Open)
  @branch(#{when: "input.a * 1000000000000000 > 9223372036854775807 - input.b", to: S.Done})
  @branch(#{to: S.Open})
  Submit(a:int64, b:int64):void;
}
`, SCEN(` - id: note/done
   section: s
   title: Закрытие
   given: {Note: {id: n-1, status: Open}}
   when: {Submit: {a: 9223, b: 400000000000000}, by: Clerk}
   then: {Note: {status: Done}}
 - id: note/open
   section: s
   title: Остаётся
   given: {Note: {id: n-1, status: Open}}
   when: {Submit: {a: 1, b: 1}, by: Clerk}
   then: {Note: {status: Open}}
`));
  const analysis = jsonCLI(dir, 'analyze');
  assert.ok(analysis.ok, JSON.stringify(analysis));
  assert.deepEqual(analysis.diagnostics.filter((d: any) => ['analysis.branch', 'analysis.unreachable', 'analysis.closed-cycle'].includes(d.code)), []);
  const checked = jsonCLI(dir, 'check');
  assert.ok(checked.ok, JSON.stringify(checked.diagnostics));
  assert.equal(checked.summary.passed, 2);
  const gen = specscript(dir, 'gen');
  assert.ok(gen.ok, gen.out);
  const tidy = sh(join(dir, 'go'), 'go', ['mod', 'tidy']);
  assert.ok(tidy.ok, tidy.out);
  const tests = sh(join(dir, 'go'), 'go', ['test', './...']);
  assert.ok(tests.ok, tests.out);
  const same = jsonCLI(dir, 'parity');
  assert.ok(same.ok, JSON.stringify(same.diagnostics));
  assert.deepEqual(same.result.failures, []);
});

test('analyze: создание, приоритет запрета, замкнутый цикл и сохранение рёбер при неизвестном условии', () => {
  const dir = project(COMMON.replace('enum S { Active }', 'enum S { Open, Pending, Review, Done, Lost }') + `
@aggregate @initial(S.Open) @terminal(S.Done)
@sample(#{id:"n-1"})
model Note {id:string; @status status:S;}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @factory @to(S.Pending) Start():void;
  @by(Actor.Clerk) @from(S.Pending) @to(S.Review) Send():void;
  @by(Actor.Clerk) @from(S.Review) @to(S.Pending) ReturnNote():void;
  @by(Actor.Clerk) @from(S.Pending) @forbidden(S.Pending, HasUsers) @to(S.Lost) Reject():void;
  @by(Actor.Clerk) @from(S.Open) @to(S.Done)
  @guard("input.a * input.b > 10", HasUsers)
  @creates(Detail, D.Imported, #{})
  Complete(a:int64, b:int64):void;
}
enum D { New, Imported }
@aggregate @initial(D.New) @terminal(D.New,D.Imported)
@sample(#{id:"d-1"})
model Detail {id:string; @status status:D;}`, '');
  const doc = jsonCLI(dir, 'analyze');
  assert.ok(doc.ok, JSON.stringify(doc));
  assert.deepEqual(doc.result.limited.map((c: any) => [c.command, c.partial, c.expressions]), [['Note.Complete', true, ['input.a * input.b > 10']]]);
  assert.deepEqual(doc.diagnostics.map((d: any) => d.code), ['analysis.forbidden', 'analysis.closed-cycle', 'analysis.unreachable']);
  assert.deepEqual(doc.diagnostics[1].evidence.group, ['Note.Pending', 'Note.Review']);
  assert.equal(doc.diagnostics[2].state, 'Lost');
});

test('analyze: невозможная ветка при проверке со связями — как у Invoice.Pay после < вместо <=', () => {
  const dir = project(COMMON.replace('enum S { Active }', 'enum S { Open, Part, Paid }') + `
enum M { Cash, Card, Insurance }
@aggregate @initial(S.Open) @terminal(S.Paid)
@sample(#{id:"n-1", paid:0, total:100, owner:"u-1"})
model Note {id:string; @status status:S; paid:int64; total:int64; owner:string;}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Open, S.Part)
  @guard("actor.id == self.owner", HasUsers)
  @guard("input.method != 'Insurance'", HasUsers)
  @guard("self.paid + input.amount < self.total", HasUsers)
  @effect("paid", "self.paid + input.amount")
  @branch(#{ when: "self.paid + input.amount == self.total", to: S.Paid })
  @branch(#{ to: S.Part })
  Pay(method: M, amount: int64):void;
}`, '');
  rmSync(join(dir, 'spec'), { recursive: true });
  const tsp = join(dir, 'tsp/main.tsp'), source = readFileSync(tsp, 'utf8');
  const doc = jsonCLI(dir, 'analyze');
  assert.ok(doc.ok, JSON.stringify(doc));
  assert.deepEqual(doc.result.limited, [{ command: 'Note.Pay', reason: 'условие вне поддерживаемого подмножества CEL', expressions: ['actor.id == self.owner'], partial: true }]);
  assert.deepEqual(doc.diagnostics.map((d: any) => [d.code, d.command ?? d.state, d.branch]),
    [['analysis.branch', 'Note.Pay', 0], ['analysis.closed-cycle', 'Part', undefined], ['analysis.unreachable', 'Paid', undefined]]);
  assert.match(source.split('\n')[doc.diagnostics[0].location.line - 1], /self.paid \+ input.amount == self.total/);
  writeFileSync(tsp, source.replace('self.paid + input.amount < self.total', 'self.paid + input.amount <= self.total'));
  const fixed = jsonCLI(dir, 'analyze');
  assert.deepEqual(fixed.diagnostics, []);
  assert.equal(fixed.result.partial, 1);
});

test('parity: находит ошибку второго шага вне then, повторяет без YAML, подтверждает исправление', { skip: !HAS_GO }, () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{id:"n-1", n:0, label:"ok"})
model Note {id:string; @status status:S; n:int64; label:string;}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("self.n + input.n <= 10", HasUsers)
  @effect("n", "self.n + input.n")
  @effect("label", "'ok'")
  Add(n:int64):void;
}`;
  const dir = project(model, SCEN(`  - id: note/add
    title: Сложение
    section: s
    given: { Note: { status: Active } }
    when: { Add: { n: 5 }, by: Clerk }
    then: { Note: { n: 5 } }
`));
  const tsp = join(dir, 'tsp/main.tsp'), source = readFileSync(tsp, 'utf8');
  // Сгенерировать другую реализацию во временном проекте, затем восстановить
  // эталонный TypeSpec и обновить только IR.
  writeFileSync(tsp, source.replace(`"'ok'"`, `"self.n == 1 && input.n == 9 ? 'wrong' : 'ok'"`));
  const gen = specscript(dir, 'gen');
  assert.ok(gen.ok, gen.out);
  const tidy = sh(join(dir, 'go'), 'go', ['mod', 'tidy']);
  assert.ok(tidy.ok, tidy.out);
  writeFileSync(tsp, source);
  assert.match(jsonCLI(dir, 'parity').diagnostics[0].message, /устарел/);
  assert.ok(specscript(dir, 'ir').ok);
  // IR актуален, Go — от прошлой модели: не сравнивается (02a)
  const stale = jsonCLI(dir, 'parity');
  assert.deepEqual(stale.diagnostics.map((d: any) => d.code), ['parity.snapshot']);
  assert.match(stale.diagnostics[0].message, /другой модели.*specscript gen/);
  forgeMark(dir);
  const fixed = jsonCLI(dir, 'parity');
  assert.ok(fixed.ok, JSON.stringify(fixed));
  const report = jsonCLI(dir, 'parity', '--cases', '12', '--seed', '27', '--save', 'failure.json');
  assert.equal(report.ok, false);
  assert.equal(report.diagnostics[0].code, 'parity.mismatch', JSON.stringify(report));
  const saved = JSON.parse(readFileSync(join(dir, 'failure.json'), 'utf8'));
  assert.deepEqual(saved.args, [{ n: 1 }, { n: 9 }]);
  assert.deepEqual([saved.path, saved.expected, saved.actual, saved.step], ['states.Note.n-1.label', 'ok', 'wrong', 2]);
  assert.equal(saved.seed, 27);
  const yaml = join(dir, 'spec/main.scenarios.yaml'), text = readFileSync(yaml, 'utf8');
  rmSync(yaml);
  const repeat = jsonCLI(dir, 'parity', '--replay', 'failure.json');
  assert.deepEqual(repeat.result?.failures, [report.result.failures[0]], JSON.stringify(repeat));
  writeFileSync(yaml, text);
  assert.ok(specscript(dir, 'gen').ok);
  const repaired = jsonCLI(dir, 'parity', '--replay', 'failure.json');
  assert.ok(repaired.ok, JSON.stringify(repaired));
  assert.equal(repaired.result.steps, 2);
  assert.ok(!readdirSync(join(dir, 'go/tests')).some(f => f.includes('parity')));
});

test('ревью: diff из Git и текущего TypeSpec, explain и impact по строкам YAML без записи в out', () => {
  const model = CLI_MODEL.replace('self.amount > 0', 'self.amount >= 6000');
  const dir = project(model, SCEN(`  - section: s
    given: { Note: { id: n-1, status: Active, amount: { $: amount } } }
    when: { Edit: {}, by: Clerk }
    then: { Note: { status: Active } }
    examples:
      - { id: note/equal, title: Ровно, amount: 60.00 }
      - { id: note/above, title: Больше, amount: 60.01 }
`));
  const git = (...args: string[]) => {
    const r = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]);
    assert.ok(r.ok, r.out);
  };
  git('init', '-q');
  git('commit', '--allow-empty', '-m', 'Нет снимка');
  const missing = jsonCLI(dir, 'diff', '--base', 'HEAD');
  assert.equal(missing.diagnostics[0].code, 'diff.base');
  assert.ok(!existsSync(join(dir, 'out/model.ir.json')));
  const ir = specscript(dir, 'ir');
  assert.ok(ir.ok, ir.out);
  const path = join(dir, 'out/model.ir.json'), before = readFileSync(path, 'utf8');
  git('add', '-f', 'out/model.ir.json');
  git('commit', '-m', 'Снимок');
  const tsp = join(dir, 'tsp/main.tsp');
  writeFileSync(tsp, readFileSync(tsp, 'utf8').replace('>= 6000', '> 6000'));
  mkdirSync(join(dir, 'migrations'));
  writeFileSync(join(dir, 'migrations/0001_init.sql'), 'select 1;');
  const diff = jsonCLI(dir, 'diff', '--base', 'HEAD');
  assert.ok(diff.ok, JSON.stringify(diff));
  assert.equal(diff.result.changes.length, 1);
  assert.equal(diff.result.changes[0].command, 'Note.Edit');
  assert.deepEqual(diff.result.commands[0].actors, ['Clerk']);
  assert.deepEqual(diff.result.migrations, ['migrations/0001_init.sql']);
  assert.equal(diff.result.observations.compared, 2);
  assert.deepEqual(diff.result.observations.changed.map((x: any) => [x.scenario, x.after.error]), [['note/equal', 'HasUsers']]);
  const explanation = jsonCLI(dir, 'explain', 'Note.Edit').result;
  assert.equal(explanation.guards[0].expr, 'self.amount > 6000');
  assert.equal(explanation.source.declaration.file, 'tsp/main.tsp');
  assert.equal(explanation.scenarios[0].location.line, 9);
  assert.equal(explanation.scenarios[1].link, 'out/scenarios.md#sc-note-above');
  const impact = jsonCLI(dir, 'impact', 'Note.amount').result;
  assert.deepEqual(impact.affected.find((x: any) => x.target === 'Note.Edit').scenarios, explanation.scenarios);
  writeFileSync(tsp, readFileSync(tsp, 'utf8').replace('Edit():void', 'Rename():void'));
  const removed = jsonCLI(dir, 'diff', '--base', 'HEAD').result;
  assert.equal(removed.commands.find((c: any) => c.command === 'Note.Edit').scenarios.length, 2);
  assert.equal(removed.observations.compared, 0);
  assert.match(removed.observations.skipped[0].reason, /текущая модель: нет команды Edit/);
  assert.equal(readFileSync(path, 'utf8'), before);
  writeFileSync(path, '{"irVersion":99}');
  git('commit', '-am', 'Неизвестный формат');
  const broken = jsonCLI(dir, 'diff', '--base', 'HEAD');
  assert.equal(broken.diagnostics[0].code, 'diff.base');
  assert.match(broken.diagnostics[0].message, /версия IR: 99/);
});

test('diff: база без агрегатов — добавление первого агрегата; добавленный и удалённый агрегат перечисляет команды', () => {
  const dir = project(COMMON, SCEN('  []'));
  const git = (...args: string[]) => {
    const r = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]);
    assert.ok(r.ok, r.out);
  };
  git('init', '-q');
  const ir = specscript(dir, 'ir');
  assert.ok(ir.ok, ir.out);
  const path = join(dir, 'out/model.ir.json'), empty = JSON.parse(readFileSync(path, 'utf8'));
  assert.deepEqual(empty.aggregates, {});
  const tsp = join(dir, 'tsp/main.tsp'), bare = readFileSync(tsp, 'utf8');
  const commands = (doc: any) => doc.result.commands.map((c: any) => [c.command, c.actors.join(), c.scenarios.length]);
  // снимок без номера версии и с irVersion: 1
  for (const snapshot of [(({ irVersion, ...rest }) => rest)(empty), empty]) {
    writeFileSync(path, JSON.stringify(snapshot));
    git('add', '-f', 'out/model.ir.json');
    git('commit', '-qm', 'Без агрегатов');
    writeFileSync(tsp, bare.replace(COMMON, CLI_MODEL));
    const added = jsonCLI(dir, 'diff', '--base', 'HEAD');
    assert.ok(added.ok, JSON.stringify(added.diagnostics));
    assert.deepEqual(commands(added), [['Note.Edit', 'Clerk', 0], ['Note.Copy', 'Clerk', 0]]);
    writeFileSync(tsp, bare);
  }
  // удаление агрегата целиком: команды базы
  writeFileSync(tsp, bare.replace(COMMON, CLI_MODEL));
  assert.ok(specscript(dir, 'ir').ok);
  git('commit', '-qam', 'Note');
  writeFileSync(tsp, bare);
  assert.deepEqual(commands(jsonCLI(dir, 'diff', '--base', 'HEAD')), [['Note.Edit', 'Clerk', 0], ['Note.Copy', 'Clerk', 0]]);
  // только описание — не изменение команды
  writeFileSync(tsp, bare.replace(COMMON, CLI_MODEL.replace('// Текст для читателя', '/** Заметка */')));
  const described = jsonCLI(dir, 'diff', '--base', 'HEAD');
  assert.ok(described.result.changes.length > 0);
  assert.deepEqual(described.result.commands, []);
  // без aggregates — по-прежнему diff.base
  writeFileSync(path, JSON.stringify({ ...empty, aggregates: undefined }));
  git('commit', '-qam', 'Повреждённый');
  assert.equal(jsonCLI(dir, 'diff', '--base', 'HEAD').diagnostics[0].code, 'diff.base');
});

test('given: пропущенные обязательные поля — нули Go; parity без расхождений, запись только в Go обнаруживается', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", name: "A" })
model Note { id: string; @status status: S; name: string; seq: int64; active: boolean; title: string; tags: string[]; note?: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @effect("name", "input.name")
  Rename(name: string): void;
}`;
  const dir = project(model, SCEN(` - id: note/rename
   section: s
   title: Переименование
   given: {Note: {id: n-1, status: Active}}
   when: {Rename: {name: B}, by: Clerk}
   then: {Note: {name: B, seq: 0, active: false, title: '', tags: [], note: null}}
 - id: note/sample
   section: s
   title: Образец и явное значение поверх нулей
   given: {Note: {id: n-1, status: Active, seq: 7}}
   when: {Rename: {name: C}, by: Clerk}
   then: {Note: {name: C, seq: 7}}
`));
  const checked = jsonCLI(dir, 'check');
  assert.ok(checked.ok, JSON.stringify(checked.diagnostics));
  const tsp = join(dir, 'tsp/main.tsp'), source = readFileSync(tsp, 'utf8');
  const gen = specscript(dir, 'gen');
  assert.ok(gen.ok, gen.out);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  const same = jsonCLI(dir, 'parity');
  assert.ok(same.ok, JSON.stringify(same.diagnostics));
  // намеренная запись seq = 1 только в Go
  writeFileSync(tsp, source.replace('@effect("name", "input.name")', '@effect("name", "input.name") @effect("seq", "1")'));
  assert.ok(specscript(dir, 'gen').ok);
  writeFileSync(tsp, source);
  assert.ok(specscript(dir, 'ir').ok);
  forgeMark(dir);
  const differs = jsonCLI(dir, 'parity');
  assert.equal(differs.ok, false);
  assert.ok(differs.diagnostics.some((d: any) => d.code === 'parity.mismatch' && /seq/.test(d.field)), JSON.stringify(differs.diagnostics));
});

test('given: цель без when.on — первая запись в исходном порядке, и с числовыми id', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", name: "A" })
model Note { id: string; @status status: S; name: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @effect("name", "input.name")
  Rename(name: string): void;
}`;
  const dir = project(model, SCEN(` - id: order/first
   section: s
   title: Первая по порядку
   given: {Note: [{id: "2", status: Active, name: two}, {id: "1", status: Active, name: one}]}
   when: {Rename: {name: X}, by: Clerk}
   then: {Note: [{id: "2", name: X}, {id: "1", name: one}]}
 - id: order/then
   section: s
   title: then без id — по порядку given
   given: {Note: [{id: "2", status: Active, name: two}, {id: "1", status: Active, name: one}]}
   when: {Rename: {name: X}, by: Clerk}
   then: {Note: [{name: X}, {name: one}]}
 - id: order/on
   section: s
   title: Явная цель
   given: {Note: [{id: "2", status: Active, name: two}, {id: "1", status: Active, name: one}]}
   when: {Rename: {name: X}, by: Clerk, on: "1"}
   then: {Note: [{id: "2", name: two}, {id: "1", name: X}]}
`));
  const checked = jsonCLI(dir, 'check');
  assert.ok(checked.ok, JSON.stringify(checked.diagnostics));
  const gen = specscript(dir, 'gen');
  assert.ok(gen.ok, gen.out);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  const tests = sh(join(dir, 'go'), 'go', ['test', './...']);
  assert.ok(tests.ok, tests.out);
  const same = jsonCLI(dir, 'parity');
  assert.ok(same.ok, JSON.stringify(same.diagnostics));
});

test('@from и @forbidden: запрет сильнее, статус в одном case; check, Go напрямую и через HTTP, parity согласны', () => {
  const model = COMMON.replace('enum S { Active }', 'enum S { Open, Hold, Done }') + `
@error model Locked {}
@aggregate @initial(S.Open) @terminal(S.Done)
@sample(#{ id: "n-1" })
model Note { id: string; @status status: S; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Open, S.Hold) @forbidden(S.Hold, Locked) @to(S.Done) Approve(): void;
  @by(Actor.Clerk) @from(S.Hold) @forbidden(S.Hold, Locked) @to(S.Done) Reject(): void;
  @by(Actor.Clerk) @from(S.Open) @to(S.Hold) Pause(): void;
}`;
  const dir = project(model, SCEN(` - id: approve/open
   section: s
   title: Разрешённый соседний статус
   given: {Note: {id: n-1, status: Open}}
   when: {Approve: {}, by: Clerk}
   then: {Note: {status: Done}}
 - id: approve/hold
   section: s
   title: Запрет сильнее @from
   given: {Note: {id: n-1, status: Hold}}
   when: {Approve: {}, by: Clerk}
   then: {error: Locked}
 - id: reject/hold
   section: s
   title: Все исходные статусы запрещены
   given: {Note: {id: n-1, status: Hold}}
   when: {Reject: {}, by: Clerk}
   then: {error: Locked}
 - id: pause/open
   section: s
   title: Пауза
   given: {Note: {id: n-1, status: Open}}
   when: {Pause: {}, by: Clerk}
   then: {Note: {status: Hold}}
`));
  const checked = jsonCLI(dir, 'check');
  assert.ok(checked.ok, JSON.stringify(checked.diagnostics));
  const analysis = jsonCLI(dir, 'analyze');
  assert.deepEqual(analysis.diagnostics.filter((d: any) => d.code === 'analysis.forbidden').map((d: any) => `${d.command} ${d.state}`).sort(),
    ['Note.Approve Hold', 'Note.Reject Hold']);
  const gen = specscript(dir, 'gen');
  assert.ok(gen.ok, gen.out);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  for (const via of ['', 'http']) {
    const r = spawnSync('go', ['test', './...'], { cwd: join(dir, 'go'), encoding: 'utf8', env: { ...process.env, SPEC_VIA: via } });
    assert.equal(r.status, 0, `${via}: ${r.stdout}${r.stderr}`);
  }
  const vet = sh(join(dir, 'go'), 'go', ['vet', './...']);
  assert.ok(vet.ok, vet.out);
  const same = jsonCLI(dir, 'parity');
  assert.ok(same.ok, JSON.stringify(same.diagnostics));
});

test('опечатка в then с null: check и gen останавливаются с путём — чтение, вложенное поле, элемент списка (R08)', () => {
  const model = COMMON + `
model Addr { city: string; zip?: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", name: "A", addr: #{ city: "M" }, addrs: #[] })
model Note { id: string; @status status: S; name: string; addr: Addr; addrs: Addr[]; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("name", "input.name") Move(name: string): void; }`;
  const read = (then: string) => ` - id: r
   section: s
   title: чтение
   given: {Note: {id: n-1, status: Active}}
   read: {Note: n-1, by: Clerk}
   then: {Note: ${then}}
`;
  const move = (then: string) => ` - id: m
   section: s
   title: переезд
   given: {Note: {id: n-1, status: Active}}
   when: {Move: {name: B}, by: Clerk}
   then: {Note: ${then}}
`;
  const both = (scen: string, path: string) => {
    const dir = project(model, SCEN(scen));
    const ck = jsonCLI(dir, 'check');
    assert.match(ck.diagnostics.map((d: any) => d.message).join('\n'), new RegExp(`нет полей ${path.replace(/[[\].]/g, '\\$&')}`));
    const g = specscript(dir, 'gen');
    assert.equal(g.ok, false, 'gen не должен выдавать проходящий Go-тест');
    assert.doesNotMatch(g.out, /не поддержан/);
    assert.match(g.out, new RegExp(`нет полей ${path.replace(/[[\].]/g, '\\$&')}`));
  };
  both(read('{nmae: null}'), 'nmae');
  both(move('{addr: {city: M, ctiy: null}}'), 'addr.ctiy');
  both(move('{addrs: [{city: M}, {ctiy: null}]}'), 'addrs[1].ctiy');
  // законное отсутствие необязательного поля — проходит
  const ok = project(model, SCEN(move('{name: B, addr: {city: M, zip: null}}') + read('{name: A, addr: {city: M}}').replace('id: r', 'id: r2')));
  const ck = jsonCLI(ok, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  assert.ok(specscript(ok, 'gen').ok);
});

test('запрещённый единственный переход: Done недостижим для given, без no-branch; соседний переход и фабрика возвращают достижимость (R09)', () => {
  const model = (extra = '') => `
enum Actor { Clerk }
enum S { Open, Done }
@error model Invalid {}
@aggregate @initial(S.Open) @terminal(S.Done) @terminalError(Invalid)
@sample(#{ id: "t-1" })
model Task { id: string; @status status: S; }
@commands(Task)
interface Tasks {
  @by(Actor.Clerk) @from(S.Open) @forbidden(S.Open, Invalid)
  @branch(#{ when: "input.value > 0", to: S.Done })
  Finish(value: int64): void;
  @by(Actor.Clerk) @from(S.Open) @keepStatus Touch(): void;${extra}
}`;
  const scen = SCEN(` - id: t/done
   section: s
   title: закрытая
   given: {Task: {id: t-1, status: Done}}
   when: {Touch: {}, by: Clerk}
   then: {error: Invalid}
`);
  const codes = (dir: string, cmd: string) => jsonCLI(dir, cmd).diagnostics.map((d: any) => `${d.code}: ${d.message}`).join('\n');
  const dir = project(model(), scen);
  assert.match(codes(dir, 'check'), /given: Task\.Done недостижим/);
  const an = codes(dir, 'analyze');
  assert.match(an, /analysis\.forbidden/);
  assert.match(an, /analysis\.unreachable/);
  assert.doesNotMatch(an, /analysis\.no-branch/);
  // действительный соседний переход — Done достижим
  const near = project(model(`
  @by(Actor.Clerk) @from(S.Open) @branch(#{ to: S.Done }) Close(): void;`), scen);
  assert.equal(jsonCLI(near, 'check').ok, true, codes(near, 'check'));
  // создание сразу в Done фабрикой
  const fac = project(model(`
  @by(Actor.Clerk) @factory(#{}) @branch(#{ to: S.Done }) Archive(): void;`), scen);
  assert.equal(jsonCLI(fac, 'check').ok, true, codes(fac, 'check'));
});

test('given: нули вложенной модели как в Go; без id и обязательного enum — ошибка check и gen с местом (R07)', () => {
  const model = (sample: string) => COMMON + `
model Addr { city: string; zip?: string; }
enum Color { Red, Blue }
@aggregate @initial(S.Active) @terminal()
${sample}
model Note { id: string; @status status: S; name: string; addr: Addr; color: Color; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("name", "input.name") Rename(name: string): void; }`;
  const scen = (given: string) => SCEN(` - id: g/rename
   section: s
   title: переименовать
   given: {Note: ${given}}
   when: {Rename: {name: B}, by: Clerk}
   then: {Note: {name: B}}
`);
  // addr не задан нигде: симулятор и Go — {"city": ""}
  const dir = project(model('@sample(#{ id: "n-1", color: Color.Red })'), scen('{id: n-1, status: Active}'));
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  assert.ok(specscript(dir, 'gen').ok);
  goTest(dir);
  if (HAS_GO && sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok) {
    const par = jsonCLI(dir, 'parity');
    assert.ok(par.ok, JSON.stringify(par.diagnostics));
  }
  const fails = (sample: string, given: string, pattern: RegExp) => {
    const d = project(model(sample), scen(given));
    const c = jsonCLI(d, 'check');
    assert.equal(c.ok, false);
    const hit = c.diagnostics.find((x: any) => pattern.test(x.message));
    assert.ok(hit, JSON.stringify(c.diagnostics));
    assert.equal(hit.scenario, 'g/rename');
    assert.ok(hit.location?.line, 'место в сценарии');
    const g = specscript(d, 'gen');
    assert.equal(g.ok, false, 'gen не должен выдавать Go-тест');
    assert.match(g.out, pattern);
  };
  // обязательный enum без значения — не первый вариант, а ошибка
  fails('@sample(#{ id: "n-1" })', '{id: n-1, status: Active}', /нет значения обязательного поля «color» \(Color: Red, Blue\)/);
  // нет id, образца с id и when.on
  fails('@sample(#{ color: Color.Red })', '{status: Active}', /given: у Note нет id/);
  // значение в given — проходит
  const given = project(model('@sample(#{ id: "n-1" })'), scen('{id: n-1, status: Active, color: Blue}'));
  assert.equal(jsonCLI(given, 'check').ok, true);
});

test('given: цель без when.on — первая запись в порядке given и при id «2», «1»: check, Go, parity --save/--replay, diff (R07, C4)', () => {
  const model = (effect: string) => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "9", name: "x" })
model Note { id: string; @status status: S; name: string; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("name", "${effect}") Rename(suffix: string): void; }`;
  const scen = SCEN(` - id: o/first
   section: s
   title: первая в given
   given: {Note: [{id: "2", status: Active, name: two}, {id: "1", status: Active, name: one}]}
   when: {Rename: {suffix: "!"}, by: Clerk}
   then: {Note: {name: two!}}
 - id: o/on
   section: s
   title: явная цель
   given: {Note: [{id: "2", status: Active, name: two}, {id: "1", status: Active, name: one}]}
   when: {Rename: {suffix: "!"}, by: Clerk, on: "1"}
   then: {Note: {id: "1", name: one!}}
`);
  const dir = project(model('self.name + input.suffix'), scen);
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  assert.ok(specscript(dir, 'gen').ok);
  goTest(dir);
  if (!HAS_GO || !sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok) return;
  const same = jsonCLI(dir, 'parity', '--cases', '4', '--seed', '27');
  assert.ok(same.ok, JSON.stringify(same.diagnostics));
  // мутация только в Go: имя цели меняется иначе — видно на записи «2», сохраняется и воспроизводится
  const tsp = join(dir, 'tsp/main.tsp'), source = readFileSync(tsp, 'utf8');
  writeFileSync(tsp, source.replace('"self.name + input.suffix"', '"input.suffix + self.name"'));
  assert.ok(specscript(dir, 'gen').ok);
  writeFileSync(tsp, source);
  assert.ok(specscript(dir, 'ir').ok);
  forgeMark(dir);
  const differs = jsonCLI(dir, 'parity', '--scenario', 'o/first', '--save', 'failure.json');
  assert.equal(differs.ok, false);
  const saved = JSON.parse(readFileSync(join(dir, 'failure.json'), 'utf8'));
  assert.equal(saved.path, 'states.Note.2.name', JSON.stringify(saved));
  const replay = jsonCLI(dir, 'parity', '--replay', 'failure.json');
  assert.equal(replay.result?.failures?.[0]?.field ?? replay.diagnostics?.[0]?.field, 'states.Note.2.name', JSON.stringify(replay));
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(jsonCLI(dir, 'parity', '--replay', 'failure.json').ok);
  // diff: изменение формулы меняет результат цели «2» в o/first и «1» в o/on
  const git = (...args: string[]) => assert.ok(sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]).ok);
  git('init', '-q');
  git('add', '-f', 'out/model.ir.json');
  git('commit', '-q', '-m', 'Снимок');
  writeFileSync(tsp, source.replace('"self.name + input.suffix"', '"input.suffix + self.name"'));
  const diff = jsonCLI(dir, 'diff', '--base', 'HEAD');
  assert.equal(diff.result.observations.compared, 2, JSON.stringify(diff.diagnostics));
  const changed = Object.fromEntries(diff.result.observations.changed.map((x: any) => [x.scenario, JSON.stringify(x.after)]));
  assert.match(changed['o/first'], /!two/);
  assert.match(changed['o/on'], /!one/);
});

test('@rule: дубль — ошибка на обоих определениях, ошибка и цикл в неиспользуемом правиле — до diff и parity (L01, L02)', () => {
  const model = (rules: string, guard = 'canEdit') => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1" })
${rules}
model Note { id: string; @status status: S; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("${guard}", HasUsers) Edit(): void; }`;
  const errs = (rules: string, guard?: string) => jsonCLI(project(model(rules, guard), SCEN('')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => `${d.message} @${d.location?.line}`) as string[];
  const lines = (rules: string, needle: string) => model(rules).split('\n').flatMap((l, i) => l.includes(needle) ? [i + 5] : []);
  const dup = '@rule("canEdit", "true")\n@rule("canEdit", "false")';
  const d = errs(dup);
  assert.deepEqual(d.filter(x => /объявлено 2 раза/.test(x)).map(x => Number(x.split('@').pop())).sort(), lines(dup, '@rule("canEdit"'));
  // L02: незакрытая строка в неиспользуемом правиле
  const broken = '@rule("canEdit", "true")\n@rule("unused", "self.status == \'")';
  assert.ok(errs(broken).some(x => /@rule «unused» — ошибка в выражении CEL/.test(x)), errs(broken).join('\n'));
  // цикл без использования — с путём, один раз
  const cyc = '@rule("canEdit", "true")\n@rule("a", "b")\n@rule("b", "a")';
  const c = errs(cyc).filter(x => /ссылается на себя/.test(x));
  assert.equal(c.length, 1, c.join('\n'));
  assert.match(c[0], /\((a → b → a|b → a → b)\)/);
  // используемый цикл — тоже один раз
  assert.equal(errs('@rule("canEdit", "canEdit")').filter(x => /ссылается на себя/.test(x)).length, 1);
  // корректные правила, в том числе небулево значение и цепочка, — без ошибок
  assert.deepEqual(errs('@rule("canEdit", "limit > 0")\n@rule("limit", "base + 1")\n@rule("base", "1")'), []);
});

test('покрытие чтения: отказ существующей чужой записи закрывает пробел, отсутствующий id — нет', () => {
  const model = (guard: string) => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", ownerId: "u-1" })
@readGuard("${guard}")
model Note { id: string; @status status: S; ownerId: string; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus Touch(): void; }`;
  const own = ` - id: read/own
   section: s
   title: Своя
   given: {Note: {id: n-1, status: Active, ownerId: u-1}}
   read: {Note: n-1, by: Clerk, as: u-1}
   then: {Note: {id: n-1}}
 - id: touch
   section: s
   title: Команда
   given: {Note: {id: n-1, status: Active}}
   when: {Touch: {}, by: Clerk}
   then: {Note: {status: Active}}
 - id: read/missing
   section: s
   title: Нет записи
   given: {Note: {id: n-1, status: Active, ownerId: u-1}}
   read: {Note: n-2, by: Clerk, as: u-1}
   then: {error: NotFound}
`;
  const other = ` - id: read/other
   section: s
   title: Чужая
   given: {Note: {id: n-1, status: Active, ownerId: u-1}}
   read: {Note: n-1, by: Clerk, as: u-2}
   then: {error: NotFound}
`;
  const gaps = (dir: string) => jsonCLI(dir, 'check').diagnostics.filter((d: any) => d.code.startsWith('coverage.')).map((d: any) => d.message);
  const missing = project(model('self.ownerId == actor.id'), SCEN(own));
  assert.ok(gaps(missing).some((m: string) => /отказа по условию/.test(m)), 'владелец и отсутствующий id оставляют пробел');
  const covered = project(model('self.ownerId == actor.id'), SCEN(own + other));
  assert.deepEqual(gaps(covered).filter((m: string) => /чтение/.test(m)), []);
  // условие ослаблено до true — сценарий чужой записи падает
  const weak = project(model('true'), SCEN(own + other));
  const broken = jsonCLI(weak, 'check');
  assert.equal(broken.ok, false);
  assert.ok(broken.diagnostics.some((d: any) => d.scenario === 'read/other' && d.code === 'scenario.check'));
});

test('покрытие: зависимость от статуса через @derived — успех в Open не закрывает Pending', () => {
  const model = (guard: string) => COMMON.replace('enum S { Active }', 'enum S { Open, Pending, Done }') + `
@aggregate @initial(S.Open) @terminal(S.Done)
@derived("editable", "self.status == 'Open'", "можно править")
@derived("allowed", "self.editable", "разрешено")
@sample(#{ id: "n-1", text: "a" })
model Note { id: string; @status status: S; text: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Open, S.Pending) @keepStatus @guard("${guard}", HasUsers)
  Edit(): void;
  @by(Actor.Clerk) @from(S.Open) @to(S.Pending) Hold(): void;
  @by(Actor.Clerk) @from(S.Open, S.Pending) @to(S.Done) Close(): void;
}`;
  const scenarios = SCEN(` - id: edit/open
   section: s
   title: Правка в Open
   given: {Note: {id: n-1, status: Open}}
   when: {Edit: {}, by: Clerk}
   then: {Note: {status: Open}}
`);
  const cells = (guard: string) => jsonCLI(project(model(guard), scenarios), 'check').diagnostics
    .filter((d: any) => d.code === 'coverage.cell' && d.command === 'Note.Edit').map((d: any) => d.state);
  assert.deepEqual(cells('self.editable'), ['Pending']);
  assert.deepEqual(cells('self.allowed'), ['Pending']);   // цепочка @derived
  assert.deepEqual(cells("self.text != ''"), []);   // действительно независимая команда
});

test('then: ожидание null у неизвестного поля — ошибка с путём; объявленное необязательное поле без значения проходит', () => {
  const model = COMMON + `
model Addr { city: string; zip?: string; }
@aggregate @initial(S.Active) @terminal()
@derived("label", "self.name + '!'", "подпись")
@sample(#{ id: "n-1", name: "A", addr: #{ city: "M" }, meta: #{} })
model Note { id: string; @status status: S; name: string; note?: string; addr: Addr; meta: Record<unknown>; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1" })
model Copy { id: string; @status status: S; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("name", "input.name")
  @creates(Copy, S.Active, #{})
  Rename(name: string): void;
}`;
  const scenario = (then: string, op = 'when: {Rename: {name: B}, by: Clerk}') => SCEN(` - id: t
   section: s
   title: t
   given: {Note: {id: n-1, status: Active}}
   ${op}
   then: ${then}
`);
  const errors = (then: string, op?: string) => jsonCLI(project(model, scenario(then, op)), 'check').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => d.message);
  assert.deepEqual(errors('{Note: {name: B, note: null, label: "B!", meta: {any: null}}, created: {Copy: [{status: Active}]}}'), []);
  assert.match(errors('{Note: {nmae: null}, created: {Copy: [{status: Active}]}}').join(), /у Note нет полей nmae/);
  assert.match(errors('{Note: {addr: {city: M, zpi: null}}, created: {Copy: [{status: Active}]}}').join(), /у Note нет полей addr\.zpi/);
  assert.match(errors('{Note: {name: B}, created: {Copy: [{stauts: null}]}}').join(), /then\.created: у Copy нет полей stauts/);
  assert.match(errors('{Note: {nmae: null}}', 'read: {Note: n-1, by: Clerk}').join(), /у Note нет полей nmae/);
  assert.deepEqual(errors('{Note: {note: null, addr: {city: M, zip: null}}}', 'read: {Note: n-1, by: Clerk}'), []);
  // генерация тестов Go не превращает опечатку в проходящий тест
  const typo = project(model, scenario('{Note: {nmae: null}, created: {Copy: [{status: Active}]}}'));
  const gen = specscript(typo, 'gen');
  assert.equal(gen.ok, false);
  assert.match(gen.out, /у Note нет полей nmae/);
});

test('таблица примеров: то же покрытие, Go-тесты и читаемый вид, что у отдельных сценариев', () => {
  const model = CLI_MODEL.replace('self.amount > 0', 'input.delta > 0').replace('Edit()', 'Edit(delta: int64)');
  const full = SCEN(`  - id: edit/ok
    title: Положительное
    section: s
    given: { Note: { id: n-1, status: Active, amount: 60.00 } }
    when: { Edit: { delta: 1 }, by: Clerk }
    then: { Note: { amount: 60.00 } }
  - id: edit/zero
    title: Нулевое
    section: s
    given: { Note: { id: n-1, status: Active, amount: 60.00 } }
    when: { Edit: { delta: 0 }, by: Clerk }
    then: { error: HasUsers }
`);
  const table = SCEN(`  - section: s
    given: { use: active }
    when: { Edit: { delta: { $: value } }, by: Clerk }
    then: { $: expected }
    examples:
      - { id: edit/ok, title: Положительное, value: 1, expected: { Note: { amount: 60.00 } } }
      - { id: edit/zero, title: Нулевое, value: 0, expected: { error: HasUsers } }
fixtures:
  active:
    Note: { id: n-1, status: Active, amount: 60.00 }
`);
  const dir = project(model, full), file = join(dir, 'spec/main.scenarios.yaml');
  writeFileSync(join(dir, 'profile.yaml'), 'render: { html: true }\n', { flag: 'a' });
  const read = (path: string) => readFileSync(join(dir, path), 'utf8');
  const snapshot = () => {
    const report = jsonCLI(dir, 'check', '--strict');
    assert.equal(report.summary.passed, 2, JSON.stringify(report));
    assert.ok(report.diagnostics.some((d: any) => d.code === 'coverage.cell' && d.command === 'Note.Copy'));
    const gen = specscript(dir, 'gen');
    assert.ok(gen.ok, gen.out);
    return { report, go: read('go/tests/zz_spec_main_test.go'), md: read('out/scenarios.md'),
      html: read('out/html/scenarios.html'), links: read('out/html/model.html') };
  };
  const before = snapshot();
  writeFileSync(file, table);
  const after = snapshot();
  assert.deepEqual(after, before);
  for (const id of ['ok', 'zero']) {
    assert.ok(after.go.includes(`func TestScenario_edit_${id}(`));
    assert.ok(after.links.includes(`scenarios.html#sc-edit-${id}`));
    for (const doc of [after.md, after.html]) assert.ok(doc.includes(`id="sc-edit-${id}"`));
  }
  // факты карточки в обоих видах (1.9.0: вместо блока «Дано / Когда / Тогда»): исходная запись, параметр, отказ, ссылка на действие
  for (const [doc, ext] of [[after.md, 'md'], [after.html, 'html']]) {
    const card = doc.slice(doc.indexOf('id="sc-edit-zero"'));
    assert.match(card, /n-1/);
    assert.match(card, /60,00/);
    assert.match(card, /Delta: 0\./);
    assert.match(card, /HasUsers/);
    assert.ok(card.includes(`model.${ext}#edit`));
  }
  goTest(dir);
  writeFileSync(file, table.replace('value: 0', 'value: 2'));
  const bad = jsonCLI(dir, 'check');
  assert.equal(bad.summary.passed, 1);
  const err = bad.diagnostics.find((d: any) => d.scenario === 'edit/zero');
  assert.equal(err.location.line, 10);
  writeFileSync(file, table);
  assert.ok(jsonCLI(dir, 'fmt', '--write', 'spec/main.scenarios.yaml').ok);
  assert.match(readFileSync(file, 'utf8'), /examples:/);
  assert.deepEqual(jsonCLI(dir, 'check', '--strict'), before.report);
  writeFileSync(join(dir, 'spec/other.scenarios.yaml'), CLI_SCEN.replace('note/edit', 'edit-zero'));
  const conflict = jsonCLI(dir, 'check').diagnostics[0];
  assert.equal(conflict.code, 'scenario.anchor');
  assert.equal(conflict.location.file, 'spec/other.scenarios.yaml');
  assert.equal(specscript(dir, 'gen').ok, false);
  assert.equal(read('go/tests/zz_spec_main_test.go'), before.go);
});

test('check --json: выбор файла, обычная и строгая проверка используют одни результаты покрытия', () => {
  const dir = project(CLI_MODEL, CLI_SCEN), path = 'spec/main.scenarios.yaml';
  writeFileSync(join(dir, 'spec/other.scenarios.yaml'), 'scenarios: [');
  const doc = jsonCLI(dir, 'check', path);
  assert.ok(doc.ok, JSON.stringify(doc));
  assert.equal(doc.summary.passed, 1);
  assert.equal(doc.summary.total, 1);
  const gap = doc.diagnostics.find((d: any) => d.code === 'coverage.cell');
  assert.equal(gap.command, 'Note.Copy');
  assert.equal(gap.state, 'Active');
  assert.equal(gap.location.file, 'tsp/main.tsp');
  const strict = jsonCLI(dir, 'check', '--strict', path);
  assert.equal(strict.ok, false);
  assert.deepEqual(strict.diagnostics.slice(0, -1), doc.diagnostics);
  assert.equal(strict.diagnostics.at(-1).code, 'coverage.strict');
  const text = specscript(dir, 'check', path, '--strict');
  assert.equal(text.ok, strict.ok);
  assert.ok(text.out.includes(`1/1; пробелов: ${strict.summary.gaps}`), text.out);
  assert.equal(jsonCLI(dir, 'check').diagnostics[0].code, 'scenario.yaml');
});

test('check --json: координаты YAML, сценария и модели, при ошибке компиляции не читается старый IR', () => {
  const dir = project(CLI_MODEL, CLI_SCEN.replace('then: {Note', 'then: {typo'));
  const file = 'spec/main.scenarios.yaml';
  const invalid = jsonCLI(dir, 'check').diagnostics[0];
  assert.equal(invalid.code, 'scenario.structure');
  assert.equal(invalid.field, 'then.typo');
  assert.equal(invalid.scenario, 'note/edit');
  assert.equal(invalid.location.file, file);
  assert.equal(invalid.location.line, 9);
  assert.ok(invalid.location.column > 1);
  writeFileSync(join(dir, file), CLI_SCEN.replace('Edit:', 'Missing:'));
  const failed = jsonCLI(dir, 'check');
  assert.equal(failed.summary.passed, 0);
  assert.equal(failed.diagnostics[0].code, 'scenario.command');
  assert.equal(failed.diagnostics[0].command, 'Missing');
  assert.equal(failed.diagnostics[0].location.line, 4);
  writeFileSync(join(dir, 'tsp/main.tsp'), 'model Broken { value: Unknown; }');
  const model = jsonCLI(dir, 'check');
  assert.equal(model.ok, false);
  assert.equal(model.summary.total, 0);
  assert.equal(model.diagnostics[0].location.file, 'tsp/main.tsp');
  assert.equal(model.diagnostics[0].source, 'model');
  writeFileSync(join(dir, 'profile.yaml'), 'project: [');
  const profile = jsonCLI(dir, 'check').diagnostics[0];
  assert.equal(profile.code, 'profile.invalid');
  assert.equal(profile.location.file, 'profile.yaml');
});

test('lint: исходные условия с координатами; именованное правило не считается повтором', () => {
  const dir = project(CLI_MODEL, CLI_SCEN);
  const doc = jsonCLI(dir, 'lint');
  assert.ok(doc.ok);
  const repeated = doc.diagnostics.filter((d: any) => d.code === 'lint.repeated-condition');
  assert.equal(repeated.length, 1);
  assert.equal(repeated[0].command, 'Note.Copy');
  assert.equal(repeated[0].location.file, 'tsp/main.tsp');
  assert.ok(doc.diagnostics.some((d: any) => d.code === 'lint.label'));
  const named = project(CLI_MODEL.replaceAll('self.amount > 0', 'positive').replace('@aggregate', '@aggregate @rule("positive", "self.amount > 0")'), CLI_SCEN);
  const result = jsonCLI(named, 'lint');
  assert.ok(result.ok);
  assert.ok(result.diagnostics.every((d: any) => d.code !== 'lint.repeated-condition'));
  assert.equal(existsSync(join(named, 'out')), false);
  // принятое замечание — по адресу и с причиной; остальные остаются, ненужное исключение названо
  const id = repeated[0].id;
  assert.match(id, /^repeated-condition:Note\.Copy\.@guard\./);
  writeFileSync(join(dir, 'lint.yaml'), `- { id: '${id}', why: разные правила }\n- { id: 'label:Note.Gone', why: было }\n`);
  const kept = jsonCLI(dir, 'lint').diagnostics;
  assert.deepEqual(kept.filter((d: any) => d.code !== 'lint.label').map((d: any) => [d.code, d.id]), [['lint.exception', 'label:Note.Gone']]);
  assert.equal(kept.filter((d: any) => d.code === 'lint.label').length, doc.diagnostics.filter((d: any) => d.code === 'lint.label').length);
  writeFileSync(join(dir, 'lint.yaml'), `- { id: '${id}' }\n`);
  assert.equal(jsonCLI(dir, 'lint').diagnostics[0].code, 'lint.exceptions');
});

test('fmt: проверка без записи, сохранение комментариев и @scale, идемпотентность и проверка до записи', () => {
  const dir = project(CLI_MODEL, CLI_SCEN);
  const yaml = join(dir, 'spec/main.scenarios.yaml'), tsp = join(dir, 'tsp/main.tsp');
  const original = readFileSync(tsp, 'utf8');
  const dirty = jsonCLI(dir, 'fmt', '--check');
  assert.equal(dirty.ok, false);
  assert.deepEqual(dirty.changed, ['spec/main.scenarios.yaml', 'tsp/main.tsp']);
  assert.equal(readFileSync(yaml, 'utf8'), CLI_SCEN);
  writeFileSync(yaml, 'scenarios: [');
  assert.equal(jsonCLI(dir, 'fmt', '--write').ok, false);
  assert.equal(readFileSync(tsp, 'utf8'), original);
  writeFileSync(yaml, CLI_SCEN);
  // ошибка в одном файле не скрывает отличий в остальных; --write не пишет ничего
  const broken = join(dir, 'spec/broken.scenarios.yaml');
  writeFileSync(broken, 'scenarios: [');
  const mixed = jsonCLI(dir, 'fmt', '--check');
  assert.deepEqual(mixed.diagnostics.map((d: any) => `${d.code} ${d.location?.file}`).sort(),
    ['format.required spec/main.scenarios.yaml', 'format.required tsp/main.tsp', 'scenario.yaml spec/broken.scenarios.yaml']);
  assert.deepEqual(mixed.changed, mixed.diagnostics.filter((d: any) => d.code === 'format.required').map((d: any) => d.location.file));
  assert.equal(jsonCLI(dir, 'fmt', '--write').ok, false);
  assert.equal(readFileSync(yaml, 'utf8'), CLI_SCEN);
  assert.equal(readFileSync(tsp, 'utf8'), original);
  rmSync(broken);
  const formatted = jsonCLI(dir, 'fmt', '--write');
  assert.ok(formatted.ok, JSON.stringify(formatted));
  assert.match(readFileSync(yaml, 'utf8'), /60\.00.*# сумма/);
  assert.match(readFileSync(tsp, 'utf8'), /\/\/ Текст для читателя/);
  const clean = jsonCLI(dir, 'fmt', '--check');
  assert.ok(clean.ok, JSON.stringify(clean));
  assert.deepEqual(clean.changed, []);
  assert.equal(jsonCLI(dir, 'check').summary.passed, 1);
});

test('зависимости CEL: строка и переменная exists не загружают связь, время или календарь', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a", tags: #["ok"] })
model Note { id: string; @status status: S; text: string; tags: string[]; @ref(Note, "parent") parentId?: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @guard("self.tags.exists(parent, parent == 'ok')", HasUsers)
  @effect("text", "'parent.text now addWorkHours('")
  Edit(): void;
}
`, SCEN(`
  - id: edit/text
    title: строка с именем связи
    section: s
    given: { Note: { status: Active, parentId: n-missing } }
    when: { Edit: {}, by: Clerk }
    then: { Note: { text: "parent.text now addWorkHours(" }, events: [] }
`));
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  assert.doesNotMatch(goText(dir), /now := s\.now\(\)|var parent \*Note|wcal :=/);
  goTest(dir);
});

test('зависимости CEL: creates.when читает ранее созданный объект после раскрытия @rule', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1" })
@rule("needsCopy", "original.text == 'yes'")
model Box { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "" })
model Note { id: string; @status status: S; text: string; }
@commands(Box)
interface Boxes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ creates: #[
    #{ as: "original", aggregate: "Note", status: S.Active, id: "'first'", set: #{ text: "input.text" } },
    #{ as: "copy", aggregate: "Note", status: S.Active, id: "'second'", when: "needsCopy", set: #{ text: "original.text" } }
  ] })
  Plan(text: string): void;
}
`;
  const dir = project(model, SCEN(`
  - id: plan/two
    title: нужна копия
    section: s
    given: { Box: { status: Active } }
    when: { Plan: { text: "yes" }, by: Clerk }
    then: { created: { Note: [{ id: first, text: "yes" }, { id: second, text: "yes" }] }, events: [] }
  - id: plan/one
    title: без копии
    section: s
    given: { Box: { status: Active } }
    when: { Plan: { text: "no" }, by: Clerk }
    then: { created: { Note: { id: first, text: "no" } }, events: [] }
`));
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  goTest(dir);
  const optional = model.replace('as: "original"', 'as: "original", when: "input.text != \'\'"')
    .replace('text: "original.text"', `text: "'original.text'"`);
  const bad = specscript(project(optional, SCEN('  []')), 'ir');
  assert.ok(!bad.ok);
  assert.match(bad.out, /читает «original».*создаётся по условию/);
  const literal = specscript(project(optional.replace('when: "needsCopy"', 'when: "true"'), SCEN('  []')), 'ir');
  assert.ok(literal.ok, literal.out);
});

test('зависимости CEL: invokes и invokesEach видят исходное значение связи в аргументах', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a" })
model Note { id: string; @status status: S; text: string; }
@commands(Note)
interface Notes {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("text", "input.text")
  Write(text: string): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1" })
@rule("selected", "has(input.sourceId)")
model Box { id: string; @status status: S; }
@commands(Box)
interface Boxes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ when: "selected", invokes: #[
    #{ command: "source.Write", args: #{ text: "'new'" } },
    #{ command: "target.Write", args: #{ text: "source.text" } }
  ], invokesEach: #{ command: "others.Write", when: "item.text != source.text", args: #{ text: "source.text" } } })
  @branch(#{ emits: #[] })
  CopyText(@ref(Note, "source") sourceId?: string, @ref(Note, "target") targetId: string, @refs(Note, "others") otherIds: string[]): void;
}
`, SCEN(`
  - id: copy/text
    title: переносим исходный текст
    section: s
    given:
      Box: { status: Active }
      Note: [{ id: n-1, status: Active, text: old }, { id: n-2, status: Active, text: b }, { id: n-3, status: Active, text: c }]
    when: { CopyText: { sourceId: n-1, targetId: n-2, otherIds: [n-3] }, by: Clerk }
    then:
      Note: [{ id: n-1, text: new }, { id: n-2, text: old }, { id: n-3, text: old }]
      events: []
`));
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  goTest(dir);
});

test('IR: проверка TypeSpec сохраняет исходные имена правил для повторной сборки и документации', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "ok" })
@rule("mine", "self.text == actor.id")
@rule("filled", "self.text != ''")
@rule("label", "self.text + '!'")
@readGuard("mine")
@invariant("hasText", "filled")
model Note { id: string; @status status: S; text: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ text: "label" } })
  Edit(): void;
}
`, SCEN('  []'));
  const r = specscript(dir, 'ir');
  assert.ok(r.ok, r.out);
  const ir = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8'));
  assert.deepEqual(ir.exprSrc.Note, { 'self.text == actor.id': 'mine', "self.text != ''": 'filled', "self.text + '!'": 'label' });
});

test('IR: @effect и одна безусловная @branch дают одинаковый план с раздельными координатами', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a" })
model Note { id: string; @status status: S; text: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @effect("text", "input.text")
  Edit(text: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ text: "input.text" } })
  Rewrite(text: string): void;
}
`, SCEN('  []'));
  const result = specscript(dir, 'ir');
  assert.ok(result.ok, result.out);
  const ir = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8'));
  const { Edit, Rewrite } = ir.aggregates.Note.commands;
  assert.equal(ir.irVersion, 1);
  assert.deepEqual(Edit.branches, Rewrite.branches);
  assert.deepEqual(Edit.branches, [{ set: { text: 'input.text' }, emits: [], creates: [], invokes: [], invokesEach: [] }]);
  const lines = readFileSync(join(dir, 'tsp/main.tsp'), 'utf8').split('\n');
  const edit = ir.commandSources['Note.Edit'], rewrite = ir.commandSources['Note.Rewrite'];
  for (const [at, text] of [[edit.declaration, 'Edit('], [edit.effects.text, '@effect'], [rewrite.branches[0], '@branch']]) {
    assert.equal(at.file, 'tsp/main.tsp');
    assert.ok(lines[at.line - 1].slice(at.column - 1).startsWith(text));
  }
});

test('IR: CEL в @creates простой команды проверяется до генерации', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a" })
model Note { id: string; @status status: S; text: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @creates(Note, S.Active, #{ set: #{ missingField: "self.text" } })
  Copy(): void;
}
`, SCEN('  []'));
  const result = specscript(dir, 'ir');
  assert.ok(!result.ok, result.out);
  assert.match(result.out, /Note\.Copy: у Note нет поля «missingField»/);
});

test('check --strict: отказ по роли или условию не заменяет переход; запрет по статусу покрывается отдельно', () => {
  const denied = `
  - id: close/role
    title: Нет прав
    section: s
    given: { Task: { status: Open } }
    when: { Close: {}, by: Viewer }
    then: { error: ActorNotAllowed }
  - id: close/guard
    title: Есть долг
    section: s
    given: { Task: { status: Open, debt: 1 } }
    when: { Close: {}, by: Clerk }
    then: { error: HasDebt }
  - id: close/done
    title: Уже закрыта
    section: s
    given: { Task: { status: Done } }
    when: { Close: {}, by: Clerk }
    then: { error: Closed }
`;
  const dir = project(`
enum Actor { Clerk, Viewer, System }
enum S { Open, Done }
@error model Closed {}
@error model HasDebt {}
@aggregate @initial(S.Open) @terminal(S.Done)
@sample(#{ id: "t-1", debt: 0 })
model Task { id: string; @status status: S; debt: int64; }
@commands(Task)
interface Tasks {
  @by(Actor.Clerk) @from(S.Open) @forbidden(S.Done, Closed)
  @guard("self.debt == 0", HasDebt) @to(S.Done) Close(): void;
}
`, SCEN(denied));
  const local = specscript(dir, 'check');
  assert.ok(local.ok, local.out);
  assert.match(local.out, /Решено, но нет сценария \(1\):\s+- Open × Close/);
  const strict = specscript(dir, 'check', '--strict');
  assert.ok(!strict.ok, strict.out);
  assert.match(strict.out, /--strict:.*покрытии: 1/);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), SCEN(denied + `
  - id: close/ok
    title: Закрыть
    section: s
    given: { Task: { status: Open } }
    when: { Close: {}, by: Clerk }
    then: { Task: { status: Done } }
`));
  const covered = specscript(dir, 'check', '--strict', 'spec/main.scenarios.yaml');
  assert.ok(covered.ok, covered.out);
});

test('@hasMany по необязательной ссылке: запись без значения ничья — симулятор, Go в памяти', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@hasMany("users", User, "companyId")
@sample(#{ id: "co-1", name: "А" })
model Company { id: string; @status status: S; name: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "u-1", login: "a" })
model User { id: string; @status status: S; login: string; @ref(Company, "company") companyId?: string; }
@views(Company)
interface CompanyViews {
  @by(Actor.Clerk) @filter("size(users) > 0") WithUsers(): Company[];
}
@commands(Company)
interface CompanyCommands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("size(users) == 0", HasUsers) @effect("name", "input.name")
  Rename(name: string): void;
}
`, SCEN(`
  - id: view
    section: s
    title: компании с пользователями
    given:
      Company: [{ id: co-1, status: Active, name: А }, { id: co-2, status: Active, name: Б }]
      User: [{ id: u-1, status: Active, login: a, companyId: co-1 }, { id: u-2, status: Active, login: b }]
    query:
      WithUsers: {}
      by: Clerk
    then: { ids: [co-1] }
  - id: rename/ok
    section: s
    title: пользователь без компании не считается
    given:
      Company: { id: co-2, status: Active, name: Б }
      User: { id: u-2, status: Active, login: b }
    when:
      Rename: { name: В }
      by: Clerk
    then:
      Company: { id: co-2, name: В }
  - id: rename/has-users
    section: s
    title: есть пользователи — отказ
    given:
      Company: { id: co-1, status: Active, name: А }
      User: [{ id: u-1, status: Active, login: a, companyId: co-1 }, { id: u-2, status: Active, login: b }]
    when:
      Rename: { name: В }
      by: Clerk
    then: { error: HasUsers }
`));
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  assert.match(goText(dir), /x\.CompanyID != nil && \*x\.CompanyID == id/);
  goTest(dir);
});

const FACTORY = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "co-1", userIds: #[] })
model Company { id: string; @status status: S; @refs(User, "users") userIds: string[]; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "u-1", login: "a" })
model User { id: string; @status status: S; login: string; @ref(Company, "home") homeId?: string; }
@event model UserCreated { userId: string; login: string; }
@event model UserAttached { companyId: string; newUserId: string; }
@commands(Company)
interface CompanyCommands {
  @by(Actor.System) @internalCommand @from(S.Active)
  @guard("added.login != ''", HasUsers)
  @branch(#{ set: #{ userIds: "self.userIds + [input.newUserId]" }, emits: #["UserAttached"] })
  AttachUser(@ref(User, "added") newUserId: string): void;
}
`;

test('contexts: разрешение на ссылку не разрешает вызов; запрет останавливает check и gen до записи IR', () => {
  const dir = project(FACTORY + `
@commands(User)
interface UserCommands {
  @by(Actor.Clerk) @factory
  @branch(#{ set: #{ login: "input.login" },
    invokes: #[#{ command: "company.AttachUser", args: #{ newUserId: "self.id" } }] })
  CreateUser(login: string, @ref(Company, "company") companyId: string): void;
}`, SCEN('  []'));
  const file = join(dir, 'profile.yaml'), base = readFileSync(file, 'utf8');
  const configure = (actions: string) => writeFileSync(file, base + `
contexts:
  Directory: {aggregates: [Company], allow: {Accounts: [ref, read]}}
  Accounts: {aggregates: [User], allow: {Directory: [${actions}]}}
`);
  const inventory = jsonCLI(dir, 'contexts');
  assert.ok(inventory.ok, JSON.stringify(inventory));
  assert.equal(inventory.result.configured, false);
  assert.deepEqual(inventory.result.edges.map((e: any) => [e.action, e.path]), [
    ['ref', ['Company.userIds', 'User']], ['read', ['Company.AttachUser', 'added', 'User']],
    ['ref', ['User.homeId', 'Company']], ['call', ['User.CreateUser', 'company', 'Company.AttachUser']],
  ]);
  assert.ok(!existsSync(join(dir, 'out')));
  const plain = specscript(dir, 'ir');
  assert.ok(plain.ok, plain.out);
  const irPath = join(dir, 'out/model.ir.json'), before = readFileSync(irPath, 'utf8');
  configure('ref, call');
  const valid = jsonCLI(dir, 'contexts');
  assert.ok(valid.ok, JSON.stringify(valid));
  assert.ok(valid.result.edges.every((e: any) => e.allowed));
  assert.ok(specscript(dir, 'ir').ok);
  assert.equal(readFileSync(irPath, 'utf8'), before);
  configure('ref');
  const tsp = join(dir, 'tsp/main.tsp');
  writeFileSync(tsp, '\n' + readFileSync(tsp, 'utf8')); // изменились бы координаты в IR
  const denied = jsonCLI(dir, 'contexts');
  assert.equal(denied.ok, false);
  assert.deepEqual(denied.result.edges.map((e: any) => e.allowed), [true, true, true, false]);
  const [d] = denied.diagnostics;
  assert.deepEqual([d.code, d.from, d.to, d.action, d.branch], ['contexts.denied', 'Accounts', 'Directory', 'call', 0]);
  assert.deepEqual(d.path, ['User.CreateUser', 'company', 'Company.AttachUser']);
  assert.match(readFileSync(tsp, 'utf8').split('\n')[d.location.line - 1], /@branch/);
  assert.deepEqual(jsonCLI(dir, 'check').diagnostics, [d]);
  const gen = specscript(dir, 'gen');
  assert.equal(gen.ok, false);
  assert.match(gen.out, /contexts\.Accounts\.allow\.Directory/);
  assert.equal(readFileSync(irPath, 'utf8'), before);
  assert.ok(!existsSync(join(dir, 'go/domain')));
  writeFileSync(file, base + 'contexts: { All: { aggregates: [Company, User] } }\n');
  assert.deepEqual(jsonCLI(dir, 'contexts').result.edges, []);
});

test('contexts: self.owner.name и owner.name требуют одного разрешения read, своё поле — нет', () => {
  const model = (guard: string) => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", title: "T" })
model Team { id: string; @status status: S; title: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "u-1", name: "A" })
model User { id: string; @status status: S; name: string; @ref(Team, "team") teamId?: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", ownerId: "u-1", watcherIds: #[] })
model Note { id: string; @status status: S; @ref(User, "owner") ownerId: string; @refs(User, "watchers") watcherIds: string[]; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("${guard}", HasUsers)
  Edit(): void;
}`;
  const contexts = (actions: string) => `
contexts:
  Notes: {aggregates: [Note], allow: {Users: [${actions}]}}
  Users: {aggregates: [User, Team], allow: {}}
`;
  const reads = (guard: string, actions = 'ref') => {
    const dir = project(model(guard), SCEN('  []'));
    writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8') + contexts(actions));
    const doc = jsonCLI(dir, 'contexts');
    if (!doc.ok) assert.equal(specscript(dir, 'ir').ok, false, 'запрет останавливает ir');
    return doc.diagnostics.filter((d: any) => d.code === 'contexts.denied').map((d: any) => `${d.action} ${d.path.join(' → ')}`);
  };
  assert.deepEqual(reads("owner.name != ''"), ['read Note.Edit → owner → User']);
  assert.deepEqual(reads("self.owner.name != ''"), ['read Note.Edit → owner → User']);
  assert.deepEqual(reads("self.ownerId != ''"), []);
  assert.deepEqual(reads("has(self.owner.teamId) && self.owner.team.title != ''"), ['read Note.Edit → owner → User', 'read Note.Edit → owner → team → Team']);
  assert.deepEqual(reads("self.watchers.exists(w, w.name != '')"), ['read Note.Edit → watchers → User']);
  // локальное имя макроса self не путается с записью
  assert.deepEqual(reads("self.watcherIds.exists(self, self != '')"), []);
  assert.deepEqual(reads("self.owner.name != ''", 'ref, read'), []);
  assert.deepEqual(reads("owner.name != ''", 'ref, read'), []);
});

test('contexts и impact: чтение связи сохраняется после «+», map, filter и ?: (R01)', () => {
  const model = (guard: string) => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", title: "T" })
model Team { id: string; @status status: S; title: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "u-1", name: "A", teamId: "t-1" })
model User { id: string; @status status: S; name: string; @ref(Team, "team") teamId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", watcherIds: #[], approverIds: #[] })
model Note { id: string; @status status: S; @refs(User, "watchers") watcherIds: string[]; @refs(User, "approvers") approverIds: string[]; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("${guard}", HasUsers)
  Edit(): void;
}`;
  const run = (guard: string) => {
    const dir = project(model(guard), SCEN('  []'));
    writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8') + `
contexts:
  Notes: {aggregates: [Note], allow: {Users: [ref, read]}}
  Users: {aggregates: [User], allow: {Teams: [ref]}}
  Teams: {aggregates: [Team]}
`);
    const doc = jsonCLI(dir, 'contexts');
    return { dir, denied: doc.diagnostics.filter((d: any) => d.code === 'contexts.denied').map((d: any) => `${d.action} ${d.path.join(' → ')}`) };
  };
  const team = (via: string) => [`read Note.Edit → ${via} → team → Team`];
  assert.deepEqual(run("watchers.exists(w, w.team.title != '')").denied, team('watchers'));
  assert.deepEqual(run("(watchers + approvers).exists(w, w.team.title != '')").denied, [...team('watchers'), ...team('approvers')]);
  assert.deepEqual(run("watchers.map(w, w).exists(w, w.team.title != '')").denied, team('watchers'));
  assert.deepEqual(run("watchers.filter(w, w.name != '').exists(w, w.team.title != '')").denied, team('watchers'));
  assert.deepEqual(run("(size(watchers) > 0 ? watchers : approvers).exists(w, w.team.title != '')").denied, [...team('watchers'), ...team('approvers')]);
  assert.deepEqual(run("[watchers[0]].exists(w, w.team.title != '')").denied, team('watchers'));
  // map читает имя, но результат — строки, не записи User: Team не читается
  assert.deepEqual(run("watchers.map(w, w.name).exists(n, n != '')").denied, []);
  // только ключ — без чтения Team
  assert.deepEqual(run("watchers.exists(w, w.teamId != '')").denied, []);
  // вложенный макрос с тем же именем не теряет внешнюю привязку
  assert.deepEqual(run("watchers.exists(w, approvers.exists(w, w.name != '') && w.team.title != '')").denied, team('watchers'));
  // impact: поле Team.title влияет на команду, прочитанную через «+»
  const { dir } = run("(watchers + approvers).exists(w, w.team.title != '')");
  writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8').replace(/\ncontexts:[\s\S]*$/, '\n'));
  const impact = jsonCLI(dir, 'impact', 'Team.title');
  assert.match(JSON.stringify(impact.result), /Note\.Edit/);
});

test('contexts: @guard представления читает связи параметров, @filter — связи записи', () => {
  const run = (decorators: string) => {
    const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "u-1", name: "A" })
model User { id: string; @status status: S; name: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "p-1", name: "P" })
model Partner { id: string; @status status: S; name: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "i-1", ownerId: "u-1" })
model Item { id: string; @status status: S; @ref(User, "owner") ownerId: string; }
@views(Item)
interface Items { @by(Actor.Clerk) ${decorators} ByOwner(@ref(Partner, "owner") ownerId: string): Item[]; }
`, SCEN('  []'));
    writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8') + `
contexts:
  Items: {aggregates: [Item], allow: {Users: [ref], Partners: [ref]}}
  Users: {aggregates: [User]}
  Partners: {aggregates: [Partner]}
`);
    const doc = jsonCLI(dir, 'contexts');
    return doc.diagnostics.filter((d: any) => d.code === 'contexts.denied').map((d: any) => d.to).sort();
  };
  assert.deepEqual(run(`@filter("owner.name != ''")`), ['Users']);
  assert.deepEqual(run(`@guard("owner.name != ''", HasUsers)`), ['Partners']);
  assert.deepEqual(run(`@filter("owner.name != ''") @guard("owner.name != ''", HasUsers)`), ['Partners', 'Users']);
});

// Связь параметра и связь записи с одним именем: симулятор подставлял в @filter и @project запись параметра, Go — запись строки (1.107)
test('представление: в @filter и @project связь записи, а не одноимённая связь параметра, — и в симуляторе, и в Go', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1", name: "C" })
model City { id: string; @status status: S; name: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "u-1", name: "A", cityId: "c-1" })
model User { id: string; @status status: S; name: string; @ref(City, "city") cityId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "i-1", ownerId: "u-1" })
model Item { id: string; @status status: S; @ref(User, "owner") ownerId: string; }
model ItemRow { id: string; owner: string; }
@views(Item)
interface Items {
  @by(Actor.Clerk) @guard("owner.name != ''", HasUsers) @filter("owner.city.name == 'Тула' && owner.id != input.ownerId")
  @project(#{ id: "self.id", owner: "owner.name" })
  Others(@ref(User, "owner") ownerId: string): ItemRow[];
}
`, SCEN(`
  - id: others
    section: s
    title: Записи других владельцев из Тулы
    given:
      City: [{ id: c-1, status: Active, name: Тула }, { id: c-2, status: Active, name: Орёл }]
      User: [{ id: u-1, status: Active, name: Аня, cityId: c-2 }, { id: u-2, status: Active, name: Боря, cityId: c-1 }]
      Item: [{ id: i-1, status: Active, ownerId: u-1 }, { id: i-2, status: Active, ownerId: u-2 }]
    query: { Others: { ownerId: u-1 }, by: Clerk }
    then: { items: [{ id: i-2, owner: Боря }] }`));
  const checked = specscript(dir, 'check');
  assert.equal(checked.status, 0, checked.out);
  const gen = specscript(dir, 'gen');
  assert.equal(gen.status, 0, gen.out);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  const go = specscript(dir, 'parity', '--include-reads');
  assert.equal(go.status, 0, go.out);
});

test('contexts: чтение через правило, сортировку и обратную связь отличается от проверки своего ключа', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@hasMany("notes", Note, "unitId")
@sample(#{id:"u-1",name:"A"})
model Unit {id:string; @status status:S; name:string;}
@aggregate @initial(S.Active) @terminal()
@sample(#{id:"n-1",unitId:"u-1"})
@rule("named", "unit.name != ''")
@readGuard("named")
model Note {id:string; @status status:S; @ref(Unit, "unit") unitId:string;}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("self.unitId != 'unit.name'", HasUsers)
  Local():void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("named", HasUsers)
  Remote():void;
}
@views(Note)
interface Lists { @by(Actor.Clerk) @orderBy("unit.name") ByUnit():Note[]; }
@views(Unit)
interface Units { @by(Actor.Clerk) @filter("notes.exists(n, n.id != '')") WithNotes():Unit[]; }
`, SCEN('  []'));
  const report = jsonCLI(dir, 'contexts');
  assert.ok(report.ok, JSON.stringify(report));
  const reads = report.result.edges.filter((e: any) => e.action === 'read');
  assert.deepEqual(reads.map((e: any) => e.path), [
    ['Note.read', 'unit', 'Unit'], ['Note.Remote', 'unit', 'Unit'],
    ['Note.ByUnit', 'unit.name', 'Unit'], ['Unit.WithNotes', 'notes', 'Note'],
  ]);
});

test('contexts: неполный профиль, дубли, неизвестные имена и разрешения не отключают проверку', () => {
  const dir = project(CLI_MODEL, SCEN('  []')), file = join(dir, 'profile.yaml'), base = readFileSync(file, 'utf8');
  for (const [value, reason] of [
    ['null', 'карта'], ['{}', 'карта'], ['{A: {aggregates: [Other]}}', 'неизвестный агрегат'],
    ['{A: {aggregates: [Note]}, B: {aggregates: [Note]}}', 'уже указан'],
    ['{A: {aggregates: [Note], allow: {B: [call]}}}', 'неизвестный контекст'],
    ['{A: {aggregates: [Note], alow: {}}}', 'alow'],
  ]) {
    writeFileSync(file, `${base}contexts: ${value}\n`);
    const report = jsonCLI(dir, 'check');
    assert.equal(report.ok, false);
    assert.equal(report.diagnostics[0].code, 'contexts.invalid');
    assert.ok(report.diagnostics[0].message.includes(reason), JSON.stringify(report));
  }
  const pair = project(FACTORY, SCEN('  []'));
  for (const [value, reason] of [
    ['{A: {aggregates: [Company]}}', 'не задан контекст для User'],
    ['{A: {aggregates: [Company], allow: {B: [write]}}, B: {aggregates: [User]}}', 'ref, read, create, call'],
  ]) {
    writeFileSync(join(pair, 'profile.yaml'), `${base}contexts: ${value}\n`);
    const doc = jsonCLI(pair, 'contexts');
    assert.equal(doc.diagnostics[0].code, 'contexts.invalid');
    assert.ok(doc.diagnostics[0].message.includes(reason), JSON.stringify(doc));
  }
});

test('invokes в фабрике: по связи параметра, self — новый агрегат, после его записи; события вызванной — раньше', () => {
  const dir = project(FACTORY + `
@commands(User)
interface UserCommands {
  @by(Actor.Clerk) @factory
  @branch(#{ set: #{ login: "input.login" }, emits: #["UserCreated"],
             invokes: #[#{ command: "company.AttachUser", when: "has(input.companyId)", args: #{ newUserId: "self.id" } }] })
  CreateUser(login: string, @ref(Company, "company") companyId?: string): void;
}
`, SCEN(`
  - id: create/attach
    section: s
    title: пользователь сразу в компании
    given:
      Company: { id: co-1, status: Active, userIds: [] }
    when:
      CreateUser: { login: a, companyId: co-1 }
      by: Clerk
    then:
      created:
        User: { id: user-new, login: a }
      Company: { id: co-1, userIds: [user-new] }
      events: [{ UserAttached: { companyId: co-1, newUserId: user-new } }, { UserCreated: { userId: user-new, login: a } }]
  - id: create/alone
    section: s
    title: без компании — не вызывается
    given: {}
    when:
      CreateUser: { login: a }
      by: Clerk
    then:
      created:
        User: { id: user-new, login: a }
      events: [UserCreated]
  - id: create/no-company
    section: s
    title: компании нет — отказ
    given: {}
    when:
      CreateUser: { login: a, companyId: co-9 }
      by: Clerk
    then: { error: NotFound }
  - id: create/refused
    section: s
    title: вызванная отказывает — пользователь не создан
    given:
      Company: { id: co-1, status: Active, userIds: [] }
    when:
      CreateUser: { login: "", companyId: co-1 }
      by: Clerk
    then: { error: HasUsers }
`));
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const go = goText(dir);
  // вызов — после Create нового агрегата
  assert.ok(go.indexOf('st.Users().Create(ctx, x)') < go.indexOf('for _, call := range invoked'), 'invokes фабрики — после записи');
  goTest(dir);
});

test('invokes в фабрике: только связи параметров; invokesEach — нет', () => {
  const dir = project(FACTORY + `
@commands(User)
interface UserCommands {
  @by(Actor.Clerk) @factory
  @branch(#{ set: #{ login: "input.login" }, emits: #[], invokes: #[#{ command: "home.AttachUser", when: "has(self.homeId)", args: #{ newUserId: "self.id" } }] })
  CreateUser(login: string): void;
  @by(Actor.Clerk) @factory
  @branch(#{ set: #{ login: "input.login" }, emits: #[], invokesEach: #{ command: "companies.AttachUser", args: #{ newUserId: "self.id" } } })
  CreateMany(login: string, @refs(Company, "companies") companyIds: string[]): void;
}
`, SCEN(''));
  const r = specscript(dir, 'ir');
  assert.ok(!r.ok);
  assert.match(r.out, /CreateUser: invokes «home» — в фабрике только связи параметров/);
  assert.match(r.out, /CreateMany: invokesEach в фабрике не поддержан/);
});

test('вызванная команда без System в @by — ошибка модели (Go вызывает её от имени системы)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "co-1", n: 0 })
model Company { id: string; @status status: S; n: int32; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "u-1", companyId: "co-1" })
model User { id: string; @status status: S; @ref(Company, "company") companyId: string; }
@commands(Company)
interface CompanyCommands {
  @by(Actor.Clerk) @internalCommand @from(S.Active) @keepStatus @effect("n", "self.n + 1") Count(): void;
}
@commands(User)
interface UserCommands {
  @by(Actor.Clerk) @from(S.Active) @branch(#{ to: S.Active, invokes: #[#{ command: "company.Count" }] }) Touch(): void;
}
`, SCEN(''));
  const r = specscript(dir, 'ir');
  assert.ok(!r.ok);
  assert.match(r.out, /Touch: invokes company\.Count — вызванная команда выполняется от имени системы: добавьте System в @by команды Company\.Count \(сейчас Clerk\)/);
});

test('поле на месте служебной колонки (storage.audit: created_at) — понятная ошибка, а не «specified more than once» в базе', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "d-1", createdAt: "2026-11-01T10:00:00Z" })
model Doc { id: string; @status status: S; createdAt: utcDateTime; }
`, SCEN(''));
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres, audit: true }\napi: { kind: http }\n');
  const r = specscript(dir, 'gen');
  assert.ok(!r.ok);
  assert.match(r.out, /Doc\.createdAt: колонка docs?\.created_at — служебная \(когда создана строка \(storage\.audit\)\)/);
});

test('actor.id в ссылку на участника без as: в сценарии — замечание check (в Postgres пустой числовой ключ не пройдёт)', () => {
  const dir = project(COMMON + `
@aggregate @participant @initial(S.Active) @terminal()
@sample(#{ id: "e-1", name: "Иванов" })
model Employee { id: string; @status status: S; name: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", title: "задача" })
model Task { id: string; @status status: S; title: string; @ref(Employee, "owner") ownerId?: string; }
@commands(Task)
interface TaskCommands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("ownerId", "actor.id") Take(): void;
}
`, SCEN(`
  - id: take/with-as
    section: s
    title: взял сотрудник e-1
    given: { Task: { id: t-1, status: Active }, Employee: { id: e-1, status: Active } }
    when:
      Take: {}
      by: Clerk
      as: e-1
    then:
      Task: { ownerId: e-1 }
  - id: take/no-as
    section: s
    title: без as
    given: { Task: { id: t-1, status: Active } }
    when:
      Take: {}
      by: Clerk
    then:
      Task: { status: Active }
`));
  const r = specscript(dir, 'check');
  assert.ok(r.ok, r.out);   // замечание, не ошибка: при ключе-коде и необязательной ссылке Postgres запишет NULL
  assert.match(r.out, /take\/no-as: Take пишет actor\.id в ссылку на участника Employee \(Task\.ownerId\), а as: нет/);
  assert.doesNotMatch(r.out, /take\/with-as: Take пишет/);
});

test('@eventField: actor.id — только в ссылку на участника (R02); ошибка — на своём декораторе при одноимённых полях (R10a)', () => {
  const model = (fields: string) => COMMON + `
@aggregate @participant @initial(S.Active) @terminal()
@sample(#{ id: "u-1", name: "Иванов" })
model User { id: string; @status status: S; name: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1" })
model Team { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1" })
@rule("me", "actor.id", "кто правит")
model Note { id: string; @status status: S; }
@event model Edited { noteId: string; @ref(Team, "team") teamId: string; @ref(User, "user") userId: string; plain: string; label?: string; }
@event model Tagged { noteId: string; label?: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @emits(Edited, Tagged)
${fields}
  Edit(teamId: string, userId: string, plain: string, label?: string): void;
}`;
  const lineOf = (text: string, needle: string) => text.split('\n').findIndex(l => l.includes(needle)) + 5;
  const errs = (fields: string) => jsonCLI(project(model(fields), SCEN('')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => `${d.message} @${d.location?.line}`).join('\n');
  const bad = '  @eventField(Edited, "teamId", "actor.id")';
  assert.match(errs(bad), new RegExp(`actor\\.id — участник \\(User\\), а поле teamId события Edited ссылается на Team @${lineOf(model(bad), 'teamId", "actor.id')}$`, 'm'));
  // через правило — то же значение
  assert.match(errs('  @eventField(Edited, "teamId", "me")'), /поле teamId события Edited ссылается на Team/);
  // ссылка на участника и строка без @ref — без ошибки: вид строки неизвестен
  assert.equal(errs('  @eventField(Edited, "userId", "actor.id")\n  @eventField(Edited, "plain", "actor.id")'), '');
  // R10a: опечатка в первом из двух одноимённых полей разных событий — на его строке
  const two = '  @eventField(Edited, "label", "input.typo")\n  @eventField(Tagged, "label", "input.plain")';
  assert.match(errs(two), new RegExp(`typo[^\\n]*@${lineOf(model(two), 'Edited, "label"')}$`, 'm'));
  const second = '  @eventField(Edited, "label", "input.plain")\n  @eventField(Tagged, "label", "input.typo")';
  assert.match(errs(second), new RegExp(`typo[^\\n]*@${lineOf(model(second), 'Tagged, "label"')}$`, 'm'));
  // повтор — на втором вхождении
  const dup = '  @eventField(Edited, "label", "input.plain")\n  @eventField(Edited, "label", "input.plain")';
  const dupLine = model(dup).split('\n').findLastIndex(l => l.includes('Edited, "label"')) + 5;
  assert.match(errs(dup), new RegExp(`задано дважды @${dupLine}$`, 'm'));
});

test('ссылки: вид сохраняется через input, self, @let, ветки, списки, creates, вызовы и события (H1)', () => {
  const model = (decs: string, params = '') => COMMON + `
@aggregate @participant @initial(S.Active) @terminal()
@sample(#{ id: "u-1" })
model User { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", memberIds: #[] })
model Team { id: string; @status status: S; @refs(User, "members") memberIds: string[]; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", teamIds: #[], label: "" })
model Note { id: string; @status status: S; @ref(Team, "team") teamId?: string; @ref(User, "author") authorId?: string;
  @refs(Team, "teams") teamIds: string[]; label: string; }
@event model Edited { noteId: string; @ref(Team, "team") teamId: string; plain: string; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus
  Join(@ref(User, "who") userId: string): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)${decs.includes('@branch') ? '' : ' @keepStatus'}
  @emits(Edited)
${decs}
  Edit(@ref(User, "user") userId: string, @ref(Team, "team2") otherId: string, plain: string${params}): void;
}`;
  const errs = (decs: string, params?: string) => jsonCLI(project(model(decs, params), SCEN('  []')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  const ok = '  @eventField(Edited, "teamId", "input.otherId")\n  @eventField(Edited, "plain", "input.plain")';
  assert.equal(errs(ok), '');
  // поле агрегата: параметр-ссылка другого вида — путь от источника до назначения
  assert.match(errs(ok + '\n  @effect("teamId", "input.userId")'), /Note\.Edit: input\.userId — ссылка на User, а поле teamId ссылается на Team/);
  // id записи — ссылка на её агрегат; через @let — тот же вид
  assert.match(errs(ok + '\n  @effect("teamId", "self.id")'), /self\.id — ссылка на Note, а поле teamId ссылается на Team/);
  assert.match(errs(ok + '\n  @let("who", "input.userId", "кто")\n  @effect("teamId", "who")'), /ссылка на User, а поле teamId ссылается на Team/);
  // ветка ?: с чужим видом — ошибка, даже если другая ветка верна или неизвестна
  assert.match(errs(ok + '\n  @effect("teamId", "input.plain == \'\' ? input.otherId : input.userId")'), /ссылка на User, а поле teamId ссылается на Team/);
  // список: добавление в @refs
  assert.match(errs(ok + '\n  @effect("teamIds", "self.teamIds + [input.userId]")'), /ссылка на User, а поле teamIds ссылается на Team/);
  assert.equal(errs(ok + '\n  @effect("teamIds", "self.teamIds + [input.otherId]")'), '');
  // событие и аргумент вызова
  assert.match(errs('  @eventField(Edited, "teamId", "input.userId")\n  @eventField(Edited, "plain", "input.plain")'),
    /input\.userId — ссылка на User, а поле teamId события Edited ссылается на Team/);
  assert.match(errs(ok + '\n  @branch(#{ invokes: #[#{ command: "team3.Join", args: #{ userId: "input.otherId" } }] })', ', @ref(Team, "team3") teamRef: string'),
    /input\.otherId — ссылка на Team, а параметр userId вызова ссылается на User/);
  // сравнение ссылок разных видов никогда не истинно; actor.id — id того, кто выполняет: сравнивать можно
  assert.match(errs(ok + '\n  @guard("input.userId == input.otherId", HasUsers)'), /сравниваются ссылки разных видов: input\.userId — на User, input\.otherId — на Team/);
  assert.match(errs(ok + '\n  @guard("input.otherId in self.teamIds", HasUsers)'), /^$/);
  assert.equal(errs(ok + '\n  @guard("has(self.authorId) && self.authorId == actor.id", HasUsers)'), '');
  // строка без @ref — вид неизвестен: пишется куда угодно, как раньше
  assert.equal(errs(ok + '\n  @effect("teamId", "input.plain")\n  @effect("label", "input.userId")'), '');
});

test('единицы: @unit на скаляре поверх целого — хранение прежнее, операции и запись проверяются (H2, H3)', () => {
  const model = (decs: string, extra = '') => COMMON + `
@unit("RUB") scalar Rub extends int64;
@unit("USD") scalar Usd extends int64;
@unit("t") @scale(2) scalar Tons extends int64;
${extra}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "l-1", total: 0, usd: 0, tons: 0, n: 0, prices: #[] })
model Lot { id: string; @status status: S; total: Rub; usd: Usd; tons: Tons; n: int64; prices: Rub[]; }
@event model Shipped { lotId: string; cost: Rub; }
@commands(Lot)
interface Lots {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @emits(Shipped)
${decs}
  Edit(amount: Rub, k: int64, @scale(2) kg: Tons): void;
}`;
  const run = (decs: string, extra?: string) => jsonCLI(project(model(decs, extra), SCEN('  []')), 'ir');
  const errs = (decs: string, extra?: string) => run(decs, extra).diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  const ev = '  @eventField(Shipped, "cost", "input.amount")';
  // IR: тот же int; единица и масштаб — у поля, @scale поля совпадает с типом
  const dir = project(model(ev), SCEN('  []'));
  assert.ok(specscript(dir, 'ir').ok);
  const ir = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8'));
  assert.deepEqual([ir.aggregates.Lot.fields.total, ir.aggregates.Lot.fields.tons, ir.aggregates.Lot.commands.Edit.params.kg, ir.events.Shipped.cost],
    [{ type: 'int', unit: 'RUB' }, { type: 'int', unit: 't', scale: 2 }, { type: 'int', unit: 't', scale: 2 }, { type: 'int', unit: 'RUB' }]);
  // одна единица: ±, × на число, унарный минус, ?:, sum(), литералы и числа без единицы
  assert.equal(errs(ev + `
  @effect("total", "self.total + input.amount * input.k - 100")
  @effect("usd", "-self.usd")
  @effect("tons", "input.k > 0 ? input.kg : 0")
  @guard("self.total >= input.amount && sum(self.prices) > self.n", HasUsers)
  @effect("prices", "self.prices + [input.amount]")`), '');
  // составное: величина × величина, деление — число без единицы, пишется в поле с единицей
  assert.equal(errs(ev + '\n  @effect("total", "self.tons * input.amount / 100")'), '');
  // контрпримеры: сложение и сравнение разных единиц, разные валюты, запись не той единицы, ветки ?:
  assert.match(errs(ev + '\n  @effect("total", "self.total + self.tons")'), /\+: разные единицы — self\.total в RUB, self\.tons в t/);
  assert.match(errs(ev + '\n  @guard("self.total < self.usd", HasUsers)'), /<: разные единицы — self\.total в RUB, self\.usd в USD/);
  assert.match(errs(ev + '\n  @effect("total", "self.usd")'), /Lot\.Edit: self\.usd — в USD, а поле total — в RUB/);
  assert.match(errs(ev + '\n  @effect("total", "input.k > 0 ? self.total : self.usd")'), /ветки \?:: разные единицы/);
  assert.match(errs('  @eventField(Shipped, "cost", "input.kg * 2")'), /input\.kg \* 2 — в t, а поле cost события Shipped — в RUB/);
  assert.match(errs(ev + '\n  @effect("prices", "self.prices + [self.usd]")'), /\+: разные единицы|элементы списка/);
  // объявление: @scale поля не как у типа, @unit не у целого, одна единица — разные масштабы
  assert.match(errs(ev, 'model Bad { @scale(3) w: Tons; }'), /@scale\(3\) — у типа Tons @scale\(2\): масштаб задаёт тип/);
  assert.match(errs(ev, '@unit("x") scalar Code extends string;\nmodel Bad { c: Code; }'), /scalar Code: @unit — только у скаляра поверх целого/);
  assert.match(errs(ev, '@unit("t") scalar Tons3 extends int64;\nmodel Bad { w: Tons3; }'), /единица «t»: scalar Tons3 — без @scale \(целые\), а scalar Tons — @scale\(2\)|единица «t»: scalar Tons — @scale\(2\), а scalar Tons3 — без @scale/);
});

test('единицы: одна единица — один масштаб по эффективному типу: наследник скаляра, @scale поля, событие, параметр, порядок объявления (06)', () => {
  const run = (decls: string) => jsonCLI(project(COMMON + `
${decls}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "l-1" })
model Lot { id: string; @status status: S; }
`, SCEN('  []')), 'ir').diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.message);
  const money = '@unit("RUB") scalar Money extends int64;';
  const conflict = (decls: string, a: RegExp, b: RegExp) => {
    const e = run(decls);
    assert.equal(e.length, 1, e.join('\n'));
    assert.match(e[0], /единица «\w+»/, e[0]);
    assert.match(e[0], a, e[0]);
    assert.match(e[0], b, e[0]);
  };
  // наследник скаляра: Cents — RUB с @scale(2), Money — RUB без масштаба (целые); в любом порядке объявления
  conflict(`${money}\n@scale(2) scalar Cents extends Money;\nmodel M { c: Cents; m: Money; }`, /scalar Cents — @scale\(2\)/, /scalar Money — без @scale \(целые\)/);
  conflict(`@scale(2) scalar Cents extends Money;\n${money}\nmodel M { c: Cents; }`, /scalar Cents — @scale\(2\)/, /scalar Money — без @scale \(целые\)/);
  // @scale поля поверх типа с единицей
  conflict(`${money}\nmodel M { @scale(2) other: Money; }`, /M\.other — @scale\(2\)/, /scalar Money/);
  conflict(`${money}\n@event model Paid { @scale(2) amount: Money; }`, /Paid\.amount — @scale\(2\)/, /scalar Money/);
  conflict(`${money}\n@scale(2) scalar Cents extends Money;\nmodel M { xs: Cents[]; }`, /Cents/, /Money/);
  // независимые типы одной единицы — в обоих порядках
  conflict('@unit("t") scalar A extends int64;\n@unit("t") @scale(2) scalar B extends int64;\nmodel M { a: A; b: B; }', /scalar A/, /scalar B/);
  conflict('@unit("t") @scale(2) scalar B extends int64;\n@unit("t") scalar A extends int64;\nmodel M { a: A; b: B; }', /scalar A/, /scalar B/);
  // допустимо: повтор того же масштаба, разные единицы, @scale без единицы, параметр с масштабом типа
  assert.deepEqual(run(`@unit("t") @scale(2) scalar Tons extends int64;\n@scale(2) scalar Kilo extends Tons;\nmodel M { @scale(2) a: Tons; k: Kilo; }`), []);
  assert.deepEqual(run(`${money}\n@unit("USD") @scale(2) scalar Usd extends int64;\nmodel M { @scale(2) plain: int64; m: Money; u: Usd; }`), []);
});

test('единицы и ссылки: обе ветви ?:, каждый элемент in и каждое вложенное поле литерала (07)', () => {
  const model = (decs: string) => COMMON + `
@unit("RUB") scalar Money extends int64;
@unit("kg") scalar Kg extends int64;
model Line { amount: Money; note?: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1" })
model Team { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "u-1" })
model User { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", total: 0, weight: 0, teamId: "t-1", userId: "u-1", teamIds: #[], lines: #[] })
model Note { id: string; @status status: S; total: Money; weight: Kg; extraWeight?: Kg; extra?: Money; cap?: Money;
  @ref(Team, "team") teamId: string; @ref(User, "user") userId: string; @refs(Team, "teams") teamIds: string[]; lines: Line[]; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
${decs}
  Edit(k: int64): void;
}`;
  const errs = (decs: string) => jsonCLI(project(model(decs), SCEN('  []')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  // контрпримеры: in с литералом списка, in со ссылками, вложенное поле литерала, ветка необязательного значения
  assert.match(errs('  @guard("self.total in [self.weight]", HasUsers)'), /in: разные единицы — self\.total в RUB, self\.weight в kg/);
  assert.match(errs('  @guard("self.total in [0, self.weight]", HasUsers)'), /in: разные единицы/);
  assert.match(errs('  @guard("self.total in [self.weight, 0]", HasUsers)'), /in: разные единицы/);
  assert.match(errs('  @guard("self.teamId in [self.userId]", HasUsers)'), /сравниваются ссылки разных видов/);
  assert.match(errs('  @effect("lines", "self.lines + [{\'amount\': self.weight}]")'), /Note\.lines\[\]\.amount|lines\[\]\.amount/);
  assert.equal(errs('  @effect("lines", "self.lines + [{\'amount\': self.weight}]")'), 'Note.Edit: self.weight — в kg, а поле lines[].amount — в RUB');
  assert.equal(errs('  @effect("extra", "self.total > 0 ? self.total : self.extraWeight")'), 'CEL «self.total > 0 ? self.total : self.extraWeight»: ветки ?:: разные единицы — self.total в RUB, self.extraWeight в kg');
  assert.match(errs('  @effect("extra", "self.total > 0 ? self.total : self.extraWeight")'), /разные единицы|— в kg/);
  assert.match(errs('  @effect("extra", "self.total > 0 ? self.extraWeight : self.total")'), /разные единицы|— в kg/);
  assert.match(errs('  @effect("extra", "has(self.extraWeight) ? self.extraWeight : null")'), /— в kg, а поле extra — в RUB/);
  assert.match(errs('  @effect("extra", "self.total > 0 ? null : self.extraWeight")'), /— в kg/);
  // положительные: литерал без единицы, ссылки одного вида, поле той же единицы, Money и Money? в обоих порядках, null
  assert.equal(errs(`  @guard("self.total in [0, self.total] && self.teamId in [self.teamId] && self.teamId in self.teamIds", HasUsers)
  @effect("lines", "self.lines + [{'amount': self.total}, {'amount': 5, 'note': 'x'}]")
  @effect("extra", "self.total > 0 ? self.total : self.cap")
  @effect("cap", "self.total > 0 ? self.cap : self.total")`), '');
  assert.equal(errs(`  @effect("extra", "has(self.cap) ? self.cap : null")
  @effect("cap", "self.total > 0 ? null : self.total")`), '');
  // арифметика без единиц, деление и составные операции — как в 1.6.0
  assert.equal(errs('  @effect("total", "self.weight * self.total / 1000 + input.k")'), '');
});

test('единицы: каждое место записи — пара «несовместимое / допустимое» (07d)', () => {
  const model = (decs: string, box = 'total: Money; weight: Kg;', view = 'total: "self.total"') => COMMON + `
@unit("RUB") scalar Money extends int64;
@unit("kg") scalar Kg extends int64;
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", total: 0, weight: 0 })
model Box { id: string; @status status: S; ${box} }
@commands(Box)
interface Boxes {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("total", "input.amount")
  Fill(amount: Money): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", total: 0, weight: 0, boxId: "b-1", parts: #[] })
model Note { id: string; @status status: S; total: Money; weight: Kg; @ref(Box, "box") boxId: string; parts: Kg[]; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) ${decs.includes('@branch') ? '' : '@keepStatus'}
${decs}
  Edit(k: int64): void;
}
model Row { id: string; total: Money; }
@views(Note)
interface NoteViews { @by(Actor.Clerk) @project(#{ id: "self.id", ${view} }) Rows(): Row[]; }`;
  const errs = (decs: string, box?: string, view?: string) => jsonCLI(project(model(decs, box, view), SCEN('  []')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  const effect = (v: string) => `  @effect("total", "${v}")`;
  const pairs: [string, string, RegExp, string?, string?][] = [
    ['@effect', effect('self.weight'), /self\.weight — в kg, а поле total — в RUB/],
    ['creates.set', '  @creates(Box, S.Active, #{ set: #{ total: "self.weight" } })', /self\.weight — в kg, а поле total создаваемой записи — в RUB/],
    ['creates.copy', '  @creates(Box, S.Active, #{ copy: #["weight"] })', /copy weight: Note\.weight в kg, а Box\.weight — в RUB/, 'total: Money; weight: Money;'],
    ['invokes.args', '  @branch(#{ invokes: #[#{ command: "box.Fill", args: #{ amount: "self.weight" } }] })', /self\.weight — в kg, а параметр amount вызова — в RUB/],
    ['@project', '', /self\.weight — в kg, а .*— в RUB/, undefined, 'total: "self.weight"'],
    ['@let', '  @let("w", "self.weight", "вес")\n' + effect('w'), /— в kg, а поле total — в RUB/],
    ['вложенный вызов', effect('sum(self.parts)'), /sum\(self\.parts\) — в kg, а поле total — в RUB/],
  ];
  for (const [where, decs, bad, box, view] of pairs) {
    const e = errs(decs, box, view);
    assert.match(e, bad, `${where}: ${e}`);
  }
  // допустимые: та же единица на каждом месте
  assert.equal(errs(`  @creates(Box, S.Active, #{ set: #{ total: "self.total" }, copy: #["weight"] })
  @branch(#{ invokes: #[#{ command: "box.Fill", args: #{ amount: "self.total * 2" } }] })
  @let("t", "self.total", "сумма")
  @effect("total", "t + sum([self.total, 5])")`), '');
});

test('события: автоматическое поле проверяется как явное — единица и вид ссылки выбранного источника (05)', () => {
  const model = (ev: string, decs = '', created = '') => COMMON + `
@unit("RUB") scalar Money extends int64;
@unit("kg") scalar Kg extends int64;
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1" })
model Team { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "u-1" })
model User { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", total: 0 })
model Box { id: string; @status status: S; total: Money; }
@event model Boxed { ${created || 'boxId: string;'} }
@event model Edited { noteId: string; ${ev} }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", total: 0, teamId: "t-1" })
model Note { id: string; @status status: S; total: Money; @ref(Team, "team") teamId: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @emits(Edited)
  @creates(Box, S.Active, #{ set: #{ total: "self.total" }, emits: #["Boxed"] })
${decs}
  Edit(amount: Money, @ref(User, "user") userId: string): void;
}`;
  const errs = (ev: string, decs?: string, created?: string) => jsonCLI(project(model(ev, decs, created), SCEN('  []')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  // единица: поле агрегата, параметр, поле созданного — автоматически; явная форма — как раньше
  assert.equal(errs('total: Kg;'), 'Note.Edit: поле Edited.total заполняется автоматически из поля Note.total — в RUB, а поле события — в kg');
  assert.equal(errs('amount: Kg;'), 'Note.Edit: поле Edited.amount заполняется автоматически из параметра Edit.amount — в RUB, а поле события — в kg');
  assert.equal(errs('', '', 'total: Kg;'), 'Note.Edit: поле Boxed.total заполняется автоматически из поля Box.total — в RUB, а поле события — в kg');
  assert.match(errs('total: Kg;', '  @eventField(Edited, "total", "self.total")'), /self\.total — в RUB, а поле total события Edited — в kg/);
  // вид ссылки: поле, параметр, id агрегата
  assert.equal(errs('@ref(User, "user") teamId: string;'), 'Note.Edit: поле Edited.teamId заполняется автоматически из поля Note.teamId — ссылка на Team, а поле события ссылается на User');
  assert.equal(errs('@ref(Team, "team") userId: string;'), 'Note.Edit: поле Edited.userId заполняется автоматически из параметра Edit.userId — ссылка на User, а поле события ссылается на Team');
  assert.equal(errs('', '', '@ref(Team, "team") boxId: string;'), 'Note.Edit: поле Boxed.boxId заполняется автоматически из id Box — ссылка на Box, а поле события ссылается на Team');
  assert.match(errs('@ref(User, "user") teamId: string;', '  @eventField(Edited, "teamId", "self.teamId")'), /ссылка на Team, а поле teamId события Edited ссылается на User/);
  // допустимо: та же единица и вид; поле события без единицы и без @ref — как в 1.6.0
  assert.equal(errs('total: Money; amount: Money; @ref(Team, "team") teamId: string; @ref(User, "user") userId: string;', '', 'boxId: string; total: Money;'), '');
  assert.equal(errs('total: int64; amount: int64; teamId: string; userId: string;'), '');
});

test('связь по полю читается при обращении: невыбранная ветка, непройденный операнд, ранний отказ — без записи в given (R10)', () => {
  for (const keys of ['text', 'bigint', 'external']) {
    // id в сценарии: текстовый ключ — n-1, ключ из базы — note_1
    const id = (a: string, n: number) => keys !== 'text' ? `${a}_${n}` : `${a[0]}-${n}`;
    const model = (keys === 'external' ? (m: string) => m.replace('@sample(#{ id: "team_1"', '@idKey("uuid", #{ surrogate: true })\n@sample(#{ id: "team_1"') : (m: string) => m)(COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "${id('team', 1)}", hits: 0 })
model Team { id: string; @status status: S; hits: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "${id('note', 1)}", teamId: "${id('team', 1)}", label: "" })
model Note { id: string; @status status: S; @ref(Team, "team") teamId: string; label: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("label", "input.pick ? string(team.hits) : 'no'") Pick(pick: boolean): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("label", "input.pick && self.team.hits > 0 ? 'yes' : 'no'") Via(pick: boolean): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("label", "input.pick || team.hits > 0 ? 'yes' : 'no'") Or(pick: boolean): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("input.pick", Invalid) @effect("label", "string(team.hits)") Early(pick: boolean): void;
}
`);
    const scen = ` - id: p/skip
   section: s
   title: p/skip
   given: {Note: {id: ${id('note', 1)}, status: Active, teamId: ${id('team', 9)}, label: ""}}
   when: {Pick: {pick: false}, by: Clerk}
   then: {Note: {label: "no"}}
 - id: p/miss
   section: s
   title: p/miss
   given: {Note: {id: ${id('note', 1)}, status: Active, teamId: ${id('team', 9)}, label: ""}}
   when: {Pick: {pick: true}, by: Clerk}
   then: {error: NotFound}
 - id: p/ok
   section: s
   title: p/ok
   given: {Note: {id: ${id('note', 1)}, status: Active, teamId: ${id('team', 1)}, label: ""}, Team: {id: ${id('team', 1)}, status: Active, hits: 3}}
   when: {Pick: {pick: true}, by: Clerk}
   then: {Note: {label: "3"}}
 - id: v/skip
   section: s
   title: v/skip
   given: {Note: {id: ${id('note', 1)}, status: Active, teamId: ${id('team', 9)}, label: ""}}
   when: {Via: {pick: false}, by: Clerk}
   then: {Note: {label: "no"}}
 - id: v/miss
   section: s
   title: v/miss
   given: {Note: {id: ${id('note', 1)}, status: Active, teamId: ${id('team', 9)}, label: ""}}
   when: {Via: {pick: true}, by: Clerk}
   then: {error: NotFound}
 - id: e/guard
   section: s
   title: e/guard
   given: {Note: {id: ${id('note', 1)}, status: Active, teamId: ${id('team', 9)}, label: ""}}
   when: {Early: {pick: false}, by: Clerk}
   then: {error: Invalid}
 - id: e/miss
   section: s
   title: e/miss
   given: {Note: {id: ${id('note', 1)}, status: Active, teamId: ${id('team', 9)}, label: ""}}
   when: {Early: {pick: true}, by: Clerk}
   then: {error: NotFound}
 - id: o/skip
   section: s
   title: o/skip
   given: {Note: {id: ${id('note', 1)}, status: Active, teamId: ${id('team', 9)}, label: ""}}
   when: {Or: {pick: true}, by: Clerk}
   then: {Note: {label: "yes"}}
 - id: o/miss
   section: s
   title: o/miss
   given: {Note: {id: ${id('note', 1)}, status: Active, teamId: ${id('team', 9)}, label: ""}}
   when: {Or: {pick: false}, by: Clerk}
   then: {error: NotFound}
`;
    const pg = !!process.env.SPEC_PG_URL && HAS_GO;
    if (keys !== 'text' && !pg) continue;
    const profile = (d: string) => writeFileSync(join(d, 'profile.yaml'), `project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: ${pg ? 'postgres' : 'memory'}${keys !== 'text' ? ', keys: bigint' : ''} }\napi: { kind: http }\n`);
    if (keys === 'external') {
      // цель с заготовкой в Postgres (@idKey("uuid")): чтение записи, которой нет в given, — ошибка сценария, а не NotFound;
      // не прочитанная (невыбранная ветка, ||) — не мешает
      const all = project(model, SCEN(scen));
      profile(all);
      const bad = jsonCLI(all, 'check').diagnostics.filter((d: any) => d.severity === 'error');
      assert.deepEqual([...new Set(bad.map((d: any) => d.scenario))].sort(), ['e/miss', 'o/miss', 'p/miss', 'v/miss']);
      assert.ok(bad.every((d: any) => /в given нет Team team_9 \(нужен связи «team»\): в Postgres на его месте — запись-заготовка/.test(d.message)), JSON.stringify(bad));
    }
    const dir = project(model, SCEN(keys === 'external' ? scen.split(/(?= - id: )/).filter(x => !/id: \w\/miss/.test(x)).join('') : scen));
    profile(dir);
    const ck = jsonCLI(dir, 'check');
    assert.ok(ck.ok, `${keys}: ${JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error'))}`);
    if (!HAS_GO) continue;
    assert.ok(specscript(dir, 'gen').ok);
    if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
    assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
    goTest(dir);
    const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '4', '--seed', '27');
    assert.ok(p.ok, `${keys}: ${JSON.stringify(p.diagnostics)}`);
  }
});

test('now только в @ensures: время команды генерируется, обычная команда и фабрика; без now часы не читаются (R09)', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", n: 0 })
model Note { id: string; @status status: S; n: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("n", "self.n + 1")
  @ensures("time", "now >= '2026-01-01T00:00:00Z'")
  Edit(): void;
  @by(Actor.Clerk) @factory(#{ id: "'n-2'" }) @branch(#{ set: #{ n: "1" } })
  @ensures("time", "now >= '2026-01-01T00:00:00Z'")
  Make(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("n", "self.n + 2") Plain(): void;
}`;
  const sc = (id: string, when: string, then: string, given = '{Note: {id: n-1, status: Active, n: 0}}') =>
    ` - id: ${id}\n   section: s\n   title: ${id}\n   given: ${given}\n   when: ${when}\n   then: ${then}\n`;
  const ok = sc('e/after', '{Edit: {}, by: Clerk, at: "2026-01-01T00:00:00Z"}', '{Note: {n: 1}}') +
    sc('m/after', '{Make: {}, by: Clerk, at: "2026-06-01T00:00:00Z"}', '{created: {Note: [{id: n-2, n: 1}]}}', '{}') +
    sc('p/1', '{Plain: {}, by: Clerk}', '{Note: {n: 2}}');
  // по другую сторону границы — нарушено постусловие (check)
  const before = jsonCLI(project(model, SCEN(ok + sc('e/before', '{Edit: {}, by: Clerk, at: "2025-12-31T23:59:59Z"}', '{Note: {n: 1}}'))), 'check');
  assert.ok(before.diagnostics.some((d: any) => d.scenario === 'e/before' && /Note\.Edit:time|постуслови/.test(d.message)), JSON.stringify(before.diagnostics));
  assert.ok(!before.ok);
  const dir = project(model, SCEN(ok));
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);   // раньше: s.NowMoment undefined
  const go = goText(dir);
  assert.match(go, /func \(s \*Base\) NowMoment\(\) string/);
  const plain = go.slice(go.indexOf('func (s *NoteService) plain('), go.indexOf('\n}\n', go.indexOf('func (s *NoteService) plain(')));
  assert.ok(plain.length > 0);
  assert.doesNotMatch(plain, /NowMoment|now :=/);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', '--cases', '4', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('in со списком: необязательный операнд — только после has(), сравниваются значения, а не адреса (R08)', () => {
  const model = (guard: string) => COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", n: 0 })
model Note { id: string; @status status: S; k?: int64; j?: int64; n: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("${guard}", Invalid) @effect("n", "self.n + 1") Edit(): void;
}`;
  const errs = (guard: string) => jsonCLI(project(model(guard), SCEN('  []')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  // раньше: Go не собирался (*int64 == 1) или сравнивал адреса
  assert.match(errs('self.k in [1, 2]'), /in: сравнение необязательного значения: сначала has\(\)/);
  assert.match(errs('has(self.k) && self.k in [self.j]'), /in: сравнение необязательного значения: сначала has\(\)/);
  assert.match(errs('self.k in [self.n]'), /сначала has\(\)/);
  assert.equal(errs('has(self.k) && self.k in [1, 2]'), '');
  // два разных поля с равными значениями — равны; нет j — ложно
  const g = 'has(self.k) && has(self.j) && self.k in [self.j, 9]';
  const sc = (id: string, note: string, then: string) => ` - id: ${id}\n   section: s\n   title: ${id}\n   given: {Note: ${note}}\n   when: {Edit: {}, by: Clerk}\n   then: ${then}\n`;
  const dir = project(model(g), SCEN(
    sc('in/eq', '{id: n-1, status: Active, k: 7, j: 7, n: 0}', '{Note: {n: 1}}') +
    sc('in/nine', '{id: n-1, status: Active, k: 9, j: 7, n: 0}', '{Note: {n: 1}}') +
    sc('in/ne', '{id: n-1, status: Active, k: 7, j: 8, n: 0}', '{error: Invalid}') +
    sc('in/noj', '{id: n-1, status: Active, k: 7, n: 0}', '{error: Invalid}')));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  assert.doesNotMatch(goText(dir), /\*int64\]\{|Contains\(\[\]\*int64/);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '4', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('события: id и @derived в необязательное поле события — указателем, как поле и параметр (R07)', () => {
  const model = COMMON + `
@event model Edited { noteId?: string; label?: string; title: string; size: int64; }
@event model Boxed { boxId?: string; label?: string; noteId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", title: "", noteId: "n-1" })
@derived("label", "self.title + '!'")
model Box { id: string; @status status: S; title: string; noteId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", title: "" })
@derived("label", "self.title + '!'")
@derived("size", "size(self.title)")
model Note { id: string; @status status: S; title: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @emits(Edited) @effect("title", "input.text")
  @creates(Box, S.Active, #{ id: "'b-1'", link: "noteId", copy: #["title"], emits: #["Boxed"] })
  Edit(text: string): void;
}`;
  // необязательные из id и @derived, обязательные из @derived и поля; событие о созданном — так же
  const dir = project(model, SCEN(` - id: e/1\n   section: s\n   title: e\n   given: {Note: {id: n-1, status: Active, title: a}}\n   when: {Edit: {text: bb}, by: Clerk}\n` +
    `   then: {Note: {title: bb}, created: {Box: [{id: b-1, title: a, noteId: n-1}]}, events: [{Edited: {noteId: n-1, label: "bb!", title: bb, size: 2}}, {Boxed: {boxId: b-1, label: "a!", noteId: n-1}}]}\n`));
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  goTest(dir);   // раньше: cannot use x.ID (string) as *string
  const p = jsonCLI(dir, 'parity', '--cases', '4', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('creates.copy — тип целиком: модель, enum элементов списка, обязательность в обе стороны (R06)', () => {
  const model = (box: string, copy: string, set = '') => COMMON + `
enum AE { A, B }
enum NE { A, B }
model Addr { city: string; }
model Name { city: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", name: "", addr: #{ city: "" }, addrs: #[], tags: #[] })
model Box { id: string; @status status: S; ${box} }
@commands(Box)
interface Boxes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("addrs", "self.addrs + [{'city': 'z'}]") Add(): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", name: "", addr: #{ city: "" }, addrs: #[], tags: #[] })
model Note { id: string; @status status: S; name: string; addr: Addr; addrs: Addr[]; tags: AE[]; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @creates(Box, S.Active, #{ id: "'b-1'", copy: #[${copy}]${set} })
  Copy(): void;
}`;
  const errs = (box: string, copy: string, set?: string) => jsonCLI(project(model(box, copy, set), SCEN('  []')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  const ok = 'name: string; addr: Addr; addrs: Addr[]; tags: AE[];';
  // раньше проходили ir и check, а Go не собирался
  assert.equal(errs('name?: string; addr: Addr; addrs: Addr[]; tags: AE[];', '"name"'),
    'Note.Copy: copy name: Note.name обязательное, а Box.name — необязательное: задайте его в creates.set (name: "self.name") вместо copy');
  assert.equal(errs('name: string; addr: Name; addrs: Addr[]; tags: AE[];', '"addr"'), 'Note.Copy: copy addr: Note.addr — Addr, а Box.addr — Name');
  assert.equal(errs('name: string; addr: Addr; addrs: Name[]; tags: AE[];', '"addrs"'), 'Note.Copy: copy addrs: Note.addrs — Addr[], а Box.addrs — Name[]');
  assert.equal(errs('name: string; addr: Addr; addrs: Addr[]; tags: NE[];', '"tags"'), 'Note.Copy: copy tags: Note.tags — AE[], а Box.tags — NE[]');
  // обязательное в необязательное — явным set: проходит
  assert.equal(errs('name?: string; addr: Addr; addrs: Addr[]; tags: AE[];', '"addr"', ', set: #{ name: "self.name" }'), '');
  // одинаковые типы — проходят, Go собирается; копия независима от источника
  const dir = project(model(ok, '"name", "addr", "addrs", "tags"'), SCEN(
    ` - id: c/1\n   section: s\n   title: c\n   given: {Note: {id: n-1, status: Active, name: x, addr: {city: a}, addrs: [{city: a}], tags: [B]}}\n   when: {Copy: {}, by: Clerk}\n` +
    `   then: {created: {Box: [{id: b-1, name: x, addr: {city: a}, addrs: [{city: a}], tags: [B]}]}}\n`));
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  writeFileSync(join(dir, 'go/tests/r06_copy_test.go'), `package tests

import (
	"testing"

	"specdev/t/domain"
)

func TestR06CopyIndependent(t *testing.T) {
	h := newHarness(t)
	note := domain.SampleNote(domain.SActive)
	note.Addrs = []domain.Addr{{City: "a"}}
	h.st.PutNote(note)
	clerk := domain.Actor{Role: domain.RoleClerk, ID: "c-1"}
	if _, err := h.svc.Copy(h.ctx, clerk, note.ID, domain.CopyInput{}); err != nil {
		t.Fatal(err)
	}
	if _, err := h.svc.Add(h.ctx, clerk, "b-1", domain.AddInput{}); err != nil {
		t.Fatal(err)
	}
	h.expect(h.st.Box("b-1"), \`{"addrs":[{"city":"a"},{"city":"z"}]}\`)
	h.expect(h.st.Note(note.ID), \`{"addrs":[{"city":"a"}]}\`)
}
`);
  goTest(dir);
});

test('события: автоматическое поле из @derived — каждый известный вид ветвей, нетипизированная ветвь не разрешает чужую ссылку (R04)', () => {
  const model = (derived: string, evField: string, explicit = '', created = false) => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1" })
model Team { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "u-1" })
model User { id: string; @status status: S; }
@event model Edited { noteId: string; ${created ? '' : evField} }
@event model Boxed { boxId: string; ${created ? evField : ''} }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", title: "", teamId: "t-1", userId: "u-1" })
@derived("ownerId", "${created ? derived : 'self.id'}")
model Box { id: string; @status status: S; title: string; @ref(Team, "team") teamId: string; @ref(User, "user") userId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", title: "", teamId: "t-1", userId: "u-1" })
@derived("ownerId", "${created ? 'self.id' : derived}")
model Note { id: string; @status status: S; title: string; @ref(Team, "team") teamId: string; @ref(User, "user") userId: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @emits(Edited) ${explicit}
  @creates(Box, S.Active, #{ copy: #["title", "teamId", "userId"], emits: #["Boxed"] })
  Edit(): void;
}`;
  const errs = (derived: string, evField: string, explicit?: string, created?: boolean) => jsonCLI(project(model(derived, evField, explicit, created), SCEN('  []')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  const team = "self.title != '' ? self.teamId : 'other'", teamLast = "self.title == '' ? 'other' : self.teamId";
  // известный вид Team и строка без вида, поле события — на User: ошибка в обеих перестановках ветвей (раньше проходила)
  const want = 'Note.Edit: поле Edited.ownerId заполняется автоматически из @derived Note.ownerId — ссылка на Team, а поле события ссылается на User';
  assert.equal(errs(team, '@ref(User, "user") ownerId: string;'), want);
  assert.equal(errs(teamLast, '@ref(User, "user") ownerId: string;'), want);
  // та же запись явно — та же ошибка (одна проверка)
  assert.match(errs(team, '@ref(User, "user") ownerId: string;', `@eventField(Edited, "ownerId", "${team}")`), /self\.teamId — ссылка на Team, а поле ownerId события Edited ссылается на User/);
  // несколько известных видов: чужой из них — ошибка
  assert.match(errs("self.title != '' ? self.teamId : self.userId", '@ref(User, "user") ownerId: string;'), /ссылка на Team, а поле события ссылается на User/);
  // о созданном (creates.emits)
  assert.equal(errs(team, '@ref(User, "user") ownerId: string;', '', true),
    'Note.Edit: поле Boxed.ownerId заполняется автоматически из @derived Box.ownerId — ссылка на Team, а поле события ссылается на User');
  // допустимо: известный вид совпадает, остальное — строка без вида; поле события без @ref; строка без вида целиком
  assert.equal(errs(team, '@ref(Team, "team") ownerId: string;'), '');
  assert.equal(errs(teamLast, '@ref(Team, "team") ownerId: string;', '', true), '');
  assert.equal(errs(team, 'ownerId: string;'), '');
  assert.equal(errs("self.title != '' ? 'a' : 'b'", '@ref(User, "user") ownerId: string;'), '');
});

test('сводка: sum, min, max, avg, median, avgWeighted сохраняют единицу значения — поле и выражение; ключи; count без единицы; вес — отдельно (08)', () => {
  const model = (row: string, totals: string, groupBy = '"kind"') => COMMON + `
@unit("RUB") scalar Money extends int64;
@unit("kg") scalar Kg extends int64;
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "l-1", kind: "a", paid: 0, weight: 0 })
model Lot { id: string; @status status: S; kind: string; paid: Money; weight: Kg; }
model Row { kind: string; ${row} }
@views(Lot)
interface LotViews { @by(Actor.Clerk) @filter("true") @groupBy(${groupBy}) @totals(#{ ${totals} }) Sums(): Row[]; }`;
  const errs = (row: string, totals: string, groupBy?: string) => jsonCLI(project(model(row, totals, groupBy), SCEN('  []')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  assert.equal(errs('collected: Kg;', 'collected: "sum(self.paid)"'), 'Lot.Sums: итог Row.collected — в kg, а sum(self.paid) — в RUB');
  assert.equal(errs('collected: Kg;', 'collected: "sum(self.paid * 2)"'), 'Lot.Sums: итог Row.collected — в kg, а sum(self.paid * 2) — в RUB');
  assert.equal(errs('top?: Kg;', 'top: "max(self.paid)"'), 'Lot.Sums: итог Row.top — в kg, а max(self.paid) — в RUB');
  assert.equal(errs('low?: Kg;', 'low: "min(self.paid)"'), 'Lot.Sums: итог Row.low — в kg, а min(self.paid) — в RUB');
  assert.equal(errs('w: Money; n: int64;', 'n: "count()"', '"kind", "w=self.weight"'), 'Lot.Sums: ключ Row.w — в RUB, а Lot.weight — в kg');
  assert.equal(errs('w: Money; n: int64;', 'n: "count()"', '"kind", "w=self.weight * 2"'), 'Lot.Sums: ключ Row.w — в RUB, а «self.weight * 2» — в kg');
  assert.equal(errs('mean?: Kg;', 'mean: "avg(self.paid)"'), 'Lot.Sums: итог Row.mean — в kg, а avg(self.paid) — в RUB');
  assert.equal(errs('mid?: Kg;', 'mid: "median(self.paid + 1)"'), 'Lot.Sums: итог Row.mid — в kg, а median(self.paid + 1) — в RUB');
  assert.equal(errs('wm?: Kg;', 'wm: "avgWeighted(self.paid, self.weight)"'), 'Lot.Sums: итог Row.wm — в kg, а avgWeighted(self.paid, self.weight) — в RUB');
  // допустимо: та же единица, count в поле без единицы и в поле с единицей (число), поле строки без единицы;
  // avg, median, avgWeighted — единица значения, вес (в kg) на единицу итога не влияет
  assert.equal(errs('collected: Money; top?: Money; n: int64; c: Money; plain: int64; mean?: Money; mid?: Money; wm?: Money; wp?: int64;',
    'collected: "sum(self.paid)", top: "max(self.paid)", n: "count()", c: "count()", plain: "sum(self.paid)", mean: "avg(self.paid)", ' +
    'mid: "median(self.paid)", wm: "avgWeighted(self.paid, self.weight)", wp: "avgWeighted(self.weight, self.paid)"'), '');
});

test('evolve: int64[] → Money[] на сгенерированных схемах — совместимо, без миграции; RUB → USD — несовместимо (09)', () => {
  const model = (t: string) => COMMON + `
@unit("RUB") scalar Money extends int64;
@unit("USD") scalar Usd extends int64;
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", prices: #[] })
model Note { id: string; @status status: S; prices: ${t}[]; }
@event model Priced { noteId: string; prices: ${t}[]; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("prices", "input.prices") @emits(Priced) Price(prices: ${t}[]): void; }
@views(Note)
interface NoteViews { @by(Actor.Clerk) @orderBy("id") Notes(): Note[]; }`;
  const dir = project(model('int64'), SCEN('  []'));
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\nevents: { delivery: outbox, broker: kafka, source: t }\n');
  const g0 = specscript(dir, 'gen');
  assert.ok(g0.ok, g0.out);
  // обработчики процесса — рядом с Kafka, вход и TLS — из переменных, клиент можно дать свой (#11, #12)
  const app = readFileSync(join(dir, 'go/app/zz_app.go'), 'utf8');
  for (const part of ['relay.Then = opt.Subscribers', 'kafkart.FromEnv("T", env)', 'KafkaClient func(cfg Config) (*kgo.Client, error)']) assert.ok(app.includes(part), part);
  const w0 = specscript(dir, 'evolve', '--write', 'init');
  assert.ok(w0.ok, w0.out);
  const tsp = join(dir, 'tsp/main.tsp'), src0 = readFileSync(tsp, 'utf8');
  const as = (t: string) => writeFileSync(tsp, src0.replace(model('int64'), model(t)));
  as('Money');
  const e = specscript(dir, 'evolve');
  assert.ok(e.ok, 'evolve: ' + e.out);
  assert.doesNotMatch(e.out, /тип изменился|миграц.*нужна|ALTER/);
  assert.match(e.out, /prices\[\]: единица RUB \(x-unit\)/);
  assert.match(e.out, /событие Priced\.prices\[\]: единица RUB/);
  assert.ok(specscript(dir, 'evolve', '--write', 'unit').ok);
  as('Usd');
  const u = specscript(dir, 'evolve');
  assert.match(u.out, /prices\[\]: единица изменилась \(x-unit: RUB → USD\)/);
});

test('given: частично заданная структура дополняется нулями по схеме — вложенность, список, необязательная (14)', () => {
  const model = COMMON + `
enum K { A, B }
model Geo { lat: int64; note?: string; }
model Addr { city: string; street: string; geo: Geo; }
model Tagged { kind: K; label: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", addr: #{ city: "", street: "", geo: #{ lat: 0 } }, stops: #[] })
model Note { id: string; @status status: S; addr: Addr; extra?: Addr; stops: Addr[]; tags?: Tagged[]; mark: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @guard("self.addr.city == 'M' && self.addr.street == '' && self.addr.geo.lat == 0", HasUsers)
  @guard("!has(self.extra) || self.extra.street == ''", HasUsers)
  @guard("self.stops.all(s, s.street == '' && s.geo.lat == 0)", HasUsers)
  @effect("mark", "'ok'")
  Touch(): void;
}`;
  const sc = (id: string, given: string, then = '{Note: {mark: ok}}') => ` - id: ${id}\n   section: s\n   title: ${id}\n   given: {Note: {id: n-1, status: Active, ${given}}}\n   when: {Touch: {}, by: Clerk}\n   then: ${then}\n`;
  const scen = SCEN(
    sc('g/partial', 'addr: {city: M}') +
    sc('g/empty', 'addr: {city: M, geo: {}}') +
    sc('g/deep', 'addr: {city: M, geo: {note: x}}') +
    sc('g/optional', 'addr: {city: M}, extra: {city: K}') +
    sc('g/list', 'addr: {city: M}, stops: [{city: A}, {city: B, geo: {}}]') +
    sc('g/zero', 'addr: {city: M, street: "", geo: {lat: 0}}') +
    // порядок заданного сохраняется: сравнение then списка структур — по записи (находка 19)
    sc('g/order', 'addr: {city: M}, stops: [{street: "", city: A}]', '{Note: {mark: ok, stops: [{street: "", city: A, geo: {lat: 0}}]}}'));
  const dir = project(model, scen);
  const c = jsonCLI(dir, 'check');
  assert.ok(c.ok, JSON.stringify(c.diagnostics.filter((d: any) => d.severity === 'error')));
  // обязательный enum во вложенной структуре — ошибка с путём, значение не выбирается
  const bad = project(model, SCEN(sc('g/enum', 'addr: {city: M}, tags: [{label: x}]')));
  assert.match(jsonCLI(bad, 'check').diagnostics.map((d: any) => d.message).join('\n'), /у Note\.tags\[0\] нет значения обязательного поля «kind» \(K: A, B\)/);
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  const p = jsonCLI(dir, 'parity', '--cases', '6', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
  assert.equal(p.result.scenarios, 7);
  assert.deepEqual(p.result.skipped, []);
});

test('explain: поля событий в JSON и тексте — из одной структуры: выражение, место, автоматические источники (R10b)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", title: "Заметка" })
model Note { id: string; @status status: S; title: string; }
@event model Edited { noteId: string; title: string; label?: string; }
@event model Tagged { noteId: string; label?: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @emits(Edited, Tagged)
  @eventField(Edited, "label", "input.plain + '!'")
  @eventField(Tagged, "label", "input.plain")
  Edit(plain: string): void;
}`, SCEN(''));
  const lineOf = (needle: string) => readFileSync(join(dir, 'tsp/main.tsp'), 'utf8').split('\n').findIndex(l => l.includes(needle)) + 1;
  const r = jsonCLI(dir, 'explain', 'Note.Edit').result;
  const at = (event: string, field: string) => r.eventFields.find((f: any) => f.event === event && f.field === field);
  // два события с одноимённым полем — у каждого своё выражение и своя строка
  assert.deepEqual([at('Edited', 'label').expr, at('Edited', 'label').location.line], ["input.plain + '!'", lineOf('Edited, "label"')]);
  assert.deepEqual([at('Tagged', 'label').expr, at('Tagged', 'label').location.line], ['input.plain', lineOf('Tagged, "label"')]);
  assert.deepEqual([at('Edited', 'label').phase, at('Edited', 'label').automatic], ['before', false]);
  // автоматические: id агрегата, поле после команды
  assert.deepEqual(['source', 'phase', 'automatic'].map(k => at('Edited', 'noteId')[k]), ['id', 'after', true]);
  assert.deepEqual(['source', 'name', 'phase'].map(k => at('Edited', 'title')[k]), ['field', 'title', 'after']);
  const text = specscript(dir, 'explain', 'Note.Edit').out;
  assert.match(text, new RegExp(`Edited\\.label = .*tsp/main\\.tsp:${lineOf('Edited, "label"')}:3`));
  assert.match(text, /Edited\.title — Note\.title после команды/);
});

test('@eventField: Go собирается — литерал в необязательное поле, ?: с null, одноимённые переменные, повтор события (R03)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", name: "заметка" })
model Note { id: string; @status status: S; name: string; }
@event model Edited { noteId: string; seq?: int64; maybe?: int64; byName?: string; }
@event model EditedBy { noteId: string; name: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @emits(Edited, EditedBy, Edited)
  @eventField(Edited, "seq", "42")
  @eventField(Edited, "maybe", "input.n > 0 ? input.n : null")
  @eventField(Edited, "byName", "self.name + '!'")
  @eventField(EditedBy, "name", "'кто-то'")
  Edit(n: int64): void;
}`, SCEN(` - id: e/go
   section: s
   title: поля событий
   given: {Note: {id: n-1, status: Active}}
   when: {Edit: {n: 0}, by: Clerk}
   then:
     events: [{Edited: {seq: 42, byName: заметка!}}, {EditedBy: {name: кто-то}}, {Edited: {seq: 42, byName: заметка!}}]
 - id: e/go-n
   section: s
   title: условное значение
   given: {Note: {id: n-1, status: Active}}
   when: {Edit: {n: 5}, by: Clerk}
   then:
     events: [{Edited: {seq: 42, maybe: 5}}, {EditedBy: {name: кто-то}}, {Edited: {seq: 42, maybe: 5}}]
`));
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  // каждое значение — один раз на ветку, даже если событие публикуется дважды
  assert.equal(goText(dir).match(/var evEdited_seq /g)?.length, 1);
  goTest(dir);
});

test('необязательное значение: Go получает указатель типа назначения — ?:, литерал структуры, событие, создание (04)', () => {
  const dir = project(COMMON + `
enum K { A, B }
model Info { seq?: int64; other?: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "l-1" })
model Line { id: string; @status status: S; seq?: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1" })
model Note { id: string; @status status: S; seq?: int64; seq2?: int64; seq3?: int64; seq4?: int64; seq5?: int64; kind?: K; info?: Info; }
@event model Edited { noteId: string; seq?: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @effect("seq", "input.n > 0 ? 42 : null")
  @effect("seq2", "input.n > 0 ? null : 0")
  @effect("seq3", "input.n > 5 ? (input.n > 10 ? 1 : null) : 7")
  @effect("seq4", "42")
  @effect("seq5", "input.n > 0 ? self.seq : 5")
  @effect("kind", "input.n > 0 ? 'A' : null")
  @effect("info", "input.n > 0 ? {'seq': 3, 'other': 9} : {'other': 9}")
  @emits(Edited)
  @eventField(Edited, "seq", "input.n > 0 ? null : 42")
  @creates(Line, S.Active, #{ set: #{ seq: "input.n > 0 ? 42 : null" } })
  Edit(n: int64): void;
}
model Row { id: string; seq?: int64; kind?: K; }
@views(Note)
interface NoteViews {
  @by(Actor.Clerk)
  @project(#{ id: "self.id", seq: "7", kind: "'B'" })
  Rows(): Row[];
}`, SCEN(` - id: e04/rows
   section: s
   title: проекция
   given: {Note: {id: n-1, status: Active}}
   query: {Rows: {}, by: Clerk}
   then: {items: [{id: n-1, seq: 7, kind: B}]}
` + ['0', '7', '20'].map(n => ` - id: e04/n${n}
   section: s
   title: n = ${n}
   given: {Note: {id: n-1, status: Active, seq: 3}}
   when: {Edit: {n: ${n}}, by: Clerk}
   then:
     Note: ${{
  0: '{seq: null, seq2: 0, seq3: 7, seq4: 42, seq5: 5, kind: null, info: {other: 9}}',
  7: '{seq: 42, seq2: null, seq3: null, seq4: 42, seq5: 3, kind: A, info: {seq: 3, other: 9}}',
  20: '{seq: 42, seq2: null, seq3: 1, seq4: 42, seq5: 3, kind: A, info: {seq: 3, other: 9}}',
}[n]}
     created: {Line: {seq: ${n === '0' ? 'null' : 42}}}
     events: [{Edited: {${n === '0' ? 'seq: 42' : 'noteId: n-1'}}}]
`).join('')));
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const go = goText(dir);
  // указатель на литерал — с типом назначения; готовый указатель не оборачивается повторно
  assert.doesNotMatch(go, /specrt\.Ptr\((\d+|-\d+)\)/);
  assert.doesNotMatch(go, /specrt\.Ptr\[\w+\]\(func\(\) \*/);
  goTest(dir);
  // null в обязательное поле — по-прежнему ошибка модели
  const bad = jsonCLI(project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", seq: 0 })
model Note { id: string; @status status: S; seq: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @effect("seq", "input.n > 0 ? 42 : null")
  Edit(n: int64): void;
}`, SCEN('')), 'ir');
  assert.equal(bad.ok, false);
});

test('@eventField: отсутствующее значение — одинаково в check, Go и parity (R04)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1" })
model Note { id: string; @status status: S; name?: string; }
@event model Edited { noteId: string; label?: string; nm?: string; tag?: string; nothing?: string; note?: string; flag?: boolean; n?: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @emits(Edited)
  @eventField(Edited, "label", "input.note")
  @eventField(Edited, "nm", "self.name")
  @eventField(Edited, "tag", "has(input.note) ? input.note : null")
  @eventField(Edited, "nothing", "null")
  @eventField(Edited, "flag", "input.flag")
  @eventField(Edited, "n", "input.n")
  Edit(note?: string, flag?: boolean, n?: int64): void;
}`, SCEN(` - id: e/none
   section: s
   title: ничего не передано
   given: {Note: {id: n-1, status: Active}}
   when: {Edit: {}, by: Clerk}
   then:
     events: [{Edited: {noteId: n-1}}]
 - id: e/zero
   section: s
   title: пустые значения — значения
   given: {Note: {id: n-1, status: Active, name: ""}}
   when: {Edit: {note: "", flag: false, n: 0}, by: Clerk}
   then:
     events: [{Edited: {label: "", nm: "", tag: "", note: "", flag: false, n: 0}}]
 - id: e/some
   section: s
   title: переданы
   given: {Note: {id: n-1, status: Active, name: A}}
   when: {Edit: {note: a, flag: true, n: 3}, by: Clerk}
   then:
     events: [{Edited: {label: a, nm: A, tag: a, note: a, flag: true, n: 3}}]
`));
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  const gen = specscript(dir, 'gen');
  assert.ok(gen.ok, gen.out);
  goTest(dir);
  if (!HAS_GO || !sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok) return;
  const same = jsonCLI(dir, 'parity');
  assert.ok(same.ok, JSON.stringify(same.diagnostics));
  // подмена одного значения только в Go — видна по пути в данных события
  const tsp = join(dir, 'tsp/main.tsp'), source = readFileSync(tsp, 'utf8');
  writeFileSync(tsp, source.replace('"label", "input.note"', '"label", "\'x\'"'));
  assert.ok(specscript(dir, 'gen').ok);
  writeFileSync(tsp, source);
  assert.ok(specscript(dir, 'ir').ok);
  forgeMark(dir);
  const differs = jsonCLI(dir, 'parity');
  assert.equal(differs.ok, false);
  assert.ok(differs.diagnostics.some((d: any) => d.code === 'parity.mismatch' && d.field === 'events[0].data.label'), JSON.stringify(differs.diagnostics));
});

// ---------- вход (api.auth) ----------
const AUTH_MODEL = `
enum Actor { Clerk, Boss, Client, System }
enum S { Active }
enum Pos { Clerk, Boss }
enum EmpS { Working, Fired }
@aggregate @participant @initial(EmpS.Working) @terminal(EmpS.Fired)
@sample(#{ id: "e-1", position: Pos.Clerk })
model Emp { id: string; @status status: EmpS; position: Pos; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1", phone: "+70000000001" })
model Cust { id: string; @status status: S; phone: string; }
@views(Cust)
interface CustViews { @by(Actor.Clerk, Actor.System) @filter("self.phone == input.phone") CustByPhone(phone: string): Cust[]; }
@views(Emp)
interface EmpViews { @by(Actor.Clerk, Actor.Boss) @filter("true") Emps(): Emp[]; }
`;
const AUTH_PROFILE = (auth: string) => `project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi:\n  kind: http\n  auth:\n${auth}`;

test('api.auth: схемы входа — Go (zz_auth.go), участник по токену, OpenAPI', () => {
  const dir = project(AUTH_MODEL, 'title: t\nsections: { s: { title: Раздел } }\nscenarios: []\n');
  writeFileSync(join(dir, 'profile.yaml'), AUTH_PROFILE(`    staff:
      kind: oidc
      issuer: env:T_STAFF_ISSUER
      id: { claim: preferred_username }
      active: [Working]
      roles: { field: position, claim: realm_access.roles, map: { boss: Boss } }
    clients:
      kind: oidc
      issuer: https://idp.example/realms/clients
      login: { clientId: web, redirect: https://t.example/auth/clients/callback }
      id: { claim: phone_number, view: Cust.CustByPhone }
      role: Client
    partners:
      kind: oauth2
      introspect: env:T_INTROSPECT
      clientId: env:T_CLIENT
      clientSecret: env:T_SECRET
      role: Clerk
    dev:
      kind: headers
      enabled: env:T_DEV
`));
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const api = JSON.parse(readFileSync(join(dir, 'go/api/zz_openapi.json'), 'utf8'));
  assert.deepEqual(Object.keys(api.components.securitySchemes), ['staff', 'clients', 'clientsSession', 'partners', 'dev']);
  assert.equal(api.components.securitySchemes.clients.type, 'openIdConnect');
  // операция — схемы, которые дают её роли: Emps (Clerk, Boss) — не клиенты
  assert.deepEqual(api.paths['/emps/views/emps'].get.security.map((x: any) => Object.keys(x)[0]), ['staff', 'partners', 'dev']);
  // проверка поиска участника — Go-тестом в сгенерированном проекте (в памяти)
  writeFileSync(join(dir, 'go/api/auth_test.go'), `package api

import (
	"context"
	"errors"
	"strings"
	"testing"

	"specdev/specscript/authrt"
	"specdev/specscript/specrt"
	"specdev/t/domain"
	"specdev/t/impl"
)

func TestAuth(t *testing.T) {
	ctx := context.Background()
	st := domain.NewMemStore()
	e := domain.SampleEmp(domain.EmpSWorking)
	st.PutEmp(e)
	f := domain.SampleEmp(domain.EmpSFired)
	f.ID = "e-2"
	st.PutEmp(f)
	st.PutCust(domain.SampleCust(domain.SActive))
	svc := domain.NewService(st, specrt.NewScenarioIDs(nil), impl.Effects())

	env := map[string]string{"T_INTROSPECT": "https://idp.example/introspect", "T_CLIENT": "api"}
	a, err := Auth(svc, func(k string) string { return env[k] }, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(a.Schemes) != 2 || len(a.Skipped) != 1 || !strings.Contains(a.Skipped[0], "T_STAFF_ISSUER") {
		t.Fatalf("схемы: %d, выключены: %v", len(a.Schemes), a.Skipped)
	}
	env["T_STAFF_ISSUER"], env["T_DEV"] = "https://idp.example/realms/staff", "1"
	delete(env, "T_CLIENT")
	if _, err := Auth(svc, func(k string) string { return env[k] }, nil); err == nil || !strings.Contains(err.Error(), "T_CLIENT") {
		t.Fatalf("пропущенная переменная: %v", err)
	}

	who, err := staffResolve(svc)(ctx, authrt.Claims{"preferred_username": "e-1", "realm_access": map[string]any{"roles": []any{"boss"}}})
	if err != nil || who.ID != "e-1" || strings.Join(who.Roles, ",") != "Clerk,Boss" {
		t.Fatalf("сотрудник: %+v %v", who, err)
	}
	if who, err := staffResolve(svc)(ctx, authrt.Claims{"preferred_username": "boss-9", "realm_access": map[string]any{"roles": []any{"boss"}}}); err != nil || strings.Join(who.Roles, ",") != "Boss" {
		t.Fatalf("без записи сотрудника — роль из токена: %+v %v", who, err)
	}
	var de *specrt.DomainError
	if _, err := staffResolve(svc)(ctx, authrt.Claims{"preferred_username": "x-1"}); !errors.As(err, &de) || de.Code != "ActorNotAllowed" {
		t.Fatalf("без ролей: %v", err)
	}
	if _, err := staffResolve(svc)(ctx, authrt.Claims{"preferred_username": "e-2", "realm_access": map[string]any{"roles": []any{"boss"}}}); !errors.As(err, &de) || de.Code != "ActorNotAllowed" || !strings.Contains(err.Error(), "не действует") {
		t.Fatalf("уволенный: %v", err)
	}
	if who, err := clientsResolve(svc)(ctx, authrt.Claims{"phone_number": "+70000000001"}); err != nil || who.ID != "c-1" || who.Roles[0] != "Client" {
		t.Fatalf("клиент по телефону: %+v %v", who, err)
	}
	if _, err := clientsResolve(svc)(ctx, authrt.Claims{"phone_number": "+79999999999"}); !errors.As(err, &de) || de.Code != "Unauthenticated" {
		t.Fatalf("неизвестный телефон: %v", err)
	}
}
`);
  goTest(dir);
});

test('api.auth: неверные настройки — понятные ошибки', () => {
  const bad = (auth: string, re: RegExp) => {
    const dir = project(AUTH_MODEL, 'title: t\nsections: { s: { title: Раздел } }\nscenarios: []\n');
    writeFileSync(join(dir, 'profile.yaml'), AUTH_PROFILE(auth));
    const r = specscript(dir, 'gen');
    assert.ok(!r.ok, auth);
    assert.match(r.out, re);
  };
  bad('    s:\n      kind: oidc\n      issuer: env:I\n      id: { claim: email, view: Emp.Emps }\n      role: Clerk\n', /id\.view — у Emp\.Emps должен быть один обязательный строковый параметр/);
  bad('    s:\n      kind: oidc\n      issuer: env:I\n      role: Robot\n', /api\.auth\.s\.role — роль модели \(Clerk, Boss, Client, System\), а не Robot/);
  bad('    s:\n      kind: oauth2\n      introspect: env:I\n      clientSecret: plain\n      role: Clerk\n', /секрет не пишется в профиль: env:ИМЯ/);
  bad('    s:\n      kind: oidc\n      issuer: env:I\n      roles: { claim: groups }\n', /roles\.claim — нужен roles\.map/);
  bad('    s:\n      kind: saml\n', /api\.auth\.s\.kind — oidc, oauth2, headers/);
});

test('сценарии: форма файла — понятные ошибки; created: {} — ничего не создано; ссылка на запись не из given (Postgres)', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", n: 0 })
model Box { id: string; @status status: S; n: int32; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "i-1", boxId: "b-1" })
model Item { id: string; @status status: S; @ref(Box, "box") boxId: string; }
@commands(Item)
interface ItemCommands {
  @by(Actor.Clerk) @factory @branch(#{ set: #{ boxId: "input.boxId" }, emits: #[] }) Put(boxId: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus Touch(): void;
}
`;
  const run = (scen: string, pg = false) => {
    const dir = project(model, scen);
    if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
    return specscript(dir, 'check');
  };
  let r = run('title: t\nscenarios:\n  - { id: a/1, title: x, given: {} }\n');
  assert.ok(!r.ok);
  assert.match(r.out, /a\/1: нужно одно из when \(команда\), query \(представление\), read \(чтение по id\)/);
  r = run('title: t\nscenarios:\n  - { id: a/1, title: x, when: { Touch: {}, by: Clerk }, given: { Item: 5 } }\n');
  assert.match(r.out, /a\/1: given\.Item — объект или список объектов/);
  r = run('title: t\nscenarios:\n  - { id: a/1, title: x, when: { Touch: {}, by: Clerk }, given: { Item: { status: Active } }, then: { created: {} } }\n  - { id: a/1, title: y, when: { Touch: {}, by: Clerk } }\n');
  assert.match(r.out, /a\/1: id повторяется/);
  r = run('title: t\nsections: { s: { title: Р } }\nscenarios:\n  - { id: a/1, section: s, title: x, when: { Touch: {}, by: Clerk }, given: { Item: { status: Active } }, then: { created: {} } }\n');
  assert.ok(r.ok, r.out);
  const put = 'title: t\nsections: { s: { title: Р } }\nscenarios:\n  - { id: put/1, section: s, title: x, when: { Put: { boxId: b-7 }, by: Clerk }, then: { created: { Item: { boxId: b-7 } } } }\n';
  assert.ok(run(put).ok, 'в памяти — проходит');
  r = run(put, true);
  assert.ok(!r.ok);
  assert.match(r.out, /put\/1: Item \(создан\)\.boxId = b-7, а Box b-7 нет в given — в Postgres внешний ключ не пройдёт/);
});

test('@timer(#{ view, every, at }): проход генерируется (domain.RunTimers), неверные настройки — ошибки модели', () => {
  const model = (timer: string, by = 'Actor.Clerk, Actor.System') => COMMON + `
enum T { Open, Done }
@aggregate @initial(T.Open) @terminal(T.Done)
@sample(#{ id: "t-1", due: "2026-11-01" })
model Task { id: string; @status status: T; due: plainDate; }
@commands(Task)
interface TaskCommands {
  @by(Actor.System) @timer(${timer}) @from(T.Open) @guard("date(now) > self.due", HasUsers) @to(T.Done) Close(): void;
}
@views(Task)
interface TaskViews { @by(${by}) @filter("self.status == 'Open' && date(now) > self.due") Overdue(): Task[]; @by(Actor.Clerk) @filter("true") Mine(n: int32): Task[]; }
`;
  const scen = 'title: t\nsections: { s: { title: Р } }\nscenarios:\n  - { id: c/1, section: s, title: x, given: { Task: { status: Open } }, when: { Close: {}, by: System, at: 2026-11-05T10:00:00Z }, then: { Task: { status: Done } } }\n  - { id: c/2, section: s, title: y, given: { Task: { status: Open } }, when: { Close: {}, by: System, at: 2026-10-05T10:00:00Z }, then: { error: HasUsers } }\n';
  let dir = project(model('#{ view: "Overdue", every: "day", at: "09:30" }'), scen);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const go = readFileSync(join(dir, 'go/domain/zz_timers.go'), 'utf8');
  assert.match(go, /Daily: true, At: 9\*time\.Hour \+ 30\*time\.Minute/);
  assert.match(go, /func TimerTaskClose\(ctx context\.Context, svc \*Service, log \*slog\.Logger\)/);
  assert.match(go, /svc\.Overdue\(ctx, ActorSystem, OverdueInput\{\}\)/);
  goTest(dir);
  const bad = (timer: string, re: RegExp, by?: string) => {
    const d = project(model(timer, by), scen);
    const r = specscript(d, 'ir');
    assert.ok(!r.ok, timer);
    assert.match(r.out, re);
  };
  bad('#{ view: "Nope", every: "day" }', /Task\.Close: @timer — view: представление Task \(«кому пора»\), а не Nope/);
  bad('#{ view: "Overdue", every: "week" }', /every: minute, hour или day/);
  bad('#{ view: "Overdue", every: "minute", at: "10:00" }', /at: "ЧЧ:ММ" и только при every: "day"/);
  bad('#{ view: "Mine", every: "day" }', /у представления Mine обязательные параметры/);
  bad('#{ view: "Overdue", every: "day" }', /представление Overdue читает система: добавьте System в его @by/, 'Actor.Clerk');
});

test('убранные записи (0.15): eachArgs / eachWhen и storage.appRole — ошибка с подсказкой замены', () => {
  const dir = project(FACTORY + `
@commands(User)
interface UserCommands {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ to: S.Active, invokesEach: "companies.AttachUser", eachArgs: #{ newUserId: "self.id" } })
  Spread(@refs(Company, "companies") companyIds: string[]): void;
}
`, SCEN(''));
  const r = specscript(dir, 'ir');
  assert.ok(!r.ok);
  assert.match(r.out, /eachArgs и eachWhen убраны \(0\.15\) — invokesEach: #\{ command: "связь\.Команда", when: "…", args: #\{ … \} \}/);
  const d2 = project(COMMON + `@aggregate @initial(S.Active) @terminal() @sample(#{ id: "a-1" }) model A { id: string; @status status: S; }\n`, 'title: t\nscenarios: []\n');
  writeFileSync(join(d2, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres, appRole: kno_app }\napi: { kind: http }\n');
  const g = specscript(d2, 'gen');
  assert.ok(!g.ok);
  assert.match(g.out, /storage\.appRole переименован \(0\.15\) — storage\.testRole: kno_app/);
});

test('go/app: свой вход (Options.Actor), события обработчикам impl/ (Options.Subscribers), пул базы для impl (Options.Setup)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a" })
model Note { id: string; @status status: S; text: string; }
@event model NoteEdited { noteId: string; text: string; }
@commands(Note)
interface NoteCommands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("text", "input.text") @emits(NoteEdited) Edit(text: string): void;
}
`, 'title: t\nsections: { s: { title: Р } }\nscenarios:\n  - { id: e/1, section: s, title: x, given: { Note: { status: Active } }, when: { Edit: { text: b }, by: Clerk }, then: { Note: { text: b }, events: [NoteEdited] } }\n');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\n' +
    'events: { delivery: outbox, source: t }\napi: { kind: http, actor: session, session: { cookie: t_session } }\n');
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const m = specscript(dir, 'evolve', '--write', 'init');   // тесты на Postgres (SPEC_PG_URL) сверяют миграции со схемой
  assert.ok(m.ok, m.out);
  const app = readFileSync(join(dir, 'go/app/zz_app.go'), 'utf8');
  assert.match(app, /Subscribers \*domain\.Subscribers/);
  assert.match(app, /Actor api\.ActorFunc/);
  assert.match(app, /Setup func\(ctx context\.Context, db \*pgxpool\.Pool, svc \*domain\.Service\) error/);
  assert.match(app, /relay := &pg\.Relay\{DB: db, Pub: opt\.Subscribers, Source: "t", OnErr: undelivered\}/);
  assert.match(app, /api\.Routes\(mux, svc, api\.WithTimeout\(cfg\.RequestTimeout\), api\.WithActor\(actor\)\)/);
  assert.doesNotMatch(app, /kgo\./);
  // main проекта собирает сервис со своим входом и обработчиками — компилируется
  mkdirSync(join(dir, 'go/cmd/t'), { recursive: true });
  writeFileSync(join(dir, 'go/cmd/t/main.go'), `package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"

	"github.com/jackc/pgx/v5/pgxpool"

	"specdev/t/api"
	"specdev/t/app"
	"specdev/t/domain"
	"specdev/t/impl"
)

func main() {
	cfg, err := app.FromEnv(os.Getenv)
	if err != nil {
		return
	}
	subs := &domain.Subscribers{NoteEdited: []func(context.Context, domain.NoteEdited) error{func(context.Context, domain.NoteEdited) error { return nil }}}
	_ = app.Run(context.Background(), slog.Default(), cfg, impl.Effects(), app.Options{
		Subscribers: subs,
		Actor:       func(r *http.Request, _ []domain.Role) (domain.Actor, error) { return domain.Actor{Role: domain.RoleClerk, ID: "u"}, nil },
		Setup:       func(context.Context, *pgxpool.Pool, *domain.Service) error { return nil },
		Routes:      func(mux *http.ServeMux, _ *domain.Service) { mux.HandleFunc("POST /auth/login", func(http.ResponseWriter, *http.Request) {}) },
	})
	_ = api.HeaderActor
}
`);
  goTest(dir);
});

// Две версии сервиса у одной очереди: при обновлении рядом работают прежний и новый экземпляр, а в outbox лежат события
// обоих. Каждая версия — своя модель и свой Go; события записывает одна, читает другая.
test('события: чтение соседней версии и повтор доставки в обработчике с командой', () => {
  const model = (v2: boolean) => COMMON + `
enum Tone { Plain${v2 ? ', Loud' : ''} }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a", size: 3, tone: Tone.Plain, edits: 0 })
model Note { id: string; @status status: S; text: string; size: int32; tone: Tone; edits: int32; ${v2 ? 'author?: string;' : ''} }
@event model NoteEdited { noteId: string; text: string; tone: Tone; ${v2 ? 'size: int32; author?: string;' : ''} }
@event model NoteMarked { noteId: string; ${v2 ? 'mark: int32' : 'mark: string'}; }
${v2 ? '@event model NoteLoud { noteId: string; }' : ''}
@commands(Note)
interface NoteCommands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("text", "input.text") ${v2 ? '@effect("tone", "\'Loud\'")' : ''} @emits(NoteEdited) Edit(text: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect(${v2 ? '"size"' : '"text"'}, "input.mark") @emits(NoteMarked) Mark(mark: ${v2 ? 'int32' : 'string'}): void;
  @by(Actor.System) @from(S.Active) @keepStatus @effect("edits", "self.edits + 1") Count(): void;
  ${v2 ? '@by(Actor.Clerk) @from(S.Active) @keepStatus @effect("text", "\'loud\'") @emits(NoteLoud) Shout(): void;' : ''}
}
`;
  const scen = (v2: boolean) => `title: t\nsections: { s: { title: Р } }\nscenarios:\n  - { id: e/1, section: s, title: x, given: { Note: { status: Active } }, when: { Edit: { text: b }, by: Clerk }, then: { Note: { text: b }, events: [NoteEdited] } }\n` +
    `  - { id: e/2, section: s, title: x, given: { Note: { status: Active } }, when: { Mark: { mark: ${v2 ? 5 : 'five'} }, by: Clerk }, then: { events: [NoteMarked] } }\n` +
    `  - { id: e/3, section: s, title: x, given: { Note: { status: Active } }, when: { Count: {}, by: System }, then: { Note: { edits: 1 } } }\n` +
    (v2 ? '  - { id: e/4, section: s, title: x, given: { Note: { status: Active } }, when: { Shout: {}, by: Clerk }, then: { events: [NoteLoud] } }\n' : '');
  const common = `package impl

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"testing"
	"time"

	"specdev/specscript/specrt"
	"specdev/t/domain"
)

var clerk = domain.Actor{Role: domain.RoleClerk, ID: "u"}

func service(t *testing.T) (*domain.Service, *domain.MemStore) {
	st := domain.NewMemStore()
	if err := st.Do(t.Context(), func(u domain.Store) error { return u.Notes().Create(t.Context(), &domain.Note{ID: "n-1", Status: domain.SActive, Text: "a", Size: 3, Tone: domain.TonePlain}) }); err != nil {
		t.Fatal(err)
	}
	return domain.NewService(st, specrt.UUIDs{}, Effects()), st
}

func write(t *testing.T, file string, outs ...specrt.Outcome) {
	var envs []specrt.Envelope
	for _, o := range outs {
		for _, e := range o.Events {
			data, err := json.Marshal(e.Data)
			if err != nil {
				t.Fatal(err)
			}
			envs = append(envs, specrt.Envelope{ID: e.Name, Type: e.Name, Source: "t", Aggregate: e.Aggregate, AggregateID: e.ID, Time: time.Now(), Data: data})
		}
	}
	b, err := json.Marshal(envs)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, b, 0o644); err != nil {
		t.Fatal(err)
	}
}

func read(t *testing.T, file string) (envs []specrt.Envelope) {
	b, err := os.ReadFile(file)
	if err != nil {
		t.Skip("событий другой версии ещё нет")
	}
	if err := json.Unmarshal(b, &envs); err != nil {
		t.Fatal(err)
	}
	return envs
}

func must(o specrt.Outcome, err error) specrt.Outcome {
	if err != nil {
		panic(err)
	}
	return o
}

// deliver — события другой версии обработчикам этой: разобранное NoteEdited и пропущенные (Bad)
func deliver(t *testing.T, envs []specrt.Envelope) (edited []domain.NoteEdited, bad map[string]error) {
	bad = map[string]error{}
	subs := &domain.Subscribers{
		NoteEdited: []func(context.Context, domain.NoteEdited) error{func(_ context.Context, e domain.NoteEdited) error { edited = append(edited, e); return nil }},
		NoteMarked: []func(context.Context, domain.NoteMarked) error{func(context.Context, domain.NoteMarked) error { t.Error("поле другого типа не читается"); return nil }},
		Bad:        func(e specrt.Envelope, err error) { bad[e.Type] = err },
	}
	if err := subs.Publish(t.Context(), envs); err != nil {
		t.Fatal(err)
	}
	return edited, bad
}
`;
  const v1Test = common + `
func TestWrite(t *testing.T) {
	svc, _ := service(t)
	write(t, "V1", must(svc.Edit(t.Context(), clerk, "n-1", domain.EditInput{Text: "b"})), must(svc.Mark(t.Context(), clerk, "n-1", domain.MarkInput{Mark: "five"})))
}

// прежняя версия читает новую: лишние поля не мешают, неизвестное значение приходит как есть, новое событие — в Bad
func TestReadNewer(t *testing.T) {
	edited, bad := deliver(t, read(t, "V2"))
	if len(edited) != 1 || edited[0].Text != "c" || edited[0].Tone != "Loud" {
		t.Fatalf("NoteEdited: %+v", edited)
	}
	if len(bad) != 2 || !errors.Is(bad["NoteLoud"], specrt.ErrUnknownEvent) || bad["NoteMarked"] == nil || errors.Is(bad["NoteMarked"], specrt.ErrUnknownEvent) {
		t.Fatalf("пропущены: %v", bad)
	}
}

// Обработчик выполняет команду. Ключ запроса из ID события: повтор доставки команду не повторяет, новое событие — повторяет.
func TestCommandOncePerEvent(t *testing.T) {
	svc, st := service(t)
	lost := true
	subs := &domain.Subscribers{NoteEdited: []func(context.Context, domain.NoteEdited) error{func(ctx context.Context, d domain.NoteEdited) error {
		e, _ := specrt.EventOf(ctx)
		_, err := svc.Count(specrt.WithRequestKey(ctx, "event:"+e.ID+":count"), domain.ActorSystem, d.NoteID, domain.CountInput{})
		if err == nil && lost {
			lost = false
			return errors.New("процесс остановлен после команды, до подтверждения доставки")
		}
		return err
	}}}
	env := func(id string) []specrt.Envelope {
		return []specrt.Envelope{{ID: id, Type: "NoteEdited", Data: json.RawMessage(\`{"noteId":"n-1","text":"b","tone":"Plain"}\`)}}
	}
	if subs.Publish(t.Context(), env("1")) == nil {
		t.Fatal("ждали сбой")
	}
	for _, x := range []struct {
		id    string
		edits int64
	}{{"1", 1}, {"2", 2}, {"2", 2}} {
		if err := subs.Publish(t.Context(), env(x.id)); err != nil {
			t.Fatal(err)
		}
		var edits int64
		if err := st.Do(t.Context(), func(u domain.Store) error {
			n, err := u.Notes().Get(t.Context(), "n-1")
			if err == nil {
				edits = n.Edits
			}
			return err
		}); err != nil || edits != x.edits {
			t.Fatalf("событие %s: %d, %v; ждали %d", x.id, edits, err, x.edits)
		}
	}
}
`;
  const v2Test = common.replace('\t"errors"\n', '') + `
func TestWrite(t *testing.T) {
	svc, _ := service(t)
	write(t, "V2", must(svc.Edit(t.Context(), clerk, "n-1", domain.EditInput{Text: "c"})), must(svc.Mark(t.Context(), clerk, "n-1", domain.MarkInput{Mark: 5})), must(svc.Shout(t.Context(), clerk, "n-1", domain.ShoutInput{})))
}

// новая версия читает прежнюю: необязательного поля нет (nil), а обязательное молча равно нулю — отличить нельзя
func TestReadOlder(t *testing.T) {
	edited, bad := deliver(t, read(t, "V1"))
	if len(edited) != 1 || edited[0].Text != "b" || edited[0].Author != nil || edited[0].Size != 0 {
		t.Fatalf("NoteEdited: %+v", edited)
	}
	if len(bad) != 1 || bad["NoteMarked"] == nil {
		t.Fatalf("пропущены: %v", bad)
	}
}
`;
  const [one, two] = [false, true].map(v2 => {
    const dir = project(model(v2), scen(v2));
    writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi: { kind: http }\njournal: true\n');
    const g = specscript(dir, 'gen');
    assert.ok(g.ok, g.out);
    return dir;
  });
  const place = (text: string) => text.replaceAll('"V1"', JSON.stringify(join(one, 'events.json'))).replaceAll('"V2"', JSON.stringify(join(two, 'events.json')));
  writeFileSync(join(one, 'go/impl/versions_test.go'), place(v1Test));
  writeFileSync(join(two, 'go/impl/versions_test.go'), place(v2Test));
  goTest(one); goTest(two); goTest(one);   // первый — ещё раз: события второй версии уже записаны
  if (HAS_GO) assert.ok(existsSync(join(two, 'events.json')), 'обе версии записали и прочитали события');
});

test('evolve: события без Kafka — изменения требуют решения; снимок без событий — подсказка, а не изменение', () => {
  const model = (fields: string, more = '') => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a", size: 1 })
model Note { id: string; @status status: S; text: string; size: int32; reason?: string; }
@event model NoteEdited { noteId: string; ${fields} }
${more && '@event model NoteSized { noteId: string; }'}
@commands(Note)
interface NoteCommands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("text", "input.text") @emits(NoteEdited${more}) Edit(text: string): void;
}
`;
  const dir = project(model('text: string;'), 'title: t\nsections: { s: { title: Р } }\nscenarios: []\n'), snap = join(dir, 'migrations/snapshot.json');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\n');
  const change = (text: string) => writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\n\n${text}`);
  // полная команда — один раз; дальше меняются только события: модель и план, без генерации Go
  const evolve = (...args: string[]) => { const m = sh(dir, process.execPath, [join(TOOLS, 'src/tsp-to-ir.ts')]); return m.ok ? sh(dir, process.execPath, [join(TOOLS, 'src/evolve.ts'), ...args]) : m; }, snapshot = () => JSON.parse(readFileSync(snap, 'utf8'));
  let r = specscript(dir, 'evolve', '--write', 'init');
  assert.ok(r.ok, r.out);
  assert.deepEqual(Object.keys(snapshot().events.components.schemas.NoteEdited.properties), ['noteId', 'text']);
  // снимок прежних инструментов: модель не менялась
  const old = snapshot();
  delete old.events;
  writeFileSync(snap, JSON.stringify(old));
  r = evolve('--check');
  assert.ok(r.ok, r.out);
  assert.match(r.out, /события в \S+ ещё не записаны.*evolve --write events/);
  r = evolve('--write', 'events');
  assert.ok(r.ok && snapshot().events, r.out);
  assert.deepEqual(readdirSync(join(dir, 'migrations')).filter(f => f.endsWith('.sql')).length, 1, 'SQL не появился');
  assert.match(evolve().out, /изменений нет\s*$/);
  // необязательное поле и новое событие — совместимо
  change(model('text: string; reason?: string;', ', NoteSized'));
  r = evolve();
  assert.ok(r.ok && /\+ событие NoteEdited\.reason: новое поле/.test(r.out) && /\+ событие NoteSized: новое\n/.test(r.out), r.out);
  // обязательное поле и смена типа — решение человека
  change(model('text: string; size: int32;'));
  r = evolve('--write', 'size');
  assert.ok(!r.ok && /событие NoteEdited\.size: новое обязательное поле — в событиях прежней версии его нет/.test(r.out), r.out);
  assert.doesNotMatch(r.out, /\+ событие NoteEdited\.size/);
  const line = /→ (api: \{ breaking: .*\})/.exec(r.out)![1];
  writeFileSync(join(dir, 'migrations/next.yaml'), line + '\n');
  r = evolve('--write', 'size');
  assert.ok(r.ok, r.out);
  r = evolve();
  assert.match(r.out, /изменений нет/);
  change(model('size: string;').replace('size: int32;', 'size: string;').replace('size: 1', 'size: "s"'));
  r = evolve();
  assert.ok(!r.ok && /событие NoteEdited\.text: поле удалено/.test(r.out) && /событие NoteEdited\.size: тип изменился/.test(r.out), r.out);
});

test('отметка генерации — после последнего шага записи; verify --ci проверяет её в git (R11)', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a" })
model Note { id: string; @status status: S; text: string; }
@commands(Note)
interface NoteCommands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("text", "input.text") Edit(text: string): void;
}
`;
  const scen = 'title: t\nsections: { s: { title: Р } }\nscenarios:\n  - { id: e/1, section: s, title: x, given: { Note: { status: Active } }, when: { Edit: { text: b }, by: Clerk }, then: { Note: { text: b } } }\n';
  const snapshot = (dir: string) => jsonCLI(dir, 'parity', '--cases', '1').diagnostics.filter((d: any) => d.code === 'parity.snapshot').map((d: any) => d.message);
  // встроенный список миграций (embed) меняется после полной генерации: отметка — заново, parity — без лишнего gen
  for (const embed of [true, false]) {
    const dir = project(model, scen);
    writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\n' +
      `storage: { kind: postgres, migrations: { embed: ${embed} } }\napi: { kind: http }\n`);
    assert.ok(specscript(dir, 'gen').ok);
    const w = specscript(dir, 'evolve', '--write', 'init');
    assert.ok(w.ok, w.out);
    assert.deepEqual(snapshot(dir), [], `embed: ${embed}, evolve --write`);
    const i = specscript(dir, 'evolve', '--impl', 'own');
    assert.ok(i.ok, i.out);
    assert.deepEqual(snapshot(dir), [], `embed: ${embed}, evolve --impl`);
    // ручная порча сгенерированного — по-прежнему parity.snapshot
    const f = join(dir, 'go/domain/zz_aliases.go');
    writeFileSync(f, readFileSync(f, 'utf8') + '\n// правка\n');
    assert.equal(snapshot(dir).length, 1, `embed: ${embed}: порча zz_*.go`);
  }
  if (!HAS_GO) return;
  // verify --ci: отметка — в git; без неё или устаревшая — ошибка, после сохранения правильной — проходит
  const dir = project(model, scen);
  const git = (...a: string[]) => sh(dir, 'git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...a]);
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
  assert.ok(git('init', '-q').ok);
  assert.ok(git('add', '-A').ok);
  assert.ok(git('rm', '-q', '--cached', 'go/zz_generation.json').ok);
  assert.ok(git('commit', '-qm', 'без отметки').ok);
  const v1 = specscript(dir, 'verify', '--ci');
  assert.ok(!v1.ok && /zz_generation\.json/.test(v1.out) && /устарели/.test(v1.out), v1.out.slice(-800));
  assert.ok(git('add', '-A').ok && git('commit', '-qm', 'отметка').ok);
  const v2 = specscript(dir, 'verify', '--ci');
  assert.ok(v2.ok, v2.out.slice(-800));
  // устаревшая отметка в git (Go от прежней генерации): verify перегенерирует — git видит изменение
  const mark = JSON.parse(readFileSync(join(dir, 'go/zz_generation.json'), 'utf8'));
  mark.model = '0'.repeat(64);
  writeFileSync(join(dir, 'go/zz_generation.json'), JSON.stringify(mark, null, 2) + '\n');
  assert.ok(git('commit', '-qam', 'устаревшая').ok);
  const v3 = specscript(dir, 'verify', '--ci');
  assert.ok(!v3.ok && /zz_generation\.json/.test(v3.out), v3.out.slice(-800));
});

test('миграции: повторно применимы; storage.migrations.format: goose — разметка goose (Up, StatementBegin/End), impl/ — тоже', () => {
  const model = (extra: string) => COMMON + `
enum K { X, Y }
@aggregate @initial(S.Active) @terminal() @noDelete
@sample(#{ id: "n-1", text: "a"${extra ? ', kind: "X"' : ''} })
model Note { id: string; @status status: S; text: string;${extra} }
@commands(Note)
interface NoteCommands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("text", "input.text") Edit(text: string): void;
}
`;
  const scen = 'title: t\nsections: { s: { title: Р } }\nscenarios:\n  - { id: e/1, section: s, title: x, given: { Note: { status: Active } }, when: { Edit: { text: b }, by: Clerk }, then: { Note: { text: b } } }\n';
  const dir = project(model(''), scen);
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\n' +
    'storage: { kind: postgres, migrations: { format: goose, embed: true } }\napi: { kind: http }\njournal: true\n');
  const g1 = specscript(dir, 'gen');
  assert.ok(g1.ok, g1.out);
  assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  // второе изменение: новое обязательное поле (значение для прежних строк) и колонка с CHECK
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\n\n` + model(' kind: K;'));
  writeFileSync(join(dir, 'migrations/next.yaml'), `backfill: { Note.kind: "'X'" }\n`);
  const g2 = specscript(dir, 'gen');
  assert.ok(g2.ok, g2.out);
  const w = specscript(dir, 'evolve', '--write', 'kind');
  assert.ok(w.ok, w.out);
  assert.ok(specscript(dir, 'evolve', '--impl', 'own').ok);
  for (const f of readdirSync(join(dir, 'migrations')).filter(f => f.endsWith('.sql'))) {
    const s = readFileSync(join(dir, 'migrations', f), 'utf8'), lines = s.split('\n');
    const up = lines.indexOf('-- +goose Up');
    assert.ok(up > 0 && lines.slice(0, up).every(l => l.startsWith('--') || !l.trim()), `${f}: «-- +goose Up» перед первым оператором\n${s}`);
    assert.equal(s.split('StatementBegin').length, s.split('StatementEnd').length, f);
    let block = false;
    for (const l of lines) {
      const t = l.trim();
      if (t === '-- +goose StatementBegin') block = true;
      else if (t === '-- +goose StatementEnd') block = false;
      else if (!t.startsWith('--') && l.split('$$').length === 2 && !block && !t.endsWith('$$;')) assert.fail(`${f}: тело $$ вне StatementBegin/End: ${l}`);
    }
    if (!f.includes('own')) assert.ok(s.includes('-- specscript: повторно применима'), f);
  }
  const init = readFileSync(join(dir, 'migrations/0001_init.sql'), 'utf8'), kind = readFileSync(join(dir, 'migrations/0002_kind.sql'), 'utf8');
  assert.match(init, /CREATE TABLE IF NOT EXISTS notes/);
  assert.match(init, /-- \+goose StatementBegin\nCREATE OR REPLACE FUNCTION specscript_no_delete/);
  assert.match(init, /DROP TRIGGER IF EXISTS specscript_no_delete ON notes;/);
  assert.match(kind, /ALTER TABLE notes ADD COLUMN IF NOT EXISTS kind text;/);
  assert.match(kind, /UPDATE notes SET kind = 'X' WHERE kind IS NULL;/);
  assert.match(kind, /-- \+goose StatementBegin\nDO \$m\$ BEGIN\n  IF NOT EXISTS \(SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass\('notes'\) AND conname = 'notes_kind_check'\)/);
  // Postgres (SPEC_PG_URL): цепочка = схема модели; каждая миграция — дважды подряд без изменений
  goTest(dir);
});

test('api.basePath: маршруты, Location и вход — под префиксом, OpenAPI servers; app.Options: Root («/» для экранов) и Wrap', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a" })
model Note { id: string; @status status: S; text: string; }
@commands(Note)
interface NoteCommands {
  @by(Actor.Clerk) @factory(#{ id: "input.id" }) @branch(#{ set: #{ text: "input.text" }, emits: #[] }) Add(id: string, text: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("text", "input.text") Edit(text: string): void;
}
@views(Note)
interface NoteViews { @by(Actor.Clerk) @orderBy("id") Notes(): Note[]; }
`, 'title: t\nsections: { s: { title: Р } }\nscenarios:\n' +
    '  - { id: e/1, section: s, title: x, given: { Note: { status: Active } }, when: { Edit: { text: b }, by: Clerk }, then: { Note: { text: b } } }\n' +
    '  - { id: e/2, section: s, title: y, when: { Add: { id: n-2, text: c }, by: Clerk }, then: { created: { Note: { id: n-2, text: c } } } }\n' +
    '  - { id: e/3, section: s, title: z, given: { Note: { status: Active } }, query: { Notes: {}, by: Clerk }, then: { ids: [n-1] } }\n');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http, basePath: /api/v1 }\n');
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  const go = goText(dir);
  for (const s of ['const BasePath = "/api/v1"', 'mux.HandleFunc("GET /api/v1/openapi.json"', 'mux.HandleFunc("GET /api/v1/notes/{id}"',
    'mux.HandleFunc("POST /api/v1/notes"', 'mux.HandleFunc("POST /api/v1/notes/{id}/edit"', 'w.Header().Set("Location", "/api/v1/notes/"+id)'])
    assert.ok(go.includes(s), `нет «${s}»`);
  assert.match(go, /Root\s+http\.Handler/);
  assert.match(go, /Wrap\s+func\(http\.Handler\) http\.Handler/);
  const oa = JSON.parse(readFileSync(join(dir, 'go/api/zz_openapi.json'), 'utf8'));
  assert.deepEqual(oa.servers, [{ url: '/api/v1' }]);
  assert.ok(oa.paths['/notes/{id}'], 'пути OpenAPI — относительно servers[0].url');
  // неверный префикс — понятная ошибка
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http, basePath: api/v1/ }\n');
  const bad = specscript(dir, 'gen');
  assert.ok(!bad.ok && bad.out.includes('api.basePath — путь вида /api/v1'), bad.out);
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http, basePath: /api/v1 }\n');
  assert.ok(specscript(dir, 'gen').ok);
  mkdirSync(join(dir, 'go/cmd/t'), { recursive: true });
  writeFileSync(join(dir, 'go/cmd/t/main.go'), `package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"

	"specdev/t/app"
	"specdev/t/impl"
)

func main() {
	cfg, err := app.FromEnv(os.Getenv)
	if err != nil {
		return
	}
	_ = app.Run(context.Background(), slog.Default(), cfg, impl.Effects(), app.Options{
		Root: http.FileServer(http.Dir("web")),
		Wrap: func(h http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("X-Content-Type-Options", "nosniff")
				h.ServeHTTP(w, r)
			})
		},
	})
}
`);
  const via = process.env.SPEC_VIA;
  process.env.SPEC_VIA = 'http';   // сценарии — запросами к API под префиксом
  try { goTest(dir); } finally { if (via === undefined) delete process.env.SPEC_VIA; else process.env.SPEC_VIA = via; }
});

test('vendor-runtime: рантайм Go — копией в проект, go/ собирается отдельно (без node_modules); gen её обновляет; --off — обратно', { skip: !HAS_GO }, () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a" })
model Note { id: string; @status status: S; text: string; }
@commands(Note)
interface NoteCommands { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("text", "input.text") Edit(text: string): void; }
`, 'title: t\nsections: { s: { title: Р } }\nscenarios:\n  - { id: e/1, section: s, title: x, given: { Note: { status: Active } }, when: { Edit: { text: b }, by: Clerk }, then: { Note: { text: b } } }\n');
  assert.ok(specscript(dir, 'gen').ok);
  const v = specscript(dir, 'vendor-runtime');
  assert.ok(v.ok, v.out);
  const rt = join(dir, 'go/third_party/specscript');
  assert.match(readFileSync(join(dir, 'go/go.mod'), 'utf8'), /^replace specdev\/specscript => \.\/third_party\/specscript$/m);
  assert.equal(readFileSync(join(rt, 'VERSION'), 'utf8').trim(), JSON.parse(readFileSync(join(TOOLS, 'package.json'), 'utf8')).version);
  for (const p of ['go.mod', 'go.sum', 'specrt/http.go', 'pgrt/migrate.go', 'authrt/auth.go']) assert.ok(existsSync(join(rt, p)), p);
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : [e.name]);
  assert.ok(!walk(rt).some(f => f.endsWith('_test.go')), 'тесты рантайма в копию не попадают');
  // gen обновляет копию: лишний файл уходит, версия та же
  writeFileSync(join(rt, 'specrt/stale.go'), 'package specrt\n');
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(!existsSync(join(rt, 'specrt/stale.go')));
  // каталог go/ — сам по себе: копия в другое место собирается и проходит тесты без node_modules и инструментов
  const alone = mkdtempSync(join(tmpdir(), 'specscript-go-'));
  dirs.push(alone);
  cpSync(join(dir, 'go'), alone, { recursive: true });
  const env = { ...process.env, GOPROXY: 'off', GOFLAGS: '-mod=mod' };
  assert.equal(spawnSync('go', ['mod', 'tidy'], { cwd: alone, encoding: 'utf8', env }).status, 0);
  const b = spawnSync('go', ['test', '-count=1', './...'], { cwd: alone, encoding: 'utf8', env });
  assert.equal(b.status, 0, b.stdout + b.stderr);
  // обратно
  assert.ok(specscript(dir, 'vendor-runtime', '--off').ok);
  assert.match(readFileSync(join(dir, 'go/go.mod'), 'utf8'), /^replace specdev\/specscript => \.\.\/node_modules\/@specdev\/specscript\/runtime$/m);
  assert.ok(!existsSync(rt));
});

test('@orderBy по полю связанной записи: только связь @ref и простое поле, без @page — понятные ошибки', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal() @sample(#{ id: "u-1", name: "a", ok: true })
model Unit { id: string; @status status: S; name: string; ok: boolean; }
@aggregate @initial(S.Active) @terminal() @sample(#{ id: "n-1", text: "a", unitId: "u-1", tags: #[] })
model Note { id: string; @status status: S; text: string; @ref(Unit, "unit") unitId: string; tags: string[]; }
@views(Note)
interface NoteViews {
  @by(Actor.Clerk) @orderBy("unit.name") ByUnit(): Note[];
  @by(Actor.Clerk) @orderBy("nope.name") ByNope(): Note[];
  @by(Actor.Clerk) @orderBy("unit.title") ByTitle(): Note[];
  @by(Actor.Clerk) @orderBy("unit.ok") ByOk(): Note[];
  @by(Actor.Clerk) @orderBy("unit.name") @page(10) Paged(): Note[];
}
`, 'title: t\nsections: { s: { title: Р } }\nscenarios: []\n');
  const r = specscript(dir, 'ir');
  assert.ok(!r.ok);
  for (const s of ['@orderBy «nope.name» — «nope» не связь @ref у Note (связи: unit)', '@orderBy «unit.title» — у Unit нет поля «title»',
    '@orderBy «unit.ok» — сортировать можно по простому полю связанной записи', '@orderBy «unit.name» — порядок по полю связанной записи пока без @page'])
    assert.ok(r.out.includes(s), `нет «${s}» в\n${r.out}`);
  assert.ok(!r.out.includes('ByUnit'), r.out);
});

test('api.ts: клиент TypeScript — типы строгие, запросы (путь, query, тело, If-Match, роль), ошибки с подписью, ETag; хуки TanStack', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a" })
model Note { @label("текст") id: string; @status status: S; text: string; }
/** Текст пустой — так нельзя. */
@error model TextEmpty {}
@commands(Note)
interface NoteCommands {
  @by(Actor.Clerk) @factory(#{ id: "input.id" }) @branch(#{ set: #{ text: "input.text" }, emits: #[] }) Add(id: string, @nonEmpty(TextEmpty) text: string): void;
  @label("Исправить") @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("text", "input.text") Edit(text: string): void;
}
@views(Note)
interface NoteViews {
  @by(Actor.Clerk) @filter("words(input.q).all(w, self.text.lower().contains(w))") @orderBy("id") @page(2) Find(q: string): Note[];
  @by(Actor.Clerk) @filter("self.text in input.tags") WithTags(tags: string[]): Note[];
}
`, 'title: t\nsections: { s: { title: Р } }\nscenarios: []\n');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi: { kind: http, basePath: /api/v1, ts: { dir: web/api, reactQuery: true } }\n');
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const ts = join(dir, 'web/api');
  for (const f of ['zz_api.ts', 'zz_labels.ts', 'zz_hooks.ts']) assert.ok(existsSync(join(ts, f)), f);
  const api = readFileSync(join(ts, 'zz_api.ts'), 'utf8');
  assert.match(api, /add: \(body: AddRequest, x\?: CallOptions\): Promise<NoteView> =>/);
  assert.match(api, /edit: \(id: string, body: EditRequest, x\?: CallOptions\): Promise<NoteView> =>/);
  assert.match(api, /find: \(query: \{ q: string; after\?: string; limit\?: number \}, x\?: CallOptions\): Promise<NoteList> =>/);
  assert.match(api, /export interface ErrorBody \{/);
  assert.match(readFileSync(join(ts, 'zz_hooks.ts'), 'utf8'), /useFindPages: \(query: Omit</);
  // строгая проверка типов ядра (хуки — без @tanstack здесь)
  const tsc = spawnSync(join(TOOLS, 'node_modules/.bin/tsc'), ['--noEmit', '--strict', '--target', 'es2022', '--module', 'esnext', '--moduleResolution', 'bundler', '--lib', 'es2022,dom',
    join(ts, 'zz_api.ts'), join(ts, 'zz_labels.ts')], { encoding: 'utf8' });
  assert.equal(tsc.status, 0, tsc.stdout + tsc.stderr);
  // поведение — с подменённым fetch: node исполняет TypeScript без сборки (импорт — с расширением)
  writeFileSync(join(ts, 'run.ts'), `import { createApi, etagOf, ApiError } from './api.ts'
const calls: { url: string; init: RequestInit }[] = []
const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
let next: Response
globalThis.fetch = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return next }) as typeof fetch
const api = createApi({ headers: () => ({ 'X-Actor': 'Clerk' }) })
next = reply(201, { id: 'n 1', status: 'Active', text: 'a' }, { ETag: '"3"' })
const n = await api.add({ id: 'n 1', text: 'a' })
next = reply(200, { id: 'n 1', status: 'Active', text: 'b' })
await api.edit(n.id, { text: 'b' }, { ifMatch: etagOf(n), actorRole: 'Clerk' })
next = reply(200, { items: [], cursor: '' })
await api.find({ q: 'нефть самара', limit: 2 })
next = reply(422, { error: 'TextEmpty' })
let e: ApiError | undefined
try { await api.add({ id: 'x', text: '' }) } catch (x) { e = x as ApiError }
next = reply(503, { error: 'Internal', detail: 'внутреннее' })
let e5: ApiError | undefined
try { await api.find({ q: 'x' }) } catch (x) { e5 = x as ApiError }
for (const request of [() => api.find({ q: '' }), () => api.withTags({ tags: ['a,b', ' c ', ''] }), () => api.withTags({ tags: ['a', 'b'] })]) {
  next = reply(200, { items: [] })
  await request()
}
console.log(JSON.stringify({ etag: etagOf(n), calls: calls.map(c => ({ url: c.url, method: c.init.method, headers: c.init.headers, body: c.init.body })),
  e: { status: e?.status, code: e?.code, title: e?.title, isError: e instanceof Error }, e5: { title: e5?.title, detail: e5?.detail } }))
`);
  writeFileSync(join(ts, 'api.ts'), readFileSync(join(ts, 'zz_api.ts'), 'utf8').replace("from './zz_labels'", "from './zz_labels.ts'"));
  const r = spawnSync(process.execPath, [join(ts, 'run.ts')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.etag, '"3"');
  assert.deepEqual(out.calls.map((c: any) => [c.method, c.url]), [['POST', '/api/v1/notes'], ['POST', '/api/v1/notes/n%201/edit'], ['GET', '/api/v1/notes/views/find?q=%D0%BD%D0%B5%D1%84%D1%82%D1%8C+%D1%81%D0%B0%D0%BC%D0%B0%D1%80%D0%B0&limit=2'], ['POST', '/api/v1/notes'], ['GET', '/api/v1/notes/views/find?q=x'],
    ['GET', '/api/v1/notes/views/find?q='], ['GET', '/api/v1/notes/views/with-tags?tags%5B%5D=a%2Cb&tags%5B%5D=+c+&tags%5B%5D='], ['GET', '/api/v1/notes/views/with-tags?tags=a%2Cb']]);
  assert.deepEqual(out.calls[1].headers, { Accept: 'application/json', 'X-Actor': 'Clerk', 'Content-Type': 'application/json', 'If-Match': '"3"', 'X-Actor-Role': 'Clerk' });
  assert.equal(out.calls[1].body, '{"text":"b"}');
  assert.deepEqual(out.e, { status: 422, code: 'TextEmpty', title: 'Текст пустой — так нельзя.', isError: true });
  assert.deepEqual(out.e5, { title: 'Сервис временно недоступен' });   // подробности 5xx экрану не показываются
  const labels = readFileSync(join(ts, 'zz_labels.ts'), 'utf8');
  assert.match(labels, /"Edit": "Исправить"/);
  assert.match(labels, /"Note.id": "текст"/);
});

test('@httpImpl(Тело): тело запроса и ответ в OpenAPI, типизированный вызов в клиенте TypeScript, api.Write<Агрегат> для обработчика', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a", price: 0 })
model Note { id: string; @status status: S; text: string; @scale(2) price: int64; }
/** Что приходит в обработчик: цену он узнаёт сам. */
model RepriceBody { @label("текст") text: string; note?: string; }
@commands(Note)
interface NoteCommands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @httpImpl(RepriceBody) @effect("text", "input.text") @effect("price", "input.price") Reprice(text: string, @scale(2) price: int64): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @httpImpl @effect("text", "input.text") Upload(text: string): void;
}
`, 'title: t\nsections: { s: { title: Р } }\nscenarios:\n  - { id: e/1, section: s, title: x, given: { Note: { status: Active } }, when: { Reprice: { text: b, price: 100 }, by: Clerk }, then: { Note: { text: b } } }\n  - { id: e/2, section: s, title: y, given: { Note: { status: Active } }, when: { Upload: { text: c }, by: Clerk }, then: { Note: { text: c } } }\n');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi: { kind: http, allowed: true, ts: { dir: web/api } }\n');
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const oa = JSON.parse(readFileSync(join(dir, 'go/api/zz_openapi.json'), 'utf8'));
  const rep = oa.paths['/notes/{id}/reprice'].post, up = oa.paths['/notes/{id}/upload'].post;
  assert.equal(rep['x-impl'], true);
  assert.deepEqual(rep.requestBody.content['application/json'].schema, { $ref: '#/components/schemas/RepriceRequest' });
  assert.deepEqual(oa.components.schemas.RepriceRequest.required, ['text']);
  assert.ok(rep.responses['200'].headers.ETag && rep.responses['200'].content['application/json'].schema.$ref.endsWith('NoteView'));
  assert.ok(!up.requestBody && up.responses.default, 'без модели — как раньше');
  const ts = readFileSync(join(dir, 'web/api/zz_api.ts'), 'utf8');
  assert.match(ts, /reprice: \(id: string, body: RepriceRequest, x\?: CallOptions\): Promise<NoteView> =>/);
  assert.doesNotMatch(ts, /upload: \(/);
  // обработчик impl/: тело — своя модель, цену досчитывает сам, отвечает тем же представлением
  mkdirSync(join(dir, 'go/impl'), { recursive: true });
  writeFileSync(join(dir, 'go/impl/reprice.go'), `package impl

import (
	"encoding/json"
	"net/http"

	"specdev/specscript/specrt"
	"specdev/t/api"
	"specdev/t/domain"
)

func Reprice(svc *domain.Service, actor domain.Actor) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var b domain.RepriceBody
		_ = json.NewDecoder(r.Body).Decode(&b)
		opts, err := specrt.IfMatch(r)
		if err != nil {
			specrt.WriteError(w, err)
			return
		}
		id := r.PathValue("id")
		if _, err := svc.Reprice(r.Context(), actor, id, domain.RepriceInput{Text: b.Text, Price: 100}, opts...); err != nil {
			specrt.WriteError(w, err)
			return
		}
		api.WriteNote(w, r, svc, actor, id)
	}
}
`);
  goTest(dir);
});

test('ошибки сценария в отчётах check и parity: код и координаты по схеме v1', () => {
  const bad = project(CLI_MODEL, CLI_SCEN.replace('id: note/edit', 'id: 123'));
  const structure = jsonCLI(bad, 'check');
  assert.deepEqual(structure.diagnostics.map((d: any) => [d.code, d.field, d.scenario, d.location?.line]), [['scenario.structure', 'id', undefined, 4]]);
  assert.match(structure.diagnostics[0].message, /id — непустая строка/);
  const param = project(CLI_MODEL, CLI_SCEN.replace('when: {Edit: {}', 'when: {Edit: {bogus: 1}'));
  for (const command of ['check', 'parity']) {
    if (command === 'parity') assert.ok(specscript(param, 'gen').ok);
    const doc = jsonCLI(param, command);
    const d = doc.diagnostics.find((x: any) => x.severity === 'error');
    assert.deepEqual([d.code, d.scenario, d.location?.file, d.location?.line], ['scenario.check', 'note/edit', 'spec/main.scenarios.yaml', 4], command);
    assert.match(d.message, /нет параметра «bogus»/);
  }
  // сбой стенда остаётся parity.execution
  const broken = project(CLI_MODEL, CLI_SCEN);
  assert.ok(specscript(broken, 'gen').ok);
  writeFileSync(join(broken, 'go/go.mod'), 'это не go.mod');
  const failed = jsonCLI(broken, 'parity');
  assert.deepEqual(failed.diagnostics.map((d: any) => d.code), ['parity.execution']);
});

test('@eventField: поле события — выражением по состоянию до команды; сценарий, симулятор и Go сходятся; ошибки — на декораторе', () => {
  const model = (fields: string, extra = '') => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", total: 1000, paid: 600 })
@rule("coversRest", "self.paid + input.amount >= self.total", "закрывает остаток")
model Bill { id: string; @status status: S; total: int64; paid: int64; }
@event model Paid { billId: string; amount: int64; tendered: int64; note?: string; }
@event model Closed { billId: string; total: int64; }
@event model Reopened { billId: string; total: int64; }
@commands(Bill)
interface Bills {
  @by(Actor.Clerk) @from(S.Active)
  @effect("paid", "coversRest ? self.total : self.paid + input.amount")
  @emits(Paid)
  ${fields}
  @branch(#{ when: "coversRest", to: S.Active, emits: #["Closed"] })
  @branch(#{ to: S.Active })
  Pay(amount: int64): void;${extra}
}`;
  const good = `@eventField(Paid, "amount", "coversRest ? self.total - self.paid : input.amount")
  @eventField(Paid, "tendered", "input.amount")
  @eventField(Paid, "note", "coversRest ? 'rest' : 'part'")`;
  const scen = SCEN(` - id: e/rest
   section: s
   title: сдача — в событии остаток
   given: {Bill: {id: b-1, status: Active}}
   when: {Pay: {amount: 500}, by: Clerk}
   then:
     Bill: {paid: 1000}
     events: [{Paid: {amount: 400, tendered: 500, note: rest}}, {Closed: {total: 1000}}]
 - id: e/part
   section: s
   title: часть
   given: {Bill: {id: b-1, status: Active}}
   when: {Pay: {amount: 100}, by: Clerk}
   then:
     Bill: {paid: 700}
     events: [{Paid: {amount: 100, tendered: 100, note: part}}]
`);
  const dir = project(model(good), scen);
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  // ожидание по имени (как раньше) — внесённая сумма: сценарий это ловит
  const wrong = jsonCLI(project(model(good), scen.replace('amount: 400', 'amount: 500')), 'check');
  assert.match(wrong.diagnostics.map((d: any) => d.message).join(), /Paid\.amount = 500, модель даёт 400/);
  const ex = specscript(dir, 'explain', 'Bill.Pay');
  assert.match(ex.out, /Поля событий \(выражения @eventField — по состоянию до команды\):\n {2}Paid\.billId — id Bill\n {2}Paid\.amount = .* tsp\/main\.tsp:\d+:3\n/);
  assert.ok(specscript(dir, 'render').ok);
  assert.match(readFileSync(join(dir, 'out/model.md'), 'utf8'), /\*\*В событии:\*\* \[[^\]]+\]\(#paid\): amount = /);

  // D7: прежние снимки — без номера версии (краткая форма команды до 0.21, без координат) и irVersion: 1 без координат —
  // как база diff: типизированный разбор строится из снимка в памяти, команды не меняются, сценарии сравниваются
  {
    const git = (...args: string[]) => { const r = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]); assert.ok(r.ok, r.out); };
    git('init', '-q');
    assert.ok(specscript(dir, 'ir').ok);
    const path = join(dir, 'out/model.ir.json'), now = JSON.parse(readFileSync(path, 'utf8'));
    const { commandSources, checkSources, ...v1 } = now;
    const legacy = structuredClone(v1);
    delete legacy.irVersion;
    for (const a of Object.values<any>(legacy.aggregates))
      for (const [cn, c] of Object.entries<any>(a.commands)) {
        const short = (b: any) => Object.fromEntries(Object.entries(b).filter(([k, v]) => !(Array.isArray(v) && !v.length) || k === 'emits'));
        const { branches, ...rest } = c;
        a.commands[cn] = branches.length === 1 && !branches[0].when ? { ...rest, ...short(branches[0]) } : { ...rest, branches: branches.map(short) };
      }
    assert.ok('to' in legacy.aggregates.Bill.commands.Pay === false && legacy.aggregates.Bill.commands.Pay.branches.length === 2);
    for (const [name, snapshot] of [['без номера', legacy], ['irVersion: 1', v1]] as const) {
      writeFileSync(path, JSON.stringify(snapshot));
      git('add', '-f', 'out/model.ir.json');
      git('commit', '-qm', name);
      const d = jsonCLI(dir, 'diff', '--base', 'HEAD');
      assert.ok(d.ok, `${name}: ${JSON.stringify(d.diagnostics)}`);
      assert.deepEqual(d.result.commands, [], name);
      assert.deepEqual([d.result.observations.compared, d.result.observations.changed, d.result.observations.skipped], [2, [], []], name);
    }
    // только координаты (строка выше команды) — не изменение команды
    const tspPath = join(dir, 'tsp/main.tsp');
    writeFileSync(tspPath, readFileSync(tspPath, 'utf8').replace('@commands(Bill)', '\n@commands(Bill)'));
    writeFileSync(path, JSON.stringify(now));
    git('commit', '-qam', 'текущий');
    const moved = jsonCLI(dir, 'diff', '--base', 'HEAD');
    assert.deepEqual([moved.result.commands, moved.result.observations.changed], [[], []], JSON.stringify(moved.result));
  }
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const go = goText(dir);
  assert.match(go, /var evPaid_amount int64 = /);
  assert.match(go, /var evPaid_note \*string = specrt\.Ptr\[string\]\(/);
  goTest(dir);

  const errs = (fields: string, extra = '') => jsonCLI(project(model(fields, extra), SCEN('')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => `${d.message} @${d.location?.line}`).join('\n');
  assert.match(errs(`@eventField(Paid, "amont", "input.amount")`), /у события Paid нет поля «amont»/);
  assert.match(errs(`@eventField(Reopened, "total", "self.total")`), /команда не публикует Reopened о Bill/);
  // только в ветке, которая публикует событие: там when уже истинен
  assert.equal(errs(`${good}\n  @eventField(Closed, "total", "self.paid + input.amount")`), '');
  assert.match(errs(`@eventField(Paid, "amount", "'x'")`), /ожидался int64, получено string/);
  assert.match(errs(`@eventField(Paid, "amount", "input.amount") @eventField(Paid, "amount", "self.paid")`), /задано дважды/);
  assert.match(errs(`@eventField(Bill, "total", "self.total")`), /Bill не событие/);
  // ошибка указывает на строку декоратора (строка модели с @eventField)
  const line = model(`@eventField(Paid, "amont", "input.amount")`).split('\n').findIndex(l => l.includes('@eventField')) + 5;
  assert.match(errs(`@eventField(Paid, "amont", "input.amount")`), new RegExp(`нет поля «amont» @${line}$`, 'm'));
});

test('@let: локальное значение команды — раскрывается во всех CEL команды; имя, цикл, тип и необязательность — ошибки на декораторе (E2)', () => {
  const model = (lets: string, extra = '') => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", total: 1000, paid: 600 })
@rule("coversRest", "self.paid + input.amount >= self.total", "закрывает остаток")
model Bill { id: string; @status status: S; total: int64; paid: int64; note?: string; }
@event model Paid { billId: string; amount: int64; }
@error model TooMuch {}
@commands(Bill)
interface Bills {
  @by(Actor.Clerk) @from(S.Active)
${lets}
  @guard("accepted <= 500", TooMuch)
  @effect("paid", "self.paid + accepted")
  @emits(Paid)
  @eventField(Paid, "amount", "accepted")
  @branch(#{ when: "accepted == self.total - self.paid", to: S.Active, set: #{ note: "has(memo) ? memo : 'закрыт'" } })
  @branch(#{ to: S.Active })
  Pay(amount: int64, comment?: string): void;${extra}
}`;
  const good = `  @let("accepted", "coversRest ? self.total - self.paid : input.amount", "принятая сумма")
  @let("memo", "input.comment", "комментарий")`;
  const scen = SCEN(` - id: l/rest
   section: s
   title: остаток
   given: {Bill: {id: b-1, status: Active}}
   when: {Pay: {amount: 500, comment: "сдача"}, by: Clerk}
   then:
     Bill: {paid: 1000, note: "сдача"}
     events: [{Paid: {amount: 400}}]
 - id: l/part
   section: s
   title: часть
   given: {Bill: {id: b-1, status: Active}}
   when: {Pay: {amount: 100}, by: Clerk}
   then:
     Bill: {paid: 700}
     events: [{Paid: {amount: 100}}]
 - id: l/much
   section: s
   title: больше 500 принять нельзя
   given: {Bill: {id: b-1, status: Active, total: 5000}}
   when: {Pay: {amount: 600}, by: Clerk}
   then: {error: TooMuch}
`);
  const dir = project(model(good), scen);
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  const ir = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8'));
  const pay = ir.aggregates.Bill.commands.Pay;
  // в IR — выражение значения (с раскрытым @rule) и раскрытые места использования
  assert.deepEqual(pay.lets, { accepted: { expr: '(self.paid + input.amount >= self.total) ? self.total - self.paid : input.amount', label: 'принятая сумма',
    src: 'coversRest ? self.total - self.paid : input.amount' },
    memo: { expr: 'input.comment', label: 'комментарий' } });
  assert.equal(pay.guards[0].expr, '((self.paid + input.amount >= self.total) ? self.total - self.paid : input.amount) <= 500');
  assert.equal(pay.branches[0].set.note, "has(input.comment) ? input.comment : 'закрыт'");
  // как написано — у команды (не у агрегата: тот же раскрытый текст в другом месте — не это значение)
  assert.equal(pay.letSrc[pay.branches[1].set.paid], 'self.paid + accepted');
  assert.equal(ir.labels['Bill.Pay.accepted'], undefined);
  assert.ok(specscript(dir, 'render').ok);
  // E4: «Расчёт» — один раз, как написано; в местах использования — название со ссылкой (Markdown), названием (explain)
  const md = readFileSync(join(dir, 'out/model.md'), 'utf8');
  assert.match(md, /\*\*Расчёт\*\* \(по состоянию до команды\)\*\*:\*\*\n {3}- <a id="let-bill-pay-accepted"><\/a>принятая сумма = если \[закрывает остаток\]\(#rule-bill-coversrest\), то `total` − `paid`, иначе \*amount\*\n/);
  assert.match(md, /`paid` ← `paid` \+ \[принятая сумма\]\(#let-bill-pay-accepted\)/);
  assert.match(md, /1\. \[принятая сумма\]\(#let-bill-pay-accepted\) ≤ 500 — иначе/);
  const ex = jsonCLI(dir, 'explain', 'Bill.Pay').result;
  const lineAt = (needle: string) => readFileSync(join(dir, 'tsp/main.tsp'), 'utf8').split('\n').findIndex(l => l.includes(needle)) + 1;
  assert.deepEqual(ex.lets.map((l: any) => [l.name, l.label, l.written, l.location.line]),
    [['accepted', 'принятая сумма', 'coversRest ? self.total - self.paid : input.amount', lineAt('@let("accepted"')],
     ['memo', 'комментарий', 'input.comment', lineAt('@let("memo"')]]);
  const text = specscript(dir, 'explain', 'Bill.Pay').out;
  assert.match(text, /Расчёт \(по состоянию до команды\):\n {2}принятая сумма \(accepted\) = если `paid` \+ \*amount\* ≥ `total`, то `total` − `paid`, иначе \*amount\* {2}tsp\/main\.tsp:\d+:3\n/);
  assert.match(text, /1\. принятая сумма ≤ 500 → TooMuch/);
  // Go — из тех же раскрытых выражений: сценарии проходят и там
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  goTest(dir);
  const lineOf = (text: string, needle: string) => text.split('\n').findIndex(l => l.includes(needle)) + 5;
  const errs = (lets: string, extra = '') => jsonCLI(project(model(lets, extra), SCEN('')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => `${d.message} @${d.location?.line}`).join('\n');
  const one = (lets: string, re: RegExp, needle: string) => {
    const e = errs(lets);
    assert.match(e, re, e);
    assert.match(e, new RegExp(`@${lineOf(model(lets), needle)}$`, 'm'), e);
  };
  const memo = '\n  @let("memo", "input.comment", "комментарий")';
  // имя: параметр, поле, правило, зарезервированное
  one('  @let("amount", "input.amount", "x")\n  @let("accepted", "amount", "y")' + memo, /@let «amount» — имя занято: параметр/, '"amount", "input.amount"');
  one('  @let("paid", "1", "x")\n  @let("accepted", "paid", "y")' + memo, /@let «paid» — имя занято: поле/, '"paid", "1"');
  one('  @let("coversRest", "true", "x")\n  @let("accepted", "1", "y")' + memo, /@let «coversRest» — имя занято: @rule/, '"coversRest", "true"');
  // цикл — с путём
  one('  @let("accepted", "other + 1", "x")\n  @let("other", "accepted", "y")' + memo, /@let «accepted» ссылается на себя \(accepted → other → accepted\)/, '"accepted", "other + 1"');
  // повтор
  const dup = '  @let("accepted", "1", "x")\n  @let("accepted", "2", "y")' + memo;
  assert.match(errs(dup), new RegExp(`задано дважды @${lineOf(model(dup), '"accepted", "2"')}$`, 'm'));
  // ошибка в выражении — на своём декораторе
  one('  @let("accepted", "input.amountt", "x")' + memo, /@let «accepted» — .*amountt/, 'input.amountt');
  // необязательное — только поле целиком
  one('  @let("accepted", "1", "x")\n  @let("memo", "input.amount > 0 ? input.comment : input.comment", "y")', /@let «memo» — необязательное значение/, '"memo"');
  // необязательное без has() в месте использования — ошибка, как у поля
  const bare = jsonCLI(project(model(good).replace('"accepted <= 500"', '"accepted <= 500 && size(memo) < 100"'), SCEN('')), 'ir').diagnostics.map((d: any) => d.message).join('\n');
  assert.match(bare, /size\(memo\).*size\(\) от optional<string>/, bare);
  // @rule со значением (не bool) только в командах — замечание: это вычисление, его записывают @let
  const numeric = model(good).replace('@rule("coversRest"', '@rule("rest", "self.total - self.paid", "остаток")\n@rule("coversRest"')
    .replace('"self.paid + accepted"', '"self.paid + accepted + rest - rest"');
  const remarks = jsonCLI(project(numeric, scen), 'check').diagnostics.map((d: any) => d.message).join('\n');
  assert.match(remarks, /Bill: @rule «rest» — значение \(int\), а не условие: вычисление в команде записывают @let/);
  assert.doesNotMatch(remarks, /«coversRest» — значение/);
});

test('замечание о @rule со значением — только у правила одной команды: не у двух команд, правила-условия и представления (#5)', () => {
  const model = (commands: string, rules = '', filter = 'true') => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "bill-1", total: 100, paid: 0 })
@rule("rest", "self.total - self.paid", "остаток")${rules}
model Bill { id: string; @status status: S; total: int32; paid: int32; }
@commands(Bill)
interface Bills {\n${commands}\n}
@views(Bill)
interface BillViews { @by(Actor.Clerk) @filter("${filter}") @orderBy("id") Due(): Bill[]; }
`;
  const cmd = (name: string, expr = 'self.paid + rest') => `  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("paid", "${expr}") ${name}(): void;`;
  const remarks = (m: string) => {
    const r = jsonCLI(project(m, SCEN(' - {id: due, section: s, title: due, given: {Bill: {status: Active}}, query: {Due: {}, by: Clerk}, then: {ids: [bill-1]}}\n')), 'check');
    assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d: any) => d.severity === 'error')));
    return r.diagnostics.map((d: any) => d.message).filter((x: string) => /записывают @let/.test(x));
  };
  assert.equal(remarks(model(cmd('Pay'))).length, 1);
  assert.equal(remarks(model(`  @let("sum", "rest", "сумма")\n${cmd('Pay', 'self.paid + sum + rest')}`)).length, 1, '@let той же команды — та же команда');
  assert.deepEqual(remarks(model(cmd('Pay') + '\n' + cmd('PayAll'))), []);
  const small = '\n@rule("small", "rest < 1000", "остаток мал")';
  assert.deepEqual(remarks(model(cmd('Pay'), small, 'small')), [], 'представление читает правило, которое читает значение');
  assert.deepEqual(remarks(model(cmd('Pay'), '', 'rest < 1000')), []);
});

test('errors.builtinLabels: подпись встроенной ошибки — в книге, api.md, Go и TypeScript; без раздела — как раньше; неверный раздел — ошибка (#6)', () => {
  const dir = project(COMMON + `
@error @label("Роль закрыта") model GradeClosed {}
@aggregate @initial(S.Active) @terminal() @idKey("number", #{ column: "grade_no" })
@sample(#{ id: "1", open: true })
@readBy(Actor.Clerk) @readGuard("self.open")
model Grade { id: string; @status status: S; open: boolean; }
@commands(Grade)
interface Grades {
  @by(Actor.Clerk) @factory(#{ id: "input.no" }) @branch(#{ to: S.Active, set: #{ open: "true" } }) Grant(no: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("self.open", GradeClosed) @effect("open", "false") Close(): void;
}
`, SCEN(` - {id: twice, section: s, title: Повторная выдача, given: {Grade: {id: "1", status: Active, open: true}}, when: {Grant: {no: "1"}, by: Clerk}, then: {error: AlreadyExists}}
 - {id: closed, section: s, title: Чужая роль, given: {Grade: {id: "1", status: Active, open: false}}, read: {Grade: "1", by: Clerk}, then: {error: NotFound}}
`));
  const files = ['out/scenarios.md', 'out/api.md', 'out/model.md', 'out/html/scenarios.html', 'go/domain/core/zz_labels.go', 'web/api/zz_labels.ts'];
  const build = (errors: string) => {
    writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi: { kind: http, ts: { dir: web/api } }\nrender: { html: true }\n' + errors);
    const ck = jsonCLI(dir, 'check');
    assert.ok(ck.ok, JSON.stringify(ck.diagnostics));
    for (const c of ['gen', 'render']) { const r = specscript(dir, c); assert.ok(r.ok, r.out); }
    return Object.fromEntries(files.map(f => [f, readFileSync(join(dir, f), 'utf8')]));
  };
  const plain = build('');
  assert.match(plain['out/scenarios.md'], /отказ «AlreadyExists»/);
  assert.doesNotMatch(plain['out/api.md'], /builtin-errors/);
  const named = build('errors: { builtinLabels: { AlreadyExists: Роль уже выдана, NotFound: Роль не видна } }\n');
  for (const [code, text] of [['AlreadyExists', 'Роль уже выдана'], ['NotFound', 'Роль не видна']]) {
    assert.match(named['out/scenarios.md'], new RegExp(`— отказ «${text}»`), code);          // оглавление
    assert.doesNotMatch(named['out/scenarios.md'], new RegExp(`отказ «${code}»`), code);
    assert.match(named['out/scenarios.md'], new RegExp(`Причина отказа:\\*\\* ${text} \\(\`${code}\`\\)`), code);
    assert.match(named['out/html/scenarios.html'], new RegExp(text), code);
    assert.match(named['out/model.md'], new RegExp(`\\(${text}\\)`), code);
    assert.match(named['out/api.md'], new RegExp(`\\| ${text} \\| \`${code}\` \\|`), code);
    assert.match(named['go/domain/core/zz_labels.go'], new RegExp(`"${code}":\\s+"${text}"`), code);
    assert.match(named['web/api/zz_labels.ts'], new RegExp(`"${code}": "${text}"`), code);
  }
  assert.match(named['web/api/zz_labels.ts'], /"GradeClosed": "Роль закрыта"/);
  // раздел убран — вывод прежний
  assert.deepEqual(build(''), plain);
  for (const [errors, re] of [['errors: { builtinLabels: { GradeClosed: Нет } }\n', /builtinLabels\.GradeClosed — нет такой встроенной ошибки/], ['errors: { labels: {} }\n', /errors\.labels — нет такой настройки/],
    ['errors: { builtinLabels: { NotFound: "" } }\n', /NotFound — нужен непустой текст/]] as [string, RegExp][]) {
    writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\n' + errors);
    const r = jsonCLI(dir, 'check');
    assert.ok(!r.ok);
    assert.match(r.diagnostics.map((d: any) => d.message).join('\n'), re);
  }
});

test('читаемый вид: у стандартных полей справочника — описания инструментов на языке проекта; в IR и схему они не попадают (#5)', () => {
  const dir = project(COMMON + `
/** Валюта счёта. */
@dictionary("dict_currency", Actor.Clerk)
model Currency { @label("символ") sign?: string; }
`, SCEN(' - {id: list, section: s, title: list, given: {Currency: {id: RUB, status: Active}}, query: {CurrencyList: {}, by: Clerk}, then: {ids: [RUB]}}\n'));
  const text = (lang: string) => {
    writeFileSync(join(dir, 'profile.yaml'), `project: { name: t, module: specdev/t, model: tsp/main.tsp, lang: ${lang} }\nstorage: { kind: postgres, comments: true }\napi: { kind: http }\n`);
    assert.ok(specscript(dir, 'check').ok);
    const r = specscript(dir, 'render');
    assert.ok(r.ok, r.out);
    assert.doesNotMatch(r.out, /без описания[^)]*Currency/, r.out);
    return readFileSync(join(dir, 'out/model.md'), 'utf8');
  };
  const ru = text('ru'), en = text('en');
  for (const f of ['id', 'title', 'sortOrder', 'description', 'validFrom', 'validTo']) {
    assert.match(ru, new RegExp(`\\| \`${f}\` \\|[^|]*\\| [А-Я][^|]+ \\|`), f);
    assert.match(en, new RegExp(`\\| \`${f}\` \\|[^|]*\\| [A-Z][^|]+ \\|`), f);
  }
  assert.match(ru, /Все значения справочника/);
  assert.match(en, /All dictionary values, by order/);
  const ir = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8'));
  assert.equal(ir.docs['Currency.title'], undefined);   // иначе сменился бы COMMENT ON
  // текст проекта важнее встроенного
  assert.equal(readingDocs({ ...ir, docs: { ...ir.docs, 'Currency.title': 'Своё', 'Currency.CurrencyList': 'Валюты' } }, 'en')['Currency.title'], 'Своё');
  assert.equal(readingDocs({ ...ir, docs: { 'Currency.CurrencyList': 'Валюты' } }, 'en')['Currency.CurrencyList'], 'Валюты');
});

test('@let: исполнение — неиспользуемое значение не загружает связь, цепочка и необязательное значение — в симуляторе и Go (E3)', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "sh-1", name: "Центр" })
model Shop { id: string; @status status: S; name: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", total: 1000, paid: 0, shopId: "sh-1" })
model Bill { id: string; @status status: S; total: int64; paid: int64; @ref(Shop, "shop") shopId: string; note?: string; }
@commands(Bill)
interface Bills {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @let("shopName", "shop.name", "название магазина")
  @let("rest", "self.total - self.paid", "остаток")
  @let("taken", "input.amount > rest ? rest : input.amount", "принято")
  @let("memo", "input.comment", "комментарий")
  @effect("paid", "self.paid + taken")
  @effect("note", "has(memo) ? memo + ' / ' + string(taken) : string(taken)")
  Pay(amount: int64, comment?: string): void;

  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @let("shopName", "shop.name", "название магазина")
  @effect("note", "shopName")
  Tag(): void;
}`;
  const scen = SCEN(` - id: e3/no-shop
   section: s
   title: магазина нет в given — неиспользуемое значение его не читает
   given: {Bill: {id: b-1, status: Active, shopId: sh-9}}
   when: {Pay: {amount: 1500, comment: "сдача"}, by: Clerk}
   then:
     Bill: {paid: 1000, note: "сдача / 1000"}
 - id: e3/plain
   section: s
   title: без комментария
   given: {Bill: {id: b-1, status: Active, paid: 400, shopId: sh-9}}
   when: {Pay: {amount: 100}, by: Clerk}
   then:
     Bill: {paid: 500, note: "100"}
 - id: e3/tag
   section: s
   title: используемое значение читает связь
   given: {Shop: {id: sh-1, status: Active}, Bill: {id: b-1, status: Active}}
   when: {Tag: {}, by: Clerk}
   then:
     Bill: {note: "Центр"}
`);
  const dir = project(model, scen);
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  const ir = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8'));
  // неиспользуемое значение — не чтение команды: связь не загружается
  assert.equal(JSON.stringify(ir.aggregates.Bill.commands.Pay.branches).includes('shop'), false);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const payGo = readFileSync(join(dir, 'go/domain/bill/zz_commands.go'), 'utf8').split('func (s *BillService) Pay(')[1]?.split('\nfunc ')[0];
  assert.ok(payGo, 'нет Pay в zz_commands.go');
  assert.doesNotMatch(payGo, /Shop/);
  // значение из значений — в IR раскрыто
  assert.equal(ir.aggregates.Bill.commands.Pay.lets.taken.expr, 'input.amount > (self.total - self.paid) ? (self.total - self.paid) : input.amount');
  goTest(dir);
});

test('@ref: запись читается при первом обращении — невыбранная ветка и непройденный операнд её не читают; симулятор и Go (10)', () => {
  const model = COMMON + `
@error model Early {}
@error model Bad {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", name: "A", hits: 0 })
model Team { id: string; @status status: S; name: string; hits: int64; }
@commands(Team)
interface Teams { @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", title: "" })
model Note { id: string; @status status: S; title: string; }
@event model Edited { noteId: string; label: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @let("caption", "selected.name", "название")
  @branch(#{ when: "input.pick", set: #{ title: "caption" } })
  @branch(#{ set: #{ title: "'no'" } })
  Edit(@ref(Team, "selected") selectedId: string, pick: boolean): void;

  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @effect("title", "(input.pick ? selected.name : 'no') + (input.pick && selected.name == 'A' ? '+' : '-') + (!input.pick || selected.name == 'A' ? '!' : '?')")
  Direct(@ref(Team, "selected") selectedId: string, pick: boolean): void;

  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @guard("input.k > 0", Early)
  @guard("selected.name != ''", Bad)
  @effect("title", "'ok'")
  Guarded(@ref(Team, "selected") selectedId: string, k: int64): void;

  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @effect("title", "has(input.selectedId) && input.pick ? selected.name : 'no'")
  Optional(@ref(Team, "selected") selectedId?: string, pick: boolean): void;

  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @effect("title", "input.pick ? string(size(teams)) : 'no'")
  Many(@refs(Team, "teams") teamIds: string[], pick: boolean): void;

  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @effect("title", "input.s in ['b', selected.name] ? 'in' : 'out'")
  Among(@ref(Team, "selected") selectedId: string, s: string): void;

  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ when: "input.pick", set: #{ title: "selected.name" }, emits: #["Edited"], invokes: #[#{ command: "selected.Hit" }] })
  @branch(#{ set: #{ title: "'no'" } })
  @eventField(Edited, "label", "selected.name")
  Call(@ref(Team, "selected") selectedId: string, pick: boolean): void;

  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ when: "input.pick", invokesEach: #{ command: "teams.Hit" } })
  @branch(#{ set: #{ title: "'no'" } })
  CallEach(@refs(Team, "teams") teamIds: string[], pick: boolean): void;

  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ when: "input.pick", creates: #[#{ aggregate: "Note", status: S.Active, id: "'n-2'", set: #{ title: "selected.name" } }] })
  @branch(#{ set: #{ title: "'no'" } })
  Spawn(@ref(Team, "selected") selectedId: string, pick: boolean): void;

  @by(Actor.Clerk) @factory(#{ id: "'n-9'" })
  @branch(#{ when: "input.pick", set: #{ title: "selected.name" } })
  @branch(#{ set: #{ title: "'no'" } })
  Open(@ref(Team, "selected") selectedId: string, pick: boolean): void;
}`;
  const note = '{Note: {id: n-1, status: Active}}', both = '{Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active}}';
  const sc = (id: string, given: string, when: string, then: string) =>
    ` - id: ${id}\n   section: s\n   title: ${id}\n   given: ${given}\n   when: {${when}, by: Clerk}\n   then: ${then}\n`;
  const nf = '{error: NotFound}';
  const scen = SCEN(
    // строка 1–2: @let в ветке и прямое выражение (?:, &&, ||): невыбранное вычисление запись не читает
    sc('edit/false-missing', note, 'Edit: {selectedId: t-9, pick: false}', '{Note: {title: "no"}}') +
    sc('edit/true-missing', note, 'Edit: {selectedId: t-9, pick: true}', nf) +
    sc('edit/true-present', both, 'Edit: {selectedId: t-1, pick: true}', '{Note: {title: A}}') +
    sc('direct/false-missing', note, 'Direct: {selectedId: t-9, pick: false}', '{Note: {title: "no-!"}}') +
    sc('direct/true-missing', note, 'Direct: {selectedId: t-9, pick: true}', nf) +
    sc('direct/true-present', both, 'Direct: {selectedId: t-1, pick: true}', '{Note: {title: "A+!"}}') +
    // строка 4: ранняя проверка отказывает до чтения; проверка, читающая запись, — NotFound в своём месте
    sc('guard/early', note, 'Guarded: {selectedId: t-9, k: 0}', '{error: Early}') +
    sc('guard/reads', note, 'Guarded: {selectedId: t-9, k: 1}', nf) +
    sc('guard/ok', both, 'Guarded: {selectedId: t-1, k: 1}', '{Note: {title: ok}}') +
    // строка 6: has, необязательный id, @refs
    sc('optional/absent', note, 'Optional: {pick: true}', '{Note: {title: "no"}}') +
    sc('optional/false-missing', note, 'Optional: {selectedId: t-9, pick: false}', '{Note: {title: "no"}}') +
    sc('optional/true-missing', note, 'Optional: {selectedId: t-9, pick: true}', nf) +
    sc('many/false-missing', note, 'Many: {teamIds: [t-1, t-9], pick: false}', '{Note: {title: "no"}}') +
    sc('many/true-missing', both, 'Many: {teamIds: [t-1, t-9], pick: true}', nf) +
    sc('many/true-present', both, 'Many: {teamIds: [t-1], pick: true}', '{Note: {title: "1"}}') +
    // x in [..]: элементы списка вычисляются все (как в CEL) — раннее совпадение не пропускает чтение
    sc('in/missing', note, 'Among: {selectedId: t-9, s: b}', nf) +
    sc('in/present', both, 'Among: {selectedId: t-1, s: A}', '{Note: {title: in}}') +
    // строка 5: одна связь в set, @eventField и invokes — одно чтение; невыбранная ветка — без чтения
    sc('call/false-missing', note, 'Call: {selectedId: t-9, pick: false}', '{Note: {title: "no"}}') +
    sc('call/true-missing', note, 'Call: {selectedId: t-9, pick: true}', nf) +
    sc('call/true-present', both, 'Call: {selectedId: t-1, pick: true}', '{Note: {title: A}, Team: {hits: 1}, events: [{Edited: {label: A}}]}') +
    // 10d: invokesEach, creates, фабрика
    sc('each/false-missing', note, 'CallEach: {teamIds: [t-9], pick: false}', '{Note: {title: "no"}}') +
    sc('each/true-missing', note, 'CallEach: {teamIds: [t-9], pick: true}', nf) +
    sc('spawn/false-missing', note, 'Spawn: {selectedId: t-9, pick: false}', '{Note: {title: "no"}}') +
    sc('spawn/true-present', both, 'Spawn: {selectedId: t-1, pick: true}', '{created: {Note: {id: n-2, title: A}}}') +
    sc('open/false-missing', '{}', 'Open: {selectedId: t-9, pick: false}', '{created: {Note: {id: n-9, title: "no"}}}') +
    sc('open/true-missing', '{}', 'Open: {selectedId: t-9, pick: true}', nf) +
    // права проверяются раньше любого чтения
    ` - id: actor/first\n   section: s\n   title: actor/first\n   given: ${note}\n   when: {Edit: {selectedId: t-9, pick: true}, by: System}\n   then: {error: ActorNotAllowed}\n`);
  const dir = project(model, scen);
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  // одна функция-загрузчик на связь: запись читается один раз (запоминается), с блокировкой — только у вызываемой
  const go = readFileSync(join(dir, 'go/domain/note/zz_commands.go'), 'utf8');
  const body = (fn: string) => go.split(`func (s *NoteService) ${fn}(ctx context.Context, st Store`)[1].split('\nfunc ')[0];
  assert.equal(body('call').match(/st\.Teams\(\)\.(Get|Peek)\(/g)?.join(), 'st.Teams().Get(');
  assert.equal(body('edit').match(/st\.Teams\(\)\.(Get|Peek)\(/g)?.join(), 'st.Teams().Peek(');
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '6', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
  assert.equal(p.result.scenarios, 27);
  assert.deepEqual(p.result.skipped, []);
});

test('then: структура в списке сравнивается по значению — порядок ключей не важен; расхождение — по пути (19a)', () => {
  const model = COMMON + `
model Pay { amount: int64; method: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", pays: #[] })
model Note { id: string; @status status: S; pays: Pay[]; }
@event model Paid { noteId: string; last: Pay; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @emits(Paid)
  @effect("pays", "self.pays + [{'amount': input.amount, 'method': 'cash'}]")
  @eventField(Paid, "last", "{'amount': input.amount, 'method': 'cash'}")
  Add(amount: int64): void;
}`;
  const sc = (then: string) => SCEN(` - id: p/add\n   section: s\n   title: p/add\n   given: {Note: {id: n-1, status: Active, pays: [{method: card, amount: 5}]}}\n   when: {Add: {amount: 7}, by: Clerk}\n   then: ${then}\n`);
  const errs = (then: string) => jsonCLI(project(model, sc(then)), 'check').diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.message);
  assert.deepEqual(errs('{Note: {pays: [{method: card, amount: 5}, {method: cash, amount: 7}]}, events: [{Paid: {last: {method: cash, amount: 7}}}]}'), []);
  assert.deepEqual(errs('{Note: {pays: [{method: card, amount: 5}, {method: cash, amount: 8}]}, events: [Paid]}'),
    ['then: Note.pays = [{"method":"card","amount":5},{"method":"cash","amount":8}], модель даёт [{"method":"card","amount":5},{"amount":7,"method":"cash"}] ([1].amount: 8, модель даёт 7)']);
  assert.deepEqual(errs('{Note: {pays: [{method: card, amount: 5}, {method: cash, amount: 7}]}, events: [{Paid: {last: {method: card, amount: 7}}}]}'),
    ['then: Paid.last = {"method":"card","amount":7}, модель даёт {"amount":7,"method":"cash"} (method: "card", модель даёт "cash")']);
});

test('имя команды или представления, занятое методом сервиса в Go, — ошибка модели (20a); только если метод есть (R05)', () => {
  const model = (cmd: string, view = 'Notes', opts: { page?: boolean; notify?: boolean; rule?: boolean; now?: boolean } = {}) => COMMON + `
${opts.rule ? '@externalRule\nop okRule(t: string): boolean;\n@error model Bad {}\n' : ''}${opts.notify ? '@notify(#{ to: "event.noteId", text: "\'x\'" })\n' : ''}@event model Edited { noteId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", title: "" })
model Note { id: string; @status status: S; title: string; }
@commands(Note)
interface Commands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @emits(Edited) ${opts.rule ? '@guard("okRule(self.title)", Bad) ' : ''}@effect("title", "${opts.now ? 'string(now)' : "'x'"}") ${cmd}(): void;
}
@views(Note)
interface Views { @by(Actor.Clerk) @orderBy("id") ${opts.page ? '@page(10) ' : ''}${view}(): Note[]; }`;
  const errs = (dir: string) => jsonCLI(dir, 'ir').diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.message);
  const run = (cmd: string, view?: string, opts: Parameters<typeof model>[2] = {}, profile = '') => {
    const dir = project(model(cmd, view, opts), SCEN('  []'));
    if (profile) writeFileSync(join(dir, 'profile.yaml'), `project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\n${profile}`);
    return dir;
  };
  // всегда занятые: поля Base, In, Now, Get/Read агрегата
  assert.deepEqual(errs(run('In')), ['Note.In: команда — имя занято в Go (поле или метод сервиса): назовите иначе']);
  assert.deepEqual(errs(run('GetNote')), ['Note.GetNote: команда — имя занято в Go (поле или метод сервиса): назовите иначе']);
  assert.deepEqual(errs(run('Edit', 'Now')), ['Note.Now: представление — имя занято в Go (поле или метод сервиса): назовите иначе']);
  assert.deepEqual(errs(run('Edit')), []);
  // условные: метода нет — имя свободно (и Go собирается), есть — ошибка у команды или представления с местом в модели
  const cases: [string, string | undefined, Parameters<typeof model>[2], string, string][] = [
    ['NotesAll', undefined, { page: true }, '', 'Note.NotesAll: команда — имя занято в Go (метод представления Notes): назовите иначе'],
    ['Notify', undefined, { notify: true }, 'api: { kind: http }\n', 'Note.Notify: команда — имя занято в Go (поле или метод сервиса): назовите иначе'],
    ['JournalOf', undefined, {}, 'api: { kind: http }\njournal: true\n', 'Note.JournalOf: команда — имя занято в Go (поле или метод сервиса): назовите иначе'],
    ['AllowedNote', undefined, {}, 'api: { kind: http, allowed: true }\n', 'Note.AllowedNote: команда — имя занято в Go (поле или метод сервиса): назовите иначе'],
    ['SetRules', undefined, { rule: true }, '', 'Note.SetRules: команда — имя занято в Go (поле или метод сервиса): назовите иначе'],
    ['NowMoment', undefined, { now: true }, '', 'Note.NowMoment: команда — имя занято в Go (поле или метод сервиса): назовите иначе'],
  ];
  for (const [cmd, view, opts, profile, message] of cases) {
    const free = run(cmd, view, {}, profile ? 'api: { kind: http }\n' : '');
    assert.deepEqual(errs(free), [], `${cmd}: метода нет — имя свободно`);
    if (HAS_GO && cmd !== 'NotesAll') {   // сборка — по одной на группу: без метода прежнее имя собирается
      assert.ok(specscript(free, 'gen').ok, `${cmd}: gen`);
      goTest(free);
    }
    const taken = jsonCLI(run(cmd, view, opts, profile), 'ir').diagnostics.filter((d: any) => d.severity === 'error');
    assert.deepEqual(taken.map((d: any) => d.message), [message]);
    assert.match(taken[0].location?.file ?? '', /tsp\/main\.tsp$/, `${cmd}: место — у команды`);
  }
});

test('одна ошибка модели об одном месте — одно сообщение, не по разу на ветку (18b)', () => {
  const dir = project(COMMON + `
@unit("RUB") scalar Money extends int64;
@unit("kg") scalar Kg extends int64;
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", total: 0, weight: 0 })
model Note { id: string; @status status: S; total: Money; weight: Kg; }
@event model Moved { noteId: string; amount: Money; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ when: "input.big", emits: #["Moved"] })
  @branch(#{ emits: #["Moved"] })
  @eventField(Moved, "amount", "self.weight")
  Move(big: boolean): void;
}`, SCEN('  []'));
  const errs = jsonCLI(dir, 'ir').diagnostics.filter((d: any) => d.severity === 'error');
  assert.equal(errs.length, 1, JSON.stringify(errs.map((d: any) => d.message)));
  assert.match(errs[0].message, /Moved/);
});

test('две связи на одну запись: связь, которую читают аргументы после вызова, читается до первого вызова (21)', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: -1 })
model Team { id: string; @status status: S; hits: int64; seen: int64; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") Put(v: int64): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1" })
model Note { id: string; @status status: S; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[
    #{ command: "source.Hit" },
    #{ command: "source.Put", when: "input.put", args: #{ v: "target.hits" } }
  ] })
  Pair(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string, put: boolean): void;
}`;
  const sc = (id: string, given: string, when: string, then: string) =>
    ` - id: ${id}\n   section: s\n   title: ${id}\n   given: ${given}\n   when: {${when}, by: Clerk}\n   then: ${then}\n`;
  const dir = project(model, SCEN(
    // target — та же запись, что меняет source.Hit: аргумент видит её до команды (hits 0), а не после вызова
    sc('pair/same', '{Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active}}', 'Pair: {sourceId: t-1, targetId: t-1, put: true}', '{Team: {hits: 1, seen: 0}}') +
    // такая связь читается до первого вызова, даже если поздний вызов не выполняется
    sc('pair/missing', '{Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active}}', 'Pair: {sourceId: t-1, targetId: t-9, put: false}', '{error: NotFound}')));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '6', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
  assert.equal(p.result.scenarios, 2);
});

test('первый отказ при ленивом чтении: поля события, when вызовов и creates — до первого вызова, как в Go (R03)', () => {
  const model = COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: -1 })
model Team { id: string; @status status: S; hits: int64; seen: int64; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @guard("self.hits < 0", Invalid) @effect("hits", "self.hits") Reject(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") Put(v: int64): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "q-1", level: 3 })
model Squad { id: string; @status status: S; level: int64; }
@event model Edited { noteId: string; amount: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", v: 0 })
model Note { id: string; @status status: S; v: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "m-1", noteId: "n-1", w: 0 })
model Memo { id: string; @status status: S; noteId: string; w: int64; }
@commands(Memo)
interface Memos {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("w", "1") Touch(): void;
  @by(Actor.Clerk) @factory(#{ id: "'m-' + input.tag" })
  @branch(#{ set: #{ noteId: "'n-1'" }, invokes: #[ #{ command: "source.Reject" }, #{ command: "source.Hit", when: "target.hits > 0" } ], creates: #[#{ aggregate: "Note", status: S.Active, id: "'n-' + input.tag", set: #{ v: "target.hits" } }] })
  Make(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string, tag: string): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @emits(Edited) @eventField(Edited, "amount", "target.hits")
  @branch(#{ invokes: #[ #{ command: "source.Reject" } ] })
  Ev(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "source.Reject" }, #{ command: "source.Hit", when: "target.hits > 0" } ] })
  Wh(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "source.Reject" }, #{ command: "source.Put", args: #{ v: "squad.level" } } ] })
  Arg(@ref(Team, "source") sourceId: string, @ref(Squad, "squad") squadId: string): void;
  @by(Actor.Clerk) @from(S.Active) @effect("v", "target.hits")
  @branch(#{ invokes: #[ #{ command: "source.Reject" } ] })
  Eff(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string): void;
  @by(Actor.Clerk) @from(S.Active) @emits(Edited) @eventField(Edited, "amount", "target.hits")
  @branch(#{ invokes: #[ #{ command: "source.Hit" } ], creates: #[#{ aggregate: "Memo", status: S.Active, id: "'m-' + input.tag", set: #{ noteId: "self.id", w: "target.hits" } }] })
  Pass(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string, tag: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "source.Reject" } ], creates: #[#{ aggregate: "Memo", status: S.Active, id: "'m-' + input.tag", set: #{ noteId: "self.id", w: "target.hits" } }] })
  Cr(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string, tag: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "source.Reject" } ], creates: #[#{ aggregate: "Memo", status: S.Active, id: "'m-' + input.tag", when: "target.hits == 0", set: #{ noteId: "self.id" } }] })
  Crw(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string, tag: string): void;
}
`;
  const dir = project(model, SCEN(
    // поле события читает отсутствующую запись — NotFound до вызова
    ' - id: ev/miss\n   section: s\n   title: ev/miss\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Ev: {sourceId: t-1, targetId: t-9}, by: Clerk}\n   then: {error: NotFound}\n' +
    ' - id: ev/ok\n   section: s\n   title: ev/ok\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Ev: {sourceId: t-1, targetId: t-1}, by: Clerk}\n   then: {error: Invalid}\n' +
    // when второго вызова — до вызовов
    ' - id: wh/miss\n   section: s\n   title: wh/miss\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Wh: {sourceId: t-1, targetId: t-9}, by: Clerk}\n   then: {error: NotFound}\n' +
    ' - id: wh/ok\n   section: s\n   title: wh/ok\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Wh: {sourceId: t-1, targetId: t-1}, by: Clerk}\n   then: {error: Invalid}\n' +
    // аргумент второго вызова, запись другого вида, снимок не нужен — ошибка первого вызова
    ' - id: arg/miss\n   section: s\n   title: arg/miss\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Arg: {sourceId: t-1, squadId: q-9}, by: Clerk}\n   then: {error: Invalid}\n' +
    ' - id: arg/ok\n   section: s\n   title: arg/ok\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Arg: {sourceId: t-1, squadId: q-1}, by: Clerk}\n   then: {error: Invalid}\n' +
    // set — до вызовов
    ' - id: eff/miss\n   section: s\n   title: eff/miss\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Eff: {sourceId: t-1, targetId: t-9}, by: Clerk}\n   then: {error: NotFound}\n' +
    // creates.set — до вызовов
    ' - id: cr/miss\n   section: s\n   title: cr/miss\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Cr: {sourceId: t-1, targetId: t-9, tag: a}, by: Clerk}\n   then: {error: NotFound}\n' +
    ' - id: cr/ok\n   section: s\n   title: cr/ok\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Cr: {sourceId: t-1, targetId: t-1, tag: a}, by: Clerk}\n   then: {error: Invalid}\n' +
    // creates.when — до вызовов
    ' - id: crw/miss\n   section: s\n   title: crw/miss\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Crw: {sourceId: t-1, targetId: t-9, tag: a}, by: Clerk}\n   then: {error: NotFound}\n' +
    ' - id: crw/ok\n   section: s\n   title: crw/ok\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Crw: {sourceId: t-1, targetId: t-1, tag: a}, by: Clerk}\n   then: {error: Invalid}\n' +
    // создаваемый уже есть, вызов отказал — отказ вызова: запись создаваемых — после вызовов
    ' - id: dup/call\n   section: s\n   title: dup/call\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Cr: {sourceId: t-1, targetId: t-1, tag: "1"}, by: Clerk}\n   then: {error: Invalid}\n' +
    // фабрика: creates и снимок (21) — до вызовов
    ' - id: fx/miss\n   section: s\n   title: fx/miss\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Make: {sourceId: t-1, targetId: t-9, tag: b}, by: Clerk}\n   then: {error: NotFound}\n' +
    ' - id: fx/ok\n   section: s\n   title: fx/ok\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Make: {sourceId: t-1, targetId: t-1, tag: b}, by: Clerk}\n   then: {error: Invalid}\n' +
    // вызов прошёл: поле события и creates — по состоянию до команды
    ' - id: pass\n   section: s\n   title: pass\n   given: {Note: {id: n-1, status: Active, v: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: -1}], Squad: {id: q-1, status: Active, level: 3}, Memo: {id: m-1, status: Active, noteId: n-1, w: 0}}\n   when: {Pass: {sourceId: t-1, targetId: t-1, tag: b}, by: Clerk}\n   then: {Team: {id: t-1, hits: 1}, created: {Memo: [{id: m-b, noteId: n-1, w: 0}]}, events: [{Edited: {noteId: n-1, amount: 0}}]}\n'));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '4', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('invokesEach: связь, которую читают выражения следующих итераций и циклов, — до первого вызова; путь через self — тоже (R01)', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: -1 })
model Team { id: string; @status status: S; hits: int64; seen: int64; noteId?: string; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") Put(v: int64): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", teamId: "t-1" })
@hasMany("members", Team, "noteId")
model Note { id: string; @status status: S; @ref(Team, "team") teamId: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "teams.Hit" }, #{ command: "teams.Put", args: #{ v: "target.hits" } } ] })
  Edit(@refs(Team, "teams") teamIds: string[], @ref(Team, "target") targetId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "teams.Put", args: #{ v: "item.id == 't-1' ? 5 : target.seen" } } ] })
  Loop(@refs(Team, "teams") teamIds: string[], @ref(Team, "target") targetId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "teams.Hit" }, #{ command: "teams.Put", args: #{ v: "self.team.hits" } } ] })
  Via(@refs(Team, "teams") teamIds: string[]): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "teams.Hit" }, #{ command: "teams.Put", when: "input.put", args: #{ v: "target.hits" } } ] })
  Cond(@refs(Team, "teams") teamIds: string[], @ref(Team, "target") targetId: string, put: boolean): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "source.Hit" } ], invokesEach: #[ #{ command: "teams.Put", args: #{ v: "target.hits" } } ] })
  After(@ref(Team, "source") sourceId: string, @refs(Team, "teams") teamIds: string[], @ref(Team, "target") targetId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "members.Hit" }, #{ command: "members.Put", args: #{ v: "target.hits" } } ] })
  Members(@ref(Team, "target") targetId: string): void;
}`;
  const given = '{Note: {id: n-1, status: Active, teamId: t-1}, Team: [{id: t-1, status: Active, hits: 0, seen: -1, noteId: n-1}, {id: t-2, status: Active, hits: 0, seen: -1, noteId: n-1}]}';
  const sc = (id: string, when: string, then: string) =>
    ` - id: ${id}\n   section: s\n   title: ${id}\n   given: ${given}\n   when: {${when}, by: Clerk}\n   then: ${then}\n`;
  const dir = project(model, SCEN(
    // аргумент второго цикла видит target до команды (hits 0), а не после Hit (1)
    sc('r01/edit', 'Edit: {teamIds: [t-1], targetId: t-1}', '{Team: [{id: t-1, hits: 1, seen: 0}, {id: t-2, hits: 0, seen: -1}]}') +
    // один цикл: вторая итерация видит target до первой (seen −1), а не после Put на t-1 (5)
    sc('r01/loop', 'Loop: {teamIds: [t-1, t-2], targetId: t-1}', '{Team: [{id: t-1, seen: 5}, {id: t-2, seen: -1}]}') +
    sc('r01/via', 'Via: {teamIds: [t-1]}', '{Team: {id: t-1, hits: 1, seen: 0}}') +
    sc('r01/other', 'Edit: {teamIds: [t-1], targetId: t-2}', '{Team: [{id: t-1, hits: 1, seen: 0}, {id: t-2, hits: 0, seen: -1}]}') +
    sc('r01/empty', 'Edit: {teamIds: [], targetId: t-1}', '{Team: [{id: t-1, hits: 0, seen: -1}, {id: t-2, hits: 0, seen: -1}]}') +
    sc('r01/skip', 'Cond: {teamIds: [t-1], targetId: t-1, put: false}', '{Team: {id: t-1, hits: 1, seen: -1}}') +
    sc('r01/put', 'Cond: {teamIds: [t-1, t-2], targetId: t-1, put: true}', '{Team: [{id: t-1, hits: 1, seen: 0}, {id: t-2, hits: 1, seen: 0}]}') +
    sc('r01/after', 'After: {sourceId: t-1, teamIds: [t-2], targetId: t-1}', '{Team: [{id: t-1, hits: 1, seen: -1}, {id: t-2, seen: 0}]}') +
    sc('r01/members', 'Members: {targetId: t-2}', '{Team: [{id: t-1, hits: 1, seen: 0}, {id: t-2, hits: 1, seen: 0}]}') +
    // такая связь читается до первого вызова — нет записи: NotFound до вызовов (как pair/missing в 21)
    sc('r01/missing', 'Edit: {teamIds: [t-1], targetId: t-9}', '{error: NotFound}')));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '6', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
  assert.equal(p.result.scenarios, 10);
});

test('вложенный вызов нарушил @ensures, следующий отказал — первым остаётся нарушение, всё откатывается (R02)', () => {
  const model = COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "q-1", hits: 0 })
model Squad { id: string; @status status: S; hits: int64; }
@commands(Squad)
interface Squads {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus
  @ensures("unchanged", "result.hits == self.hits")
  @effect("hits", "self.hits + 1") Tick(): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, squadId: "q-1" })
model Team { id: string; @status status: S; hits: int64; @ref(Squad, "squad") squadId: string; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @branch(#{ invokes: #[#{ command: "squad.Tick" }] }) Relay(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus
  @ensures("unchanged", "result.hits == self.hits")
  @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @guard("self.hits == 0", Invalid) Reject(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 10") Bump(): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1" })
model Note { id: string; @status status: S; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[#{ command: "source.Hit" }, #{ command: "source.Reject" }] })
  Edit(@ref(Team, "source") sourceId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[#{ command: "teams.Hit" }, #{ command: "teams.Reject" }] })
  Each(@refs(Team, "teams") teamIds: string[]): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[#{ command: "source.Bump" }] })
  Fine(@ref(Team, "source") sourceId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[#{ command: "source.Relay" }, #{ command: "source.Reject" }] })
  Deep(@ref(Team, "source") sourceId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[#{ command: "source.Hit" }], creates: #[#{ aggregate: "Note", status: S.Active, id: "'n-1'" }] })
  Make(@ref(Team, "source") sourceId: string): void;
}`;
  const sc = (id: string, when: string, then: string) =>
    ` - id: ${id}\n   section: s\n   title: ${id}\n   given: {Note: {id: n-1, status: Active}, Squad: {id: q-1, status: Active, hits: 0}, Team: {id: t-1, status: Active, hits: 0, squadId: q-1}}\n   when: {${when}, by: Clerk}\n   then: ${then}\n`;
  // сценарии ждут отказ следующего вызова — модель обязана сообщить о нарушенном постусловии раньше него
  const dir = project(model, SCEN(
    sc('r02/edit', 'Edit: {sourceId: t-1}', '{error: Invalid}') +
    sc('r02/each', 'Each: {teamIds: [t-1]}', '{error: Invalid}') +
    // два уровня: Note.Deep → Team.Relay → Squad.Tick нарушает; следующий Team.Reject отказал бы
    sc('r02/deep', 'Deep: {sourceId: t-1}', '{error: Invalid}') +
    // после нарушения создание n-1 дало бы AlreadyExists — до него команда не доходит
    sc('r02/make', 'Make: {sourceId: t-1}', '{error: AlreadyExists}') +
    sc('r02/fine', 'Fine: {sourceId: t-1}', '{Team: {hits: 10}}')));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, false);
  const errs = ck.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  const broke = (id: string, op: string) => assert.ok(ck.diagnostics.some((d: any) => d.scenario === id && d.message === `после команды ${op} нарушено постусловие unchanged`), errs);
  broke('r02/edit', 'Team.Hit'); broke('r02/each', 'Team.Hit'); broke('r02/make', 'Team.Hit'); broke('r02/deep', 'Squad.Tick');
  assert.doesNotMatch(errs, /r02\/fine/, errs);
  // недостигнутая проверка не засчитана: Reject после нарушения не выполнялся — его ячейка без сценария
  assert.ok(ck.diagnostics.some((d: any) => d.code === 'coverage.cell' && d.command === 'Team.Reject'), JSON.stringify(ck.diagnostics));
  if (!HAS_GO) return;
  { const g = specscript(dir, 'gen'); assert.ok(g.ok, g.out); }
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  // parity: симулятор и Go согласны — нарушение, с путём ensures; код 1
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '6', '--seed', '27');
  assert.equal(p.ok, false);
  const pd = JSON.stringify(p.diagnostics);
  for (const id of ['r02/edit', 'r02/each']) assert.match(pd, new RegExp(`${id}[^"]*нарушено постусловие Team\\.Hit:unchanged`), pd);
  assert.doesNotMatch(pd, /расхожд|r02\/fine/, pd);
  // откат в Go напрямую (R02c): записи перечитаны, созданной нет, событий нет; порча состояния обнаруживается
  writeFileSync(join(dir, 'go/tests/r02_rollback_test.go'), `package tests

import (
	"os"
	"strings"
	"testing"

	"specdev/t/domain"
)

func TestR02Rollback(t *testing.T) {
	for _, cmd := range []string{"Edit", "Deep", "Make"} {
		h := newHarness(t)
		squad := domain.SampleSquad(domain.SActive)
		team := domain.SampleTeam(domain.SActive)
		note := domain.SampleNote(domain.SActive)
		h.st.PutSquad(squad)
		h.st.PutTeam(team)
		h.st.PutNote(note)
		clerk := domain.Actor{Role: domain.RoleClerk, ID: "c-1"}
		var err error
		switch cmd {
		case "Edit":
			_, err = h.svc.Edit(h.ctx, clerk, note.ID, domain.EditInput{SourceID: team.ID})
		case "Deep":
			_, err = h.svc.Deep(h.ctx, clerk, note.ID, domain.DeepInput{SourceID: team.ID})
		case "Make":
			_, err = h.svc.Make(h.ctx, clerk, note.ID, domain.MakeInput{SourceID: team.ID})
		}
		if err == nil || !strings.Contains(err.Error(), "unchanged") {
			t.Fatalf("%s: ждали нарушение unchanged, получили %v", cmd, err)
		}
		if os.Getenv("R02_SPOIL") != "" {
			team.Hits = 1
			h.st.PutTeam(team)
		}
		h.expect(h.st.Team(team.ID), \`{"hits":0}\`)
		h.expect(h.st.Squad(squad.ID), \`{"hits":0}\`)
		h.events()
	}
}
`);
  const run = (env: Record<string, string>) => spawnSync('go', ['test', '-p', '1', '-count=1', '-run', 'TestR02Rollback', './tests/'], { cwd: join(dir, 'go'), encoding: 'utf8', env: { ...process.env, ...env } });
  const okRun = run({});
  assert.equal(okRun.status, 0, `${okRun.stdout}${okRun.stderr}`);
  assert.notEqual(run({ R02_SPOIL: '1' }).status, 0);
});

test('@ensures: постусловие — self до команды, result после; check ловит модель, нарушающую своё постусловие; ошибки — на декораторе (F2)', () => {
  const model = (decs: string, effect = 'self.paid + accepted', extra = '') => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "sh-1", name: "Центр" })
model Shop { id: string; @status status: S; name: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", total: 1000, paid: 600, shopId: "sh-1" })
model Bill { id: string; @status status: S; total: int64; paid: int64; @ref(Shop, "shop") shopId: string; payments: int64[]; }
@commands(Bills2)
interface Dummy {}
@commands(Bill)
interface Bills {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @let("accepted", "self.paid + input.amount > self.total ? self.total - self.paid : input.amount", "принятая сумма")
${decs}
  @effect("paid", "${effect}")
  @effect("payments", "self.payments + [accepted]")
  Pay(amount: int64): void;${extra}
}`.replace('@commands(Bills2)\ninterface Dummy {}\n', '');
  const good = `  @ensures("payment-recorded", "result.paid == self.paid + accepted")
  @ensures("one-payment-added", "size(result.payments) == size(self.payments) + 1")`;
  const scen = SCEN(` - id: f/pay
   section: s
   title: оплата
   given: {Bill: {id: b-1, status: Active}}
   when: {Pay: {amount: 500}, by: Clerk}
   then:
     Bill: {paid: 1000, payments: [400]}
`);
  const dir = project(model(good), scen);
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  const ir = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8'));
  assert.deepEqual(ir.aggregates.Bill.commands.Pay.ensures.map((e: any) => e.id), ['payment-recorded', 'one-payment-added']);
  assert.match(ir.aggregates.Bill.commands.Pay.ensures[0].expr, /^result\.paid == self\.paid \+ \(self\.paid \+ input\.amount > self\.total/);
  // Go: копия до команды и проверка после инвариантов
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const payGo = readFileSync(join(dir, 'go/domain/bill/zz_commands.go'), 'utf8');
  assert.match(payGo, /prev := specrt\.Clone\(x\) \/\/ до команды: self в @ensures/);
  assert.match(payGo, /return nil, &specrt\.EnsuresError\{Aggregate: "Bill", Command: "Pay", ID: "payment-recorded"\}/);
  goTest(dir);
  // модель, нарушающая своё постусловие (paid на копейку больше), — ошибка сценария с id условия
  const broken = jsonCLI(project(model(good, 'self.paid + accepted + 1'), scen.replace('paid: 1000', 'paid: 1001')), 'check');
  assert.equal(broken.ok, false);
  assert.match(broken.diagnostics.map((d: any) => d.message).join('\n'), /после команды Bill\.Pay нарушено постусловие payment-recorded/);
  assert.doesNotMatch(broken.diagnostics.map((d: any) => d.message).join('\n'), /one-payment-added/);
  const lineOf = (text: string, needle: string) => text.split('\n').findIndex(l => l.includes(needle)) + 5;
  const errs = (decs: string, extra = '') => jsonCLI(project(model(decs, undefined, extra), SCEN('')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => `${d.message} @${d.location?.line}`).join('\n');
  const one = (decs: string, re: RegExp, needle: string) => {
    const e = errs(decs);
    assert.match(e, re, e);
    assert.match(e, new RegExp(`@${lineOf(model(decs), needle)}$`, 'm'), e);
  };
  // result — только в постусловии
  one('  @guard("result.paid > 0", HasUsers)', /result — запись после команды: только в @ensures/, 'result.paid > 0');
  // связей нет
  one('  @ensures("shop-named", "shop.name != \'\'")', /@ensures «shop-named» — «shop» — связь/, 'shop-named');
  // не bool
  one('  @ensures("num", "result.paid")', /ожидался bool/, '"num"');
  // повтор id — на втором
  const dup = '  @ensures("x", "true")\n  @ensures("x", "result.paid > 0")';
  assert.match(errs(dup), new RegExp(`задано дважды @${lineOf(model(dup), 'result.paid > 0')}$`, 'm'));
  // фабрика: self нет
  const factory = `
  @by(Actor.Clerk) @factory(#{})
  @ensures("from-input", "result.total == input.total && self.paid == 0")
  @branch(#{ to: S.Active, set: #{ total: "input.total", paid: "0", shopId: "'sh-1'", payments: "[]" } })
  Create(total: int64): void;`;
  assert.match(errs('', factory), /@ensures «from-input» — в фабрике self нет/);
});


test('parity сравнивает только Go полной генерации этой модели: после ir и check — parity.snapshot, после gen — само поведение (02a)', () => {
  const model = (cond: string) => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", total: 0 })
model Note { id: string; @status status: S; total: int64; }
@commands(Note)
interface Notes {
  /** Пополнение */
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @effect("total", "self.total + input.amount")
  @ensures("positive", "${cond}")
  Add(amount: int64): void;
}`;
  const dir = project(model('result.total == self.total + input.amount'), SCEN(` - id: n/add
   section: s
   title: пополнение
   given: {Note: {id: n-1, status: Active, total: 1}}
   when: {Add: {amount: 2}, by: Clerk}
   then: {Note: {total: 3}}
`));
  const tsp = join(dir, 'tsp/main.tsp');
  const codes = (doc: any) => doc.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.code);
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  const mark = join(dir, 'go/zz_generation.json');
  assert.ok(existsSync(mark));
  assert.deepEqual(codes(jsonCLI(dir, 'parity')), []);
  // меняется только постусловие: check проходит и обновляет IR, но Go — от прошлой модели
  writeFileSync(tsp, readFileSync(tsp, 'utf8').replace('result.total == self.total + input.amount', 'result.total > self.total'));
  const before = readFileSync(mark, 'utf8');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics));
  assert.ok(specscript(dir, 'render').ok);
  assert.equal(readFileSync(mark, 'utf8'), before, 'ir, check и render отметку не трогают');
  const stale = jsonCLI(dir, 'parity', '--cases', '12', '--seed', '27');
  assert.deepEqual(codes(stale), ['parity.snapshot']);
  assert.match(stale.diagnostics[0].message, /другой модели.*выполните specscript gen/);
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(!codes(jsonCLI(dir, 'parity')).includes('parity.snapshot'));
  // описание и карта контекстов на сгенерированный Go не влияют
  writeFileSync(tsp, readFileSync(tsp, 'utf8').replace('/** Пополнение */', '/** Пополнение счёта */'));
  writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8') + 'contexts:\n  Notes: {aggregates: [Note]}\n');
  assert.ok(specscript(dir, 'ir').ok);
  assert.ok(!codes(jsonCLI(dir, 'parity')).includes('parity.snapshot'));
  // правка сгенерированного файла после генерации
  const go = join(dir, 'go/domain/zz_service.go');
  writeFileSync(go, readFileSync(go, 'utf8') + '\n// правка\n');
  assert.match(jsonCLI(dir, 'parity').diagnostics[0].message, /изменились после генерации: domain\/zz_service\.go/);
  // нет отметки (проект до обновления инструментов) — один раз gen
  rmSync(mark);
  assert.match(jsonCLI(dir, 'parity').diagnostics[0].message, /нет отметки генерации.*specscript gen/);
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(!codes(jsonCLI(dir, 'parity')).includes('parity.snapshot'));
  // каталог Go из профиля
  const other = project(model('result.total == self.total + input.amount'), SCEN('  []'));
  writeFileSync(join(other, 'profile.yaml'), readFileSync(join(other, 'profile.yaml'), 'utf8').replace('model: tsp/main.tsp }', 'model: tsp/main.tsp, goDir: srv }'));
  assert.ok(specscript(other, 'gen').ok);
  assert.ok(existsSync(join(other, 'srv/zz_generation.json')));
  assert.ok(!existsSync(join(other, 'go/zz_generation.json')));
});

test('@ensures: нарушение — один итог для check, parity и diff: откат всей попытки, id условия, контракт модели (02b)', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", total: 0 })
model Note { id: string; @status status: S; total: int64; }
@event model Added { noteId: string; amount: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk, Actor.System) @from(S.Active) @keepStatus
  @effect("total", "self.total + input.amount")
  @ensures("grew", "result.total >= self.total")
  @emits(Added) @eventField(Added, "amount", "input.amount")
  Add(amount: int64): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", count: 0, noteId: "n-1" })
model Box { id: string; @status status: S; count: int64; @ref(Note, "note") noteId: string; }
@event model Bumped { boxId: string; }
@commands(Box)
interface Boxes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ count: "self.count + 1" }, emits: #["Bumped"], invokes: #[#{ command: "note.Add", args: #{ amount: "input.amount" } }] })
  Bump(amount: int64): void;
}`;
  const scen = (id: string, body: string) => ` - id: ${id}
   section: s
   title: ${id}
${body}`;
  const dir = project(model, SCEN(
    scen('n/add', '   given: {Note: {id: n-1, status: Active, total: 1}}\n   when: {Add: {amount: 2}, by: Clerk}\n   then: {Note: {total: 3}, events: [Added]}\n') +
    scen('n/zero', '   given: {Note: {id: n-1, status: Active, total: 5}}\n   when: {Add: {amount: 0}, by: Clerk}\n   then: {Note: {total: 5}, events: [Added]}\n') +
    scen('b/zero', '   given: {Box: {id: b-1, status: Active}, Note: {id: n-1, status: Active, total: 5}}\n   when: {Bump: {amount: 0}, by: Clerk}\n   then: {Box: {count: 1}, Note: {total: 5}, events: [Added, Bumped]}\n')));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const tsp = join(dir, 'tsp/main.tsp'), source = readFileSync(tsp, 'utf8');
  const strict = (s: string) => s.replace('result.total >= self.total', 'result.total > self.total');
  const git = (...args: string[]) => { const r = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]); assert.ok(r.ok, r.out); };
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics));
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'ge');
  // check: формальное нарушение — ошибка с командой и id, в том числе у вложенной команды
  writeFileSync(tsp, strict(source));
  const broken = jsonCLI(dir, 'check');
  assert.deepEqual(broken.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => [d.scenario, d.message]).sort(), [
    ['b/zero', 'после команды Note.Add нарушено постусловие grew'],
    ['n/zero', 'после команды Note.Add нарушено постусловие grew'],
  ]);
  // diff: переход от успеха к нарушению — изменение поведения, а не только формулы
  const diff = jsonCLI(dir, 'diff', '--base', 'HEAD').result;
  assert.ok(diff.changes.some((c: any) => /ensures/.test(c.path)));
  assert.deepEqual(diff.observations.changed.map((x: any) => [x.scenario, x.after]).sort(), [
    ['b/zero', { ensures: 'Note.Add:grew' }], ['n/zero', { ensures: 'Note.Add:grew' }]]);
  git('commit', '-qam', 'gt');
  writeFileSync(tsp, source);
  const back = jsonCLI(dir, 'diff', '--base', 'HEAD').result;
  assert.deepEqual(back.observations.changed.map((x: any) => [x.scenario, x.before]).sort(), [
    ['b/zero', { ensures: 'Note.Add:grew' }], ['n/zero', { ensures: 'Note.Add:grew' }]]);
  if (!HAS_GO) return;
  // parity: исполнители согласны в нарушении — запуск всё равно неуспешен; откат сверяется прямым чтением после ошибки
  const backends = pg ? ['memory', 'postgres'] : ['memory'];
  const parity = (...args: string[]) => jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), ...args);
  writeFileSync(tsp, strict(source));
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  const found = parity('--scenario', 'n/add', '--cases', '12', '--seed', '27', '--save', 'failure.json');
  assert.equal(found.ok, false);
  const f = found.result.failures[0];
  assert.deepEqual([f.path, f.expected, f.actual, f.args], ['ensures', 'выполнено', 'Note.Add:grew', [{ amount: 0 }]]);
  assert.match(found.diagnostics[0].message, /нарушено постусловие Note\.Add:grew — симулятор и Go согласны, контракт модели нарушен/);
  const replay = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--replay', 'failure.json');
  assert.deepEqual(replay.result.failures.map((x: any) => [x.backend, x.path, x.actual]), backends.map(b => [b, 'ensures', 'Note.Add:grew']));
  const nested = parity('--scenario', 'b/zero');
  assert.deepEqual(nested.result.failures.map((x: any) => [x.backend, x.path, x.actual]),
    backends.map(b => [b, 'ensures', 'Note.Add:grew']));
  // исправленное условие проходит
  writeFileSync(tsp, source);
  assert.ok(specscript(dir, 'gen').ok);
  const fixed = parity('--cases', '12', '--seed', '27');
  assert.ok(fixed.ok, JSON.stringify(fixed.diagnostics));
  // нарушение только в Go — расхождение исполнителей, а не контракт модели
  writeFileSync(tsp, strict(source));
  assert.ok(specscript(dir, 'gen').ok);
  writeFileSync(tsp, source);
  assert.ok(specscript(dir, 'ir').ok);
  forgeMark(dir);
  const only = parity('--scenario', 'n/zero');
  const o = only.result.failures[0];
  assert.deepEqual([o.path, o.expected, o.actual], ['ensures', null, 'Note.Add:grew']);
  assert.doesNotMatch(only.diagnostics[0].message, /согласны/);
});

test('@ensures: переход по связи запрещён на любом шаге пути, поле-ссылка — можно; impact видит чтения постусловия (01)', () => {
  const model = (ensures: string, extra = '') => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", name: "T" })
model Team { id: string; @status status: S; name: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", total: 0, teamId: "t-1", teamIds: #[] })
model Note { id: string; @status status: S; total: int64; @ref(Team, "team") teamId: string; @refs(Team, "teams") teamIds: string[]; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @guard("team.name != ''", HasUsers)
  Check(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus${extra}
  @ensures("named", "${ensures}")
  @effect("teamId", "self.teamId")
  Touch(): void;
}`;
  const errs = (ensures: string, extra = '') => jsonCLI(project(model(ensures, extra), SCEN('  []')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => `${d.message} @${d.location?.line}`);
  const ensuresLine = (m: string) => m.split('\n').findIndex(l => l.includes('@ensures("named"')) + 5;
  for (const [expr, path, extra] of [
    ["self.total > 0 || result.team.name != ''", 'result.team'],
    ["self.team.name != ''", 'self.team'],
    ["result.teams.exists(t, t.name != '')", 'result.teams'],
    ["result.total > 0 || caption != ''", 'self.team', `\n  @let("caption", "self.team.name", "название")`],
  ] as const) {
    const e = errs(expr, extra);
    assert.equal(e.length, 1, e.join('\n'));
    assert.match(e[0], new RegExp(`^Note\\.Touch: @ensures «named» — «${path.replace('.', '\\.')}» — переход по связи Note\\.\\w+: в @ensures только сама запись`), e[0]);
    assert.match(e[0], new RegExp(`@${ensuresLine(model(expr, extra))}$`), e[0]);
  }
  // поле-ссылка — значение записи, а не загрузка Team; постусловие — потребитель полей записи для impact
  const dir = project(model('result.teamId == self.teamId && result.total >= 0'), SCEN('  []'));
  assert.deepEqual(errs('result.teamId == self.teamId && result.total >= 0'), []);
  const targets = (field: string) => jsonCLI(dir, 'impact', field).result.affected.map((x: any) => x.target);
  assert.ok(targets('Note.total').includes('Note.Touch'), JSON.stringify(targets('Note.total')));
  assert.ok(!targets('Team.name').includes('Note.Touch'));
  // Go: у Touch нет загрузчика связи
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const touch = goText(dir).split('\nfunc ').find(f => /^\(s \*\w+\) touch\(ctx/.test(f))!;
  assert.doesNotMatch(touch, /loadNoteTeam|Peek/);
  // обычный @guard со связью: contexts — по карте (ref — отказ, read — можно)
  for (const [allow, denied] of [['[ref]', 1], ['[ref, read]', 0]] as const) {
    writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8').replace(/\ncontexts:[\s\S]*$/, '\n') +
      `\ncontexts:\n  Notes: {aggregates: [Note], allow: {Registry: ${allow}}}\n  Registry: {aggregates: [Team]}\n`);
    const doc = jsonCLI(dir, 'contexts');
    assert.equal(doc.diagnostics.filter((d: any) => d.code === 'contexts.denied').length, denied, JSON.stringify(doc.diagnostics));
  }
});

test('@ensures: снимок self до команды — только если постусловие его читает, в том числе через @let (03)', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", total: 10, payments: #[] })
model Bill { id: string; @status status: S; total: int64; payments: int64[]; }
@commands(Bill)
interface Bills {
  @by(Actor.Clerk) @factory(#{})
  @ensures("positive", "result.total > 0")
  @branch(#{ to: S.Active, set: #{ total: "input.total", payments: "[]" } })
  Create(total: int64): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @ensures("positive", "result.total > 0")
  @effect("total", "self.total + input.amount")
  OnlyResult(amount: int64): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @ensures("positive", "result.total > 0")
  @ensures("grew", "result.total >= self.total")
  @effect("total", "self.total + input.amount")
  Mixed(amount: int64): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @let("before", "self.total", "сумма до команды")
  @ensures("grew", "result.total >= before")
  @effect("total", "self.total + input.amount")
  ViaLet(amount: int64): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @ensures("one-added", "size(result.payments) == size(self.payments) + 1")
  AddPayment(amount: int64): void;
}`;
  const step = (id: string, cmd: string, args: string, then: string) => ` - id: e03/${id}
   section: s
   title: ${id}
   given: {Bill: {id: b-1, status: Active, total: 10, payments: [5]}}
   when: {${cmd}: {${args}}, by: Clerk}
   then: {Bill: {${then}}}
`;
  const dir = project(model, SCEN(` - id: e03/create
   section: s
   title: create
   when: {Create: {total: 3}, by: Clerk}
   then: {created: {Bill: [{total: 3, status: Active}]}}
` + step('only-result', 'OnlyResult', 'amount: 2', 'total: 12') + step('mixed', 'Mixed', 'amount: 2', 'total: 12') +
    step('via-let', 'ViaLet', 'amount: 2', 'total: 12') + step('add', 'AddPayment', 'amount: 7', 'status: Active')));
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  // внутренний метод команды (ctx, st Store, ...): в нём постусловия
  const body = (cmd: string) => {
    const own = goText(dir).split('\nfunc ').filter(f => /^\(s \*\w+\) \w+\(ctx context\.Context, st Store/.test(f) && f.includes(`Command: "${cmd}"`));
    assert.equal(own.length, 1, `${cmd}: ${own.length} методов`);
    return own[0];
  };
  for (const cmd of ['Create', 'OnlyResult']) assert.doesNotMatch(body(cmd), /prev|Clone/, cmd);
  for (const cmd of ['Mixed', 'ViaLet', 'AddPayment']) {
    const b = body(cmd);
    assert.equal(b.match(/prev := specrt\.Clone\(x\)/g)?.length, 1, cmd);
    // снимок — до первой мутации (эффекта или вызова impl/)
    assert.ok(b.indexOf('prev := specrt.Clone(x)') < Math.min(...[/\n\tx\.\w+ = /, /Effects\./].map(re => b.search(re)).filter(i => i >= 0)), cmd);
  }
  // impl/: добавление в список — прежний список не меняется вместе с итоговым; повторное добавление ловит постусловие
  const impl = (times: number) => writeFileSync(join(dir, 'go/impl/effects.go'), `package impl

import "specdev/t/domain"

func Effects() domain.Effects { return domain.Effects{Bill: bill{}} }

type bill struct{}

func (bill) AddPayment(x *domain.Bill, in domain.AddPaymentInput) error {
	for range ${times} {
		x.Payments = append(x.Payments, in.Amount)
	}
	return nil
}
`);
  impl(1);
  goTest(dir);
  if (!HAS_GO) return;
  impl(2);
  const env = { ...process.env, GOPROXY: 'off', GOFLAGS: '-mod=mod' };
  const r = spawnSync('go', ['test', '-p', '1', '-count=1', './...'], { cwd: join(dir, 'go'), encoding: 'utf8', env });
  assert.notEqual(r.status, 0, 'повторное добавление должно нарушать one-added');
  assert.match(`${r.stdout}${r.stderr}`, /Bill\.AddPayment: нарушено постусловие one-added/);
});

test('@ensures: ошибку кода impl/ ловит Go-тест постусловием, даже когда сценарий её не проверяет; check — пропуск, не ошибка (F4)', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", total: 1000, paid: 600 })
model Bill { id: string; @status status: S; total: int64; paid: int64; }
@event model Charged { billId: string; }
@commands(Bill)
interface Bills {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @emits(Charged)
  @ensures("fee-charged", "result.paid == self.paid + input.fee")
  Charge(fee: int64): void;
}`;
  // сценарий не проверяет paid: его пишет impl/, симулятор этого не знает
  const dir = project(model, SCEN(` - id: f4/charge
   section: s
   title: сбор
   given: {Bill: {id: b-1, status: Active}}
   when: {Charge: {fee: 100}, by: Clerk}
   then:
     Bill: {status: Active}
     events: [Charged]
`));
  const ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  assert.doesNotMatch(ck.diagnostics.map((d: any) => d.message).join('\n'), /нарушено постусловие/);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const impl = (fee: string) => writeFileSync(join(dir, 'go/impl/effects.go'), `package impl

import "specdev/t/domain"

func Effects() domain.Effects { return domain.Effects{Bill: bill{}} }

type bill struct{}

func (bill) Charge(x *domain.Bill, in domain.ChargeInput) error {
	x.Paid += ${fee}
	return nil
}
`);
  impl('in.Fee');
  goTest(dir);
  if (!HAS_GO) return;
  impl('in.Fee + 1');   // ошибка агента: на копейку больше
  // откат: запись прежняя, событие не опубликовано, ошибка — нарушение постусловия (не бизнес-отказ)
  writeFileSync(join(dir, 'go/tests/rollback_test.go'), `package tests

import (
	"errors"
	"testing"

	"specdev/t/domain"
	"specdev/specscript/specrt"
)

func TestEnsuresRollback(t *testing.T) {
	h := newHarness(t)
	b := domain.SampleBill(domain.SActive)
	b.ID = "b-1"
	h.st.PutBill(b)
	_, err := h.svc.Charge(h.ctx, domain.ActorClerk, "b-1", domain.ChargeInput{Fee: 100})
	var ee *specrt.EnsuresError
	if !errors.As(err, &ee) || ee.ID != "fee-charged" {
		t.Fatalf("ожидалось нарушение постусловия fee-charged, получено %v", err)
	}
	h.expect(h.st.Bill("b-1"), \`{"paid":600}\`)
	h.events()
}
`);
  const env = { ...process.env, GOPROXY: 'off', GOFLAGS: '-mod=mod' };
  const r = spawnSync('go', ['test', '-p', '1', '-count=1', './...'], { cwd: join(dir, 'go'), encoding: 'utf8', env });
  assert.notEqual(r.status, 0, 'ошибка impl/ должна валить Go-тест');
  assert.match(`${r.stdout}${r.stderr}`, /Bill\.Charge: нарушено постусловие fee-charged/);
  assert.match(`${r.stdout}${r.stderr}`, /--- FAIL: TestScenario_f4_charge/);
  assert.doesNotMatch(`${r.stdout}${r.stderr}`, /--- FAIL: TestEnsuresRollback/);
  assert.match(spawnSync('go', ['test', '-count=1', '-run', 'TestEnsuresRollback', '-v', './tests/'], { cwd: join(dir, 'go'), encoding: 'utf8', env }).stdout, /--- PASS: TestEnsuresRollback/);
});

test('покрытие проверок (check --checks, explain --checks): достигнута, пройдена, отказ — по месту проверки, а не по коду (G1, G2)', () => {
  const model = COMMON + `
@error model Closed {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", ownerId: "u-1", open: true, amount: 10 })
@rule("isOpen", "self.open")
@readGuard("self.ownerId == actor.id")
model Note { id: string; @status status: S; ownerId: string; open: boolean; amount: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @guard("isOpen", Closed)
  @guard("self.amount > 0", Closed)
  Touch(@atMost(100, HasUsers) amount: int64): void;
}`;
  const sc = (id: string, given: string, body: string) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Note: {id: n-1, status: Active, ownerId: u-1${given}}}
${body}`;
  const touch = (amount: number, then: string) => `   when: {Touch: {amount: ${amount}}, by: Clerk}\n   then: ${then}\n`;
  const dir = project(model, SCEN([
    sc('ok', '', touch(5, '{Note: {status: Active}}')),
    sc('too-much', '', touch(500, '{error: HasUsers}')),          // отказ ограничения параметра: дальше не дошло
    sc('closed', ', open: false', touch(5, '{error: Closed}')),  // отказ первой: вторая (тот же код) не достигнута
    sc('read-missing', '', '   read: {Note: n-2, by: Clerk, as: u-1}\n   then: {error: NotFound}\n'),   // нет записи: условие не проверялось
    sc('read-own', '', '   read: {Note: n-1, by: Clerk, as: u-1}\n   then: {Note: {id: n-1}}\n'),
  ].join('')));
  const doc = jsonCLI(dir, 'check', '--checks');
  assert.equal(doc.ok, true, JSON.stringify(doc.diagnostics));
  const by = Object.fromEntries(doc.result.checks.map((c: any) => [c.id, c]));
  assert.deepEqual(Object.keys(by), ['Note.@readGuard#0', 'Note.Touch.@guard#0', 'Note.Touch.@guard#1', 'Note.Touch.@guard#2']);
  const adr = (id: string) => by[id].address as string;
  assert.deepEqual([adr('Note.@readGuard#0'), adr('Note.Touch.@guard#0')], ['Note.@readGuard', 'Note.Touch.@guard.amount.HasUsers']);
  // две проверки с одним кодом: адреса разные, check просит имена
  assert.match(adr('Note.Touch.@guard#1'), /^Note\.Touch\.@guard\.Closed~[0-9a-f]{6}$/);
  assert.match(adr('Note.Touch.@guard#2'), /^Note\.Touch\.@guard\.Closed~[0-9a-f]{6}$/);
  assert.notEqual(adr('Note.Touch.@guard#1'), adr('Note.Touch.@guard#2'));
  assert.ok(doc.diagnostics.some((d: any) => d.code === 'model.remark' && /^Note\.Touch\.@guard\.Closed: один адрес у нескольких проверок/.test(d.message)), JSON.stringify(doc.diagnostics));
  const p = (id: string) => [by[id].passed, by[id].refused];
  assert.deepEqual(p('Note.Touch.@guard#0'), [['closed', 'ok'], ['too-much']]);
  assert.deepEqual([by['Note.Touch.@guard#0'].kind, by['Note.Touch.@guard#0'].param, by['Note.Touch.@guard#0'].constraint], ['param', 'amount', 'atMost']);
  assert.deepEqual(p('Note.Touch.@guard#1'), [['ok'], ['closed']]);
  assert.deepEqual([by['Note.Touch.@guard#1'].written, by['Note.Touch.@guard#1'].rules], ['isOpen', ['isOpen']]);
  assert.deepEqual(p('Note.Touch.@guard#2'), [['ok'], []], 'отказ первой проверки не покрывает вторую с тем же кодом');
  assert.deepEqual(p('Note.@readGuard#0'), [['read-own'], []], 'запрос отсутствующей записи не покрывает отказ @readGuard');
  const rendered = specscript(dir, 'render');
  assert.ok(rendered.ok, rendered.out);
  const md = readFileSync(join(dir, 'out/model.md'), 'utf8');
  const evidence = (key: string) => md.split(`id="evidence-note-${key}"`)[1].split(/<\/details>|<a id=/)[0];
  assert.match(evidence('touch-guard-1'), /scenarios.md#sc-closed/);
  assert.doesNotMatch(evidence('touch-guard-1'), /sc-too-much/);
  assert.match(evidence('touch-guard-2'), /sc-ok[\s\S]*Отказ на этом условии · 0/);
  assert.doesNotMatch(evidence('touch-guard-2'), /sc-closed/);
  assert.match(evidence('readguard-0'), /sc-read-own/);
  assert.doesNotMatch(evidence('readguard-0'), /sc-read-missing/);
  // место — декоратор: ограничение — на параметре, @guard — на команде
  assert.ok(by['Note.Touch.@guard#0'].location.line > by['Note.Touch.@guard#2'].location.line);
  assert.equal(by['Note.@readGuard#0'].location.file, 'tsp/main.tsp');
  // без флага — прежний отчёт
  assert.equal(jsonCLI(dir, 'check').result, undefined);
  // текст (G2): раздел «Проверки», без примера отказа и не достигнутые
  const text = specscript(dir, 'check', '--checks').out;
  assert.match(text, /Проверки \(4\): без примера отказа — 2, не достигнуты — 0/);
  assert.match(text, /✔ amount @atMost: input\.amount <= 100 → HasUsers — проход 2; отказ: too-much  tsp\/main\.tsp:\d+/);
  assert.match(text, /· self\.amount > 0 → Closed — проход 1; отказ: нет примера/);
  assert.doesNotMatch(specscript(dir, 'check').out, /Проверки \(/);
  // explain --checks: у проверок команды — проходы и отказы; без флага — нет
  const ex = jsonCLI(dir, 'explain', 'Note.Touch', '--checks');
  assert.deepEqual(ex.result.checks.map((c: any) => c.refused), [['too-much'], ['closed'], []]);
  assert.equal(jsonCLI(dir, 'explain', 'Note.Touch').result.checks, undefined);
  assert.match(specscript(dir, 'explain', 'Note.Touch', '--checks').out, /2\. .+ → Closed\n {5}проход 1; отказ: closed/);
});

test('проверки: исходное правило — по месту использования, а не по раскрытому тексту (13)', () => {
  const model = (a: string, b: string) => COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", total: 1, label: "positive" })
@rule("positive", "self.total > 0")
@rule("nonzero", "self.total > 0")
model Note { id: string; @status status: S; total: int64; label: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @guard("${a}", Invalid)
  @guard("${b}", Invalid)
  @guard("self.label != 'nonzero' && self.tags.all(positive, positive != '')", HasUsers)
  Touch(): void;
}`.replace('label: string; }', 'label: string; tags: string[]; }').replace('label: "positive" }', 'label: "positive", tags: #[] }');
  const scen = SCEN(' - id: ok\n   section: s\n   title: ok\n   given: {Note: {id: n-1, status: Active}}\n   when: {Touch: {}, by: Clerk}\n   then: {Note: {status: Active}}\n' +
    ' - id: zero\n   section: s\n   title: zero\n   given: {Note: {id: n-1, status: Active, total: 0}}\n   when: {Touch: {}, by: Clerk}\n   then: {error: Invalid}\n');
  const run = (a: string, b: string) => {
    const dir = project(model(a, b), scen);
    const doc = jsonCLI(dir, 'check', '--checks');
    assert.equal(doc.ok, true, JSON.stringify(doc.diagnostics));
    return { dir, checks: doc.result.checks.map((c: any) => [c.id, c.written, c.rules, c.passed, c.refused]) };
  };
  const { dir, checks } = run('positive', 'nonzero');
  assert.deepEqual(checks, [
    ['Note.Touch.@guard#0', 'positive', ['positive'], ['ok'], ['zero']],
    ['Note.Touch.@guard#1', 'nonzero', ['nonzero'], ['ok'], []],       // отказ первой: вторая не достигнута
    // строка в кавычках и переменная макроса с именем правила — не правило
    ['Note.Touch.@guard#2', "self.label != 'nonzero' && self.tags.all(positive, positive != '')", [], ['ok'], []],
  ]);
  // перестановка: имена следуют за декораторами
  assert.deepEqual(run('nonzero', 'positive').checks.slice(0, 2).map((c: any) => [c[0], c[1], c[2]]),
    [['Note.Touch.@guard#0', 'nonzero', ['nonzero']], ['Note.Touch.@guard#1', 'positive', ['positive']]]);
  // текст и JSON explain — то же
  const ex = jsonCLI(dir, 'explain', 'Note.Touch', '--checks');
  assert.deepEqual(ex.result.checks.map((c: any) => c.written), ['positive', 'nonzero', "self.label != 'nonzero' && self.tags.all(positive, positive != '')"]);
  const text = specscript(dir, 'check', '--checks').out;
  assert.match(text, /positive → Invalid — проход 1; отказ: zero/);
  assert.match(text, /nonzero → Invalid — проход 1; отказ: нет примера/);
  // снимок без checkWritten (до 1.7.0): выражение как в IR, имя правила не угадывается
  const ir = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8'));
  delete ir.checkWritten;
  assert.deepEqual(checkCoverage(ir, new Map()).slice(0, 2).map((c: any) => [c.written, c.rules]), [['self.total > 0', []], ['self.total > 0', []]]);
});

test('@project из одних констант собирается в Go (15)', { skip: !HAS_GO }, () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1" })
model Note { id: string; @status status: S; }
model Row { seq: int64; kind: string; }
@views(Note)
interface NoteViews { @by(Actor.Clerk) @project(#{ seq: "7", kind: "'x // self'" }) Rows(): Row[]; }`, SCEN(` - id: r/1
   section: s
   title: константы
   given: {Note: {id: n-1, status: Active}}
   query: {Rows: {}, by: Clerk}
   then: {items: [{seq: 7, kind: "x // self"}]}
`));
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const t = goText(dir);
  assert.match(t, /for range picked \{\n\t\t\tres = append\(res, Row\{/, t.slice(t.indexOf('picked'), t.indexOf('picked') + 1500));
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  const b = sh(join(dir, 'go'), 'go', ['vet', './...']);
  assert.ok(b.ok, b.out);
});

test('mutate: мутации модели — обнаружена сценарием, выжила, эквивалентна, известна; --strict — только новые; --record, --only (G3)', () => {
  const model = COMMON + `
@error model TooSmall {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", total: 1000, paid: 0 })
model Bill { id: string; @status status: S; total: int64; paid: int64; }
@event model Paid { billId: string; amount: int64; }
@commands(Bill)
interface Bills {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @guard("input.amount >= 1", TooSmall)
  @let("accepted", "self.paid + input.amount > self.total ? self.total - self.paid : input.amount", "принято")
  @effect("paid", "self.paid + accepted")
  @emits(Paid) @eventField(Paid, "amount", "accepted")
  Pay(amount: int64): void;
}`;
  const pay = (id: string, amount: number, then: string) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Bill: {id: b-1, status: Active, total: 1000, paid: 900}}
   when: {Pay: {amount: ${amount}}, by: Clerk}
   then: ${then}
`;
  const dir = project(model, SCEN(
    pay('part', 50, '{Bill: {paid: 950}, events: [{Paid: {amount: 50}}]}') +
    pay('over', 500, '{Bill: {paid: 1000}, events: [{Paid: {amount: 100}}]}') +
    pay('zero', 0, '{error: TooSmall}')));
  const doc = jsonCLI(dir, 'mutate');
  assert.equal(doc.ok, true, JSON.stringify(doc.diagnostics.filter((d: any) => d.severity === 'error')));
  const by = Object.fromEntries(doc.result.mutations.map((m: any) => [m.id, m]));
  // граница не проверена: amount = 1 нет в сценариях — «>= 1» → «> 1» выживает
  assert.equal(by['cmp:Bill.Pay.@guard.TooSmall:0'].status, 'survived');
  assert.equal(by['cmp:Bill.Pay.@guard.TooSmall:0'].location.file, 'tsp/main.tsp');
  assert.deepEqual(by['true:Bill.Pay.@guard.TooSmall'].scenarios, ['zero']);
  // сумма события — внесённая вместо принятой: обнаруживается по данным события (paid не меняется)
  assert.deepEqual(by['event-input:Bill.Pay.@eventField.Paid.amount'].scenarios, ['over']);
  assert.deepEqual(by['drop-event:Bill.Pay.@branch.else.Paid'].scenarios, ['over', 'part']);
  assert.equal(by['else:Bill.Pay.@effect.paid:0'].status, 'killed');
  assert.ok(doc.diagnostics.some((d: any) => d.code === 'mutate.survived' && /cmp:Bill\.Pay\.@guard\.TooSmall:0/.test(d.message)));
  assert.equal(doc.result.summary.new, doc.result.summary.survived);
  // --strict: новые выжившие — ошибка; --record — известные; эквивалентная — с причиной
  assert.equal(jsonCLI(dir, 'mutate', '--strict').ok, false);
  assert.ok(specscript(dir, 'mutate', '--record').ok);
  const yaml = readFileSync(join(dir, 'mutations.yaml'), 'utf8');
  assert.match(yaml, /known:\n(\s+- .+\n)*\s+- cmp:Bill\.Pay\.@guard\.TooSmall:0/);
  const strict = jsonCLI(dir, 'mutate', '--strict');
  assert.equal(strict.ok, true, JSON.stringify(strict.diagnostics.filter((d: any) => d.severity === 'error')));
  assert.equal(strict.result.summary.new, 0);
  writeFileSync(join(dir, 'mutations.yaml'), yaml.replace(/equivalent: \[\]/, 'equivalent:\n  - id: true:Bill.Pay.@guard.TooSmall\n    why: проверка\n  - id: cmp:Bill.Pay.@guard.TooSmall:0\n    why: граница не важна'));
  const eq = jsonCLI(dir, 'mutate', '--only', 'cmp:Bill.Pay.@guard.TooSmall:0,true:Bill.Pay.@guard.TooSmall');
  assert.deepEqual(eq.result.mutations.map((m: any) => [m.id, m.status]), [['cmp:Bill.Pay.@guard.TooSmall:0', 'equivalent'], ['true:Bill.Pay.@guard.TooSmall', 'killed']]);
  assert.ok(eq.diagnostics.some((d: any) => d.code === 'mutate.exception' && /true:Bill\.Pay\.@guard\.TooSmall — теперь обнаруживается/.test(d.message)));
  assert.match(eq.result.replay, /^npx specscript mutate --only /);
  // без причины — ошибка файла; неизвестный id в --only — ошибка опции
  writeFileSync(join(dir, 'mutations.yaml'), 'equivalent:\n  - id: x\n');
  assert.equal(jsonCLI(dir, 'mutate').diagnostics[0].code, 'mutate.exceptions');
  rmSync(join(dir, 'mutations.yaml'));
  assert.equal(jsonCLI(dir, 'mutate', '--only', 'nope').diagnostics[0].code, 'cli.option');
  // проект не меняется
  assert.equal(existsSync(join(dir, 'mutations.yaml')), false);
  // Go: убранное событие и обратное сравнение ловит go test (на копии go/)
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  const before = readFileSync(join(dir, 'go/domain/bill/zz_commands.go'), 'utf8');
  const go = jsonCLI(dir, 'mutate', '--go');
  assert.equal(go.ok, true, JSON.stringify(go.diagnostics.filter((d: any) => d.severity === 'error')));
  const gm = go.result.mutations;
  assert.ok(gm.length >= 2 && gm.every((m: any) => m.by === 'go test'), JSON.stringify(gm));
  const drop = gm.find((m: any) => m.operator === 'go-drop-event');
  assert.equal(drop.status, 'killed', JSON.stringify(drop));
  assert.ok(drop.tests.some((t: string) => /^TestScenario_/.test(t)));
  assert.equal(readFileSync(join(dir, 'go/domain/bill/zz_commands.go'), 'utf8'), before);
});

test('mutate: повтор события в @emits — один drop-event; код 2 без результатов go test — сбой, а не обнаружение (11, 12)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", total: 0 })
model Note { id: string; @status status: S; total: int64; }
@event model Edited { noteId: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @guard("input.n >= 0", HasUsers)
  @effect("total", "self.total + input.n")
  @emits(Edited, Edited)
  Edit(n: int64): void;
}`, SCEN(` - id: m/edit
   section: s
   title: правка
   given: {Note: {id: n-1, status: Active, total: 0}}
   when: {Edit: {n: 2}, by: Clerk}
   then: {Note: {total: 2}, events: [Edited, Edited]}
`));
  const doc = jsonCLI(dir, 'mutate');
  const drops = doc.result.mutations.filter((m: any) => m.operator === 'drop-event');
  assert.deepEqual(drops.map((m: any) => [m.id, m.status]), [['drop-event:Note.Edit.@branch.else.Edited', 'killed']]);
  assert.equal(new Set(doc.result.mutations.map((m: any) => m.id)).size, doc.result.mutations.length);
  assert.equal(jsonCLI(dir, 'mutate', '--only', 'drop-event:Note.Edit.@branch.else.Edited').result.mutations.length, 1);
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  // обёртка go: первый go test (исходный прогон) — настоящий, следующие — код 2 без вывода
  const bin = join(dir, 'fake-bin'), real = spawnSync('sh', ['-c', 'command -v go'], { encoding: 'utf8' }).stdout.trim();
  mkdirSync(bin);
  writeFileSync(join(bin, 'go'), `#!/bin/sh\nif [ "$1" = test ]; then\n  if [ -f "${bin}/ran" ]; then exit 2; fi\n  touch "${bin}/ran"\nfi\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const goMut = (...args: string[]) => {
    rmSync(join(bin, 'ran'), { force: true });
    const r = spawnSync(process.execPath, [BIN, 'mutate', '--go', '--json', ...args], { cwd: dir, encoding: 'utf8', env });
    return { status: r.status, doc: JSON.parse(r.stdout) };
  };
  const before = readFileSync(join(dir, 'go/domain/note/zz_commands.go'), 'utf8');
  writeFileSync(join(dir, 'mutations.yaml'), 'equivalent: []\nknown:\n  - go-cmp:keep\n');
  const r = goMut('--strict', '--record');
  assert.notEqual(r.status, 0);
  assert.equal(r.doc.ok, false);
  const s = r.doc.result.summary;
  assert.ok(s.selected > 0 && s.errors === s.selected && s.killed === 0, JSON.stringify(s));
  for (const m of r.doc.result.mutations) { assert.equal(m.status, 'error'); assert.equal(m.tests, undefined); assert.match(m.message, /код 2/); }
  assert.ok(r.doc.diagnostics.some((d: any) => d.code === 'mutate.environment' && /--record: сбоев/.test(d.message)));
  // known не перезаписан, проект не изменён
  assert.equal(readFileSync(join(dir, 'mutations.yaml'), 'utf8'), 'equivalent: []\nknown:\n  - go-cmp:keep\n');
  assert.equal(readFileSync(join(dir, 'go/domain/note/zz_commands.go'), 'utf8'), before);
  // исходный прогон сам не проходит — mutate.baseline, мутации не запускаются
  writeFileSync(join(bin, 'go'), `#!/bin/sh\nif [ "$1" = test ]; then exit 2; fi\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const b = goMut();
  assert.notEqual(b.status, 0);
  assert.equal(b.doc.diagnostics[0].code, 'mutate.baseline');
});

test('createsEach (#36): по записи на элемент — параметр у фабрики, связь и список значений у команды; when, события, откат; Go и parity совпадают; ошибки модели', () => {
  const model = (extra = '') => `
enum Actor { Client }
enum OS { New, Copied }
enum LS { New, Done }
@error model LinesEmpty {}
model NewLine { code: string; amount: int64; note?: string; }
@event model LineAdded { lineId: string; code: string; amount: int64; }
@event model OrderOpened { orderId: string; }
@event model OrderCopied { orderId: string; }
@aggregate @initial(OS.New) @terminal(OS.Copied) @sample(#{ id: "o-1", customerId: "c1" }) @hasMany("lines", Line, "orderId")
model Order { id: string; @status status: OS; customerId: string; tags: string[]; }
@aggregate @initial(LS.New) @terminal(LS.Done) @sample(#{ id: "l-1", orderId: "o-1", code: "a", amount: 1 }) @invariant("small", "self.amount <= 100")
model Line { id: string; @status status: LS; @ref(Order, "order") orderId: string; code: string; amount: int64; note?: string; }
@aggregate @initial(LS.New) @terminal(LS.Done) @sample(#{ id: "m-1", orderId: "o-1", text: "x" })
model Mark { id: string; @status status: LS; @ref(Order, "order") orderId: string; text: string; }
@commands(Order) interface OrderCommands {
  @by(Actor.Client) @factory
  @branch(#{ to: OS.New, set: #{ customerId: "input.customerId" }, emits: #["OrderOpened"],
    createsEach: #{ items: "input.lines", when: "item.amount > 0", aggregate: "Line", status: LS.New,
      set: #{ orderId: "self.id", code: "item.code", amount: "item.amount", note: "has(item.note) ? item.note : null" }, emits: #["LineAdded"] } })
  Open(customerId: string, lines: NewLine[]): void;
  @by(Actor.Client) @from(OS.New)
  @branch(#{ to: OS.Copied, emits: #["OrderCopied"],
    creates: #{ aggregate: "Mark", status: LS.New, link: "orderId", set: #{ text: "'всего'" } },
    createsEach: #[
      #{ items: "input.marks", aggregate: "Mark", status: LS.New, link: "orderId", id: "self.id + ':' + item", set: #{ text: "item" } },
      #{ items: "lines", when: "item.order.customerId == self.customerId", aggregate: "Line", status: LS.Done, link: "orderId", set: #{ code: "item.code", amount: "item.amount * 2" } }] })
  Copy(marks: string[]): void;
${extra}
}
`;
  const open = (id: string, lines: string, then: string) => ` - id: o/${id}
   section: s
   title: ${id}
   when: { Open: { customerId: c1, lines: ${lines} }, by: Client }
   then: ${then}
`;
  const L = 'lines: [], ';
  const scen = SCEN([
    open('two', '[{ code: a, amount: 3 }, { code: z, amount: 0 }, { code: b, amount: 5, note: да }]', '{ created: { Order: { status: New, customerId: c1 }, Line: [{ status: New, orderId: order-new, code: a, amount: 3 }, { code: b, amount: 5, note: да }] }, events: [OrderOpened, { LineAdded: { code: a } }, { LineAdded: { code: b, amount: 5 } }] }'),
    open('none', '[]', '{ created: { Order: { status: New } }, events: [OrderOpened] }'),
    ` - id: o/copy
   section: s
   title: copy
   given: { Order: { status: New }, Line: [{ id: l-1, status: New, code: a, amount: 3 }, { id: l-2, status: New, code: b, amount: 50 }] }
   when: { Copy: { marks: [x, y] }, by: Client }
   then: { Order: { status: Copied }, created: { Mark: [{ text: всего }, { id: "o-1:x", text: x }, { id: "o-1:y", text: y }], Line: [{ status: Done, code: a, amount: 6 }, { code: b, amount: 100 }] }, events: [OrderCopied] }
`].join(''));
  const dir = project(model(), scen), ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  const gen = specscript(dir, 'gen');
  assert.equal(gen.ok, true, gen.out);
  goTest(dir);
  if (HAS_GO) { const p = jsonCLI(dir, 'parity', '--cases', '60', '--seed', '7'); assert.equal(p.ok, true, JSON.stringify(p.diagnostics)); }
  const go = goText(dir);
  assert.match(go, /nItems := in\.Lines .*\n\t+for nAt, item := range nItems \{/);
  assert.match(readFileSync(join(dir, 'out/model.md'), 'utf8'), /для каждого из .* создаёт/);
  assert.match(specscript(dir, 'explain', 'Order.Open').out, /Для каждого из input\.lines создать Line/);
  // ответ — сама запись, а не одна из созданных
  assert.doesNotMatch(readFileSync(join(dir, 'out/api.md'), 'utf8'), /создан Mark|создан Line/);
  // нарушение у второй записи откатывает команду целиком
  const broken = jsonCLI(project(model(), SCEN(open('big', '[{ code: a, amount: 3 }, { code: b, amount: 500 }]', '{ created: { Order: { status: New }, Line: [{ code: a }, { code: b }] }, events: [OrderOpened, LineAdded, LineAdded] }'))), 'check');
  assert.equal(broken.ok, false);
  assert.match(JSON.stringify(broken.diagnostics), /small/);
  const wrong = (each: string, params = 'xs: NewLine[]') => jsonCLI(project(model(`  @by(Actor.Client) @from(OS.New) @branch(#{ to: OS.New, emits: #[], createsEach: #{ aggregate: "Mark", status: LS.New, link: "orderId", ${each} } }) Bad(${params}): void;`), scen), 'check')
    .diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  assert.match(wrong('set: #{ text: "\'x\'" }'), /createsEach — нужен список/);
  assert.match(wrong('items: "input.n", set: #{ text: "\'x\'" }', 'n: int64'), /items «input\.n» не список/);
  assert.match(wrong('items: "input.xs", set: #{ text: "item.name" }'), /у NewLine нет поля «name»/);
  assert.match(wrong('items: "input.xs", as: "mark", set: #{ text: "item.code" }'), /неизвестный ключ «as»/);
  assert.match(wrong('items: "input.xs", set: #{ text: "item.code" }', 'xs: NewLine[], extra: string'), /createsEach у команды с эффектом агента/);
});

test('список структур в теле команды (#35, #36): сценарии через HTTP, проверка значений внутри элемента с номером, схема запроса', { skip: !HAS_GO }, () => {
  const dir = project(`
enum Actor { Client }
enum S { New }
enum Kind { Goods, Service }
model Row { productId: string; kind: Kind; amount: int32; on: plainDate; at?: utcDateTime; gift: boolean; note?: string; }
@aggregate @initial(S.New) @terminal() @sample(#{ id: "d-1", rows: #[] })
model Doc { id: string; @status status: S; rows: Row[]; }
@commands(Doc) interface DocCommands {
  @by(Actor.Client) @factory @branch(#{ to: S.New, set: #{ rows: "input.rows" }, emits: #[] }) Open(rows: Row[]): void;
}
`, SCEN(` - id: d/open
   section: s
   title: open
   when: { Open: { rows: [{ productId: p-1, kind: Goods, amount: 3, on: 2026-03-04, at: 2026-03-04T10:00:00Z, gift: true, note: да }, { productId: p-2, kind: Service, amount: 4, on: 2026-03-05, gift: false }] }, by: Client }
   then: { created: { Doc: { rows: [{ productId: p-1, kind: Goods, amount: 3, on: 2026-03-04, at: 2026-03-04T10:00:00Z, gift: true, note: да }, { productId: p-2, kind: Service, amount: 4, on: 2026-03-05, gift: false }] } } }
 - id: d/empty
   section: s
   title: empty
   when: { Open: { rows: [] }, by: Client }
   then: { created: { Doc: { rows: [] } } }
`));
  const gen = specscript(dir, 'gen');
  assert.equal(gen.ok, true, gen.out);
  const row = '"productId":"p-1","kind":"Goods","amount":3,"on":"2026-03-04"';
  const bad: [string, string][] = [['{}', 'rows'], ['{"rows":[null]}', 'rows[0].productId'], [`{"rows":[{${row}},{${row.replace('Goods', 'Gold')}}]}`, 'rows[1].kind'],
    [`{"rows":[{${row.replace(':3', ':3000000000')}}]}`, 'rows[0].amount'],
    [`{"rows":[{${row.replace('03-04', '13-04')}}]}`, 'rows[0].on'], [`{"rows":[{${row},"at":"вчера"}]}`, 'rows[0].at'], [`{"rows":[{${row},"extra":1}]}`, 'extra']];
  writeFileSync(join(dir, 'go/items_test.go'), `package t

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"specdev/t/api"
	"specdev/t/domain"
	"specdev/t/impl"
	"specdev/specscript/specrt"
)

func TestItems(t *testing.T) {
	h := api.New(domain.NewService(domain.NewMemStore(), specrt.DerivedIDs{}, impl.Effects()))
	for _, c := range [][2]string{${bad.map(([b, at]) => `{\`${b}\`, \`${at}\`}`).join(', ')}, {\`{"rows":[{${row}}]}\`, ""}} {
		r := httptest.NewRequest("POST", "/docs", strings.NewReader(c[0]))
		r.Header.Set("X-Actor", "Client")
		r.Header.Set("X-Actor-Id", "c-1")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if c[1] == "" {
			if w.Code != http.StatusCreated {
				t.Errorf("%s: %d %s", c[0], w.Code, w.Body)
			}
		} else if w.Code != http.StatusBadRequest || !strings.Contains(w.Body.String(), c[1]) {
			t.Errorf("%s: %d %s, нужно 400 с %s", c[0], w.Code, w.Body, c[1])
		}
	}
}
`);
  spawnSync('go', ['mod', 'tidy'], { cwd: join(dir, 'go'), env: { ...process.env, GOPROXY: 'off', GOFLAGS: '-mod=mod' } });
  const r = spawnSync('go', ['test', '-count=1', './...'], { cwd: join(dir, 'go'), encoding: 'utf8', env: { ...process.env, GOPROXY: 'off', GOFLAGS: '-mod=mod', SPEC_VIA: 'http' } });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
});

test('@guardFirst (#38): право на запись проверяется до статуса и формы ввода, с чтением связи; Go и parity совпадают; у фабрики и представления — ошибка', () => {
  const model = (extra = '') => `
enum Actor { Owner }
enum S { New, Active, Closed }
@error model NotYourDoc {}
@error model NotAllowed {}
@error model NoteEmpty {}
@error model FolderClosed {}
@aggregate @initial(S.New) @terminal() @sample(#{ id: "f-1", ownerId: "o-1" })
model Folder { id: string; @status status: S; ownerId: string; }
@aggregate @initial(S.New) @terminal() @otherwise(NotAllowed) @sample(#{ id: "d-1", folderId: "f-1" })
model Doc { id: string; @status status: S; @ref(Folder, "folder") folderId: string; note?: string; }
@commands(Doc) interface DocCommands {
  @by(Actor.Owner)
  @guard("folder.status != 'Closed'", FolderClosed)
  @guardFirst("folder.ownerId == actor.id", NotYourDoc)
  @from(S.Active) @branch(#{ to: S.Closed, set: #{ note: "input.note" }, emits: #[] })
  Close(@nonEmpty(NoteEmpty) note: string): void;
  @by(Actor.Owner) @from(S.New) @branch(#{ to: S.Active, emits: #[] }) Start(): void;
${extra}
}
@commands(Folder) interface FolderCommands { @by(Actor.Owner) @from(S.New) @forbidden(S.Closed, FolderClosed) @forbidden(S.Active, FolderClosed) @branch(#{ to: S.Closed, emits: #[] }) Shut(): void; }
`;
  const one = (id: string, status: string, owner: string, note: string, then: string, folder = 'New') => ` - id: d/${id}
   section: s
   title: ${id}
   given: { Folder: { id: f-1, status: ${folder}, ownerId: ${owner} }, Doc: { id: d-1, status: ${status}, folderId: f-1 } }
   when: { Close: { note: "${note}" }, by: Owner, as: o-1, on: d-1 }
   then: ${then}
`;
  const scen = SCEN([one('own', 'Active', 'o-1', 'да', '{ Doc: { status: Closed } }'), one('foreign-active', 'Active', 'o-2', 'да', '{ error: NotYourDoc }'), one('foreign-new', 'New', 'o-2', 'да', '{ error: NotYourDoc }'),
    one('foreign-empty', 'Active', 'o-2', '', '{ error: NotYourDoc }'), one('own-new', 'New', 'o-1', '', '{ error: NotAllowed }'), one('own-empty', 'Active', 'o-1', '', '{ error: NoteEmpty }', 'Closed'), one('own-folder', 'Active', 'o-1', 'да', '{ error: FolderClosed }', 'Closed')].join(''));
  const dir = project(model(), scen), ck = jsonCLI(dir, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics));
  const ir = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8'));
  assert.deepEqual(ir.aggregates.Doc.commands.Close.guards.map((g: any) => [g.error, g.param, g.first]), [['NotYourDoc', undefined, true], ['NoteEmpty', 'note', undefined], ['FolderClosed', undefined, undefined]]);
  assert.equal(specscript(dir, 'gen').ok, true);
  goTest(dir);
  if (HAS_GO) { const p = jsonCLI(dir, 'parity', '--cases', '40', '--seed', '5'); assert.equal(p.ok, true, JSON.stringify(p.diagnostics)); }
  assert.match(readFileSync(join(dir, 'out/model.md'), 'utf8'), /NotYourDoc.*\*\(раньше статуса\)\*/);
  // не там, где у него есть смысл
  const wrong = jsonCLI(project(model('  @by(Actor.Owner) @factory(#{ id: "input.id" }) @guardFirst("actor.id != \'\'", NotYourDoc) @branch(#{ to: S.New, set: #{ folderId: "input.folderId" }, emits: #[] }) Open(id: string, folderId: string): void;')
    + '@views(Doc) interface DocViews { @by(Actor.Owner) @guardFirst("actor.id != \'\'", NotYourDoc) Docs(): Doc[]; }\n', scen), 'check').diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.message);
  assert.equal(wrong.length, 2, JSON.stringify(wrong));
  assert.match(wrong.join('\n'), /Doc\.Open: @guardFirst — .*нужен @guard/);
  assert.match(wrong.join('\n'), /Doc\.Docs: @guardFirst — только у команды/);
});

test('имя в пакете domain, которое Go получает дважды, — ошибка check с местами модели (R14)', () => {
  const model = (cmd: string) => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "q-1", hits: 0 })
model Squad { id: string; @status status: S; hits: int64; }
@commands(Squad)
interface Squads { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0 })
model Team { id: string; @status status: S; hits: int64; }
@commands(Team)
interface Teams { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") ${cmd}(): void; }
`;
  const scen = SCEN(` - id: h/1
   section: s
   title: удар
   given: {Team: {id: t-1, status: Active, hits: 0}}
   when: {Hit: {}, by: Clerk}
   then: {}
`);
  const dup = project(model('Hit'), scen);
  const ck = jsonCLI(dup, 'check');
  assert.equal(ck.ok, false);
  const errs = ck.diagnostics.filter((d: any) => d.severity === 'error');
  assert.equal(errs.length, 1, JSON.stringify(errs));
  assert.equal(errs[0].code, 'specscript/model');
  assert.match(errs[0].message, /^Team\.Hit: имя уже занято командой Squad\.Hit \(tsp\/main\.tsp:\d+\)/);
  // разные имена — check и Go проходят
  const ok = project(model('Kick'), scen.replace('Hit: {}', 'Kick: {}'));
  assert.equal(jsonCLI(ok, 'check').ok, true);
  assert.equal(specscript(ok, 'gen').ok, true);
  goTest(ok);
});

test('@number в creates: копия и set важнее номера, номер на них не тратится — check, Go и parity одинаково (#17)', () => {
  const dir = project(`
enum Actor { Clerk, System }
enum S { New }
@aggregate @initial(S.New) @terminal()
@sample(#{ id: "b-1", number: "", note: "" })
model Bill { id: string; @status status: S; @number("B-{seq}") number: string; note: string; }
@commands(Bill)
interface Bills {
  @by(Actor.Clerk) @from(S.New) @keepStatus
  @creates(Bill, S.New, #{ id: "input.newId", copy: #["number"], set: #{ note: "'копия'" } })
  Repeat(newId: string): void;
  @by(Actor.Clerk) @from(S.New) @keepStatus
  @creates(Bill, S.New, #{ id: "input.newId", set: #{ number: "input.number", note: "'своя'" } })
  Named(newId: string, number: string): void;
  @by(Actor.Clerk) @from(S.New) @keepStatus
  @creates(Bill, S.New, #{ id: "input.newId", set: #{ note: "'новая'" } })
  Next(newId: string): void;
}
`, `title: t
sections: { s: { title: Раздел } }
scenarios:
  - id: bill/flow
    section: s
    title: копия сохраняет номер, свой номер — как задан, следующий — без пропусков
    given: { Bill: { id: b-1, status: New, note: "" } }   # номер — из id: B-1
    steps:
      - when: { Repeat: { newId: b-2 }, on: b-1, by: Clerk }
        then: { created: { Bill: { id: b-2, number: B-1, note: копия } } }
      - when: { Named: { newId: b-3, number: X-9 }, on: b-1, by: Clerk }
        then: { created: { Bill: { id: b-3, number: X-9 } } }
      - when: { Next: { newId: b-4 }, on: b-1, by: Clerk }
        then: { created: { Bill: { id: b-4, number: B-2 } } }
`);
  const g = specscript(dir, 'gen'), c = specscript(dir, 'check');
  assert.ok(g.ok && c.ok, g.out + c.out);
  goTest(dir);
  const p = specscript(dir, 'parity');
  assert.ok(p.ok, p.out);
});

test('@otherwise: отказ по умолчанию закрывает ячейки, @forbidden и конечный статус важнее, хватает одного сценария на команду; lint, Go, parity (#16)', () => {
  const model = (more = '') => `
enum Actor { Clerk, System }
enum S { Draft, Sent, Paid, Held, Done }
@error model NotAllowed {}
@error model OnHold {}
@error model Closed {}
@error model NotPaid {}
@aggregate @initial(S.Draft) @terminal(S.Done) @terminalError(Closed) @otherwise(NotAllowed)
@sample(#{ id: "b-1", note: "" })
model Bill { id: string; @status status: S; note: string; }
@commands(Bill)
interface Bills {
  @by(Actor.Clerk) @from(S.Draft) @to(S.Sent) @forbidden(S.Held, OnHold) ${more} Send(): void;
  @by(Actor.Clerk) @from(S.Sent) @to(S.Paid) Pay(): void;
  @by(Actor.Clerk) @from(S.Sent) @to(S.Held) Hold(): void;
  @by(Actor.Clerk) @from(S.Paid) @to(S.Done) @otherwise(NotPaid) Finish(): void;
}
`;
  const step = (id: string, cmd: string, from: string, then: string) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Bill: {id: b-1, status: ${from}, note: ""}}
   when: {${cmd}: {}, by: Clerk}
   then: ${then}
`;
  const base = step('send', 'Send', 'Draft', '{Bill: {status: Sent}}') + step('held', 'Send', 'Held', '{error: OnHold}') + step('sent', 'Send', 'Paid', '{error: NotAllowed}') + step('done', 'Send', 'Done', '{error: Closed}')
    + step('pay', 'Pay', 'Sent', '{Bill: {status: Paid}}') + step('pay-draft', 'Pay', 'Draft', '{error: NotAllowed}') + step('hold', 'Hold', 'Sent', '{Bill: {status: Held}}')
    + step('finish', 'Finish', 'Paid', '{Bill: {status: Done}}') + step('finish-draft', 'Finish', 'Draft', '{error: NotPaid}');
  const dir = project(model(), SCEN(base));
  const g = specscript(dir, 'gen'); assert.ok(g.ok, g.out);
  const text = specscript(dir, 'check').out;
  assert.match(text, /Вопросы к вам \(0\)/);
  assert.match(text, /✗ NotAllowed \(по умолчанию\)/);
  // примера отказа нет только у Hold — одно замечание, а не по одному на статус
  const gaps = jsonCLI(dir, 'check').diagnostics.filter((d: any) => d.code === 'coverage.cell');
  assert.deepEqual(gaps.map((d: any) => [d.command, d.message]), [['Bill.Hold', 'Hold: отказ по умолчанию NotAllowed (Draft, Paid, Held)']]);
  const cov = jsonCLI(dir, 'coverage').result.aggregates[0];
  assert.deepEqual([cov.otherwise, cov.pairs, cov.cells], [{ covered: 3, total: 4 }, 11, { covered: 5, total: 5 }]);
  assert.match(specscript(dir, 'analyze').out, /Bill: отказ по умолчанию — пар «статус × команда»: 11; запрещено явно: 1/);
  assert.match(specscript(dir, 'explain', 'Bill.Finish').out, /Draft → отказ NotPaid \(по умолчанию\)/);
  assert.ok(!jsonCLI(dir, 'lint').diagnostics.some((d: any) => d.code === 'lint.redundant-forbidden'));
  goTest(dir);
  const p = specscript(dir, 'parity'); assert.ok(p.ok, p.out);
  assert.match(readFileSync(join(dir, 'out/model.md'), 'utf8'), /в остальных статусах — /);
  // лишний запрет назван на своём месте; фабрике отказ по статусу не нужен
  const twice = project(model('@forbidden(S.Paid, NotAllowed)'), SCEN(base)), extra = jsonCLI(twice, 'lint').diagnostics.filter((d: any) => d.code === 'lint.redundant-forbidden');
  assert.deepEqual(extra.map((d: any) => [d.command, d.location.line]), [['Bill.Send', 17]]);
  const factory = project(model().replace('Finish(): void;', 'Finish(): void;\n  @by(Actor.Clerk) @factory(#{}) @otherwise(NotAllowed) Make(note: string): void;'), SCEN(base));
  assert.match(specscript(factory, 'ir').out, /Bill\.Make: @otherwise — у фабрики нет/);
  // 19 статусов и 17 команд без единого @forbidden
  const names = Array.from({ length: 19 }, (_, i) => `S${i}`);
  const big = project(`enum Actor { Clerk, System }\nenum S { ${names.join(', ')} }\n@error model NotAllowed {}\n@aggregate @initial(S.S0) @terminal() @otherwise(NotAllowed)\n@sample(#{ id: "b-1" })\nmodel Job { id: string; @status status: S; }\n@commands(Job)\ninterface Jobs {\n${
    names.slice(0, 17).map((n, i) => `  @by(Actor.Clerk) @from(S.${n}) @to(S.S${i + 1}) Do${i}(): void;`).join('\n')}\n}\n`, SCEN(step('one', 'Do0', 'S0', '{Job: {status: S1}}').replaceAll('Bill', 'Job').replace(', note: ""', '')));
  assert.match(specscript(big, 'check').out, /Вопросы к вам \(0\)/);
});

test('startOfDay, atTime, addMinutes: границы окна одинаковы в симуляторе и Go, читаемый вид, ошибки записи (#15)', () => {
  const model = (guard: string) => `
enum Actor { Clerk, System }
enum S { New }
@error model TooEarly {}
@error model TooFar {}
@aggregate @initial(S.New) @terminal()
@sample(#{ id: "n-1", createdOn: "2026-11-05" })
model Notice { id: string; @status status: S; @label("дата заявки") createdOn: plainDate; nextAt?: utcDateTime; opensAt?: utcDateTime; }
@commands(Notice)
interface Notices {
  @by(Actor.Clerk) @from(S.New) @keepStatus
  @guard("${guard}", TooEarly)
  @effect("nextAt", "addMinutes(now, input.wait)") @effect("opensAt", "startOfDay(addDays(self.createdOn, 1))")
  Send(wait: int64): void;
}
`;
  const at = (id: string, time: string, then: string, wait = 10) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Notice: {id: n-1, status: New, createdOn: "2026-11-05"}}
   when: {Send: {wait: ${wait}}, by: Clerk, at: "${time}"}
   then: ${then}
`;
  const window = "now >= atTime(self.createdOn, '07:00') && now < atTime(self.createdOn, '22:00')";
  const dir = project(model(window), SCEN(at('early', '2026-11-05T06:59:59+03:00', '{error: TooEarly}') + at('open', '2026-11-05T07:00:00+03:00', '{Notice: {nextAt: "2026-11-05T07:10:00+03:00", opensAt: "2026-11-06T00:00:00+03:00"}}')
    + at('last', '2026-11-05T21:59:59+03:00', '{Notice: {nextAt: "2026-11-05T21:49:59+03:00"}}', -10) + at('closed', '2026-11-05T22:00:00+03:00', '{error: TooEarly}')));
  writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8').replace('name: t,', 'name: t, timezone: Europe/Moscow,'));
  const g = specscript(dir, 'gen'), c = specscript(dir, 'check'); assert.ok(g.ok && c.ok, g.out + c.out);
  goTest(dir);
  const p = specscript(dir, 'parity'); assert.ok(p.ok, p.out);
  const text = readFileSync(join(dir, 'out/model.md'), 'utf8');
  assert.match(text, /с 07:00 до 22:00 дня `дата заявки`/);
  assert.match(text, /начало дня/);
  for (const [guard, message] of [["now < atTime(self.createdOn, '7:00')", /atTime: второй аргумент — время строкой "ЧЧ:ММ"/], ["now < atTime(now, '07:00')", /atTime: первый аргумент — дата/],
    ["now < startOfDay(now)", /startOfDay: аргумент — дата/], ["now < addMinutes(self.createdOn, 5)", /addMinutes: первый аргумент — момент/]] as const)
    assert.match(specscript(project(model(guard), SCEN(at('x', '2026-11-05T07:00:00+03:00', '{}'))), 'ir').out, message, guard);
});

test('addMonths, dayOfMonth: сроки в месяцах и день платежа — правило, команда, проекция и отбор; память и Postgres (#27)', () => {
  const model = (rule: string) => `
enum Actor { Clerk, System }
enum S { Active }
@error model TooEarly {}
@error model PaymentDay {}
@aggregate @initial(S.Active) @terminal()
@rule("tooEarly", "${rule}", "прошло меньше трёх месяцев с выдачи")
@rule("paymentDay", "dayOfMonth(date(now)) == self.payDay", "сегодня день платежа")
@sample(#{ id: "n-1", begin: "2026-01-10", payDay: 15 })
model Loan { id: string; @status status: S; @label("выдан") begin: plainDate; payDay: int32; deferredTo?: plainDate; }
@commands(Loan)
interface Loans {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @guard("!tooEarly", TooEarly) @guard("!paymentDay", PaymentDay)
  @effect("deferredTo", "addMonths(self.begin, input.months)")
  Defer(months: int32): void;
}
model Row { available: boolean; rejectReason?: string; }
@views(Loan)
interface LoanViews {
  @by(Actor.Clerk) @filter("self.id == input.loanId")
  @project(#{ available: "!tooEarly && !paymentDay", rejectReason: "tooEarly ? 'TOO_EARLY' : paymentDay ? 'PAYMENT_DAY' : null" })
  Availability(@ref(Loan, "loan") loanId: string): Row[];
  @by(Actor.Clerk) @orderBy("id") @filter("dayOfMonth(self.begin) >= input.day && self.begin <= addMonths(date(now), -3)")
  Issued(day: int32): Loan[];
}
`;
  const rule = 'date(now) < addMonths(self.begin, 3)', loan = (x = '') => `{id: n-1, status: Active, begin: "2026-01-10", payDay: 15${x}}`;
  const step = (id: string, day: string, act: string, then: string, given = loan()) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Loan: ${given}}
   ${act.startsWith('Defer') ? 'when' : 'query'}: {${act}, by: Clerk, at: "${day}T10:00:00+03:00"}
   then: ${then}
`;
  const scenarios = SCEN(step('early', '2026-04-09', 'Defer: {months: 1}', '{error: TooEarly}') + step('edge', '2026-04-10', 'Defer: {months: 1}', '{Loan: {deferredTo: "2026-02-10"}}')
    + step('clamp', '2026-05-10', 'Defer: {months: 1}', '{Loan: {deferredTo: "2026-02-28"}}', loan().replace('01-10', '01-31')) + step('payday', '2026-05-15', 'Defer: {months: 1}', '{error: PaymentDay}')
    + step('row-early', '2026-04-09', 'Availability: {loanId: n-1}', '{items: [{available: false, rejectReason: TOO_EARLY}]}')
    + step('row-payday', '2026-04-15', 'Availability: {loanId: n-1}', '{items: [{available: false, rejectReason: PAYMENT_DAY}]}')
    + step('row-open', '2026-04-10', 'Availability: {loanId: n-1}', '{items: [{available: true, rejectReason: null}]}')
    + step('list', '2026-04-10', 'Issued: {day: 10}', '{ids: [n-1]}') + step('list-day', '2026-04-10', 'Issued: {day: 11}', '{ids: []}') + step('list-early', '2026-04-09', 'Issued: {day: 10}', '{ids: []}'));
  for (const pg of process.env.SPEC_PG_URL ? [false, true] : [false]) {
    const dir = project(model(rule), scenarios);
    if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, timezone: Europe/Moscow, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
    const ck = jsonCLI(dir, 'check');
    assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
    const g = specscript(dir, 'gen'); assert.ok(g.ok, g.out);
    if (!HAS_GO) continue;
    if (pg) {
      assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
      assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
      assert.match(sh(dir, 'grep', ['-rh', 'date_part', 'go/pg']).out, /date_part\('day', begin\)::bigint >= \$1::bigint AND begin <= \$2::text::date/);
    }
    goTest(dir);
    const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '6', '--seed', '27');
    assert.ok(p.ok, JSON.stringify(p.diagnostics));
  }
  for (const [bad, message] of [['now < addMonths(now, 3)', /addMonths: первый аргумент — дата/], ["date(now) < addMonths(self.begin, 'x')", /addMonths: второй аргумент — целое число месяцев/], ['dayOfMonth(now) == 1', /dayOfMonth: аргумент — дата/]] as const)
    assert.match(specscript(project(model(bad), scenarios), 'ir').out, message, bad);
});

test('уведомления (@notify): у одного события нет связанной записи — пропущены только его, остальные этой команды доходят (1.101)', { skip: !HAS_GO }, () => {
  const dir = project(COMMON + `
@notify(#{ to: "'boss'", text: "'Папка: ' + note.folder.title" })
@event model Moved { @ref(Note, "note") noteId: string; }
@notify(#{ to: "'boss'", text: "'Готово'" })
@event model Done { noteId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "f-1", title: "Входящие" })
model Folder { id: string; @status status: S; title: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", folderId: "f-1" })
model Note { id: string; @status status: S; @ref(Folder, "folder") folderId: string; }
@commands(Note) interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @emits(Done, Moved, Done) Move(): void;
}
`, 'title: t\nintro: t\nsections: { a: { title: a, text: a } }\nscenarios: []\n');
  const gen = specscript(dir, 'gen');
  assert.ok(gen.ok, gen.out);
  writeFileSync(join(dir, 'go/impl/notify_test.go'), `package impl

import (
	"context"
	"testing"

	"specdev/specscript/specrt"
	"specdev/t/domain"
)

func TestNotify(t *testing.T) {
	st := domain.NewMemStore()
	n := domain.SampleNote(domain.SActive) // папки нет
	st.PutNote(n)
	svc := domain.NewService(st, specrt.NewScenarioIDs(nil), Effects())
	events := []specrt.Event{{Data: domain.Done{NoteID: n.ID}}, {Data: domain.Moved{NoteID: n.ID}}, {Data: domain.Done{NoteID: n.ID}}}
	if err := svc.UOW.Do(context.Background(), func(tx domain.Store) error { return svc.Notify(context.Background(), tx, events) }); err != nil {
		t.Fatal(err)
	}
	got, err := svc.Notifications(context.Background(), domain.Actor{Role: domain.RoleClerk, ID: "boss"}, 0, 0)
	if err != nil || len(got) != 2 {
		t.Fatal(got, err)
	}
}
`);
  const tidy = sh(join(dir, 'go'), 'go', ['mod', 'tidy']);
  assert.ok(tidy.ok, tidy.out);
  const r = sh(join(dir, 'go'), 'go', ['test', './impl', '-run', 'TestNotify', '-count=1']);
  assert.ok(r.ok, r.out);
});

test('имена агрегатов против служебных имён хранилища: Note и Event собираются, Number при @number — ошибка check (R15)', () => {
  const model = (counter: string) => COMMON + `
@notify(#{ to: "event.noteId", text: "'x'" })
@event model Poked { noteId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "e-1", title: "" })
model Event { id: string; @status status: S; title: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "u-1", code: "" })
model ${counter} { id: string; @status status: S; @number("N-{seq:3}") code: string; }
@commands(${counter})
interface Counters { @by(Actor.Clerk) @factory(#{}) @branch(#{ set: #{} }) Make(): void; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", eventId: "e-1" })
model Note { id: string; @status status: S; @ref(Event, "event") eventId: string; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus @emits(Poked) Poke(): void; }
`;
  const scen = SCEN(` - id: p/1
   section: s
   title: тычок
   given: {Note: {id: n-1, status: Active, eventId: e-1}, Event: {id: e-1, status: Active, title: a}}
   when: {Poke: {}, by: Clerk}
   then: {events: [Poked]}
 - id: m/1
   section: s
   title: номер
   given: {}
   when: {Make: {}, by: Clerk}
   then: {created: {CounterX: [{code: N-001}]}}
`);
  const bad = project(model('Number'), scen.replace('CounterX', 'Number'));
  writeFileSync(join(bad, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi: { kind: http }\njournal: true\n');
  const errs = jsonCLI(bad, 'check').diagnostics.filter((d: any) => d.severity === 'error');
  assert.deepEqual(errs.map((d: any) => d.message), ['Number: хранилище в Go — метод Store.Numbers() уже занят (номера @number): назовите агрегат иначе']);
  assert.equal(errs[0].location?.line, 15);
  // Note (поле уведомлений Notes), Event (outbox Events) при уведомлениях и журнале — Go собирается и проходит
  const ok = project(model('Counter'), scen.replace('CounterX', 'Counter'));
  writeFileSync(join(ok, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi: { kind: http }\njournal: true\n');
  const ck = jsonCLI(ok, 'check');
  assert.equal(ck.ok, true, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  assert.equal(specscript(ok, 'gen').ok, true);
  goTest(ok);
});

test('созданная запись: инвариант при построении и постусловие фабрики — до вызовов, как в Go (R16)', () => {
  const model = COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0 })
model Team { id: string; @status status: S; hits: int64; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @guard("self.hits < 0", Invalid) @effect("hits", "self.hits") Reject(): void;
}
@aggregate @initial(S.Active) @terminal()
@invariant("pos", "self.w >= 0")
@sample(#{ id: "m-1", w: 0 })
model Memo { id: string; @status status: S; w: int64; }
@commands(Memo)
interface Memos {
  @by(Actor.Clerk) @factory(#{ id: "'m-' + input.tag" })
  @ensures("small", "result.w < 5")
  @branch(#{ set: #{ w: "input.w" }, invokes: #[ #{ command: "source.Reject" } ] })
  Make(@ref(Team, "source") sourceId: string, tag: string, w: int64): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", v: 0 })
model Note { id: string; @status status: S; v: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "source.Reject" } ], creates: #[#{ aggregate: "Memo", status: S.Active, id: "'m-' + input.tag", set: #{ w: "input.w" } }] })
  Cr(@ref(Team, "source") sourceId: string, tag: string, w: int64): void;
}
`;
  // hits: 1 — вызов Reject отказывает (Invalid); hits: -1 — проходит
  const sc = (id: string, hits: number, when: string, then: string) =>
    ` - id: ${id}\n   section: s\n   title: ${id}\n   given: {Team: {id: t-1, status: Active, hits: ${hits}}, Note: {id: n-1, status: Active, v: 0}}\n   when: {${when}, by: Clerk}\n   then: ${then}\n`;
  // одновременно нарушение и отказ вызова: раньше check давал Invalid, Go — нарушение
  const bad = project(model, SCEN(
    sc('f/ens', 1, 'Make: {sourceId: t-1, tag: a, w: 7}', '{error: Invalid}') +
    sc('f/inv', 1, 'Make: {sourceId: t-1, tag: a, w: -1}', '{error: Invalid}') +
    sc('c/inv', 1, 'Cr: {sourceId: t-1, tag: a, w: -1}', '{error: Invalid}')));
  const errs = jsonCLI(bad, 'check').diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`).sort();
  assert.deepEqual(errs, [
    'c/inv: ожидалась ошибка Invalid, а созданный Memo нарушает pos — в Go команда останавливается на нём',
    'f/ens: после команды Memo.Make нарушено постусловие small',
    'f/inv: ожидалась ошибка Invalid, а созданный Memo нарушает pos — в Go команда останавливается на нём',
  ]);
  // без нарушений — отказ вызова и успех: check, Go и parity совпадают
  const dir = project(model, SCEN(
    sc('f/call', 1, 'Make: {sourceId: t-1, tag: a, w: 3}', '{error: Invalid}') +
    sc('f/ok', -1, 'Make: {sourceId: t-1, tag: a, w: 3}', '{created: {Memo: [{id: m-a, w: 3}]}}') +
    sc('c/call', 1, 'Cr: {sourceId: t-1, tag: a, w: 3}', '{error: Invalid}') +
    sc('c/ok', -1, 'Cr: {sourceId: t-1, tag: a, w: 3}', '{created: {Memo: [{id: m-a, w: 3}]}}')));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '4', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('одноимённый параметр в создаваемой записи — только параметр эффекта агента, как в Go (R17)', () => {
  const model = (extra = '') => COMMON + `
enum K { A, B }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", title: "", kind: K.A })
model Note { id: string; @status status: S; title: string; kind: K; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "m-1", title: "", kind: K.A })
model Memo { id: string; @status status: S; title: string; kind: K; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ title: "input.title" }, creates: #[#{ aggregate: "Memo", status: S.Active, id: "'m-' + input.tag", copy: #["title"], set: #{ kind: "self.kind" } }] })
  Edit(title: string, tag: string): void;${extra}
}
`;
  const sc = (id: string, when: string, then: string) =>
    ` - id: ${id}\n   section: s\n   title: ${id}\n   given: {Note: {id: n-1, status: Active, title: old, kind: B}}\n   when: {${when}, by: Clerk}\n   then: ${then}\n`;
  // параметр title читает set — это данные команды: в созданный идёт copy (значение до команды), как в Go
  const dir = project(model(), SCEN(sc('e/copy', 'Edit: {title: new, tag: a}', '{Note: {title: new}, created: {Memo: [{id: m-a, title: old, kind: B}]}}')));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  // обязательный enum созданного: одноимённый параметр, который читают выражения, его не задаёт (Go пишет нуль)
  const errs = (extra: string) => jsonCLI(project(model(extra), SCEN('  []')), 'ir').diagnostics
    .filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
  const mk = (rest: string) => `
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ ${rest}creates: #[#{ aggregate: "Memo", status: S.Active, id: "'m-' + input.tag" }] })
  Mk(kind: K, tag: string): void;`;
  assert.match(errs(mk('set: #{ kind: "input.kind" }, ')), /Notes?\.Mk: Memo создаётся без обязательного поля «kind» \(значение K\)/);
  // параметр эффекта агента (выражения его не читают) — задаёт: поле пишет код impl/
  assert.doesNotMatch(errs(mk('')), /без обязательного поля «kind»/);
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '4', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('план исполнения: фабрика с отложенными вызовами, снимок, условные вызовы и creates.when — в порядке Go (A01)', async () => {
  const model = COMMON + `@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: -1 })
model Team { id: string; @status status: S; hits: int64; seen: int64; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @guard("self.hits < 0", Invalid) @effect("hits", "self.hits") Reject(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") Put(v: int64): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "q-1", level: 3 })
model Squad { id: string; @status status: S; level: int64; }
@event model Edited { noteId: string; amount: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", v: 0 })
model Note { id: string; @status status: S; v: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "m-1", noteId: "n-1", w: 0 })
model Memo { id: string; @status status: S; noteId: string; w: int64; }
@commands(Memo)
interface Memos {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("w", "1") Touch(): void;
  @by(Actor.Clerk) @factory(#{ id: "'m-' + input.tag" })
  @branch(#{ set: #{ noteId: "'n-1'" }, invokes: #[ #{ command: "source.Reject" }, #{ command: "source.Hit", when: "target.hits > 0" } ], creates: #[#{ aggregate: "Note", status: S.Active, id: "'n-' + input.tag", set: #{ v: "target.hits" } }] })
  Make(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string, tag: string): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @emits(Edited) @eventField(Edited, "amount", "target.hits")
  @branch(#{ invokes: #[ #{ command: "source.Reject" } ] })
  Ev(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "source.Reject" }, #{ command: "source.Hit", when: "target.hits > 0" } ] })
  Wh(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "source.Reject" }, #{ command: "source.Put", args: #{ v: "squad.level" } } ] })
  Arg(@ref(Team, "source") sourceId: string, @ref(Squad, "squad") squadId: string): void;
  @by(Actor.Clerk) @from(S.Active) @effect("v", "target.hits")
  @branch(#{ invokes: #[ #{ command: "source.Reject" } ] })
  Eff(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "source.Reject" } ], creates: #[#{ aggregate: "Memo", status: S.Active, id: "'m-' + input.tag", set: #{ noteId: "self.id", w: "target.hits" } }] })
  Cr(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string, tag: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "source.Reject" } ], creates: #[#{ aggregate: "Memo", status: S.Active, id: "'m-' + input.tag", when: "target.hits == 0", set: #{ noteId: "self.id" } }] })
  Crw(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string, tag: string): void;
}
`;
  const dir = project(model, SCEN('  []'));
  assert.ok(jsonCLI(dir, 'ir').ok);
  const { commandPlan, renderPlan } = await import('./exec-plan.ts');
  const ir = loadIR(join(dir, 'out/model.ir.json'));
  const show = (a: string, c: string) => renderPlan(commandPlan(ir as any, a, c));
  assert.equal(show('Memo', 'Make'), `Memo.Make (фабрика)
  actor — отказ ActorNotAllowed
  input sourceId, targetId — отказ InvalidInput
  factory-id — → self.id
  branch
 ветка #0
  set noteId — видит before; → value noteId
  assign — → noteId, status = Active
  create#0 Note — видит new; читает target; → Note#0: id, v; отказ NotFound
  check-created#0 Note — отказ invariant:Note
  snapshot — до вызовов target (до первого вызова); отказ NotFound
 завершение
  check-self — отказ invariant:Memo
  save-self — → создать Memo; отказ AlreadyExists
  invoke#0 source.Reject (ветка #0, после записи) — видит new; читает source; → Team.Reject; отказ NotFound | call:Team.Reject
  invoke#1 source.Hit (ветка #0, после записи) — если target.hits > 0; видит new; читает source, target; → Team.Hit; отказ NotFound | call:Team.Hit
  save-created — → созданные по порядку; отказ AlreadyExists | unique`);
  assert.equal(show('Note', 'Wh'), `Note.Wh
  load — → self; отказ NotFound
  actor — отказ ActorNotAllowed
  input sourceId, targetId — отказ InvalidInput
  status Active — отказ NotDecided
  branch
 ветка #0
  invoke-when#1 source.Hit — видит before; читает target; → call#1; отказ NotFound
  invoke#0 source.Reject — видит before; читает source; → Team.Reject; отказ NotFound | call:Team.Reject
  invoke#1 source.Hit — если target.hits > 0; видит before; читает source; → Team.Hit; отказ NotFound | call:Team.Hit
  assign — → —
 завершение
  check-self — отказ invariant:Note
  save-self — → сохранить Note
  save-created — → созданные по порядку; отказ AlreadyExists | unique`);
  assert.equal(show('Note', 'Crw'), `Note.Crw
  load — → self; отказ NotFound
  actor — отказ ActorNotAllowed
  input sourceId, targetId — отказ InvalidInput
  status Active — отказ NotDecided
  branch
 ветка #0
  create-when#0 Memo — видит before; читает target; → doCreate#0; отказ NotFound
  create#0 Memo — если target.hits == 0; видит before; → Memo#0: id, noteId
  check-created#0 Memo — если target.hits == 0; отказ invariant:Memo
  invoke#0 source.Reject — видит before; читает source; → Team.Reject; отказ NotFound | call:Team.Reject
  assign — → —
 завершение
  check-self — отказ invariant:Note
  save-self — → сохранить Note
  save-created — → созданные по порядку; отказ AlreadyExists | unique`);
});

test('фабрика: занятый id — при записи нового агрегата, после проверок и постусловий, как в Go (R18)', () => {
  const model = COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0 })
model Team { id: string; @status status: S; hits: int64; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @guard("self.hits < 0", Invalid) @effect("hits", "self.hits") Reject(): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "m-1", w: 0 })
model Memo { id: string; @status status: S; w: int64; }
@commands(Memo)
interface Memos {
  @by(Actor.Clerk) @factory(#{ id: "'m-' + input.tag" })
  @ensures("small", "result.w < 5")
  @branch(#{ set: #{ w: "input.w" }, invokes: #[ #{ command: "source.Reject" } ] })
  Make(@ref(Team, "source") sourceId: string, tag: string, w: int64): void;
}
`;
  const sc = (id: string, hits: number, w: number, then: string) =>
    ` - id: ${id}\n   section: s\n   title: ${id}\n   given: {Team: {id: t-1, status: Active, hits: ${hits}}, Memo: {id: m-a, status: Active, w: 0}}\n   when: {Make: {sourceId: t-1, tag: a, w: ${w}}, by: Clerk}\n   then: ${then}\n`;
  // занятый id и нарушенное постусловие: раньше check давал AlreadyExists, Go — нарушение
  const bad = project(model, SCEN(sc('f/dup-ens', -1, 7, '{error: AlreadyExists}')));
  assert.deepEqual(jsonCLI(bad, 'check').diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.message),
    ['после команды Memo.Make нарушено постусловие small']);
  // занятый id — AlreadyExists раньше отказа вызова (Create — до отложенных вызовов фабрики)
  const dir = project(model, SCEN(sc('f/dup', -1, 3, '{error: AlreadyExists}') + sc('f/dup-call', 1, 3, '{error: AlreadyExists}')));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '4', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('обычная команда: инвариант своей записи и постусловия — до записи созданных (занятый id, уникальность), как в Go (R19)', () => {
  const model = COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "m-1", w: 0 })
model Memo { id: string; @status status: S; w: int64; }
@aggregate @initial(S.Active) @terminal()
@invariant("small", "self.v < 10")
@sample(#{ id: "n-1", v: 0 })
model Note { id: string; @status status: S; v: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @ensures("neg", "result.v < 5")
  @branch(#{ set: #{ v: "input.v" }, creates: #[#{ aggregate: "Memo", status: S.Active, id: "'m-' + input.tag", set: #{ w: "1" } }] })
  Cr(tag: string, v: int64): void;
}
`;
  const sc = (id: string, v: number, then: string) =>
    ` - id: ${id}\n   section: s\n   title: ${id}\n   given: {Note: {id: n-1, status: Active, v: 0}, Memo: {id: m-a, status: Active, w: 0}}\n   when: {Cr: {tag: a, v: ${v}}, by: Clerk}\n   then: ${then}\n`;
  // занятый id созданного вместе с нарушением: раньше check давал AlreadyExists, Go — нарушение
  const bad = project(model, SCEN(sc('c/ens', 7, '{error: AlreadyExists}') + sc('c/inv', 12, '{error: AlreadyExists}')));
  assert.deepEqual(jsonCLI(bad, 'check').diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`).sort(), [
    'c/ens: после команды Note.Cr нарушено постусловие neg',
    'c/inv: ожидалась ошибка AlreadyExists, а Note n-1 нарушает small — в Go команда останавливается на нём',
  ]);
  const dir = project(model, SCEN(sc('c/dup', 3, '{error: AlreadyExists}')));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '4', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('цепочка вызовов, вернувшаяся к своей записи: вложенная видит её до команды, её изменения остаются, как в Go (R20)', () => {
  const model = COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", v: 0, w: 0 })
model Note { id: string; @status status: S; v: int64; w: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", noteId: "n-1" })
model Team { id: string; @status status: S; @ref(Note, "note") noteId: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ v: "self.v + 1" }, invokes: #[ #{ command: "team.Ping" } ] })
  Bump(@ref(Team, "team") teamId: string): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @guard("self.v == 0", Invalid) @effect("w", "self.w + 5") Touch(): void;
}
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "note.Touch" } ] })
  Ping(): void;
}
`;
  // раньше: симулятор — Invalid (вложенная видела v = 1), Go — успех
  const dir = project(model, SCEN(` - id: b/1
   section: s
   title: вложенная видит свою запись до команды
   given: {Note: {id: n-1, status: Active, v: 0, w: 0}, Team: {id: t-1, status: Active, noteId: n-1}}
   when: {Bump: {teamId: t-1}, by: Clerk}
   then: {Note: {v: 1, w: 5}}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '4', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('контроль независим от общего плана: испорченный только Go находит parity (A05)', () => {
  if (!HAS_GO) return;
  const model = COMMON + `@error model Big {}
@error model Fifty {}
@error model Negative {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: 0 })
model Team { id: string; @status status: S; hits: int64; seen: int64; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") Put(v: int64): void;
}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", v: 0 })
model Note { id: string; @status status: S; v: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "source.Hit" }, #{ command: "target.Put", args: #{ v: "target.hits" } } ] })
  Two(@ref(Team, "source") sourceId: string, @ref(Team, "target") targetId: string): void;
  @by(Actor.Clerk) @from(S.Active) @guard("input.v >= 0", Negative) @guard("input.v <= 100", Big)
  @ensures("small", "result.v < 50") @effect("v", "input.v")
  @branch(#{})
  Store(v: int64): void;
  @by(Actor.Clerk) @from(S.Active) @guard("input.a < 10", Big) @guard("input.a != 50", Fifty)
  @branch(#{})
  Pick(a: int64): void;
}
`;
  const dir = project(model, SCEN(` - id: two
   section: s
   title: снимок до вызова
   given: {Note: {id: n-1, status: Active, v: 0}, Team: {id: t-1, status: Active, hits: 0, seen: 7}}
   when: {Two: {sourceId: t-1, targetId: t-1}, by: Clerk}
   then: {Team: {hits: 1, seen: 0}}
 - id: put
   section: s
   title: запись
   given: {Note: {id: n-1, status: Active, v: 0}}
   when: {Store: {v: 3}, by: Clerk}
   then: {Note: {v: 3}}
 - id: pick
   section: s
   title: выбор
   given: {Note: {id: n-1, status: Active, v: 0}}
   when: {Pick: {a: 3}, by: Clerk}
   then: {}
`));
  assert.ok(jsonCLI(dir, 'check').ok);
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const file = join(dir, 'go/domain/note/zz_commands.go'), clean = readFileSync(file, 'utf8');
  const parity = (): string[] => jsonCLI(dir, 'parity', '--cases', '12', '--seed', '27').diagnostics.map((d: any) => d.message as string);
  // без порчи: расхождений исполнителей нет; постусловие нарушают оба (контракт модели) — так и сказано
  const base = parity();
  assert.ok(base.length && base.every(m => /^put \(memory, шаг 1\): нарушено постусловие Note\.Store:small — симулятор и Go согласны/.test(m)), JSON.stringify(base));
  const spoiled = (what: string, edit: (go: string) => string): string[] => {
    const go = edit(clean);
    assert.notEqual(go, clean, what);
    writeFileSync(file, go);
    forgeMark(dir);
    try { return parity().filter((m: string) => !base.includes(m)); } finally { writeFileSync(file, clean); forgeMark(dir); }
  };
  // 1. связь читается после вызова, а не снимком до него
  const after = spoiled('чтение после вызова', go => go.replace('PutInput{V: targetBefore().Hits}', 'PutInput{V: target().Hits}'));
  assert.ok(after.some(m => /^two \(memory, шаг 1\)/.test(m) && /seen/.test(m)), JSON.stringify(after));
  // 2. нарушенное постусловие не останавливает команду
  const ens = spoiled('без остановки по @ensures', go => go.replace(/\t\/\/ @ensures small[^\n]*\n\tif !\(x\.V < 50\) \{\n\t\treturn nil, &specrt\.EnsuresError\{[^\n]*\n\t\}\n/, ''));
  assert.ok(ens.some(m => /^put \(memory, шаг 1\)/.test(m)), JSON.stringify(ens));
  // 3. два отказа — в другом порядке (a = 50 нарушает оба)
  const swap = spoiled('порядок отказов', go => go.replace(
    /(\t\/\/ [^\n]*input\.a < 10\n\tif !\(in\.A < 10\) \{\n\t\treturn nil, ErrBig\n\t\}\n)(\t\/\/ [^\n]*input\.a != 50\n\tif !\(in\.A != 50\) \{\n\t\treturn nil, ErrFifty\n\t\}\n)/, '$2$1'));
  assert.ok(swap.some(m => /^pick \(memory, шаг 1\)/.test(m) && /Big/.test(m) && /Fifty/.test(m)), JSON.stringify(swap));
});

test('контроль независим от общего плана: испорченный план ловит сценарий с явным ожиданием, а не parity (A05)', () => {
  // копия инструментов, в плане которой проверки @guard идут в обратном порядке: симулятор и Go с ней согласны
  const spoil = (rulesToo: boolean) => {
    const tools = mkdtempSync(join(tmpdir(), 'specscript-tools-'));
    dirs.push(tools);
    for (const d of ['bin', 'src', 'scripts', 'runtime', 'templates', 'tsp', 'package.json']) cpSync(join(TOOLS, d), join(tools, d), { recursive: true });
    symlinkSync(join(TOOLS, 'node_modules'), join(tools, 'node_modules'), 'dir');
    const planFile = join(tools, 'src/exec-plan.ts');
    let planSrc = readFileSync(planFile, 'utf8');
    const first = 'prologue.push(...guardOps.filter(o => !early(o)));';
    assert.equal(planSrc.split(first).length, 2);
    planSrc = planSrc.replace(first, 'prologue.push(...guardOps.filter(o => !early(o)).reverse());');
    // ошибка, которой не знают и правила плана (R41): проверка плана ничего не находит
    const check = 'bad = planProblems(ir, p, index);';
    if (rulesToo) { assert.equal(planSrc.split(check).length, 2); planSrc = planSrc.replace(check, 'bad: string[] = [];'); }
    writeFileSync(planFile, planSrc);
    return tools;
  };
  // перестановку проверок находит проверка плана (R41): check и gen останавливаются с описанием
  const caught = join(spoil(false), 'bin/specscript.ts');
  const tools = spoil(true);
  const model = COMMON + `
@error model Big {}
@error model Fifty {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", v: 0 })
model Note { id: string; @status status: S; v: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @guard("input.a < 10", Big) @guard("input.a != 50", Fifty)
  @branch(#{})
  Pick(a: int64): void;
}
`;
  const scen = (then: string) => SCEN(` - id: pick
   section: s
   title: оба отказа — первый по порядку
   given: {Note: {id: n-1, status: Active, v: 0}}
   when: {Pick: {a: 50}, by: Clerk}
   then: ${then}
`);
  const run = (dir: string, bin: string, ...args: string[]) => sh(dir, process.execPath, [bin, ...args]);
  const json = (dir: string, bin: string, ...args: string[]) => JSON.parse(run(dir, bin, ...args, '--json').out);
  const spoiledBin = join(tools, 'bin/specscript.ts');
  // явное ожидание порядка: исправные инструменты — сценарий проходит, испорченный план — check называет расхождение
  const explicit = project(model, scen('{error: Big}'));
  assert.ok(json(explicit, BIN, 'check').ok);
  const stopped = json(explicit, caught, 'check');
  assert.ok(!stopped.ok && stopped.diagnostics.some((d: any) => d.code === 'check.execution' && /план исполнения Note\.Pick построен неверно/.test(d.message) && /пролог: guard#1 раньше guard#0/.test(d.message)), JSON.stringify(stopped.diagnostics));
  const gen = run(explicit, caught, 'gen');
  assert.ok(!gen.ok && /пролог: guard#1 раньше guard#0/.test(gen.out), gen.out);
  const bad = json(explicit, spoiledBin, 'check');
  assert.ok(!bad.ok && bad.diagnostics.some((d: any) => d.scenario === 'pick' && /Big/.test(d.message) && /Fifty/.test(d.message)), JSON.stringify(bad.diagnostics));
  if (!HAS_GO) return;
  // parity с испорченным планом молчит: симулятор и Go исполняют один и тот же план — потому нужен сценарий
  const loose = project(model, scen('{}').replace('then: {}', 'then: {error: Fifty}'));
  assert.ok(json(loose, spoiledBin, 'check').ok);
  assert.ok(run(loose, spoiledBin, 'gen').ok);
  assert.ok(sh(join(loose, 'go'), 'go', ['mod', 'tidy']).ok);
  const p = json(loose, spoiledBin, 'parity', '--cases', '12', '--seed', '27');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('mutate --go: упавший TestA не делает обнаружением мутацию, на которой TestB завершил процесс (R38)', () => {
  if (!HAS_GO) return;
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1" })
model Note { id: string; @status status: S; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus Touch(): void; }
`, SCEN(` - id: t
   section: s
   title: t
   given: {Note: {id: n-1, status: Active}}
   when: {Touch: {}, by: Clerk}
   then: {}
`));
  // одна мутация Go: A > 1 → A >= 1; на ней TestA падает, TestB выходит из процесса
  writeFileSync(join(dir, 'go/impl/big.go'), 'package impl\n\nvar A = 1\n\nfunc Big() bool {\n\tif A > 1 {\n\t\treturn true\n\t}\n\treturn false\n}\n');
  writeFileSync(join(dir, 'go/impl/big_test.go'), 'package impl\n\nimport (\n\t"os"\n\t"testing"\n)\n\n' +
    'func TestA(t *testing.T) {\n\tif Big() {\n\t\tt.Fatal("big")\n\t}\n}\n\nfunc TestB(t *testing.T) {\n\tif Big() {\n\t\tos.Exit(2)\n\t}\n}\n');
  writeFileSync(join(dir, 'mutations.yaml'), 'known: []\n');
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const ids = (doc: any) => doc.result.mutations.map((m: any) => `${m.id}: ${m.status}`);
  for (const args of [[], ['--record']]) {
    const doc = jsonCLI(dir, 'mutate', '--go', ...args);
    const summary = doc.result.summary;
    assert.equal(doc.ok, false, JSON.stringify(doc));
    assert.ok(doc.diagnostics.some((d: any) => d.code === 'mutate.environment' && /не завершён TestB/.test(d.message)), JSON.stringify(doc.diagnostics));
    assert.equal(summary.errors, 1, JSON.stringify(summary));
    assert.equal(summary.killed, 0, JSON.stringify(ids(doc)));
  }
  assert.equal(readFileSync(join(dir, 'mutations.yaml'), 'utf8'), 'known: []\n');
});

test('нарушенный инвариант у вызванной команды на любой глубине не теряется: check, diff, parity — как Go (R26)', () => {
  const model = (inv: boolean) => COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
${inv ? '@invariant("small", "self.qty < 5")' : ''}
@sample(#{ id: "b-1", qty: 0 })
model Box { id: string; @status status: S; qty: int64; }
@aggregate @initial(S.Active) @terminal()
${inv ? '@invariant("small", "self.w < 5")' : ''}
@sample(#{ id: "n-1", w: 0 })
model Note { id: string; @status status: S; w: int64; }
@aggregate @initial(S.Active) @terminal()
${inv ? '@invariant("low", "self.n < 5")' : ''}
@sample(#{ id: "t-1", noteId: "n-1", ok: false, n: 0 })
model Team { id: string; @status status: S; @ref(Note, "note") noteId: string; ok: boolean; n: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "g-1", teamIds: #[], ok: false })
model Group { id: string; @status status: S; @refs(Team, "teams") teamIds: string[]; ok: boolean; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ creates: #[ #{ aggregate: "Box", status: S.Active, set: #{ qty: "7" } } ], invokes: #[ #{ command: "team.Reject" } ] })
  Pack(@ref(Team, "team") teamId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "team.Push" }, #{ command: "team.Reject" } ] })
  One(@ref(Team, "team") teamId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "team.Ping" }, #{ command: "team.Reject" } ] })
  Two(@ref(Team, "team") teamId: string): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("w", "self.w + 5") Touch(): void;
}
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "note.Touch" } ] })
  Ping(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("n", "self.n + 5") Push(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @guard("self.ok", Invalid) Reject(): void;
}
@commands(Group)
interface Groups {
  @by(Actor.Clerk) @factory(#{ id: "'g-' + input.tag" })
  @branch(#{ to: S.Active, set: #{ ok: "false" }, invokes: #[ #{ command: "team.Push" }, #{ command: "team.Reject" } ] })
  Make(tag: string, @ref(Team, "team") teamId: string): void;
  @by(Actor.Clerk) @from(S.Active) @guard("!self.ok", Invalid)
  @branch(#{ invokesEach: #[ "teams.Push", "teams.Reject" ] })
  Each(): void;
}
`;
  const given = '{Note: {id: n-1, status: Active, w: 0}, Team: [{id: t-1, status: Active, noteId: n-1, ok: false, n: 0}, {id: t-2, status: Active, noteId: n-1, ok: false, n: -9}], Group: {id: g-1, status: Active, teamIds: [t-2, t-1], ok: false}}';
  const sc = (id: string, when: string) => ` - id: ${id}\n   section: s\n   title: ${id}\n   given: ${given}\n   when: ${when}\n   then: {error: Invalid}\n`;
  const scen = SCEN(sc('d0', '{Pack: {teamId: t-1}, by: Clerk}') + sc('d1', '{One: {teamId: t-1}, by: Clerk}') + sc('d2', '{Two: {teamId: t-1}, by: Clerk}') +
    sc('factory', '{Make: {tag: a, teamId: t-1}, by: Clerk}') + sc('each', '{Each: {}, on: g-1, by: Clerk}'));
  // без инвариантов — Invalid (отказ Reject) во всех пяти: сценарии верны
  const plain = project(model(false), scen);
  assert.ok(jsonCLI(plain, 'check').ok);
  // diff: остановка на инварианте — не результат для сравнения; причина, сторона и нарушение — в skipped, в обе стороны
  // (раньше добавление инварианта давало compared без изменений)
  const git = (...args: string[]) => assert.ok(sh(plain, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]).ok);
  const tsp = join(plain, 'tsp/main.tsp'), without = readFileSync(tsp, 'utf8');
  const withInv = without.replace(model(false), model(true));
  git('init', '-q');
  for (const [base, next, side] of [[without, withInv, 'текущая модель'], [withInv, without, 'база']]) {
    writeFileSync(tsp, base);
    assert.ok(specscript(plain, 'ir').ok);
    git('add', '-f', 'out/model.ir.json'); git('commit', '-qm', side);
    writeFileSync(tsp, next);
    const o = jsonCLI(plain, 'diff', '--base', 'HEAD').result.observations;
    assert.equal(o.compared, 0, JSON.stringify(o));
    assert.deepEqual(o.changed, []);
    assert.deepEqual(o.skipped.map((x: any) => x.scenario).sort(), ['d0', 'd1', 'd2', 'each', 'factory']);
    assert.match(o.skipped.find((x: any) => x.scenario === 'd2').reason, new RegExp(`^${side}: Note n-1 нарушает small — в Go команда останавливается на нём$`));
  }
  const dir = project(model(true), scen);
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  // раньше check принимал error: Invalid во всех, кроме d0; Go — нарушение
  const ck = jsonCLI(dir, 'check');
  assert.deepEqual(ck.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`).sort(), [
    'd0: ожидалась ошибка Invalid, а созданный Box нарушает small — в Go команда останавливается на нём',
    'd1: ожидалась ошибка Invalid, а Team t-1 нарушает low — в Go команда останавливается на нём',
    'd2: ожидалась ошибка Invalid, а Note n-1 нарушает small — в Go команда останавливается на нём',
    'each: ожидалась ошибка Invalid, а Team t-1 нарушает low — в Go команда останавливается на нём',
    'factory: ожидалась ошибка Invalid, а Team t-1 нарушает low — в Go команда останавливается на нём',
  ]);
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  // parity: отказ (текст Go) и откат — как в Go; остаётся только нарушение контракта модели, на каждом стенде
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  const want = ['d0', 'd1', 'd2', 'each', 'factory'].flatMap(id => (pg ? ['memory', 'postgres'] : ['memory']).map(b => `${id} ${b}`)).sort();
  const got = p.diagnostics.map((d: any) => /^(\w+) \((\w+), шаг 1\) invariant: "выполнен" → "(Box\.small|Team\.low|Note\.small)"$/.exec(d.message)).filter(Boolean).map((m: any) => `${m[1]} ${m[2]}`);
  assert.deepEqual([...new Set(got)].sort(), want, JSON.stringify(p.diagnostics.map((d: any) => d.message)));
  assert.equal(p.diagnostics.length, got.length, JSON.stringify(p.diagnostics.map((d: any) => d.message)));
});

test('статус своей записи после вложенных вызовов: без to — тот, что задала вложенная команда, с to — явный, как в Go (R27)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active, Done, Held }
@aggregate @initial(S.Active) @terminal(S.Done, S.Held)
@sample(#{ id: "n-1", w: 0 })
model Note { id: string; @status status: S; w: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", noteId: "n-1" })
model Team { id: string; @status status: S; @ref(Note, "note") noteId: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ w: "self.w + 1" }, invokes: #[ #{ command: "team.Ping" } ] })
  Bump(@ref(Team, "team") teamId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ to: S.Held, invokes: #[ #{ command: "team.Ping" } ] })
  Hold(@ref(Team, "team") teamId: string): void;
  @by(Actor.System) @internalCommand @from(S.Active) @to(S.Done) @effect("w", "10") Touch(): void;
}
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active, S.Done, S.Held)
  @branch(#{ invokes: #[ #{ command: "note.Touch" } ] })
  Ping(): void;
}
`;
  const given = '{Note: {id: n-1, status: Active, w: 0}, Team: {id: t-1, status: Active, noteId: n-1}}';
  // раньше симулятор возвращал Active (статус до команды), Go — Done
  const dir = project(model, SCEN(` - id: bump
   section: s
   title: без to — статус вложенной; поле — set внешней поверх
   given: ${given}
   when: {Bump: {teamId: t-1}, by: Clerk}
   then: {Note: {status: Done, w: 1}}
 - id: hold
   section: s
   title: явный переход — поверх вложенной
   given: ${given}
   when: {Hold: {teamId: t-1}, by: Clerk}
   then: {Note: {status: Held, w: 10}}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('чтение до первого вызова: необязательное поле — если задано, только для цикла — если он не пуст; Go собирается (R21, R22)', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: 0 })
model Team { id: string; @status status: S; hits: int64; seen: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", teamId: "t-1", teamIds: #[], otherIds: #[] })
model Note { id: string; @status status: S; @ref(Team, "team") teamId: string; @ref(Team, "opt") optId?: string;
  @refs(Team, "teams") teamIds: string[]; @refs(Team, "others") otherIds: string[]; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") Put(v: int64): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "teams.Put", args: #{ v: "self.team.hits" } } ] })
  Loop(): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ "teams.Hit", #{ command: "others.Put", args: #{ v: "self.team.hits" } } ] })
  Loop2(): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "other.Hit" }, #{ command: "other.Put", args: #{ v: "has(self.optId) ? self.opt.hits : 0" } } ] })
  Opt(@ref(Team, "other") otherId: string): void;
}
`;
  const t = (id: string, hits = 3) => `{id: ${id}, status: Active, hits: ${hits}, seen: 9}`;
  const sc = (id: string, note: string, teams: string, when: string, then: string) =>
    ` - id: ${id}\n   section: s\n   title: ${id}\n   given: {Note: {id: n-1, status: Active, ${note}}, Team: [${teams}]}\n   when: ${when}\n   then: ${then}\n`;
  const scen = SCEN(
    // R22: пустой цикл — связь, которую читает только он, не читается; раньше Go — NotFound, симулятор — успех
    sc('empty', 'teamId: t-9, teamIds: [], otherIds: []', '', '{Loop: {}, by: Clerk}', '{}') +
    sc('two', 'teamId: t-1, teamIds: [t-1, t-2], otherIds: []', `${t('t-1')}, ${t('t-2', 5)}`, '{Loop: {}, by: Clerk}', '{Team: [{id: t-1, seen: 3}, {id: t-2, seen: 3}]}') +
    // два цикла: связь читает второй; запись, меняемая первым, — та же (непустой цикл при отсутствующей записи не задать:
    // given с Team, но без Team по teamId, отклоняет проверка given)
    sc('loop2-same', 'teamId: t-1, teamIds: [t-1], otherIds: [t-1]', t('t-1'), '{Loop2: {}, by: Clerk}', '{Team: {id: t-1, hits: 4, seen: 3}}') +
    // R21: необязательное поле — до первого вызова, если задано; раньше Go не собирался (*string в загрузчик)
    sc('opt-none', 'teamId: t-1, teamIds: [], otherIds: []', t('t-1'), '{Opt: {otherId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 4, seen: 0}}') +
    sc('opt-same', 'teamId: t-1, optId: t-1, teamIds: [], otherIds: []', t('t-1'), '{Opt: {otherId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 4, seen: 3}}'));
  const dir = project(model, scen);
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('вызов по связи-полю на цель заготовки Postgres: неполный given, а не NotFound; по параметру — NotFound (R25)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal() @idKey("uuid", #{ surrogate: true })
@sample(#{ id: "team_1", hits: 0 })
model Team { id: string; @status status: S; hits: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "1", teamId: "team_1", teamIds: #[], on: false })
model Note { id: string; @status status: S; @ref(Team, "team") teamId: string; @refs(Team, "teams") teamIds: string[]; on: boolean; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @branch(#{ invokes: #[ #{ command: "team.Hit" } ] }) Always(): void;
  @by(Actor.Clerk) @from(S.Active) @branch(#{ invokes: #[ #{ command: "team.Hit", when: "self.on" } ] }) Maybe(): void;
  @by(Actor.Clerk) @from(S.Active) @branch(#{ invokesEach: #[ "teams.Hit" ] }) Each(): void;
  @by(Actor.Clerk) @from(S.Active) @branch(#{ invokes: #[ #{ command: "other.Hit" } ] }) Param(@ref(Team, "other") otherId: string): void;
}
`;
  const note = (team: string, list: string) => `Note: {id: "1", status: Active, teamId: ${team}, teamIds: [${list}], on: false}`;
  const sc = (id: string, given: string, when: string, then: string) => ` - id: ${id}\n   section: s\n   title: ${id}\n   given: {${given}}\n   when: ${when}\n   then: ${then}\n`;
  const profile = (dir: string) => writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres, keys: bigint }\napi: { kind: http }\n');
  // Team нет в given: Postgres подставит заготовку — check сообщает неполный given; раньше обещал NotFound, а Go — успех
  const bad = project(model, SCEN(sc('always', note('team_9', ''), '{Always: {}, by: Clerk}', '{error: NotFound}') +
    sc('each', `${note('team_1', 'team_9')}, Team: {id: team_1, status: Active, hits: 0}`, '{Each: {}, by: Clerk}', '{error: NotFound}')));
  profile(bad);
  const stub = /^ожидалась ошибка NotFound, модель даёт в given нет Team team_9 \(нужен связи «teams?»\): в Postgres на его месте — запись-заготовка/;
  const errs = jsonCLI(bad, 'check').diagnostics.filter((d: any) => d.severity === 'error');
  assert.deepEqual(errs.map((d: any) => d.scenario).sort(), ['always', 'each'], JSON.stringify(errs));
  assert.ok(errs.every((d: any) => stub.test(d.message)), JSON.stringify(errs));
  // ложное условие — запись не читается; Team в given — успех; по параметру — настоящее NotFound (заготовки нет)
  const dir = project(model, SCEN(sc('maybe', note('team_9', ''), '{Maybe: {}, by: Clerk}', '{}') +
    sc('present', `${note('team_9', 'team_9')}, Team: {id: team_9, status: Active, hits: 0}`, '{Always: {}, by: Clerk}', '{Team: {hits: 1}}') +
    sc('param', `${note('team_1', '')}, Team: {id: team_1, status: Active, hits: 0}`, '{Param: {otherId: team_9}, by: Clerk}', '{error: NotFound}')));
  profile(dir);
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!process.env.SPEC_PG_URL || !HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', '--postgres', '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('parity и explore: список членства без pos хранится множеством — в Postgres сравнивается без порядка, с pos — по порядку (#4)', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "clinic-1", vetIds: #[], nurseIds: #[], note: "" })
model Clinic { id: string; @status status: S; vetIds: string[]; nurseIds: string[]; note: string; }
@commands(Clinic)
interface Clinics {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!(input.staffId in self.vetIds)", HasUsers) @effect("vetIds", "self.vetIds + [input.staffId]") AddVet(staffId: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("note", "self.nurseIds[0]") First(): void;
}
@views(Clinic)
interface ClinicViews { @by(Actor.Clerk) @filter("true") @orderBy("id") Clinics(): Clinic[]; }
`;
  // строки членов появляются по спискам: vet-2, vet-1, vet-3 — у медсестёр в Postgres порядок другой, чем в given
  const given = 'Clinic: {id: clinic-1, status: Active, vetIds: [vet-2, vet-1], nurseIds: [vet-3, vet-1], note: ""}';
  const head = (id: string) => ` - id: ${id}\n   section: s\n   title: ${id}\n   given: {${given}}\n`;
  const same = `${head('add')}   when: {AddVet: {staffId: vet-0}, by: Clerk}\n   then: {}\n${head('list')}   query: {Clinics: {}, by: Clerk}\n   then: {ids: [clinic-1]}\n` +
    `${head('open')}   read: {Clinic: clinic-1, by: Clerk}\n   then: {Clinic: {status: Active}}\n` +
    `${head('steps')}   steps:\n    - {when: {AddVet: {staffId: vet-0}, by: Clerk}, then: {}}\n    - {query: {Clinics: {}, by: Clerk}, then: {ids: [clinic-1]}}\n`;
  const first = `${head('first')}   when: {First: {}, by: Clerk}\n   then: {}\n`;
  const make = (body: string, pos: boolean) => {
    const dir = project(model, SCEN(body));
    writeFileSync(join(dir, 'profile.yaml'), `project: { name: t, module: specdev/t, model: tsp/main.tsp }
storage:
  kind: postgres
  tables:
    Clinic: { members: { table: clinic_staff, column: staff_id, roles: { table: clinic_staff_role, pos: ${pos} }, fields: { vetIds: Vet, nurseIds: Nurse } } }
api: { kind: http }
`);
    const ck = jsonCLI(dir, 'check');
    assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
    return dir;
  };
  const dir = make(same + first, false), exact = make(same + first, true);
  if (!process.env.SPEC_PG_URL || !HAS_GO) return;
  const build = (d: string) => {
    assert.ok(specscript(d, 'gen').ok);
    assert.ok(specscript(d, 'evolve', '--write', 'init').ok);
    assert.ok(sh(join(d, 'go'), 'go', ['mod', 'tidy']).ok);
  };
  build(dir);
  const p = jsonCLI(dir, 'parity', '--postgres', '--include-reads');
  // остаётся только настоящая разница: модель взяла первого из списка, а порядок не хранится; в памяти расхождений нет
  assert.deepEqual(p.result.failures.map((f: any) => [f.scenario, f.backend, f.path]), [['first', 'postgres', 'states.Clinic.clinic-1.note']], JSON.stringify(p.diagnostics));
  const e = jsonCLI(dir, 'explore', '--postgres', '--scenario', 'add', '--depth', '1');
  assert.deepEqual(e.result.findings.filter((f: any) => /vetIds|nurseIds/.test(f.guarantee.id)), [], JSON.stringify(e.result.findings));
  build(exact);
  const q = jsonCLI(exact, 'parity', '--postgres', '--include-reads');
  assert.ok(q.ok, JSON.stringify(q.diagnostics));
});

test('copy и set в необязательный список и Record<unknown> — допустимы и собираются; строка в string? — только set (R23)', () => {
  const model = (copyTitle: boolean) => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1" })
model Box { id: string; @status status: S; tags?: string[]; meta?: Record<unknown>; title?: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", tags: #[], meta: #{}, title: "" })
model Note { id: string; @status status: S; tags: string[]; meta: Record<unknown>; title: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ tags: "self.tags + ['z']" }, creates: #[ #{ aggregate: "Box", status: S.Active, copy: #["tags", "meta"${copyTitle ? ', "title"' : ''}] } ] })
  Copy(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @creates(Box, S.Active, #{ set: #{ tags: "self.tags", meta: "self.meta", title: "self.title" } })
  Put(): void;
}
`;
  // отрицательный контроль: string → string? через copy по-прежнему ошибка модели
  const bad = specscript(project(model(true), SCEN('  []')), 'check');
  assert.ok(!bad.ok && /copy title: Note\.title обязательное, а Box\.title — необязательное: задайте его в creates\.set/.test(bad.out), bad.out);
  const note = (tags: string, meta: string) => `Note: {id: n-1, status: Active, tags: ${tags}, meta: ${meta}, title: x}`;
  const sc = (id: string, given: string, cmd: string, then: string) => ` - id: ${id}\n   section: s\n   title: ${id}\n   given: {${given}}\n   when: {${cmd}: {}, by: Clerk}\n   then: ${then}\n`;
  // раньше: copy — ошибка модели (с 1.7.2), set из подсказки — несобираемый Go (*map[string]any в map[string]any)
  const dir = project(model(false), SCEN(
    sc('copy-full', note('[a, b]', '{k: 1}'), 'Copy', '{Note: {tags: [a, b, z]}, created: {Box: {tags: [a, b], meta: {k: 1}}}}') +
    sc('set-full', note('[a]', '{k: 2}'), 'Put', '{created: {Box: {tags: [a], meta: {k: 2}, title: x}}}')));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  // пустые значения: [] и {} в необязательном поле — «нет значения», как в Go (R42)
  writeFileSync(join(dir, 'spec/empty.scenarios.yaml'), SCEN(sc('copy-empty', note('[]', '{}'), 'Copy', '{Note: {tags: [z]}, created: {Box: {}}}') + sc('set-empty', note('[]', '{}'), 'Put', '{created: {Box: {title: x}}}')));
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('обязательное поле созданной записи заполняет хук: одноимённый параметр в CEL у команды с хуком допустим, без хука — R17 (R24)', () => {
  const model = (hook: boolean) => COMMON + `
@error model Invalid {}
enum K { A, B }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", kind: K.A, title: "x", teamId: "t-1" })
model Note { id: string; @status status: S; kind: K; title: string; @ref(Team, "team") teamId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1" })
model Team { id: string; @status status: S; }
@commands(Team)
interface Teams {
  @by(Actor.Clerk) @from(S.Active) @guard("input.kind != 'B'", Invalid) @guard("input.teamId != ''", Invalid)
  @branch(#{ creates: #[ #{ aggregate: "Note", status: S.Active, when: "input.kind == 'A'"${hook ? '' : ', set: #{ title: "input.title" }'} } ] })
  Mk(kind: K, title: string, teamId: string): void;
}
`;
  const scen = SCEN(` - id: mk
   section: s
   title: хук заполняет вид
   given: {Team: {id: t-1, status: Active}}
   when: {Mk: {kind: A, title: x, teamId: t-1}, by: Clerk}
   then: {created: {Note: {kind: A, title: x, teamId: t-1}}}
`);
  // без хука (title — в CEL, параметров агента нет): kind и teamId никто не пишет — ошибка модели R17, как раньше
  const bare = specscript(project(model(false), scen), 'check');
  assert.ok(!bare.ok && /Team\.Mk: Note создаётся без обязательного поля «kind»/.test(bare.out), bare.out);
  // с хуком (title — параметр агента): раньше та же ошибка (с 1.7.4), в 1.7.3 — работало
  const dir = project(model(true), scen);
  const hookGo = (kind: boolean) => 'package impl\n\nimport "specdev/t/domain"\n\nfunc Effects() domain.Effects { return domain.Effects{Team: teamEffects{}} }\n\ntype teamEffects struct{}\n\n' +
    `func (teamEffects) Mk(x *domain.Team, created *domain.Note, in domain.MkInput) error {\n\tif created == nil {\n\t\treturn nil\n\t}\n${kind ? '\tcreated.Kind = in.Kind\n' : ''}\tcreated.Title = in.Title\n\tcreated.TeamID = in.TeamID\n\treturn nil\n}\n`;
  writeFileSync(join(dir, 'go/impl/effects.go'), hookGo(true));
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  // хук не заполнил обязательное поле — Go отказывает проверкой созданного (enum-kind)
  writeFileSync(join(dir, 'go/impl/effects.go'), hookGo(false));
  const r = sh(join(dir, 'go'), 'go', ['test', '-count=1', './tests/']);
  assert.ok(!r.ok && /Note: нарушен инвариант enum-kind/.test(r.out), r.out);
});

test('команды повтора mutate --only работают в zsh и Bash: id с [ ] и # — в кавычках (R39)', () => {
  if (!HAS_GO) return;
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1" })
model Note { id: string; @status status: S; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus Touch(): void; }
`, SCEN(` - id: t
   section: s
   title: t
   given: {Note: {id: n-1, status: Active}}
   when: {Touch: {}, by: Clerk}
   then: {}
`));
  // две func init() — id init[1]#0 и init[2]#0 (R13); тесты их не замечают — обе выживают
  writeFileSync(join(dir, 'go/impl/init.go'), 'package impl\n\nvar a, b int\n\nfunc init() {\n\tif a > 1 {\n\t\ta = 0\n\t}\n}\n\nfunc init() {\n\tif b < 2 {\n\t\tb = 0\n\t}\n}\n');
  assert.ok(specscript(dir, 'gen').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  const ids = ['go-cmp:impl/init.go:init[1]#0', 'go-cmp:impl/init.go:init[2]#0'];
  // выданную команду — в оболочку как есть (npx specscript — эти инструменты), с --json; выбраны ровно запрошенные
  const runIn = (shell: string, args: string[], cmd: string) => {
    const line = cmd.replace('npx specscript', `${process.execPath} '${BIN}'`) + ' --json';
    const r = spawnSync(shell, [...args, line], { cwd: dir, encoding: 'utf8' });
    assert.ok(r.stdout.trim().startsWith('{'), `${shell}: ${line}\n${r.stdout}${r.stderr}`);
    return JSON.parse(r.stdout).result.mutations.map((m: any) => m.id).sort();
  };
  const shells = ([['zsh', ['-f', '-c']], ['bash', ['-c']]] as [string, string[]][]).filter(([s]) => spawnSync(s, ['-c', 'true']).status === 0);
  // весь набор по --only: replay в JSON
  const all = jsonCLI(dir, 'mutate', '--go', '--only', ids.join(','));
  assert.deepEqual(all.result.mutations.map((m: any) => m.id).sort(), ids);
  assert.equal(all.result.replay, `npx specscript mutate --go --only '${ids.join(',')}'`);
  for (const [sh_, a] of shells) assert.deepEqual(runIn(sh_, a, all.result.replay), ids, sh_);
  // по одной: строка «повтор:» из mutate-check.mjs (выжившие не из mutations.yaml)
  const report = join(dir, 'mutate.json');
  writeFileSync(report, JSON.stringify(all));
  const check = spawnSync(process.execPath, [join(TOOLS, 'scripts/mutate-check.mjs'), report, '.', '1', 'go'], { cwd: dir, encoding: 'utf8' });
  const replays = [...check.stdout.matchAll(/повтор: \(cd \. && (.+)\)$/gm)].map(m => m[1]);
  assert.equal(replays.length, 2, check.stdout);
  for (const [i, cmd] of replays.entries()) {
    assert.equal(cmd, `npx specscript mutate --only '${ids[i]}' --go`);
    for (const [sh_, a] of shells) assert.deepEqual(runIn(sh_, a, cmd), [ids[i]], sh_);
  }
});

test('пустой список и Record<unknown> в необязательном поле — «нет значения», как в Go: запись, given, has() (R42)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", seen: false })
model Box { id: string; @status status: S; tags?: string[]; meta?: Record<unknown>; seen: boolean; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", tags: #[], meta: #{} })
model Note { id: string; @status status: S; tags: string[]; meta: Record<unknown>; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @creates(Box, S.Active, #{ copy: #["tags", "meta"], set: #{ seen: "false" } })
  Copy(): void;
}
@commands(Box)
interface Boxes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ seen: "has(self.tags) || has(self.meta)" } })
  Look(): void;
}
`, SCEN(['[]', '[a]'].map((tags, i) => ` - id: look-${i}
   section: s
   title: look ${tags}
   given: {Box: {id: b-1, status: Active, tags: ${tags}, meta: {}, seen: ${!i}}}
   when: {Look: {}, by: Clerk}
   then: {Box: {seen: ${!!i}}}
`).join('') + ` - id: copy-empty
   section: s
   title: copy empty
   given: {Note: {id: n-1, status: Active, tags: [], meta: {}}}
   when: {Copy: {}, by: Clerk}
   then: {created: {Box: {seen: false}}}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  // ожидание пустого значения — расходится с моделью: она даёт «нет значения» (раньше — проходило, а Go падал)
  writeFileSync(join(dir, 'spec/bad.scenarios.yaml'), SCEN(` - id: copy-bad
   section: s
   title: copy bad
   given: {Note: {id: n-1, status: Active, tags: [], meta: {}}}
   when: {Copy: {}, by: Clerk}
   then: {created: {Box: {tags: []}}}
`));
  const bad = specscript(dir, 'check');
  assert.ok(!bad.ok && /copy-bad/.test(bad.out) && /Box\.tags/.test(bad.out), bad.out);
  rmSync(join(dir, 'spec/bad.scenarios.yaml'));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('аргументы вызовов — по записи до команды, даже если вложенная команда уже изменила её: число, список, вложенное значение; invokes и invokesEach; @ensures (R28)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
model Box { n: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", w: 0, tags: #[], box: #{ n: 0 } })
model Note { id: string; @status status: S; w: int64; tags: string[]; box: Box; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", noteId: "n-1", seen: 0, cnt: 0, bn: 0 })
model Team { id: string; @status status: S; @ref(Note, "note") noteId: string; seen: int64; cnt: int64; bn: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @ensures("moved", "result.w == self.w + 5 && size(result.tags) == size(self.tags) + 1 && result.box.n == self.box.n + 1")
  @branch(#{ invokes: #[ #{ command: "team.Ping" }, #{ command: "team.Put", args: #{ v: "self.w", k: "size(self.tags)", b: "self.box.n" } } ] })
  Bump(@ref(Team, "team") teamId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "teams.Ping" }, #{ command: "teams.Put", args: #{ v: "self.w", k: "size(self.tags)", b: "self.box.n" } } ] })
  BumpAll(@refs(Team, "teams") teamIds: string[]): void;
  @by(Actor.System) @internalCommand @from(S.Active)
  @branch(#{ set: #{ w: "self.w + 5", tags: "self.tags + ['t']", box: "{'n': self.box.n + 1}" } })
  Touch(): void;
}
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "note.Touch" } ] })
  Ping(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") @effect("cnt", "input.k") @effect("bn", "input.b") Put(v: int64, k: int64, b: int64): void;
}
`;
  // Bump: team.Ping вызывает note.Touch (эта же запись: w + 5, tags + t, box.n + 1), затем team.Put(self.…) — значения
  // до команды; раньше Go читал изменённую запись (seen 5, cnt 2, bn 3), симулятор — прежнюю
  const dir = project(model, SCEN(` - id: bump
   section: s
   title: аргументы по записи до команды
   given: {Note: {id: n-1, status: Active, w: 0, tags: [a], box: {n: 2}}, Team: {id: t-1, status: Active, noteId: n-1, seen: 9, cnt: 9, bn: 9}}
   when: {Bump: {teamId: t-1}, by: Clerk}
   then: {Note: {w: 5, tags: [a, t], box: {n: 3}}, Team: {seen: 0, cnt: 1, bn: 2}}
 - id: bump-all
   section: s
   title: цикл — аргументы по записи до команды
   given: {Note: {id: n-1, status: Active, w: 0, tags: [a], box: {n: 2}}, Team: {id: t-1, status: Active, noteId: n-1, seen: 9, cnt: 9, bn: 9}}
   when: {BumpAll: {teamIds: [t-1]}, by: Clerk}
   then: {Note: {w: 5, tags: [a, t], box: {n: 3}}, Team: {seen: 0, cnt: 1, bn: 2}}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('связь, которую читают выражения после первого вызова, — до него, если её запись может изменить вызов: путь через self, через другую запись, список; вложенные команды (R29)', async () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: 0, last: 0 })
model Team { id: string; @status status: S; hits: int64; seen: int64; last: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "g-1", teamId: "t-1" })
model Group { id: string; @status status: S; @ref(Team, "team") teamId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", memberIds: #[], n: 0 })
model Note { id: string; @status status: S; @ref(Team, "team") teamId?: string; @ref(Group, "group") groupId?: string; @refs(Team, "members") memberIds: string[]; n: int64; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") @effect("last", "input.w") Put(v: int64, w: int64): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ when: "has(self.teamId)", invokes: #[ #{ command: "team.Hit" }, #{ command: "team.Put", args: #{ v: "self.team.hits", w: "has(self.groupId) ? self.group.team.hits : -1" } } ] })
  @branch(#{ when: "!has(self.teamId)", set: #{ n: "1" } })
  Go(): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "tm.Hit" }, #{ command: "tm.Put", args: #{ v: "grp.team.hits", w: "tm.hits" } } ] })
  Chain(@ref(Group, "grp") grpId: string, @ref(Team, "tm") tmId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "members.Hit" }, #{ command: "members.Put", args: #{ v: "self.members[0].hits", w: "item.hits" } } ] })
  Each(): void;
}
`;
  // раньше Go читал self.team, self.group.team, grp.team и self.members после Hit (seen 1 вместо 0), симулятор — до команды;
  // item — запись цикла, она текущая (last — после Hit)
  const dir = project(model, SCEN(` - id: go-same
   section: s
   title: self.team и self.group.team — та же запись, что меняет Hit
   given: {Note: {id: n-1, status: Active, teamId: t-1, groupId: g-1, memberIds: [], n: 0}, Group: {id: g-1, status: Active, teamId: t-1}, Team: {id: t-1, status: Active, hits: 0, seen: 9, last: 9}}
   when: {Go: {}, by: Clerk}
   then: {Team: {hits: 1, seen: 0, last: 0}}
 - id: go-other
   section: s
   title: self.group.team — другая запись
   given: {Note: {id: n-1, status: Active, teamId: t-1, groupId: g-1, memberIds: [], n: 0}, Group: {id: g-1, status: Active, teamId: t-2}, Team: [{id: t-1, status: Active, hits: 0, seen: 9, last: 9}, {id: t-2, status: Active, hits: 5, seen: 0, last: 0}]}
   when: {Go: {}, by: Clerk}
   then: {Team: [{id: t-1, hits: 1, seen: 0, last: 5}, {id: t-2, hits: 5}]}
 - id: go-no-group
   section: s
   title: группы нет
   given: {Note: {id: n-1, status: Active, teamId: t-1, memberIds: [], n: 0}, Team: {id: t-1, status: Active, hits: 2, seen: 9, last: 9}}
   when: {Go: {}, by: Clerk}
   then: {Team: {hits: 3, seen: 2, last: -1}}
 - id: go-no-team
   section: s
   title: команды нет — другая ветка, связи не читаются
   given: {Note: {id: n-1, status: Active, groupId: g-1, memberIds: [], n: 0}, Group: {id: g-1, status: Active, teamId: t-1}, Team: {id: t-1, status: Active, hits: 0, seen: 0, last: 0}}
   when: {Go: {}, by: Clerk}
   then: {Note: {n: 1}}
 - id: chain-same
   section: s
   title: grp.team — та же запись, что tm
   given: {Note: {id: n-1, status: Active, memberIds: [], n: 0}, Group: {id: g-1, status: Active, teamId: t-1}, Team: {id: t-1, status: Active, hits: 0, seen: 9, last: 9}}
   when: {Chain: {grpId: g-1, tmId: t-1}, by: Clerk}
   then: {Team: {hits: 1, seen: 0, last: 0}}
 - id: chain-other
   section: s
   title: grp.team — другая запись
   given: {Note: {id: n-1, status: Active, memberIds: [], n: 0}, Group: {id: g-1, status: Active, teamId: t-2}, Team: [{id: t-1, status: Active, hits: 0, seen: 9, last: 9}, {id: t-2, status: Active, hits: 3, seen: 0, last: 0}]}
   when: {Chain: {grpId: g-1, tmId: t-1}, by: Clerk}
   then: {Team: [{id: t-1, hits: 1, seen: 3, last: 0}, {id: t-2, hits: 3}]}
 - id: each
   section: s
   title: self.members[0] — до вызовов, item — текущая
   given: {Note: {id: n-1, status: Active, memberIds: [t-1, t-2], n: 0}, Team: [{id: t-1, status: Active, hits: 0, seen: 9, last: 9}, {id: t-2, status: Active, hits: 4, seen: 9, last: 9}]}
   when: {Each: {}, by: Clerk}
   then: {Team: [{id: t-1, hits: 1, seen: 0, last: 1}, {id: t-2, hits: 5, seen: 0, last: 5}]}
 - id: each-empty
   section: s
   title: пустой список — ничего не читается
   given: {Note: {id: n-1, status: Active, memberIds: [], n: 0}}
   when: {Each: {}, by: Clerk}
   then: {}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  // план: шаги пути — в snapshot (до первого вызова), цикл — если не пуст
  const { commandPlan, renderPlan } = await import('./exec-plan.ts');
  const ir = loadIR(join(dir, 'out/model.ir.json'));
  const plan = ['Go', 'Chain', 'Each'].map(c => renderPlan(commandPlan(ir as any, 'Note', c))).join('\n');
  for (const p of ['self.team (до первого вызова, если поле задано)', 'self.group.team (до первого вызова, если поле задано)', 'grp.team (до первого вызова)', 'self.members (до первого вызова, если не пуст цикл #1)'])
    assert.ok(plan.includes(p), `нет «${p}» в плане:\n${plan}`);
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('copy — из той версии записи, что видит создание: у фабрики — после set, у обычной команды — до неё; вместе с link, set, backlink (R30)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", title: "", tags: #[], noteId: "n-1", w: 0 })
model Box { id: string; @status status: S; title: string; tags: string[]; @ref(Note, "note") noteId: string; w: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", title: "", tags: #[] })
model Note { id: string; @status status: S; title: string; tags: string[]; @ref(Box, "box") boxId?: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @factory(#{ id: "'n-' + input.tag" })
  @branch(#{ to: S.Active, set: #{ title: "'Hello'", tags: "[input.tag]" }, creates: #[#{ aggregate: "Box", status: S.Active, id: "'b-' + input.tag", link: "noteId", backlink: "boxId", copy: #["title", "tags"], set: #{ w: "size(self.title)" } }] })
  Make(tag: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ title: "'Hello'", tags: "self.tags + ['z']" }, creates: #[#{ aggregate: "Box", status: S.Active, id: "'b-' + self.id", link: "noteId", backlink: "boxId", copy: #["title", "tags"], set: #{ w: "size(self.title)" } }] })
  Copy(): void;
}
`;
  // раньше симулятор у фабрики копировал значение до set ("" и []), Go — после (Hello, [a])
  const dir = project(model, SCEN(` - id: make
   section: s
   title: фабрика — копия нового значения, set — по новому
   given: {}
   when: {Make: {tag: a}, by: Clerk}
   then: {created: {Note: {id: n-a, title: Hello, tags: [a], boxId: b-a}, Box: {id: b-a, title: Hello, tags: [a], noteId: n-a, w: 5}}}
 - id: copy
   section: s
   title: обычная — копия прежнего, set — по прежнему
   given: {Note: {id: n-1, status: Active, title: old, tags: [x]}}
   when: {Copy: {}, by: Clerk}
   then: {Note: {title: Hello, tags: [x, z], boxId: b-n-1}, created: {Box: {id: b-n-1, title: old, tags: [x], noteId: n-1, w: 3}}}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('запись — в позициях плана: уникальность своей записи у фабрики — до её вызовов, занятый id и уникальность созданных — против уже записанных в транзакции, вложенными вызовами тоже (R31, R32)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@error model Invalid {}
@error model Dup {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", ok: false })
model Team { id: string; @status status: S; ok: boolean; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", w: 0 })
model Box { id: string; @status status: S; w: int64; @unique(Dup) code?: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", code: "c" })
model Note { id: string; @status status: S; @unique(Dup) code: string; @ref(Box, "box") boxId?: string; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @guard("self.ok", Invalid) Reject(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus
  @creates(Box, S.Active, #{ id: "'b-' + input.a", set: #{ w: "3" } })
  MkBox(a: string): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @factory(#{ id: "'n-' + input.code" })
  @branch(#{ to: S.Active, set: #{ code: "input.code" }, invokes: #[ #{ command: "team.Reject" } ] })
  Make(code: string, @ref(Team, "team") teamId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ creates: #[
    #{ aggregate: "Box", as: "first", status: S.Active, id: "'b-' + input.a", set: #{ w: "1" } },
    #{ aggregate: "Box", as: "second", status: S.Active, id: "'b-' + input.b", set: #{ w: "2" } } ] })
  Two(a: string, b: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "team.MkBox", args: #{ a: "input.a" } } ], creates: #[ #{ aggregate: "Box", status: S.Active, id: "'b-' + input.b", set: #{ w: "4" } } ] })
  Nested(@ref(Team, "team") teamId: string, a: string, b: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ creates: #[ #{ aggregate: "Box", status: S.Active, id: "'b-' + input.a", backlink: "boxId", set: #{ w: "5", code: "input.c" } } ] })
  Link(a: string, c: string): void;
}
`;
  // раньше симулятор проверял id и уникальность одним проходом в конце: фабрика давала отказ вызова (Invalid) вместо Dup, вторая запись с тем же id и запись поверх созданной вложенным вызовом — успех
  const dir = project(model, SCEN(` - id: make-dup
   section: s
   title: фабрика — занятое уникальное значение раньше отказа вызова
   given: {Note: {id: n-x, status: Active, code: a}, Team: {id: t-1, status: Active, ok: false}}
   when: {Make: {code: a, teamId: t-1}, by: Clerk}
   then: {error: Dup}
 - id: make-free
   section: s
   title: фабрика — свободное значение, отказ вызова откатывает её
   given: {Team: {id: t-1, status: Active, ok: false}}
   when: {Make: {code: a, teamId: t-1}, by: Clerk}
   then: {error: Invalid}
 - id: make-ok
   section: s
   title: фабрика — свободное значение, вызов проходит
   given: {Team: {id: t-1, status: Active, ok: true}}
   when: {Make: {code: a, teamId: t-1}, by: Clerk}
   then: {created: {Note: {id: n-a, code: a}}}
 - id: two-same
   section: s
   title: две записи с равными id — вторая занята
   given: {Note: {id: n-1, status: Active, code: c}}
   when: {Two: {a: x, b: x}, by: Clerk}
   then: {error: AlreadyExists}
 - id: two-diff
   section: s
   title: две записи с разными id — обе по порядку
   given: {Note: {id: n-1, status: Active, code: c}}
   when: {Two: {a: x, b: y}, by: Clerk}
   then: {created: {Box: [{id: b-x, w: 1}, {id: b-y, w: 2}]}}
 - id: nested-same
   section: s
   title: id занят записью вложенного вызова — ничего не фиксируется
   given: {Note: {id: n-1, status: Active, code: c}, Team: {id: t-1, status: Active, ok: true}}
   when: {Nested: {teamId: t-1, a: x, b: x}, by: Clerk}
   then: {error: AlreadyExists}
 - id: nested-diff
   section: s
   title: вложенный вызов и своя запись — разные id; своя в created первой (создаётся до вызова)
   given: {Note: {id: n-1, status: Active, code: c}, Team: {id: t-1, status: Active, ok: true}}
   when: {Nested: {teamId: t-1, a: x, b: y}, by: Clerk}
   then: {created: {Box: [{id: b-y, w: 4}, {id: b-x, w: 3}]}}
 - id: link-dup
   section: s
   title: backlink — созданная с занятым уникальным значением
   given: {Note: {id: n-1, status: Active, code: c}, Box: {id: b-0, status: Active, w: 0, code: k}}
   when: {Link: {a: y, c: k}, by: Clerk}
   then: {error: Dup}
 - id: link-ok
   section: s
   title: backlink — созданная записана раньше своей
   given: {Note: {id: n-1, status: Active, code: c}}
   when: {Link: {a: y, c: k}, by: Clerk}
   then: {Note: {boxId: b-y}, created: {Box: {id: b-y, w: 5, code: k}}}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('список int32 и int16 в Postgres — колонка по ширине, домен — int64: Go собирается, значения сохраняются (R43)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", nums: #[], small: #[] })
model Box { id: string; @status status: S; nums: int32[]; small: int16[]; }
@commands(Box)
interface Boxes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("nums", "self.nums + [input.n]") @effect("small", "self.small + [input.n]") Add(n: int64): void;
}
`;
  // раньше Go на Postgres не собирался: элемент списка int64 писался в колонку int32/int16 без преобразования (с 1.7.0)
  const dir = project(model, SCEN(` - id: add
   section: s
   title: добавить
   given: {Box: {id: b-1, status: Active, nums: [1], small: [2]}}
   when: {Add: {n: 5}, by: Clerk}
   then: {Box: {nums: [1, 5], small: [2, 5]}}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('проверка записи в симуляторе — как Check в Go: диапазоны int16/int32, элементы списка, необязательное поле — первыми, на любой глубине вызовов (R33)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", qty: 0, nums: #[] })
model Box { id: string; @status status: S; qty: int16; opt?: int16; nums: int32[]; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", ok: false })
model Team { id: string; @status status: S; ok: boolean; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1" })
model Note { id: string; @status status: S; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @guard("self.ok", Invalid) Reject(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus
  @creates(Box, S.Active, #{ set: #{ qty: "input.q", nums: "[]" } })
  MkBox(q: int64): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ creates: #[ #{ aggregate: "Box", status: S.Active, set: #{ qty: "input.q", opt: "input.o", nums: "[input.n]" } } ], invokes: #[ #{ command: "team.Reject" } ] })
  Mk(q: int64, o?: int64, n: int64, @ref(Team, "team") teamId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "team.MkBox", args: #{ q: "input.q" } }, #{ command: "team.Reject" } ] })
  Deep(q: int64, @ref(Team, "team") teamId: string): void;
}
`;
  const dir = project(model, SCEN(` - id: hi
   section: s
   title: верхние границы
   given: {Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active, ok: true}}
   when: {Mk: {q: 32767, o: 32767, n: 2147483647, teamId: t-1}, by: Clerk}
   then: {created: {Box: {qty: 32767, opt: 32767, nums: [2147483647]}}}
 - id: lo
   section: s
   title: нижние границы
   given: {Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active, ok: true}}
   when: {Mk: {q: -32768, o: -32768, n: -2147483648, teamId: t-1}, by: Clerk}
   then: {created: {Box: {qty: -32768, opt: -32768, nums: [-2147483648]}}}
 - id: no-opt
   section: s
   title: необязательного нет
   given: {Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active, ok: true}}
   when: {Mk: {q: 1, n: 0, teamId: t-1}, by: Clerk}
   then: {created: {Box: {qty: 1, nums: [0]}}}
 - id: deep-ok
   section: s
   title: вложенный вызов — в диапазоне
   given: {Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active, ok: true}}
   when: {Deep: {q: 32767, teamId: t-1}, by: Clerk}
   then: {created: {Box: {id: t-1-r, qty: 32767}}}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  // границы и необязательное без значения — проходят
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (HAS_GO) {
    assert.ok(specscript(dir, 'gen').ok);
    if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
    assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
    goTest(dir);
  }
  // на единицу за границей: раньше симулятор доходил до отказа вызова (Invalid), Go останавливался на проверке
  // созданного (range-<поле>); теперь — так же, нарушение передаётся через вызовы (R26)
  writeFileSync(join(dir, 'spec/bad.scenarios.yaml'), `title: bad\nsections: { s: { title: Р } }\nscenarios:\n - id: qty-hi\n   section: s\n   title: qty на единицу выше\n   given: {Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active, ok: false}}\n   when: {Mk: {q: 32768, n: 0, teamId: t-1}, by: Clerk}\n   then: {error: Invalid}\n - id: qty-lo\n   section: s\n   title: qty на единицу ниже\n   given: {Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active, ok: false}}\n   when: {Mk: {q: -32769, n: 0, teamId: t-1}, by: Clerk}\n   then: {error: Invalid}\n - id: opt-hi\n   section: s\n   title: необязательное вне диапазона\n   given: {Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active, ok: false}}\n   when: {Mk: {q: 0, o: 32768, n: 0, teamId: t-1}, by: Clerk}\n   then: {error: Invalid}\n - id: nums-hi\n   section: s\n   title: элемент списка вне int32\n   given: {Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active, ok: false}}\n   when: {Mk: {q: 0, n: 2147483648, teamId: t-1}, by: Clerk}\n   then: {error: Invalid}\n - id: deep-hi\n   section: s\n   title: вложенный вызов — вне диапазона\n   given: {Note: {id: n-1, status: Active}, Team: {id: t-1, status: Active, ok: false}}\n   when: {Deep: {q: 32768, teamId: t-1}, by: Clerk}\n   then: {error: Invalid}\n`);
  const bad = jsonCLI(dir, 'check');
  assert.deepEqual(bad.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`).sort(),
    [['deep-hi', 'qty'], ['nums-hi', 'nums'], ['opt-hi', 'opt'], ['qty-hi', 'qty'], ['qty-lo', 'qty']]
      .map(([s, f]) => `${s}: ожидалась ошибка Invalid, а созданный Box нарушает range-${f} — в Go команда останавливается на нём`));
  if (!HAS_GO) return;
  // parity: исполнители совпадают (отказ и откат), остаётся нарушение контракта модели — на каждом стенде
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  const got = p.diagnostics.map((d: any) => /^([\w-]+) \((\w+), шаг 1\) invariant: "выполнен" → "Box\.(range-\w+)"$/.exec(d.message)).filter(Boolean).map((m: any) => `${m[1]} ${m[2]} ${m[3]}`);
  const want = ['memory', ...(pg ? ['postgres'] : [])].flatMap(b => [['deep-hi', 'qty'], ['nums-hi', 'nums'], ['opt-hi', 'opt'], ['qty-hi', 'qty'], ['qty-lo', 'qty']].map(([s, f]) => `${s} ${b} range-${f}`));
  assert.deepEqual([...new Set(got)].sort(), want.sort(), JSON.stringify(p.diagnostics.map((d: any) => d.message)));
  assert.equal(p.diagnostics.length, got.length, JSON.stringify(p.diagnostics.map((d: any) => d.message)));
});

test('@refs с отсутствующей записью — NotFound при чтении, как загрузчик Go: пустой список, повтор id, порядок, короткое замыкание (R34)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", tag: "" })
model Team { id: string; @status status: S; tag: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", teamIds: #[], n: 0, first: "", skip: false })
model Note { id: string; @status status: S; @refs(Team, "teams") teamIds: string[]; n: int64; first: string; skip: boolean; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  @effect("n", "self.skip ? 0 : size(self.teams)") @effect("first", "!self.skip && size(self.teamIds) > 0 ? self.teams[0].tag : ''")
  Count(): void;
}
`;
  // раньше симулятор отбрасывал отсутствующий элемент (size 1), Go отказывал NotFound
  const dir = project(model, SCEN(` - id: empty
   section: s
   title: пустой список
   given: {Note: {id: n-1, status: Active, n: 9, first: "-", teamIds: [], skip: false}}
   when: {Count: {}, by: Clerk}
   then: {Note: {n: 0, first: ""}}
 - id: repeat
   section: s
   title: повтор id — оба элемента
   given: {Note: {id: n-1, status: Active, n: 9, first: "-", teamIds: [t-1, t-1], skip: false}, Team: {id: t-1, status: Active, tag: a}}
   when: {Count: {}, by: Clerk}
   then: {Note: {n: 2, first: a}}
 - id: order
   section: s
   title: порядок — как в списке
   given: {Note: {id: n-1, status: Active, n: 9, first: "-", teamIds: [t-2, t-1], skip: false}, Team: [{id: t-1, status: Active, tag: a}, {id: t-2, status: Active, tag: b}]}
   when: {Count: {}, by: Clerk}
   then: {Note: {n: 2, first: b}}
 - id: miss
   section: s
   title: одной записи нет — NotFound при чтении
   given: {Note: {id: n-1, status: Active, n: 9, first: "-", teamIds: [t-1, t-9], skip: false}, Team: {id: t-1, status: Active, tag: a}}
   when: {Count: {}, by: Clerk}
   then: {error: NotFound}
 - id: skip
   section: s
   title: список не читается — отсутствие не мешает
   given: {Note: {id: n-1, status: Active, n: 9, first: "-", teamIds: [t-1, t-9], skip: true}, Team: {id: t-1, status: Active, tag: a}}
   when: {Count: {}, by: Clerk}
   then: {Note: {n: 0, first: ""}}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('поля события: явное — по записи до команды, автоматическое — по итоговой; события цикла — перед своими (R40b)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1", n: 1, items: #[] })
model Counter { id: string; @status status: S; n: int32; @refs(Item, "items") items: string[]; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "i-1", counterId: "c-1", n: 0 })
model Item { id: string; @status status: S; counterId: string; n: int32; }
@event model Bumped { counterId: string; n: int32; was: int32; size: int32; }
@event model Touched { itemId: string; n: int32; }
@commands(Counter)
interface Counters {
  @by(Actor.Clerk) @from(S.Active)
  @emits(Bumped)
  @branch(#{ set: #{ n: "self.n + input.d" }, invokesEach: #{ command: "items.Touch", args: #{ d: "input.d" } } })
  @eventField(Bumped, "was", "self.n")
  @eventField(Bumped, "size", "size(self.items)")
  Bump(d: int32): void;
}
@commands(Item)
interface Items {
  @by(Actor.System) @from(S.Active)
  @emits(Touched)
  @branch(#{ set: #{ n: "self.n + input.d" } })
  Touch(d: int32): void;
}
`;
  // исполнители берут поля событий из плана: event-field считает явное поле один раз до вызовов, publish формирует событие
  const dir = project(model, SCEN(` - id: bump
   section: s
   title: bump
   given: {Counter: {id: c-1, status: Active, n: 1, items: [i-1, i-2]}, Item: [{id: i-1, status: Active, counterId: c-1, n: 10}, {id: i-2, status: Active, counterId: c-1, n: 20}]}
   when: {Bump: {d: 2}, by: Clerk}
   then: {Counter: {n: 3}, events: [{Touched: {itemId: i-1, n: 12}}, {Touched: {itemId: i-2, n: 22}}, {Bumped: {counterId: c-1, n: 3, was: 1, size: 2}}]}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('x in []: false, левая часть читается один раз; необязательное — после has(); фильтр — FALSE в SQL (R35)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0 })
model Team { id: string; @status status: S; hits: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", w: 0, targetId: "t-1" })
model Note { id: string; @status status: S; w: int64; k?: int64; @ref(Team, "target") targetId: string; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!(1 in [])", Invalid) @effect("w", "1") One(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!has(self.k) || !(self.k in [])", Invalid) @effect("w", "2") Opt(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!(target.hits in [])", Invalid) @effect("w", "3") Rel(): void;
}
@views(Note)
interface NoteViews {
  @by(Actor.Clerk) @filter("!(self.w in [])") @orderBy("w") All(): Note[];
  @by(Actor.Clerk) @filter("self.w in []") @orderBy("w") None(): Note[];
}
`;
  // пустой список в in: Go — slices.Contains с пустым срезом (был пустой операнд if !()), отсутствующая связь слева — NotFound
  const dir = project(model, SCEN(` - id: one
   section: s
   title: литерал в пустом списке
   given: {Team: {id: t-1, status: Active, hits: 0}, Note: {id: n-1, status: Active, w: 0, targetId: t-1}}
   when: {One: {}, by: Clerk}
   then: {Note: {w: 1}}
 - id: opt
   section: s
   title: необязательное после has
   given: {Team: {id: t-1, status: Active, hits: 0}, Note: {id: n-1, status: Active, w: 0, k: 5, targetId: t-1}}
   when: {Opt: {}, by: Clerk}
   then: {Note: {w: 2}}
 - id: rel
   section: s
   title: поле связи в пустом списке
   given: {Team: {id: t-1, status: Active, hits: 0}, Note: {id: n-1, status: Active, w: 0, targetId: t-1}}
   when: {Rel: {}, by: Clerk}
   then: {Note: {w: 3}}
 - id: rel-missing
   section: s
   title: связи нет — чтение левой части отказывает
   given: {Note: {id: n-1, status: Active, w: 0, targetId: t-9}}
   when: {Rel: {}, by: Clerk}
   then: {error: NotFound}
 - id: all
   section: s
   title: фильтр — все
   given: {Team: {id: t-1, status: Active, hits: 0}, Note: [{id: n-1, status: Active, w: 0, targetId: t-1}, {id: n-2, status: Active, w: 4, targetId: t-1}]}
   query: {All: {}, by: Clerk}
   then: {ids: [n-1, n-2]}
 - id: none
   section: s
   title: фильтр — никого
   given: {Team: {id: t-1, status: Active, hits: 0}, Note: [{id: n-1, status: Active, w: 0, targetId: t-1}]}
   query: {None: {}, by: Clerk}
   then: {ids: []}
`));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const ck = jsonCLI(dir, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics.filter((d: any) => d.severity === 'error')));
  if (!HAS_GO) return;
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
  const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []), '--cases', '0');
  assert.ok(p.ok, JSON.stringify(p.diagnostics));
});

test('x in [] с необязательным x без has() — ошибка модели на месте, а не сбой генерации (R35)', () => {
  const dir = project(COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", w: 0 })
model Note { id: string; @status status: S; w: int64; k?: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!(self.k in [])", Invalid) @effect("w", "1") Opt(): void;
}`, SCEN(''));
  const r = specscript(dir, 'check');
  assert.ok(!r.ok);
  assert.match(r.out, /main\.tsp:\d+:\d+ - error specscript\/model: CEL «!\(self\.k in \[\]\)»: in: сравнение необязательного значения: сначала has\(\)/);
});

test('два агрегата с одним методом хранилища: Policy и Policie — ошибка check с обоими именами, Policy и Police собираются (R37)', () => {
  const model = (second: string) => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "p-1" })
model Policy { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "q-1" })
model ${second} { id: string; @status status: S; }
@commands(Policy)
interface Policies { @by(Actor.Clerk) @from(S.Active) @keepStatus Go(): void; }
@commands(${second})
interface Seconds { @by(Actor.Clerk) @from(S.Active) @keepStatus Go2(): void; }
`;
  const scen = (second: string) => SCEN(` - id: g/1
   section: s
   title: ход
   given: {Policy: {id: p-1, status: Active}, ${second}: {id: q-1, status: Active}}
   when: {Go2: {}, by: Clerk}
   then: {${second}: {status: Active}}
`);
  // прежде: check проходил, Go не собирался (Store.Policies объявлен дважды)
  const bad = project(model('Policie'), scen('Policie'));
  const errs = jsonCLI(bad, 'check').diagnostics.filter((d: any) => d.severity === 'error');
  assert.deepEqual(errs.map((d: any) => d.message), ['Policie: хранилище в Go — метод Store.Policies() получают агрегаты Policy и Policie: назовите один из них иначе']);
  assert.equal(errs[0].location?.line, 13);   // model Policie
  // соседнее свободное имя: Police → Store.Polices — собирается и проходит
  const ok = project(model('Police'), scen('Police'));
  const ck = jsonCLI(ok, 'check');
  assert.ok(ck.ok, JSON.stringify(ck.diagnostics));
  if (!HAS_GO) return;
  assert.ok(specscript(ok, 'gen').ok);
  assert.ok(sh(join(ok, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(ok);
});

test('check — явный результат сухого прогона генератора: ошибка модели на месте, сценарий без повтора, сбой — не тихо (R36)', () => {
  const model = (field: string) => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", ${field}: 0 })
model Note { id: string; @status status: S; ${field}: int64; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("${field}", "self.${field} + 1") Go(): void; }
`;
  const scen = (field: string, then = `{Note: {${field}: 1}}`) => SCEN(` - id: go
   section: s
   title: ход
   given: {Note: {id: n-1, status: Active, ${field}: 0}}
   when: {Go: {}, by: Clerk}
   then: ${then}
`);
  // version — ошибка модели с координатами поля, одна (прежде: check проходил, gen — «имя занято версией агрегата»)
  const v = jsonCLI(project(model('version'), scen('version')), 'check');
  assert.deepEqual(v.diagnostics.map((d: any) => [d.code, d.message, d.location?.line]), [['specscript/model',
    'Note.version: имя занято версией агрегата — в Go у агрегата есть Version (номер изменения, ETag в HTTP): назовите поле иначе', 12]]);   // строка model Note
  // сценарий, который отвергают и check, и генерация тестов, — одно сообщение check
  const s = jsonCLI(project(model('rev'), scen('rev', '{Note: {nope: 1}}')), 'check');
  assert.equal(s.diagnostics.filter((d: any) => d.severity === 'error').length, 1, JSON.stringify(s.diagnostics));
  assert.ok(!s.diagnostics.some((d: any) => d.code === 'scenario.generator'));
  // копия инструментов с подменённым генератором: отказ сценария, которого check не нашёл; сбой генератора; сбой процесса
  const spoiled = (file: string, edit: (src: string) => string) => {
    const tools = mkdtempSync(join(tmpdir(), 'specscript-tools-'));
    dirs.push(tools);
    for (const d of ['bin', 'src', 'scripts', 'runtime', 'templates', 'tsp', 'package.json']) cpSync(join(TOOLS, d), join(tools, d), { recursive: true });
    symlinkSync(join(TOOLS, 'node_modules'), join(tools, 'node_modules'), 'dir');
    const f = join(tools, 'src', file);
    writeFileSync(f, edit(readFileSync(f, 'utf8')));
    return join(tools, 'bin/specscript.ts');
  };
  const ok = project(model('rev'), scen('rev'));
  const run = (bin: string, ...args: string[]) => JSON.parse(sh(ok, process.execPath, [bin, 'check', ...args, '--json']).out);
  const once = (src: string, a: string, b: string) => { assert.equal(src.split(a).length, 2, a); return src.replace(a, b); };
  const scenBin = spoiled('emit-go.ts', x => once(x, 'try { emitTests(); }', "try { throw new Error('go: сценарий отвергнут'); }"));
  assert.deepEqual(run(scenBin).diagnostics.map((d: any) => [d.code, d.message]), [['scenario.generator', 'генерация тестов Go из сценариев отказала: go: сценарий отвергнут']]);
  // выбранные файлы сценариев: отказ генератора по всем файлам их не касается
  assert.ok(run(scenBin, 'spec/main.scenarios.yaml').ok);
  const internal = run(spoiled('emit-go.ts', x => once(x, 'emitMemstore();', 'emitMemstore(); (null as any).boom;')));
  assert.equal(internal.diagnostics[0].code, 'check.generator');
  assert.match(internal.diagnostics[0].message, /^сбой генератора Go при проверке модели — ошибка инструментов SpecScript: TypeError: /);
  // процесс упал без результата (ненулевой код, текст не распознан) — сбой, а не тихий пропуск, как прежде
  const crash = run(spoiled('gen-probe.ts', x => once(x, "if (import.meta.main) {", "if (import.meta.main) { console.error('всё пропало'); process.exit(3); }\nif (false) {")));
  assert.deepEqual(crash.diagnostics.map((d: any) => [d.code, d.message]), [['check.generator',
    'сбой генератора Go при проверке модели — ошибка инструментов SpecScript: проверка генератора не дала результата (код 3: всё пропало)']]);
});

test('клиент TypeScript: роль — в заголовок из OpenAPI (session.roleHeader), а не всегда X-Actor-Role (#1)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a" })
model Note { id: string; @status status: S; text: string; }
@commands(Note)
interface NoteCommands { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("text", "input.text") Edit(text: string): void; }
`, 'title: t\nsections: { s: { title: Р } }\nscenarios: []\n');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\n' +
    'api: { kind: http, actor: session, session: { cookie: hs_session, roleHeader: X-Act-As }, ts: { dir: web/api } }\n');
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const ts = join(dir, 'web/api'), api = readFileSync(join(ts, 'zz_api.ts'), 'utf8');
  // OpenAPI описывает заголовок роли — клиент берёт его имя оттуда
  const oa = JSON.parse(readFileSync(join(dir, 'go/api/zz_openapi.json'), 'utf8'));
  assert.ok(Object.values<any>(oa.paths).some(m => Object.values<any>(m).some(o => (o.parameters ?? []).some((p: any) => p.name === 'X-Act-As' && p['x-actor-role']))));
  assert.match(api, /if \(x\.actorRole\) headers\['X-Act-As'\] = x\.actorRole/);
  assert.doesNotMatch(api, /X-Actor-Role/);
  // поведение: вызов с actorRole — заголовок X-Act-As
  writeFileSync(join(ts, 'run.ts'), `import { createApi } from './api.ts'
const calls: RequestInit[] = []
globalThis.fetch = (async (_url: string, init: RequestInit) => { calls.push(init); return new Response('{"id":"n-1","status":"Active","text":"b"}', { status: 200, headers: { 'Content-Type': 'application/json' } }) }) as typeof fetch
await createApi().edit('n-1', { text: 'b' }, { actorRole: 'Clerk' })
console.log(JSON.stringify(calls[0].headers))
`);
  writeFileSync(join(ts, 'api.ts'), api.replace("from './zz_labels'", "from './zz_labels.ts'"));
  const r = spawnSync(process.execPath, [join(ts, 'run.ts')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Act-As': 'Clerk' });
});

test('@readGuard видит now — время запроса; read.at в сценарии чтения; границы периода в симуляторе и Go (R44, #2)', () => {
  const model = (guard: string) => COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "d-1", fromDate: "2026-03-01", toDate: "2026-03-10" })
@readGuard("${guard}")
model Deputy { id: string; @status status: S; fromDate: plainDate; toDate: plainDate; }
@commands(Deputy)
interface Deputies { @by(Actor.Clerk) @from(S.Active) @keepStatus Touch(): void; }`;
  const read = (id: string, at: string, then: string) => ` - id: read/${id}
   section: s
   title: Чтение ${at}
   given: {Deputy: {id: d-1, status: Active, fromDate: "2026-03-01", toDate: "2026-03-10"}}
   read: {Deputy: d-1, by: Clerk, at: "${at}"}
   then: ${then}
`;
  const ok = '{Deputy: {id: d-1}}', no = '{error: NotFound}';
  const scen = SCEN(read('inside', '2026-03-05T12:00:00Z', ok) + read('from', '2026-03-01T00:00:00Z', ok) + read('to', '2026-03-10T23:59:59Z', ok) +
    read('before', '2026-02-28T23:59:59Z', no) + read('after', '2026-03-11T00:00:00Z', no) + ` - id: touch
   section: s
   title: Команда
   given: {Deputy: {id: d-1, status: Active, fromDate: "2026-03-01", toDate: "2026-03-10"}}
   when: {Touch: {}, by: Clerk}
   then: {Deputy: {status: Active}}
`);
  const guard = 'self.fromDate <= date(now) && self.toDate >= date(now)';
  const dir = project(model(guard), scen);
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  assert.doesNotMatch(c.out, /неизвестная переменная/);
  // граница ловится: строгое сравнение ломает сценарии на fromDate и toDate
  const strict = project(model('self.fromDate < date(now) && self.toDate > date(now)'), scen);
  const cs = specscript(strict, 'check');
  assert.ok(!cs.ok);
  assert.deepEqual([...new Set(cs.out.match(/✖ read\/\w+/g))], ['✖ read/from', '✖ read/to']);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  assert.match(goText(dir), /now := s\.NowMoment\(\) \/\/ время запроса\n\tvar x \*Deputy/);
  goTest(dir);   // тесты из сценариев: часы — read.at; в памяти и (SPEC_PG_URL) на Postgres
  // условие без now — Read без часов
  const plain = project(model('self.fromDate != \\"\\"'), SCEN(read('plain', '2026-03-05T12:00:00Z', ok)));
  assert.ok(specscript(plain, 'gen').ok);
  assert.doesNotMatch(goText(plain), /NowMoment/);
});

test('пустой код в параметре-ссылке — InvalidInput до поиска и до @guard; нет такого — NotFound; команды и представления (R45, #3)', () => {
  const dir = project(COMMON + `
@error model NoReason {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "r-1" })
model Reason { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1", reasonId: "r-1" })
model Case { id: string; @status status: S; reasonId: string; }
@commands(Case)
interface Cases {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("reason.id != ''", NoReason) @effect("reasonId", "input.reasonId")
  Cancel(@ref(Reason, "reason") reasonId: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!has(input.reasonId) || reason.id != ''", NoReason)
  Note(@ref(Reason, "reason") reasonId?: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("size(reasons) >= 0", NoReason)
  Tag(@refs(Reason, "reasons") reasonIds: string[]): void;
}
@views(Case)
interface CaseViews { @by(Actor.Clerk) @guard("reason.id != ''", NoReason) @filter("self.reasonId == input.reasonId") @orderBy("id") ByReason(@ref(Reason, "reason") reasonId: string): Case[]; }
`, SCEN([
    ['cancel/empty', '{Cancel: {reasonId: ""}, by: Clerk}', '{error: InvalidInput}'],
    ['cancel/missing', '{Cancel: {reasonId: no-such}, by: Clerk}', '{error: NotFound}'],
    ['cancel/ok', '{Cancel: {reasonId: r-1}, by: Clerk}', '{Case: {reasonId: r-1}}'],
    ['note/empty', '{Note: {reasonId: ""}, by: Clerk}', '{error: InvalidInput}'],
    ['note/none', '{Note: {}, by: Clerk}', '{Case: {status: Active}}'],
    ['tag/empty-item', '{Tag: {reasonIds: [r-1, ""]}, by: Clerk}', '{error: InvalidInput}'],
    ['tag/empty-list', '{Tag: {reasonIds: []}, by: Clerk}', '{Case: {status: Active}}'],
  ].map(([id, when, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Reason: {id: r-1, status: Active}, Case: {id: c-1, status: Active, reasonId: r-1}}
   when: ${when}
   then: ${then}
`).join('') + [
    ['view/empty', '""', '{error: InvalidInput}'],
    ['view/missing', 'no-such', '{error: NotFound}'],
    ['view/ok', 'r-1', '{ids: [c-1]}'],
  ].map(([id, v, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Reason: {id: r-1, status: Active}, Case: {id: c-1, status: Active, reasonId: r-1}}
   query: {ByReason: {reasonId: ${v}}, by: Clerk}
   then: ${then}
`).join('')));
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const go = goText(dir);
  // до поиска значения и до @guard; текст отказа — с именем параметра
  assert.match(go, /if in\.ReasonID == "" \{\n\t\treturn nil, specrt\.ErrInvalidInput\.With\("reasonId: поле обязательно"\)/);
  assert.match(go, /if in\.ReasonID != nil && \*in\.ReasonID == "" \{/);
  assert.match(go, /for _, v := range in\.\w+ \{\n\t\tif v == "" \{\n\t\t\treturn nil, specrt\.ErrInvalidInput\.With\("reasonIds: поле обязательно"\)/);
  assert.match(go, /\t\tif in\.ReasonID == "" \{\n\t\t\treturn specrt\.ErrInvalidInput\.With\("reasonId: поле обязательно"\)/);
  goTest(dir);   // тесты из сценариев: в памяти и (SPEC_PG_URL) на Postgres, через HTTP — 400
});

// R46: постусловие — в позиции плана, до записи созданных с backlink (их запись — раньше своей). Ревью 1.8.0, back.
const R46_MODEL = (ensures: boolean) => COMMON + `
@error model Dup {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", w: 0 })
model Box { id: string; @status status: S; w: int64; @unique(Dup) code?: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", code: "c" })
model Note { id: string; @status status: S; @unique(Dup) code: string; @ref(Box, "box") boxId?: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1" })
model Team { id: string; @status status: S; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)${ensures ? ` @ensures("must-change", "input.a != 'x'")` : ''}
  @branch(#{ creates: #[ #{ aggregate: "Box", status: S.Active, id: "'b-' + input.a", backlink: "boxId", set: #{ w: "5", code: "input.c" } } ] })
  Link(a: string, c: string): void;
  @by(Actor.System) @internalCommand @from(S.Active)${ensures ? ` @ensures("sub-change", "input.a != 'x'")` : ''}
  @branch(#{ creates: #[ #{ aggregate: "Box", status: S.Active, id: "'b-' + input.a", backlink: "boxId", set: #{ w: "7", code: "input.c" } } ] })
  Sub(a: string, c: string): void;
}
@commands(Team)
interface Teams {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "note.Sub", args: #{ a: "input.a", c: "input.c" } } ] })
  Run(@ref(Note, "note") noteId: string, a: string, c: string): void;
}
`;
const R46_SC = (rows: string[][]) => SCEN(rows.map(([id, given, when, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Note: {id: n-1, status: Active, code: c}, Team: {id: t-1, status: Active}${given}}
   when: ${when}
   then: ${then}
`).join(''));

test('постусловие останавливает команду до записи созданных с backlink: нарушение раньше AlreadyExists и @unique, и во вложенном вызове (R46)', () => {
  // рабочие исходы — согласие check, Go (память; SPEC_PG_URL — и Postgres, и HTTP) и parity
  const ok = project(R46_MODEL(true), R46_SC([
    ['link/ok', '', '{Link: {a: y, c: z}, by: Clerk}', '{Note: {boxId: b-y}, created: {Box: {id: b-y, w: 5, code: z}}}'],
    ['link/taken', ', Box: {id: b-y, status: Active, w: 1}', '{Link: {a: y, c: z}, by: Clerk}', '{error: AlreadyExists}'],
    ['link/dup', ', Box: {id: b-o, status: Active, w: 1, code: z}', '{Link: {a: y, c: z}, by: Clerk}', '{error: Dup}'],
    ['run/ok', '', '{Run: {noteId: n-1, a: y, c: z}, by: Clerk}', '{Note: {boxId: b-y}, created: {Box: {id: b-y, w: 7}}}'],
    ['run/taken', ', Box: {id: b-y, status: Active, w: 1}', '{Run: {noteId: n-1, a: y, c: z}, by: Clerk}', '{error: AlreadyExists}'],
  ]));
  const c = specscript(ok, 'check');
  assert.ok(c.ok, c.out);
  assert.ok(specscript(ok, 'gen').ok);
  goTest(ok);
  if (HAS_GO) { const p = jsonCLI(ok, 'parity'); assert.ok(p.ok, JSON.stringify(p.diagnostics)); }
  // ревью: и постусловие нарушено, и id создаваемого занят — ожидание AlreadyExists отвергается постусловием
  // (раньше check его принимал: симулятор проверял постусловие лишь у записи своей строки, после созданных)
  const bad = project(R46_MODEL(true), R46_SC([
    ['link/both', ', Box: {id: b-x, status: Active, w: 1}', '{Link: {a: x, c: z}, by: Clerk}', '{error: AlreadyExists}'],
    ['link/unique', ', Box: {id: b-o, status: Active, w: 1, code: z}', '{Link: {a: x, c: z}, by: Clerk}', '{error: Dup}'],
    ['run/both', ', Box: {id: b-x, status: Active, w: 1}', '{Run: {noteId: n-1, a: x, c: z}, by: Clerk}', '{error: AlreadyExists}'],
  ]));
  const b = jsonCLI(bad, 'check');
  assert.deepEqual(b.diagnostics.filter((d: any) => d.scenario).map((d: any) => `${d.scenario}: ${d.message}`), [
    'link/both: после команды Note.Link нарушено постусловие must-change',
    'link/unique: после команды Note.Link нарушено постусловие must-change',
    'run/both: после команды Note.Sub нарушено постусловие sub-change',
  ]);
  // Go останавливается там же: тесты из тех же сценариев падают постусловием, а не проходят
  if (HAS_GO && specscript(bad, 'gen').ok) {
    const r = spawnSync('go', ['test', '-count=1', './tests'], { cwd: join(bad, 'go'), encoding: 'utf8', env: { ...process.env, GOPROXY: 'off', GOFLAGS: '-mod=mod' } });
    assert.notEqual(r.status, 0);
    for (const m of ['Note.Link: нарушено постусловие must-change', 'Note.Sub: нарушено постусловие sub-change']) assert.ok(r.stdout.includes(m), r.stdout);
  }
  // без постусловия — прежний исход: занятый id созданного
  const plain = project(R46_MODEL(false), R46_SC([
    ['link/both', ', Box: {id: b-x, status: Active, w: 1}', '{Link: {a: x, c: z}, by: Clerk}', '{error: AlreadyExists}'],
    ['run/both', ', Box: {id: b-x, status: Active, w: 1}', '{Run: {noteId: n-1, a: x, c: z}, by: Clerk}', '{error: AlreadyExists}'],
  ]));
  const pc = specscript(plain, 'check');
  assert.ok(pc.ok, pc.out);
  assert.ok(specscript(plain, 'gen').ok);
  goTest(plain);
});

test('diff видит переход «отказ → нарушенное постусловие» и обратно, когда постусловие добавлено или снято (R46c)', () => {
  const sc = R46_SC([['link/both', ', Box: {id: b-x, status: Active, w: 1}', '{Link: {a: x, c: z}, by: Clerk}', '{error: AlreadyExists}']]);
  const dir = project(R46_MODEL(false), sc);
  const git = (...args: string[]) => { const r = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]); assert.ok(r.ok, r.out); };
  git('init', '-q');
  assert.ok(specscript(dir, 'ir').ok);
  git('add', '-A'); git('add', '-f', 'out/model.ir.json'); git('commit', '-qm', 'без постусловия');
  const tsp = join(dir, 'tsp/main.tsp');
  writeFileSync(tsp, `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\n\n${R46_MODEL(true)}`);
  assert.ok(specscript(dir, 'ir').ok);
  const added = jsonCLI(dir, 'diff', '--base', 'HEAD').result;
  assert.ok(added.changes.some((c: any) => c.path === 'aggregates.Note.commands.Link.ensures' && c.kind === 'added'), JSON.stringify(added.changes));
  assert.equal(added.observations.compared, 1);
  // раньше changed был пуст: симулятор доходил до занятого id раньше постусловия
  assert.deepEqual(added.observations.changed.map((x: any) => [x.scenario, x.before.error, x.after.ensures]), [['link/both', 'AlreadyExists', 'Note.Link:must-change']]);
  git('add', '-A'); git('add', '-f', 'out/model.ir.json'); git('commit', '-qm', 'с постусловием');
  writeFileSync(tsp, `import "@specdev/specscript";\nusing SpecScript;\nnamespace T;\n\n${R46_MODEL(false)}`);
  assert.ok(specscript(dir, 'ir').ok);
  const removed = jsonCLI(dir, 'diff', '--base', 'HEAD').result;
  assert.deepEqual(removed.observations.changed.map((x: any) => [x.scenario, x.before.ensures, x.after.error]), [['link/both', 'Note.Link:must-change', 'AlreadyExists']]);
});

test('не переданная обязательная ссылка команды — InvalidInput до чтения связи и @guard, как в Go; необязательная и список — как раньше (R47)', () => {
  const dir = project(`
enum Actor { Clerk, Vet, System }
enum S { Active }
@error model NoReason {}
@dictionary("dict_kind", Actor.System)
enum Kind { Cat, Dog }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "r-1" })
model Reason { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1", reasonId: "r-1", kind: Kind.Cat })
model Case { id: string; @status status: S; reasonId: string; kind: Kind; }
@commands(Case)
interface Cases {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("reasonId", "self.status == 'Active' ? 'ok' : input.reasonId")
  Cancel(@ref(Reason, "reason") reasonId: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("reason.id != ''", NoReason)
  Check(@ref(Reason, "reason") reasonId: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!has(input.reasonId) || reason.id != ''", NoReason)
  Note(@ref(Reason, "reason") reasonId?: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("size(reasons) >= 0", NoReason)
  Tag(@refs(Reason, "reasons") reasonIds: string[]): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("kind", "input.kind")
  Kind(@ref(Kind, "kindRow") kind: Kind): void;
}
`, SCEN([
    // ревью 1.8.0, omcmd: выражение не читает ссылку — раньше check давал успех, Go и HTTP — InvalidInput
    ['cancel/omitted', '{Cancel: {}, by: Clerk}', '{error: InvalidInput}'],
    ['cancel/empty', '{Cancel: {reasonId: ""}, by: Clerk}', '{error: InvalidInput}'],
    ['cancel/ok', '{Cancel: {reasonId: r-1}, by: Clerk}', '{Case: {reasonId: ok}}'],
    // роль — раньше входа (пустой код; не переданное обязательное поле HTTP отклоняет раньше роли — R56)
    ['cancel/role', '{Cancel: {reasonId: ""}, by: Vet}', '{error: ActorNotAllowed}'],
    ['check/omitted', '{Check: {}, by: Clerk}', '{error: InvalidInput}'],
    ['check/missing', '{Check: {reasonId: no-such}, by: Clerk}', '{error: NotFound}'],
    ['check/ok', '{Check: {reasonId: r-1}, by: Clerk}', '{Case: {status: Active}}'],
    ['note/omitted', '{Note: {}, by: Clerk}', '{Case: {status: Active}}'],
    ['note/empty', '{Note: {reasonId: ""}, by: Clerk}', '{error: InvalidInput}'],
    ['tag/empty-list', '{Tag: {reasonIds: []}, by: Clerk}', '{Case: {status: Active}}'],
    ['tag/empty-item', '{Tag: {reasonIds: [""]}, by: Clerk}', '{error: InvalidInput}'],
    ['kind/ok', '{Kind: {kind: Dog}, by: Clerk}', '{Case: {kind: Dog}}'],
  ].map(([id, when, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Reason: {id: r-1, status: Active}, Case: {id: c-1, status: Active, reasonId: r-1, kind: Cat}}
   when: ${when}
   then: ${then}
`).join('')));
  const c = jsonCLI(dir, 'check');
  assert.deepEqual(c.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`), []);
  assert.ok(specscript(dir, 'gen').ok);
  goTest(dir);   // память; SPEC_PG_URL — и Postgres
  const via = process.env.SPEC_VIA;
  process.env.SPEC_VIA = 'http';   // HTTP: 400 с именем параметра
  try { goTest(dir); } finally { if (via === undefined) delete process.env.SPEC_VIA; else process.env.SPEC_VIA = via; }
  if (HAS_GO) { const p = jsonCLI(dir, 'parity'); assert.ok(p.ok, JSON.stringify(p.diagnostics)); }
});

test('необязательный список @refs в снимке до вызовов — срез без разыменования; пусто, нет поля, повтор, два цикла (R50)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: 0, last: 0 })
model Team { id: string; @status status: S; hits: int64; seen: int64; last: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "g-1", teamId: "t-1" })
model Group { id: string; @status status: S; @ref(Team, "team") teamId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", memberIds: #[], n: 0 })
model Note { id: string; @status status: S; @ref(Group, "group") groupId?: string; @refs(Team, "members") memberIds?: string[]; n: int64; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") @effect("last", "input.w") Put(v: int64, w: int64): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "members.Hit" }, #{ command: "members.Put", args: #{ v: "self.members[0].hits", w: "item.hits" } } ] })
  Each(): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "members.Hit" }, #{ command: "members.Put", args: #{ v: "has(self.groupId) ? self.group.team.hits : 7", w: "item.hits" } } ] })
  Via(): void;
}
`, SCEN([
    ['each/one', 'memberIds: [t-1]', '{Each: {}, by: Clerk}', '{Team: {hits: 1, seen: 0, last: 1}}'],
    ['each/none', '', '{Each: {}, by: Clerk}', '{Team: {hits: 0, seen: 0, last: 0}}'],
    ['each/empty', 'memberIds: []', '{Each: {}, by: Clerk}', '{Team: {hits: 0, seen: 0, last: 0}}'],
    ['each/dup', 'memberIds: [t-1, t-1]', '{Each: {}, by: Clerk}', '{Team: {hits: 2, seen: 0, last: 2}}'],
    // одиночная необязательная ссылка на пути (контроль R21): есть — снимок до вызовов, нет — ветка условия
    ['via/group', 'memberIds: [t-1], groupId: g-1', '{Via: {}, by: Clerk}', '{Team: {hits: 1, seen: 0, last: 1}}'],
    ['via/nogroup', 'memberIds: [t-1]', '{Via: {}, by: Clerk}', '{Team: {hits: 1, seen: 7, last: 1}}'],
  ].map(([id, note, when, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Note: {id: n-1, status: Active${note ? ', ' + note : ''}}, Team: {id: t-1, status: Active}, Group: {id: g-1, status: Active, teamId: t-1}}
   when: ${when}
   then: ${then}
`).join('') + ` - id: each/two
   section: s
   title: each/two
   given: {Note: {id: n-1, status: Active, memberIds: [t-1, t-2]}, Team: [{id: t-1, status: Active}, {id: t-2, status: Active}]}
   when: {Each: {}, by: Clerk}
   then: {Team: [{id: t-1, hits: 1, seen: 0, last: 1}, {id: t-2, hits: 1, seen: 0, last: 1}]}
`));
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const go = goText(dir);
  // список — срезом (раньше *x.MemberIds для []string — не собиралось); чтение — только при непустом цикле (R22)
  assert.doesNotMatch(go, /\*x\.MemberIds/);
  assert.match(go, /if len\(eachIDs2\) > 0 \{\n\t+_ = loadNoteMembers\(x\.MemberIds\)/);
  // указатель одиночной необязательной ссылки — по-прежнему проверка nil и разыменование
  assert.match(go, /if x\.GroupID != nil \{\n\t+r1 := loadNoteGroup\(\*x\.GroupID\)/);
  goTest(dir);
  if (HAS_GO) { const p = jsonCLI(dir, 'parity'); assert.ok(p.ok, JSON.stringify(p.diagnostics)); }
});

test('путь после индекса списка читается до первого вызова: элемент по индексу, любой элемент для map/filter/вычисляемого индекса (R48)', () => {
  const cmd = (n: string, v: string, params = '') =>
    `  @by(Actor.Clerk) @from(S.Active)\n  @branch(#{ invokes: #[ #{ command: "tm.Hit" }, #{ command: "tm.Put", args: #{ v: "${v}", w: "tm.hits" } } ] })\n  ${n}(@ref(Team, "tm") tmId: string${params}): void;\n`;
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: 0, last: 0 })
model Team { id: string; @status status: S; hits: int64; seen: int64; last: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "g-1", teamId: "t-1" })
model Group { id: string; @status status: S; @ref(Team, "team") teamId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", memberIds: #[], n: 0 })
model Note { id: string; @status status: S; @refs(Group, "groups") memberIds: string[]; n: int64; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") @effect("last", "input.w") Put(v: int64, w: int64): void;
}
@commands(Note)
interface Notes {
${cmd('Idx0', 'self.groups[0].team.hits')}${cmd('Idx1', 'self.groups[1].team.hits')}${cmd('Map', 'self.groups.map(g, g.team.hits)[0]')}${cmd('Filt', "self.groups.filter(g, g.id != 'g-0')[0].team.hits")}${cmd('Comp', 'self.groups[self.n].team.hits')}${cmd('Cond', 'size(self.groups) > 0 ? self.groups[0].team.hits : 5')}${cmd('Root', 'gs[0].team.hits', ', @refs(Group, "gs") gsIds: string[]')}
}
`, SCEN([
    // ревью 1.8.0, viaindex: tm и self.groups[0].team — одна запись; check ждал seen=0, Go записывал 1
    ['idx0/same', 'memberIds: [g-1]', '{Idx0: {tmId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 0, last: 0}}'],
    // другой id: вызов меняет t-1, выражение читает t-0 — его значение
    ['idx0/other', 'memberIds: [g-0]', '{Idx0: {tmId: t-1}, by: Clerk}', '{Team: [{id: t-0, hits: 4, seen: 0}, {id: t-1, hits: 1, seen: 4}]}'],
    // второй индекс (невыбранная связь в given обязана быть — висячую ссылку check не пропускает; что читается только
    // выбранный элемент, видно по Go ниже)
    ['idx1/same', 'memberIds: [g-0, g-1]', '{Idx1: {tmId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['map/same', 'memberIds: [g-1, g-0]', '{Map: {tmId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['filt/same', 'memberIds: [g-0, g-1]', '{Filt: {tmId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['comp/same', 'memberIds: [g-0, g-1], n: 1', '{Comp: {tmId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['cond/same', 'memberIds: [g-1]', '{Cond: {tmId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['cond/empty', 'memberIds: []', '{Cond: {tmId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 5}}'],
    ['root/same', 'memberIds: []', '{Root: {tmId: t-1, gsIds: [g-1]}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 0}}'],
  ].map(([id, note, when, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Note: {id: n-1, status: Active, ${note}}, Group: [{id: g-0, status: Active, teamId: t-0}, {id: g-1, status: Active, teamId: t-1}], Team: [{id: t-0, status: Active, hits: 4}, {id: t-1, status: Active}]}
   when: ${when}
   then: ${then}
`).join('')));
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  const plan = jsonCLI(dir, 'explain', 'Note.Idx0').result;
  assert.match(JSON.stringify(plan), /self\.groups\[0\]\.team/);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const go = goText(dir);
  // литеральный индекс — только этот элемент, если он есть; map, filter, вычисляемый индекс — каждый элемент
  assert.match(go, /r1 := loadNoteGroups\(x\.MemberIds\)\n\t+if len\(r1\) > 0 \{\n\t+_ = loadGroupTeam\(r1\[0\]\.TeamID\) \/\/ self\.groups\[0\]\.team: до первого вызова/);
  assert.match(go, /if len\(r1\) > 1 \{\n\t+_ = loadGroupTeam\(r1\[1\]\.TeamID\)/);
  assert.match(go, /for _, e1 := range r1 \{\n\t+_ = loadGroupTeam\(e1\.TeamID\) \/\/ self\.groups\[\*\]\.team/);
  assert.match(go, /if len\(gs\(\)\) > 0 \{\n\t+_ = loadGroupTeam\(gs\(\)\[0\]\.TeamID\) \/\/ gs\[0\]\.team/);
  goTest(dir);
  if (HAS_GO) { const p = jsonCLI(dir, 'parity'); assert.ok(p.ok, JSON.stringify(p.diagnostics)); }
});

test('снимок до вызовов после преобразования списка: map, filter+map, литерал, конкатенация — источник элемента, а не второй индекс записи (R59)', () => {
  const cmd = (n: string, v: string) =>
    `  @by(Actor.Clerk) @from(S.Active)\n  @branch(#{ invokes: #[ #{ command: "tm.Hit" }, #{ command: "tm.Put", args: #{ v: "${v}", w: "tm.hits" } } ] })\n  ${n}(@ref(Team, "tm") tmId: string): void;\n`;
  const forms: [string, string][] = [
    ['Ctl', 'self.groups[0].team.hits'],                                   // контроль (R48)
    ['MapId', 'self.groups.map(g, g)[0].team.hits'],                       // ревью 1.9.0: mapid
    ['FilMap', 'self.groups.filter(g, true).map(g, g)[0].team.hits'],      // filmap
    ['Lit', '[self.groups[0]][0].team.hits'],                              // lit
    ['Concat', '(self.groups + self.groups)[1].team.hits'],                // concat (одноэлементный список)
    ['MapId1', 'self.groups.map(g, g)[1].team.hits'],                      // map сохраняет позиции: второй элемент
    ['LitSwap', '[self.groups[1], self.groups[0]][1].team.hits'],          // позиция литерала, не индекс операнда
    ['FilSecond', "self.groups.filter(g, g.id != 'g-0').map(g, g)[0].team.hits"],  // после filter — первый отобранный
    ['ConcatDiff', '(self.others + self.groups)[1].team.hits'],            // разные списки: порядок объединения
    ['MapComp', 'self.groups.map(g, g)[self.n].team.hits'],                // вычисляемый индекс — любой элемент
  ];
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: 0, last: 0 })
model Team { id: string; @status status: S; hits: int64; seen: int64; last: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "g-1", teamId: "t-1" })
model Group { id: string; @status status: S; @ref(Team, "team") teamId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", memberIds: #[], otherIds: #[], teamIds: #[], n: 0 })
model Note { id: string; @status status: S; @refs(Group, "groups") memberIds: string[]; @refs(Group, "others") otherIds: string[]; @refs(Team, "teams") teamIds: string[]; n: int64; }
@error model TooBig {}
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") @effect("last", "input.w") Put(v: int64, w: int64): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @guard("input.v < 3", TooBig) @effect("seen", "input.v") PutMax(v: int64): void;
}
@commands(Note)
interface Notes {
${forms.map(([n, v]) => cmd(n, v)).join('')}  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "teams.Hit" }, #{ command: "teams.Put", args: #{ v: "self.groups.map(g, g)[0].team.hits", w: "item.hits" } } ] })
  Each(): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "tm.Hit" }, #{ command: "tm.PutMax", args: #{ v: "self.groups.map(g, g)[0].team.hits" } } ] })
  Refuse(@ref(Team, "tm") tmId: string): void;
}
`, SCEN([
    // одна запись: вызов меняет t-1, аргумент читает снимок до вызовов — 0 (на 1.9.0 Go и оба стенда parity — 1)
    ...['Ctl', 'MapId', 'FilMap', 'Lit', 'Concat'].map(n => [`${n.toLowerCase()}/same`, 'memberIds: [g-1]', n, '{Team: {id: t-1, hits: 1, seen: 0, last: 0}}']),
    // разные записи: выбранный элемент — t-0 (hits 4), вызов меняет t-1
    ...['Ctl', 'MapId', 'FilMap', 'Lit', 'Concat'].map(n => [`${n.toLowerCase()}/other`, 'memberIds: [g-0]', n, '{Team: [{id: t-0, hits: 4, seen: 0}, {id: t-1, hits: 1, seen: 4}]}']),
    ['mapid1/same', 'memberIds: [g-0, g-1]', 'MapId1', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['mapid1/swap', 'memberIds: [g-1, g-0]', 'MapId1', '{Team: {id: t-1, hits: 1, seen: 4}}'],
    ['litswap/same', 'memberIds: [g-1, g-0]', 'LitSwap', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['litswap/other', 'memberIds: [g-0, g-1]', 'LitSwap', '{Team: {id: t-1, hits: 1, seen: 4}}'],
    ['filsecond/same', 'memberIds: [g-0, g-1]', 'FilSecond', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['concatdiff/same', 'memberIds: [g-1], otherIds: [g-0]', 'ConcatDiff', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['concatdiff/other', 'memberIds: [g-0], otherIds: [g-1]', 'ConcatDiff', '{Team: {id: t-1, hits: 1, seen: 4}}'],
    ['mapcomp/same', 'memberIds: [g-0, g-1], n: 1', 'MapComp', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    // повтор одного id в списке
    ['dup/same', 'memberIds: [g-1, g-1]', 'MapId1', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    // цикл: снимок до первого вызова цикла, item — запись итерации (её поля сверяет parity: last не задан)
    ['each/same', 'memberIds: [g-1], teamIds: [t-0, t-1]', 'Each', '{Team: [{id: t-0, hits: 5, seen: 0}, {id: t-1, hits: 1, seen: 0}]}'],
    // первый отказ — по значению снимка; Hit откатывается (состояние после отказа сверяют Go-тест и parity)
    ['refuse/other', 'memberIds: [g-0]', 'Refuse', '{error: TooBig}'],
    ['refuse/same', 'memberIds: [g-1]', 'Refuse', '{Team: {id: t-1, hits: 1, seen: 0}}'],
  ].map(([id, note, cmdName, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Note: {id: n-1, status: Active, ${note}}, Group: [{id: g-0, status: Active, teamId: t-0}, {id: g-1, status: Active, teamId: t-1}], Team: [{id: t-0, status: Active, hits: 4}, {id: t-1, status: Active}]}
   when: {${cmdName}: {${cmdName === 'Each' ? '' : 'tmId: t-1'}}, by: Clerk}
   then: ${then}
`).join('')));
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  // Postgres (SPEC_PG_URL): то же хранилищем в базе — Go-тесты и parity на обоих стендах
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8').replace(/kind: memory/, 'kind: postgres'));
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  if (pg) { const m = specscript(dir, 'evolve', '--write', 'init'); assert.ok(m.ok, m.out); }
  goTest(dir);
  if (HAS_GO) {
    const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : []));
    assert.ok(p.ok, JSON.stringify(p.diagnostics));
  }
  // ранние чтения — по плану исполнения и сгенерированному Go; ожидаемые пути заданы здесь, а не взяты из accessChains
  const ir = loadIR(join(dir, 'out/model.ir.json'));
  const early = (n: string) => commandPlan(ir, 'Note', n).branches.flatMap(b => b.ops).filter(o => o.kind === 'snapshot').flatMap(o => o.snap!.early.map(e => e.path));
  const want: Record<string, string[]> = {
    Ctl: ['self.groups[0].team'], MapId: ['self.groups[0].team'], Lit: ['self.groups[0].team'], MapId1: ['self.groups[1].team'],
    LitSwap: ['self.groups[0].team'], FilMap: ['self.groups[*].team'], Concat: ['self.groups[*].team'], FilSecond: ['self.groups[*].team'],
    ConcatDiff: ['self.groups[*].team', 'self.others[*].team'], MapComp: ['self.groups[*].team'], Refuse: ['self.groups[0].team'],
  };
  assert.deepEqual(early('Each'), ['self.groups[0].team']);
  for (const [n, paths] of Object.entries(want)) assert.deepEqual(early(n).sort(), paths, n);
  const go = goText(dir);
  // map(g, g)[0] — тот же раздел Go, что у литерального индекса: только этот элемент, если он есть
  assert.match(go, /func \(s \*NoteService\) mapId\([^]*?if len\(r1\) > 0 \{\n\t+_ = loadGroupTeam\(r1\[0\]\.TeamID\) \/\/ self\.groups\[0\]\.team: до первого вызова/);
  assert.match(go, /func \(s \*NoteService\) concat\([^]*?for _, e1 := range r1 \{\n\t+_ = loadGroupTeam\(e1\.TeamID\) \/\/ self\.groups\[\*\]\.team/);
});

test('ранние чтения после map: условие, необязательная связь, пустой и непустой цикл, невыбранная ветка — без нового отказа; испорченный план отклоняется (R59c, R59d)', () => {
  const put = (v: string) => `#{ command: "tm.Put", args: #{ v: "${v}", w: "0" } }`;
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: 0, last: 0 })
model Team { id: string; @status status: S; hits: int64; seen: int64; last: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "g-1", teamId: "t-1" })
model Group { id: string; @status status: S; @ref(Team, "team") teamId: string; @ref(Team, "alt") altId?: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", memberIds: #[], teamIds: #[], n: 0 })
model Note { id: string; @status status: S; @refs(Group, "groups") memberIds: string[]; @refs(Team, "teams") teamIds: string[]; n: int64; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") @effect("last", "input.w") Put(v: int64, w: int64): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "tm.Hit" }, ${put("size(self.groups) > 0 ? self.groups.map(g, g)[0].team.hits : 5")} ] })
  Guard(@ref(Team, "tm") tmId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "tm.Hit" }, ${put("self.groups.map(g, has(g.altId) ? g.alt.hits : 9)[0]")} ] })
  Opt(@ref(Team, "tm") tmId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "teams.Hit" }, #{ command: "teams.Put", args: #{ v: "self.groups.map(g, g)[0].team.hits", w: "0" } } ] })
  Loop(): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ when: "input.go", invokes: #[ #{ command: "tm.Hit" }, ${put("self.groups.map(g, g)[0].team.hits")} ] })
  @branch(#{ set: #{ n: "1" } })
  Pick(@ref(Team, "tm") tmId: string, go: boolean): void;
}
`, SCEN([
    ['guard/same', 'memberIds: [g-1]', '{Guard: {tmId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['guard/empty', 'memberIds: []', '{Guard: {tmId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 5}}'],
    ['opt/none', 'memberIds: [g-1]', '{Opt: {tmId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 9}}'],
    ['opt/same', 'memberIds: [g-2]', '{Opt: {tmId: t-1}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['loop/same', 'memberIds: [g-1], teamIds: [t-1]', '{Loop: {}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    // пустой цикл: выражение цикла не вычисляется — пустой список групп не даёт ошибки индекса
    ['loop/empty', 'memberIds: [], teamIds: []', '{Loop: {}, by: Clerk}', '{Team: {id: t-1, hits: 0, seen: 0}}'],
    ['pick/go', 'memberIds: [g-1]', '{Pick: {tmId: t-1, go: true}, by: Clerk}', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    // невыбранная ветка: её ранние чтения не выполняются — пустой список групп не мешает
    ['pick/skip', 'memberIds: []', '{Pick: {tmId: t-1, go: false}, by: Clerk}', '{Note: {n: 1}, Team: {id: t-1, hits: 0, seen: 0}}'],
  ].map(([id, note, when, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Note: {id: n-1, status: Active, ${note}}, Group: [{id: g-1, status: Active, teamId: t-1}, {id: g-2, status: Active, teamId: t-0, altId: t-1}], Team: [{id: t-0, status: Active, hits: 4}, {id: t-1, status: Active}]}
   when: ${when}
   then: ${then}
`).join('')));
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  const ir = loadIR(join(dir, 'out/model.ir.json'));
  const early = (n: string) => commandPlan(ir, 'Note', n).branches.flatMap(b => b.ops).filter(o => o.kind === 'snapshot').flatMap(o => o.snap!.early);
  assert.deepEqual(early('Guard').map(e => e.path), ['self.groups[0].team']);
  // тело map вычисляется для каждого элемента (Go specrt.Map и CEL) — его связь читается у всех; выбранный — отдельно
  assert.deepEqual(early('Opt').map(e => [e.path, !!e.optional]).sort(), [['self.groups[*].alt', true], ['self.groups[0].alt', true]]);
  // только цикл читает — при условии, что он не пуст (R22)
  assert.deepEqual(early('Loop').map(e => [e.path, e.loops]), [['self.groups[0].team', [1]]]);   // вторая запись invokesEach — Put
  assert.deepEqual(commandPlan(ir, 'Note', 'Pick').branches.map(b => b.ops.filter(o => o.kind === 'snapshot').flatMap(o => o.snap!.early.map(e => e.path))), [['self.groups[0].team'], []]);
  // R59d: проверяющий обход отклоняет испорченный план (искусственная мутация копии плана, не расхождение стендов)
  const damaged = (c: string, f: (p: CommandPlan) => void) => { const p = commandPlan(ir, 'Note', c); f(p); return planProblems(ir, p); };
  const snap = (p: CommandPlan) => p.branches[0].ops.find(o => o.kind === 'snapshot')!.snap!;
  for (const n of ['Guard', 'Opt', 'Loop', 'Pick']) assert.deepEqual(damaged(n, () => {}), [], n);
  assert.deepEqual(damaged('Guard', p => { snap(p).early = []; }), ['Note.Guard: ветка #0: нет чтения self.groups[0].team до первого вызова — запись может изменить вызов, а читает следующий']);
  assert.match(damaged('Guard', p => { (snap(p).early[0].steps![2] as any).index = 1; }).join('\n'), /self\.groups\[0\]\.team — шаги .*"index":1.*а нужно .*"index":0/);
  assert.deepEqual(damaged('Loop', p => { snap(p).early[0].loops = [0]; }), ['Note.Loop: ветка #0: чтение self.groups[0].team — циклы [0], а читают [1]']);
  assert.deepEqual(damaged('Loop', p => { delete snap(p).early[0].loops; }), ['Note.Loop: ветка #0: чтение self.groups[0].team — циклы [], а читают [1]']);
  assert.ok(damaged('Opt', p => { snap(p).early = snap(p).early.filter(e => e.path !== 'self.groups[*].alt'); }).some(x => x.includes('нет чтения self.groups[*].alt')));
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8').replace(/kind: memory/, 'kind: postgres'));
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  if (pg) { const m = specscript(dir, 'evolve', '--write', 'init'); assert.ok(m.ok, m.out); }
  const go = goText(dir);
  // необязательная связь: указатель проверяется до загрузки; цикл — только если не пуст
  assert.match(go, /if e1\.AltID != nil \{\n\t+_ = loadGroupAlt\(\*e1\.AltID\) \/\/ self\.groups\[\*\]\.alt/);
  assert.match(go, /if len\(eachIDs2\) > 0 \{\n\t+\{\n\t+r1 := loadNoteGroups\(x\.MemberIds\)\n\t+if len\(r1\) > 0 \{\n\t+_ = loadGroupTeam\(r1\[0\]\.TeamID\)/);   // цикл Put — второй
  goTest(dir);
  if (HAS_GO) { const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : [])); assert.ok(p.ok, JSON.stringify(p.diagnostics)); }
});

test('запись связи как значение: map(g, g.team), литерал, ветка ?: — Go собирается, указатель разыменован один раз, снимок до вызовов (R60)', () => {
  const cmd = (n: string, v: string) =>
    `  @by(Actor.Clerk) @from(S.Active)\n  @branch(#{ invokes: #[ #{ command: "tm.Hit" }, #{ command: "tm.Put", args: #{ v: "${v}" } } ] })\n  ${n}(@ref(Team, "tm") tmId: string): void;\n`;
  const forms: [string, string][] = [
    ['MapRel', 'self.groups.map(g, g.team)[0].hits'],                                   // ревью 1.9.0: maprel
    ['MapId', 'self.groups.map(g, g)[0].team.hits'],                                    // запись списка — уже значение
    ['MapHits', 'self.groups.map(g, g.team.hits)[0]'],                                  // скалярное поле
    ['MapGuard', 'size(self.groups) > 0 ? self.groups.map(g, g.team)[0].hits : 5'],     // пустой список под условием
    ['MapOpt', 'self.groups.map(g, has(g.altId) ? g.alt : g.team)[0].hits'],            // необязательная связь под has, ветка ?:
    ['LitRel', '[self.groups[0].team][0].hits'],                                         // запись связи в литерале
    ['LitRoot', '[tm][0].hits'],                                                         // связь команды в литерале
    ['LitSelf', 'size([self][0].memberIds)'],
    ['MapSelf', 'size(self.groups.map(g, self)[0].memberIds)'],
    ['CondSelf', 'size((true ? self : self).memberIds)'],
    ['MapExists', 'self.groups.map(g, g.team).exists(t, t.hits > 0) ? 7 : 3'],          // элемент нового списка — запись Team
  ];
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: 0 })
model Team { id: string; @status status: S; hits: int64; seen: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "g-1", teamId: "t-1" })
model Group { id: string; @status status: S; @ref(Team, "team") teamId: string; @ref(Team, "alt") altId?: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", memberIds: #[] })
model Note { id: string; @status status: S; @refs(Group, "groups") memberIds: string[]; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") Put(v: int64): void;
}
@commands(Note)
interface Notes {
${forms.map(([n, v]) => cmd(n, v)).join('')}}
`, SCEN([
    // та же запись: снимок до вызовов — 0; другая (t-0, hits 4) — 4
    ...['MapRel', 'MapId', 'MapHits', 'MapGuard', 'LitRel'].flatMap(n => [
      [`${n.toLowerCase()}/same`, 'memberIds: [g-1]', n, '{Team: {id: t-1, hits: 1, seen: 0}}'],
      [`${n.toLowerCase()}/other`, 'memberIds: [g-0]', n, '{Team: [{id: t-0, hits: 4, seen: 0}, {id: t-1, hits: 1, seen: 4}]}']]),
    ['mapguard/empty', 'memberIds: []', 'MapGuard', '{Team: {id: t-1, hits: 1, seen: 5}}'],
    ['mapopt/none', 'memberIds: [g-1]', 'MapOpt', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['mapopt/alt', 'memberIds: [g-2]', 'MapOpt', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ['litroot/same', 'memberIds: []', 'LitRoot', '{Team: {id: t-1, hits: 1, seen: 0}}'],
    ...['LitSelf', 'MapSelf', 'CondSelf'].map(n => [n.toLowerCase(), 'memberIds: [g-1]', n, '{Team: {id: t-1, hits: 1, seen: 1}}']),
    ['mapexists/same', 'memberIds: [g-1]', 'MapExists', '{Team: {id: t-1, hits: 1, seen: 3}}'],
    ['mapexists/other', 'memberIds: [g-1, g-0]', 'MapExists', '{Team: {id: t-1, hits: 1, seen: 7}}'],
  ].map(([id, note, cmdName, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Note: {id: n-1, status: Active, ${note}}, Group: [{id: g-0, status: Active, teamId: t-0}, {id: g-1, status: Active, teamId: t-1}, {id: g-2, status: Active, teamId: t-0, altId: t-1}], Team: [{id: t-0, status: Active, hits: 4}, {id: t-1, status: Active}]}
   when: {${cmdName}: {tmId: t-1}, by: Clerk}
   then: ${then}
`).join('')));
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  if (pg) writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8').replace(/kind: memory/, 'kind: postgres'));
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  if (pg) { const m = specscript(dir, 'evolve', '--write', 'init'); assert.ok(m.ok, m.out); }
  const go = goText(dir);
  // разыменование — только на границе значения, один раз; доступ к полю без него; публичные типы прежние
  assert.match(go, /specrt\.Map\(loadNoteGroups\([^)]*\), func\(g Group\) Team \{ return \*loadGroupTeam\(g\.TeamID\) \}\)/);
  assert.match(go, /\[\]Team\{\*loadGroupTeam\(specrt\.At\(loadNoteGroups\([^)]*\), 0\)\.TeamID\)\}/);
  assert.match(go, /\[\]Team\{\*tm(Before)?\(\)\}/);
  assert.doesNotMatch(go, /\*\*load|\*\*tm/);
  assert.match(go, /loadGroupTeam\(g\.TeamID\)\.Hits/);
  goTest(dir);
  if (HAS_GO) { const p = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : [])); assert.ok(p.ok, JSON.stringify(p.diagnostics)); }
});

test('роль, объявленная, но нигде не разрешённая (только в сценарии отказа): Go-тесты собираются, отказ по роли проверяется — команда, запрос, чтение, с as и без (R63)', () => {
  const model = `
enum Actor { Clerk, Vet, Nurse, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1", n: 0 })
@readBy(Actor.Clerk)
model Case { id: string; @status status: S; n: int64; }
@commands(Case)
interface Cases {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("n", "1") Touch(): void;
  @by(Actor.Vet) @from(S.Active) @keepStatus @effect("n", "2") Look(): void;
}
@views(Case)
interface CaseViews { @by(Actor.Clerk) @orderBy("id") All(): Case[]; }
`;
  const G = 'given: {Case: {id: c-1, status: Active}}';
  const sc = (id: string, act: string, then: string) => ` - id: ${id}
   section: s
   title: ${id}
   ${G}
   ${act}
   then: ${then}
`;
  const dir = project(model, SCEN([
    // Nurse — объявлена, но ни одна операция её не разрешает: в domain нет ActorNurse (на 1.9.0 — undefined: domain.ActorNurse)
    sc('cmd/nurse', 'when: {Touch: {}, by: Nurse}', '{error: ActorNotAllowed}'),
    sc('cmd/nurse-as', 'when: {Touch: {}, by: Nurse, as: n-7}', '{error: ActorNotAllowed}'),
    sc('query/nurse', 'query: {All: {}, by: Nurse}', '{error: ActorNotAllowed}'),
    sc('read/nurse', 'read: {Case: c-1, by: Nurse}', '{error: ActorNotAllowed}'),
    // Vet — участник другой операции: константа ActorVet есть, отказ тот же
    sc('cmd/vet', 'when: {Touch: {}, by: Vet}', '{error: ActorNotAllowed}'),
    sc('cmd/clerk', 'when: {Touch: {}, by: Clerk}', '{Case: {n: 1}}'),
  ].join('')));
  const c = jsonCLI(dir, 'check');
  assert.deepEqual(c.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`), []);
  assert.equal(c.summary.passed, 6);
  // по HTTP Nurse не принимается (401): предупреждение — по сценарию с Nurse, у Vet (есть в External) — нет
  assert.deepEqual(c.diagnostics.filter((d: any) => d.code === 'scenario.http-role').map((d: any) => [d.scenario, d.field, d.severity]),
    [['cmd/nurse', 'when.by', 'warning'], ['cmd/nurse-as', 'when.by', 'warning'], ['query/nurse', 'query.by', 'warning'], ['read/nurse', 'read.by', 'warning']]);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const go = goText(dir);
  assert.equal(go.match(/t\.Log\("роль Nurse не принимается по HTTP — сценарий проверен прямым вызовом"\)/g)?.length, 4);
  assert.doesNotMatch(go, /роль Vet не принимается/);
  assert.doesNotMatch(go, /domain\.ActorNurse\b/);
  assert.match(go, /domain\.Actor\{Role: domain\.RoleNurse\}/);
  assert.match(go, /domain\.Actor\{Role: domain\.RoleNurse, ID: "n-7"\}/);
  assert.match(go, /domain\.ActorVet\b/);
  goTest(dir);
  // через HTTP: Vet — 403 ActorNotAllowed от транспорта; Nurse — прямой вызов (через HTTP был бы 401)
  const via = process.env.SPEC_VIA;
  process.env.SPEC_VIA = 'http';
  try { goTest(dir); } finally { if (via === undefined) delete process.env.SPEC_VIA; else process.env.SPEC_VIA = via; }
  if (HAS_GO) { const p = jsonCLI(dir, 'parity'); assert.ok(p.ok, JSON.stringify(p.diagnostics)); }
  // опечатка в роли — ошибка сценария до Go
  const typo = project(model, SCEN(sc('cmd/typo', 'when: {Touch: {}, by: Nurs}', '{error: ActorNotAllowed}')));
  const t = jsonCLI(typo, 'check');
  const d = t.diagnostics.find((x: any) => x.severity === 'error');
  assert.ok(d && /Nurs/.test(d.message) && d.scenario === 'cmd/typo', JSON.stringify(t.diagnostics));
  assert.ok(!specscript(typo, 'gen').ok);
});

test('книга: строка then — по явному id, иначе по индексу в given; on не перенумеровывает then, статус цели — только из её строки; «изменено» — только при известном отличии (R61)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active, Closed }
@aggregate @initial(S.Active) @terminal(S.Closed)
@sample(#{ id: "d-1", note: "" })
model Deputy { id: string; @status status: S; note: string; }
@commands(Deputy)
interface Deputies {
  @by(Actor.Clerk) @from(S.Active) @to(S.Closed) Touch(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("note", "'x'") Mark(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("note", "''") Keep(): void;
  @by(Actor.Clerk) @factory @to(S.Active) Open(id: string): void;
}`;
  const G = 'given: {Deputy: [{id: d-1, status: Active}, {id: d-2, status: Active}]}';
  const sc = (id: string, when: string, then: string, given = G) => ` - id: ${id}
   section: s
   title: ${id}
   ${given}
   when: ${when}
   then: ${then}
`;
  const dir = project(model, SCEN([
    // ревью 1.9.0, target: строки без id — по индексу; d-2 — цель, d-1 — соседняя
    sc('target', '{Touch: {}, by: Clerk, on: d-2}', '{Deputy: [{status: Active}, {status: Closed}]}'),
    // явные id в обратном порядке
    sc('reverse', '{Touch: {}, by: Clerk, on: d-2}', '{Deputy: [{id: d-2, status: Closed}, {id: d-1, status: Active}]}'),
    // ожидания для цели нет — одна строка про соседнюю запись (с id и без): статус цели не дорисовывается
    sc('skip-id', '{Touch: {}, by: Clerk, on: d-2}', '{Deputy: [{id: d-1, status: Active}]}'),
    sc('skip-index', '{Touch: {}, by: Clerk, on: d-2}', '{Deputy: [{status: Active}]}'),
    // известное отличие от given — «изменено»; то же значение — «проверяются поля»
    sc('changed', '{Mark: {}, by: Clerk, on: d-2}', '{Deputy: [{id: d-2, note: x}]}'),
    sc('same', '{Keep: {}, by: Clerk, on: d-2}', '{Deputy: [{id: d-2, note: ""}]}'),
    sc('factory', '{Open: {id: d-3}, by: Clerk}', '{created: {Deputy: {id: d-3, status: Active}}}', 'given: {}'),
  ].join('')));
  writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8') + 'render: { html: true }\n');
  const c = jsonCLI(dir, 'check');
  assert.deepEqual(c.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`), []);
  assert.equal(c.summary.passed, 7);
  const r = specscript(dir, 'render');
  assert.ok(r.ok, r.out);
  const md = readFileSync(join(dir, 'out/scenarios.md'), 'utf8');
  const card = (id: string) => { const i = md.indexOf(`\`${id}\``); assert.ok(i > 0, id); const j = md.indexOf('<a id="sc-', i); return md.slice(i, j < 0 ? undefined : j); };
  // ход: до — статус цели, после — из её строки then
  for (const id of ['target', 'reverse']) {
    const x = card(id);
    assert.match(x, /Active → \*\*Touch\*\* → Closed/, id);
    assert.match(x, /\*\*Deputy d-1 после действия\*\*\n\n(- Id: \*\*d-1\*\*\n)?- Status: \*\*Active\*\*/, id);
    assert.match(x, /\*\*Deputy d-2 \(цель действия\) после действия\*\*\n\n(- Id: \*\*d-2\*\*\n)?- Status: \*\*Closed\*\*/, id);
  }
  for (const id of ['skip-id', 'skip-index']) {
    const x = card(id);
    assert.doesNotMatch(x, /→ \*\*Touch\*\* → (Active|Closed)/, id);       // статус цели не дорисован
    assert.match(x, /→ \*\*Touch\*\* → проверяются поля: status/, id);   // d-1 не изменилась — не «изменено»
    assert.match(x, /\*\*Deputy d-1 после действия\*\*/, id);
    assert.doesNotMatch(x, /d-2 \(цель действия\) после действия/, id);
  }
  assert.match(card('changed'), /→ \*\*Mark\*\* → изменено: note/);
  assert.match(card('same'), /→ \*\*Keep\*\* → проверяются поля: note/);
  assert.match(card('factory'), /\*\*Open\*\* → Active/);
  // HTML и схема хода — из той же карточки
  const html = readFileSync(join(dir, 'out/html/scenarios.html'), 'utf8');
  const hcard = (id: string) => { const i = html.indexOf(`id="sc-${id}"`); assert.ok(i > 0, id); return html.slice(i, html.indexOf('</article>', i)); };
  assert.match(hcard('target'), /Deputy d-2 \(цель действия\) после действия/);
  assert.match(hcard('target'), /<svg[\s\S]*Closed[\s\S]*<\/svg>/);
  const svg = hcard('skip-index').match(/<svg[\s\S]*?<\/svg>/)?.[0] ?? '';
  assert.match(svg, /<title[^>]*>До действия: Active → Действие: Touch → Ожидается: проверяются поля: status<\/title>/);   // подпись схемы
  assert.match(hcard('target').match(/<svg[\s\S]*?<\/svg>/)?.[0] ?? '', /Ожидается: Closed<\/title>/);
});

test('события сценария: имена с кратностью, поля одноимённых — по порядку, очерёдность разных не проверяется — и так же сказано в книге; events: [] и withdrawn: [] — видимые проверки (R62)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@notify(#{ to: "'u-1'", text: "'x'", key: "'k:' + event.id" })
@event model Pinged { id: string; }
@unnotify(#{ key: "'k:' + event.id" })
@event model Ponged { id: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "k-1" })
model Kid { id: string; @status status: S; }
@commands(Kid)
interface Kids { @by(Actor.Clerk, Actor.System) @from(S.Active) @keepStatus @emits(Pinged) Ping(): void; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", kidIds: #[] })
model Box { id: string; @status status: S; @refs(Kid, "kids") kidIds: string[]; }
@commands(Box)
interface Boxes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @emits(Pinged, Ponged) Both(): void;
  @by(Actor.Clerk) @from(S.Active) @branch(#{ invokesEach: #{ command: "kids.Ping" } }) All(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus Quiet(): void;
}`;
  const G = 'given: {Box: {id: b-1, status: Active, kidIds: [k-1, k-2]}, Kid: [{id: k-1, status: Active}, {id: k-2, status: Active}]}';
  const sc = (id: string, cmd: string, then: string) => ` - id: ${id}
   section: s
   title: ${id}
   ${G}
   when: {${cmd}: {}, by: Clerk, on: b-1}
   then: ${then}
`;
  const good = [
    sc('order', 'Both', '{events: [Pinged, Ponged], withdrawn: ["k:b-1"]}'),
    sc('swap', 'Both', '{events: [Ponged, Pinged], withdrawn: ["k:b-1"]}'),            // перестановка разных имён — проходит
    sc('same-data', 'All', '{events: [{Pinged: {id: k-1}}, {Pinged: {id: k-2}}]}'),      // поля одноимённых — по порядку
    sc('none', 'Quiet', '{events: [], withdrawn: []}'),
    sc('default', 'Quiet', '{Box: {id: b-1}}'),
  ];
  const dir = project(model, SCEN(good.join('')));
  const c = jsonCLI(dir, 'check');   // без --strict: пробелы покрытия (не все команды и ячейки) здесь не предмет
  assert.ok(c.ok, JSON.stringify(c.diagnostics.filter((d: any) => d.severity === 'error')));
  assert.equal(c.summary.passed, 5);
  assert.ok(specscript(dir, 'gen').ok);
  goTest(dir);   // Go сравнивает так же: swap проходит
  // контроли: лишнее, пропажа, перестановка данных одноимённых, нет ключа events при событиях — отказ check и Go
  const bad = (id: string, cmd: string, then: string, msg: RegExp) => {
    const p = project(model, SCEN(sc(id, cmd, then)));
    const j = jsonCLI(p, 'check');
    const e = j.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n');
    assert.match(e, msg, id);
    if (!HAS_GO) return;
    // Go-тест того же ожидания: та же реакция (gen пишет тесты и при несогласии сценария с моделью)
    const g = specscript(p, 'gen');
    assert.ok(g.ok, g.out);
    const env = { ...process.env, GOPROXY: 'off', GOFLAGS: '-mod=mod' };
    assert.equal(spawnSync('go', ['mod', 'tidy'], { cwd: join(p, 'go'), encoding: 'utf8', env }).status, 0);
    const r = spawnSync('go', ['test', '-count=1', '-v', '-run', `^TestScenario_${id.replace(/[^A-Za-z0-9]/g, '_')}$`, './tests'], { cwd: join(p, 'go'), encoding: 'utf8', env });
    assert.notEqual(r.status, 0, `${id}: Go-тест прошёл\n${r.stdout}`);
    assert.match(r.stdout, new RegExp(`--- FAIL: TestScenario_${id.replace(/[^A-Za-z0-9]/g, '_')}`), r.stdout + r.stderr);   // тест действительно запускался
  };
  bad('extra', 'Quiet', '{events: [Pinged]}', /события \[Pinged\], модель даёт \[\]/);
  bad('lost', 'Both', '{events: [Pinged]}', /события \[Pinged\], модель даёт \[Pinged, Ponged\]/);
  bad('data-swap', 'All', '{events: [{Pinged: {id: k-2}}, {Pinged: {id: k-1}}]}', /Pinged\.id = "k-2", модель даёт "k-1"/);
  bad('nokey', 'Both', '{Box: {id: b-1}}', /события \[\], модель даёт \[Pinged, Ponged\]/);
  // книга: заголовок и пояснение без обещания очерёдности; схема — без номеров и стрелок между событиями
  writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8') + 'render: { html: true }\n');
  assert.ok(specscript(dir, 'render').ok);
  const md = readFileSync(join(dir, 'out/scenarios.md'), 'utf8'), html = readFileSync(join(dir, 'out/html/scenarios.html'), 'utf8');
  for (const t of [md, html]) {
    assert.doesNotMatch(t, /События по порядку/);
    assert.match(t, /События в записи сценария/);
    assert.match(t, /Проверяются имена и количество событий; поля одноимённых событий сопоставляются по их порядку\. Общая очерёдность разных событий не проверяется\./);
    assert.match(t, /События в записи сценария \(очерёдность не проверяется\): Ponged, Pinged/);
    assert.match(t, /Событий нет \(в сценарии — events: \\?\[\\?\]; проверяется, что их не было\)/);
    assert.match(t, /Снятий нет \(в сценарии — withdrawn: \\?\[\\?\]; проверяется, что их не было\)/);
  }
  const card = (id: string) => { const i = md.indexOf(`\`${id}\``); const j = md.indexOf('<a id="sc-', i); return md.slice(i, j < 0 ? undefined : j); };
  assert.match(card('none'), /→ \*\*Quiet\*\* → событий нет/);
  assert.doesNotMatch(card('default'), /Событий нет|событий нет/);   // умолчание разбора не приписывается автору
  const evSvg = html.match(/<svg[^>]*aria-labelledby="flow-sc-swap-ev1-t"[\s\S]*?<\/svg>/)?.[0] ?? '';
  assert.ok(evSvg, 'нет схемы событий');
  assert.doesNotMatch(evSvg, /class="arrow"|Событие \d/);
});

test('книга, «Где применяется»: правило — только свободный идентификатор в выражениях владельца, как написаны; не поле, не строка, не имя в макросе, не статус; прямое использование и цепочка через правило (R64)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active, closed }
@error model Bad {}
@rule("closed", "self.id == 'x'", "Только для x")
@rule("open", "!closed", "Не x")
@rule("viaLet", "self.id != ''", "Через let")
@rule("never", "true", "Нигде")
@aggregate @initial(S.Active) @terminal(S.closed)
@sample(#{ id: "d-1", closedNote: "", tags: #[] })
@readGuard("open")
model Deputy { id: string; @status status: S; closedNote: string; tags: string[]; }
@commands(Deputy)
interface Deputies {
  @by(Actor.Clerk) @from(S.Active) @to(S.closed) Touch(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("closedNote", "'closed'") Lit(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("self.tags.all(closed, closed != '')", Bad) Macro(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("closed", Bad) Guarded(): void;
  @by(Actor.Clerk) @from(S.Active) @branch(#{ when: "closed", to: S.closed }) @branch(#{ to: S.Active }) Branchy(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @let("ok", "viaLet", "можно") @guard("ok", Bad) Letty(): void;
}
@views(Deputy)
interface DeputyViews { @by(Actor.Clerk) @orderBy("id") @filter("closed") Closed(): Deputy[]; @by(Actor.Clerk) @orderBy("id") @filter("self.closedNote == 'closed'") Noted(): Deputy[]; }
@rule("closed", "self.id == 'y'", "Только для y (Other)")
@aggregate @initial(S.Active) @terminal(S.closed)
@sample(#{ id: "o-1" })
model Other { id: string; @status status: S; }
@commands(Other)
interface Others { @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("closed", Bad) Mine(): void; }`;
  const dir = project(model, SCEN(''));
  const r = specscript(dir, 'render');
  assert.ok(r.ok, r.out);
  const md = readFileSync(join(dir, 'out/model.md'), 'utf8');
  const row = (agg: string, rule: string) => md.split('\n').find(l => l.includes(`id="rule-${agg}-${rule}"`)) ?? '';
  const whereOf = (agg: string, rule: string) => row(agg, rule).split(' | ').pop()!.replace(/ \|$/, '');
  // closed: guard, ветка, фильтр представления; через правило open; не Touch (@to — статус), не Lit (строка), не Macro (локальное имя), не Noted (строка)
  assert.equal(whereOf('deputy', 'closed'), '[Guarded](#guarded), [Branchy](#branchy), [Closed](#closed), правило [Не x](#rule-deputy-open)');
  // open — в @readGuard
  assert.equal(whereOf('deputy', 'open'), '[кто видит по id](#read-deputy)');
  // в @let команды
  assert.equal(whereOf('deputy', 'vialet'), '[Letty](#letty)');
  assert.equal(whereOf('deputy', 'never'), '—');
  // одноимённое правило другого агрегата — свои места и своя ссылка
  assert.equal(whereOf('other', 'closed'), '[Mine](#mine)');
  // каждая ссылка «Где применяется» ведёт на существующий якорь (<a id="…">)
  for (const rule of [['deputy', 'closed'], ['deputy', 'open'], ['deputy', 'vialet'], ['other', 'closed']])
    for (const [, href] of whereOf(rule[0], rule[1]).matchAll(/\]\(#([^)]+)\)/g)) assert.ok(md.includes(`<a id="${href}"></a>`), `${rule.join('.')}: #${href}`);
});

test('книга, создание другим агрегатом: условия ветки и creates.when — в контексте источника (подписи его полей, его правила, @let, «иначе») — в тексте и на схеме одинаково (R65)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@rule("big", "self.amount > 10", "крупный заказ")
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "o-1", amount: 0, code: "" })
model Order { id: string; @status status: S; @label("сумма заказа") amount: int64; @label("код заказа") code: string; }
@rule("big", "self.amount > 1000", "крупный счёт")
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", amount: 0, code: "" })
model Bill { id: string; @status status: S; @label("сумма счёта") amount: int64; @label("код счёта") code: string; }
@commands(Order)
interface Orders {
  @by(Actor.Clerk) @from(S.Active)
  @let("coded", "self.code != ''", "с кодом")
  @branch(#{ when: "big", creates: #{ aggregate: "Bill", status: S.Active, id: "'b-' + self.id", when: "coded", set: #{ amount: "self.amount", code: "self.code" } } })
  @branch(#{ creates: #{ aggregate: "Bill", status: S.Active, id: "'s-' + self.id", when: "self.amount > 0", set: #{ amount: "self.amount", code: "self.code" } } })
  Close(): void;
}`;
  const dir = project(model, SCEN(''));
  writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8') + 'render: { html: true }\n');
  const r = specscript(dir, 'render');
  assert.ok(r.ok, r.out);
  const md = readFileSync(join(dir, 'out/model.md'), 'utf8'), html = readFileSync(join(dir, 'out/html/model.html'), 'utf8');
  const made = md.split('\n').filter(l => l.startsWith('**Создание:**') && l.includes('создаёт другой агрегат'));
  assert.equal(made.length, 1, md);
  const text = made[0];
  // правило источника (Order.big «крупный заказ»), а не одноимённое правило Bill; @let — по названию; поля — подписи Order
  assert.match(text, /крупный заказ/);
  assert.doesNotMatch(text, /крупный счёт|сумма счёта|код счёта/);
  assert.match(text, /с кодом|код заказа/);
  assert.match(text, /иначе/);
  assert.match(text, /сумма заказа/);
  // схема (HTML) — те же условия
  const lanes = [...html.matchAll(/Новая запись → Order: Close → Active<\/a><\/figcaption><p class="note">([\s\S]*?)<\/p>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
  assert.equal(lanes.length, 2, html.slice(html.indexOf('Как появляется запись'), html.indexOf('Как появляется запись') + 2000));
  assert.match(lanes.join(' | '), /крупный заказ/);
  assert.match(lanes.join(' | '), /Иначе/);
  assert.match(lanes.join(' | '), /сумма заказа/);
  assert.doesNotMatch(lanes.join(' | '), /крупный счёт|сумма счёта|код счёта/);
});

test('книга, агрегат без своих команд: вместо пустой таблицы «Что можно в каждом статусе» — пояснение, в содержании — «Команды — нет»; Markdown и HTML без сырой разметки (R68)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "o-1" })
model Order { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1" })
model Bill { id: string; @status status: S; }
@commands(Order)
interface Orders {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ creates: #{ aggregate: "Bill", status: S.Active, id: "'b-' + self.id" } })
  Close(): void;
}`;
  const dir = project(model, SCEN(''));
  writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8') + 'render: { html: true }\n');
  const r = specscript(dir, 'render');
  assert.ok(r.ok, r.out);
  const md = readFileSync(join(dir, 'out/model.md'), 'utf8'), html = readFileSync(join(dir, 'out/html/model.html'), 'utf8');
  const bill = md.slice(md.indexOf('<a id="bill"></a>'));
  assert.doesNotMatch(bill, /\| Статус \|\s*\|/, bill);                       // нет таблицы без колонок
  assert.match(bill, /Команд над созданной записью нет — таблицы «статус × команда» нет; создание — выше\./);
  assert.match(bill, /Своих команд нет: записи создаёт другой агрегат, после создания команды их не меняют\./);
  assert.match(md, /\[2\.\d+\. Команды\]\(#bill-commands\) — нет/);
  assert.doesNotMatch(md, /Команды\]\(#bill-commands\): \n|Команды\]\(#bill-commands\):\s*$/m);
  // у Order таблица на месте
  assert.match(md, /\| Статус \| \[[^\]]+\]\(#close\) \|/);
  // HTML: таблица не осталась сырой разметкой
  assert.doesNotMatch(html, /\| Статус \||\| --- \|/);
  assert.match(html, /Команд над созданной записью нет/);
  // R69: длинный код без пробелов (имя индекса, условие CEL) переносится — на узком экране страница не шире окна
  assert.match(html, /code\{[^}]*overflow-wrap:anywhere/);
});

test('parity --include-reads: запросы и чтения сверяются с Go; мутации видимости, границы даты, порядка, масштаба, счётчика и страницы — parity.mismatch; повтор версии 2 (P01–P07)', () => {
  const model = `
enum Actor { Clerk, System }
enum S { Active }
@readGuard("self.owner == actor.id")
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "d-1", title: "", due: "2026-03-05", owner: "", price: 0 })
model Doc { id: string; @status status: S; title: string; due: plainDate; owner: string; @scale(2) price: int64; }
@commands(Doc)
interface Docs { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("title", "input.title") Rename(title: string): void; }
@views(Doc)
interface DocViews {
  @by(Actor.Clerk) @filter("self.due >= input.from") @orderBy("title") @page(2) @count
  Since(from: plainDate): Doc[];
}`;
  const G = `given:
     Doc:
       - { id: d-1, status: Active, title: Альфа, due: 2026-03-05, owner: u1, price: "12.50" }
       - { id: d-2, status: Active, title: Бета, due: 2026-03-04, owner: u2, price: "1.00" }
       - { id: d-3, status: Active, title: Гамма, due: 2026-03-06, owner: u1, price: "3.10" }
       - { id: d-4, status: Active, title: Дельта, due: 2026-03-07, owner: u1, price: "0.05" }`;
  const sc = (id: string, body: string) => ` - id: ${id}
   section: s
   title: ${id}
   ${G}
   ${body}
`;
  const scen = SCEN([
    sc('rename', 'when: {Rename: {title: Омега}, on: d-1, by: Clerk}\n   then: {Doc: {id: d-1, title: Омега}}'),
    sc('read-own', 'read: {Doc: d-1, by: Clerk, as: u1}\n   then: {Doc: {title: Альфа, price: "12.50"}}'),
    sc('read-alien', 'read: {Doc: d-2, by: Clerk, as: u1}\n   then: {error: NotFound}'),
    sc('since', 'query: {Since: {from: 2026-03-05}, by: Clerk}\n   then: {ids: [d-1, d-3], more: true}'),
    sc('since-next', 'query: {Since: {from: 2026-03-05}, after: d-3, by: Clerk}\n   then: {ids: [d-4], more: false}'),
    sc('since-count', 'query: {Since: {from: 2026-03-05}, count: true, by: Clerk}\n   then: {count: 3}'),
  ].join(''));
  const dir = project(model, scen);
  const c = jsonCLI(dir, 'check');
  assert.ok(c.ok, JSON.stringify(c.diagnostics.filter((d: any) => d.severity === 'error')));
  assert.ok(specscript(dir, 'gen').ok);
  goTest(dir);
  const plain = jsonCLI(dir, 'parity');
  assert.ok(plain.ok, JSON.stringify(plain.diagnostics));
  assert.deepEqual([plain.result.scenarios, plain.result.steps, 'reads' in plain.result], [1, 1, false]);
  const all = jsonCLI(dir, 'parity', '--include-reads');
  assert.ok(all.ok, JSON.stringify(all.diagnostics));
  assert.deepEqual(all.result.reads, { queries: 3, reads: 2, steps: 5 });
  assert.deepEqual(all.result.failures, []);
  // без флага выбор запроса — ошибка ввода, а не успешный нулевой прогон
  const notCmd = jsonCLI(dir, 'parity', '--scenario', 'since');
  assert.equal(notCmd.ok, false);
  assert.match(notCmd.diagnostics[0].message, /since — запрос; добавьте --include-reads/);
  assert.equal(notCmd.diagnostics[0].code, 'cli.option');
  // P06: по одной мутации сгенерированного Go (копия проекта) — расхождение с id, стендом, путём и значениями
  const views = join(dir, 'go/domain/doc/zz_views.go'), read = join(dir, 'go/domain/doc/zz_read.go');
  const mutate = (file: string, from: string, to: string, scenario: string, path: RegExp, values: RegExp) => {
    const before = readFileSync(file, 'utf8');
    assert.equal(before.split(from).length, 2, `${scenario}: мутация не найдена или не одна: ${from}`);
    writeFileSync(file, before.replace(from, to));
    forgeMark(dir);
    try {
      const r = jsonCLI(dir, 'parity', '--include-reads', '--scenario', scenario);
      assert.equal(r.ok, false, `${scenario}: мутация не обнаружена`);
      const m = r.diagnostics.filter((d: any) => d.code === 'parity.mismatch');
      assert.equal(m.length, 1, JSON.stringify(r.diagnostics));
      assert.equal(m[0].scenario, scenario);
      assert.match(m[0].field, path);
      assert.match(m[0].message, new RegExp(`^${scenario} \\(memory, `));
      assert.match(m[0].message, values);
      assert.equal(r.result.failures[0].kind, scenario.startsWith('read') ? 'read' : 'query');
      return r;
    } finally { writeFileSync(file, before); forgeMark(dir); }
  };
  mutate(read, 'if !(x.Owner == actor.ID) {', 'if false && !(x.Owner == actor.ID) {', 'read-alien', /^error$/, /"NotFound" → отсутствует/);
  mutate(views, 'if x.Due >= in.From && (after == nil', 'if x.Due > in.From && (after == nil', 'since', /^ids\[0\]$/, /"d-1" → "d-3"/);
  mutate(views, 'slices.SortFunc(picked, cmpSince)\n\t\tnext = ""', 'slices.SortFunc(picked, cmpSince)\n\t\tslices.Reverse(picked)\n\t\tnext = ""', 'since', /^ids\[0\]$/, /"d-1" → "d-4"/);
  mutate(read, '\treturn x, nil\n}', '\tx.Price *= 10\n\treturn x, nil\n}', 'read-own', /^state\.price$/, /1250 → 12500/);
  mutate(views, 'n = len(picked)', 'n = len(picked) + 1', 'since-count', /^count$/, /3 → 4/);
  mutate(views, 'next = SinceCursor(picked[limit-1])', 'next = ""', 'since', /^more$/, /true → false/);
  // чтение не меняет записи: ответ тот же, но в хранилище записана изменённая копия — расхождение по changed
  mutate(read, '\tif err != nil {\n\t\treturn nil, err\n\t}\n\treturn x, nil', '\tif err != nil {\n\t\treturn nil, err\n\t}\n\ty := *x\n\ty.Title = "чужое"\n\t_ = s.UOW.Do(ctx, func(st Store) error { return st.Docs().Save(ctx, &y) })\n\treturn x, nil',
    'read-own', /^changed\[0\]$/, /отсутствует → "Doc:d-1"/);
  // сохранить расхождение, удалить исходный YAML — повтор версии 2 воспроизводит его по файлу
  const saved = join(dir, 'replay.json');
  const scen0 = readFileSync(join(dir, 'spec/main.scenarios.yaml'), 'utf8');
  const before = readFileSync(views, 'utf8');
  writeFileSync(views, before.replace('n = len(picked)', 'n = len(picked) + 1'));
  forgeMark(dir);
  try {
    const s1 = jsonCLI(dir, 'parity', '--include-reads', '--scenario', 'since-count', '--save', saved);
    assert.equal(s1.ok, false);
    const file = JSON.parse(readFileSync(saved, 'utf8'));
    assert.deepEqual([file.version, file.kind, file.scenario, file.backend, file.path, file.expected, file.actual], [2, 'query', 'since-count', 'memory', 'count', 3, 4]);
    writeFileSync(join(dir, 'spec/main.scenarios.yaml'), SCEN(''));
    const again = jsonCLI(dir, 'parity', '--replay', saved);
    assert.equal(again.ok, false);
    assert.deepEqual(again.result.failures.map((f: any) => [f.scenario, f.kind, f.path, f.expected, f.actual]), [['since-count', 'query', 'count', 3, 4]]);
    // чужой снимок модели и повтор Postgres без флага — ошибки повтора
    writeFileSync(join(dir, 'other.json'), JSON.stringify({ ...file, model: 'x' }));
    assert.match(JSON.stringify(jsonCLI(dir, 'parity', '--replay', join(dir, 'other.json')).diagnostics), /parity\.replay.*снимок исходной модели/);
    writeFileSync(join(dir, 'pg.json'), JSON.stringify({ ...file, backend: 'postgres' }));
    assert.match(JSON.stringify(jsonCLI(dir, 'parity', '--replay', join(dir, 'pg.json')).diagnostics), /parity\.replay.*добавьте --postgres/);
  } finally { writeFileSync(views, before); writeFileSync(join(dir, 'spec/main.scenarios.yaml'), scen0); forgeMark(dir); }
  // сбой сборки — parity.execution, а не расхождение
  writeFileSync(views, before.replace('n = len(picked)', 'n = len(picked) +'));
  forgeMark(dir);
  try {
    const broken = jsonCLI(dir, 'parity', '--include-reads');
    assert.deepEqual(broken.diagnostics.map((d: any) => d.code), ['parity.execution']);
  } finally { writeFileSync(views, before); forgeMark(dir); }
  // устаревший Go (модель изменилась без gen) — parity.snapshot
  const tsp = readFileSync(join(dir, 'tsp/main.tsp'), 'utf8');
  writeFileSync(join(dir, 'tsp/main.tsp'), tsp.replace('@page(2)', '@page(3)'));
  try {
    assert.deepEqual(jsonCLI(dir, 'parity', '--include-reads').diagnostics.map((d: any) => d.code), ['parity.snapshot']);
  } finally { writeFileSync(join(dir, 'tsp/main.tsp'), tsp); }
});

test('вход HTTP против прямого вызова: пропуск обязательного поля тела — ошибка с путём, ответом и исправлением (1.17: для всех); согласованный отказ — нет; GET — список без значения пустой, как в генераторе (R56)', () => {
  const model = `
enum Actor { Clerk, Vet, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "r-1" })
model Reason { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1", reasonId: "r-1" })
model Case { id: string; @status status: S; reasonId: string; }
@commands(Case)
interface Cases {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("reasonId", "input.tag")
  Mix(n: int64, tag: string, ids: string[], flag: boolean, meta: Record<unknown>): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("reasonId", "input.reasonId")
  Cancel(@ref(Reason, "reason") reasonId: string): void;
  @by(Actor.Vet) @from(S.Active) @keepStatus Look(): void;
  @by(Actor.System) @from(S.Active) @keepStatus @effect("reasonId", "input.tag") Sys(tag: string): void;
}
@views(Case)
interface CaseViews {
  @by(Actor.Clerk) @orderBy("id") @filter("size(input.ids) == 0 || self.id in input.ids") Some(ids: string[], n: int64): Case[];
  @by(Actor.Clerk) @filter("input.q == input.qV && !input.flag && size(input.tags) == 3 && input.tags[0] == 'a,b' && input.tags[1] == ' c ' && input.tags[2] == ''") Exact(q: string, qV: string, flag: boolean, tags: string[]): Case[];
}`;
  const G = 'given: {Case: {id: c-1, status: Active}}';
  const sc = (id: string, act: string, then: string) => ` - id: ${id}
   section: s
   title: ${id}
   ${G}
   ${act}
   then: ${then}
`;
  const neg = [
    sc('forbidden', 'when: {Cancel: {}, by: Vet}', '{error: ActorNotAllowed}'),
    sc('link', 'when: {Cancel: {}, by: Clerk}', '{error: InvalidInput}'),
    sc('base', 'when: {Mix: {n: 0, tag: "", ids: []}, by: Clerk}', '{Case: {id: c-1}}'),
    sc('list', 'when: {Mix: {n: 0, tag: ""}, by: Clerk}', '{Case: {id: c-1}}'),
    sc('number', 'when: {Mix: {tag: "", ids: []}, by: Clerk}', '{Case: {id: c-1}}'),
    sc('text', 'when: {Mix: {n: 0, ids: []}, by: Clerk}', '{Case: {id: c-1}}'),
    sc('nilnumber', 'when: {Mix: {n: null, tag: "", ids: []}, by: Clerk}', '{Case: {id: c-1}}'),
    sc('system', 'when: {Sys: {}, by: System}', '{Case: {id: c-1}}'),                 // System — не по HTTP
    sc('get-nolist', 'query: {Some: {n: 1}, by: Clerk}', '{ids: [c-1]}'),          // GET: список без значения — пустой
  ];
  // параметры Mix, которых модель не читает, — порт агента: реализация, как в архиве ревью (impl/effects.go)
  const IMPL = 'package impl\n\nimport "specdev/t/domain"\n\nfunc Effects() domain.Effects { return domain.Effects{Case: mix{}} }\n\ntype mix struct{}\n\nfunc (mix) Mix(x *domain.Case, in domain.MixInput) error { return nil }\n';
  const dir = project(model, SCEN(neg.join('')));
  writeFileSync(join(dir, 'go/impl/effects.go'), IMPL);
  const c = jsonCLI(dir, 'check');
  assert.equal(c.ok, false);
  assert.deepEqual([c.summary.passed, c.summary.total], [4, 9]);   // пять — вход, который HTTP отклонит: сценарий не пройден
  assert.deepEqual(c.diagnostics.filter((d: any) => d.severity === 'error' && d.code !== 'scenario.http-input'), []);
  const w = c.diagnostics.filter((d: any) => d.code === 'scenario.http-input');
  assert.deepEqual(w.map((d: any) => [d.scenario, d.field, d.severity]), [
    ['forbidden', 'when.Cancel.reasonId', 'error'], ['list', 'when.Mix.ids', 'error'], ['number', 'when.Mix.n', 'error'],
    ['text', 'when.Mix.tag', 'error'], ['nilnumber', 'when.Mix.n', 'error']]);
  assert.ok(w.every((d: any) => d.message.endsWith('(перевести все: specscript migrate strict)')));
  assert.match(w[0].message, /POST \/cases\/\{id\}\/cancel.*400 InvalidInput.*ошибку ActorNotAllowed.*передайте корректное тело/);
  assert.match(w[1].message, /передайте значение явно \(ids: \[\]\)/);
  assert.match(w[2].message, /передайте значение явно \(n: 0\)/);
  assert.match(w[3].message, /передайте значение явно \(tag: ""\)/);
  assert.match(w[4].message, /\(null — как отсутствие\)/);
  // прежний переключатель строгости (R56d, до 1.17) — ошибка профиля с объяснением
  const prof = readFileSync(join(dir, 'profile.yaml'), 'utf8');
  writeFileSync(join(dir, 'profile.yaml'), prof.replace(/api:\s*\{/, 'api: { scenarioInputs: strict,'));
  const st = jsonCLI(dir, 'check');
  assert.deepEqual(st.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.code), ['profile.invalid']);
  assert.match(st.diagnostics[0].message, /api\.scenarioInputs больше не нужен/);
  writeFileSync(join(dir, 'profile.yaml'), prof);
  // GET без обязательного n — по-прежнему ошибка check (HTTP — 400 required)
  const qn = jsonCLI(project(model, SCEN(sc('get-non', 'query: {Some: {}, by: Clerk}', '{ids: [c-1]}'))), 'check');
  assert.match(qn.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.message).join('\n'), /не передан параметр «n» представления Some/);
  const nulls = jsonCLI(project(model, SCEN(
    sc('nil-int', 'query: {Some: {n: null}, by: Clerk}', '{ids: []}') +
    sc('nil-bool', 'query: {Exact: {q: "", qV: "", flag: null, tags: []}, by: Clerk}', '{ids: []}'))), 'check');
  assert.deepEqual(nulls.diagnostics.filter((d: any) => d.message.includes('null недопустим')).map((d: any) => d.scenario), ['nil-int', 'nil-bool']);
  assert.ok(specscript(dir, 'gen').ok);
  goTest(dir);   // прямой вызов: все проходят
  // положительная копия: явные допустимые значения — предупреждений нет, прямо и через HTTP все проходят (400 и 403 различаются)
  const pos = project(model, SCEN([
    sc('forbidden', 'when: {Cancel: {reasonId: r-1}, by: Vet}', '{error: ActorNotAllowed}'), neg[1], neg[2],
    sc('list', 'when: {Mix: {n: 0, tag: "", ids: []}, by: Clerk}', '{Case: {id: c-1}}'),
    sc('number', 'when: {Mix: {n: 0, tag: "", ids: []}, by: Clerk}', '{Case: {id: c-1}}'),
    sc('text', 'when: {Mix: {n: 0, tag: "", ids: []}, by: Clerk}', '{Case: {id: c-1}}'),
    sc('nilnumber', 'when: {Mix: {n: 0, tag: "", ids: []}, by: Clerk}', '{Case: {id: c-1}}'), neg[7], neg[8],
    sc('exact', 'query: {Exact: {q: "", qV: "", flag: false, tags: ["a,b", " c ", ""]}, by: Clerk}', '{ids: [c-1]}'),
  ].join('')));
  writeFileSync(join(pos, 'go/impl/effects.go'), IMPL);
  const p = jsonCLI(pos, 'check');
  assert.ok(p.ok);
  assert.equal(p.diagnostics.filter((d: any) => d.code === 'scenario.http-input').length, 0);
  assert.ok(specscript(pos, 'gen').ok);
  goTest(pos);
  const via = process.env.SPEC_VIA;
  process.env.SPEC_VIA = 'http';
  try { goTest(pos); } finally { if (via === undefined) delete process.env.SPEC_VIA; else process.env.SPEC_VIA = via; }
  // OpenAPI и генератор — то же правило: обязательные поля строки запроса
  const api = JSON.parse(readFileSync(join(pos, 'go/api/zz_openapi.json'), 'utf8'));
  assert.deepEqual(api.paths['/cases/views/some'].get.parameters.filter((x: any) => x.in === 'query').map((x: any) => [x.name, x.required]), [['ids', false], ['n', true]]);
});

test('тело POST в OpenAPI — как на сервере: обязательно, если есть обязательное поле; Record<unknown> — в required, как в 1.x, с пояснением «сервер подставит {}» (ревью 1.10.0, http)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1", tag: "" })
model Case { id: string; @status status: S; tag: string; }
@commands(Case)
interface Cases {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("tag", "input.tag") Mix(n: int64, tag: string, ids: string[], flag: boolean, meta: Record<unknown>): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("tag", "input.flag ? 'y' : 'n'") Opt(flag: boolean, meta: Record<unknown>, note?: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus Look(): void;
}`, 'title: t\nsections: { s: { title: Р } }\nscenarios: []\n');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi: { kind: http, ts: { dir: web/api } }\n');
  writeFileSync(join(dir, 'go/impl/effects.go'), 'package impl\n\nimport "specdev/t/domain"\n\nfunc Effects() domain.Effects { return domain.Effects{Case: mix{}} }\n\ntype mix struct{}\n\nfunc (mix) Mix(x *domain.Case, in domain.MixInput) error { return nil }\nfunc (mix) Opt(x *domain.Case, in domain.OptInput) error { return nil }\n');
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const oa = JSON.parse(readFileSync(join(dir, 'go/api/zz_openapi.json'), 'utf8'));
  const body = (cmd: string) => oa.paths[`/cases/{id}/${cmd}`].post.requestBody.required;
  assert.deepEqual(oa.components.schemas.MixRequest.required, ['n', 'tag', 'ids', 'meta']);
  assert.deepEqual(oa.components.schemas.OptRequest.required, ['meta']);
  assert.match(oa.components.schemas.MixRequest.properties.meta.description, /сервер подставит \{\}/);
  assert.equal(oa.components.schemas.MixRequest.properties.tag.description, undefined);
  assert.deepEqual([body('mix'), body('opt'), body('look')], [true, false, false]);
  // SDK: сигнатуры прежние — тело обязательно по required схемы
  const ts = readFileSync(join(dir, 'web/api/zz_api.ts'), 'utf8');
  assert.match(ts, /mix: \(id: string, body: MixRequest, x\?: CallOptions\)/);
  assert.match(ts, /opt: \(id: string, body: OptRequest, x\?: CallOptions\)/);
  assert.doesNotMatch(ts, /meta\?: /);
  // снимок 1.11.0 без пояснений и с requestBody.required: false — evolve без изменений, verify проходит без --write;
  // обязательность полей и поле модели с именем description по-прежнему сравниваются
  assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  const snapPath = join(dir, 'migrations/snapshot.json');
  const snap0 = readFileSync(snapPath, 'utf8');
  const old = JSON.parse(snap0);
  old.openapi.paths['/cases/{id}/mix'].post.requestBody.required = false;
  delete old.openapi.components.schemas.MixRequest.properties.meta.description;
  old.openapi.paths['/cases/{id}/mix'].post.summary = 'было';
  writeFileSync(snapPath, JSON.stringify(old, null, 2));
  assert.equal(specscript(dir, 'evolve').out.trim(), 'изменений нет');
  old.openapi.components.schemas.MixRequest.required = ['n', 'tag', 'ids'];
  writeFileSync(snapPath, JSON.stringify(old, null, 2));
  assert.match(specscript(dir, 'evolve').out, /MixRequest\.meta: новое обязательное|MixRequest\.meta: стало обязательным/);
  const fieldDoc = JSON.parse(snap0);
  fieldDoc.openapi.components.schemas.MixRequest.properties.description = { type: 'string' };
  writeFileSync(snapPath, JSON.stringify(fieldDoc, null, 2));
  assert.notEqual(specscript(dir, 'evolve').out.trim(), 'изменений нет');
  writeFileSync(snapPath, snap0);
  // сервер: то, что OpenAPI называет необязательным, принимается; обязательное тело без полей — 400
  if (!HAS_GO) return;
  writeFileSync(join(dir, 'go/tests/contract_test.go'), `package tests

import (
	"specdev/t/domain"
	"testing"
)

func TestBodyContract(t *testing.T) {
	h := newHarness(t)
	if h.api == nil {
		t.Fatal("нужен SPEC_VIA=http")
	}
	h.st.PutCase(domain.SampleCase(domain.SActive))
	for _, c := range []struct {
		cmd, body string
		code      int
	}{
		{"mix", "", 400}, {"mix", "{}", 400}, {"mix", \`{"n":0,"tag":"","ids":[]}\`, 200}, {"mix", \`{"n":0,"tag":"","ids":[],"meta":{}}\`, 200},
		{"opt", "", 200}, {"opt", "{}", 200}, {"look", "", 200},
	} {
		if w := h.http(domain.ActorClerk, "POST", "/cases/c-1/"+c.cmd, c.body); w.Code != c.code {
			t.Errorf("%s %q -> %d %s, ждали %d", c.cmd, c.body, w.Code, w.Body.String(), c.code)
		}
	}
}
`);
  const via = process.env.SPEC_VIA;
  process.env.SPEC_VIA = 'http';
  try { goTest(dir); } finally { if (via === undefined) delete process.env.SPEC_VIA; else process.env.SPEC_VIA = via; }
});

test('вложенный вызов видит записи, уже созданные прежними вызовами той же транзакции: занятый id, @unique, чтение, цикл, глубина два, фабрика (R49)', () => {
  const dir = project(COMMON + `
@error model Dup {}
@error model Never {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "b-1", w: 0 })
model Box { id: string; @status status: S; w: int64; @unique(Dup) code?: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", seen: 0 })
model Team { id: string; @status status: S; seen: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "g-1", teamId: "t-1" })
model Group { id: string; @status status: S; @ref(Team, "team") teamId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", teamIds: #[] })
model Note { id: string; @status status: S; @refs(Team, "teams") teamIds: string[]; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus
  @creates(Box, S.Active, #{ id: "'b-' + input.a", set: #{ w: "3", code: "input.c" } })
  MkBox(a: string, c?: string): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "box.w")
  Count(@ref(Box, "box") boxId: string): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @guard("false", Never)
  Fail(): void;
}
@commands(Group)
interface Groups {
  @by(Actor.System) @internalCommand @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "team.MkBox", args: #{ a: "input.a" } } ] })
  Make(a: string): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "team.MkBox", args: #{ a: "input.a", c: "input.c" } }, #{ command: "team.MkBox", args: #{ a: "input.b", c: "input.d" } } ] })
  Run(@ref(Team, "team") teamId: string, a: string, b: string, c: string, d: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "team.MkBox", args: #{ a: "input.a" } }, #{ command: "team.Count", args: #{ boxId: "'b-' + input.a" } } ] })
  Read(@ref(Team, "team") teamId: string, a: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "team.MkBox", args: #{ a: "input.a" } }, #{ command: "team.Fail" } ] })
  Late(@ref(Team, "team") teamId: string, a: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "teams.MkBox", args: #{ a: "input.a" } } ] })
  Each(a: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "grp.Make", args: #{ a: "input.a" } }, #{ command: "grp.Make", args: #{ a: "input.b" } } ] })
  Deep(@ref(Group, "grp") grpId: string, a: string, b: string): void;
  @by(Actor.Clerk) @factory
  @branch(#{ invokes: #[ #{ command: "team.MkBox", args: #{ a: "input.a" } }, #{ command: "team.MkBox", args: #{ a: "input.b" } } ] })
  New(@ref(Team, "team") teamId: string, a: string, b: string): void;
}
`, SCEN([
    // ревью 1.8.0, twosuba: прежнее ожидание успеха — неверно; Go отвечает AlreadyExists, первая запись откатывается
    ['run/same-id', '{Run: {teamId: t-1, a: a, b: a, c: x, d: y}, by: Clerk}', '{error: AlreadyExists}'],
    ['run/two', '{Run: {teamId: t-1, a: a, b: b, c: x, d: y}, by: Clerk}', '{created: {Box: [{id: b-a, w: 3}, {id: b-b, w: 3}]}}'],
    ['run/same-code', '{Run: {teamId: t-1, a: a, b: b, c: z, d: z}, by: Clerk}', '{error: Dup}'],
    ['read/after-create', '{Read: {teamId: t-1, a: a}, by: Clerk}', '{Team: {id: t-1, seen: 3}, created: {Box: {id: b-a}}}'],
    ['late/fail', '{Late: {teamId: t-1, a: a}, by: Clerk}', '{error: Never}'],
    ['each/same-id', '{Each: {a: a}, by: Clerk, on: n-2}', '{error: AlreadyExists}'],
    ['each/one', '{Each: {a: a}, by: Clerk}', '{created: {Box: {id: b-a}}}'],
    ['deep/same-id', '{Deep: {grpId: g-1, a: a, b: a}, by: Clerk}', '{error: AlreadyExists}'],
    ['deep/two', '{Deep: {grpId: g-1, a: a, b: b}, by: Clerk}', '{created: {Box: [{id: b-a}, {id: b-b}]}}'],
    ['new/same-id', '{New: {teamId: t-1, a: a, b: a}, by: Clerk}', '{error: AlreadyExists}'],
  ].map(([id, when, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Team: [{id: t-1, status: Active}, {id: t-2, status: Active}], Group: {id: g-1, status: Active, teamId: t-1}, Note: [{id: n-1, status: Active, teamIds: [t-1]}, {id: n-2, status: Active, teamIds: [t-1, t-2]}]}
   when: ${when}
   then: ${then}
`).join('')));
  const c = jsonCLI(dir, 'check');
  assert.deepEqual(c.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`), []);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  goTest(dir);   // память; SPEC_PG_URL — и Postgres
  if (HAS_GO) { const p = jsonCLI(dir, 'parity'); assert.ok(p.ok, JSON.stringify(p.diagnostics)); }
});

test('независимая проверка плана: ранние чтения (путь, шаги, условие, цикл), позиция и условие ветки, вызовы после #63 (R55)', () => {
  const many = Array.from({ length: 66 }, () => '#{ command: "tm.Hit" }').join(', ');
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hits: 0, seen: 0, last: 0 })
model Team { id: string; @status status: S; hits: int64; seen: int64; last: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "g-1", teamId: "t-1" })
model Group { id: string; @status status: S; @ref(Team, "team") teamId: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", memberIds: #[], groupIds: #[], n: 0 })
model Note { id: string; @status status: S; @ref(Team, "team") teamId?: string; @ref(Group, "group") groupId?: string; @refs(Team, "members") memberIds: string[]; @refs(Group, "groups") groupIds: string[]; n: int64; }
@commands(Team)
interface Teams {
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("hits", "self.hits + 1") Hit(): void;
  @by(Actor.System) @internalCommand @from(S.Active) @keepStatus @effect("seen", "input.v") @effect("last", "input.w") Put(v: int64, w: int64): void;
}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ when: "has(self.teamId)", invokes: #[ #{ command: "team.Hit" }, #{ command: "team.Put", args: #{ v: "self.team.hits", w: "has(self.groupId) ? self.group.team.hits : -1" } } ] })
  @branch(#{ when: "!has(self.teamId)", set: #{ n: "1" } })
  Go(): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "tm.Hit" }, #{ command: "tm.Put", args: #{ v: "grp.team.hits", w: "tm.hits" } } ] })
  Chain(@ref(Group, "grp") grpId: string, @ref(Team, "tm") tmId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokesEach: #[ #{ command: "members.Hit" }, #{ command: "members.Put", args: #{ v: "self.members[0].hits", w: "item.hits" } } ] })
  Each(): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ #{ command: "tm.Hit" }, #{ command: "tm.Put", args: #{ v: "self.groups[1].team.hits", w: "0" } } ] })
  Idx(@ref(Team, "tm") tmId: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ invokes: #[ ${many} ] })
  Many(@ref(Team, "tm") tmId: string): void;
}
`, SCEN('  []'));
  assert.ok(specscript(dir, 'ir').ok);
  const ir = loadIR(join(dir, 'out/model.ir.json'));
  const damaged = (c: string, f: (p: CommandPlan) => void) => { const p = commandPlan(ir, 'Note', c); f(p); return planProblems(ir, p); };
  const snap = (p: CommandPlan, b = 0) => p.branches[b].ops.find(o => o.kind === 'snapshot')!.snap!;
  // исходные планы — без замечаний
  for (const c of ['Go', 'Chain', 'Each', 'Idx', 'Many']) assert.deepEqual(damaged(c, () => {}), [], c);
  // ревью 1.8.0 (snap, plan.mjs): убрать ранние чтения — раньше []
  assert.deepEqual(damaged('Go', p => { snap(p).early = []; }), [
    'Note.Go: ветка #0: нет чтения self.team до первого вызова — запись может изменить вызов, а читает следующий',
    'Note.Go: ветка #0: нет чтения self.group.team до первого вызова — запись может изменить вызов, а читает следующий']);
  assert.deepEqual(damaged('Chain', p => { snap(p).early = []; }), ['Note.Chain: ветка #0: нет чтения grp.team до первого вызова — запись может изменить вызов, а читает следующий']);
  assert.deepEqual(damaged('Each', p => { snap(p).early = []; }), ['Note.Each: ветка #0: нет чтения self.members до первого вызова — запись может изменить вызов, а читает следующий']);
  // перестановка веток: номера на своих местах, но порядок проверки условий другой
  assert.deepEqual(damaged('Go', p => { p.branches.reverse(); }), [
    'Note.Go: ветка на месте #0 — с номером #1: порядок веток не как в команде', 'Note.Go: ветка на месте #1 — с номером #0: порядок веток не как в команде']);
  assert.deepEqual(damaged('Go', p => { p.branches[1].when = 'true'; }), ['Note.Go: ветка #1: условие «true», в команде «!has(self.teamId)»']);
  // лишнее и повторное чтение, условие optional, цикл, шаг и индекс
  assert.deepEqual(damaged('Chain', p => { snap(p).early.push({ path: 'tm.x' }); }), ['Note.Chain: ветка #0: лишнее чтение tm.x до первого вызова']);
  assert.deepEqual(damaged('Chain', p => { snap(p).early.push({ ...snap(p).early[0] }); }), ['Note.Chain: ветка #0: чтение grp.team до первого вызова — 2 раза']);
  assert.deepEqual(damaged('Go', p => { for (const e of snap(p).early) delete e.optional; }), [
    'Note.Go: ветка #0: чтение self.team — без условия «если поле задано»', 'Note.Go: ветка #0: чтение self.group.team — без условия «если поле задано»']);
  assert.deepEqual(damaged('Each', p => { snap(p).early[0].loops = [0]; }), ['Note.Each: ветка #0: чтение self.members — циклы [0], а читают [1]']);
  assert.deepEqual(damaged('Each', p => { delete snap(p).early[0].loops; }), ['Note.Each: ветка #0: чтение self.members — циклы [], а читают [1]']);
  const idx = commandPlan(ir, 'Note', 'Idx');
  assert.deepEqual(snap(idx).early.map(e => e.path), ['self.groups[1].team']);
  assert.match(damaged('Idx', p => { (snap(p).early[0].steps![2] as any).index = 0; }).join('\n'), /self\.groups\[1\]\.team — шаги .*"index":0.*а нужно .*"index":1/);
  assert.deepEqual(damaged('Idx', p => { snap(p).early[0].path = 'self.groups[0].team'; }), [
    'Note.Idx: ветка #0: нет чтения self.groups[1].team до первого вызова — запись может изменить вызов, а читает следующий',
    'Note.Idx: ветка #0: лишнее чтение self.groups[0].team до первого вызова']);
  // снимок после первого вызова — фаза
  assert.ok(damaged('Chain', p => { const b = p.branches[0].ops; const i = b.findIndex(o => o.kind === 'snapshot'); b.push(...b.splice(i, 1)); })
    .some(m => /invoke#0 раньше snapshot/.test(m)));
  // вызовы с номерами 63 и 64 (раньше порядок проверялся только у первых 64)
  assert.deepEqual(damaged('Many', p => {
    const b = p.branches[0].ops, i = b.findIndex(o => o.kind === 'invoke' && o.index === 63);
    [b[i], b[i + 1]] = [b[i + 1], b[i]];
  }), ['Note.Many: ветка #0: invoke#64 раньше invoke#63']);
});

test('x in [] — false без сравнения: список, JSON, скаляр, чтение связи с отказом, необязательное после has(); фильтр представления (R51)', () => {
  const dir = project(COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "o-1", name: "a" })
model Owner { id: string; @status status: S; name: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", title: "t", tags: #[], extra: #{}, n: 0 })
model Note { id: string; @status status: S; title: string; tags: string[]; extra: Record<unknown>; opt?: string; n: int64; }
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!(self.tags in [])", Invalid) @effect("n", "1") Tags(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!(self.extra in [])", Invalid) @effect("n", "2") Extra(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("self.title in []", Invalid) Title(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!(owner.name in [])", Invalid) @effect("n", "3") Own(@ref(Owner, "owner") ownerId: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!(has(self.opt) && self.opt in [])", Invalid) @effect("n", "4") Opt(): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("self.title in ['t', 'u']", Invalid) @effect("n", "5") Some(): void;
}
@views(Note)
interface NoteViews { @by(Actor.Clerk) @filter("!(self.tags in [])") @orderBy("id") Plain(): Note[]; }
`, SCEN([
    ['tags/empty', 'tags: []', '{Tags: {}, by: Clerk}', '{Note: {n: 1}}'],
    ['tags/full', 'tags: [a, b]', '{Tags: {}, by: Clerk}', '{Note: {n: 1}}'],
    ['extra/full', 'extra: {k: 1}', '{Extra: {}, by: Clerk}', '{Note: {n: 2}}'],
    ['title/never', 'title: t', '{Title: {}, by: Clerk}', '{error: Invalid}'],
    ['own/ok', '', '{Own: {ownerId: o-1}, by: Clerk}', '{Note: {n: 3}}'],
    ['own/missing', '', '{Own: {ownerId: no-such}, by: Clerk}', '{error: NotFound}'],
    ['opt/none', '', '{Opt: {}, by: Clerk}', '{Note: {n: 4}}'],
    ['opt/set', 'opt: x', '{Opt: {}, by: Clerk}', '{Note: {n: 4}}'],
    ['some/in', 'title: u', '{Some: {}, by: Clerk}', '{Note: {n: 5}}'],
    ['some/out', 'title: v', '{Some: {}, by: Clerk}', '{error: Invalid}'],
  ].map(([id, note, when, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Owner: {id: o-1, status: Active}, Note: {id: n-1, status: Active${note ? ', ' + note : ''}}}
   when: ${when}
   then: ${then}
`).join('') + ` - id: plain/all
   section: s
   title: plain/all
   given: {Note: [{id: n-1, status: Active}, {id: n-2, status: Active, tags: [a]}]}
   query: {Plain: {}, by: Clerk}
   then: {ids: [n-1, n-2]}
`));
  const c = jsonCLI(dir, 'check');
  assert.deepEqual(c.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`), []);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const go = goText(dir);
  // пустой список — без сравнения, левая часть — один раз (с чтением связи); непустой — как раньше
  assert.match(go, /specrt\.InNone\(x\.Tags\)/);
  assert.match(go, /specrt\.InNone\(x\.Extra\)/);
  assert.match(go, /specrt\.InNone\(owner\(\)\.Name\)/);
  assert.doesNotMatch(go, /slices\.Contains\(\[\][^{]*\{\}/);
  assert.match(go, /x\.Title == "t" \|\| x\.Title == "u"/);
  goTest(dir);   // память; SPEC_PG_URL — и Postgres (фильтр представления — SQL)
  // необязательное без has() — прежняя диагностика R35
  const bad = project(COMMON + `
@error model Invalid {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1" })
model Note { id: string; @status status: S; opt?: string; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("!(self.opt in [])", Invalid) Opt(): void; }
`, SCEN('  []'));
  const ir = specscript(bad, 'ir');
  assert.ok(!ir.ok);
  assert.match(ir.out, /in: сравнение необязательного значения: сначала has\(\)/);
});

test('необязательная ссылка в проверке представления: без значения не читается, пусто — InvalidInput, нет записи — NotFound; HTTP (R52)', () => {
  const dir = project(COMMON + `
@error model NoReason {}
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "r-1" })
model Reason { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1", reasonId: "r-1" })
model Case { id: string; @status status: S; reasonId: string; }
@commands(Case)
interface Cases {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @guard("reason.id != ''", NoReason) @effect("reasonId", "input.reasonId")
  Cancel(@ref(Reason, "reason") reasonId: string): void;
}
@views(Case)
interface CaseViews {
  @by(Actor.Clerk) @guard("!has(input.reasonId) || reason.id == 'r-1'", NoReason) @filter("!has(input.reasonId) || self.reasonId == input.reasonId") @orderBy("id")
  ByReason(@ref(Reason, "reason") reasonId?: string): Case[];
  @by(Actor.Clerk) @guard("reason.id != ''", NoReason) @orderBy("id")
  Strict(@ref(Reason, "reason") reasonId?: string): Case[];
}
`, SCEN([
    // четыре случая ревью 1.8.0 (optview) и соседние
    ['by/empty', 'query: {ByReason: {reasonId: ""}, by: Clerk}', '{error: InvalidInput}'],
    ['by/r1', 'query: {ByReason: {reasonId: r-1}, by: Clerk}', '{ids: [c-1]}'],
    ['by/r2', 'query: {ByReason: {reasonId: r-2}, by: Clerk}', '{error: NoReason}'],
    ['by/none', 'query: {ByReason: {}, by: Clerk}', '{ids: [c-1, c-2]}'],
    ['by/missing', 'query: {ByReason: {reasonId: no-such}, by: Clerk}', '{error: NotFound}'],
    // правило без has(): без значения ссылку прочитать нельзя — NotFound, а не молчаливый пропуск
    ['strict/none', 'query: {Strict: {}, by: Clerk}', '{error: NotFound}'],
    ['strict/r1', 'query: {Strict: {reasonId: r-1}, by: Clerk}', '{ids: [c-1, c-2]}'],
    ['cancel', 'when: {Cancel: {reasonId: r-1}, by: Clerk}', '{Case: {id: c-1, reasonId: r-1}}'],
  ].map(([id, act, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Reason: [{id: r-1, status: Active}, {id: r-2, status: Active}], Case: [{id: c-1, status: Active, reasonId: r-1}, {id: c-2, status: Active, reasonId: r-2}]}
   ${act}
   then: ${then}
`).join('')));
  const c = jsonCLI(dir, 'check');
  assert.deepEqual(c.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`), []);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const go = goText(dir);
  // не *string в Peek (раньше не собиралось): ленивая загрузка, только если значение передано
  assert.match(go, /reason := specrt\.Lazy\(func\(\) \(\*Reason, error\) \{\n\t+if in\.ReasonID == nil \{\n\t+return nil, specrt\.ErrNotFound\n\t+\}\n\t+return st\.Reasons\(\)\.Peek\(ctx, \*in\.ReasonID\)/);
  assert.match(go, /\(in\.ReasonID == nil\) \|\| \(reason\(\)\.ID == "r-1"\)/);
  goTest(dir);   // напрямую (память; SPEC_PG_URL — и Postgres)
  const via = process.env.SPEC_VIA;
  process.env.SPEC_VIA = 'http';   // HTTP: параметр опущен и ?reasonId= — статус и тело
  try { goTest(dir); } finally { if (via === undefined) delete process.env.SPEC_VIA; else process.env.SPEC_VIA = via; }
});

test('момент сценария после смещения — в UTC годы 0000–9999 (что разбирают часы Go); за границей — ошибка до часов, крайние допустимые — те же часы в симуляторе и Go (R67)', () => {
  const tzWas = process.env.TZ;
  process.env.TZ = 'Pacific/Kiritimati';   // +14: пояс машины не влияет
  try {
    const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "d-1" })
@readGuard("!has(self.mark) || self.mark <= now")
model Deputy { id: string; @status status: S; mark?: utcDateTime; }
@commands(Deputy)
interface Deputies { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("mark", "now") Touch(): void; }
@views(Deputy)
interface DeputyViews { @by(Actor.Clerk) @orderBy("id") @filter("!has(self.mark) || self.mark <= now") All(): Deputy[]; }`;   // часы читают все три операции (R53: уровень — по операции)
    const G = 'given: {Deputy: {id: d-1, status: Active}}';
    const touch = (id: string, at: string, mark: string) => ` - id: ${id}
   section: s
   title: ${id}
   ${G}
   when: {Touch: {}, by: Clerk, at: "${at}"}
   then: {Deputy: {mark: "${mark}"}}
`;
    // крайние допустимые: ровно на границах, смещение внутрь, високосный день, дробные секунды, без секунд, через полночь
    const dir = project(model, SCEN([
      touch('max', '9999-12-31T23:59:59Z', '9999-12-31T23:59:59Z'),
      touch('max-off', '9999-12-31T23:59:59+01:00', '9999-12-31T22:59:59Z'),
      touch('max-frac', '9999-12-31T23:59:59.999Z', '9999-12-31T23:59:59Z'),
      touch('min', '0000-01-01T00:00:00Z', '0000-01-01T00:00:00Z'),
      touch('min-off', '0000-01-01T00:00-01:00', '0000-01-01T01:00:00Z'),
      touch('leap', '2024-02-29T23:30:00-01:00', '2024-03-01T00:30:00Z'),
      touch('leap-back', '2024-03-01T00:30:00+01:00', '2024-02-29T23:30:00Z'),
    ].join('')));
    const c = jsonCLI(dir, 'check');
    assert.deepEqual(c.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`), []);
    assert.equal(c.summary.passed, 7);
    // Postgres (SPEC_PG_URL): момент записывается в timestamptz — та же граница и в базе
    const pg = !!process.env.SPEC_PG_URL && HAS_GO;
    if (pg) writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8').replace(/kind: memory/, 'kind: postgres'));
    assert.ok(specscript(dir, 'gen').ok);
    if (pg) { const m = specscript(dir, 'evolve', '--write', 'init'); assert.ok(m.ok, m.out); }
    const tests = goText(dir);
    for (const m of ['9999-12-31T23:59:59Z', '9999-12-31T22:59:59Z', '0000-01-01T00:00:00Z', '0000-01-01T01:00:00Z', '2024-03-01T00:30:00Z', '2024-02-29T23:30:00Z'])
      assert.ok(tests.includes(`FixedClock("${m}")`), m);
    // ни одной строки часов, которую Go не разберёт (год не из четырёх цифр)
    assert.doesNotMatch(tests, /FixedClock\("[+-]/);
    goTest(dir);   // часы Go читают тот же момент: mark — как в then у симулятора
    if (HAS_GO) { const pr = jsonCLI(dir, 'parity', ...(pg ? ['--postgres'] : [])); assert.ok(pr.ok, JSON.stringify(pr.diagnostics)); }
    // за границей: ошибка сценария с путём, файлом и строкой — до расчётов и до записи тестов
    const bad = (op: string, at: string) => {
      const act = op === 'read' ? `read: {Deputy: d-1, by: Clerk, at: "${at}"}` : op === 'when' ? `when: {Touch: {}, by: Clerk, at: "${at}"}`
        : `query: {All: {}, by: Clerk, at: "${at}"}`;
      const then = op === 'query' ? '{ids: [d-1]}' : '{Deputy: {id: d-1}}';
      const p = project(model, SCEN(` - id: far
   section: s
   title: far
   ${G}
   ${act}
   then: ${then}
`));
      const j = jsonCLI(p, 'check');
      const d = j.diagnostics.find((x: any) => x.severity === 'error');
      assert.ok(d, `${op} ${at}: нет ошибки`);
      assert.equal(d.field, `${op}.at`, at);
      assert.equal(d.scenario, 'far');
      assert.equal(d.location.file, 'spec/main.scenarios.yaml');
      assert.ok(d.location.line > 1);
      assert.ok(d.message.includes(at) && /UTC/.test(d.message) && /0000.*9999/.test(d.message), `${at}: ${d.message}`);
      const g = specscript(p, 'gen');
      assert.ok(!g.ok, at);
      assert.ok(!existsSync(join(p, 'go/tests/zz_spec_main_test.go')), `${at}: тест записан`);
    };
    bad('read', '9999-12-31T23:59:59-01:00');   // ревью 1.9.0: far — +010000-01-01T00:59:59Z, Go — нулевое время
    bad('when', '9999-12-31T23:00:00-01:00');
    bad('query', '0000-01-01T00:00:00+01:00');  // ниже года 0000: -000001-12-31T23:00:00Z
    bad('when', '0000-01-01T00:59:59.5+01:00');
  } finally { if (tzWas === undefined) delete process.env.TZ; else process.env.TZ = tzWas; }
});

test('момент сценария: when/query/read.at — RFC 3339 с поясом, одна проверка до расчётов; пояс проекта, не машины (R53)', () => {
  const tzWas = process.env.TZ;
  process.env.TZ = 'Pacific/Kiritimati';   // +14: локальный пояс машины не должен влиять ни на check, ни на Go
  try {
    const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "d-1", fromDate: "2026-03-01", toDate: "2026-03-10" })
@readGuard("self.fromDate <= date(now) && self.toDate >= date(now)")
model Deputy { id: string; @status status: S; fromDate: plainDate; toDate: plainDate; mark?: utcDateTime; }
@commands(Deputy)
interface Deputies { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("mark", "now") Touch(): void; }   // часы читают все три операции (R53: уровень — по операции)
@views(Deputy)
interface DeputyViews { @by(Actor.Clerk) @orderBy("id") @filter("date(now) >= self.fromDate") All(): Deputy[]; }`;
    const G = 'given: {Deputy: {id: d-1, status: Active, fromDate: "2026-03-01", toDate: "2026-03-10"}}';
    const read = (id: string, at: string | undefined, then: string) => ` - id: ${id}
   section: s
   title: ${id}
   ${G}
   read: {Deputy: d-1, by: Clerk${at === undefined ? '' : `, at: "${at}"`}}
   then: ${then}
`;
    const ok = '{Deputy: {id: d-1}}', no = '{error: NotFound}';
    const tzProfile = (dir: string) => writeFileSync(join(dir, 'profile.yaml'),
      'project: { name: t, module: specdev/t, model: tsp/main.tsp, timezone: Europe/Moscow }\nstorage: { kind: memory }\napi: { kind: http }\n');
    // допустимые формы: Z, смещение, дробные секунды, без секунд; сутки — в поясе проекта (Москва, +03:00)
    const dir = project(model, SCEN([
      read('z', '2026-03-05T12:00:00Z', ok), read('offset', '2026-03-05T12:00:00+05:00', ok), read('frac', '2026-03-05T12:00:00.750Z', ok),
      read('short', '2026-03-05T12:00Z', ok),
      read('from', '2026-02-28T21:00:00Z', ok), read('before', '2026-02-28T20:59:59Z', no),       // 01.03 00:00 МСК и секундой раньше
      read('to', '2026-03-10T20:59:59Z', ok), read('after', '2026-03-10T21:00:00Z', no),          // 10.03 23:59:59 МСК и секундой позже
      read('from-off', '2026-03-01T01:00:00+04:00', ok), read('after-off', '2026-03-11T02:00:00+05:00', no),
      read('no-at', undefined, no),   // без at — время сценария по умолчанию (01.01.2026)
    ].join('')));
    tzProfile(dir);
    const c = jsonCLI(dir, 'check');
    assert.deepEqual(c.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`), []);
    assert.equal(c.summary.passed, 11);
    assert.ok(specscript(dir, 'gen').ok);
    // часы Go — канонический момент (секунды, UTC), а не исходная строка
    const tests = goText(dir);
    assert.match(tests, /FixedClock\("2026-03-05T12:00:00Z"\)/);
    assert.match(tests, /FixedClock\("2026-03-05T07:00:00Z"\)/);
    assert.match(tests, /FixedClock\("2026-02-28T21:00:00Z"\)/);
    assert.doesNotMatch(tests, /FixedClock\("[^"]*(\.\d|\+|T\d\d:\d\d")/);
    goTest(dir);
    const via = process.env.SPEC_VIA;
    process.env.SPEC_VIA = 'http';
    try { goTest(dir); } finally { if (via === undefined) delete process.env.SPEC_VIA; else process.env.SPEC_VIA = via; }
    // ошибки: путь поля, файл и строка, пример момента с поясом — до расчётов (check) и до записи тестов (gen)
    const bad = (op: string, at: string, why: string) => {
      const act = op === 'read' ? `read: {Deputy: d-1, by: Clerk, at: ${at}}` : op === 'when' ? `when: {Touch: {}, by: Clerk, at: ${at}}`
        : `query: {All: {}, by: Clerk, at: ${at}}`;
      const then = op === 'query' ? '{ids: [d-1]}' : ok;
      const p = project(model, SCEN(` - id: bad
   section: s
   title: bad
   ${G}
   ${act}
   then: ${then}
`));
      tzProfile(p);
      const j = jsonCLI(p, 'check');
      const d = j.diagnostics.find((x: any) => x.severity === 'error');
      assert.ok(d, `${op} ${at}: нет ошибки`);
      assert.equal(d.field, `${op}.at`, at);
      assert.equal(d.location.file, 'spec/main.scenarios.yaml');
      assert.ok(d.location.line > 1);
      assert.ok(d.message.includes(why) && d.message.includes('2026-03-05T09:00:00+03:00'), `${at}: ${d.message}`);
      const g = specscript(p, 'gen');
      assert.ok(!g.ok, at);
      assert.ok(!existsSync(join(p, 'go/tests/zz_spec_main_test.go')), `${at}: тест записан`);
    };
    bad('read', '"2026-03-05"', 'дата без времени и пояса');
    bad('read', '"2026-03-05T10:00:00"', 'время без пояса');
    bad('when', '"2026-03-05 10:00:00"', 'время без пояса');
    bad('query', '"2026-02-30T10:00:00Z"', 'неверная дата');
    bad('read', '"2026-03-05T24:00:00Z"', 'неверное время');
    bad('read', '"2026-03-05T10:00:00+3:00"', 'смещение пояса');
    bad('when', '"2026-03-05T10:00:00+25:00"', 'неверное смещение');
    bad('read', '"вчера"', 'не момент');
    bad('query', '20260305', 'нужна строка');
  } finally { if (tzWas === undefined) delete process.env.TZ; else process.env.TZ = tzWas; }
});

test('многошаговый сценарий (F01, M1): fmt принимает шаги; check проверяет их наравне с одиночными', () => {
  const model = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "d-1", n: 0 })
model Deputy { id: string; @status status: S; n: int64; }
@commands(Deputy)
interface Deputies { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("n", "self.n + 1") Touch(): void; }`;
  const scen = SCEN(` - id: one
   section: s
   title: Один
   given: {Deputy: {id: d-1, status: Active}}
   when: {Touch: {}, by: Clerk}
   then: {Deputy: {n: 1}}
 - id: two
   section: s
   title: Два шага
   given: {Deputy: {id: d-1, status: Active}}
   steps:
     - when: {Touch: {}, by: Clerk, at: "2026-03-05T09:00:00Z"}
       then: {Deputy: {n: 1}}
     - read: {Deputy: d-1, by: Clerk}
       then: {Deputy: {n: 1}}
`);
  const dir = project(model, scen);
  const c = jsonCLI(dir, 'check');
  assert.ok(c.ok, JSON.stringify(c.diagnostics));
  assert.equal(c.summary.passed, 2);
  const f = jsonCLI(dir, 'fmt', 'spec/main.scenarios.yaml');
  assert.ok(f.ok, JSON.stringify(f.diagnostics));
});

const FLOW_MODEL = `
enum Actor { Clerk, Boss, System }
enum S { Open, Partly, Paid }
@error model Overpay {}
@event model Paid1 { accountId: string; amount: int64; }
@event model Closed { accountId: string; }
@aggregate @initial(S.Open) @terminal(S.Paid)
@sample(#{ id: "a-1", total: 100, paid: 0 })
model Account { id: string; @status status: S; total: int64; paid: int64; at?: utcDateTime; }
@commands(Account)
interface Accounts {
  @by(Actor.Clerk) @factory(#{ id: "input.id" }) @branch(#{ set: #{ total: "input.total" }, emits: #[] }) Open(id: string, total: int64): void;
  @by(Actor.Clerk, Actor.Boss) @from(S.Open, S.Partly) @guard("self.paid + input.amount <= self.total", Overpay)
  @branch(#{ when: "self.paid + input.amount < self.total", to: S.Partly, set: #{ paid: "self.paid + input.amount", at: "now" }, emits: #["Paid1"] })
  @branch(#{ to: S.Paid, set: #{ paid: "self.paid + input.amount", at: "now" }, emits: #["Paid1", "Closed"] })
  Pay(amount: int64): void;
}
@views(Account)
interface AccountViews { @by(Actor.Clerk) @orderBy("id") All(): Account[]; }`;
const FLOW_STEPS = `   steps:
     - title: Часть
       when: {Pay: {amount: 40}, by: Clerk, at: "2026-03-05T09:00:00Z"}
       then: {Account: {status: Partly, paid: 40, at: "2026-03-05T09:00:00Z"}, events: [{Paid1: {amount: 40}}]}
     - when: {Pay: {amount: 100}, by: Boss, at: "2026-03-05T09:10:00Z"}
       then: {error: Overpay}
     - read: {Account: a-1, by: Clerk}
       then: {Account: {paid: 40, status: Partly}}
     - when: {Pay: {amount: 60}, by: Clerk}
       then: {Account: {status: Paid, paid: 100, at: "2026-03-05T09:10:00Z"}, events: [Paid1, Closed]}
     - when: {Open: {id: a-2, total: 5}, by: Clerk}
       then: {created: {Account: {id: a-2, status: Open, total: 5}}}
     - when: {Pay: {amount: 5}, by: Clerk, on: a-2}
       then: {Account: {id: a-2, status: Paid}, events: [Paid1, Closed]}
     - query: {All: {}, by: Clerk}
       then: {ids: [a-1, a-2]}
`;
const flowScenario = (steps: string) => SCEN(` - id: flow
   section: s
   title: Оплата по частям
   given: {Account: {id: a-1, status: Open}}
${steps}`);

test('многошаговый сценарий (F01, M2): мир шага — после прошлого, отказ ничего не пишет, время и участник — свои, созданный id — в следующем шаге; покрытие — по статусу перед шагом', () => {
  const dir = project(FLOW_MODEL, flowScenario(FLOW_STEPS));
  const c = jsonCLI(dir, 'check');
  assert.ok(c.ok, JSON.stringify(c.diagnostics.filter((d: any) => d.severity === 'error')));
  assert.deepEqual([c.summary.passed, c.summary.total], [1, 1]);
  // Partly × Pay покрыт только шагом 4 (статус перед ним — Partly); Open × Pay — шагом 1; Open — фабрикой
  const cells = c.diagnostics.filter((d: any) => d.code === 'coverage.cell').map((d: any) => d.message);
  assert.ok(!cells.some((m: string) => /Partly × Pay|Open × Pay/.test(m)), JSON.stringify(cells));
});

test('многошаговый сценарий (F01, M2): неожиданный результат — ошибка шага с номером и операцией, дальше шаги не исполняются', () => {
  for (const [steps, re] of [
    // ожидание в шаге 4 неверно; шаг 6 тоже неверен — его ошибки нет (сценарий остановлен)
    [FLOW_STEPS.replace('then: {Account: {status: Paid, paid: 100, at:', 'then: {Account: {status: Paid, paid: 99, at:')
      .replace('then: {Account: {id: a-2, status: Paid}', 'then: {Account: {id: a-2, status: Open}'), /^шаг 4 \(Pay\): then: Account\.paid = 99, модель даёт 100/],
    // после ожидаемого отказа чтение видит прежние данные: ждать записанного отказом нельзя
    [FLOW_STEPS.replace('then: {Account: {paid: 40, status: Partly}}', 'then: {Account: {paid: 140}}'), /^шаг 3 \(чтение Account\): /],
    // время без at — от прошлого шага: в шаге 4 at = 09:10
    [FLOW_STEPS.replace('paid: 100, at: "2026-03-05T09:10:00Z"', 'paid: 100, at: "2026-03-05T09:00:00Z"'), /^шаг 4 \(Pay\): then: Account\.at/],
    // отказ, которого нет
    [FLOW_STEPS.replace('{Pay: {amount: 100}, by: Boss', '{Pay: {amount: 10}, by: Boss'), /^шаг 2 \(Pay\): ожидалась ошибка Overpay, а модель выполняет команду успешно/],
    // id созданного — по миру шага: Open без id в then.created предсказывается id фабрики
    [FLOW_STEPS.replace('{Pay: {amount: 5}, by: Clerk, on: a-2}', '{Pay: {amount: 5}, by: Clerk, on: a-3}'), /^шаг 6 \(Pay\): when\.on: ни в given, ни среди созданных прошлыми шагами нет Account a-3/],
  ] as const) {
    const c = jsonCLI(project(FLOW_MODEL, flowScenario(steps)), 'check');
    const e = c.diagnostics.filter((d: any) => d.severity === 'error');
    assert.equal(e.length, 1, JSON.stringify(e));
    assert.equal(e[0].scenario, 'flow');
    assert.match(e[0].message, re);
  }
});

// путь оплаты с уведомлением (оплата — уведомить, закрытие — снять) и allowed: проект для Go-теста и parity (M3, M4)
function notifyFlowProject(pg: boolean) {
  const model = FLOW_MODEL
    .replace('@event model Paid1', `@notify(#{ to: "'boss'", text: "'Оплата'", key: "'pay:' + event.accountId" })\n@event model Paid1`)
    .replace('@event model Closed', `@unnotify(#{ key: "'pay:' + event.accountId" })\n@event model Closed`);
  const steps = FLOW_STEPS
    .replace('events: [{Paid1: {amount: 40}}]}', 'events: [{Paid1: {amount: 40}}], notified: [{to: boss, text: Оплата, key: "pay:a-1"}]}')
    .replace('events: [Paid1, Closed]}\n     - when: {Open', 'events: [Paid1, Closed], notified: [], withdrawn: ["pay:a-1"]}\n     - when: {Open');
  const dir = project(model, flowScenario(steps));
  writeFileSync(join(dir, 'profile.yaml'), `project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: ${pg ? 'postgres' : 'memory'} }\napi: { kind: http, allowed: true }\n`);
  return dir;
}

test('многошаговый сценарий (F01, M3): Go-тест — шаги подтестами в одном хранилище (память, HTTP, Postgres); события, уведомления и allowed — по шагу; ошибка останавливает на своём шаге', () => {
  const pg = !!process.env.SPEC_PG_URL && HAS_GO;
  const dir = notifyFlowProject(pg);
  const c = jsonCLI(dir, 'check');
  assert.ok(c.ok, JSON.stringify(c.diagnostics.filter((d: any) => d.severity === 'error')));
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);   // тесты на Postgres сверяют миграции со схемой
  const test = readFileSync(join(dir, 'go/tests/zz_spec_main_test.go'), 'utf8');
  assert.equal((test.match(/t\.Run\("шаг \d+: /g) ?? []).length, 7);
  assert.match(test, /t\.Run\("шаг 3: чтение Account"/);
  assert.match(test, /h\.svc\.Pay\(h\.ctx, domain\.ActorClerk, "a-2", in\)/);   // запись, созданная прошлым шагом, — по id
  assert.match(test, /statusBefore := string\(h\.st\.Account\(account\.ID\)\.Status\)/);   // allowed — по статусу перед шагом
  assert.match(test, /before := h\.frozen\(\)[^]*h\.isErr\(err, domain\.ErrOverpay\)\n\s*h\.untouched\(before\)/);   // отказ: хранилище как до шага (F02, D4)
  if (!HAS_GO) return;
  goTest(dir);   // память или Postgres (SPEC_PG_URL)
  const via = process.env.SPEC_VIA;
  process.env.SPEC_VIA = 'http';
  try { goTest(dir); } finally { if (via === undefined) delete process.env.SPEC_VIA; else process.env.SPEC_VIA = via; }
  // испорченный Go: вторая ветка Pay пишет на 1 больше — падает шаг 4, шаги 5–7 не исполняются
  const cmds = join(dir, 'go/domain/account/zz_commands.go'), src = readFileSync(cmds, 'utf8');
  const at = src.lastIndexOf('var setPaid int64 = x.Paid + in.Amount');
  assert.ok(at > 0);
  writeFileSync(cmds, src.slice(0, at) + src.slice(at).replace('x.Paid + in.Amount', 'x.Paid + in.Amount + 1'));
  const r = spawnSync('go', ['test', '-count=1', '-v', './tests'], { cwd: join(dir, 'go'), encoding: 'utf8', env: { ...process.env, GOPROXY: 'off', GOFLAGS: '-mod=mod' } });
  const out = `${r.stdout}${r.stderr}`;
  assert.notEqual(r.status, 0, out);
  assert.match(out, /--- FAIL: TestScenario_flow\/шаг_4:_Pay/);
  assert.match(out, /paid = 101, ожидалось 100/);
  assert.doesNotMatch(out, /шаг_5/);
});

test('parity --trace (B3): ход исполнения Go сверяется с симулятором по адресам; подмена видна, даже когда результат тот же; файлы проекта не тронуты, данных в странице нет', { skip: !HAS_GO }, () => {
  const pg = !!process.env.SPEC_PG_URL, secret = 'секрет-9f3', SMALL = 'Account.Pay.@guard.amount.TooSmall', OVER = 'Account.Pay.@guard.Overpay';
  const dir = project(FLOW_MODEL.replace('@error model Overpay {}', '@error model Overpay {}\n@error model TooSmall {}').replace('Pay(amount: int64)', 'Pay(@atLeast(1, TooSmall) amount: int64)').replace('at?: utcDateTime; }', 'at?: utcDateTime; note?: string; }'),
    flowScenario(FLOW_STEPS).replace('id: a-1, status: Open}', `id: a-1, status: Open, note: ${secret}}`));
  writeFileSync(join(dir, 'profile.yaml'), `project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: ${pg ? 'postgres' : 'memory'} }\napi: { kind: http, allowed: true }\n`);
  assert.ok(jsonCLI(dir, 'check').ok);
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  goTest(dir);
  const files = () => readdirSync(join(dir, 'go'), { recursive: true, encoding: 'utf8' }).filter(f => statSync(join(dir, 'go', f)).isFile()).sort().map(f => [f, readFileSync(join(dir, 'go', f), 'utf8')]);
  const args = pg ? ['--postgres'] : [], page = join(dir, 'trace.html'), was = files();
  const ok = jsonCLI(dir, 'parity', ...args, '--trace-page', page);
  assert.ok(ok.ok, JSON.stringify(ok.diagnostics));
  assert.deepEqual([ok.result.trace.steps, ok.result.trace.retried], [pg ? 10 : 5, 0]);
  assert.deepEqual(files(), was);
  const html = readFileSync(page, 'utf8');
  assert.ok(html.includes(SMALL) && html.includes('в outbox') && html.includes('зафиксировано') && html.includes('откат'));
  assert.ok(!html.includes(secret) && !JSON.stringify(ok).includes(secret));
  assert.ok(!html.includes('ход расходится'));
  // без флага трассы нет — прежний отчёт
  assert.equal(jsonCLI(dir, 'parity', ...args).result.trace, undefined);

  const cmds = join(dir, 'go/domain/account/zz_commands.go'), src = readFileSync(cmds, 'utf8');
  const broken = (text: string) => { assert.notEqual(text, src); writeFileSync(cmds, text); forgeMark(dir); return jsonCLI(dir, 'parity', ...args, '--trace-page', page); };
  // проверки местами: шаг 1 проходит обе, результат тот же — без трассы parity молчит
  const block = (at: string) => { const i = src.indexOf(`\t// ${at}: `); assert.ok(i > 0, at); return src.slice(i, src.indexOf('\n\t}\n', i) + 4); };
  const swapped = broken(src.replace(block(SMALL) + block(OVER), block(OVER) + block(SMALL)));
  assert.equal(jsonCLI(dir, 'parity', ...args).ok, true);
  const d = swapped.diagnostics.filter((x: any) => x.severity === 'error');
  assert.deepEqual(d.map((x: any) => [x.code, x.scenario, x.command, x.field]), Array(pg ? 2 : 1).fill(['parity.trace', 'flow', 'Pay', SMALL]));
  assert.match(d[0].message, /^flow \(memory, шаг 1\) ход исполнения расходится: .*TooSmall: у симулятора guard .*TooSmall ✓, у Go guard .*Overpay ✓$/);
  assert.match(readFileSync(page, 'utf8'), /Первое расхождение \(Go, память\)/);
  // другая ветка: расхождение результата названо её адресом
  const wrong = broken(src.replace('case (x.Paid + in.Amount) < x.Total:', 'case (x.Paid + in.Amount) <= x.Total:'));
  const f = wrong.result.failures[0];
  assert.deepEqual([wrong.diagnostics[0].code, f.step, f.trace.at], ['parity.mismatch', 4, 'Account.Pay.@branch.Partly']);
  assert.deepEqual([f.trace.expected, f.trace.actual], ['branch Account.Pay.@branch.Partly ✕', 'branch Account.Pay.@branch.Partly ✓']);
  // проверки в коде нет: это не «не вычислялась», а отсутствие места
  const lost = broken(src.replace(block(SMALL), ''));
  assert.deepEqual([lost.ok, lost.diagnostics[0].code], [false, 'parity.execution']);
  assert.ok(lost.diagnostics[0].message.includes(`Account.Pay — в коде не найдены места ${SMALL}`), lost.diagnostics[0].message);
});

test('многошаговый сценарий (F01, M4): parity сверяет шаги на каждом стенде; расхождение — с номером и операцией шага, дальше шаги не сравниваются; повтор версии 3', { skip: !HAS_GO }, () => {
  const pg = !!process.env.SPEC_PG_URL;
  const dir = notifyFlowProject(pg);
  assert.ok(jsonCLI(dir, 'check').ok);
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  goTest(dir);
  const args = pg ? ['--postgres'] : [];
  const ok = jsonCLI(dir, 'parity', ...args);
  assert.ok(ok.ok, JSON.stringify(ok.diagnostics));
  assert.deepEqual(ok.result.flows, { scenarios: 1, steps: 7 });
  assert.deepEqual([ok.result.scenarios, ok.result.failures], [0, []]);
  assert.deepEqual(ok.result.backends, pg ? ['memory', 'postgres'] : ['memory']);
  // мутация: вторая ветка Pay пишет на 1 больше — расходится шаг 4 (первая ветка — шаги 1 и 6 — верна)
  const cmds = join(dir, 'go/domain/account/zz_commands.go'), src = readFileSync(cmds, 'utf8');
  const at = src.lastIndexOf('var setPaid int64 = x.Paid + in.Amount');
  writeFileSync(cmds, src.slice(0, at) + src.slice(at).replace('x.Paid + in.Amount', 'x.Paid + in.Amount + 1'));
  forgeMark(dir);
  const save = join(dir, 'replay.json');
  const bad = jsonCLI(dir, 'parity', ...args, '--save', save);
  assert.equal(bad.ok, false);
  const m = bad.diagnostics.filter((d: any) => d.code === 'parity.mismatch');
  assert.equal(m.length, pg ? 2 : 1, JSON.stringify(bad.diagnostics));
  assert.match(m[0].message, /^flow \(memory, шаг 4 Pay\) states\.Account\.a-1\.paid: 100 → 101$/);
  assert.deepEqual([m[0].scenario, m[0].command, m[0].field], ['flow', 'Pay', 'states.Account.a-1.paid']);
  assert.deepEqual(bad.result.failures.map((f: any) => [f.backend, f.step, f.kind, f.operation]),
    [['memory', 4, 'flow', 'Pay'], ...(pg ? [['postgres', 4, 'flow', 'Pay']] : [])]);
  const saved = JSON.parse(readFileSync(save, 'utf8'));
  assert.deepEqual([saved.version, saved.kind, saved.scenario, saved.step, saved.raw.id, saved.input.steps.length], [3, 'flow', 'flow', 4, 'flow', 7]);
  const again = jsonCLI(dir, 'parity', ...args, '--replay', save);
  assert.equal(again.ok, false);
  assert.match(again.diagnostics.find((d: any) => d.code === 'parity.mismatch').message, /^flow \(memory, шаг 4 Pay\)/);
  // повтор самодостаточен (сценарий — из файла), но вход в файле должен совпасть с раскрытым из него сценарием
  saved.input.steps[3].when.args.amount = 61;
  writeFileSync(save, JSON.stringify(saved));
  const changed = jsonCLI(dir, 'parity', ...args, '--replay', save);
  assert.equal(changed.diagnostics[0].code, 'parity.replay', JSON.stringify(changed.diagnostics));
  assert.match(changed.diagnostics[0].message, /flow: исходные данные изменились/);
});

test('многошаговый сценарий (F01, M5): diff — по шагам, разошедшийся шаг с номером, следующие — с причиной; explain и impact — шаги как примеры операций', () => {
  const dir = project(FLOW_MODEL, flowScenario(FLOW_STEPS));
  const git = (...args: string[]) => { const r = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]); assert.ok(r.ok, r.out); };
  assert.ok(specscript(dir, 'ir').ok);
  git('init', '-q');
  git('add', '-f', 'out/model.ir.json');
  git('commit', '-qm', 'Снимок');
  // explain и impact: шаги — примеры своих операций, ссылка — на шаг
  const ex = jsonCLI(dir, 'explain', 'Account.Pay');
  assert.deepEqual(ex.result.scenarios.map((x: any) => [x.id, x.step, x.link]), [1, 2, 4, 6].map(n => ['flow', n, `out/scenarios.md#sc-flow.${n}`]));
  const exText = specscript(dir, 'explain', 'Account.Pay');
  assert.match(exText.out, /flow \(шаг 2\) — Оплата по частям/);
  const im = jsonCLI(dir, 'impact', 'Account.paid');
  assert.deepEqual(im.result.affected[0].scenarios.map((x: any) => x.step), [1, 2, 4, 6]);
  // без изменений модели — все шаги сравнены, различий нет
  const same = jsonCLI(dir, 'diff', '--base', 'HEAD');
  assert.ok(same.ok, JSON.stringify(same.diagnostics));
  assert.deepEqual([same.result.observations.compared, same.result.observations.changed, same.result.observations.skipped], [7, [], []]);
  // строгое условие оплаты: шаг 4 (остаток ровно до суммы) — отказ; шаги после него — на других данных
  const tsp = join(dir, 'tsp/main.tsp');
  writeFileSync(tsp, readFileSync(tsp, 'utf8').replace('self.paid + input.amount <= self.total", Overpay', 'self.paid + input.amount < self.total", Overpay'));
  const d = jsonCLI(dir, 'diff', '--base', 'HEAD');
  assert.ok(d.ok, JSON.stringify(d.diagnostics));
  const o = d.result.observations;
  assert.equal(o.compared, 4);
  assert.deepEqual(o.changed.map((c: any) => [c.scenario, c.step, c.before.error ?? 'успех', c.after.error]), [['flow', 4, 'успех', 'Overpay']]);
  assert.deepEqual(o.skipped.map((x: any) => [x.step, x.reason]), [5, 6, 7].map(n => [n, 'данные перед шагом другие: разошёлся шаг 4']));
  const text = specscript(dir, 'diff', '--base', 'HEAD');
  assert.match(text.out, /flow \(шаг 4\): успех → отказ Overpay/);
  assert.match(text.out, /Не сравнили flow \(шаг 5\): данные перед шагом другие: разошёлся шаг 4/);
});

test('многошаговый сценарий (F01, M5): книга — сценарий одной страницей, исходные условия один раз, шаги по порядку (кто, когда, ожидание), отказ шага не меняет данных; model.md и HTML ведут на шаг', () => {
  const dir = project(FLOW_MODEL, flowScenario(FLOW_STEPS));
  writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8') + 'render: { html: true }\n');
  const c = jsonCLI(dir, 'check');
  assert.ok(c.ok, JSON.stringify(c.diagnostics.filter((d: any) => d.severity === 'error')));
  const r = specscript(dir, 'render');
  assert.ok(r.ok, r.out);
  assert.match(r.out, /out\/scenarios\.md \(сценариев: 1\)/);
  const md = readFileSync(join(dir, 'out/scenarios.md'), 'utf8');
  assert.match(md, /- \[1\.1\.1\. Оплата по частям\]\(#sc-flow\) — шагов: 7/);
  assert.match(md, /#### 1\.1\.1\. Оплата по частям · шагов: 7/);
  assert.match(md, /\*Сценарий из 7 шагов, из них ожидаемых отказов 1\*/);
  // оглавление шагов: действие (заголовок шага), кто, когда, ожидание
  assert.match(md, /^1\. \[Часть \(Pay\)\]\(#sc-flow\.1\) — Clerk, 05\.03\.2026 09:00 — Ожидается: Partly$/m);
  assert.match(md, /^2\. \[Pay\]\(#sc-flow\.2\) — Boss, 05\.03\.2026 09:10 — отказ «Overpay»$/m);
  assert.match(md, /^5\. \[Open\]\(#sc-flow\.5\) — Clerk, 05\.03\.2026 09:10 — Новая запись: Open$/m);
  assert.equal(md.match(/<summary>Исходные условия<\/summary>/g)?.length, 1);
  for (let n = 1; n <= 7; n++) assert.match(md, new RegExp(`<a id="sc-flow\\.${n}"></a>\\n\\n##### Шаг ${n}`));
  assert.match(md, /##### Шаг 1\. Часть\n/);
  assert.match(md, /\*\*Причина отказа:\*\* Overpay \(`Overpay`\)\. Данные не меняются: следующий шаг — с прежними\./);
  // исходное шага — по ожиданиям прошлых: перед шагом 2 оплачено 40; шаг 6 — запись, созданная шагом 5
  const step = (n: number) => md.slice(md.indexOf(`<a id="sc-flow.${n}">`), md.indexOf(`<a id="sc-flow.${n + 1}">`) > 0 ? md.indexOf(`<a id="sc-flow.${n + 1}">`) : undefined);
  assert.match(step(2), /Account a-1: Partly\. Boss пытается выполнить действие «Pay»/);
  assert.match(step(2), /- Paid: \*\*40\*\*\n/);
  assert.match(step(6), /Account a-2: Open\. Clerk выбирает действие «Pay»/);
  assert.doesNotMatch(step(4), /Сравнить:/);
  const model = readFileSync(join(dir, 'out/model.md'), 'utf8');
  assert.match(model, /\[Оплата по частям — шаг 4\]\(scenarios\.md#sc-flow\.4\)/);
  assert.match(model, /\[Оплата по частям — шаг 2\]\(scenarios\.md#sc-flow\.2\) \(Overpay\)/);
  assert.match(readFileSync(join(dir, 'out/README.md'), 'utf8'), /1 бизнес-сценариев/);
  const html = readFileSync(join(dir, 'out/html/scenarios.html'), 'utf8');
  assert.equal(html.match(/<article class="card step" id="sc-flow\.\d">/g)?.length, 7);
  assert.equal(html.match(/<article class="card[^"]*" id="[^"]*" data-search=/g)?.length, 1);   // поиск — по сценариям, не по шагам
  assert.match(html, /querySelectorAll\('\.card\[data-search\]'\)/);
  const timeline = html.split('<ol class="timeline"')[1].split('</ol>')[0];
  assert.deepEqual([...timeline.matchAll(/href="#sc-flow\.(\d+)"/g)].map(m => m[1]), ['1', '2', '3', '4', '5', '6', '7']);
  assert.equal(timeline.match(/class="operation" href="model.html#/g)?.length, 7);
  const refusal = timeline.split('<li>')[2];
  assert.ok(refusal.includes('Boss, 05.03.2026 09:10'));
  assert.ok(refusal.includes('class="outcome warn">отказ «Overpay»'));
  assert.equal(timeline.match(/class="outcome ok"/g)?.length, 6);
});

test('многошаговый сценарий (F01): следующий одиночный сценарий предсказывает id созданного по своим данным, а не по данным шагов', () => {
  // копия записи: id созданного — от цели (self.id); цель b-1 есть только в given этого сценария
  const model = FLOW_MODEL.replace('Pay(amount: int64): void;', `Pay(amount: int64): void;
  @by(Actor.Clerk) @from(S.Open) @branch(#{ creates: #[#{ aggregate: "Account", status: S.Open, id: "self.id + '-copy'", set: #{ total: "self.total" } }] }) Copy(): void;`);
  const dir = project(model, flowScenario(FLOW_STEPS) + ` - id: copy
   section: s
   title: Копия без id в ожидании
   given: {Account: {id: b-1, status: Open, total: 7}}
   when: {Copy: {}, by: Clerk}
   then: {created: {Account: {status: Open, total: 7}}}
`);
  const c = jsonCLI(dir, 'check');
  assert.ok(c.ok, JSON.stringify(c.diagnostics.filter((d: any) => d.severity === 'error')));
  assert.deepEqual([c.summary.passed, c.summary.total], [2, 2]);
});

test('строки результата запроса: items и rows — синонимы и в нормализации (@scale, момент) — модель строки по представлению (R57)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "l-1", kind: "a", tons: 0, at: "2026-03-01T09:00:00Z" })
model Lot { id: string; @status status: S; kind: string; @scale(2) tons: int64; at: utcDateTime; }
model Item { id: string; @scale(2) tons: int64; at: utcDateTime; }
model Row { kind: string; @scale(2) total: int64; }
@views(Lot)
interface LotViews {
  @by(Actor.Clerk) @orderBy("id") @project(#{ id: "self.id", tons: "self.tons", at: "self.at" }) Items(): Item[];
  @by(Actor.Clerk) @filter("true") @groupBy("kind") @totals(#{ total: "sum(self.tons)" }) Sums(): Row[];
}`, SCEN([
    // проекция под ключом rows и сводка под ключом items: запись с запятой и момент с поясом — как в своей форме
    ['proj/rows', '{Items: {}, by: Clerk}', 'rows: [{id: l-1, tons: "60,00", at: "2026-03-01T12:00:00+03:00"}, {id: l-2, tons: 5.5}]'],
    ['proj/items', '{Items: {}, by: Clerk}', 'items: [{id: l-1, tons: "60,00", at: "2026-03-01T12:00:00+03:00"}, {id: l-2, tons: 5.5}]'],
    ['sum/items', '{Sums: {}, by: Clerk}', 'items: [{kind: a, total: "65,50"}]'],
    ['sum/rows', '{Sums: {}, by: Clerk}', 'rows: [{kind: a, total: "65,50"}]'],
  ].map(([id, q, then]) => ` - id: ${id}
   section: s
   title: ${id}
   given: {Lot: [{id: l-1, status: Active, tons: 6000, at: "2026-03-01T09:00:00Z"}, {id: l-2, status: Active, tons: 550}]}
   query: ${q}
   then: {${then}}
`).join('')));
  const c = jsonCLI(dir, 'check');
  assert.deepEqual(c.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => `${d.scenario}: ${d.message}`), []);
  assert.equal(c.summary.passed, 4);
  assert.ok(specscript(dir, 'gen').ok);
  const go = goText(dir);
  assert.equal((go.match(/itemsAre\(items, `\[\{"id":"l-1","tons":6000,"at":"2026-03-01T09:00:00Z"\},\{"id":"l-2","tons":550\}\]`\)/g) ?? []).length, 2);
  assert.equal((go.match(/"kind":"a","total":6550/g) ?? []).length, 2);
  goTest(dir);
});

// 1.12.1: Go не возвращает id при откате (последовательность Postgres, счётчик тестовых id) — шаг с отказом после выдачи id
// занимает его и для следующих шагов; номер @number в памяти откатывается, в Postgres — нет: такой сценарий check отвергает
test('многошаговый сценарий (1.12.1): id, выданный шагом с отказом, занят дальше — как в Go; номер @number после такого отказа — ошибка check', () => {
  const box = (number: string) => `
enum Actor { Clerk, System }
enum S { Open }
@error model Dup {}
@aggregate @idKey("uuid") @initial(S.Open) @terminal() @uniqueBy(#["name"], Dup)
@sample(#{ id: "00000000-0000-7000-8000-000000000001", name: "x" })
model Box { id: string; @status status: S; name: string; ${number} }
@commands(Box)
interface Boxes { @by(Actor.Clerk) @factory(#{}) @branch(#{ set: #{ name: "input.name" }, emits: #[] }) Make(name: string): void; }`;
  const flow = (created: string) => SCEN(` - id: dup-then-make
   section: s
   title: Дубль, затем новая
   given: {Box: {status: Open, name: x}}
   steps:
     - when: {Make: {name: x}, by: Clerk}
       then: {error: Dup}
     - when: {Make: {name: y}, by: Clerk}
       then: {created: {Box: {${created}name: y}}}
`);
  const dir = project(box(''), flow(''));
  const bad = specscript(dir, 'check');
  assert.ok(!bad.ok && /шаг 2 \(Make\): then\.created: id созданного Box — 00000000-0000-7000-8000-000000000003, а Go-тест ищет 00000000-0000-7000-8000-000000000002 \(id 00000000-0000-7000-8000-000000000002 выдан шагом с отказом и не возвращается\)/.test(bad.out), bad.out);
  const ok = project(box(''), flow('id: 00000000-0000-7000-8000-000000000003, '));
  const r = specscript(ok, 'check');
  assert.ok(r.ok, r.out);
  assert.ok(specscript(ok, 'gen').ok);
  goTest(ok);   // Go в памяти: шаг 2 получает …0003
  const num = project(box('@number("Б-{seq:3}") number: string;'), flow('id: 00000000-0000-7000-8000-000000000003, '));
  const n = specscript(num, 'check');
  assert.ok(!n.ok && /шаг 2 \(Make\): создаётся Box с номером @number, а шаг 1 \(Make\) — отказ после выдачи номера Box: в памяти номер возвращается, в Postgres — нет/.test(n.out), n.out);
});

// F02 (1.13), M1: then.unchanged — вид, поля и запись по модели и данным перед действием; поле не и в then, и в unchanged
test('гарантии (F02, M1): check проверяет then.unchanged по модели — вид, поле, id, одна запись вида без id, пересечение с then', () => {
  const one = (id: string, given: string, when: string, then: string) => ` - id: ${id}
   section: s
   title: ${id}
   given: ${given}
   when: ${when}
   then: ${then}
`;
  const A1 = '{Account: {id: a-1, status: Open}}', A2 = '{Account: [{id: a-1, status: Open}, {id: a-2, status: Open}]}';
  const PAY = '{Pay: {amount: 40}, by: Clerk}', PAID = '{Account: {status: Partly, paid: 40}';
  const scen = SCEN([
    one('ok', A1, PAY, `${PAID}, events: [Paid1], unchanged: {Account: [total]}}`),
    one('ok-error', A1, '{Pay: {amount: 400}, by: Clerk}', '{error: Overpay, unchanged: {Account: all, others: true}}'),
    one('ok-id', A2, '{Pay: {amount: 40}, by: Clerk, on: a-1}', `{Account: {id: a-1, paid: 40}, events: [Paid1], unchanged: {Account: {a-1: [total], a-2: all}}}`),
    one('no-type', A1, PAY, `${PAID}, unchanged: {Nope: all}}`),
    one('no-field', A1, PAY, `${PAID}, unchanged: {Account: [total, nope]}}`),
    one('no-id', A1, PAY, `${PAID}, unchanged: {Account: {a-9: all}}}`),
    one('two', A2, '{Pay: {amount: 40}, by: Clerk, on: a-1}', `{Account: {id: a-1, paid: 40}, unchanged: {Account: all}}`),
    one('both', A1, PAY, `${PAID}, unchanged: {Account: [paid, total]}}`),
    one('both-all', A1, PAY, `${PAID}, unchanged: {Account: all}}`),
    one('created-now', A1, '{Open: {id: a-2, total: 5}, by: Clerk}', '{created: {Account: {id: a-2}}, unchanged: {Account: {a-2: all}}}'),
  ].join('') + ` - id: flow
   section: s
   title: Созданное прошлым шагом — данные перед шагом
   given: ${A1}
   steps:
     - when: {Open: {id: a-2, total: 5}, by: Clerk}
       then: {created: {Account: {id: a-2, total: 5}}, unchanged: {Account: {a-1: all}}}
     - when: {Pay: {amount: 40}, by: Clerk, on: a-1}
       then: {Account: {id: a-1, paid: 40}, events: [Paid1], unchanged: {Account: {a-2: all}}}
     - when: {Pay: {amount: 1}, by: Clerk, on: a-2}
       then: {Account: {id: a-2, paid: 1}, unchanged: {Account: {a-3: all}}}
`);
  const dir = project(FLOW_MODEL, scen);
  const errors = jsonCLI(dir, 'check').diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => [d.scenario, d.message]);
  assert.deepEqual([...new Set(errors.map(([s]: string[]) => s))].sort(), ['both', 'both-all', 'created-now', 'flow', 'no-field', 'no-id', 'no-type', 'two']);
  const msg = (s: string) => errors.filter(([x]: string[]) => x === s).map(([, m]: string[]) => m)[0];
  assert.match(msg('no-type'), /^then\.unchanged\.Nope: в модели нет агрегата Nope$/);
  assert.match(msg('no-field'), /^then\.unchanged\.Account: у Account нет полей nope$/);
  assert.match(msg('no-id'), /^then\.unchanged\.Account\.a-9: записи Account a-9 нет в данных перед действием \(есть: a-1\)$/);
  assert.match(msg('two'), /^then\.unchanged\.Account: записей Account несколько \(a-1, a-2\) — укажите id: \{ a-1: … \}$/);
  assert.match(msg('both'), /^then\.unchanged\.Account: paid — и в then\.Account, и в unchanged$/);
  assert.match(msg('both-all'), /^then\.unchanged\.Account: запись целиком неизменна, а в then\.Account ожидаются status, paid$/);
  assert.match(msg('created-now'), /^then\.unchanged\.Account\.a-2: записи Account a-2 нет в данных перед действием \(есть: a-1\)$/);
  // шаг: созданное прошлым шагом — в данных перед шагом; ошибка — с номером шага
  assert.match(msg('flow'), /^шаг 3 \(Pay\): then\.unchanged\.Account\.a-3: записи Account a-3 нет в данных перед действием \(есть: a-1, a-2\)$/);
});

// F02 (1.13), M2: check сравнивает гарантии по симулятору — после действия против перед ним (у шага — перед шагом)
test('гарантии (F02, M2): check — unchanged по полям, записи и others; порядок событий при eventsInOrder; у шага — относительно данных перед шагом', () => {
  const one = (id: string, given: string, when: string, then: string) => ` - id: ${id}
   section: s
   title: ${id}
   given: ${given}
   when: ${when}
   then: ${then}
`;
  const A1 = '{Account: {id: a-1, status: Open}}', A2 = '{Account: [{id: a-1, status: Open}, {id: a-2, status: Open}]}';
  const PAY = '{Pay: {amount: 40}, by: Clerk}', FULL = '{Pay: {amount: 100}, by: Clerk}';
  const scen = SCEN([
    one('ok-fields', A1, PAY, '{Account: {status: Partly}, events: [Paid1], unchanged: {Account: [total]}}'),
    one('ok-others', A2, '{Pay: {amount: 40}, by: Clerk, on: a-1}', '{Account: {id: a-1, paid: 40, status: Partly}, events: [Paid1], unchanged: {others: true}}'),
    one('ok-order', A1, FULL, '{Account: {status: Paid}, events: [Paid1, Closed], eventsInOrder: true}'),
    one('ok-set', A1, FULL, '{Account: {status: Paid}, events: [Closed, Paid1]}'),
    one('ok-refused', A2, '{Pay: {amount: 400}, by: Clerk, on: a-1}', '{error: Overpay, unchanged: {others: true}}'),
    one('bad-field', A1, PAY, '{Account: {status: Partly}, events: [Paid1], unchanged: {Account: [total, paid]}}'),
    one('bad-all', A1, PAY, '{events: [Paid1], unchanged: {Account: all}}'),
    one('bad-others', A2, '{Pay: {amount: 40}, by: Clerk, on: a-1}', '{events: [Paid1], unchanged: {others: true}}'),
    one('bad-order', A1, FULL, '{Account: {status: Paid}, events: [Closed, Paid1], eventsInOrder: true}'),
  ].join('') + ` - id: flow
   section: s
   title: Шаг — относительно данных перед шагом
   given: ${A1}
   steps:
     - when: {Pay: {amount: 40}, by: Clerk, at: "2026-03-05T09:00:00Z"}
       then: {Account: {paid: 40}, events: [Paid1]}
     - when: {Pay: {amount: 10}, by: Clerk}
       then: {Account: {paid: 50}, events: [Paid1], unchanged: {Account: [total, at]}}
     - when: {Pay: {amount: 10}, by: Clerk, at: "2026-03-05T10:00:00Z"}
       then: {Account: {paid: 60}, events: [Paid1], unchanged: {Account: [at]}}
`);
  const dir = project(FLOW_MODEL, scen);
  const errors = jsonCLI(dir, 'check').diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => [d.scenario, d.message]);
  const by = (s: string) => errors.filter(([x]: string[]) => x === s).map(([, m]: string[]) => m);
  assert.deepEqual([...new Set(errors.map(([s]: string[]) => s))].sort(), ['bad-all', 'bad-field', 'bad-order', 'bad-others', 'flow'], JSON.stringify(errors));
  assert.deepEqual(by('bad-field'), ['then.unchanged: Account.paid = 40, было 0']);
  // запись целиком: все изменённые поля, в том числе статус и время
  assert.deepEqual(by('bad-all'), ['then.unchanged: Account.status = "Partly", было "Open"', 'then.unchanged: Account.paid = 40, было 0',
    'then.unchanged: Account.at = "2026-01-01T06:00:00Z", было пусто']);
  // others — записи, которых нет в then: и цель действия, если её нет в then
  assert.deepEqual(by('bad-others'), ['then.unchanged: Account a-1.status = "Partly", было "Open"', 'then.unchanged: Account a-1.paid = 40, было 0',
    'then.unchanged: Account a-1.at = "2026-01-01T06:00:00Z", было пусто']);
  assert.deepEqual(by('bad-order'), ['then.events: порядок [Paid1, Closed], ожидался [Closed, Paid1] (eventsInOrder)']);
  // шаг 2 — время прошлого шага, at не меняется; шаг 3 — новое время: «было» — время после шага 2
  assert.deepEqual(by('flow'), ['шаг 3 (Pay): then.unchanged: Account.at = "2026-03-05T10:00:00Z", было "2026-03-05T09:00:00Z"']);
});

// F02 (1.13), M3: Go-тест — гарантии: отказ ничего не записывает (D4, неявно), then.unchanged и eventsInOrder (явно)
test('гарантии (F02, M3): Go-тест — после ожидаемого отказа хранилище как до действия; unchanged и eventsInOrder; испорченный Go падает с понятным сообщением', { skip: !HAS_GO }, () => {
  const A2 = '{Account: [{id: a-1, status: Open}, {id: a-2, status: Open}]}';
  const dir = project(FLOW_MODEL, SCEN(` - id: order
   section: s
   title: Порядок
   given: {Account: {id: a-1, status: Open}}
   when: {Pay: {amount: 100}, by: Clerk}
   then: {Account: {status: Paid}, events: [Paid1, Closed], eventsInOrder: true}
 - id: kept
   section: s
   title: Не меняется
   given: ${A2}
   when: {Pay: {amount: 40}, by: Clerk, on: a-1}
   then: {Account: {id: a-1, paid: 40}, events: [Paid1], unchanged: {Account: {a-1: [total]}, others: true}}
 - id: refused
   section: s
   title: Отказ
   given: ${A2}
   when: {Pay: {amount: 400}, by: Clerk, on: a-1}
   then: {error: Overpay}
`));
  assert.ok(jsonCLI(dir, 'check').ok);
  assert.ok(specscript(dir, 'gen').ok);
  const test = readFileSync(join(dir, 'go/tests/zz_spec_main_test.go'), 'utf8');
  assert.match(test, /h\.eventsInOrder\("Paid1", "Closed"\)/);
  assert.match(test, /before := h\.snapshot\(\)[^]*h\.same\(before, "Account", account\.ID, "total"\)\n\s*h\.sameExcept\(before, "Account\|"\+account\.ID, "Account\|"\+account\.ID\)/);
  assert.match(test, /before := h\.frozen\(\)[^]*h\.isErr\(err, domain\.ErrOverpay\)\n\s*h\.untouched\(before\)/);
  goTest(dir);
  const via = process.env.SPEC_VIA;
  process.env.SPEC_VIA = 'http';
  try { goTest(dir); } finally { if (via === undefined) delete process.env.SPEC_VIA; else process.env.SPEC_VIA = via; }
  // испорченный Go: каждая порча — отдельно, по исходному коду
  const cmds = join(dir, 'go/domain/account/zz_commands.go'), src = readFileSync(cmds, 'utf8');
  const run = (patched: string) => {
    writeFileSync(cmds, patched);
    const r = spawnSync('go', ['test', '-count=1', './tests'], { cwd: join(dir, 'go'), encoding: 'utf8', env: { ...process.env, GOPROXY: 'off', GOFLAGS: '-mod=mod' } });
    writeFileSync(cmds, src);
    assert.notEqual(r.status, 0, `${r.stdout}${r.stderr}`);
    return `${r.stdout}${r.stderr}`;
  };
  // Меняем уже собранные события местами независимо от способа подготовки данных Paid1.
  const closed = /^.*out\.Events = append\(out\.Events, .*Name: "Closed".*$/m;
  assert.match(src, closed);
  const order = run(src.replace(closed, '$&\n\t\tout.Events[0], out.Events[1] = out.Events[1], out.Events[0]'));
  assert.match(order, /--- FAIL: TestScenario_order[^]*события в порядке \[Closed Paid1\], ожидался \[Paid1 Closed\] \(eventsInOrder\)/);
  assert.doesNotMatch(order, /--- FAIL: TestScenario_(kept|refused)/);
  // поле, которое не должно меняться
  assert.ok(src.includes('\t\tx.Status = SPartly\n'));
  assert.match(run(src.replace('\t\tx.Status = SPartly\n', '\t\tx.Status = SPartly\n\t\tx.Total += 1\n')), /then\.unchanged: Account a-1\.total = 101, было 100/);
  // запись при отказе: отказ «утекает» — транзакция фиксируется, вызывающему — ошибка
  const at = src.indexOf('func (s *AccountService) Pay('), end = src.indexOf('\nfunc ', at + 10);
  const pay = src.slice(at, end).replace('\tvar res specrt.Outcome\n', '\tvar res specrt.Outcome\n\tvar leak error\n')
    .replace('\t\tout, err := s.pay(ctx, st, actor, x, in)\n', '\t\tout, err := s.pay(ctx, st, actor, x, in)\n\t\tif err == ErrOverpay {\n\t\t\tx.Paid += 7\n\t\t\tif e := st.Accounts().Save(ctx, x); e != nil {\n\t\t\t\treturn e\n\t\t\t}\n\t\t\tleak = err\n\t\t\treturn nil\n\t\t}\n')
    .replace('\treturn res, err\n}', '\tif err == nil && leak != nil {\n\t\terr = leak\n\t}\n\treturn res, err\n}');
  assert.match(run(src.slice(0, at) + pay + src.slice(end)), /--- FAIL: TestScenario_refused[^]*после отказа изменилась запись Account a-1: paid = 7, было 0/);
});

// Снимок у отказа на Postgres — одним запросом строк всех таблиц: не только быстрее, но и строже чтения записей
test('гарантии (F02), Postgres: запись, изменённая при отказе, находится — поле, строка списка, удаление, служебная колонка', { skip: !HAS_GO || !process.env.SPEC_PG_URL }, () => {
  const dir = project(FLOW_MODEL.replace('model Account {', 'model Account { lines: Line[];').replace('paid: 0 })', 'paid: 0, lines: #[] })') + '\nmodel Line { sum: int32; }\n', SCEN(` - id: refused
   section: s
   title: Отказ
   given: {Account: [{id: a-1, status: Open, lines: [{sum: 5}]}, {id: a-2, status: Open}]}
   when: {Pay: {amount: 400}, by: Clerk, on: a-1}
   then: {error: Overpay}
`));
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const gen = specscript(dir, 'gen');
  assert.ok(gen.ok, gen.out);
  const m = specscript(dir, 'evolve', '--write', 'init');
  assert.ok(m.ok, m.out);
  goTest(dir);
  const [, table, line] = readFileSync(join(dir, 'go/pg/zz_testing.go'), 'utf8').match(/'Account'.* FROM (\w+) AS row_\nUNION ALL SELECT '(\w+)'/)!;
  const sql = { field: `UPDATE ${table} SET paid = paid + 7 WHERE id = 'a-1'`, line: `UPDATE ${line} SET sum = 6`, gone: `DELETE FROM ${table} WHERE id = 'a-2'`,
    version: `UPDATE ${table} SET version = version + 1 WHERE id = 'a-2'` };
  writeFileSync(join(dir, 'go/tests/leak_test.go'), `package tests

import (
	"context"
	"testing"

	"specdev/t/domain"
	"specdev/t/pg"
)

func TestLeak(t *testing.T) {
	for name, sql := range map[string]string{${Object.entries(sql).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')}} {
		t.Run(name, func(t *testing.T) {
			h := newHarness(t)
			for _, id := range []string{"a-1", "a-2"} {
				x := domain.SampleAccount(domain.SOpen)
				x.ID, x.Lines = id, nil
				if id == "a-1" {
					x.Lines = []domain.Line{{Sum: 5}}
				}
				h.st.PutAccount(x)
			}
			before := h.frozen()
			h.untouched(before)
			if tag, err := h.st.(*pg.Fixtures).DB().Exec(context.Background(), sql); err != nil || tag.RowsAffected() != 1 {
				t.Fatalf("порча не удалась: %v %v", tag, err)
			}
			h.untouched(before)
		})
	}
}
`);
  const r = spawnSync('go', ['test', '-count=1', '-run', 'TestLeak', './tests'], { cwd: join(dir, 'go'), encoding: 'utf8', env: { ...process.env, GOPROXY: 'off', GOFLAGS: '-mod=mod' } });
  const out = r.stdout + r.stderr;
  assert.doesNotMatch(out, /порча не удалась|panic|build failed/, out);
  assert.match(out, /изменилась запись Account a-1: paid = 7, было 0/);
  assert.match(out, new RegExp(`изменилась запись ${line} a-1/\\d+: sum = 6, было 5`));
  assert.match(out, /пропала запись Account a-2/);
  assert.match(out, /изменилась запись Account a-2: version = /);
});

// F02 (1.13), M4: parity при отказе сверяет outbox и уведомления (уже с 1.12) и новые записи, не возвращённые созданными
test('гарантии (F02, M4): parity — запись, которую Go создал при отказе, видна как stray у одиночного сценария и у шага', { skip: !HAS_GO }, () => {
  const pg = !!process.env.SPEC_PG_URL;
  const dir = notifyFlowProject(pg);
  const spec = join(dir, 'spec/main.scenarios.yaml');
  writeFileSync(spec, readFileSync(spec, 'utf8') + ` - id: refused
   section: s
   title: Отказ
   given: {Account: {id: a-1, status: Open}}
   when: {Pay: {amount: 400}, by: Clerk}
   then: {error: Overpay}
`);
  assert.ok(jsonCLI(dir, 'check').ok);
  assert.ok(specscript(dir, 'gen').ok);
  if (pg) assert.ok(specscript(dir, 'evolve', '--write', 'init').ok);
  goTest(dir);   // go.mod и проверка тестом проекта
  const args = pg ? ['--postgres'] : [];
  const ok = jsonCLI(dir, 'parity', ...args);
  assert.ok(ok.ok, JSON.stringify(ok.diagnostics));
  // испорченный Go: при отказе Pay создаёт запись ghost, фиксирует транзакцию и всё равно возвращает отказ
  const cmds = join(dir, 'go/domain/account/zz_commands.go'), src = readFileSync(cmds, 'utf8');
  const at = src.indexOf('func (s *AccountService) Pay('), end = src.indexOf('\nfunc ', at + 10);
  const pay = src.slice(at, end).replace('\tvar res specrt.Outcome\n', '\tvar res specrt.Outcome\n\tvar leak error\n')
    .replace('\t\tout, err := s.pay(ctx, st, actor, x, in)\n', '\t\tout, err := s.pay(ctx, st, actor, x, in)\n\t\tif err == ErrOverpay {\n\t\t\tg := SampleAccount(SOpen)\n\t\t\tg.ID = "ghost"\n\t\t\tif e := st.Accounts().Create(ctx, g); e != nil {\n\t\t\t\treturn e\n\t\t\t}\n\t\t\tleak = err\n\t\t\treturn nil\n\t\t}\n')
    .replace('\treturn res, err\n}', '\tif err == nil && leak != nil {\n\t\terr = leak\n\t}\n\treturn res, err\n}');
  assert.notEqual(pay, src.slice(at, end));
  writeFileSync(cmds, src.slice(0, at) + pay + src.slice(end));
  forgeMark(dir);
  const bad = jsonCLI(dir, 'parity', ...args);
  const m = bad.diagnostics.filter((d: any) => d.code === 'parity.mismatch');
  assert.equal(m.length, pg ? 4 : 2, JSON.stringify(bad.diagnostics));
  for (const d of m) assert.match(d.field, /^stray/, JSON.stringify(d));
  assert.ok(m.some((d: any) => d.message === 'refused (memory, шаг 1) stray[0]: отсутствует → "Account:ghost"'), JSON.stringify(m));
  assert.ok(m.some((d: any) => /^flow \(memory, шаг 2 Pay\)/.test(d.message) && /Account:ghost/.test(d.message)), JSON.stringify(m));
});

// F02 (1.13), M5: гарантии видны в книге, explain и diff
test('гарантии (F02, M5): книга — «Не меняется» и «События — в этом порядке»; explain — гарантии примеров; diff — нарушенная гарантия у изменения', () => {
  const dir = project(FLOW_MODEL, SCEN(` - id: order
   section: s
   title: Порядок
   given: {Account: {id: a-1, status: Open}}
   when: {Pay: {amount: 100}, by: Clerk}
   then: {Account: {status: Paid}, events: [Paid1, Closed], eventsInOrder: true}
 - id: kept
   section: s
   title: Не меняется
   given: {Account: [{id: a-1, status: Open}, {id: a-2, status: Open}]}
   when: {Pay: {amount: 40}, by: Clerk, on: a-1}
   then: {Account: {id: a-1, paid: 40}, events: [Paid1], unchanged: {Account: {a-1: [total], a-2: all}, others: true}}
`));
  const r = specscript(dir, 'render');
  assert.ok(r.ok, r.out);
  const md = readFileSync(join(dir, 'out/scenarios.md'), 'utf8');
  assert.match(md, /Open → \*\*Pay\*\* → Paid  \nСобытия — в этом порядке: Paid1 → Closed\n/);
  assert.match(md, /\*\*События — в этом порядке\*\*\n\n- Paid1: [^\n]*\n- Closed: [^\n]*\n\nПроверяются имена, количество и порядок событий/);
  assert.match(md, /\*\*Не меняется\*\*\n\n- Account a-1: \*\*total\*\* — total\n- Account a-2: \*\*вся запись\*\* — Account\n- Остальные записи: \*\*не меняются \(кроме записей, перечисленных выше\)\*\*\n\nПроверяется, что значения остались такими, как до действия\./);
  assert.doesNotMatch(md.slice(md.indexOf('id="sc-kept"')), /очерёдность не проверяется/);   // одно событие — без цепочки
  const ex = jsonCLI(dir, 'explain', 'Account.Pay');
  assert.ok(ex.ok, JSON.stringify(ex.diagnostics));
  assert.deepEqual(ex.result.scenarios.map((s: any) => [s.id, s.guarantees]), [
    ['order', ['события по порядку: Paid1 → Closed']],
    ['kept', ['не меняется Account a-1: total', 'не меняется Account a-2: вся запись', 'остальные записи не меняются']]]);
  assert.match(specscript(dir, 'explain', 'Account.Pay').out, /order — Порядок \([^)]*\); гарантии: события по порядку: Paid1 → Closed/);
  // diff: модель меняет порядок событий и сумму — изменения наблюдений с нарушенной гарантией
  const git = (...args: string[]) => { const x = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]); assert.ok(x.ok, x.out); };
  git('init', '-q');
  git('add', '-f', 'out/model.ir.json');
  git('commit', '-q', '-m', 'Снимок');
  const tsp = join(dir, 'tsp/main.tsp'), src = readFileSync(tsp, 'utf8');
  const next = src.replace('emits: #["Paid1", "Closed"]', 'emits: #["Closed", "Paid1"]')
    .replace('to: S.Partly, set: #{ paid: "self.paid + input.amount", at: "now" }', 'to: S.Partly, set: #{ paid: "self.paid + input.amount", total: "self.total + 1", at: "now" }');
  assert.notEqual(next, src);
  writeFileSync(tsp, next);
  const d = jsonCLI(dir, 'diff', '--base', 'HEAD');
  assert.ok(d.ok, JSON.stringify(d.diagnostics));
  assert.deepEqual(d.result.observations.changed.map((c: any) => [c.scenario, c.guarantees]), [
    ['order', ['then.events: порядок [Closed, Paid1], ожидался [Paid1, Closed] (eventsInOrder)']],
    ['kept', ['then.unchanged: Account a-1.total = 101, было 100']]]);
  assert.match(specscript(dir, 'diff', '--base', 'HEAD').out, /  kept: [^\n]*\n    нарушена гарантия сценария: then\.unchanged: Account a-1\.total = 101, было 100/);
});

// ---------- F03: поиск контрпримеров (explore) ----------
// копия ветклиники без Go: explore — только симулятор
function vetCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-explore-'));
  dirs.push(dir);
  const vet = join(TOOLS, '../../examples/vetclinic');
  for (const d of ['tsp', 'spec']) cpSync(join(vet, d), join(dir, d), { recursive: true });
  cpSync(join(vet, 'profile.yaml'), join(dir, 'profile.yaml'));
  for (const f of ['web/book.css', 'web/src/styles.css']) cpSync(join(vet, f), join(dir, f));   // стили книги (render)
  for (const f of ['effects.go', 'lab.go']) cpSync(join(vet, 'go/impl', f), join(dir, 'go/impl', f));   // на них ссылается раздел handlers профиля
  mkdirSync(join(dir, 'node_modules/@specdev'), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  return dir;
}
const edit = (file: string, a: string, b: string) => {
  const s = readFileSync(file, 'utf8');
  assert.equal(s.split(a).length, 2, a);
  writeFileSync(file, s.replace(a, b));
};
// убрать сценарий (или таблицу, где он строка примеров) — закреплённое сценарием explore должен найти сам
const dropScenario = (file: string, id: string) => {
  const s = readFileSync(file, 'utf8');
  const block = [...s.matchAll(/^ {2}- id: .*\n(?:(?! {2}- id: |\S).*\n|\n)*/gm)].find(m => new RegExp(`^\\s*- id: ${id.replace('/', '\\/')}\\s*$`, 'm').test(m[0]))!;
  writeFileSync(file, s.slice(0, block.index) + s.slice(block.index! + block[0].length));
};

test('explore (F03, M2): «не решено» и ошибка вычисления — с минимальным входом, гарантией и черновиком', () => {
  const dir = project(COMMON.replace('enum S { Active }', 'enum S { Open, Review, Done }') + `
@aggregate @initial(S.Open) @terminal(S.Done)
@sample(#{id:"n-1", share: 0})
model Note {id:string; @status status:S; share: int64;}
@commands(Note)
interface Notes {
  @by(Actor.Clerk) @from(S.Open)
  @branch(#{when: "input.amount >= 100", to: S.Review})
  @branch(#{when: "input.amount < 50", to: S.Done})
  Submit(amount:int64):void;
  @by(Actor.Clerk) @from(S.Open) @keepStatus
  @effect("share", "1000 / input.parts")
  Split(parts:int64):void;
}`, SCEN(` - id: submit
   section: s
   title: Крупная заявка — на проверку
   given: {Note: {id: n-1, status: Open}}
   when: {Submit: {amount: 150}, by: Clerk}
   then: {Note: {status: Review}}
 - id: split
   section: s
   title: Доля
   given: {Note: {id: n-1, status: Open}}
   when: {Split: {parts: 4}, by: Clerk}
   then: {Note: {share: 250}}
`));
  assert.ok(jsonCLI(dir, 'check').ok);
  const doc = jsonCLI(dir, 'explore', '--depth', '1');
  assert.equal(doc.ok, false);
  const [submit, cell, split] = doc.result.findings;
  // 50…99 — ни одна ветка: ближайшее к сценарию (150) — 99
  assert.deepEqual([submit.scenario, submit.guarantee.kind, submit.guarantee.id], ['submit', 'undecided', 'ни одна ветка Submit не подошла']);
  assert.deepEqual(submit.changed.map((c: any) => [c.key, c.from, c.to]), [['amount', 150, 99]]);
  assert.match(submit.draft, /^# черновик explore: не решено/);
  assert.match(submit.draft, /id: submit~explore-1\n[\s\S]*Submit:\n\s+amount: 99\n/);
  // повтор: после первой заявки запись в Review, а правила Review × Submit в матрице нет — пустая ячейка
  assert.deepEqual([cell.guarantee.kind, cell.guarantee.id, cell.step, cell.sequence.length], ['undecided', 'Note.Review × Submit', 2, 2]);
  assert.deepEqual([split.scenario, split.guarantee.kind, split.changed.map((c: any) => c.to)], ['split', 'invariant', [0]]);
  assert.match(`${split.guarantee.id}: ${split.guarantee.text}`, /^Note\.division-by-zero: у Note деление на ноль$/);
  assert.deepEqual(doc.diagnostics.map((d: any) => [d.code, d.scenario, d.command]),
    [['explore.finding', 'submit', 'Note.Submit'], ['explore.finding', 'submit', 'Note.Submit'], ['explore.finding', 'split', 'Note.Split']]);
  assert.ok(!existsSync(join(dir, 'spec/submit~explore-1')) && readdirSync(join(dir, 'spec')).length === 1, 'в spec/ ничего не пишется');
  // ввод: повтор задаёт всё сам; плохой файл — свой код
  writeFileSync(join(dir, 'bad.json'), '{"version":1}');
  assert.deepEqual(jsonCLI(dir, 'explore', '--replay', 'bad.json', '--seed', '2').diagnostics.map((d: any) => d.code), ['cli.option']);
  assert.deepEqual(jsonCLI(dir, 'explore', '--replay', 'bad.json').diagnostics.map((d: any) => d.code), ['explore.replay']);
  assert.deepEqual(jsonCLI(dir, 'explore', '--budget', 'x').diagnostics.map((d: any) => d.code), ['cli.option']);
  assert.deepEqual(jsonCLI(dir, 'explore', '--scenario', 'nope').diagnostics.map((d: any) => d.code), ['cli.option']);
});

test('explore (F03, M2): посеянные ошибки модели ветклиники находятся без закрепляющих сценариев; повтор; чистая модель — без находок', () => {
  const dir = vetCopy(), tsp = join(dir, 'tsp/invoice.tsp'), spec = join(dir, 'spec/invoice.scenarios.yaml');
  const clean = jsonCLI(dir, 'explore', '--command', 'Invoice.Pay', '--seed', '27');
  assert.ok(clean.ok, JSON.stringify(clean.result.findings));
  assert.ok(clean.result.tried > 300 && clean.result.scenarios >= 10);
  assert.deepEqual(jsonCLI(dir, 'explore', '--command', 'Invoice.Pay', '--seed', '27').result, clean.result, 'один seed — один результат');

  // (б) в учёт идёт всё внесённое: переплата нарушает inv-no-overpay; сценарии сдачи убраны
  const accepted = '@let("accepted", "coversRest ? self.remaining : input.amount"';
  edit(tsp, accepted, '@let("accepted", "input.amount"');
  dropScenario(spec, 'inv/pay-change');
  assert.ok(jsonCLI(dir, 'check').ok, 'сценарии ошибку не видят');
  const b = jsonCLI(dir, 'explore', '--command', 'Invoice.Pay', '--save', 'b.json');
  assert.equal(b.result.findings.length, 1);
  const fb = b.result.findings[0];
  assert.deepEqual([fb.scenario, fb.guarantee.kind, fb.guarantee.id, fb.step, fb.sequence.length], ['inv/pay-part', 'invariant', 'Invoice.inv-no-overpay', 1, 1]);
  // минимально: сумма — первая копейка сверх счёта (остаток 2 300 ₽, сдача до 100 ₽ разрешена)
  assert.deepEqual(fb.changed.map((c: any) => [c.dim, c.key, c.from, c.to]), [['param', 'amount', 100000, 230001]]);
  assert.match(fb.guarantee.text, /self\.paid <= self\.total/);
  assert.match(b.diagnostics[0].message, /сумма: 2\u00a0300,01\u00a0₽ вместо 1\u00a0000\u00a0₽/);
  assert.ok(fb.also > 0);
  const replay = jsonCLI(dir, 'explore', '--replay', 'b.json');
  assert.equal(replay.ok, false);
  assert.deepEqual([replay.result.findings[0].guarantee.id, replay.result.findings[0].sequence], [fb.guarantee.id, fb.sequence]);

  // (д) отмена после частичной оплаты: только цепочкой — оплата, затем отмена, в мире сценария отмены
  edit(tsp, '@let("accepted", "input.amount"', accepted);
  const cancel = `  @from(InvoiceStatus.Issued)
  @forbidden(InvoiceStatus.PartiallyPaid, HasPayments)
  @forbidden(InvoiceStatus.Paid, HasPayments)`, broken = `  @from(InvoiceStatus.Issued, InvoiceStatus.PartiallyPaid)
  @forbidden(InvoiceStatus.Paid, HasPayments)`;
  edit(tsp, cancel, broken);
  dropScenario(spec, 'inv/cancel-partly-paid');
  assert.ok(jsonCLI(dir, 'check').ok);
  const d = jsonCLI(dir, 'explore', '--command', 'Invoice.CancelInvoice');
  assert.equal(d.result.findings.length, 1);
  const fd = d.result.findings[0];
  assert.deepEqual([fd.guarantee.id, fd.step, fd.sequence.map((m: any) => m.command)], ['Invoice.inv-issued-unpaid', 2, ['Pay', 'CancelInvoice']]);
  assert.match(fd.draft, /steps:\n\s+- when:\n\s+Pay:/);
  // повтор той находки на исправленной модели — модель другая: явный отказ, а не «не воспроизводится»
  edit(tsp, broken, cancel);
  assert.deepEqual(jsonCLI(dir, 'explore', '--replay', 'b.json').diagnostics.map((x: any) => x.code), ['explore.replay']);
});

test('explore --property: свойство двух видов — своя команда, команда связанной записи и цепочка; исходные данные, предел, повтор', () => {
  const dir = project(COMMON.replace('enum S { Active }', 'enum S { Open, Closed }\nenum B { Draft, Sent }') + `
@aggregate @initial(S.Open) @terminal() @hasMany("bills", Bill, "workId")
@sample(#{ id: "w-1", limit: 10 })
model Work { id: string; @status status: S; limit: int32; }
@commands(Work)
interface Works {
  @by(Actor.Clerk) @from(S.Open) @forbidden(S.Closed, WorkState) @to(S.Closed) CloseWork(): void;
  @by(Actor.Clerk) @from(S.Closed) @forbidden(S.Open, WorkState) @to(S.Open) ReopenWork(): void;
}
@aggregate @initial(B.Draft) @terminal(B.Sent)
@sample(#{ id: "b-1", workId: "w-1", hours: 1 })
model Bill { id: string; @status status: B; @ref(Work, "work") workId: string; hours: int32; }
@commands(Bill)
interface Bills {
  @by(Actor.Clerk) @from(B.Draft) @forbidden(B.Sent, WorkState) @guard("work.status == 'Closed'", WorkOpen) @to(B.Sent) SendBill(): void;
}
@error model WorkOpen {}
@error model WorkState {}
`, SCEN(` - id: close
   section: s
   title: Работа закончена
   given: {Work: {id: w-1, status: Open}, Bill: {id: b-1, workId: w-1, status: Draft}}
   when: {CloseWork: {}, by: Clerk}
   then: {Work: {status: Closed}}
 - id: reopen
   section: s
   title: Работу вернули
   given: {Work: {id: w-1, status: Closed}}
   when: {ReopenWork: {}, by: Clerk}
   then: {Work: {status: Open}}
 - id: send
   section: s
   title: Счёт отправлен
   given: {Work: {id: w-1, status: Closed}, Bill: {id: b-1, workId: w-1, status: Draft}}
   when: {SendBill: {}, by: Clerk}
   then: {Bill: {status: Sent}}
 - id: odd
   section: s
   title: Данные против свойства
   given: {Work: {id: w-1, status: Open}, Bill: {id: b-1, workId: w-1, status: Sent}}
   when: {CloseWork: {}, by: Clerk}
   then: {Work: {status: Closed}}
`));
  assert.ok(jsonCLI(dir, 'check').ok, JSON.stringify(jsonCLI(dir, 'check').diagnostics));
  assert.deepEqual(jsonCLI(dir, 'explore').result.findings, [], 'гарантии модели не нарушены');
  const property = "Bill: self.status != 'Sent' || work.status == 'Closed'";
  // от сценария счёта: отправлен, затем командой другого вида работа возвращена
  const doc = jsonCLI(dir, 'explore', '--property', property, '--scenario', 'send', '--save', 'p.json');
  assert.equal(doc.ok, false, JSON.stringify(doc.diagnostics));
  const [f] = doc.result.findings;
  assert.deepEqual([doc.result.findings.length, f.guarantee.kind, f.guarantee.id, f.command, f.step], [1, 'property', property, 'Work.ReopenWork', 2]);
  assert.deepEqual(f.sequence.map((m: any) => [m.command, m.on]), [['SendBill', 'b-1'], ['ReopenWork', 'w-1']]);
  assert.deepEqual(f.data.before, { Bill: { 'b-1': { status: 'Draft', workId: 'w-1' } }, Work: { 'w-1': { status: 'Closed' } } });
  assert.deepEqual(f.data.after, { Bill: { 'b-1': { status: 'Sent', workId: 'w-1' } }, Work: { 'w-1': { status: 'Open' } } });
  assert.match(doc.diagnostics[0].message, /исходные данные:\n[\s\S]*последовательность:\n[\s\S]*после шага 2:\n[\s\S]*нарушено свойство у Bill b-1/);
  // черновик — исполнимый сценарий: then дописывает человек
  const steps = f.draft.replace(/^#.*\n/gm, '').replace(/^/gm, ' ').replace(/then: \{\}/, 'then: { Bill: { status: Sent } }').replace(/then: \{\}/, 'then: { Work: { status: Open } }');
  writeFileSync(join(dir, 'spec/draft.scenarios.yaml'), `title: d\nsections: { s: { title: Р } }\nscenarios:\n${steps}`);
  assert.ok(jsonCLI(dir, 'check').ok, JSON.stringify(jsonCLI(dir, 'check').diagnostics));
  rmSync(join(dir, 'spec/draft.scenarios.yaml'));
  const again = jsonCLI(dir, 'explore', '--replay', 'p.json');
  assert.deepEqual([again.ok, again.result.findings[0]?.guarantee.id, again.result.findings[0]?.data], [false, property, f.data]);
  // обратная связь; то же свойство со стороны работы; данные сценария odd сами против свойства — не находка, а замечание
  const back = jsonCLI(dir, 'explore', '--property', "Work: self.status == 'Closed' || !bills.exists(b, b.status == 'Sent')");
  assert.deepEqual(back.result.findings.map((x: any) => x.command), ['Work.ReopenWork']);
  assert.deepEqual([back.result.properties[0].given, back.result.properties[0].unverified], [['odd'], 0]);
  assert.ok(back.result.properties[0].checked > 0);
  assert.deepEqual(jsonCLI(dir, 'explore', '--property', property).result, jsonCLI(dir, 'explore', '--property', property).result, 'детерминизм');
  // предел: один шаг — цепочки нет; маленький бюджет назван
  assert.deepEqual(jsonCLI(dir, 'explore', '--property', property, '--scenario', 'send', '--depth', '1').result.findings, []);
  assert.deepEqual(jsonCLI(dir, 'explore', '--property', property, '--scenario', 'close', '--budget', '1').result.truncated, ['close']);
  assert.match(specscript(dir, 'explore', '--property', property, '--depth', '1').out, /Предел поиска: цепочки до 1 шаг/);
  // связанной записи в given нет — «не проверено», а не «выполняется»
  for (const [p, re] of [['Nope: true', /нет агрегата Nope/], ['Bill: self.hours', /не условие/], ['Bill: self.nope == 1', /нет поля «nope»/], ['Bill', /Агрегат: условие/]] as const) {
    const d = jsonCLI(dir, 'explore', '--property', p).diagnostics;
    assert.equal(d[0].code, 'cli.option');
    assert.match(d[0].message, re);
  }
  assert.deepEqual(jsonCLI(dir, 'explore', '--property', property, '--mutants').diagnostics.map((d: any) => d.code), ['cli.option']);

  // согласованные свойства — spec/properties.yaml: check проверяет файл, explore --properties — модель (его зовёт verify)
  const agreed = (text: string) => writeFileSync(join(dir, 'spec/properties.yaml'), text);
  const item = (id: string, p: string) => `- id: ${id}\n  title: Свойство ${id}\n  property: ${JSON.stringify(p)}\n`;
  const codes = (...args: string[]) => jsonCLI(dir, ...args).diagnostics.map((d: any) => d.code);
  assert.deepEqual(codes('explore', '--properties'), ['cli.option'], 'файла нет');
  agreed('# согласовано\n' + item('hours', 'Bill: self.hours > 0') + item('sent', property));
  assert.ok(jsonCLI(dir, 'check').ok, JSON.stringify(jsonCLI(dir, 'check').diagnostics));
  const own = jsonCLI(dir, 'explore', '--properties');
  assert.deepEqual([own.ok, own.result.properties.map((p: any) => p.checked > 0)], [false, [true, true]]);
  assert.deepEqual([...new Set(own.diagnostics.map((d: any) => d.code))].sort(), ['explore.finding', 'properties.given']);
  assert.match(own.diagnostics.find((d: any) => d.code === 'explore.finding').message, /^sent — Свойство sent\n/);
  assert.match(own.diagnostics.find((d: any) => d.code === 'properties.given').message, /^sent — .*odd/);
  agreed(item('hours', 'Bill: self.hours > 0'));
  assert.deepEqual([codes('explore', '--properties'), codes('explore', '--properties', '--property', property)], [[], ['cli.option']]);
  for (const [text, line, re] of [
    [item('a', 'Bill: self.hours > 0') + item('b', 'Bill: self.nope == 1'), 4, /b: .*нет поля «nope»/], [item('a', 'Nope: true'), 1, /нет агрегата Nope/],
    [item('a', 'Bill: true') + item('a', 'Work: true'), 4, /id a повторяется \(строка 1\)/], [item('a', 'Bill: true') + item('b', 'Bill:  true'), 4, /свойство «Bill: true» повторяется/],
    ['- { id: a, property: "Bill: true" }', 1, /нет title/], ['- { id: a, title: b, property: "Bill: true", why: c }', 1, /неизвестный ключ «why»/],
    ['a: 1', 1, /непустой список/], ['- { id: a', 1, /properties\.yaml:1/]] as const) {
    agreed(text);
    const d = jsonCLI(dir, 'check').diagnostics.find((x: any) => x.severity === 'error');
    assert.deepEqual([d?.code, d?.location?.line], ['properties.invalid', line], JSON.stringify(d));
    assert.match(d.message, re);
  }
});
test('explore --properties: исходные данные — у всех выбранных сценариев и один раз; нарушение на шаге — находка шага (ревью A–I, R1)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal() @sample(#{ id: "a-1", n: 0 }) @derived("twice", "self.n + self.n")
model A { id: string; @status status: S; n: int32; }
@aggregate @initial(S.Active) @terminal() @sample(#{ id: "b-1", aId: "a-1", m: 0 })
model B { id: string; @status status: S; m: int32; @ref(A, "a") aId: string; }
@commands(A) interface As {
  @by(Actor.Clerk) @from(S.Active) @branch(#{ set: #{ n: "1" } }) Touch(): void;
  @by(Actor.Clerk) @from(S.Active) @guard("self.n > 0", NotTouched) @branch(#{ set: #{ n: "0 - 5" } }) Drop(): void;
}
@error model NotTouched {}
@commands(B) interface Bs { @by(Actor.Clerk) @from(S.Active) @branch(#{ set: #{ m: "1" } }) TouchB(): void; }
@views(A) interface AViews { @by(Actor.Clerk) @filter("self.n < 100") AllA(): A[]; }
`, SCEN(` - { id: touch, section: s, title: Правка, given: {A: {id: a-1, status: Active, n: 0}}, when: {Touch: {}, by: Clerk}, then: {A: {n: 1}} }
 - { id: wrong, section: s, title: Чтение, given: {A: {id: a-1, status: Active, n: -1}}, read: {A: a-1, by: Clerk}, then: {A: {id: a-1, n: -1}} }
 - { id: query, section: s, title: Запрос, given: {A: {id: a-1, status: Active, n: -1}}, query: {AllA: {}, by: Clerk}, then: {ids: [a-1]} }
 - { id: other, section: s, title: Другой вид, given: {A: {id: a-1, status: Active, n: -1}, B: {id: b-1, status: Active, m: 0, aId: a-1}}, when: {TouchB: {}, by: Clerk}, then: {B: {m: 1}} }
 - id: flow-read
   section: s
   title: Цепочка без команд
   given: {A: {id: a-1, status: Active, n: -1}}
   steps:
    - { read: {A: a-1, by: Clerk}, then: {A: {id: a-1, n: -1}} }
    - { query: {AllA: {}, by: Clerk}, then: {ids: [a-1]} }
 - id: flow-late
   section: s
   title: Нарушено на шаге 2
   given: {A: {id: a-1, status: Active, n: 0}}
   steps:
    - { when: {Touch: {}, by: Clerk}, then: {A: {n: 1}} }
    - { when: {Drop: {}, by: Clerk}, then: {A: {n: -5}} }
    - { when: {Touch: {}, by: Clerk}, then: {A: {n: 1}} }
 - { id: lone, section: s, title: Связи нет, given: {B: {id: b-1, status: Active, m: 0, aId: a-1}}, when: {TouchB: {}, by: Clerk}, then: {B: {m: 1}} }
`));
  const agreed = (p: string) => writeFileSync(join(dir, 'spec/properties.yaml'), `- { id: p, title: П, property: "${p}" }\n`);
  agreed('A: self.twice >= 0');
  assert.ok(jsonCLI(dir, 'check').ok, JSON.stringify(jsonCLI(dir, 'check').diagnostics));
  const run = (...args: string[]) => jsonCLI(dir, 'explore', '--properties', ...args), givenOf = (d: any) => d.result.properties[0].given;
  const all = run();
  assert.deepEqual(givenOf(all), ['wrong', 'query', 'other', 'flow-read']);
  assert.equal(all.diagnostics.filter((d: any) => d.code === 'properties.given').length, 1);
  // verify: сценарии проходят, останавливает свойство — до генерации
  const verify = specscript(dir, 'verify');
  assert.ok(!verify.ok && /пройдено: 7\/7/.test(verify.out) && /✖ p — П: не выполняется уже в исходных данных: wrong, query, other, flow-read/.test(verify.out), verify.out);
  assert.doesNotMatch(verify.out, /== Генерация/);
  // нарушение появляется на шаге 2: находка с шагами, исходные данные верны
  const late = run('--scenario', 'flow-late');
  assert.deepEqual([givenOf(late), late.result.findings.length, late.result.findings[0].step, late.result.findings[0].sequence.map((m: any) => m.command)], [[], 1, 2, ['Touch', 'Drop']]);
  // выборка: чужие данные не влияют; --command — сценарии этой команды
  assert.deepEqual([givenOf(run('--scenario', 'touch')), givenOf(run('--scenario', 'wrong')), givenOf(run('--command', 'B.TouchB'))], [[], ['wrong'], ['other']]);
  // исследование — замечание, а не ошибка
  const probe = jsonCLI(dir, 'explore', '--property', 'A: self.twice >= 0', '--scenario', 'wrong');
  assert.deepEqual([probe.ok, givenOf(probe)], [true, ['wrong']]);
  // проверки исходных данных — отдельно от проверок после команд; связи нет — причина, а не подтверждение
  agreed('B: a.n >= 0');
  const lone = run('--scenario', 'lone').result.properties[0];
  assert.deepEqual([lone.checked, lone.given, lone.initial.checked, lone.initial.unverified, lone.initial.reasons.length], [0, [], 0, 1, 1]);
  const spec = join(dir, 'spec/main.scenarios.yaml');
  agreed('A: self.twice >= 0');
  writeFileSync(spec, readFileSync(spec, 'utf8').replaceAll('n: -1', 'n: 1'));
  assert.deepEqual(givenOf(run()), []);
});
test('explore --properties: свойство ни разу не проверено — ошибка; на выбранных сценариях — нет', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal() @sample(#{ id: "a-1" })
model A { id: string; @status status: S; n: int32; }
@aggregate @initial(S.Active) @terminal() @sample(#{ id: "b-1" })
model B { id: string; @status status: S; }
@commands(A) interface As { @by(Actor.Clerk) @from(S.Active) @branch(#{ set: #{ n: "1" } }) Touch(): void; }
`, SCEN(` - id: touch
   section: s
   title: Правка
   given: {A: {id: a-1, status: Active, n: 0}}
   when: {Touch: {}, by: Clerk}
   then: {A: {n: 1}}
`));
  writeFileSync(join(dir, 'spec/properties.yaml'), '- { id: b, title: О втором виде, property: "B: self.id != \'\'" }\n');
  assert.deepEqual(jsonCLI(dir, 'explore', '--properties').diagnostics.map((d: any) => d.code), ['properties.unchecked']);
  assert.ok(jsonCLI(dir, 'explore', '--properties', '--command', 'A.Touch').ok);
});

// копия ветклиники с Go: runtime — по абсолютному пути (каталог копии — вне репозитория)
function vetCopyGo(): string {
  const dir = vetCopy(), vet = join(TOOLS, '../../examples/vetclinic');
  for (const d of ['go', 'out']) cpSync(join(vet, d), join(dir, d), { recursive: true });
  const mod = join(dir, 'go/go.mod');
  writeFileSync(mod, readFileSync(mod, 'utf8').replace(/^replace specdev\/specscript(\/\w+|) => .*$/gm, (_, sub) => `replace specdev/specscript${sub} => ${join(TOOLS, 'runtime')}${sub}`));
  return dir;
}

test('explore (F03, M3): --go — ошибки Go вне входов сценариев (участник, цепочка) находятся в памяти и Postgres; повтор файла', { skip: !HAS_GO }, () => {
  const pg = !!process.env.SPEC_PG_URL, flag = pg ? '--postgres' : '--go', backends = pg ? ['memory', 'postgres'] : ['memory'];
  const dir = vetCopyGo(), cmds = join(dir, 'go/domain/invoice/zz_commands.go'), clean = readFileSync(cmds, 'utf8');
  const ok = jsonCLI(dir, 'explore', flag, '--command', 'Invoice.Pay');
  assert.ok(ok.ok, JSON.stringify(ok.result?.findings ?? ok.diagnostics).slice(0, 2000));
  assert.deepEqual(ok.result.backends, backends);
  assert.equal(ok.result.compared, ok.result.tried * backends.length);
  // Go без проверки на свежесть генерации — отказ, а не сверка с кодом прошлой модели
  const pay = (from: string, to: string) => {
    const at = clean.indexOf('func (s *InvoiceService) pay('), end = clean.indexOf('\nfunc ', at + 5), body = clean.slice(at, end);
    assert.equal(body.split(from).length, 2, from);
    writeFileSync(cmds, clean.slice(0, at) + body.replace(from, to) + clean.slice(end));
  };
  // (г) управляющий чужого филиала проходит: в сценариях такого участника нет
  pay('slices.Contains(clinic().ManagerIds, actor.ID)) {', 'slices.Contains(clinic().ManagerIds, actor.ID) || actor.Role == RoleManager) {');
  assert.deepEqual(jsonCLI(dir, 'explore', '--go', '--command', 'Invoice.Pay').diagnostics.map((d: any) => d.code), ['explore.snapshot']);
  forgeMark(dir);
  const g = jsonCLI(dir, 'explore', flag, '--command', 'Invoice.Pay', '--save', 'g.json');
  assert.deepEqual(g.result.findings.map((f: any) => [f.guarantee.kind, f.guarantee.id, f.backend]), backends.map(b => ['go', `${b}: error`, b]));
  const fg = g.result.findings[0];
  assert.deepEqual(fg.changed.map((c: any) => [c.dim, c.to]), [['as', 'explore-outsider']]);
  assert.deepEqual([fg.sequence[0].actor, fg.outcome, fg.go], ['Manager', ['отказ NotClinicStaff'], ['выполнена']]);
  assert.match(g.diagnostics[0].message, /Go ≠ модель \(память\), шаг 1: error: модель "NotClinicStaff" → Go null[\s\S]*участник: посторонний вместо/);
  const again = jsonCLI(dir, 'explore', '--replay', 'g.json', '--go');
  assert.deepEqual(again.result.findings.map((f: any) => f.guarantee.id), ['memory: error']);
  assert.deepEqual(jsonCLI(dir, 'explore', '--replay', 'g.json').diagnostics.map((d: any) => d.code), ['explore.replay'], 'находка Go — повтор с --go');
  // (в) оплата после возврата: только цепочкой — оплата, возврат, снова оплата
  pay('\tcase InvoiceStatusIssued, InvoiceStatusPartiallyPaid:\n', '\tcase InvoiceStatusIssued, InvoiceStatusPartiallyPaid, InvoiceStatusRefunded:\n');
  const src = readFileSync(cmds, 'utf8');
  writeFileSync(cmds, src.replace('\tcase InvoiceStatusCancelled, InvoiceStatusRefunded:\n', '\tcase InvoiceStatusCancelled:\n'));
  forgeMark(dir);
  const c = jsonCLI(dir, 'explore', flag, '--command', 'Invoice.Pay');
  assert.deepEqual(c.result.findings.map((f: any) => f.backend), backends);
  const fc = c.result.findings[0];
  assert.deepEqual([fc.guarantee.id, fc.step, fc.sequence.map((m: any) => m.command)], ['memory: error', 3, ['Pay', 'Refund', 'Pay']]);
  assert.equal(fc.outcome[2], 'отказ InvoiceClosed');
  assert.notEqual(fc.go[2], 'отказ InvoiceClosed');
});

test('explore (F03, M3): команды с impl/ — не сверяются, с причиной; расхождение — одно на поле, самое короткое', async () => {
  const { compareGo } = await import('./explore.ts');
  const ir = loadIR(join(TOOLS, '../lab/out/model.ir.json')) as any;
  const sc: any = { id: 'x', section: 's', title: 't', given: {}, when: { command: 'Remark', args: {}, actor: 'Clerk' }, then: {} };
  const found = { findings: [] as any[], seen: new Map(), skipped: [] as any[] };
  let asked = 0;
  const probe = { explore: (runs: any[]) => { asked += runs.length; return runs.map(() => []); } };
  compareGo(ir, [{ sc, raw: {}, sequence: [{ command: 'Remark', args: {}, actor: 'Clerk' }], changed: [], steps: [], draftAt: 0 }], probe, () => 0, [['memory', '']], found);
  assert.equal(asked, 0);
  assert.deepEqual(found.skipped.map((s: any) => s.scenario), ['x']);
  assert.match(found.skipped[0].reason, /^сверка с Go: последовательности с эффектом impl\/ не сверены: Case\.Remark/);
});

test('explore (F03, M4): шаг сценария с шагами — шаги до него как есть, мир после них; черновик с ними; повтор', () => {
  const dir = vetCopy(), tsp = join(dir, 'tsp/invoice.tsp');
  const clean = jsonCLI(dir, 'explore', '--scenario', 'inv/pay-flow');
  assert.ok(clean.ok, JSON.stringify(clean.result.findings));
  assert.equal(clean.result.scenarios, 3, 'три шага-команды; чтение — нет');
  // остаток покрыт — в учёт идёт весь счёт, а не остаток: видно только после частичной оплаты (шаги 2, 3)
  edit(tsp, '@let("accepted", "coversRest ? self.remaining : input.amount"', '@let("accepted", "coversRest ? self.total : input.amount"');
  const doc = jsonCLI(dir, 'explore', '--scenario', 'inv/pay-flow', '--save', 'flow.json');
  assert.equal(doc.result.findings.length, 1);
  const f = doc.result.findings[0];
  // минимально — два шага: часть картой, затем оплата, покрывающая остаток (ошибка видна только после частичной оплаты)
  assert.deepEqual([f.guarantee.id, f.step, f.sequence.length], ['Invoice.inv-no-overpay', 2, 2]);
  assert.ok([1, 2].includes(f.flowStep));
  assert.equal(f.sequence[0].args.amount, 100000);
  assert.ok(f.sequence[1].args.amount >= 130000 && f.sequence[1].args.amount <= 140000, JSON.stringify(f.sequence));
  assert.match(doc.diagnostics[0].message, new RegExp(`^inv/pay-flow, шаг ${f.flowStep}: инвариант`));
  assert.match(f.draft, /steps:\n\s+- (title: Часть картой\n\s+)?when:\n\s+Pay:\n\s+method: Card\n\s+amount: 100000\n/);
  const replay = jsonCLI(dir, 'explore', '--replay', 'flow.json');
  assert.deepEqual(replay.result.findings.map((x: any) => [x.guarantee.id, x.flowStep, x.sequence]), [['Invoice.inv-no-overpay', f.flowStep, f.sequence]]);
});

test('explore (F03, M4): цепочки разных команд по матрице — оплата, возврат, оплата; страховка, затем оплата', async () => {
  const { sequencesOf, runSequence } = await import('./explore.ts');
  const { loadScenarioSet, traceCommand } = await import('./check.ts');
  const { reportFor } = await import('./diagnostics.ts');
  const { resolveScenarioIds } = await import('./lib.ts');
  const cwd = process.cwd();
  process.chdir(join(TOOLS, '../../examples/vetclinic'));
  try {
    const ir = loadIR('out/model.ir.json') as any, files = loadScenarioSet(reportFor('check', true), [], ir);
    files.forEach(f => resolveScenarioIds(ir, f));
    const chains = (id: string) => {
      const sc: any = files.flatMap(f => f.scenarios).find(s => s.id === id);
      const tr = traceCommand(ir, sc, [sc.when.args]), st = tr.steps[0];
      const base = { outcome: [], status: st.states.Invoice[tr.initial!.id]!.status };
      return sequencesOf(ir, files, sc, base, tr.initial, st.states, { seed: 1, budget: 60, depth: 3 })
        .filter(x => new Set(x.sequence.map(m => m.command)).size > 1)
        .map(x => ({ path: x.sequence.map(m => m.command).join(' → '), outcome: runSequence(ir, sc, undefined, x.sequence).outcome }));
    };
    const full = chains('inv/pay-full');
    // после полной оплаты разрешён возврат; после возврата оплата запрещена — её отказ тоже исход
    const back = full.find(x => x.path === 'Pay → Refund → Pay');
    assert.deepEqual(back?.outcome, ['выполнена', 'выполнена', 'отказ InvoiceClosed'], JSON.stringify(full.map(x => x.path)));
    // шаг 3 сценария с шагами: в каждой последовательности сначала шаги 1 и 2 как в сценарии
    const flow: any = files.flatMap(f => f.flows ?? []).find(f => f.id === 'inv/pay-flow'), w3 = flow.steps[2].when;
    const prefix = flow.steps.slice(0, 2).map((x: any, i: number) => ({ command: x.when.command, args: x.when.args, actor: x.when.actor, as: x.when.as, at: x.when.at, step: i }));
    const sc3: any = { id: flow.id, section: flow.section, title: flow.title, given: flow.given, when: w3, then: flow.steps[2].then };
    const seqs = sequencesOf(ir, files, sc3, { outcome: [], status: 'x' }, { id: '00000000-0000-7000-8000-000000000001', status: 'PartiallyPaid', total: 230000, paid: 100000, remaining: 130000 }, {}, { seed: 1, budget: 60, depth: 1 }, prefix);
    assert.ok(seqs.length > 10);
    for (const x of seqs) assert.deepEqual(x.sequence.slice(0, 2).map(m => m.step), [0, 1]);
    const near = seqs.find(x => x.changed[0]?.key === 'amount' && x.changed[0].to === 130001)!;
    assert.deepEqual(runSequence(ir, sc3, undefined, near.sequence).outcome, ['выполнена', 'отказ Overpayment', 'выполнена']);
    const ins = chains('inv/insurance');
    assert.ok(ins.some(x => x.path === 'PayByInsurance → Pay' && x.outcome.join() === 'выполнена,выполнена'), JSON.stringify(ins));
  } finally { process.chdir(cwd); }
});

test('explore (F03, M4): сверка с Go — шаг другого вида до изменённого получает свою запись, а не запись цели', async () => {
  const { goStep } = await import('./explore.ts');
  const { loadScenarioSet } = await import('./check.ts');
  const { reportFor } = await import('./diagnostics.ts');
  const { resolveScenarioIds, givenIds } = await import('./lib.ts');
  const cwd = process.cwd();
  process.chdir(join(TOOLS, '../lab'));
  try {
    const ir = loadIR('out/model.ir.json') as any, files = loadScenarioSet(reportFor('check', true), [], ir);
    files.forEach(f => resolveScenarioIds(ir, f));
    const flow: any = files.flatMap(f => f.flows ?? []).find(f => f.id === 'l112/case-flow');
    const w = flow.steps[2].when, sc: any = { id: flow.id, given: flow.given, when: w, then: {} };
    const add = flow.steps[0].when, caseId = givenIds(ir, flow.given, 'Case')[0];
    // шаг 1 (AddTask, дело) до изменённого шага 3 (Finish, задача): запись — дело из given, не задача-цель
    const first = goStep(ir, sc, 'task-target', { command: add.command, args: add.args, actor: 'System', as: add.as, at: add.at, step: 0 }, undefined);
    assert.equal(first.on, caseId);
    const own = goStep(ir, sc, 'task-target', { command: w.command, args: w.args, actor: w.actor, as: w.as, at: w.at }, undefined);
    assert.equal(own.on, String(w.on));
  } finally { process.chdir(cwd); }
});

test('1.13.1: наблюдения (diff, parity) — then.unchanged с именем записи (case_1) разрешается, как у check', async () => {
  const { loadScenarioSet, simulate, observationKeys, brokenGuarantees } = await import('./check.ts');
  const { compareRuns } = await import('./plan-diff.ts');
  const { reportFor } = await import('./diagnostics.ts');
  const cwd = process.cwd();
  process.chdir(join(TOOLS, '../lab'));
  try {
    const ir = loadIR('out/model.ir.json') as any, files = loadScenarioSet(reportFor('check', true), [], ir);
    const now = simulate(ir, files), r = compareRuns(observationKeys(files), simulate(ir, files), now, brokenGuarantees(now));
    // было: «then.unchanged.Case.case_1: записи Case case_1 нет в данных перед действием» — сценарий не сравнивался
    assert.deepEqual(r.skipped, []);
    assert.deepEqual(r.changed, []);
    assert.ok(r.compared >= 197, String(r.compared));
  } finally { process.chdir(cwd); }
});

test('explore (F03, M5): --mutants — выжившие мутации модели: отличающий вход, черновик, повтор; эквивалентная не отличена', () => {
  const dir = vetCopy();
  const ids = ['cmp:Invoice.PayByInsurance.@guard.amount.AmountInvalid:0', 'true:Invoice.PayByInsurance.@guard.NotClinicStaff', 'true:Invoice.CancelInvoice.@guard.reason.ReasonEmpty', 'cmp:Invoice.Pay.@effect.paid:0'];
  // в примере эти пробелы закрыты сценариями (после 1.15.1, решение человека): в копии — снова открыты и известны (known)
  const inv = join(dir, 'spec/invoice.scenarios.yaml');
  writeFileSync(inv, readFileSync(inv, 'utf8').split(/\n(?= {2}- id: )/)
    .filter(b => !/^ {2}- id: inv\/(insurance-one-kopeck|insurance-other-clinic|cancel-reason-empty)\n/.test(b)).join('\n'));
  writeFileSync(join(dir, 'mutations.yaml'), readFileSync(join(TOOLS, '../../examples/vetclinic/mutations.yaml'), 'utf8')
    .replace('\nknown:\n', `\nknown:\n${ids.slice(0, 3).map(id => `  - ${id}\n`).join('')}`));
  const doc = jsonCLI(dir, 'explore', '--mutants', '--only', ids.join(','), '--save', 'mut.json');
  const st = Object.fromEntries(doc.result.mutants.map((m: any) => [m.id, m.status]));
  assert.deepEqual(st, { [ids[0]]: 'distinguished', [ids[1]]: 'distinguished', [ids[2]]: 'distinguished', [ids[3]]: 'not-distinguished' });
  const eq = doc.result.mutants.find((m: any) => m.id === ids[3]);
  assert.ok(eq.tried > 100 && /остатка/.test(eq.equivalent), JSON.stringify(eq));
  assert.ok(ids.slice(0, 3).every(id => doc.result.mutants.find((m: any) => m.id === id).known), 'пробелы из mutations.yaml (known)');
  const by = (id: string) => doc.result.findings.find((f: any) => f.guarantee.id === id);
  // граница 1 коп.: сумма покрытия — 1 (ближайшее к сценарию значение, где мутант отказывает)
  assert.deepEqual([by(ids[0]).guarantee.kind, by(ids[0]).sequence[0].args.amount, by(ids[0]).outcome, by(ids[0]).mutant], ['mutant', 1, ['выполнена'], ['отказ AmountInvalid']]);
  // правило «участник филиала» всегда выполнено: посторонний
  assert.deepEqual([by(ids[1]).sequence[0].as, by(ids[1]).outcome, by(ids[1]).mutant], ['explore-outsider', ['отказ NotClinicStaff'], ['выполнена']]);
  // пустая причина отмены
  assert.deepEqual([by(ids[2]).sequence[0].args.reason, by(ids[2]).outcome, by(ids[2]).mutant], ['', ['отказ ReasonEmpty'], ['выполнена']]);
  for (const id of ids.slice(0, 3)) {
    assert.match(by(id).draft, /^# черновик explore: мутант отличим: [\s\S]*\n# мутант: [\s\S]*\n- id: inv\/[a-z-]+~mutant-\d\n/, id);
    assert.equal(by(id).sequence.length, 1);
  }
  assert.ok(doc.diagnostics.some((d: any) => d.code === 'explore.finding' && /^inv\/insurance: мутант отличим/.test(d.message)));
  // черновики проверены прогоном: на модели проходят, на своей мутации падают; вместе их набор обнаруживает все три
  assert.deepEqual(ids.slice(0, 3).map(id => [by(id).verified, by(id).problem]), ids.slice(0, 3).map(() => [true, undefined]));
  assert.deepEqual([...new Set(doc.result.set.flatMap((x: any) => x.kills))].sort(), ids.slice(0, 3).sort());
  const drafts = join(dir, 'drafts');
  assert.ok(jsonCLI(dir, 'explore', '--mutants', '--only', ids.slice(0, 3).join(','), '--drafts', 'drafts').result.set.length > 0);
  for (const f of readdirSync(drafts)) cpSync(join(drafts, f), join(dir, 'spec', f));
  // штатный mutate подтверждает: с набором черновиков выживших среди них нет
  assert.deepEqual(jsonCLI(dir, 'mutate', '--only', ids.slice(0, 3).join(',')).result.mutations.filter((m: any) => m.status !== 'killed').map((m: any) => m.id), []);
  const replay = jsonCLI(dir, 'explore', '--replay', 'mut.json');
  assert.deepEqual(replay.result.findings.map((f: any) => [f.guarantee.id, f.mutant]), [[ids[0], ['отказ AmountInvalid']]]);
  const code = (...a: string[]) => jsonCLI(dir, 'explore', ...a).diagnostics.map((d: any) => d.code);
  assert.deepEqual(code('--only', ids[0]), ['cli.option']);
  assert.deepEqual(code('--mutants', '--go'), ['cli.option']);
  assert.deepEqual(code('--mutants', '--only', 'cmp:Nope.X:0'), ['cli.option']);
});

test('diff (F04, M1): две версии модели на соседних входах — граница без сценария, «не решено», только описание; детерминизм и флаги', () => {
  const dir = vetCopy(), tsp = join(dir, 'tsp/invoice.tsp');
  const git = (...args: string[]) => { const r = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]); assert.ok(r.ok, r.out); };
  git('init', '-q');
  assert.ok(specscript(dir, 'ir').ok);
  git('add', '-A'); git('add', '-f', 'out/model.ir.json'); git('commit', '-qm', 'база');
  const clean = readFileSync(tsp, 'utf8');
  // граница без сценария на ней: страховкой можно переплатить до 50 ₽ — сценарии различий не видят
  edit(tsp, 'self.paid + input.amount <= self.total", Overpayment', 'self.paid + input.amount <= self.total + 5000", Overpayment');
  const doc = jsonCLI(dir, 'diff', '--base', 'HEAD').result;
  assert.equal(doc.observations.changed.length, 0);
  assert.equal(doc.behavior.inputs, 'neighbours');
  assert.deepEqual(doc.behavior.commands.map((c: any) => c.command), ['Invoice.PayByInsurance']);
  const over = doc.behavior.differences.find((d: any) => d.base[d.step - 1] === 'отказ Overpayment' && d.current[d.step - 1] === 'нарушен Invoice.inv-no-overpay');
  assert.ok(over, JSON.stringify(doc.behavior.differences));
  // сокращено до ближайшего к сценарию: на 1 коп. больше остатка
  assert.deepEqual([over.command, over.sequence.length, over.sequence[0].args.amount], ['Invoice.PayByInsurance', 1, 230001]);
  assert.match(over.differ, /^шаг 1: база — отказ Overpayment, текущая — нарушен/);
  assert.ok(over.input.some((s: string) => /сумма покрытия: 2.300,01.₽ вместо 1.500.₽/.test(s)), JSON.stringify(over.input));
  // детерминизм: тот же seed — те же различия; другой seed — допустим
  assert.deepEqual(jsonCLI(dir, 'diff', '--base', 'HEAD').result.behavior, doc.behavior);
  const text = specscript(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios');
  assert.ok(text.ok && /Соседние входы: не искали \(--inputs scenarios\)/.test(text.out), text.out);
  assert.equal(jsonCLI(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios').result.behavior, undefined);
  for (const bad of [['--inputs', 'all'], ['--inputs', 'scenarios', '--seed', '2'], ['--budget', 'x'], ['--depth', '2'], ['--seed']])
    assert.deepEqual(jsonCLI(dir, 'diff', '--base', 'HEAD', ...bad).diagnostics.map((d: any) => d.code), ['cli.option'], bad.join(' '));
  // только описание — соседние входы не ищутся: план не изменился
  writeFileSync(tsp, clean.replace('переплата не больше 100 ₽ — излишек отдают сдачей', 'переплата до 100 ₽ — сдача'));
  const label = jsonCLI(dir, 'diff', '--base', 'HEAD').result;
  assert.deepEqual([label.changes.map((c: any) => c.category), label.behavior.commands, label.behavior.differences], [['description'], [], []]);
  // «не решено» в текущей версии на входе без сценария: частичная оплата наличными
  writeFileSync(tsp, clean.replace('@branch(#{ to: InvoiceStatus.PartiallyPaid })\n  Pay(', `@branch(#{ when: "input.method == 'Card'", to: InvoiceStatus.PartiallyPaid })\n  Pay(`));
  const und = jsonCLI(dir, 'diff', '--base', 'HEAD', '--budget', '20').result;
  assert.equal(und.observations.changed.length, 0);
  const cash = und.behavior.differences.find((d: any) => d.current[d.step - 1] === 'не решено');
  assert.ok(cash && cash.base[cash.step - 1] === 'выполнена' && cash.sequence[cash.step - 1].args.method === 'Cash', JSON.stringify(und.behavior.differences));
  // исходы шагов до различия совпадают (номер шага — где разошлись, и в цепочке)
  for (const d of und.behavior.differences) assert.deepEqual(d.base.slice(0, d.step - 1), d.current.slice(0, d.step - 1), JSON.stringify(d));
});

test('diff (F04, M2): изменения словами модели по командам — граница в рублях, ветка, эффект, роль; две правки — без утверждения, какая дала различие; только подпись', () => {
  const dir = vetCopy(), tsp = join(dir, 'tsp/invoice.tsp');
  const git = (...args: string[]) => { const r = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]); assert.ok(r.ok, r.out); };
  git('init', '-q');
  assert.ok(specscript(dir, 'ir').ok);
  git('add', '-A'); git('add', '-f', 'out/model.ir.json'); git('commit', '-qm', 'база');
  const clean = readFileSync(tsp, 'utf8');
  const run = (...edits: [string, string][]) => {
    let s = clean;
    for (const [a, b] of edits) { assert.equal(s.split(a).length, 2, a); s = s.replace(a, b); }
    writeFileSync(tsp, s);
    return jsonCLI(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios').result.described;
  };
  const pay = (d: any) => d.commands.find((c: any) => c.command === 'Invoice.Pay');
  const limit: [string, string] = ['<= self.total + 10000"', '<= self.total + 10001"'];
  // граница: правило с подписью, было → стало словами, сумма — в рублях; единственное изменение команды
  const a = pay(run(limit));
  assert.equal(a.words.length, 1);
  assert.deepEqual([a.words[0].part, a.words[0].money.replace(/\s/g, ' '), a.single, a.descriptionOnly], ['правило withinChange', '100 ₽ → 100,01 ₽', true, false]);
  assert.match(a.words[0].before[0], /^переплата не больше 100 ₽ — излишек отдают сдачей: .*\+ 10000$/);
  assert.match(a.words[0].after[0], /\+ 10001$/);
  assert.deepEqual(a.scenarios.map((s: any) => [s.scenario, s.text]), [['inv/overpay-limit', 'отказ Overpayment → успех'], ['inv/overpay-limit-card', 'отказ Overpayment → успех']]);
  assert.ok(a.plan.includes('aggregates.Invoice.commands.Pay.guards.3.expr'), JSON.stringify(a.plan));
  // ветка: «иначе» → условие; таблицы статусов (производные) — не отдельными изменениями
  const branch = run(['@branch(#{ to: InvoiceStatus.PartiallyPaid })\n  Pay(', `@branch(#{ when: "input.method == 'Card'", to: InvoiceStatus.PartiallyPaid })\n  Pay(`]);
  const b = pay(branch);
  assert.deepEqual(b.words.map((w: any) => w.part), ['Варианты']);
  assert.ok(/^иначе →/.test(b.words[0].before[0]) && /^если способ = «карта» →/.test(b.words[0].after[0]), JSON.stringify(b.words));
  assert.deepEqual(branch.other, []);
  // эффект: в платеж — сумма параметра вместо принятой
  const e = pay(run(["'amount': accepted, 'paidAt': now", "'amount': input.amount, 'paidAt': now"]));
  assert.ok(e.words.some((w: any) => w.part === 'Варианты' && w.after.some((s: string) => /amount: сумма, коп\./.test(s))), JSON.stringify(e.words));
  // роль: только управляющий
  const role = pay(run(['@by(Actor.Receptionist, Actor.Manager)\n  @from(InvoiceStatus.Issued, InvoiceStatus.PartiallyPaid)\n  @forbidden(InvoiceStatus.Paid, AlreadyPaid)\n  @guard("clinicDesk", NotClinicStaff)\n  @guard("input.method',
    '@by(Actor.Manager)\n  @from(InvoiceStatus.Issued, InvoiceStatus.PartiallyPaid)\n  @forbidden(InvoiceStatus.Paid, AlreadyPaid)\n  @guard("clinicDesk", NotClinicStaff)\n  @guard("input.method']));
  assert.ok(role.words.some((w: any) => w.part === 'Кто' && w.before.length === 1 && w.after.length === 1), JSON.stringify(role.words));
  // две правки одной команды: различия — у команды, без утверждения, какая их дала
  writeFileSync(tsp, clean.replace(limit[0], limit[1]).replace('@by(Actor.Receptionist, Actor.Manager)\n  @from(InvoiceStatus.Issued, InvoiceStatus.PartiallyPaid)\n  @forbidden(InvoiceStatus.Paid, AlreadyPaid)\n  @guard("clinicDesk"',
    '@by(Actor.Manager)\n  @from(InvoiceStatus.Issued, InvoiceStatus.PartiallyPaid)\n  @forbidden(InvoiceStatus.Paid, AlreadyPaid)\n  @guard("clinicDesk"'));
  const two = specscript(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios');
  assert.ok(two.ok && /Изменений у этой команды 2: какое из них дало различие, сравнение не говорит/.test(two.out), two.out);
  const both = pay(jsonCLI(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios').result.described);
  assert.ok(!both.single && both.scenarios.length > 2, JSON.stringify(both));
  // только подпись: поведение не меняется
  const label = pay(run(['переплата не больше 100 ₽ — излишек отдают сдачей', 'переплата до 100 ₽ — сдача']));
  assert.deepEqual([label.descriptionOnly, label.plan, label.scenarios], [true, [], []]);
});

test('diff (F04, M3): ограничения анализа — «не определено» по группам (стало, перестало, в обеих), следствия шага, код агента (impl/); skipped — как в 1.14', () => {
  const dir = vetCopy(), tsp = join(dir, 'tsp/invoice.tsp');
  const git = (...args: string[]) => { const r = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]); assert.ok(r.ok, r.out); };
  git('init', '-q');
  assert.ok(specscript(dir, 'ir').ok);
  git('add', '-A'); git('add', '-f', 'out/model.ir.json'); git('commit', '-qm', 'база');
  const clean = readFileSync(tsp, 'utf8');
  const cash = clean.replace('@branch(#{ to: InvoiceStatus.PartiallyPaid })\n  Pay(', `@branch(#{ when: "input.method == 'Cash'", to: InvoiceStatus.PartiallyPaid })\n  Pay(`);
  const diff = () => jsonCLI(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios').result;
  const ids = (xs: any[]) => xs.map((x: any) => x.step ? `${x.scenario}#${x.step}` : x.scenario);
  writeFileSync(tsp, cash);
  const appeared = diff();
  assert.deepEqual(ids(appeared.limits.undecided.appeared), ['inv/pay-part', 'inv/pay-min', 'inv/pay-flow#1']);
  assert.deepEqual(appeared.limits.notCompared.map((x: any) => [x.step, x.after]), [[2, 1], [3, 1], [4, 1]]);
  // D9 (вариант 2): «не определено» остаётся и в skipped, как в 1.14
  assert.equal(appeared.observations.skipped.length, 6);
  assert.equal(appeared.limits.sample, undefined);
  const text = specscript(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios').out;
  assert.ok(/стало в текущей версии: inv\/pay-part, inv\/pay-min, inv\/pay-flow \(шаг 1\)/.test(text) && /следствие шага 1/.test(text) && /Соседние входы не искали \(--inputs scenarios\)/.test(text), text);
  // база — с неопределённым, текущая — без: перестало; та же неопределённость и правка подписи — в обеих
  assert.ok(specscript(dir, 'ir').ok);
  git('add', '-A'); git('add', '-f', 'out/model.ir.json'); git('commit', '-qm', 'наличные');
  writeFileSync(tsp, clean);
  assert.deepEqual(ids(diff().limits.undecided.disappeared), ['inv/pay-part', 'inv/pay-min', 'inv/pay-flow#1']);
  writeFileSync(tsp, cash.replace('переплата не больше 100 ₽ — излишек отдают сдачей', 'переплата до 100 ₽ — сдача'));
  const both = diff().limits.undecided;
  assert.deepEqual([ids(both.both), both.appeared, both.disappeared], [['inv/pay-part', 'inv/pay-min', 'inv/pay-flow#1'], [], []]);
  // код агента: изменён вызов правила с ответом из impl/ — сравнение условное, изменение не проверено
  writeFileSync(tsp, cash.replace('insuranceCovers(self, input.policyNumber, input.amount)', 'insuranceCovers(self, input.policyNumber, input.amount + 1)'));
  const impl = diff().limits.impl.find((x: any) => x.command === 'Invoice.PayByInsurance');
  assert.deepEqual([impl.rules, impl.changedCalls], [['insuranceCovers'], ['aggregates.Invoice.commands.PayByInsurance.guards.5.expr']]);
  assert.match(specscript(dir, 'diff', '--base', 'HEAD', '--inputs', 'scenarios').out, /изменён вызов insuranceCovers .*изменение не проверено/);
});

test('diff (F04, M4): --page — автономная страница: версии, по командам «что изменилось» и «как изменилось», «Почему так» автора отдельно, только описания, ограничения; экранирование', () => {
  const dir = vetCopy(), tsp = join(dir, 'tsp/invoice.tsp');
  const git = (...args: string[]) => { const r = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]); assert.ok(r.ok, r.out); };
  git('init', '-q');
  assert.ok(specscript(dir, 'ir').ok);
  git('add', '-A'); git('add', '-f', 'out/model.ir.json'); git('commit', '-qm', 'база');
  const clean = readFileSync(tsp, 'utf8');
  const page = (s: string, ...flags: string[]) => {
    writeFileSync(tsp, s);
    const r = specscript(dir, 'diff', '--base', 'HEAD', '--page', 'diff.html', ...flags);
    assert.ok(r.ok && /Страница: diff\.html/.test(r.out), r.out);
    const html = readFileSync(join(dir, 'diff.html'), 'utf8');
    // автономная: один файл, без внешних ресурсов и скриптов
    assert.ok(html.startsWith('<!DOCTYPE html>') && !/<script|<link|src=|https?:\/\//.test(html), 'внешние ресурсы');
    assert.match(html, /prefers-color-scheme:dark/);
    return html;
  };
  // допуск переплаты 100 → 1000 ₽: шаг 2 сценария с шагами (у него «Почему так») — успех вместо отказа
  const limit = page(clean.replace('<= self.total + 10000"', '<= self.total + 100000"'), '--inputs', 'scenarios');
  assert.match(limit, /<th>база<\/th><td><code>HEAD<\/code><\/td><td><code>[0-9a-f]{10}<\/code>/);
  assert.match(limit, /незакоммиченные изменения/);
  assert.match(limit, /<h2>Принять оплату <span class="muted">Invoice\.Pay<\/span><\/h2>/);
  assert.match(limit, /в рублях: 100.₽ → 1.000.₽/);
  assert.match(limit, /aggregates\.Invoice\.rules\.withinChange\.expr/);
  assert.match(limit, /Сценарий inv\/pay-flow \(шаг 2\) — Оплата по частям[^<]*: <b>отказ Overpayment → успех<\/b><\/p><div class="why"><b>Почему так \(автор сценария\):<\/b> Регистратура принимает оплату частями/);
  assert.match(limit, /Изменение в тексте модели у этой команды одно/);
  assert.match(limit, /Соседние входы не искали \(--inputs scenarios\)/);
  // только подпись (с разметкой в тексте — экранируется)
  const label = page(clean.replace('переплата не больше 100 ₽ — излишек отдают сдачей', 'переплата <b>до</b> 100 ₽ & сдача'), '--inputs', 'scenarios');
  assert.ok(/Только подписи и описания/.test(label) && !/class="card" id="cmd-/.test(label), 'только описания — без карточки поведения');
  assert.ok(label.includes('переплата &lt;b&gt;до&lt;/b&gt; 100 ₽ &amp; сдача') && !label.includes('<b>до</b>'), 'экранирование');
  // код агента и «не определено»: в ограничениях
  const impl = page(clean.replace('insuranceCovers(self, input.policyNumber, input.amount)', 'insuranceCovers(self, input.policyNumber, input.amount + 1)'), '--inputs', 'scenarios');
  assert.match(impl, /ответ правила insuranceCovers задаёт код агента \(impl\/\)[^<]*изменён вызов — изменение не проверено/);
  const und = page(clean.replace('@branch(#{ to: InvoiceStatus.PartiallyPaid })\n  Pay(', `@branch(#{ when: "input.method == 'Cash'", to: InvoiceStatus.PartiallyPaid })\n  Pay(`), '--budget', '10');
  assert.match(und, /«Не определено» стало в текущей версии: inv\/pay-part/);
  assert.match(und, /Не сравнено inv\/pay-flow \(шаг 2\)[^<]*: следствие шага 1/);
  assert.match(und, /Соседний вход от [\s\S]*<span class="now">не решено<\/span>/);
  assert.match(und, /Соседние входы — выборка: seed 1, до 10 на сценарий/);
  assert.deepEqual(jsonCLI(dir, 'diff', '--base', 'HEAD', '--page', '--json').diagnostics.map((d: any) => d.code), ['cli.option']);
});

test('diff (F04, M5): сценарий с шагами — различие шага и соседние входы шага с номером (inv/pay-flow при изменённой границе)', () => {
  const dir = vetCopy(), tsp = join(dir, 'tsp/invoice.tsp'), spec = join(dir, 'spec/invoice.scenarios.yaml');
  const git = (...args: string[]) => { const r = sh(dir, 'git', ['-c', 'user.name=Test', '-c', 'user.email=test@invalid', ...args]); assert.ok(r.ok, r.out); };
  // у Pay остаётся только сценарий с шагами: соседние входы — от его шагов
  const blocks = readFileSync(spec, 'utf8').split(/^(?= {2}- id: )/m);
  writeFileSync(spec, blocks.filter(b => !(b.startsWith('  - id: ') && /^\s+Pay:/m.test(b) && !/steps:/.test(b))).join(''));
  git('init', '-q');
  assert.ok(specscript(dir, 'ir').ok);
  git('add', '-A'); git('add', '-f', 'out/model.ir.json'); git('commit', '-qm', 'база');
  edit(tsp, '<= self.total + 10000"', '<= self.total + 100000"');
  const r = jsonCLI(dir, 'diff', '--base', 'HEAD', '--budget', '20', '--page', 'diff.html').result;
  // шаг 2 (больше остатка — отказ) теперь успех; шаги после — с причиной
  assert.deepEqual(r.observations.changed.map((c: any) => [c.scenario, c.step]), [['inv/pay-flow', 2]]);
  const pay = r.described.commands.find((c: any) => c.command === 'Invoice.Pay');
  assert.deepEqual(pay.scenarios.map((s: any) => [s.scenario, s.step, s.text]), [['inv/pay-flow', 2, 'отказ Overpayment → успех']]);
  const d = r.behavior.differences.find((x: any) => x.scenario === 'inv/pay-flow');
  assert.ok(d && d.flowStep >= 1 && d.base[d.step - 1] === 'отказ Overpayment' && d.current[d.step - 1] === 'выполнена', JSON.stringify(r.behavior.differences));
  // шаги до изменённого — как в сценарии (в последовательности)
  assert.equal(d.sequence.length, d.flowStep);
  const html = readFileSync(join(dir, 'diff.html'), 'utf8');
  assert.match(html, /Сценарий inv\/pay-flow \(шаг 2\)/);
  assert.match(html, new RegExp(`Соседний вход от inv/pay-flow \\(шаг ${d.flowStep}\\)`));
});

test('1.15.1: analyze — пустая клетка в частично разобранной команде: замечание с допущением о неизвестных условиях', () => {
  const dir = vetCopy(), tsp = join(dir, 'tsp/invoice.tsp');
  const noBranch = () => jsonCLI(dir, 'analyze').diagnostics.filter((d: any) => d.code === 'analysis.no-branch');
  assert.deepEqual(noBranch(), []);
  // частичная оплата — только картой: наличными при неполной сумме нет ветки; clinicDesk (списки филиала) analyze не
  // вычисляет — раньше замечания не было вовсе
  edit(tsp, '@branch(#{ to: InvoiceStatus.PartiallyPaid })\n  Pay(', `@branch(#{ when: "input.method == 'Card'", to: InvoiceStatus.PartiallyPaid })\n  Pay(`);
  const [d, ...rest] = noBranch();
  assert.equal(rest.length, 0);
  assert.equal(d.command, 'Invoice.Pay');
  assert.equal(d.evidence.example['input.method'], 'Cash');
  assert.deepEqual(d.evidence.assumed, [{ expr: 'actor.id in clinic.receptionistIds || actor.id in clinic.managerIds', value: true }]);
  assert.match(d.message, /, если actor\.id in clinic\.receptionistIds \|\| actor\.id in clinic\.managerIds выполнено$/);
});

// ---------- строгие формы сценариев (план 1.17, S1; до 1.17 — adopt, F05) ----------
// проект «моменты без часов» (no-now ревью 1.9.0, R53): часы модель не читает — с 1.17 форма момента обязательна и здесь
const F05_MOMENT_MODEL = COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "d-1" })
model Deputy { id: string; @status status: S; }
@commands(Deputy)
interface Deputies { @by(Actor.Clerk) @from(S.Active) @keepStatus Touch(): void; }
@views(Deputy)
interface DeputyViews { @by(Actor.Clerk) @orderBy("id") All(): Deputy[]; }`;
const F05_SC = (id: string, act: string, then: string, given = 'given: {Deputy: {id: d-1, status: Active}}') => ` - id: ${id}
   section: s
   title: ${id}
   ${given}
   ${act}
   then: ${then}
`;
const F05_MOMENT_SCEN = SCEN([
  F05_SC('read-date', 'read: {Deputy: d-1, by: Clerk, at: "2026-03-05"}', '{Deputy: {id: d-1}}'),
  '   # комментарий автора сохраняется переходом\n',
  F05_SC('when-local', 'when: {Touch: {}, by: Clerk, at: "2026-03-05T10:00:00"}', '{Deputy: {id: d-1}}'),
  F05_SC('query-date', 'query: {All: {}, by: Clerk, at: "2026-03-05"}', '{ids: [d-1]}'),
  F05_SC('plain', 'when: {Touch: {}, by: Clerk, at: "2026-03-05T09:00:00+03:00"}', '{Deputy: {id: d-1}}'),
].join('') + ` - section: s
   given: {Deputy: {id: d-1, status: Active}}
   read: {Deputy: d-1, by: Clerk, at: {$: at}}
   then: {Deputy: {id: d-1}}
   examples:
     - {id: ex-date, title: Дата, at: "2026-03-06"}
     - {id: ex-moment, title: Момент, at: "2026-03-06T09:00:00Z"}
 - id: steps-date
   section: s
   title: steps-date
   given: {Deputy: {id: d-1, status: Active}}
   steps:
     - when: {Touch: {}, by: Clerk, at: "2026-03-07"}
       then: {Deputy: {id: d-1}}
     - read: {Deputy: d-1, by: Clerk}
       then: {Deputy: {id: d-1}}
`);
const setProfile = (dir: string, f: (p: string) => string) => writeFileSync(join(dir, 'profile.yaml'), f(readFileSync(join(dir, 'profile.yaml'), 'utf8')));

test('строгие формы (1.17, S1): момент не RFC 3339 — ошибка scenario.moment у любой операции; check, gen, render и fmt отказывают; adopt и api.scenarioInputs — ошибка профиля', () => {
  const dir = project(F05_MOMENT_MODEL, F05_MOMENT_SCEN);
  const c = jsonCLI(dir, 'check');
  assert.equal(c.ok, false);
  const e = c.diagnostics.filter((d: any) => d.severity === 'error');
  assert.deepEqual(e.map((d: any) => [d.code, d.scenario, d.field]), [['scenario.moment', 'read-date', 'read.at']]);
  assert.match(e[0].message, /«2026-03-05» — дата без времени и пояса.*; так же ещё 4 в этом файле \(перевести все: specscript migrate strict\)$/);
  assert.equal(e[0].location.file, 'spec/main.scenarios.yaml');
  assert.ok(!specscript(dir, 'gen').ok);
  assert.ok(!specscript(dir, 'render').ok);
  assert.equal(jsonCLI(dir, 'fmt', 'spec/main.scenarios.yaml').ok, false);
  // нестроковое значение — та же ошибка формы
  const num = jsonCLI(project(F05_MOMENT_MODEL, SCEN(F05_SC('num', 'read: {Deputy: d-1, by: Clerk, at: 20260305}', '{Deputy: {id: d-1}}'))), 'check');
  assert.deepEqual(num.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => [d.field, /нужна строка/.test(d.message)]), [['read.at', true]]);
  // форма верна во всех — ошибок нет
  const ok = project(F05_MOMENT_MODEL, SCEN(F05_SC('plain', 'when: {Touch: {}, by: Clerk, at: "2026-03-05T09:00:00+03:00"}', '{Deputy: {id: d-1}}')));
  const okc = jsonCLI(ok, 'check');
  assert.ok(okc.ok && !okc.diagnostics.some((d: any) => /moment/.test(d.code)), JSON.stringify(okc.diagnostics));
  // прежние переключатели строгости — ошибка профиля с объяснением и командой перехода
  for (const [f, re] of [[(p: string) => p + 'adopt: [moment-strict]\n', /adopt больше не нужен.*specscript migrate strict/],
    [(p: string) => p.replace(/api:\s*\{/, 'api: { scenarioInputs: strict,'), /api\.scenarioInputs больше не нужен/]] as const) {
    const d = project(F05_MOMENT_MODEL, SCEN(F05_SC('plain', 'when: {Touch: {}, by: Clerk, at: "2026-03-05T09:00:00+03:00"}', '{Deputy: {id: d-1}}')));
    setProfile(d, f);
    const r = jsonCLI(d, 'check');
    assert.deepEqual(r.diagnostics.filter((x: any) => x.severity === 'error').map((x: any) => x.code), ['profile.invalid']);
    assert.match(r.diagnostics[0].message, re);
  }
});

test('migrate strict (1.17, S1): моменты — отчёт без записи, проверка перехода, --write меняет только моменты (пояс проекта), повтор — нечего делать', () => {
  const dir = project(F05_MOMENT_MODEL, F05_MOMENT_SCEN);
  setProfile(dir, p => p.replace('project: { name: t,', 'project: { name: t, timezone: Europe/Moscow,'));
  const spec = join(dir, 'spec/main.scenarios.yaml'), was = readFileSync(spec, 'utf8'), prof = readFileSync(join(dir, 'profile.yaml'), 'utf8');
  const r = jsonCLI(dir, 'migrate', 'strict');
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.deepEqual(r.result.changes.map((c: any) => [c.scenario, c.field, c.before, c.after]), [
    ['read-date', 'read.at', '2026-03-05', '2026-03-05T00:00:00+03:00'],
    ['when-local', 'when.at', '2026-03-05T10:00:00', '2026-03-05T10:00:00+03:00'],
    ['query-date', 'query.at', '2026-03-05', '2026-03-05T00:00:00+03:00'],
    ['ex-date', 'read.at', '2026-03-06', '2026-03-06T00:00:00+03:00'],
    ['steps-date', 'steps.0.when.at', '2026-03-07', '2026-03-07T00:00:00+03:00']]);
  assert.deepEqual([r.result.retired, r.result.questions, r.result.written, r.result.transition.ok, r.result.transition.passed, r.result.transition.total], [[], 0, false, true, 7, 7]);
  assert.equal(readFileSync(spec, 'utf8'), was, 'без --write файлы не меняются');
  assert.match(specscript(dir, 'migrate', 'strict').out, /read-date: read\.at — 2026-03-05 → 2026-03-05T00:00:00\+03:00[\s\S]*пройдена: сценариев 7\/7[\s\S]*npx specscript migrate strict --write/);
  // --write: только значения моментов (кавычки, комментарий и остальное — как было); профиль не меняется
  const w = jsonCLI(dir, 'migrate', 'strict', '--write');
  assert.ok(w.ok && w.result.written, JSON.stringify(w));
  const now = readFileSync(spec, 'utf8');
  assert.equal(now, was.replace('"2026-03-05"}', '"2026-03-05T00:00:00+03:00"}').replace('"2026-03-05T10:00:00"', '"2026-03-05T10:00:00+03:00"')
    .replace('"2026-03-05"}', '"2026-03-05T00:00:00+03:00"}').replace('"2026-03-06"}', '"2026-03-06T00:00:00+03:00"}').replace('"2026-03-07"}', '"2026-03-07T00:00:00+03:00"}'));
  assert.match(now, /# комментарий автора сохраняется переходом/);
  assert.equal(readFileSync(join(dir, 'profile.yaml'), 'utf8'), prof);
  const c = jsonCLI(dir, 'check');
  assert.ok(c.ok && !c.diagnostics.some((d: any) => /moment/.test(d.code)), JSON.stringify(c.diagnostics));
  // повтор — менять нечего
  const again = jsonCLI(dir, 'migrate', 'strict');
  assert.deepEqual([again.result.changes, again.result.transition.ok], [[], true]);
  assert.match(specscript(dir, 'migrate', 'strict', '--write').out, /старой формы нет/);
  // старая форма вернулась — переход её исправляет
  writeFileSync(spec, now.replace('"2026-03-05T10:00:00+03:00"', '"2026-03-05 11:30"'));
  assert.equal(jsonCLI(dir, 'check').ok, false);
  const fix = jsonCLI(dir, 'migrate', 'strict', '--write');
  assert.deepEqual(fix.result.changes.map((x: any) => x.after), ['2026-03-05T11:30+03:00']);
  assert.ok(jsonCLI(dir, 'check').ok);
  // неверная дата — вопрос, --write ничего не пишет; неизвестная опция — cli.option
  writeFileSync(spec, readFileSync(spec, 'utf8').replace('"2026-03-05T11:30+03:00"', '"2026-02-30"'));
  const q = jsonCLI(dir, 'migrate', 'strict', '--write');
  assert.deepEqual([q.result.written, q.result.questions, q.diagnostics.find((d: any) => d.code === 'migrate.question')?.scenario], [false, 1, 'when-local']);
  assert.deepEqual(jsonCLI(dir, 'migrate', 'strict', '--nope').diagnostics.map((d: any) => d.code), ['cli.option']);
});

test('migrate strict (1.17, S1): вход HTTP — явные нулевые значения пропущенных полей; прямой вызов и HTTP согласны; ссылка — вопрос, InvalidInput — без правки', () => {
  const model = `
enum Actor { Clerk, Vet, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "r-1" })
model Reason { id: string; @status status: S; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "c-1", reasonId: "r-1" })
model Case { id: string; @status status: S; reasonId: string; }
@commands(Case)
interface Cases {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("reasonId", "input.tag")
  Mix(n: int64, tag: string, ids: string[], flag: boolean, meta: Record<unknown>): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("reasonId", "input.reasonId")
  Cancel(@ref(Reason, "reason") reasonId: string): void;
  @by(Actor.Vet) @from(S.Active) @keepStatus Look(): void;
}`;
  const G = 'given: {Case: {id: c-1, status: Active}}';
  const IMPL = 'package impl\n\nimport "specdev/t/domain"\n\nfunc Effects() domain.Effects { return domain.Effects{Case: mix{}} }\n\ntype mix struct{}\n\nfunc (mix) Mix(x *domain.Case, in domain.MixInput) error { return nil }\n';
  const scen = SCEN([
    F05_SC('list', 'when: {Mix: {n: 0, tag: ""}, by: Clerk}', '{Case: {id: c-1}}', G),
    F05_SC('number', 'when: {Mix: {tag: "", ids: []}, by: Clerk}', '{Case: {id: c-1}}', G),
    F05_SC('nilnumber', 'when: {Mix: {n: null, tag: "", ids: []}, by: Clerk}', '{Case: {id: c-1}}', G),
    F05_SC('empty', 'when: {Mix: {}, by: Clerk}', '{Case: {id: c-1, reasonId: ""}}', G),
    F05_SC('block', `when:
     Mix:
       n: 1   # число попыток
     by: Clerk`, '{Case: {id: c-1}}', G),
    F05_SC('link', 'when: {Cancel: {}, by: Clerk}', '{error: InvalidInput}', G),
  ].join(''));
  const dir = project(model, scen);
  writeFileSync(join(dir, 'go/impl/effects.go'), IMPL);
  const spec = join(dir, 'spec/main.scenarios.yaml'), was = readFileSync(spec, 'utf8');
  const before = jsonCLI(dir, 'check');
  assert.deepEqual([...new Set(before.diagnostics.filter((d: any) => d.severity === 'error').map((d: any) => d.code))], ['scenario.http-input']);
  const r = jsonCLI(dir, 'migrate', 'strict');
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.deepEqual(r.result.changes.map((c: any) => [c.scenario, c.field, c.before, c.after]), [
    ['list', 'when.Mix.ids', '—', '[]'], ['number', 'when.Mix.n', '—', '0'], ['nilnumber', 'when.Mix.n', 'null', '0'],
    ['empty', 'when.Mix.n', '—', '0'], ['empty', 'when.Mix.tag', '—', '""'], ['empty', 'when.Mix.ids', '—', '[]'],
    ['block', 'when.Mix.tag', '—', '""'], ['block', 'when.Mix.ids', '—', '[]']]);
  assert.ok(r.result.transition.ok);
  const w = jsonCLI(dir, 'migrate', 'strict', '--write');
  assert.ok(w.ok && w.result.written, JSON.stringify(w.diagnostics));
  assert.equal(readFileSync(spec, 'utf8'), was.replace('{Mix: {n: 0, tag: ""}', '{Mix: {n: 0, tag: "", ids: []}').replace('{Mix: {tag: "", ids: []}', '{Mix: {tag: "", ids: [], n: 0}')
    .replace('{Mix: {n: null,', '{Mix: {n: 0,').replace('{Mix: {}', '{Mix: {n: 0, tag: "", ids: []}').replace('n: 1   # число попыток', 'n: 1   # число попыток\n       tag: ""\n       ids: []'));
  const c = jsonCLI(dir, 'check');
  assert.ok(c.ok && !c.diagnostics.some((d: any) => /http-input/.test(d.code)), JSON.stringify(c.diagnostics));
  // после перехода — прямой вызов и HTTP дают одно (400 у link — и там, и там)
  assert.ok(specscript(dir, 'gen').ok);
  goTest(dir);
  const via = process.env.SPEC_VIA;
  process.env.SPEC_VIA = 'http';
  try { goTest(dir); } finally { if (via === undefined) delete process.env.SPEC_VIA; else process.env.SPEC_VIA = via; }
  // ссылка: нулевого значения нет — вопрос, ничего не пишется
  const ref = project(model, SCEN(F05_SC('forbidden', 'when: {Cancel: {}, by: Vet}', '{error: ActorNotAllowed}', G)));
  const q = jsonCLI(ref, 'migrate', 'strict', '--write');
  assert.deepEqual([q.ok, q.result.written, q.result.questions], [false, false, 1]);
  assert.deepEqual(q.diagnostics.map((d: any) => [d.code, d.scenario, d.field]), [['migrate.question', 'forbidden', 'when.Cancel.reasonId'], ['migrate.write', undefined, undefined]]);
  assert.match(q.diagnostics[0].message, /нулевое значение поля «reasonId» \(ref:Reason\)/);
});

test('migrate strict (1.17, S1): --write убирает из профиля прежние adopt и api.scenarioInputs — блочные и строчные, остальное как было', () => {
  const block = project(F05_MOMENT_MODEL, SCEN(F05_SC('plain', 'when: {Touch: {}, by: Clerk, at: "2026-03-05T09:00:00+03:00"}', '{Deputy: {id: d-1}}')));
  const orig = readFileSync(join(block, 'profile.yaml'), 'utf8');
  setProfile(block, p => p + 'adopt:\n  - inputs-strict   # первым\n  - moment-strict\n# хвост профиля\n');
  const r = jsonCLI(block, 'migrate', 'strict', '--write');
  assert.ok(r.ok && r.result.written, JSON.stringify(r));
  assert.deepEqual(r.result.retired, ['adopt']);
  assert.equal(readFileSync(join(block, 'profile.yaml'), 'utf8'), orig + '# хвост профиля\n');
  const flow = project(F05_MOMENT_MODEL, SCEN(F05_SC('plain', 'when: {Touch: {}, by: Clerk, at: "2026-03-05T09:00:00+03:00"}', '{Deputy: {id: d-1}}')));
  const base = readFileSync(join(flow, 'profile.yaml'), 'utf8');
  setProfile(flow, p => p.replace(/api:\s*\{/, 'api: { scenarioInputs: strict,') + 'adopt: [ inputs-strict ]   # список\n');
  const f = jsonCLI(flow, 'migrate', 'strict', '--write');
  assert.ok(f.ok && f.result.written, JSON.stringify(f));
  assert.deepEqual(f.result.retired, ['adopt', 'api.scenarioInputs']);
  assert.equal(readFileSync(join(flow, 'profile.yaml'), 'utf8'), base);
  assert.ok(jsonCLI(flow, 'check').ok);
  // раздел handlers (1.25) называет файл Go, а проверка перехода идёт на копии без go/
  const hand = project(F05_MOMENT_MODEL, SCEN(F05_SC('plain', 'when: {Touch: {}, by: Clerk, at: "2026-03-05T09:00:00+03:00"}', '{Deputy: {id: d-1}}')));
  mkdirSync(join(hand, 'go/internal'), { recursive: true });
  writeFileSync(join(hand, 'go/internal/h.go'), 'package internal\n');
  setProfile(hand, p => p + 'handlers:\n  - { on: Deputy.Touch, file: go/internal/h.go }\nadopt: [ moment-strict ]\n');
  const h = jsonCLI(hand, 'migrate', 'strict', '--write');
  assert.ok(h.ok && h.result.written, JSON.stringify(h));
  assert.match(readFileSync(join(hand, 'profile.yaml'), 'utf8'), /handlers:/);
});

test('migrate ids: переведённый проект не меняется — безымянная запись, ссылка на свой вид, вторая созданная, пустая строка (#8)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal() @sample(#{ id: "case_1", title: "a" })
model Case { id: string; @status status: S; title: string; @ref(Case, "previous") previousId?: string; }
@error model Empty {}
@event model Linked { caseId: string; }
@commands(Case)
interface Cases {
  @by(Actor.Clerk) @factory(#{}) @branch(#{ set: #{ title: "input.title", previousId: "input.previousId" } })
  Open(@trim @nonEmpty(Empty) title: string, @ref(Case, "previous") previousId?: string): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ when: "self.title != 'Acme'", creates: #[
    #{ aggregate: "Case", status: S.Active, as: "first", set: #{ title: "'первая'", previousId: "self.id" } },
    #{ aggregate: "Case", status: S.Active, as: "second", set: #{ title: "'вторая'", previousId: "self.id" } }] })
  @branch(#{ set: #{ title: "'x'" } })
  Split(): void;
}
`, SCEN(` - id: unnamed
   section: s
   title: Предыдущая — безымянная
   given: {Case: {status: Active}}
   when: {Open: {title: b, previousId: case_1}, by: Clerk}
   then: {created: {Case: {id: case_2, title: b, previousId: case_1}}}
 - id: named
   section: s
   title: Предыдущая — не первая
   given: {Case: [{id: case_5, status: Active}, {id: case_7, status: Active}]}
   when: {Open: {title: b, previousId: case_5}, by: Clerk}
   then: {created: {Case: {id: case_8, title: b, previousId: case_5}}}
 - id: empty
   section: s
   title: Пустое название
   given: {Case: {status: Active}}
   when: {Open: {title: ""}, by: Clerk}
   then: {error: Empty}
 - id: split
   section: s
   title: Две созданные
   given: {Case: {id: case_3, status: Active}}
   when: {Split: {}, by: Clerk}
   then: {created: {Case: [{id: case_4, title: первая, previousId: case_3}, {id: case_5, title: вторая, previousId: case_3}]}}
 - id: acme
   section: s
   title: Название равно прежнему id
   given: {Case: {status: Active, title: Acme}}
   when: {Split: {}, by: Clerk}
   then: {Case: {title: x}}
`));
  setProfile(dir, p => p.replace(/^storage: .*\n/m, '') + 'storage: { kind: postgres, keys: bigint }\n');
  const file = join(dir, 'spec/t.scenarios.yaml'), spec = existsSync(file) ? file : join(dir, 'spec', readdirSync(join(dir, 'spec'))[0]), was = readFileSync(spec, 'utf8');
  const before = jsonCLI(dir, 'check');
  assert.ok(before.ok, JSON.stringify(before.diagnostics));
  let r = specscript(dir, 'migrate', 'ids', '--write');
  assert.ok(r.ok && /Всего замен: 0/.test(r.out), r.out);
  assert.equal(readFileSync(spec, 'utf8'), was);
  // прежний id из прошлого запуска совпал с обычным текстом: замена меняет смысл сценария — ничего не записано
  writeFileSync(join(dir, 'out/migrate-ids.json'), JSON.stringify({ 'Case|Acme': 'case_9' }));
  r = specscript(dir, 'migrate', 'ids', '--write');
  assert.ok(!r.ok && /ничего не записано: сейчас сценарии проходят, а после замен — нет[\s\S]*acme:/.test(r.out), r.out);
  assert.equal(readFileSync(spec, 'utf8'), was);
});

// ---------- @bigint (план 1.17, S3): целые во весь int64 ----------
const BIG_MODEL = COMMON + `
@bigint scalar Serial extends int64;
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "m-1", serial: 1, reading: 0, marks: #[], price: 0, step: 0 })
model Meter { id: string; @status status: S; serial: Serial; @bigint reading: int64; @bigint marks: int64[]; @bigint @scale(2) price: int64; step: int64; }
@event model Bumped { serial: Serial; @bigint reading: int64; step: int64; }
@commands(Meter)
interface MeterCommands {
  @by(Actor.Clerk) @factory(#{ id: "input.id" }) @branch(#{ set: #{ serial: "input.serial", reading: "input.reading", marks: "[]", price: "input.price", step: "0" }, emits: #[] })
  Add(id: string, serial: Serial, @bigint reading: int64, @bigint @scale(2) price: int64): void;
  @by(Actor.Clerk) @from(S.Active) @guard("input.delta <= 9223372036854775807 - self.reading", HasUsers)
  @branch(#{ set: #{ reading: "self.reading + input.delta", marks: "self.marks + [self.reading + input.delta]", step: "self.step + 1" }, emits: #["Bumped"] })
  Bump(@bigint delta: int64): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("step", "self.step + input.n") Step(n: int64): void;
}
@views(Meter)
interface MeterViews {
  @by(Actor.Clerk) @filter("self.reading >= input.from") @orderBy("reading") From(@bigint from: int64): Meter[];
  @by(Actor.Clerk) @filter("self.reading >= input.from") @orderBy("reading") @project(#{ reading: "self.reading" }) Readings(@bigint from: int64): Reading[];
}
model Reading { @bigint reading: int64; }
`;
const BIG_SCEN = SCEN(`
  - id: m/add
    section: s
    title: пределы int64 и соседи 2^53
    given: {}
    when: { Add: { id: m-1, serial: -9223372036854775808, reading: 9007199254740993, price: "92233720368547758,07" }, by: Clerk }
    then: { created: { Meter: { serial: -9223372036854775808, reading: 9007199254740993, price: 9223372036854775807, marks: [] } } }
  - id: m/bump
    section: s
    title: прирост за 2^53 — точно, событие
    given: { Meter: { id: m-1, status: Active, serial: 9223372036854775807, reading: 9007199254740992 } }
    when: { Bump: { delta: 1 }, by: Clerk }
    then:
      Meter: { reading: 9007199254740993, marks: [9007199254740993], step: 1 }
      events: [{ Bumped: { serial: 9223372036854775807, reading: 9007199254740993, step: 1 } }]
  - id: m/bump-limit
    section: s
    title: больше запаса до предела — отказ
    given: { Meter: { id: m-1, status: Active, reading: 9223372036854775807 } }
    when: { Bump: { delta: 1 }, by: Clerk }
    then: { error: HasUsers }
  - id: m/from
    section: s
    title: граница за 2^53 различает соседей
    given: { Meter: [{ id: m-1, status: Active, reading: 9007199254740992 }, { id: m-2, status: Active, reading: 9223372036854775807 }, { id: m-3, status: Active, reading: 9007199254740993 }] }
    query: { From: { from: 9007199254740993 }, by: Clerk }
    then: { ids: [m-3, m-2] }
  - id: m/readings
    section: s
    title: проекция — соседи 2^53
    given: { Meter: [{ id: m-1, status: Active, reading: 9007199254740992 }, { id: m-3, status: Active, reading: 9007199254740993 }] }
    query: { Readings: { from: 9007199254740993 }, by: Clerk }
    then: { items: [{ reading: 9007199254740993 }] }
  - id: m/read
    section: s
    title: по id
    given: { Meter: { id: m-1, status: Active, reading: 9007199254740993, marks: [9007199254740992, -9223372036854775808] } }
    read: { Meter: m-1, by: Clerk }
    then: { Meter: { reading: 9007199254740993, marks: [9007199254740992, -9223372036854775808] } }
`);

test('@bigint: fmt сохраняет точные числа и отклоняет переполнение', () => {
  const dir = project(BIG_MODEL, BIG_SCEN);
  const file = 'spec/main.scenarios.yaml';
  for (const opt of ['--write', '--check']) {
    const r = specscript(dir, 'fmt', opt, file);
    assert.ok(r.ok, r.out);
  }
  const checked = specscript(dir, 'check');
  assert.ok(checked.ok, checked.out);
  const text = readFileSync(join(dir, file), 'utf8');
  assert.match(text, /-9223372036854775808/);
  assert.match(text, /9223372036854775807/);
  const invalid = text.replace('-9223372036854775808', '-9223372036854775809');
  writeFileSync(join(dir, file), invalid);
  const bad = specscript(dir, 'fmt', '--write', file);
  assert.ok(!bad.ok);
  assert.match(bad.out, /вне int64/);
  assert.equal(readFileSync(join(dir, file), 'utf8'), invalid);
});

test('@bigint: сужение в проекции — прямая ссылка при компиляции и результат вычисления в сценарии', () => {
  const model = BIG_MODEL.replace('model Reading { @bigint', 'model Reading {');
  const sc = BIG_SCEN.replace('items: [{ reading: 9007199254740993 }]', 'items: [{}]');
  const direct = specscript(project(model, sc), 'ir');
  assert.ok(!direct.ok, direct.out);
  assert.match(direct.out, /Reading\.reading.*@bigint/);
  const calc = specscript(project(model.replace('reading: "self.reading"', 'reading: "self.reading + 0"'), sc), 'check');
  assert.ok(!calc.ok, calc.out);
  assert.match(calc.out, /9007199254740993.*Reading\.reading.*@bigint/);
});

test('@bigint: итог сводки проверяется даже при неполном ожидании строки', () => {
  const model = BIG_MODEL.replace('interface MeterViews {', `interface MeterViews {
  @by(Actor.Clerk) @groupBy("status") @totals(#{ total: "sum(self.reading)" }) Totals(): TotalRow[];`) +
    'model TotalRow { status: S; total: int64; }';
  const sc = SCEN(`
  - id: m/total
    title: Сумма за границей точности
    section: s
    given: { Meter: [{ id: m-1, status: Active, reading: 9007199254740991 }, { id: m-2, status: Active, reading: 2 }] }
    query: { Totals: {}, by: Clerk }
    then: { rows: [{ status: Active }] }
`);
  const bad = specscript(project(model, sc), 'check');
  assert.ok(!bad.ok, bad.out);
  assert.match(bad.out, /9007199254740993.*TotalRow\.total.*@bigint/);
  const good = specscript(project(model.replace('total: int64;', '@bigint total: int64;'), sc), 'check');
  assert.ok(good.ok, good.out);
});

test('@bigint: explore сокращает и повторяет контрпример за 2^53 без округления', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{id:"m-1", reading:0})
@invariant("ceiling", "self.reading <= 9007199254741006")
model Meter { id: string; @status status: S; @bigint reading: int64; }
@commands(Meter)
interface MeterCommands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("reading", "input.n")
  SetReading(@bigint n: int64): void;
}`, SCEN(`
  - id: m/set
    section: s
    title: Показание до предела
    given: { Meter: { id: m-1, status: Active, reading: 0 } }
    when: { SetReading: { n: 1 }, by: Clerk }
    then: { Meter: { reading: 1 } }
`));
  const result = jsonCLI(dir, 'explore', '--depth', '1', '--save', 'case.json');
  assert.match(result.result.findings[0].draft, /n: 9007199254741007/);
  const replay = jsonCLI(dir, 'explore', '--replay', 'case.json');
  assert.equal(replay.result.findings[0].guarantee.kind, 'invariant');
  assert.match(readFileSync(join(dir, 'case.json'), 'utf8'), /"n":\s*9007199254741007/);
});

test('@bigint: IR и проверки — скаляр, поле, параметр, событие, список; не int64 — ошибка', () => {
  const dir = project(BIG_MODEL, BIG_SCEN);
  const r = specscript(dir, 'ir');
  assert.ok(r.ok, r.out);
  const ir = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8'));
  const f = ir.aggregates.Meter.fields;
  assert.deepEqual([f.serial, f.reading, f.marks, f.price, f.step], [{ type: 'int', big: true }, { type: 'int', big: true },
    { type: 'list', of: { type: 'int', big: true } }, { type: 'int', scale: 2, big: true }, { type: 'int' }]);
  assert.deepEqual(ir.aggregates.Meter.commands.Bump.params.delta, { type: 'int', big: true });
  assert.deepEqual(ir.events.Bumped, { serial: { type: 'int', big: true }, reading: { type: 'int', big: true }, step: { type: 'int' } });
  const bad = project(COMMON + `
@bigint scalar Small extends int32;
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "m-1", a: 0, b: "x" })
model M { id: string; @status status: S; a: Small; @bigint b: string; }
`, SCEN(''));
  const e = specscript(bad, 'ir');
  assert.ok(!e.ok);
  assert.match(e.out, /scalar Small: @bigint — только у целого int64 .*не у int32/);
  assert.match(e.out, /M\.b: @bigint — только у целого int64 .*не у string/);
});

test('@bigint: сценарии и симулятор — точно во весь int64; поле без отметки, вне int64, переполнение — ошибки', () => {
  const dir = project(BIG_MODEL, BIG_SCEN);
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  assert.match(c.out, /Сценариев пройдено: 6\/6/);
  // соседи 2^53 различаются: ожидание на единицу меньше — расхождение
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), BIG_SCEN.replace('then:\n      Meter: { reading: 9007199254740993', 'then:\n      Meter: { reading: 9007199254740992'));
  assert.match(specscript(dir, 'check').out, /m\/bump: then.*reading = 9007199254740992, модель даёт 9007199254740993/);
  // поле без отметки — то же правило, что и без @bigint в модели; вне int64 — ошибка разбора
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), BIG_SCEN.replace('reading: 9007199254740992 } }\n    when: { Bump', 'reading: 9007199254740992, step: 9007199254740993 } }\n    when: { Bump'));
  assert.match(specscript(dir, 'check').out, /given\.Meter\.step: «9007199254740993» — число вне точного диапазона целых сценария \(у поля нет @bigint\)/);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), BIG_SCEN.replace('delta: 1 }, by: Clerk }\n    then:\n      Meter', 'delta: 9223372036854775808 }, by: Clerk }\n    then:\n      Meter'));
  assert.match(specscript(dir, 'check').out, /«9223372036854775808» — вне int64/);
  // результат без отметки за 2^53 — ошибка вычисления; переполнение int64 — тоже
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), SCEN(`
  - id: m/step
    section: s
    title: шаг за 2^53
    given: { Meter: { id: m-1, status: Active, step: 9007199254740991 } }
    when: { Step: { n: 2 }, by: Clerk }
    then: { Meter: { step: 1 } }
`));
  assert.match(specscript(dir, 'check').out, /ошибка вычисления: «9007199254740993» — число вне точного диапазона целых сценария: у Meter\.step нет @bigint/);
  assert.throws(() => celValue('input.a + 1', { input: { a: 9223372036854775807n } }), /«9223372036854775808» — вне int64 .*: переполнение/);
});

test('@bigint: Go — int64 в домене, строка в HTTP и событиях; OpenAPI; клиент TypeScript — bigint', { skip: !HAS_GO }, () => {
  const dir = project(BIG_MODEL, BIG_SCEN);
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi: { kind: http, ts: { dir: web/api } }\n');
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const go = goText(dir);
  assert.match(go, /Reading int64 +`json:"reading,string"`/);
  assert.match(go, /Marks +specrt\.BigInts +`json:"marks"`/);
  assert.match(go, /Delta \*int64 `json:"delta,string"`/);
  assert.match(go, /type Bumped struct \{\n\tSerial +int64 `json:"serial,string"`\n\tReading int64 `json:"reading,string"`\n\tStep +int64 `json:"step"`/);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  writeFileSync(join(dir, 'go/api/decimal_test.go'), `package api
import ("encoding/json"; "net/http/httptest"; "net/url"; "testing"; "specdev/specscript/specrt")

func TestDecimal(t *testing.T) {
  for _, s := range []string{"0", "-1", "9223372036854775807", "-9223372036854775808", "01", "-0", "+1", " 1", "9223372036854775808"} {
    _, want := specrt.ParseBigDecimal(s)
    b, _ := json.Marshal(map[string]string{"delta": s})
    var req BumpRequest
    body := json.Unmarshal(b, &req)
    q := specrt.Query(httptest.NewRequest("GET", "/?from="+url.QueryEscape(s), nil))
    _, query := viewReadingsInput(q)
    if (body == nil) != (want == nil) || (query == nil) != (want == nil) {
      t.Errorf("%q: body=%v query=%v want=%v", s, body, query, want)
    }
  }
  for _, s := range []string{\`{"delta":1}\`, \`{"delta":"1","extra":0}\`, \`{"delta":null}\`} {
    var req BumpRequest
    if json.Unmarshal([]byte(s), &req) == nil {
      if _, err := req.input(); err == nil { t.Errorf("accepted %s", s) }
    }
  }
}
`);
  for (const via of ['', 'http']) {
    const r = spawnSync('go', ['test', './...'], { cwd: join(dir, 'go'), encoding: 'utf8', env: { ...process.env, SPEC_VIA: via } });
    assert.equal(r.status, 0, `${via}: ${r.stdout}${r.stderr}`);
  }
  const same = jsonCLI(dir, 'parity', '--include-reads');   // запросы и чтения — тоже точно (json.Number в Go)
  assert.ok(same.ok, JSON.stringify(same.diagnostics));
  // Вариант аргумента, которого не было в исходном YAML, тоже должен допускать полный int64 при повторе.
  const source = loadIR(join(dir, 'out/model.ir.json'));
  const file = loadScenarios(join(dir, 'spec/main.scenarios.yaml'), undefined, undefined, source);
  const i = file.scenarios.findIndex(s => s.id === 'm/bump-limit');
  const sc = file.scenarios[i];
  const replay = (delta: bigint) => {
    writeFileSync(join(dir, 'case.json'), JSON.stringify({ version: 1, model: same.result.model, scenario: sc.id,
      raw: file.rawScenarios![i], backend: 'memory', seed: 7, args: [{ delta }],
      input: { given: sc.given, when: { at: DEFAULT_AT, ...sc.when }, rules: {} } }));
    return jsonCLI(dir, 'parity', '--replay', 'case.json');
  };
  const again = replay(9223372036854775807n);
  assert.ok(again.ok, JSON.stringify(again.diagnostics));
  assert.equal(replay(9223372036854775808n).diagnostics[0].code, 'parity.replay');
  // OpenAPI: десятичная строка; обычное целое — как было
  const oa = JSON.parse(readFileSync(join(dir, 'go/api/zz_openapi.json'), 'utf8'));
  const mv = oa.components.schemas.MeterView.properties;
  assert.deepEqual(mv.reading, { type: 'string', pattern: '^(0|-?[1-9][0-9]*)$', format: 'int64-decimal' });
  assert.deepEqual(mv.marks, { type: 'array', items: { type: 'string', pattern: '^(0|-?[1-9][0-9]*)$', format: 'int64-decimal' } });
  assert.deepEqual(mv.step, { type: 'integer', format: 'int64' });
  assert.equal(mv.price['x-scale'], 2);
  // клиент TypeScript: bigint в типах; запрос — строкой, ответ — bigint по схеме (обычные строки и числа — как есть)
  const ts = join(dir, 'web/api'), api = readFileSync(join(ts, 'zz_api.ts'), 'utf8');
  assert.match(api, /reading: bigint/);
  assert.match(api, /marks: bigint\[\]/);
  assert.match(api, /step: number/);
  const tsc = spawnSync(join(TOOLS, 'node_modules/.bin/tsc'), ['--noEmit', '--strict', '--target', 'es2022', '--module', 'esnext', '--moduleResolution', 'bundler', '--lib', 'es2022,dom',
    join(ts, 'zz_api.ts'), join(ts, 'zz_labels.ts')], { encoding: 'utf8' });
  assert.equal(tsc.status, 0, tsc.stdout + tsc.stderr);
  writeFileSync(join(ts, 'api.ts'), api.replace("from './zz_labels'", "from './zz_labels.ts'"));
  writeFileSync(join(ts, 'run.ts'), `import { createApi } from './api.ts'
const bodies: unknown[] = []
const wire = { id: 'm-1', status: 'Active', serial: '-9223372036854775808', reading: '9007199254740993', marks: ['9007199254740992', '9223372036854775807'], price: '1', step: 5 }
globalThis.fetch = (async (_url: string, init: RequestInit) => { bodies.push(init.body); return new Response(JSON.stringify(_url.includes('/views/') ? { items: [wire] } : wire), { status: 200, headers: { 'Content-Type': 'application/json' } }) }) as typeof fetch
const api = createApi()
const m = await api.bump('m-1', { delta: 9007199254740993n })
const list = await api.from({ from: 9223372036854775807n })
const show = (x: any) => JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? 'big:' + v : v))
console.log(JSON.stringify({ bodies, m: show(m), item: show(list.items[0]), types: [typeof m.reading, typeof m.step, typeof m.id] }))
`);
  const r = spawnSync(process.execPath, [join(ts, 'run.ts')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.bodies, ['{"delta":"9007199254740993"}', null]);
  assert.equal(out.m, '{"id":"m-1","status":"Active","serial":"big:-9223372036854775808","reading":"big:9007199254740993","marks":["big:9007199254740992","big:9223372036854775807"],"price":"big:1","step":5}');
  assert.equal(out.item, out.m);
  assert.deepEqual(out.types, ['bigint', 'number', 'string']);
});

test('@bigint: evolve — отметка у существующего поля меняет тип в API (несовместимо)', () => {
  const dir = project(BIG_MODEL, BIG_SCEN);
  assert.ok(specscript(dir, 'gen').ok);
  const w = specscript(dir, 'evolve', '--write', 'init');
  assert.ok(w.ok, w.out);
  // Поле Meter.step автоматически переносится в Bumped.step. Меняем оба,
  // чтобы модель была корректной и сравнение дошло до снимка HTTP.
  const file = join(dir, 'tsp/main.tsp');
  writeFileSync(file, readFileSync(file, 'utf8').replaceAll('step: int64;', '@bigint step: int64;'));
  const e = specscript(dir, 'evolve');
  assert.ok(!e.ok);
  assert.match(e.out, /API несовместимо: [^\n]*step/);
});

test('контракт int64: во вложенной модели проверяется каждый элемент списка', async () => {
  const { createSimulator } = await import('./simulator/simulator.ts');
  const ir = JSON.parse(readFileSync(join(TOOLS, '../../examples/vetclinic/out/model.ir.json'), 'utf8'));
  const invoice = ir.aggregates.Invoice;
  invoice.invariants = [];
  const data = { total: 7, paid: 0, lines: [{ price: 7 }, { price: 9007199254740993n }] };
  assert.throws(() => createSimulator(ir).violated(invoice, data), /9007199254740993.*Invoice\.lines\[1\]\.price.*@bigint/);
  ir.types.InvoiceLine.price.big = true;
  assert.deepEqual(createSimulator(ir).violated(invoice, data), []);
});

test('контракт int64: автоматическое событие, список и @eventField не сужают диапазон', () => {
  const narrow = BIG_MODEL.replace('Bumped { serial: Serial; @bigint reading', 'Bumped { serial: Serial; reading');
  const errs = (model: string) => {
    const r = specscript(project(model, BIG_SCEN), 'ir');
    assert.equal(r.ok, false, r.out);
    return r.out;
  };
  assert.match(errs(narrow), /Bumped\.reading.*Meter\.reading.*@bigint/);
  assert.match(errs(narrow.replace('  Bump(', '  @eventField(Bumped, "reading", "input.delta")\n  Bump(')), /Bumped\.reading.*input\.delta.*@bigint/);
  assert.match(errs(BIG_MODEL.replace('Bumped {', 'Bumped { marks: int64[];')), /Bumped\.marks.*@bigint/);
  assert.match(errs(BIG_MODEL.replace('Bumped {', 'Bumped { delta: int64;')), /Bumped\.delta.*Bump\.delta.*@bigint/);
  const derived = BIG_MODEL.replace('model Meter {', '@derived("next", "self.reading + 1")\nmodel Meter {');
  assert.match(errs(derived.replace('Bumped {', 'Bumped { next: int64;')), /Bumped\.next.*@derived Meter\.next.*@bigint/);
  const calc = narrow.replace('  Bump(', '  @eventField(Bumped, "reading", "self.reading + input.delta")\n  Bump(');
  const partial = BIG_SCEN.replace('events: [{ Bumped: { serial: 9223372036854775807, reading: 9007199254740993, step: 1 } }]', 'events: [Bumped]');
  const r = specscript(project(calc, partial), 'check');
  assert.equal(r.ok, false, r.out);
  assert.match(r.out, /9007199254740993.*Bumped\.reading.*@bigint/);
});

test('контракт int64: вычисляемое поле, nullable enum и @oneOf из модели в Go, OpenAPI и SDK', { skip: !HAS_GO }, () => {
  const model = BIG_MODEL.replace('model Meter {', `@derived("mirror", "self.reading")
@derived("next", "self.reading < 9223372036854775807 ? 1 + self.reading : 0")
@derived("chosen", "self.step == 0 ? self.reading - 2 : self.step")
@derived("count", "self.reading > 0 ? size(self.marks) : self.step + 1")
model Meter {`)
    .replace('interface MeterCommands {', `interface MeterCommands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus
  Choose(channel?: Channel, @oneOf(#[1, 2], HasUsers) @bigint size?: int64): void;`) +
    'enum Channel { Mail, Sms }\n';
  const dir = project(model, BIG_SCEN);
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi: { kind: http, ts: { dir: web/api } }\n');
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  const api = JSON.parse(readFileSync(join(dir, 'go/api/zz_openapi.json'), 'utf8'));
  const { ChooseRequest, MeterView } = api.components.schemas;
  const validate = new Ajv({ strict: false, formats: { 'int64-decimal': /^(0|-?[1-9][0-9]*)$/ } }).compile(ChooseRequest);
  for (const body of [{}, { channel: null, size: null }, { channel: 'Mail', size: '2' }])
    assert.equal(validate(body), true, JSON.stringify(validate.errors));
  for (const body of [{ channel: 'Other' }, { size: 2 }, { size: '3' }]) assert.equal(validate(body), false);
  assert.equal(MeterView.properties.mirror.format, 'int64-decimal');
  for (const key of ['next', 'chosen']) assert.equal(MeterView.properties[key].format, 'int64-decimal', key);
  assert.equal(MeterView.properties.count.type, 'integer');
  const sdk = readFileSync(join(dir, 'web/api/zz_api.ts'), 'utf8');
  assert.match(sdk, /mirror: bigint/);
  assert.match(sdk, /channel\?: "Mail" \| "Sms" \| null\n/);
  assert.match(sdk, /size\?: 1n \| 2n \| null\n/);
  const ts = join(dir, 'web/api');
  writeFileSync(join(ts, 'contract.ts'), `import type { ChooseRequest, MeterView } from './zz_api'
const ok: ChooseRequest[] = [{}, {channel: null, size: null}, {channel: 'Mail', size: 2n}]
// @ts-expect-error число int64 в SDK должно быть bigint
const bad: ChooseRequest = {size: 2}
// @ts-expect-error значение вне @oneOf
const other: ChooseRequest = {size: 3n}
const mirror: MeterView['mirror'] = 9007199254740993n
const next: MeterView['next'] = 9007199254740994n
const chosen: MeterView['chosen'] = 9007199254740991n
const count: MeterView['count'] = 0
`);
  const client = sh(ts, join(TOOLS, 'node_modules/.bin/tsc'), ['--strict', '--noEmit', '--target', 'es2022', '--module', 'esnext', '--moduleResolution', 'bundler', 'contract.ts']);
  assert.ok(client.ok, client.out);
  writeFileSync(join(dir, 'go/api/contract_test.go'), `package api
import ("encoding/json"; "testing"; "specdev/t/domain")
func TestContract(t *testing.T) {
  data, err := json.Marshal(meterView(&domain.Meter{Reading: 9007199254740993}))
  if err != nil { t.Fatal(err) }
  var fields map[string]any
  if err := json.Unmarshal(data, &fields); err != nil || fields["mirror"] != "9007199254740993" { t.Fatal(string(data), err) }
  if fields["next"] != "9007199254740994" || fields["chosen"] != "9007199254740991" || fields["count"] != float64(0) { t.Fatal(string(data)) }
  var req ChooseRequest
  if err := json.Unmarshal([]byte(\`{"channel":null,"size":"2"}\`), &req); err != nil { t.Fatal(err) }
  in, err := req.input()
  if err != nil || in.Channel != nil || in.Size == nil || *in.Size != 2 { t.Fatal(in, err) }
}
`);
  const test = sh(join(dir, 'go'), 'go', ['test', '-mod=mod', './api']);
  assert.ok(test.ok, test.out);
});

test('контракт int64: показание связанного счётчика в проекции и событии', () => {
  const expr = 'has(self.parentId) ? self.parent.reading : 0';
  const model = BIG_MODEL.replace('model Meter {', 'model Meter { @ref(Meter, "parent") parentId?: string;')
    .replace('reading: "self.reading"', `reading: "${expr}"`)
    .replace('  Bump(', `  @eventField(Bumped, "reading", "${expr}")\n  Bump(`);
  const scenarios = SCEN(`
  - id: m/parent
    section: s
    title: Показание родителя и ноль для счётчика без родителя
    given: { Meter: [{ id: m-1, status: Active, reading: 9007199254740993 }, { id: m-2, status: Active, parentId: m-1, reading: 1 }] }
    query: { Readings: { from: 0 }, by: Clerk }
    then: { items: [{ reading: 9007199254740993 }, { reading: 0 }] }
  - id: m/event
    section: s
    title: Событие со значением из связанной записи
    given: { Meter: [{ id: m-1, status: Active, reading: 9007199254740993 }, { id: m-2, status: Active, parentId: m-1, reading: 1 }] }
    when: { Bump: { delta: 1 }, on: m-2, by: Clerk }
    then:
      Meter: { id: m-2, reading: 2 }
      events: [{ Bumped: { reading: 9007199254740993 } }]
  - id: m/root
    section: s
    title: Событие без родителя
    given: { Meter: { id: m-1, status: Active, reading: 4 } }
    when: { Bump: { delta: 1 }, by: Clerk }
    then:
      Meter: { reading: 5 }
      events: [{ Bumped: { reading: 0 } }]
`);
  const dir = project(model, scenarios);
  const checked = specscript(dir, 'check');
  assert.ok(checked.ok, checked.out);
  const generated = specscript(dir, 'gen');
  assert.ok(generated.ok, generated.out);
  if (HAS_GO) {
    const run = sh(join(dir, 'go'), 'go', ['test', '-mod=mod', './tests']);
    assert.ok(run.ok, run.out);
  }
  for (const [source, expected] of [
    [model.replace('model Reading { @bigint', 'model Reading {'), /Reading\.reading.*@bigint/],
    [model.replace('Bumped { serial: Serial; @bigint', 'Bumped { serial: Serial;'), /Bumped\.reading.*@bigint/],
  ] as const) {
    const bad = specscript(project(source, scenarios), 'ir');
    assert.equal(bad.ok, false, bad.out);
    assert.match(bad.out, expected);
  }
});

test('Go: диапазон JSON при записи, в событиях, проекции и сводке на обоих хранилищах', { skip: !HAS_GO }, () => {
  const dir = project(COMMON + `
@event model Added { amount: int64; }
model Row { amount: int64; }
model Total { status: S; amount: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{id:"a", amount:1, serial:0})
@derived("bonus", "self.amount == 11 ? self.amount + 9007199254740991 : 0")
model Wallet {
  id: string; @status status: S; amount: int64; @bigint serial: int64;
}
@commands(Wallet)
interface Commands {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ amount: "self.amount + input.delta" }, emits: #["Added"] })
  @eventField(Added, "amount", "self.amount + input.extra")
  Add(delta: int64, extra: int64): void;
  @by(Actor.System) @internalCommand @from(S.Active)
  @branch(#{ set: #{ amount: "self.amount + 1" }, emits: #["Added"] })
  Credit(): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ amount: "self.amount + input.delta" }, invokes: #[#{command:"target.Credit"}] })
  Pair(@ref(Wallet, "target") targetId: string, delta: int64): void;
}
@views(Wallet)
interface Views {
  @by(Actor.Clerk) @orderBy("amount") @project(#{ amount: "self.amount + 2" }) Plus(): Row[];
  @by(Actor.Clerk) @filter("self.amount >= input.min") WalletsFrom(min: int64): Wallet[];
  @by(Actor.Clerk) @groupBy("status") @totals(#{amount:"sum(self.amount)"}) Totals(): Total[];
}
`, SCEN(`
  - id: w/add
    section: s
    title: Обычное пополнение
    given: { Wallet: { id: a, status: Active, amount: 1 } }
    when: { Add: { delta: 2, extra: 3 }, by: Clerk }
    then:
      Wallet: { amount: 3 }
      events: [{ Added: { amount: 4 } }]
`));
  if (process.env.SPEC_PG_URL) writeFileSync(join(dir, 'profile.yaml'),
    'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  writeFileSync(join(dir, 'go/tests/precision_test.go'), `package tests
import (
  "testing"
  "errors"
  "os"
  "specdev/t/domain"
  "specdev/specscript/specrt"
)
func TestPrecision(t *testing.T) {
  const max = 9007199254740991
  actor := domain.ActorClerk
  t.Run("http",func(t *testing.T) {
    h := newHarness(t)
    h.st.PutWallet(&domain.Wallet{ID:"a", Status:domain.SActive, Amount:10, Serial:9223372036854775807})
    before := h.st.Wallet("a")
    post := func(delta int64, status int) {
      t.Helper()
      body := jsonText(map[string]int64{"delta":delta, "extra":0})
      r := h.http(actor,"POST","/wallets/a/add",body)
      if r.Code != status { t.Fatalf("%d: %s",r.Code,r.Body) }
    }
    post(max+1, 400)
    post(1, 500) // сумма 11 допустима, вычисляемый bonus — нет
    if after := h.st.Wallet("a"); *after != *before || len(h.st.Events()) != 0 { t.Fatal("commit after rejected POST") }
    if r := h.http(actor,"GET","/wallets/views/wallets-from?min=-9007199254740992",""); r.Code != 400 {
      t.Fatalf("query: %d %s", r.Code, r.Body)
    }
    post(-1,200)
    h.st.PutWallet(&domain.Wallet{ID:"b", Status:domain.SActive, Amount:11})
    if x,err := h.svc.GetWallet(h.ctx,"b"); err == nil || x != nil { t.Fatalf("Get: %+v %v",x,err) }
    if r := h.http(actor,"GET","/wallets/b",""); r.Code != 500 { t.Fatalf("GET: %d %s",r.Code,r.Body) }
  })
  for _, tc := range []struct{ name string; delta, extra int64; model string }{
    {"state", 2, 0, "Wallet"}, {"event", -1, 2, "Added"},
  } {
    t.Run(tc.name, func(t *testing.T) {
      h := newHarness(t)
      h.st.PutWallet(&domain.Wallet{ID:"a", Status:domain.SActive, Amount:max, Serial:9223372036854775807})
      before := h.st.Wallet("a")
      out, err := h.svc.Add(h.ctx,actor,"a",domain.AddInput{Delta:tc.delta, Extra:tc.extra})
      var bad *specrt.InvariantError
      if !errors.As(err,&bad) || bad.Aggregate != tc.model || bad.ID != "range-amount" {
        t.Errorf("wrong error: %v", err)
      }
      if after := h.st.Wallet("a"); *after != *before || len(h.st.Events()) != 0 || len(out.Events) != 0 {
        t.Fatalf("leaked effects: %+v %+v", after, out)
      }
      _, err = h.svc.Add(h.ctx,actor,"a",domain.AddInput{Delta:-1})
      if err != nil || len(h.st.Events()) != 1 { t.Fatalf("safe retry: %v",err) }
    })
  }
  t.Run("rollback",func(t *testing.T) {
    h := newHarness(t)
    h.st.PutWallet(&domain.Wallet{ID:"a", Status:domain.SActive, Amount:max})
    h.st.PutWallet(&domain.Wallet{ID:"b", Status:domain.SActive, Amount:2})
    a,b := *h.st.Wallet("a"), *h.st.Wallet("b")
    pair := func(delta int64) error {
      _,err := h.svc.Pair(h.ctx,actor,"a",domain.PairInput{TargetID:"b",Delta:delta})
      return err
    }
    var bad *specrt.InvariantError
    if err := pair(2); !errors.As(err,&bad) { t.Fatalf("Pair: %v",err) }
    if *h.st.Wallet("a") != a || *h.st.Wallet("b") != b || len(h.st.Events()) != 0 {
      t.Fatal("nested change or event survived rollback")
    }
    if err := pair(-1); err != nil || h.st.Wallet("b").Amount != 3 || len(h.st.Events()) != 1 {
      t.Fatalf("nested retry: %v",err)
    }
  })
  t.Run("rows",func(t *testing.T) {
    h := newHarness(t)
    h.st.PutWallet(&domain.Wallet{ID:"a", Status:domain.SActive, Amount:2})
    h.st.PutWallet(&domain.Wallet{ID:"b", Status:domain.SActive, Amount:max})
    // Убедиться, что сравниваем два пути расчёта, а не дважды запасной путь в Go.
    h.ok(h.st.Do(h.ctx,func(st domain.Store) error {
      totals,sql,err := st.Wallets().TotalsSummary(h.ctx,domain.TotalsQuery{Exact:true})
      if err != nil { return err }
      if sql != (os.Getenv("SPEC_PG_URL") != "") || (sql && (len(totals) != 1 || totals[0].Amount != max+2)) {
        t.Errorf("summary backend: sql=%v rows=%+v",sql,totals)
      }
      return nil
    }))
    rows,err := h.svc.Plus(h.ctx,actor,domain.PlusInput{})
    var bad *specrt.InvariantError
    if !errors.As(err,&bad) || bad.Aggregate != "Row" || len(rows) != 0 { t.Errorf("projection: %+v %v",rows,err) }
    totals,err := h.svc.Totals(h.ctx,actor,domain.TotalsInput{})
    if !errors.As(err,&bad) || bad.Aggregate != "Total" || len(totals) != 0 { t.Errorf("summary: %+v %v",totals,err) }
  })
}
`);
  for (const url of new Set(['', process.env.SPEC_PG_URL ?? ''])) {
    const run = spawnSync('go', ['test', '-mod=mod', '-count=1', '-v', '-run', '^TestPrecision$', './tests'],
      { cwd: join(dir, 'go'), encoding: 'utf8', env: { ...process.env, SPEC_PG_URL: url, SPEC_VIA: 'http' } });
    assert.equal(run.status, 0, (url ? 'PostgreSQL' : 'memory') + '\n' + run.stdout + run.stderr);
    assert.match(run.stdout, /--- PASS: TestPrecision\/rows/);
    assert.match(run.stdout, /--- PASS: TestPrecision\/rollback/);
  }
  const file = join(dir, 'spec/main.scenarios.yaml');
  writeFileSync(file, readFileSync(file, 'utf8').replace('delta: 2', 'delta: 10'));
  const invalid = specscript(dir, 'check');
  assert.equal(invalid.ok, false, invalid.out);
  assert.match(invalid.out, /Wallet\.bonus.*@bigint/);
});

test('арифметика за пределами int64: одинаковый отказ в симуляторе, Go в памяти и Postgres', { skip: !HAS_GO }, async () => {
  const { createSimulator, settle } = await import('./simulator/simulator.ts');
  const model = COMMON + `
@error model Refused {}
@event model Moved { @bigint amount: int64; }
model Sums { status: S; @bigint total: int64; @bigint middle?: int64; }
model Doubled { @bigint twice: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{id:"a", amount:1, rate:1, parts:#[]})
@derived("twice", "self.rate * 2")
@invariant("sane", "self.amount - self.rate != 7")
model Wallet { id: string; @status status: S; @bigint amount: int64; @bigint rate: int64; @bigint parts: int64[]; }
@commands(Wallet)
interface Commands {
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ amount: "input.kind == 'add' ? self.amount + input.by : input.kind == 'sub' ? self.amount - input.by : input.kind == 'mul' ? self.amount * input.by : input.kind == 'div' ? self.amount / input.by : input.kind == 'mod' ? self.amount % input.by : input.kind == 'neg' ? -self.amount : input.kind == 'sum' ? sum(self.parts) : input.kind == 'cost' ? (self.amount * input.by + 500) / 1000 : input.kind == 'price' ? (self.amount * 2 + input.by) / (2 * input.by) : input.kind == 'margin' ? (self.amount * 2 + (self.amount < 0 ? -input.by : input.by)) / (2 * input.by) : self.amount + input.by - input.by" }, emits: #["Moved"] })
  @eventField(Moved, "amount", "self.rate")
  Calc(kind: string, @bigint by: int64): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ rate: "input.by" }, emits: #["Moved"] })
  @eventField(Moved, "amount", "self.rate")
  Rate(@bigint by: int64): void;
  @by(Actor.Clerk) @from(S.Active)
  @guard("input.first ? self.amount + 1 > 0 || true : true || self.amount + 1 > 0", Refused)
  @guard("[1, 2].exists(k, k == 2 || !input.first || self.amount + k > 0)", Refused)
  @branch(#{ set: #{ rate: "2" }, emits: #["Moved"] })
  @eventField(Moved, "amount", "self.rate")
  Guarded(first: boolean): void;
  @by(Actor.Clerk) @from(S.Active)
  @guard("self.amount + 1 > 0", Refused)
  @branch(#{ set: #{ rate: "3" }, emits: #["Moved"] })
  @eventField(Moved, "amount", "self.rate + input.by")
  Emit(@bigint by: int64): void;
  @by(Actor.System) @internalCommand @from(S.Active)
  @branch(#{ set: #{ amount: "self.amount + 1" }, emits: #["Moved"] })
  @eventField(Moved, "amount", "self.rate")
  Credit(): void;
  @by(Actor.Clerk) @from(S.Active)
  @branch(#{ set: #{ rate: "4" }, emits: #["Moved"], invokes: #[#{command:"target.Credit"}] })
  @eventField(Moved, "amount", "self.rate")
  Pair(@ref(Wallet, "target") targetId: string): void;
}
@views(Wallet)
interface Views {
  @by(Actor.Clerk) @filter("self.amount * self.rate > 0 && self.id == input.id") Positive(id: string): Wallet[];
  @by(Actor.Clerk) @filter("self.id == input.id && self.amount * self.rate > 0") @count One(id: string): Wallet[];
  @by(Actor.Clerk) @filter("self.id == input.id") @project(#{ twice: "self.rate * 2" }) Twice(id: string): Doubled[];
  @by(Actor.Clerk) @groupBy("status") @totals(#{ total: "sum(self.rate)", middle: "median(self.rate)" }) Totals(): Sums[];
}
`;
  const MAX = 9223372036854775807n, MIN = -9223372036854775808n;
  // исход: число — новое amount; строка — отказ
  const calc: [string, bigint, bigint, bigint | string][] = [
    ['add', MAX / 2n, 0n, MAX / 2n], ['add', MAX, 1n, 'int64-overflow'], ['add', MIN / 2n, MIN / 2n - 1n, 'int64-overflow'],
    ['sub', MIN, 1n, 'int64-overflow'], ['sub', 5n, MIN, 'int64-overflow'], ['sub', -1n, MAX, 'sane'],
    ['mul', 4294967296n, 4294967296n, 'int64-overflow'], ['mul', MIN, -1n, 'int64-overflow'], ['mul', 3037000499n, -1000000000n, -3037000499000000000n],
    ['div', MIN, -1n, 'int64-overflow'], ['div', 7n, 0n, 'division-by-zero'], ['div', -7n, 2n, -3n],
    ['mod', MIN, -1n, 0n], ['mod', 7n, 0n, 'division-by-zero'], ['mod', -7n, 2n, -1n],
    ['neg', MIN, 0n, 'int64-overflow'], ['neg', 9n, 0n, -9n],
    ['round', MAX, 1n, 'int64-overflow'], ['round', 4n, 1n, 4n],   // промежуточный результат за краем при допустимом итоге
    // деньги: стоимость объёма в тысячных, цена за единицу, маржа с округлением половины от нуля — и отрицательная
    ['cost', 4550n, 1235n, 5619n], ['cost', 9007199254740991n, 1500n, 'int64-overflow'], ['cost', 9007199254740991n, 1000n, 9007199254740991n],
    ['price', 1000n, 3n, 333n], ['price', 1001n, 2n, 501n], ['price', 5n, 0n, 'division-by-zero'], ['price', MAX, 2n, 'int64-overflow'],
    ['margin', -1001n, 2n, -501n], ['margin', -1000n, 3n, -333n], ['margin', 1001n, 2n, 501n], ['margin', -1n, 3n, 0n],
  ];
  // amount = min int64 сам допустим, а в инварианте sane (amount - rate) — уже нет
  const id = (w: bigint | string) => (w === 'sane' ? 'int64-overflow' : w as string);
  const dir = project(model, SCEN(`
  - id: w/calc
    section: s
    title: Обычное сложение
    given: { Wallet: { id: a, status: Active, amount: 1, rate: 1, parts: [] } }
    when: { Calc: { kind: add, by: 2 }, by: Clerk }
    then:
      Wallet: { amount: 3, twice: 2 }
      events: [{ Moved: { amount: 1 } }]
`));
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\n' +
    `storage: { kind: ${process.env.SPEC_PG_URL ? 'postgres' : 'memory'} }\napi: { kind: http, allowed: true }\n`);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);

  // симулятор
  const ir = JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8')), sim = createSimulator(ir);
  const wallet = (id: string, amount: bigint | number, rest: Record<string, unknown> = {}) => ({ id, status: 'Active', amount: canonInt(BigInt(amount)), rate: 1, parts: [], ...rest });
  const run = (command: string, args: Record<string, unknown>, w: { id: string }, more: { id: string }[] = []) => {
    const world = { Wallet: Object.fromEntries([w, ...more].map(x => [x.id, x])) }, before = structuredClone(world);
    const out = settle(ir, sim.run(world, 'Wallet', w.id, command, args, { id: 'u', role: 'Clerk' }));
    if (out.kind !== 'done') assert.deepEqual(world, before, 'отказ не меняет данные');
    return out.kind === 'invariant' ? out.violation.invariant : out.kind === 'done' ? out.world.Wallet[w.id] : out;
  };
  for (const [op, a, by, want] of calc) {
    const got: any = run('Calc', { kind: op, by: canonInt(by) }, wallet('a', a));
    assert.equal(typeof want === 'string' ? got : BigInt(got.amount), typeof want === 'string' ? id(want) : want, `${op} ${a} ${by}`);
  }

  // Go: те же случаи
  writeFileSync(join(dir, 'go/tests/overflow_test.go'), `package tests
import (
  "context"
  "encoding/json"
  "errors"
  "slices"
  "strings"
  "testing"
  "specdev/t/domain"
  "specdev/specscript/specrt"
)
type countedTx struct { domain.UnitOfWork; n *int }
func (c countedTx) Do(ctx context.Context, f func(domain.Store) error) error { *c.n++; return c.UnitOfWork.Do(ctx, f) }
func TestOverflow(t *testing.T) {
  const max, min = 9223372036854775807, -9223372036854775808
  actor := domain.ActorClerk
  wallet := func(id string, amount, rate int64, parts ...int64) *domain.Wallet {
    return &domain.Wallet{ID:id, Status:domain.SActive, Amount:amount, Rate:rate, Parts:parts}
  }
  text := func(x any) string { b, _ := json.Marshal(x); return string(b) }
  // отказ: InvariantError, запись прежняя, событий нет
  refused := func(t *testing.T, h *harness, err error, aggregate, id string, before string) {
    t.Helper()
    var bad *specrt.InvariantError
    if !errors.As(err, &bad) || bad.Aggregate != aggregate || bad.ID != id { t.Errorf("ошибка %v, ждали %s %s", err, aggregate, id) }
    if after := text(h.st.Wallet("a")); after != before { t.Errorf("запись изменилась: %s -> %s", before, after) }
    if n := len(h.st.Events()); n != 0 { t.Errorf("событий: %d", n) }
  }
  for _, tc := range []struct{ op string; a, by, want int64; bad string }{
${calc.map(([op, a, by, w]) => `    {"${op}", ${a}, ${by}, ${typeof w === 'string' ? 0 : w}, "${typeof w === 'string' ? id(w) : ''}"},`).join('\n')}
  } {
    t.Run("calc/"+tc.op, func(t *testing.T) {
      h := newHarness(t)
      h.st.PutWallet(wallet("a", tc.a, 1))
      before := text(h.st.Wallet("a"))
      _, err := h.svc.Calc(h.ctx, actor, "a", domain.CalcInput{Kind:tc.op, By:tc.by})
      if tc.bad != "" { refused(t, h, err, "Wallet", tc.bad, before); return }
      if err != nil || h.st.Wallet("a").Amount != tc.want || len(h.st.Events()) != 1 { t.Errorf("%d %s %d: %v %d", tc.a, tc.op, tc.by, err, h.st.Wallet("a").Amount) }
    })
  }
  t.Run("sum", func(t *testing.T) {
    h := newHarness(t)
    h.st.PutWallet(wallet("a", 1, 1, max, 1, min))
    if _, err := h.svc.Calc(h.ctx, actor, "a", domain.CalcInput{Kind:"sum"}); err != nil || h.st.Wallet("a").Amount != 0 { t.Errorf("sum: %v", err) }
    h = newHarness(t)
    h.st.PutWallet(wallet("a", 1, 1, max, 1))
    before := text(h.st.Wallet("a"))
    _, err := h.svc.Calc(h.ctx, actor, "a", domain.CalcInput{Kind:"sum"})
    refused(t, h, err, "Wallet", specrt.Overflow, before)
  })
  t.Run("short circuit", func(t *testing.T) {
    h := newHarness(t)
    h.st.PutWallet(wallet("a", max, 1))
    before := text(h.st.Wallet("a"))
    _, err := h.svc.Guarded(h.ctx, actor, "a", domain.GuardedInput{First:true})
    refused(t, h, err, "Wallet", specrt.Overflow, before)
    // невычисленный операнд не отказывает
    h = newHarness(t)
    h.st.PutWallet(wallet("a", 5, 1))
    if _, err := h.svc.Guarded(h.ctx, actor, "a", domain.GuardedInput{First:false}); err != nil { t.Errorf("guard: %v", err) }
  })
  t.Run("event", func(t *testing.T) {
    h := newHarness(t)
    h.st.PutWallet(wallet("a", 1, 1))
    before := text(h.st.Wallet("a"))
    _, err := h.svc.Emit(h.ctx, actor, "a", domain.EmitInput{By:max})
    refused(t, h, err, "Wallet", specrt.Overflow, before)
  })
  t.Run("derived", func(t *testing.T) {
    h := newHarness(t)
    h.st.PutWallet(wallet("a", 1, 1))
    before := text(h.st.Wallet("a"))
    _, err := h.svc.Rate(h.ctx, actor, "a", domain.RateInput{By:max})
    refused(t, h, err, "Wallet", specrt.Overflow, before)
  })
  t.Run("nested", func(t *testing.T) {
    h := newHarness(t)
    h.st.PutWallet(wallet("a", 1, 1))
    h.st.PutWallet(wallet("b", max, 1))
    before := text(h.st.Wallet("a"))
    _, err := h.svc.Pair(h.ctx, actor, "a", domain.PairInput{TargetID:"b"})
    refused(t, h, err, "Wallet", specrt.Overflow, before)
    if h.st.Wallet("b").Amount != max { t.Error("связанная запись изменилась") }
  })
  t.Run("http", func(t *testing.T) {
    h := newHarness(t)
    h.st.PutWallet(wallet("a", 4294967296, 1))
    before := text(h.st.Wallet("a"))
    r := h.http(actor, "POST", "/wallets/a/calc", \`{"kind":"mul","by":"4294967296"}\`)
    if r.Code != 500 { t.Errorf("POST: %d %s", r.Code, r.Body) }
    if text(h.st.Wallet("a")) != before || len(h.st.Events()) != 0 { t.Error("частичная запись") }
    h = newHarness(t)
    h.st.PutWallet(wallet("a", 1, max))
    if r := h.http(actor, "GET", "/wallets/a", ""); r.Code != 500 { t.Errorf("GET: %d %s", r.Code, r.Body) }
  })
  t.Run("allowed", func(t *testing.T) { // команда отказала бы — её нет в списке, остальные есть
    h := newHarness(t)
    for amount, want := range map[int64]bool{5: true, max: false} {
      list, err := h.svc.AllowedWallet(h.ctx, actor, wallet("a", amount, 1))
      if err != nil || slices.Contains(list[0], "Emit") != want || !slices.Contains(list[0], "Calc") { t.Errorf("%d: %v %v", amount, list, err) }
    }
  })
  t.Run("together", func(t *testing.T) { // ответ API — запись и allowed — одна транзакция; у команды своя
    h := newHarness(t)
    h.st.PutWallet(wallet("a", 5, 1))
    n := 0
    h.svc.UOW = countedTx{h.svc.UOW, &n}
    if r := h.http(actor, "GET", "/wallets/a", ""); r.Code != 200 || !strings.Contains(r.Body.String(), "allowed") || n != 1 { t.Errorf("GET: %d %s, транзакций %d", r.Code, r.Body, n) }
    n = 0
    if r := h.http(actor, "POST", "/wallets/a/calc", \`{"kind":"mul","by":"2"}\`); r.Code != 200 || n != 2 { t.Errorf("POST: %d %s, транзакций %d", r.Code, r.Body, n) }
    n = 0
    if r := h.http(actor, "GET", "/wallets/net", ""); r.Code != 404 || n != 1 { t.Errorf("нет записи: %d, транзакций %d", r.Code, n) }
  })
  t.Run("impl", func(t *testing.T) { // specrt.Sum в коде impl/ внутри транзакции: ошибка, а не паника
    h := newHarness(t)
    var bad *specrt.InvariantError
    if err := h.st.Do(h.ctx, func(domain.Store) error { specrt.Sum([]int64{max, 1}); return nil }); !errors.As(err, &bad) { t.Errorf("impl: %v", err) }
  })
  t.Run("views", func(t *testing.T) {
    h := newHarness(t)
    h.st.PutWallet(wallet("a", max/2, max/2+2))
    h.st.PutWallet(wallet("b", 1, 1))
    var bad *specrt.InvariantError
    // отказ — до проверки id: SQL не вправе отбросить запись a раньше
    if xs, err := h.svc.Positive(h.ctx, actor, domain.PositiveInput{ID:"b"}); !errors.As(err, &bad) || len(xs) != 0 { t.Errorf("filter: %v %v", xs, err) }
    if xs, err := h.svc.One(h.ctx, actor, domain.OneInput{ID:"b"}); err != nil || len(xs) != 1 { t.Errorf("filter after id: %v %v", xs, err) }
    if n, err := h.svc.OneCount(h.ctx, actor, domain.OneInput{ID:"b"}); err != nil || n != 1 { t.Errorf("count: %v %v", n, err) }
    if _, err := h.svc.OneCount(h.ctx, actor, domain.OneInput{ID:"a"}); !errors.As(err, &bad) { t.Errorf("count overflow: %v", err) }
    if xs, err := h.svc.Twice(h.ctx, actor, domain.TwiceInput{ID:"a"}); !errors.As(err, &bad) || bad.Aggregate != "Doubled" || len(xs) != 0 { t.Errorf("projection: %v %v", xs, err) }
    totals := func(want int64, middle int64, fails bool) {
      t.Helper()
      xs, err := h.svc.Totals(h.ctx, actor, domain.TotalsInput{})
      if fails {
        if !errors.As(err, &bad) || *bad != (specrt.InvariantError{Aggregate:"Sums", ID:specrt.Overflow}) || len(xs) != 0 { t.Errorf("totals: %v %v", xs, err) }
      } else if err != nil || len(xs) != 1 || xs[0].Total != want || *xs[0].Middle != middle { t.Errorf("totals: %+v %v", xs, err) }
    }
    totals(max/2+3, max/4+2, false) // медиана (1 + max/2+2)/2 точна за пределами double
    h.st.PutWallet(wallet("c", 1, max))
    totals(0, 0, true)
    h.st.PutWallet(wallet("d", 1, min)) // сумма снова в int64, хотя по пути выходила за край
    totals(max/2+2, max/4+2, false)
  })
}
`);
  for (const url of new Set(['', process.env.SPEC_PG_URL ?? ''])) {
    const r = spawnSync('go', ['test', '-mod=mod', '-count=1', '-run', '^TestOverflow$', './tests'],
      { cwd: join(dir, 'go'), encoding: 'utf8', env: { ...process.env, SPEC_PG_URL: url, SPEC_VIA: 'http' } });
    assert.equal(r.status, 0, (url ? 'PostgreSQL' : 'memory') + '\n' + r.stdout + r.stderr);
  }

  // остальное в симуляторе: короткое замыкание — слева направо, событие, вызов
  assert.equal(run('Guarded', { first: true }, wallet('a', MAX)), 'int64-overflow');
  assert.equal((run('Guarded', { first: false }, wallet('a', 5)) as any).rate, 2);
  assert.equal(run('Emit', { by: MAX }, wallet('a', 1)), 'int64-overflow');
  assert.equal(run('Rate', { by: MAX }, wallet('a', 1)), 'int64-overflow');
  assert.equal(run('Pair', { targetId: 'b' }, wallet('a', 1), [wallet('b', MAX)]), 'int64-overflow');
  assert.equal(run('Calc', { kind: 'sum', by: 0 }, wallet('a', 1, { parts: [MAX, 1] })), 'int64-overflow');
  assert.equal((run('Calc', { kind: 'sum', by: 0 }, wallet('a', 1, { parts: [MAX, 1, MIN] })) as any).amount, 0);

  // сценарий с переполнением — ошибка модели с понятным текстом
  const file = join(dir, 'spec/main.scenarios.yaml');
  writeFileSync(file, readFileSync(file, 'utf8').replace('kind: add, by: 2', 'kind: add, by: 9223372036854775807'));
  assert.match(specscript(dir, 'check').out, /у Wallet a результат вычисления вне int64 \(int64-overflow\)/);
});

test('книга без PostgreSQL: переход от контекста к агрегату, имя контекста — текст, ссылок на таблицы нет', () => {
  const dir = project(`
enum Actor { Clerk, System }
enum S { Active }
@aggregate @initial(S.Active) @terminal()
@sample(#{id: "n-1"})
model Note { id: string; @status status: S; }
@commands(Note) interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus Touch(): void; }
`, SCEN(''));
  writeFileSync(join(dir, 'profile.yaml'), `render: { html: true }
contexts:
  "Notes <b>v2</b>": { aggregates: [Note] }
`, { flag: 'a' });
  const run = specscript(dir, 'render');
  assert.ok(run.ok, run.out);
  const html = readFileSync(join(dir, 'out/html/model.html'), 'utf8');
  assert.match(html, /Notes &lt;b&gt;v2&lt;\/b&gt;[\s\S]*?href="#note"/);
  assert.doesNotMatch(html, /schema\.html|Хранение/);
  assert.doesNotMatch(readFileSync(join(dir, 'out/model.md'), 'utf8'), /schema\.md/);
});

test('схема агрегатов без PostgreSQL группирует по полным именам TypeSpec и учитывает необязательную ссылку', () => {
  const dir = project(`
enum Actor { Clerk, System }
enum S { Active }
namespace Registry {
  @aggregate @initial(S.Active) @terminal() @sample(#{id: "p-1"})
  model Person { id: string; @status status: S; }
  @commands(Person) interface People { @by(Actor.Clerk) @from(S.Active) @keepStatus EditPerson(): void; }
}
namespace Archive {
  @aggregate @initial(S.Active) @terminal() @sample(#{id: "n-1"})
  model Note { id: string; @status status: S; @ref(Registry.Person, "author") authorId?: string; }
  @commands(Note) interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus EditNote(): void; }
}`, SCEN(''));
  writeFileSync(join(dir, 'profile.yaml'), 'render: { html: true }\n', { flag: 'a' });
  const run = specscript(dir, 'render');
  assert.ok(run.ok, run.out || specscript(dir, 'ir').out);
  const html = readFileSync(join(dir, 'out/html/model.html'), 'utf8');
  assert.match(html, /id="model-namespaces"/);
  assert.match(html, /T\.Registry/);
  assert.match(html, /T\.Archive/);
  assert.match(html, /Note → Person · author · authorId \(0\.\.1\)/);
  assert.doesNotMatch(html, /schema\.html|id="model-contexts"/);
});

test('общие правила представлений — методы одной структуры: необязательная связь, загрузчик, отказ арифметики, параметр, занятое имя', () => {
  if (!HAS_GO) return;
  const model = COMMON + `@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "h-1", name: "Главная" })
model Hub { id: string; @status status: S; name: string; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "t-1", hubId: "h-1", hits: 0 })
model Team { id: string; @status status: S; @ref(Hub, "hub") hubId: string; hits: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", v: 1, list: #[] })
@rule("square", "self.v * self.v", "квадрат")
@rule("teamHits", "has(self.teamId) ? team.hits + square : -1")
@rule("hub", "has(self.teamId) ? team.hub.name : ''")
@rule("wanted", "teamHits >= input.min || square > 5 || self.list.exists(n, n > input.min + 100)")
@rule("many", "self.list.exists(rules, rules > self.v) || square > 100")
model Note { id: string; @status status: S; @ref(Team, "team") teamId?: string; v: int64; list: int64[]; }
model Row { id: string; hits: int64; hub: string; many: boolean; }
model Total { hub: string; hits: int64; }
@views(Note)
interface NoteViews {
  @by(Actor.Clerk) @filter("wanted") @orderBy("id") @project(#{ id: "self.id", hits: "teamHits", hub: "hub", many: "many" }) Rows(min: int64): Row[];
  @by(Actor.Clerk) @filter("wanted && many") @groupBy("hub = hub") @totals(#{ hits: "sum(teamHits)" }) Totals(min: int64): Total[];
}
`;
  const given = (v: string) => `{Hub: {id: h-1, status: Active, name: Главная}, Team: {id: t-1, status: Active, hubId: h-1, hits: 4}, Note: [{id: n-1, status: Active, teamId: t-1, v: ${v}, list: [9]}, {id: n-2, status: Active, v: 3, list: [1]}, {id: n-3, status: Active, v: 1, list: []}]}`;
  const dir = project(model, SCEN(` - id: rows
   section: s
   title: строки
   given: ${given('2')}
   query: {Rows: {min: 5}, by: Clerk}
   then: {rows: [{id: n-1, hits: 8, hub: Главная, many: true}, {id: n-2, hits: -1, hub: '', many: false}]}
 - id: totals
   section: s
   title: сводка
   given: ${given('2')}
   query: {Totals: {min: 5}, by: Clerk}
   then: {rows: [{hub: Главная, hits: 8}]}
`));
  const check = jsonCLI(dir, 'check');
  assert.ok(check.ok, JSON.stringify(check.diagnostics));
  const gen = specscript(dir, 'gen');
  assert.ok(gen.ok, gen.out);
  const go = readFileSync(join(dir, 'go/domain/note/zz_views.go'), 'utf8');
  for (const m of ['Square', 'TeamHits', 'Hub', 'Many']) assert.equal(go.split(`func (rules *noteRules) ${m}()`).length, 2, m);
  // правило с параметром — методом второй структуры: набор параметров у обоих представлений один
  assert.equal(go.split('func (rules *rowsInputRules) Wanted()').length, 2);
  assert.ok(go.includes('(rules.TeamHits() >= rules.in.Min)') && go.includes('(*RowsInput)(&in)'));
  // отказ арифметики внутри метода — ошибка представления, а не паника процесса
  writeFileSync(join(dir, 'go/tests/shared_test.go'), `package tests

import (
	"errors"
	"testing"

	"specdev/specscript/specrt"
	"specdev/t/domain"
)

func TestSharedRuleFails(t *testing.T) {
	h := newHarness(t)
	h.st.PutNote(&domain.Note{ID: "n-1", Status: domain.SActive, V: 1 << 40, List: []int64{}})
	_, err := h.svc.Rows(h.ctx, domain.ActorClerk, domain.RowsInput{Min: 0})
	var bad *specrt.InvariantError
	if !errors.As(err, &bad) || bad.ID != specrt.Overflow {
		t.Fatal(err)
	}
}
`);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  goTest(dir);
});

test('образец: тип значения сверяется с полем; незаданный набор значений — пустой (#18)', () => {
  const model = (sample: string) => COMMON + `
enum K { A, B }
model Geo { lat: int64; }
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", ${sample} })
model Note { id: string; @status status: S; title: string; extra: Record<unknown>; at?: utcDateTime; n?: int64; on?: boolean; tags?: string[]; geo?: Geo; @bigint big?: int64; @scale(2) sum?: int64; }
@commands(Note)
interface Notes { @by(Actor.Clerk) @from(S.Active) @keepStatus @effect("title", "input.title") Edit(title: string): void; }
`;
  const scen = SCEN('\n  - { id: e/1, section: s, title: x, given: { Note: { status: Active } }, when: { Edit: { title: b }, by: Clerk }, then: { Note: { title: b, extra: {} } } }');
  const bad = specscript(project(model('title: 5, extra: "{}", n: "1", on: "да", tags: "x", geo: 1, at: 7'), scen), 'check');
  assert.ok(!bad.ok);
  for (const [f, want] of [['title', 'нужна строка'], ['extra', 'нужен набор значений: #{ … }, пустой — #{}'], ['n', 'нужно целое число'], ['on', 'нужно true или false'], ['tags', 'нужен список'], ['geo', 'нужна структура'], ['at', 'нужен момент строкой']])
    assert.ok(bad.out.includes(`Note.${f}: в образце значение другого типа — ${want}`), `${f}: ${bad.out}`);
  // момент без кавычек: компилятор места не называет
  const literal = jsonCLI(project(model('title: "2026-01-01", at: 2026-12-24T09:00:00+03:00'), scen), 'check').diagnostics;
  assert.deepEqual(literal.map((d: any) => [d.message, d.location.file]), [['at: дата и момент пишутся строкой — "2026-12-24T09:00:00+03:00"', 'tsp/main.tsp']]);
  const ok = project(model('title: "а", big: "9007199254740993", sum: "60,00", n: 1, on: true, tags: #["x"], geo: #{ lat: 1 }, at: "2026-12-24T09:00:00+03:00"'), scen);
  assert.ok(specscript(ok, 'check').ok, specscript(ok, 'check').out);
});

test('параметр, уходящий в событие, — не эффект агента; порт без реализации назван (#19); нулевое поле события — как в Go (#20)', () => {
  const dir = project(COMMON + `
@aggregate @initial(S.Active) @terminal()
@sample(#{ id: "n-1", text: "a" })
model Note { id: string; @status status: S; text: string; code?: string; }
@event model Rejected { noteId: string; code: string; reason?: string; }
@commands(Note)
interface NoteCommands {
  @by(Actor.Clerk) @from(S.Active) @keepStatus @emits(Rejected) Reject(reason?: string): void;
  @by(Actor.Clerk) @from(S.Active) @keepStatus Import(blob: string): void;
}
`, SCEN(`
  - { id: r/1, section: s, title: x, given: { Note: { status: Active } }, when: { Reject: { reason: поздно }, by: Clerk }, then: { Note: { text: a }, events: [{ Rejected: { noteId: n-1, code: "", reason: поздно } }] } }
  - { id: i/1, section: s, title: y, given: { Note: { status: Active } }, when: { Import: { blob: x }, by: Clerk }, then: { Note: { status: Active } } }`));
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\napi: { kind: http }\n');
  const c = specscript(dir, 'check');
  assert.ok(c.ok, c.out);
  assert.match(c.out, /событие Rejected\.code: поле обязательное, а источник \(Note\.code\) — нет/);
  const agents = c.out.slice(c.out.indexOf('Эффекты агента'));
  assert.match(agents, /Note\.Import/);
  assert.doesNotMatch(agents.split('\n\n')[0], /Note\.Reject/);
  const g = specscript(dir, 'gen');
  assert.ok(g.ok, g.out);
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  const out = sh(join(dir, 'go'), 'go', ['test', './...']).out;
  assert.match(out, /порт NoteEffects\.Import не реализован: задайте Effects\.Note в impl\//, out);
  assert.doesNotMatch(out, /panic|FAIL: TestScenario_r_1/);
  assert.match(out, /--- FAIL: TestScenario_i_1/);
});

// Необязательная структура в Postgres (#22): «нет значения» видно по обязательному полю структуры. Нет такого поля —
// ошибка модели с местом и обходом, а не Go, который не собирается. Сам путь туда и обратно — lab, Payment.
test('необязательная структура без обязательных полей: check называет место, в памяти — можно (#22)', () => {
  const model = (note: string, list = '') => `enum Actor { Clerk, System }
enum St { Open, Done }
model Reply { ${note}: string; }
model Line { code: string; reply?: Reply; }
@aggregate @initial(St.Open) @terminal(St.Done) @sample(#{ id: "p-1"${list ? ', lines: #[]' : ''} })
model Pay { id: string; @status status: St; ${list || 'reply?: Reply;'} }
@commands(Pay) interface C { @by(Actor.Clerk) @from(St.Open) @to(St.Done) Close(): void; }
`;
  const scenarios = `title: t
sections: { s: { title: Раздел } }
scenarios:
 - { id: s/close, section: s, title: a, given: { Pay: { id: p-1, status: Open } }, when: { Close: {}, by: Clerk }, then: { Pay: { status: Done } } }
`;
  const run = (kind: string, ...m: [string, string?]) => {
    const dir = project(model(...m), scenarios);
    writeFileSync(join(dir, 'profile.yaml'), `project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: ${kind} }\napi: { kind: http }\n`);
    return specscript(dir, 'check');
  };
  const own = run('postgres', 'note?');
  assert.equal(own.ok, false, own.out);
  assert.match(own.out, /Pay\.reply: необязательная структура Reply — без обязательного простого поля.*Сделайте одно из её полей обязательным/);
  assert.match(run('postgres', 'note?', 'lines: Line[];').out, /Pay\.lines\.reply: необязательная структура Reply/);
  for (const r of [run('postgres', 'note'), run('postgres', 'note', 'lines: Line[];'), run('memory', 'note?')]) assert.ok(r.ok, r.out);
});

// Один результат, а не список (#25): модель строки без []; отбор — по id, иначе записей могло бы быть несколько.
test('представление с одним результатом: форма, отбор по id, then.result, HTTP и клиент (#25)', () => {
  const model = (view: string) => `enum Actor { Clerk, System }
enum St { Open, Done }
model Quote { cost: int64; }
@aggregate @initial(St.Open) @terminal(St.Done) @sample(#{ id: "r-1", km: 10 }) model Route { id: string; km: int64; @status status: St; }
@commands(Route) interface C { @by(Actor.Clerk) @from(St.Open) @to(St.Done) Close(): void; }
@views(Route) interface V { @by(Actor.Clerk) @project(#{ cost: "self.km * input.weight" }) ${view} }
`;
  const scenarios = (then: string) => `title: t
sections: { s: { title: Раздел } }
scenarios:
 - { id: s/close, section: s, title: a, given: { Route: { id: r-1, status: Open } }, when: { Close: {}, by: Clerk }, then: { Route: { status: Done } } }
 - { id: s/cost, section: s, title: b, given: { Route: { id: r-1, status: Open } }, query: { Cost: { routeId: r-1, weight: 3 }, by: Clerk }, then: ${then} }
`;
  const good = '@filter("self.id == input.routeId && self.status == \'Open\'") Cost(routeId: string, weight: int64): Quote;';
  const run = (view: string, then = '{ result: { cost: 30 } }', cmd = 'check') => { const dir = project(model(view), scenarios(then)); return { dir, ...specscript(dir, cmd) }; };
  const ok = run(good);
  assert.ok(ok.ok, ok.out);
  for (const [view, why] of [
    ['Cost(routeId: string, weight: int64): Quote;', /Route\.Cost: один результат — отбор по id/],
    ['@filter("self.id == input.routeId || self.km > 5") Cost(routeId: string, weight: int64): Quote;', /отбор по id/],
    ['@filter("has(input.routeId) && self.id == input.routeId") Cost(weight: int64, routeId?: string): Quote;', /отбор по id/],
    [good.replace('Cost(', '@page(10, 20) Cost('), /@page — у представления с одним результатом не бывает/],
    [good.replace('Cost(', '@orderBy("km") Cost('), /@orderBy — у представления с одним результатом не бывает/],
    [good.replace(': Quote;', ': Route;'), /модель-проекция \(не агрегат\)/],
  ] as const) { const r = run(view); assert.equal(r.ok, false, view); assert.match(r.out, why, view); }
  // форма ожидания: result — у одного результата, rows — у списка
  assert.match(run(good, '{ rows: [{ cost: 30 }] }').out, /Cost — один результат: then: \{ result:/);
  assert.match(run(good.replace(': Quote;', ': Quote[];')).out, /then\.result — у представления с одним результатом/);
  assert.match(run(good, '{ result: { cost: 31 } }').out, /then\.result\.cost = 31, модель даёт 30/);
  assert.match(run(good, '{ result: [] }').out, /нужен объект с полями результата/);
  assert.ok(specscript(ok.dir, 'gen').ok);
  const oa = JSON.parse(readFileSync(join(ok.dir, 'go/api/zz_openapi.json'), 'utf8'));
  const get = oa.paths['/routes/views/cost'].get;
  assert.deepEqual(get.responses['200'].content['application/json'].schema, { $ref: '#/components/schemas/QuoteView' });
  assert.equal(oa.components.schemas.QuoteList, undefined, 'списка таких строк в API нет');
});

// Расчёт в impl/: @externalRule с результатом-моделью, вызов целиком в @project; ответ в сценарии — given.rules.
test('расчёт impl/ в представлении: форма вызова, ответ в given.rules, порт, Go и parity', () => {
  const model = (view: string, op = '@externalRule op price(route: Route, zone: Zone, weight: int64): Quote;') => `enum Actor { Clerk, System }
enum St { Open, Done }
enum Kind { Fast, Slow }
@error model Bad {}
model Part { zoneId: string; n: int64; }
model Quote { cost: int64; @scale(2) rate: int64; kind: Kind; day: plainDate; parts: Part[]; routeId: string; why?: string; }
model Other { cost: int64; }
${op}
@externalRule op allowed(weight: int64): boolean;
@aggregate @initial(St.Open) @sample(#{ id: "zone_1" }) model Zone { id: string; @status status: St; }
@commands(Zone) interface ZC { @by(Actor.Clerk) @from(St.Open) @to(St.Done) CloseZone(): void; }
@aggregate @initial(St.Open) @terminal(St.Done) @sample(#{ id: "route_1", km: 10, zoneId: "zone_1" }) model Route { id: string; km: int64; @ref(Zone, "zone") zoneId: string; @status status: St; }
@commands(Route) interface C { @by(Actor.Clerk) @from(St.Open) @to(St.Done) @guard("allowed(self.km)", Bad) Close(): void; }
@views(Route) interface V { @by(Actor.Clerk) @filter("self.id == input.routeId && self.status == 'Open'") ${view} }
`;
  const answer = 'cost: 30, rate: 1.25, kind: Slow, day: 2026-02-03, parts: [{ zoneId: zone_1, n: 2 }], routeId: route_1';
  const scenarios = (rules: string, then: string) => `title: t
sections: { s: { title: Раздел } }
scenarios:
 - { id: s/close, section: s, title: a, given: { Zone: { id: zone_1, status: Open }, Route: { id: route_1, status: Open }, rules: { allowed: false } }, when: { Close: {}, by: Clerk }, then: { error: Bad } }
 - { id: s/cost, section: s, title: b, given: { Zone: { id: zone_1, status: Open }, Route: { id: route_1, status: Open }${rules} }, query: { Cost: { routeId: route_1, weight: 3 }, by: Clerk }, then: ${then} }
`;
  const good = '@project("price(self, zone, input.weight + self.km)") Cost(routeId: string, weight: int64): Quote;';
  const rules = `, rules: { price: { ${answer} } }`, result = `{ result: { ${answer}, why: null } }`;
  const run = (view: string, r = rules, then = result, op?: string) => { const dir = project(model(view, op), scenarios(r, then)); return { dir, ...specscript(dir, 'check') }; };
  const ok = run(good);
  assert.ok(ok.ok, ok.out);
  for (const [view, why, op] of [
    [good.replace(': Quote;', ': Quote[];'), /даёт один результат: Quote, а не Quote\[\]/],
    [good.replace('price(self, zone, input.weight + self.km)', 'price(self, zone)'), /price\(\) — 3 аргумент/],
    [good.replace('price(self, zone, ', 'price(zone, zone, '), /CEL «zone»/],
    [good.replace('price(self, zone, input.weight + self.km)', 'allowed(self.km)'), /allowed\(\) — правило да\/нет, ему место в @guard/],
    [good.replace('price(self, zone, input.weight + self.km)', 'self.km'), /нужен вызов расчёта целиком/],
    [good.replace(': Quote;', ': Other;'), /price\(\) отдаёт Quote, а представление — Other/],
    ['@project(#{ cost: "price(self, zone, 1)" }) Cost(routeId: string, weight: int64): Other;', /расчёт price\(\) — только целиком в @project/],
    [good, /результат boolean .* или модель, не агрегат/, '@externalRule op price(route: Route, zone: Zone, weight: int64): int64;'],
    [good, /результат boolean .* или модель, не агрегат/, '@externalRule op price(route: Route, zone: Zone, weight: int64): Route;'],
  ] as [string, RegExp, string?][]) { const r = run(view, rules, result, op); assert.equal(r.ok, false, view); assert.match(r.out, why, view); }
  const guard = project(model(good).replace('allowed(self.km)', 'price(self, zone, 1)'), scenarios(rules, result));
  assert.match(specscript(guard, 'check').out, /price\(\) — расчёт, а не правило/);
  // ответ расчёта: обязателен, полон и по типам
  for (const [r, why] of [
    ['', /ответ price\(\) даёт код impl\/ — задайте его в сценарии/],
    [rules.replace('cost: 30, ', ''), /given\.rules\.price\.cost — нет обязательного поля Quote/],
    [rules.replace('cost: 30', 'cost: много'), /given\.rules\.price\.cost — нужно: целое число/],
    [rules.replace('2026-02-03', '"2026-13-45"'), /given\.rules\.price\.day — нужно: дата/],
    [rules.replace('2026-02-03', '"2026-02-30"'), /given\.rules\.price\.day — нужно: дата/],
    [rules.replace('Slow', 'Later'), /не значение Kind \(Fast, Slow\)/],
    [rules.replace('n: 2', 'n: 2, m: 1'), /given\.rules\.price\.parts\[0\]\.m — у Part нет такого поля/],
    [', rules: { nope: { a: 1 } }', /нет внешнего правила nope/],
    [', rules: { price: true }', /неизвестный ключ «rules»/],
  ] as [string, RegExp][]) { const x = run(good, r); assert.equal(x.ok, false, r); assert.match(x.out, why, r); }
  writeFileSync(join(ok.dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  const gen = specscript(ok.dir, 'gen');
  assert.ok(gen.ok, gen.out);
  assert.match(readFileSync(join(ok.dir, 'go/domain/core/zz_ports.go'), 'utf8'), /Price\(ctx context\.Context, route \*Route, zone \*Zone, weight int64\) \(Quote, error\)/);
  if (!HAS_GO) return;
  assert.ok(sh(join(ok.dir, 'go'), 'go', ['mod', 'tidy']).ok);
  // тесты сценариев — одним пакетом: go test ./... запустил бы ещё pg в той же базе
  for (const args of [['vet', './...'], ['test', './tests']]) { const go = sh(join(ok.dir, 'go'), 'go', args); assert.ok(go.ok, go.out); }
  const parity = () => specscript(ok.dir, 'parity', '--include-reads', ...(process.env.SPEC_PG_URL ? ['--postgres'] : []), '--cases', '3', '--seed', '1');
  const p = parity();
  assert.ok(p.ok, p.out);
  assert.match(p.out, /расхождений: 0/);
  assert.match(p.out, /Запросов: 1; чтений: 0; шагов: 1/, 'запрос с расчётом сравнён, а не пропущен');
  // отрицательный контроль: Go портит одно поле ответа — тест сценария и parity называют его
  const views = join(ok.dir, 'go/domain/route/zz_views.go'), code = readFileSync(views, 'utf8');
  assert.ok(code.includes('res = append(res, r)'));
  writeFileSync(views, code.replace('res = append(res, r)', 'r.Cost++\n\t\t\t\tres = append(res, r)'));
  const broken = sh(join(ok.dir, 'go'), 'go', ['test', './tests']);
  assert.ok(!broken.ok && /cost/i.test(broken.out), broken.out);
  // parity отвергает правку сгенерированного: для контроля она записана в паспорт генерации
  assert.match(parity().out, /файлы изменились после генерации/);
  const passport = join(ok.dir, 'go/zz_generation.json'), g = JSON.parse(readFileSync(passport, 'utf8'));
  g.files['domain/route/zz_views.go'] = createHash('sha256').update(readFileSync(views)).digest('hex');
  writeFileSync(passport, JSON.stringify(g, null, 2));
  const differs = parity();
  assert.ok(!differs.ok && /cost/i.test(differs.out), differs.out);
});

// #39: поле из given заменяет образец целиком — и карта, и вложенная структура; то же у образца статуса поверх общего.
test('given поверх образца (#39): ключи образца в поле-записи и структуре не остаются — в Go как в симуляторе', { skip: !HAS_GO }, () => {
  const dir = project(`enum Actor { Clerk, System }
enum St { Draft, Live, Done }
@error model Extra {}
model Fee { rate: int64; note?: string; }
@aggregate @initial(St.Draft) @terminal(St.Done) @sample(#{ id: "s-1", body: #{ items: #[] }, fee: #{ rate: 1, note: "образец" } })
@sampleFor(St.Live, #{ body: #{ days: 1 } })
model Settings { id: string; body: Record<unknown>; fee?: Fee; @status status: St; }
@commands(Settings) interface C {
  @by(Actor.Clerk) @from(St.Draft, St.Live) @to(St.Done) @guard("!has(self.body.items) && (!has(self.fee) || !has(self.fee.note))", Extra) Close(): void;
  @by(Actor.Clerk) @from(St.Draft) @to(St.Live) Publish(): void;
}
`, `title: t
sections: { s: { title: Раздел } }
scenarios:
 - { id: s/own, section: s, title: a, given: { Settings: { id: s-1, status: Draft, body: { termDays: 12 }, fee: { rate: 2 } } }, when: { Close: {}, by: Clerk }, then: { Settings: { status: Done, body: { termDays: 12 } } } }
 - { id: s/publish, section: s, title: d, given: { Settings: { id: s-1, status: Draft } }, when: { Publish: {}, by: Clerk }, then: { Settings: { status: Live } } }
 - { id: s/live, section: s, title: b, given: { Settings: { id: s-1, status: Live, fee: null } }, when: { Close: {}, by: Clerk }, then: { Settings: { status: Done, body: { days: 1 } } } }
 - { id: s/sample, section: s, title: c, given: { Settings: { id: s-1, status: Draft } }, when: { Close: {}, by: Clerk }, then: { error: Extra } }
`);
  for (const step of ['check', 'gen']) { const r = specscript(dir, step); assert.ok(r.ok, r.out); }
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  const go = sh(join(dir, 'go'), 'go', ['test', './tests']);
  assert.ok(go.ok, go.out);
});

// Имена полей-списков совпадают с переменными хранилища (#23): Go собирается, а строки читаются и пишутся.
test('Postgres: списки с именами rows, out, keys, ids… не сталкиваются с переменными генератора (#23)', { skip: !HAS_GO }, () => {
  const names = ['rows', 'out', 'keys', 'ids', 'err', 'found', 'row', 'tx', 'ctx', 'x', 'r', 'e', 'v', 'query', 'lock', 'domain', 'specrt', 'pgx', 'range', 'append', 'string', 'aRows', 'a', 'byID'];
  const dir = project(`enum Actor { Clerk, System }
enum St { Open, Done }
model Fee { rate: int64; }
model Line { kind: string; fee?: Fee; }
@aggregate @initial(St.Open) @terminal(St.Done) @sample(#{ id: "d-1", ${names.map(n => `\`${n}\`: #[]`).join(', ')} })
model Doc { id: string; @status status: St; ${names.map(n => `\`${n}\`: ${n === 'keys' ? 'string' : 'Line'}[];`).join(' ')} }
@commands(Doc) interface C { @by(Actor.Clerk) @from(St.Open) @to(St.Done) Close(): void; }
@views(Doc) interface V { @by(Actor.Clerk) @filter("self.status == 'Open'") @orderBy("id") Docs(): Doc[]; }
`, `title: t
sections: { s: { title: Раздел } }
scenarios:
 - id: s/close
   section: s
   title: a
   given: { Doc: { id: d-1, status: Open, rows: [{ kind: x }, { kind: y, fee: { rate: 1 } }], keys: [k] } }
   when: { Close: {}, by: Clerk }
   then: { Doc: { status: Done, rows: [{ kind: x }, { kind: y, fee: { rate: 1 } }], keys: [k] } }
 - id: s/docs
   section: s
   title: b
   given: { Doc: { id: d-1, status: Open, rows: [{ kind: x }], aRows: [{ kind: z }] } }
   query: { Docs: {}, by: Clerk }
   then: { ids: [d-1] }
`);
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres }\napi: { kind: http }\n');
  for (const step of ['check', 'gen']) { const r = specscript(dir, step); assert.ok(r.ok, r.out); }
  assert.ok(sh(join(dir, 'go'), 'go', ['mod', 'tidy']).ok);
  const go = sh(join(dir, 'go'), 'go', ['vet', './...']);
  assert.ok(go.ok, go.out);
  if (!process.env.SPEC_PG_URL) return;
  const p = specscript(dir, 'parity', '--include-reads', '--postgres', '--cases', '3', '--seed', '1');
  assert.ok(p.ok, p.out);
  assert.match(p.out, /расхождений: 0/);
});

test('файл сценариев без sections: check и gen называют файл и место, а не падают в книге (#24)', () => {
  const dir = project(`enum Actor { Clerk, System }
enum St { Open, Done }
@aggregate @initial(St.Open) @terminal(St.Done) @sample(#{ id: "d-1" }) model Doc { id: string; @status status: St; }
@commands(Doc) interface C { @by(Actor.Clerk) @from(St.Open) @to(St.Done) Close(): void; }
`, `title: t
scenarios:
 - { id: s/close, title: a, given: { Doc: { id: d-1, status: Open } }, when: { Close: {}, by: Clerk }, then: { Doc: { status: Done } } }
`);
  const fails = (step: string, why: RegExp) => {
    const r = specscript(dir, step);
    assert.equal(r.ok, false, step);
    assert.match(r.out, why, step);
    assert.doesNotMatch(r.out, /TypeError|\n\s+at /, step);
  };
  fails('check', /s\/close: в файле нет разделов/);
  for (const step of ['gen', 'render']) fails(step, /✖ spec\/main\.scenarios\.yaml:\d+: s\/close: в файле нет разделов/);
  // раздел с опечаткой: раньше сценарий молча пропадал из книги
  const path = join(dir, 'spec/main.scenarios.yaml');
  writeFileSync(path, readFileSync(path, 'utf8').replace('title: t\n', 'title: t\nsections: { s: { title: Раздел } }\n').replace('title: a,', 'section: z, title: a,'));
  fails('check', /s\/close: нет раздела «z»/);
  fails('render', /✖ spec\/main\.scenarios\.yaml:\d+: s\/close: нет раздела «z»/);
});
