// Каталог операций: все входы команды, маршруты проекта из api.routes, @serverSet, сравнение каталогов. Сверка при старте — tools/lab/go/impl/routes_test.go.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { Ajv } from 'ajv';
import { catalogDiff, catalogOf, manualRoutes, routeProblems, type Catalog } from './operations.ts';
import { tsOperationDetails, tsOperations } from './emit-ts.ts';
import { goRoutes } from './go-routes.ts';

const TOOLS = join(import.meta.dirname, '..');
const LAB = join(TOOLS, '../lab'), VET = join(TOOLS, '../../examples/vetclinic');
const json = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const validate: { (x: unknown): boolean; errors?: unknown } = new Ajv().compile(json(join(TOOLS, 'docs/operations-v1.schema.json')));
const temp = (name: string) => { const d = mkdtempSync(join(tmpdir(), `specscript-${name}-`)); after(() => rmSync(d, { recursive: true, force: true })); return d; };

test('каталоги ветклиники и lab: по схеме, каждая команда на месте, маршруты — те же, что в OpenAPI', () => {
  for (const root of [LAB, VET]) {
    const ir = json(join(root, 'out/model.ir.json')), c: Catalog = json(join(root, 'go/api/zz_operations.json')), openapi = json(join(root, 'go/api/zz_openapi.json'));
    assert.ok(validate(c), JSON.stringify(validate.errors));
    assert.deepEqual(Object.keys(c.operations), Object.entries<any>(ir.aggregates).flatMap(([a, x]) => Object.keys(x.commands).map(n => `${a}.${n}`)));
    const base: string = openapi.servers?.[0]?.url ?? '';
    const documented = Object.entries<any>(openapi.paths).flatMap(([p, ops]) => (ops.post ? [`${ops.post.operationId} ${base}${p}`] : [])).sort();
    assert.deepEqual(Object.values(c.operations).flatMap(o => o.inputs.flatMap(i => (i.kind === 'http' && i.by !== 'manual' ? [`${i.operationId} ${i.path}`] : []))).sort(), documented);
  }
  const lab: Catalog = json(join(LAB, 'go/api/zz_operations.json'));
  assert.deepEqual(lab.operations['Label.Recolor'].inputs.map(i => i.kind === 'http' && `${i.by} ${i.method} ${i.path}`), ['impl POST /labels/{id}/recolor', 'manual PUT /labels/{id}/color']);
  assert.deepEqual(lab.operations['Task.Cancel'].inputs, [{ kind: 'call', from: 'Case.Close' }]);
  assert.equal(lab.operations['Task.Cancel'].public, false);
  assert.deepEqual(lab.operations['Paper.AddPaper'].params.fileId.source, 'file');
  assert.deepEqual(['kind', 'takenAt'].map(p => lab.operations['Meter.ImportMeter'].params[p].source), ['message', 'server']);
});

// чем каталог на другом языке отличается от JSON: по полному имени команды и полю
const differences = (want: Record<string, any>, got: Record<string, any>): string[] => [...new Set([...Object.keys(want), ...Object.keys(got)])].flatMap(op =>
  !got[op] ? [`${op}: нет`] : !want[op] ? [`${op}: лишняя`]
    : [...new Set([...Object.keys(want[op]), ...Object.keys(got[op])])].filter(f => !isDeepStrictEqual(want[op][f], got[op][f])).map(f => `${op}: ${f}`));

