// Файлы модели: File и @file — ошибки с местом, договор API и сравнение версий. Приём, выдача и уборка — tools/lab/go/impl/files_test.go.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tsClient } from './emit-ts.ts';
import { planApi } from './evolve.ts';
import { fileExact, filePlan, fileSize, goFileIDs } from './files.ts';

const TOOLS = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'specscript-files-'));
after(() => rmSync(dir, { recursive: true, force: true }));
for (const d of ['tsp', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
writeFileSync(join(dir, 'profile.yaml'), `project: { name: t, module: specdev/t, model: tsp/main.tsp }
storage: { kind: postgres }
api: { kind: http }
resources: { docs: { kind: objectStorage, provider: s3 }, scans: { kind: objectStorage, provider: s3 } }
`);

const FILE = '@file(#{ resource: "docs", max: "2MB", types: #["application/pdf"] })';
const SAMPLE = 'scan: #{ fileId: "f", fileName: "a.pdf", contentType: "application/pdf", size: 1 }';
type Parts = { params?: string; decorators?: string; commands?: string; views?: string; errors?: string };
const model = ({ params = `${FILE} scan: File`, decorators = '', commands = '', views = '', errors = '' }: Parts) => `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Clerk, System }
enum St { Draft, Closed }
@error model Bad {}
${errors}
@aggregate @initial(St.Draft) @terminal(St.Closed)
@sample(#{ id: "d-1", ${SAMPLE} })
model Doc { id: string; @status status: St; scan: File; }
@commands(Doc) interface C {
  @by(Actor.Clerk) @from(St.Draft) @keepStatus ${decorators}
  @effect("scan", "{'fileId': input.fileId, 'fileName': input.fileName, 'contentType': input.contentType, 'size': input.size}")
  Replace(${params}): void;
  ${commands}
}
@views(Doc) interface V {
  @by(Actor.Clerk) @filter("self.id == input.id && self.scan.fileId == input.file") ByFile(id: string, file: string): Doc[];
  ${views}
}
`;
function ir(parts: Parts = {}) {
  writeFileSync(join(dir, 'tsp/main.tsp'), model(parts));
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'ir'], { cwd: dir, encoding: 'utf8' });
  return { out: r.stdout + r.stderr, ir: r.status === 0 ? JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8')) : undefined };
}

test('@file: параметр — четыре значения с проверками, ошибки — стандартные', () => {
  const got = ir(), c = got.ir?.aggregates.Doc.commands.Replace;
  assert.ok(c, got.out);
  assert.deepEqual(Object.keys(c.params), ['fileId', 'fileName', 'contentType', 'size']);
  assert.deepEqual(c.file, { resource: 'docs', max: 2097152, types: ['application/pdf'] });
  assert.deepEqual(c.guards.map((g: any) => `${g.expr} — ${g.error}`),
    ["input.contentType in ['application/pdf'] — FileTypeNotAllowed", 'input.size >= 1 — FileEmpty', 'input.size <= 2097152 — FileTooLarge']);
  assert.equal(got.ir.labels.FileTooLarge, 'Файл больше допустимого');
  assert.equal(got.ir.labels['Doc.Replace.fileName'], 'имя файла');
  assert.equal(goFileIDs(got.ir, got.ir.aggregates.Doc.fields, 'x'), '\tids = append(ids, x.Scan.FileID)\n');
  assert.deepEqual(filePlan(got.ir, { project: { name: 't' }, resources: { docs: { kind: 'objectStorage', provider: 's3' } }, storage: { kind: 'postgres' }, api: { kind: 'http' } })?.opens, [{ agg: 'Doc', path: '/docs/{id}/files/{file}' }]);
  // своя ошибка с тем же именем — со своей подписью
  const own = ir({ errors: '@error @label("Скан тяжелее 2 МБ") model FileTooLarge {}' });
  assert.equal(own.ir.labels.FileTooLarge, 'Скан тяжелее 2 МБ');
  assert.equal(own.ir.errors.filter((e: string) => e === 'FileTooLarge').length, 1);
});

test('@file у команды сервиса: только open — кому открыть; приёма по HTTP и пределов нет', () => {
  const profile = { project: { name: 't' }, resources: { docs: { kind: 'objectStorage', provider: 's3' } }, storage: { kind: 'postgres' }, api: { kind: 'http' } };
  const own = (params: string, open = params.includes('open')) => ir({ decorators: '@internalCommand', params, commands: `@by(Actor.Clerk) @from(St.Draft) @keepStatus Add(${open ? FILE.replace(' })', ', open: "ByFile" })') : FILE} extra: File): void;` });
  const got = own('@file(#{ open: "ByFile" }) scan: File'), c = got.ir?.aggregates.Doc.commands.Replace;
  assert.ok(c, got.out);
  assert.deepEqual([c.fileOpen, c.file, c.guards?.length ?? 0], ['ByFile', undefined, 0]);
  assert.deepEqual(filePlan(got.ir, profile)?.opens, [{ agg: 'Doc', path: '/docs/{id}/files/{file}', view: 'ByFile' }]);
  assert.deepEqual(filePlan(own('scan: File').ir, profile)?.opens, [{ agg: 'Doc', path: '/docs/{id}/files/{file}' }]);
});

test('@file: ошибка модели называет место и что исправить', () => {
  const at = (x: string) => `@file(#{ resource: "docs", max: "2MB", types: #["application/pdf"]${x} }) scan: File`;
  for (const [parts, want] of [
    [{ params: 'scan: File' }, /Doc\.Replace\.scan: нужен @file/],
    [{ params: `${FILE} scan: string` }, /@file — параметр должен быть типа File/],
    [{ params: `${FILE} scan?: File` }, /файл обязателен/],
    [{ params: `${FILE} scan: File, ${FILE} other: File` }, /файл у команды один — scan, other/],
    [{ params: `${FILE} scan: File, size: int32` }, /параметр size — имя занято файлом/],
    [{ params: `${FILE} @nonEmpty(Bad) scan: File` }, /ограничения задаёт только @file/],
    [{ params: '@file(#{ resource: "docs", max: "2 мегабайта", types: #["application/pdf"] }) scan: File' }, /max: предел размера/],
    [{ params: '@file(#{ resource: "docs", max: "2MB", types: #[] }) scan: File' }, /types: принимаемые виды/],
    [{ params: '@file(#{ resource: "docs", max: "2MB", types: #["text/html"] }) scan: File' }, /вид «text\/html» по содержимому не узнать/],
    [{ params: '@file(#{ resource: "docs", max: "2MB", types: #["image/png", "image/png"] }) scan: File' }, /вид назван дважды/],
    [{ params: '@file(#{ resource: "docs", max: "2MB", type: "application/pdf" }) scan: File' }, /type/],
    [{ params: '@file(#{ resource: "papers", max: "2MB", types: #["application/pdf"] }) scan: File' }, /хранилища «papers» нет в resources профиля \(есть docs, scans\)/],
    [{ params: at(', open: "Nope"') }, /представления «Nope» у Doc нет/],
    [{ params: at(', open: "One"'), views: '@by(Actor.Clerk) @filter("self.id == input.id") One(id: string): Doc[];' }, /open «One»: нужно представление/],
    [{ decorators: '@httpImpl' }, /@httpImpl вместе с @file/],
    [{ decorators: '@internalCommand' }, /у команды без HTTP/],
    [{ decorators: '@internalCommand', params: at(', open: "ByFile"') }, /можно указать только open/],
    [{ decorators: '@internalCommand', params: '@file(#{ open: "Nope" }) scan: File' }, /представления «Nope» у Doc нет/],
    [{ views: `@by(Actor.Clerk) @filter("true") Bad2(${FILE} scan: File): Doc[];` }, /файл принимает команда/],
  ] as [Parts, RegExp][]) {
    const got = ir(parts);
    assert.equal(got.ir, undefined, `прошло: ${JSON.stringify(parts)}`);
    assert.match(got.out, want);
    assert.match(got.out, /main\.tsp:\d+:\d+/, 'нет места');
    assert.doesNotMatch(got.out, /проверка модели: /, 'сбой вместо ошибки модели');
  }
  assert.match(ir({ params: at(', open: "ByFile"') }).ir.aggregates.Doc.commands.Replace.file.open, /^ByFile$/);
  // хранилищ в модели может быть несколько: порядок — как в профиле, неиспользованное не в счёт
  const two = ir({ commands: `@by(Actor.Clerk) @from(St.Draft) @keepStatus Second(${FILE.replace('docs', 'scans')} scan: File): void;` }).ir, s3 = { kind: 'objectStorage', provider: 's3' };
  assert.deepEqual(filePlan(two, { project: { name: 't' }, resources: { scans: s3, other: s3, docs: s3 }, storage: { kind: 'postgres' }, api: { kind: 'http' } })?.resources.map(r => r.name), ['scans', 'docs']);
  // файл от самого сервиса: @file не нужен
  assert.equal(ir({ commands: '@by(Actor.System) @internalCommand @from(St.Draft) @keepStatus Put(scan: File): void;' }).ir.aggregates.Doc.commands.Put.file, undefined);
  // своя модель проекта с именем File — обычная структура, @file к ней не относится
  const own = model({}).replace('enum St', 'model File { name: string }\nenum St').replace(/, scan: #\{.*?\}/, ', scan: #{ name: "a" }').replace(/@effect.*\n.*Replace.*/, 'Replace(): void;').replace('self.scan.fileId', 'self.scan.name');
  writeFileSync(join(dir, 'tsp/main.tsp'), own);
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'ir'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'out/model.ir.json'), 'utf8')).types.File, { name: { type: 'string' } });
});

