// Языковой сервер: настоящий процесс, настоящий протокол, копия ветклиники; текст меняется только «в редакторе».
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createMessageConnection, StreamMessageReader, StreamMessageWriter, type MessageConnection } from 'vscode-languageserver/node';
import { createIndexer } from './editor-index.ts';

const VET = fileURLToPath(new URL('../../../examples/vetclinic/', import.meta.url)), LAB = fileURLToPath(new URL('../../lab/', import.meta.url));
const root = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-lsp-'))), real = join(root, 'vet'), dir = join(root, 'link');   // проект открыт по символической ссылке
let server: ChildProcess, client: MessageConnection;
const versions = new Map<string, number>(), diagnostics = new Map<string, { version?: number; diagnostics: any[] }>(), waiting = new Map<string, () => void>();
const uri = (f: string) => pathToFileURL(join(dir, f)).href, original = (f: string) => readFileSync(join(dir, f), 'utf8');
const position = (text: string, offset: number) => { const before = text.slice(0, offset).split('\n'); return { line: before.length - 1, character: before.at(-1)!.length }; };

// текст в редакторе: | — курсор; ответ — положение курсора
async function edit(f: string, from: string, to: string) {
  const text = original(f);
  assert.equal(text.split(from).length, 2, `${f}: «${from}» должно встречаться один раз`);
  const marked = text.replace(from, () => to), at = marked.indexOf('|', text.indexOf(from)), next = marked.slice(0, at) + marked.slice(at + 1);
  await open(f, next);
  return { textDocument: { uri: uri(f) }, position: position(next, at) };
}
async function open(f: string, text = original(f)) {
  const version = (versions.get(f) ?? 0) + 1;
  versions.set(f, version);
  if (version === 1) await client.sendNotification('textDocument/didOpen', { textDocument: { uri: uri(f), languageId: '', version, text } });
  else await client.sendNotification('textDocument/didChange', { textDocument: { uri: uri(f), version }, contentChanges: [{ text }] });
}
const labels = async (p: any) => ((await client.sendRequest('textDocument/completion', p)) as any[] | null)?.map(x => x.label) ?? [];
const files = () => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile() && !e.parentPath.includes('node_modules'))
  .map(e => { const p = join(e.parentPath, e.name); return `${p} ${statSync(p).mtimeMs}`; }).sort();

before(async () => {
  cpSync(VET, real, { recursive: true, filter: p => !/node_modules|\/(web|go)(\/|$)|\/out\/html/.test(p.slice(VET.length - 1)) });
  cpSync(join(VET, 'go/impl'), join(real, 'go/impl'), { recursive: true });
  symlinkSync(join(VET, 'node_modules'), join(real, 'node_modules'));
  symlinkSync(real, dir);
  server = spawn(process.execPath, [fileURLToPath(new URL('../bin/specscript.ts', import.meta.url)), 'lsp', '--stdio'], { cwd: dir, stdio: ['pipe', 'pipe', 'inherit'] });
  server.on('exit', code => { if (code) { console.error(`сервер завершился: ${code}`); client.dispose(); process.exit(1); } });   // иначе ответа ждали бы вечно
  client = createMessageConnection(new StreamMessageReader(server.stdout!), new StreamMessageWriter(server.stdin!));
  client.onNotification('textDocument/publishDiagnostics', (p: any) => { diagnostics.set(p.uri, p); waiting.get(p.uri)?.(); });
  client.listen();
  const { capabilities } = await client.sendRequest('initialize', { processId: process.pid, rootUri: pathToFileURL(dir).href, capabilities: {} }) as any;
  assert.ok(capabilities.completionProvider && capabilities.definitionProvider && capabilities.referencesProvider);
  await client.sendNotification('initialized', {});
});
after(async () => {
  await client.sendRequest('shutdown'); await client.sendNotification('exit');
  if (server.exitCode === null) await new Promise(ok => server.on('exit', ok));
  client.dispose();
  rmSync(root, { recursive: true, force: true });
});

