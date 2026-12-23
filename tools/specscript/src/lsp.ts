// specscript lsp — языковой сервер проекта (протокол LSP по stdin/stdout): то, чего не даёт сервер TypeSpec, —
// внутри условий CEL, опций декораторов и сценариев. Ошибки модели показывает сервер TypeSpec, здесь — только сценарии.
// Ничего не пишет в проект и не запускает его код. Запускается из корня проекта, как все команды.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSourceFile, NodeHost } from '@typespec/compiler';
import {
  CompletionItemKind, createConnection, DiagnosticSeverity, MarkupKind, TextDocuments, TextDocumentSyncKind,
  LSPErrorCodes, MessageType, ResponseError, ShowMessageNotification, type ClientCapabilities, type Diagnostic, type Location, type Position, type WorkspaceEdit,
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { compileModel } from './compile-model.ts';
import { InputError, reportFor } from './diagnostics.ts';
import { createIndexer, type Occurrence, type Sources } from './editor-index.ts';
import { oldName, rename, RenameRefused, type Edit } from './editor-rename.ts';
import type { Option } from './editor-cel.ts';
import { IR_VERSION } from './command-ir.ts';
import type { IR } from './lib.ts';
import { loadProfile, projectOf } from './rel.ts';
import { scenarioDocument } from './scenario-yaml.ts';

console.log = console.error;   // stdout занят протоколом
const connection = createConnection(process.stdin, process.stdout);
const documents = new TextDocuments(TextDocument);
const ROOT = realpathSync(process.cwd());
let clientRoot = ROOT;   // тот же каталог, как его называет редактор: проект могли открыть по символической ссылке

const pathOf = (uri: string): string | undefined => {   // путь от корня проекта; чужой файл — undefined
  if (!uri.startsWith('file:')) return;
  const path = fileURLToPath(uri), inside = (root: string, p: string) => { const r = relative(root, p); return r && !r.startsWith('..') && !isAbsolute(r) ? r : undefined; };
  let p = inside(clientRoot, path);
  if (p === undefined) {
    let dir = dirname(path);
    try { dir = realpathSync(dir); } catch { return; }
    p = inside(ROOT, join(dir, basename(path)));
    if (p !== undefined && path.endsWith(sep + p)) clientRoot = path.slice(0, -p.length - 1);
  }
  return p?.replaceAll('\\', '/');
};
const uriOf = (file: string) => pathToFileURL(resolve(clientRoot, file)).href;

function files(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name).replaceAll('\\', '/');
      if (e.isDirectory()) { if (!['node_modules', 'out', 'go', 'web'].includes(e.name) && !e.name.startsWith('.')) walk(p); } else if (e.name.endsWith('.tsp')) out.push(p);
    }
  };
  let main = 'tsp/main.tsp';
  try { main = projectOf(loadProfile()).main; } catch { /* профиль с ошибкой: о ней скажет specscript check */ }
  walk(dirname(main));
  if (existsSync('spec')) out.push(...readdirSync('spec').filter(f => f.endsWith('.scenarios.yaml')).sort().map(f => `spec/${f}`));
  return out;
}

// Текущий текст: открытый в редакторе, иначе с диска. Тот же набор — тот же индекс.
let sources: Sources = new Map(), ir: IR | undefined, index: ReturnType<typeof createIndexer> | undefined, compiled = '', built = false;   // built — текст compiled собрался, ir — его модель
const modelText = () => JSON.stringify([...sources].filter(([f]) => f.endsWith('.tsp')));
function current() {
  const open = new Map(documents.all().flatMap(d => { const p = pathOf(d.uri); return p ? [[p, d.getText()] as const] : []; }));
  const next: Sources = new Map();
  for (const f of files()) { try { next.set(f, open.get(f) ?? readFileSync(f, 'utf8')); } catch { /* файл только что удалили */ } }
  if (next.size !== sources.size || [...next].some(([f, t]) => sources.get(f) !== t)) { sources = next; index = undefined; }
  if (!ir) return;
  return index ??= createIndexer(ir, sources);
}

// Модель собирается по тексту из редактора; не собралась — остаётся последняя удачная
let timer: NodeJS.Timeout | undefined, compiling = false;
const schedule = () => { clearTimeout(timer); timer = setTimeout(refresh, 300); };
async function refresh() {
  if (compiling) return schedule();
  compiling = true;
  try {
    current();
    const text = modelText();
    if (text !== compiled) {
      const mine = new Map([...sources].map(([f, t]) => [resolve(f), t]));
      const host = { ...NodeHost, readFile: async (p: string) => { const t = mine.get(resolve(p)); return t === undefined ? NodeHost.readFile(p) : createSourceFile(t, p); } };
      const model = await compileModel(reportFor('ir', true), undefined, undefined, host);
      compiled = text;
      built = !!model;
      if (model) { ir = JSON.parse(JSON.stringify(model.ir)); index = undefined; }
    }
    documents.all().forEach(check);
  } catch (e: any) { connection.console.error(`specscript: ${e?.stack ?? e}`); }
  finally { compiling = false; }
}