test('каталог TypeScript: полный равен JSON, компактный — его ролям и маршрутам; расхождение названо по команде', async () => {
  for (const root of [LAB, VET]) {
    const c: Catalog = json(join(root, 'go/api/zz_operations.json')), dir = temp('ts');
    writeFileSync(join(dir, 'a.ts'), tsOperations(c));
    writeFileSync(join(dir, 'b.ts'), tsOperationDetails(c));
    const { operations } = await import(join(dir, 'a.ts')), { operationDetails } = await import(join(dir, 'b.ts'));
    assert.deepEqual(differences(c.operations, operationDetails), []);
    const brief = Object.fromEntries(Object.entries(c.operations).map(([k, o]) => [k, { actors: o.actors, routes: o.inputs.flatMap(i => (i.kind === 'http' ? [{ method: i.method, path: i.path, by: i.by }] : [])) }]));
    assert.deepEqual(differences(brief, operations), []);
  }
  const c: Catalog = json(join(LAB, 'go/api/zz_operations.json')), bad = structuredClone(c.operations);
  bad['Label.Recolor'].inputs.pop();
  bad['Case.Open'].actors.push('Guest');
  bad['Meter.ImportMeter'].params.kind.source = 'client';
  delete bad['Task.Cancel'];
  assert.deepEqual(differences(c.operations, bad).sort(), ['Case.Open: actors', 'Label.Recolor: inputs', 'Meter.ImportMeter: params', 'Task.Cancel: нет']);
  // файлы ветклиники — из этого же каталога; полный каталог общий вход клиента не тянет
  const web = join(VET, 'web/src/api');
  assert.equal(readFileSync(join(web, 'zz_operation_details.ts'), 'utf8'), tsOperationDetails(json(join(VET, 'go/api/zz_operations.json'))));
  for (const f of ['zz_api.ts', 'zz_hooks.ts', 'zz_operations.ts', 'zz_labels.ts']) assert.doesNotMatch(readFileSync(join(web, f), 'utf8'), /zz_operation_details/, f);
  const run = (...args: string[]) => spawnSync(process.execPath, ['--import', './scripts/ts-resolve.mjs', 'scripts/operations.ts', ...args], { cwd: join(VET, 'web'), encoding: 'utf8' });
  assert.match(run('Vet').stdout, /Visit\.\w+ .*POST \/api\/v1\/visits/);
  assert.equal(run('Nobody').status, 1);
});

test('api.routes: неизвестная команда, занятый и повторный маршрут, неверная запись — ошибка с местом', () => {
  const ir = json(join(LAB, 'out/model.ir.json'));
  const bad = (routes: any, text: string) => assert.throws(() => manualRoutes(ir, { api: { kind: 'http', routes } }), (e: Error) => e.message.includes(text) || assert.fail(e.message));
  bad({ 'PUT /x': 'Label.Paint' }, 'нет команды Label.Paint');
  bad({ 'POST /labels/{label}/recolor': 'Label.Recolor' }, 'уже объявлен моделью: @httpImpl у Label.Recolor');
  bad({ 'POST /labels': 'Label.Recolor' }, 'делает API: Label.CreateLabel');
  bad({ 'GET /cases/{case}': { note: 'x' } }, 'делает API: чтение Case');
  bad({ 'PUT /a/{id}': 'Label.Recolor', 'PUT /a/{x}': 'Label.Recolor' }, 'записан дважды');
  bad({ '/x': 'Label.Recolor' }, 'нужны метод и путь');
  bad({ 'PUT /x': { note: '' } }, 'описывают словами');
  bad({ 'PUT /x': ['Label.Recolor', 'Label.Recolor'] }, 'названа дважды');
  bad(['PUT /x'], 'api.routes — записи');
  bad({ 'GET /x': { note: 'книга', optional: 'да' } }, 'optional — true или false');
  bad({ 'GET /x': { optional: true } }, 'описывают словами');
  const some = (optional?: boolean) => manualRoutes(ir, { api: { kind: 'http', routes: { 'GET /x': { note: 'книга', optional } } } })[0].optional;
  assert.deepEqual([some(true), some(false), some()], [true, undefined, undefined]);
  assert.deepEqual(manualRoutes(ir, { api: { kind: 'http', routes: { 'PUT /x': ['Label.Recolor', 'Case.Close'] } } })[0].commands, ['Label.Recolor', 'Case.Close']);
});

test('маршруты из текста Go: сложение с BasePath, комментарии и строки не путают; собранный по частям — не прочитан', () => {
  const d = temp('go');
  mkdirSync(join(d, 'impl'));
  writeFileSync(join(d, 'impl/a.go'), 'package impl\n// mux.HandleFunc("GET /old", h)\nfunc f() {\n\tq := \'"\'\n\tmux.HandleFunc("PUT "+api.BasePath+"/a/{id}", h)\n\tmux.Handle(`/b`, wrap(h))\n\tmux.HandleFunc("GET "+p, h)\n\tlog("mux.Handle(\\"/c\\", h)")\n}\n');
  writeFileSync(join(d, 'impl/a_test.go'), 'package impl\nfunc g() { mux.HandleFunc("GET /test", h) }\n');
  writeFileSync(join(d, 'impl/zz_b.go'), 'package impl\nfunc g() { mux.HandleFunc("GET /gen", h) }\n');
  assert.deepEqual(goRoutes(d, '/api').routes.map(r => `${r.route} ${r.line}`), ['PUT /api/a/{id} 5', '/b 6']);
});