const INV = 'tsp/invoice.tsp', SPEC = 'spec/invoice.scenarios.yaml';
test('подсказки в недописанном условии', async () => {
  const guard = '@guard("withinChange", Overpayment)';
  const all = await labels(await edit(INV, guard, '@guard("|", Overpayment)'));
  for (const x of ['self', 'input', 'actor', 'now', 'pet', 'clinic', 'withinChange', 'accepted', 'has', 'size']) assert.ok(all.includes(x), x);
  const self = await labels(await edit(INV, guard, '@guard("withinChange && self.|", Overpayment)'));
  assert.ok(self.includes('paid') && self.includes('remaining') && self.includes('visit') && !self.includes('self'), self.join());
  assert.deepEqual((await labels(await edit(INV, guard, '@guard("input.|", Overpayment)'))).sort(), ['amount', 'method']);
  assert.ok((await labels(await edit(INV, guard, '@guard("visit.pet.|", Overpayment)'))).includes('ownerId'), 'поле через две связи');
  assert.deepEqual((await labels(await edit(INV, guard, '@guard("self.payments.exists(p, p.|", Overpayment)'))).sort(), ['amount', 'method', 'paidAt'], 'элемент списка');
  assert.deepEqual(await labels(await edit(INV, guard, `@guard("input.method == '|", Overpayment)`)), ['Cash', 'Card', 'Insurance'], 'значения перечисления');
});

test('подсказки ключей опций и команд связи', async () => {
  const branch = '@branch(#{ to: InvoiceStatus.PartiallyPaid })\n  Pay(';
  const keys = await labels(await edit(INV, branch, '@branch(#{ to: InvoiceStatus.PartiallyPaid, | })\n  Pay('));
  assert.ok(keys.includes('when') && keys.includes('invokes') && !keys.includes('to'), keys.join());
  assert.ok((await labels(await edit(INV, branch, '@branch(#{ to: InvoiceStatus.PartiallyPaid, set: #{ | } })\n  Pay('))).includes('paid'));
  assert.ok((await labels(await edit(INV, branch, '@branch(#{ to: InvoiceStatus.PartiallyPaid, invokes: "visit.|" })\n  Pay('))).length > 0);
});

test('подсказки в сценарии', async () => {
  const pay = 'Pay: { method: Card, amount: 1 }\n';
  assert.deepEqual((await labels(await edit(SPEC, pay, 'Pay: { am| }\n'))).sort(), ['amount', 'method']);
  assert.deepEqual(await labels(await edit(SPEC, pay, 'Pay: { method: C|, amount: 1 }\n')), ['Cash', 'Card', 'Insurance']);
  assert.ok((await labels(await edit(SPEC, 'status: PartiallyPaid,\n          paid: 1,\n', 'status: P|,\n          paid: 1,\n'))).includes('Paid'));
});

test('переход и использования — одно имя в модели, условиях и сценариях', async () => {
  await open(INV); await open(SPEC);
  const text = original(INV);
  const ask = async (method: string, offset: number, extra = {}) => (await client.sendRequest(method, { textDocument: { uri: uri(INV) }, position: position(text, offset), ...extra })) as any[];
  const shown = (l: any) => { const t = readFileSync(fileURLToPath(l.uri), 'utf8').split('\n')[l.range.start.line]; return t.slice(l.range.start.character, l.range.end.character); };
  const rule = text.indexOf('@guard("withinChange"') + 9;
  const [def] = await ask('textDocument/definition', rule);
  assert.equal(def.uri, uri(INV));
  assert.equal(text.split('\n')[def.range.start.line].trim().startsWith('"withinChange"') || text.split('\n')[def.range.start.line].includes('@rule("withinChange"'), true);
  const paid = text.indexOf('self.paid + accepted') + 6, refs = await ask('textDocument/references', paid, { context: { includeDeclaration: true } });
  assert.ok(refs.every(r => shown(r) === 'paid'));
  assert.ok(refs.some(r => r.uri.endsWith('.scenarios.yaml')) && refs.some(r => r.uri.endsWith('invoice.tsp')));
  const hover = await client.sendRequest('textDocument/hover', { textDocument: { uri: uri(INV) }, position: position(text, rule) }) as any;
  assert.match(hover.contents.value, /self\.paid \+ input\.amount/);
});

test('ошибка сценария — в редакторе; файлы проекта не меняются', async () => {
  const before = files(), u = uri(SPEC);
  // сообщений о прежнем тексте может быть несколько: ждём о текущей версии
  const shown = async () => { while (diagnostics.get(u)?.version !== versions.get(SPEC)) await new Promise<void>(ok => waiting.set(u, ok)); return diagnostics.get(u)!.diagnostics; };
  await open(SPEC, original(SPEC).replace('    why: ', '    whyy: '));
  assert.match((await shown())[0].message, /неизвестный ключ «whyy»/);
  await open(SPEC);
  assert.deepEqual(await shown(), []);
  assert.deepEqual(files(), before);
});