// Ошибки записи сценариев: YAML, неизвестные ключи, наборы и примеры
function check(d: TextDocument) {
  const f = pathOf(d.uri);
  if (!f?.endsWith('.scenarios.yaml')) return;
  const diagnostics: Diagnostic[] = [];
  try { scenarioDocument(d.getText(), f, { ir }); } catch (e) {
    const at = e instanceof InputError ? e.diagnostic.location : undefined;
    const start: Position = { line: (at?.line ?? 1) - 1, character: (at?.column ?? 1) - 1 }, line = d.getText({ start, end: { line: start.line + 1, character: 0 } });
    diagnostics.push({ severity: DiagnosticSeverity.Error, source: 'specscript', code: e instanceof InputError ? e.diagnostic.code : undefined,
      message: e instanceof InputError ? e.diagnostic.message : String((e as Error).message), range: { start, end: { line: start.line, character: start.character + Math.max(1, line.trimEnd().length) } } });
  }
  connection.sendDiagnostics({ uri: d.uri, version: d.version, diagnostics });
}

const KIND: Record<Option['kind'], CompletionItemKind> = {
  field: CompletionItemKind.Field, relation: CompletionItemKind.Reference, variable: CompletionItemKind.Variable, rule: CompletionItemKind.Constant, let: CompletionItemKind.Variable,
  function: CompletionItemKind.Function, value: CompletionItemKind.EnumMember, type: CompletionItemKind.Class, command: CompletionItemKind.Method, key: CompletionItemKind.Property,
};
const ORDER: Option['kind'][] = ['let', 'rule', 'field', 'value', 'variable', 'relation', 'command', 'type', 'key', 'function'];

// место запроса: файл проекта, индекс и смещение в тексте
function place(uri: string, position: Position) {
  const file = pathOf(uri), ix = current(), text = file ? sources.get(file) : undefined;
  if (!file || !ix || text === undefined) return;
  const doc = TextDocument.create(uri, '', 0, text);
  return { file, ix, doc, offset: doc.offsetAt(position) };
}
const range = (doc: TextDocument, o: { start: number; end: number }) => ({ start: doc.positionAt(o.start), end: doc.positionAt(o.end) });
function locations(list: Occurrence[]): Location[] {
  const docs = new Map<string, TextDocument>();
  return list.map(o => {
    if (!docs.has(o.file)) docs.set(o.file, TextDocument.create(uriOf(o.file), '', 0, sources.get(o.file)!));
    return { uri: uriOf(o.file), range: range(docs.get(o.file)!, o) };
  });
}

let client: ClientCapabilities = {};
connection.onInitialize(p => {
  client = p.capabilities;
  // до первой сборки — модель прошлого запуска инструментов: подсказки есть и в проекте, который сейчас не собирается
  try { const last = JSON.parse(readFileSync('out/model.ir.json', 'utf8')); if (last.irVersion === IR_VERSION) ir = last; } catch { /* ещё не собирали */ }
  return { serverInfo: { name: 'specscript' }, capabilities: {
    textDocumentSync: TextDocumentSyncKind.Incremental,
    completionProvider: { triggerCharacters: ['.', "'", '"'] },
    definitionProvider: true, referencesProvider: true, hoverProvider: true, renameProvider: { prepareProvider: true },
  } };
});
connection.onInitialized(() => { void refresh(); });
documents.onDidChangeContent(schedule);
documents.onDidClose(e => { connection.sendDiagnostics({ uri: e.document.uri, diagnostics: [] }); schedule(); });
connection.onDidChangeWatchedFiles(schedule);