test('размер файла', () => {
  assert.deepEqual(['500KB', '20MB', '1GB', '0MB', '20mb', '20', 20].map(fileSize), [512000, 20971520, 1073741824, undefined, undefined, undefined, undefined]);
});

test('evolve: предел, виды и кто открывает — часть договора', () => {
  const api = (maxSize: number, types: string[], roles: string[], json = false) => ({ paths: {
    '/d': { post: json ? { requestBody: { content: { 'application/json': {} } } } : { 'x-file': { maxSize, types } } }, '/f': { get: { 'x-file': { roles } } } } });
  const old = api(100, ['a', 'b'], ['Clerk', 'Boss']);
  assert.deepEqual(planApi(old, old), { breaking: [], compatible: [] });
  assert.deepEqual(planApi(old, api(50, ['b', 'c'], ['Clerk'])), {
    breaking: ['POST /d: файл — предел 100 → 50 байт', 'POST /d: файл — больше не принимаются a', 'GET /f: файл — больше не открывают Boss'], compatible: ['POST /d: файл — принимаются и c'] });
  assert.deepEqual(planApi(old, api(200, ['a', 'b'], ['Clerk', 'Boss', 'Owner'])), {
    breaking: [], compatible: ['POST /d: файл — предел 100 → 200 байт', 'GET /f: файл — открывают и Owner'] });
  const stored = (resource?: string) => ({ paths: { '/d': { post: { 'x-file': { maxSize: 1, types: [], resource } } } } });
  assert.match(planApi(stored('docs'), stored('scans')).breaking.join(), /хранилище docs → scans: прежние файлы остались в docs/);
  assert.deepEqual(planApi(stored(), stored('scans')), { breaking: [], compatible: [] });   // снимок до 1.98: хранилище не записано
  const held = (deferred?: true) => ({ paths: { '/d': { post: { 'x-file': { maxSize: 1, types: [], deferred } } } } });
  assert.match(planApi(held(), held(true)).breaking.join(), /команда ждёт проверки файла: ответ бывает 202/);
  assert.match(planApi(held(true), held()).breaking.join(), /больше не ждёт проверки/);
  assert.match(planApi(api(0, [], [], true), old).breaking.join(), /теперь приходит вместе с запросом/);
});