// Переименование: правка — на копии проекта; здесь применяем её к текстам и смотрим результат
const renameAt = async (f: string, offset: number, newName: string): Promise<Map<string, string>> => {
  const r = await client.sendRequest('textDocument/rename', { textDocument: { uri: uri(f) }, position: position(original(f), offset), newName }) as any;
  return new Map(Object.entries<any[]>(r.changes).map(([u, edits]) => {
    const file = fileURLToPath(u).slice(dir.length + 1), doc = original(file).split('\n');
    for (const e of [...edits].sort((a, b) => b.range.start.line - a.range.start.line || b.range.start.character - a.range.start.character)) {
      const l = doc[e.range.start.line];
      doc[e.range.start.line] = l.slice(0, e.range.start.character) + e.newText + l.slice(e.range.end.character);
    }
    return [file, doc.join('\n')];
  }));
};
test('переименование: модель, условия, сценарии, профиль и исключения мутаций', async () => {
  await open(INV); await open(SPEC);
  const text = original(INV), before = files();
  const rule = await renameAt(INV, text.indexOf('"withinChange"') + 1, 'smallChange');
  assert.deepEqual([...rule.keys()], [INV]);
  assert.ok(!rule.get(INV)!.includes('withinChange') && rule.get(INV)!.includes('@guard("smallChange", Overpayment)'));
  const command = await renameAt(INV, text.indexOf(' PayByInsurance(') + 1, 'SettleByInsurance');
  assert.match(command.get('profile.yaml')!, /on: Invoice\.SettleByInsurance/);
  assert.ok(command.get(SPEC)!.includes('SettleByInsurance: {') && !command.get(SPEC)!.includes('PayByInsurance:'));
  const main = original('tsp/appointment.tsp'), error = await renameAt('tsp/appointment.tsp', main.indexOf('NotYourPet'), 'PetNotYours');
  assert.ok(error.get('mutations.yaml')!.includes('true:Appointment.Book.@guard.PetNotYours') && !error.get('mutations.yaml')!.includes('NotYourPet'));
  assert.deepEqual(files(), before, 'сам проект сервер не меняет');
});

test('переименование: отказ с причиной', async () => {
  await open(INV);
  const text = original(INV), at = (s: string, n = 0) => { const i = text.indexOf(s); assert.ok(i >= 0, s); return i + n; };
  const no = (offset: number, name: string, why: RegExp) => assert.rejects(renameAt(INV, offset, name), (e: Error) => { assert.match(e.message, why); return true; });
  await no(at('"withinChange"', 1), 'два слова', /нужно имя латиницей/);
  await no(at('"withinChange"', 1), 'coversRest', /не собирается/);
  await no(at('self.paid + accepted', 5), 'settled', /события/);
  await no(at('model Invoice ', 6), 'Bill', /события/);
  await no(text.search(/\bid: string/), 'key', /поле id/);
  // имя перехватит переменная условия: модель собирается и с ним, но @let стал бы элементом списка — молча
  const guard = '@guard("withinChange", Overpayment)';
  await open(INV, text.replace(guard, `@guard("withinChange && self.payments.map(q, q.amount).all(p, p <= self.total + accepted)", Overpayment)`));
  await assert.rejects(client.sendRequest('textDocument/rename', { textDocument: { uri: uri(INV) }, position: position(text, at('"accepted"', 1)), newName: 'p' }) as Promise<any>, /имя «p» уже что-то значит: tsp\/invoice\.tsp/);
  await open(INV);
});

// Полнота на обоих проектах: место вхождения — ровно имя; имя без объявления — только то, что инструменты добавляют сами
function project(path: string) {
  const sources = new Map<string, string>();
  for (const d of ['tsp', 'spec']) for (const f of readdirSync(join(path, d))) if (/\.(tsp|yaml)$/.test(f)) sources.set(`${d}/${f}`, readFileSync(join(path, d, f), 'utf8'));
  const ir = JSON.parse(readFileSync(join(path, 'out/model.ir.json'), 'utf8'));
  return { ir, sources, index: createIndexer(ir, sources) };
}
test('индекс имён: вхождения точны, объявление одно', () => {
  for (const path of [VET, LAB]) {
    const { sources, index } = project(path), all = index.all();
    assert.ok(all.length > 4000);
    const count = new Map<string, number>();
    for (const o of all) {
      if (o.decl) count.set(o.symbol, (count.get(o.symbol) ?? 0) + 1);
      if (!/^(fixture|section):/.test(o.symbol)) assert.equal(sources.get(o.file)!.slice(o.start, o.end), o.symbol.split(/[.:]/).at(-1), `${o.file}@${o.start} ${o.symbol}`);
    }
    assert.deepEqual([...count].filter(([, n]) => n > 1), []);
    const lost = new Set(all.filter(o => !count.has(o.symbol) && o.file.endsWith('.tsp')).map(o => o.symbol));
    assert.deepEqual([...lost].filter(s => !index.declaration(s).length), [], 'в модели у каждого имени есть куда перейти');
  }
});