test('один маршрут из трёхсот потерян или забыт в профиле — назван он и его команда', () => {
  const ir = json(join(LAB, 'out/model.ir.json')), d = temp('many'), names = Object.keys(catalogOf(ir, {}).operations).filter(n => n !== 'Label.Recolor');
  const routes = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`PUT /own/{id}/r${i}`, names[i % names.length]]));
  const profile = { api: { kind: 'http', routes } };
  const write = (skip?: number, extra = '') => writeFileSync(join(d, 'r.go'), `package impl\nfunc r() {\n\tmux.HandleFunc("POST /labels/{id}/recolor", h)\n${Object.keys(routes).flatMap((r, i) => (i === skip ? [] : [`\tmux.HandleFunc("${r}", wrap(log(h)))`])).join('\n')}\n${extra}}\n`);
  write();
  assert.deepEqual(routeProblems(ir, profile, d), []);
  write(217);
  assert.deepEqual(routeProblems(ir, profile, d).map(p => [p.code, p.message]), [['routes.absent', `маршрут PUT /own/{id}/r217 объявлен (${names[217 % names.length]}), а в коде проекта его нет`]]);
  write(undefined, '\tmux.HandleFunc("DELETE /own/{id}", h)\n');
  assert.deepEqual(routeProblems(ir, profile, d).map(p => p.code), ['routes.undeclared']);
  // маршрут через свою функцию: регистрации не видно, но путь в коде есть — не жалуемся, проверит старт сервиса
  write(217, '\tput("/own/{id}/r217", h)\n');
  assert.deepEqual(routeProblems(ir, profile, d), []);
});

test('сравнение каталогов: новый вход, роли шире, потерянная привязка, источник значения', () => {
  const op = (o: any = {}) => ({ model: '', actors: ['Clerk'], creates: false, public: true, inputs: [], params: {}, ...o });
  const http = (by: string, method: string, path: string) => ({ kind: 'http', by, method, path });
  const cat = (operations: any, routes: Catalog['routes'] = []): Catalog => ({ version: 1, service: 't', basePath: '', operations, routes });
  const d = catalogDiff(cat({ 'A.X': op({ inputs: [http('manual', 'PUT', '/a/{id}')], params: { hash: { type: 'string', source: 'server' } } }), 'A.Y': op({ inputs: [http('generated', 'POST', '/a/{id}/y')] }) }),
    cat({ 'A.X': op({ actors: ['Clerk', 'Guest', 'System'], inputs: [http('generated', 'POST', '/a/{id}/x')], params: { hash: { type: 'string', source: 'client' } } }), 'A.Y': op({ inputs: [http('generated', 'POST', '/a/{key}/y')] }) }, [{ method: 'GET', path: '/healthz', note: 'готовность' }]));
  assert.deepEqual(d, { opened: ['A.X: POST /a/{id}/x (Clerk, Guest)', 'GET /healthz — готовность'], closed: [], widened: ['A.X: Guest'], unbound: ['A.X: PUT /a/{id}'], sources: ['A.X.hash: server → client'] });
});