connection.onCompletion(({ textDocument, position }) => {
  const p = place(textDocument.uri, position), r = p?.ix.complete(p.file, p.offset);
  if (!p || !r) return null;
  return r.options.map(o => ({
    label: o.label, kind: KIND[o.kind], detail: o.detail, sortText: `${ORDER.indexOf(o.kind)}${o.label}`,
    ...(o.symbol && p.ix.describe(o.symbol) ? { documentation: { kind: MarkupKind.Markdown, value: p.ix.describe(o.symbol)! } } : {}),
    textEdit: { range: range(p.doc, { start: r.from, end: p.offset }), newText: o.label },
  }));
});
connection.onDefinition(({ textDocument, position }) => {
  const p = place(textDocument.uri, position), o = p?.ix.at(p.file, p.offset);
  return o ? locations(p!.ix.declaration(o.symbol)) : null;
});
connection.onReferences(({ textDocument, position, context }) => {
  const p = place(textDocument.uri, position), o = p?.ix.at(p.file, p.offset);
  return o ? locations(p!.ix.all().filter(x => x.symbol === o.symbol && (context.includeDeclaration || !x.decl))) : null;
});
connection.onHover(({ textDocument, position }) => {
  const p = place(textDocument.uri, position), o = p?.ix.at(p.file, p.offset), value = o && p!.ix.describe(o.symbol);
  return value ? { contents: { kind: MarkupKind.Markdown, value }, range: range(p!.doc, o) } : null;
});

// ---------- переименование: правка проверяется на копии проекта (editor-rename.ts) ----------
connection.onPrepareRename(({ textDocument, position }) => {
  const p = place(textDocument.uri, position), o = p?.ix.at(p.file, p.offset);
  return o ? { range: range(p!.doc, o), placeholder: oldName(o.symbol) } : null;
});
connection.onRenameRequest(async ({ textDocument, position, newName }): Promise<WorkspaceEdit | ResponseError | null> => {
  const refused = (message: string) => new ResponseError(LSPErrorCodes.RequestFailed, message);
  const p = place(textDocument.uri, position), o = p?.ix.at(p.file, p.offset);
  if (!p || !o) return null;
  for (let i = 0; i < 100 && (compiling || compiled !== modelText()); i++) { if (!compiling) await refresh(); else await new Promise(ok => setTimeout(ok, 100)); current(); }
  if (!built || !ir) return refused('модель сейчас не собирается — сначала исправьте ошибки в .tsp');
  const open = (f: string) => documents.all().find(d => pathOf(d.uri) === f);
  const read = (f: string) => open(f)?.getText() ?? (existsSync(f) ? readFileSync(f, 'utf8') : undefined);
  let r;
  // индекс и символ — по модели этого же текста, а не по той, что была при нажатии
  const ix = current()!, symbol = ix.at(p.file, p.offset)?.symbol;
  if (symbol !== o.symbol || sources.get(p.file) !== p.doc.getText()) return refused('текст изменился — повторите переименование');
  const now = sources;
  try { r = await rename(ir, now, ix, symbol, newName.trim(), read); }
  catch (e) { if (e instanceof RenameRefused) return refused(e.message); throw e; }
  current();
  if (sources !== now || r.edits.some(e => !now.has(e.file) && (read(e.file) ?? '').slice(e.start, e.end) === '')) return refused('текст изменился — повторите переименование');
  const byFile = new Map<string, Edit[]>();
  for (const e of r.edits) byFile.set(e.file, [...(byFile.get(e.file) ?? []), e]);
  // контракт (колонки, API, события, impl/): редактор показывает правку до применения
  const annotate = r.contract && !!client.workspace?.workspaceEdit?.changeAnnotationSupport, id = 'specscript.contract';
  const changes = [...byFile].map(([f, list]) => {
    const doc = TextDocument.create(uriOf(f), '', 0, now.get(f) ?? read(f)!);
    return { textDocument: { uri: uriOf(f), version: open(f)?.version ?? null }, edits: list.map(e => ({ range: range(doc, e), newText: e.text, ...(annotate ? { annotationId: id } : {}) })) };
  });
  if (r.contract) void connection.sendNotification(ShowMessageNotification.type, { type: MessageType.Warning, message: `«${oldName(symbol)}» → «${newName.trim()}» меняет контракт: API, события, имена в Go; у полей и видов — ещё и базу. После применения: specscript gen; для миграции — решение в next.yaml: rename для поля и вида, enum для значения перечисления.${
    r.mentions.length ? ` Старое имя может встречаться и здесь, поправьте сами: ${r.mentions.slice(0, 8).join(', ')}${r.mentions.length > 8 ? ` и ещё ${r.mentions.length - 8}` : ''}.` : ''}` });
  if (!client.workspace?.workspaceEdit?.documentChanges) return { changes: Object.fromEntries(changes.map(c => [c.textDocument.uri, c.edits.map(({ range, newText }) => ({ range, newText }))])) };
  return { documentChanges: changes, ...(annotate ? { changeAnnotations: { [id]: { label: 'Меняет контракт', needsConfirmation: true, description: 'колонки, API, события, код impl/' } } } : {}) };
});

documents.listen(connection);
connection.listen();