test('клиент TypeScript: параметры — раньше файла, выдача — Blob', async () => {
  const lab = join(TOOLS, '../lab'), files = tsClient(JSON.parse(readFileSync(join(lab, 'go/api/zz_openapi.json'), 'utf8')), JSON.parse(readFileSync(join(lab, 'out/model.ir.json'), 'utf8')), true);
  writeFileSync(join(dir, 'zz_labels.ts'), files['zz_labels.ts']);
  writeFileSync(join(dir, 'zz_api.ts'), files['zz_api.ts'].replace("'./zz_labels'", "'./zz_labels.ts'"));
  const { createApi } = await import(join(dir, 'zz_api.ts'));
  const sent: { url: string; init: any }[] = [];
  const api = createApi({ baseUrl: 'http://x', fetch: async (url: string, init: any) => { sent.push({ url, init }); return url.includes('/files/') ? new Response('тело') : Response.json({ id: '1' }, { status: 201 }); } });
  await api.addPaper({ input: { title: 'договор' }, file: new Blob(['%PDF']), fileName: 'a.pdf' }, { idempotencyKey: 'k1' });
  const { init } = sent[0], form = init.body as FormData;
  assert.deepEqual([...form.keys()], ['input', 'file']);
  assert.equal(await (form.get('input') as Blob).text(), '{"title":"договор"}');
  assert.equal((form.get('file') as File).name, 'a.pdf');
  assert.equal(init.headers['Idempotency-Key'], 'k1');
  assert.equal(init.headers['Content-Type'], undefined);   // границу формы ставит fetch
  assert.equal(await (await api.openPaperFile('1', 'f/1')).text(), 'тело');
  assert.equal(sent[1].url, 'http://x/papers/1/files/f%2F1');
  assert.match(files['zz_hooks.ts'], /useReplaceOriginal/);
  assert.match(files['zz_api.ts'], /\n  preview: \w+ \| null\n/);   // необязательная структура — со своим типом, а не unknown
});

test('проба до приёма файла — только если вид и размер ни на что не влияют', () => {
  const exact = (branch: object, extra: object = {}, invariants: string[] = []) => fileExact({ aggregates: {
    A: { invariants: invariants.map(expr => ({ expr })), commands: { C: { params: {}, guards: [{ param: 'size', expr: 'input.size >= 1' }], branches: [branch], ...extra } } },
    B: { invariants: [{ expr: 'self.scan.size < 100' }], commands: {} } } }, 'A', 'C');
  const copy = { set: { scan: "{'contentType': input.contentType, 'size': input.size}" } };
  assert.equal(exact(copy), false);
  assert.equal(exact(copy, {}, ['self.files.size() < 9']), false);
  assert.equal(exact({ set: { kind: "input.contentType == 'image/png' ? 'Photo' : 'Scan'" } }), true);
  assert.equal(exact({ ...copy, when: 'input.size > 10' }), true);
  assert.equal(exact(copy, { guards: [{ expr: 'input.size < 10' }] }), true);
  assert.equal(exact(copy, {}, ["self.scan.contentType == 'application/pdf'"]), true);
  assert.equal(exact({ ...copy, creates: [{ aggregate: 'B' }] }), true);
});