// ---------- @serverSet ----------
function project(commands: string, errorsOnly = true) {
  const d = temp('server');
  for (const x of ['tsp', 'node_modules/@specdev']) mkdirSync(join(d, x), { recursive: true });
  symlinkSync(TOOLS, join(d, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(d, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\napi: { kind: http }\n');
  writeFileSync(join(d, 'tsp/main.tsp'), `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Clerk, System }
enum St { Draft }
@aggregate @initial(St.Draft) @terminal()
@sample(#{ id: "d-1", sum: "", title: "" })
model Doc { id: string; @status status: St; sum: string; ${errorsOnly ? '' : '@serverSet '}title: string; }
model Body { title: string; }
model Wide { title: string; sum: string; }
@commands(Doc) interface C { ${commands} }
`);
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'ir'], { cwd: d, encoding: 'utf8' });
  return { d, ok: r.status === 0, out: r.stdout + r.stderr };
}
const SAVE = (deco: string) => `@by(Actor.Clerk) @from(St.Draft) @keepStatus ${deco} @effect("sum", "input.sum") @effect("title", "input.title") Save(title: string, @serverSet sum: string): void;`;

test('@serverSet: клиент не может прислать значение — сгенерированный маршрут и поле тела отклонены, с телом без него — источник server', () => {
  const open = project(SAVE(''));
  assert.ok(!open.ok && open.out.includes('Doc.Save(sum): значение ставит сервер (@serverSet)') && /main\.tsp:\d+:\d+/.test(open.out), open.out);
  const wide = project(SAVE('@httpImpl(Wide)'));
  assert.ok(!wide.ok && wide.out.includes('тело Wide принимает его от клиента'), wide.out);
  const good = project(SAVE('@httpImpl(Body)'));
  assert.ok(good.ok, good.out);
  const c = catalogOf(json(join(good.d, 'out/model.ir.json')), { api: { kind: 'http' } });
  assert.deepEqual(c.operations['Doc.Save'].params, { title: { type: 'string', source: 'client' }, sum: { type: 'string', source: 'server' } });
  const field = project(SAVE('@httpImpl(Body)'), false);
  assert.ok(!field.ok && field.out.includes('@serverSet — только у параметра команды'), field.out);
});

test('строгий режим: незаписанный маршрут — ошибка, обычный — предупреждение; @httpImpl без обработчика — всегда предупреждение', () => {
  const { d } = project(SAVE('@httpImpl(Body)'));
  mkdirSync(join(d, 'spec')); mkdirSync(join(d, 'go/impl'), { recursive: true });
  writeFileSync(join(d, 'spec/main.scenarios.yaml'), 'title: t\nintro: t\nsections: { a: { title: a, text: a } }\nscenarios:\n  - { id: a/save, title: t, section: a, given: { Doc: { id: d-1 } }, when: { Save: { title: x, sum: y }, by: Clerk }, then: { Doc: { sum: y } } }\n');
  const codes = (go: string, ...args: string[]) => {
    writeFileSync(join(d, 'go/impl/r.go'), `package impl\nfunc r() { ${go} }\n`);
    const r = JSON.parse(spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'check', '--json', ...args], { cwd: d, encoding: 'utf8' }).stdout);
    return r.diagnostics.filter((x: any) => x.code.startsWith('routes.')).map((x: any) => `${x.code} ${x.severity}`);
  };
  const save = 'mux.HandleFunc("POST /docs/{id}/save", h);', own = 'mux.HandleFunc("PUT /own", h)';
  assert.deepEqual(codes(save + own), ['routes.undeclared warning']);
  assert.deepEqual(codes(save + own, '--strict'), ['routes.undeclared warning', 'routes.strict error']);
  assert.deepEqual(codes('log("x")', '--strict'), ['routes.absent warning']);
});

test('книга: у каждой команды названы все входы каталога, ссылки ведут к операциям API (K11)', () => {
  for (const root of [LAB, join(LAB, '../../examples/vetclinic')]) {
    const c: Catalog = json(join(root, 'go/api/zz_operations.json')), md = readFileSync(join(root, 'out/model.md'), 'utf8'), api = readFileSync(join(root, 'out/api.md'), 'utf8');
    const cards = md.split(/^#### /m).filter(x => x.includes('**Откуда вызывается:**')).map(x => x.slice(x.indexOf('**Откуда вызывается:**')).split(/\n- /)[0]);
    assert.equal(cards.length, Object.keys(c.operations).length);
    Object.entries(c.operations).forEach(([key, o], n) => {
      for (const i of o.inputs) {
        const want = i.kind === 'http' ? `\`${i.method} ${i.path}\`` : i.kind === 'event' ? `\`${i.topic}\`` : i.kind === 'timer' ? 'таймер' : `(#${i.from.split('.')[1].toLowerCase()})`;
        assert.ok(cards[n].includes(want), `${key}: нет «${want}» в «${cards[n]}»`);
      }
      if (!o.inputs.length) assert.match(cards[n], /только код проекта/);
    });
    const refs = [...md.matchAll(/api\.md#(op-[\w-]+)/g)].map(m => m[1]);
    assert.ok(refs.length > 50);
    assert.deepEqual(refs.filter(x => !api.includes(`id="${x}"`)), []);
  }
});
