// specscript lsp — языковой сервер проекта (протокол LSP по stdin/stdout): то, чего не даёт сервер TypeSpec, —
// внутри условий CEL, опций декораторов и сценариев. Ошибки модели показывает сервер TypeSpec, здесь — только сценарии.
// Ещё запускает сценарии и рисует автомат статусов (editor-run.ts) — по тому же тексту из редактора.
// Ничего не пишет в проект и не запускает его код. Запускается из корня проекта, как все команды.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSourceFile, NodeHost } from '@typespec/compiler';
import {
  CompletionItemKind, createConnection, DiagnosticSeverity, MarkupKind, TextDocuments, TextDocumentSyncKind,
  LSPErrorCodes, MessageType, ResponseError, ShowMessageNotification,                                                                                            
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { compileModel } from './compile-model.js';
import { InputError, reportFor } from './diagnostics.js';
import { createIndexer,                               } from './editor-index.js';
import { LINT_EXCEPTIONS, lintExceptions, lintFindings,              } from './lint-rules.js';
import { oldName, rename, RenameRefused,           } from './editor-rename.js';
                                              
import { createRunner, STATES_CSS, STATES_JS,             } from './editor-run.js';
import { IR_VERSION,                  } from './command-ir.js';
                                   
import { letAnchor } from './lets.js';
import { loadProfile, projectOf } from './rel.js';
import { scenarioDocument } from './scenario-yaml.js';

console.log = console.error;   // stdout занят протоколом
const connection = createConnection(process.stdin, process.stdout);
const documents = new TextDocuments(TextDocument);
const ROOT = realpathSync(process.cwd());
let clientRoot = ROOT;   // тот же каталог, как его называет редактор: проект могли открыть по символической ссылке

const pathOf = (uri        )                     => {   // путь от корня проекта; чужой файл — undefined
  if (!uri.startsWith('file:')) return;
  const path = fileURLToPath(uri), inside = (root        , p        ) => { const r = relative(root, p); return r && !r.startsWith('..') && !isAbsolute(r) ? r : undefined; };
  let p = inside(clientRoot, path);
  if (p === undefined) {
    let dir = dirname(path);
    try { dir = realpathSync(dir); } catch { return; }
    p = inside(ROOT, join(dir, basename(path)));
    if (p !== undefined && path.endsWith(sep + p)) clientRoot = path.slice(0, -p.length - 1);
  }
  return p?.replaceAll('\\', '/');
};
const uriOf = (file        ) => pathToFileURL(resolve(clientRoot, file)).href;

function files()           {
  const out           = [];
  const walk = (dir        ) => {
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
let sources          = new Map(), ir                , index                                              , compiled = '', built = false, runner                    , told                     ;   // built — текст compiled собрался, ir — его модель
const modelText = () => JSON.stringify([...sources].filter(([f]) => f.endsWith('.tsp')));
function current() {
  const open = new Map(documents.all().flatMap(d => { const p = pathOf(d.uri); return p ? [[p, d.getText()]         ] : []; }));
  const next          = new Map();
  for (const f of files()) { try { next.set(f, open.get(f) ?? readFileSync(f, 'utf8')); } catch { /* файл только что удалили */ } }
  if (next.size !== sources.size || [...next].some(([f, t]) => sources.get(f) !== t)) { sources = next; index = runner = undefined; }
  if (!ir) return;
  return index ??= createIndexer(ir, sources);
}

// Модель собирается по тексту из редактора; не собралась — остаётся последняя удачная
let timer                            , compiling = false;
const schedule = () => { clearTimeout(timer); timer = setTimeout(refresh, 300); };
async function refresh() {
  if (compiling) return schedule();
  compiling = true;
  try {
    current();
    const text = modelText();
    if (text !== compiled) {
      const mine = new Map([...sources].map(([f, t]) => [resolve(f), t]));
      const host = { ...NodeHost, readFile: async (p        ) => { const t = mine.get(resolve(p)); return t === undefined ? NodeHost.readFile(p) : createSourceFile(t, p); } };
      const model = await compileModel(reportFor('ir', true), undefined, undefined, host);
      compiled = text;
      built = !!model;
      findings = [];
      if (model) {
        try { findings = lintFindings(model); } catch (e     ) { connection.console.error(`specscript lint: ${e?.message ?? e}`); }
      }
      if (model) { ir = JSON.parse(JSON.stringify(model.ir)); index = runner = undefined; }
    }
    documents.all().forEach(check);
    if (told !== sources) { told = sources; void connection.sendNotification('specscript/changed'); if (machineCommand && client.workspace?.codeLens?.refreshSupport) connection.sendRequest('workspace/codeLens/refresh').catch(() => {}); }
  } catch (e     ) { connection.console.error(`specscript: ${e?.stack ?? e}`); }
  finally { compiling = false; }
}

// модель собрана по тексту, который сейчас в редакторе; false — он не собирается
const BROKEN = 'модель сейчас не собирается — сначала исправьте ошибки в .tsp';
async function settled()                   {
  current();
  for (let i = 0; i < 100 && (compiling || compiled !== modelText()); i++) { if (!compiling) await refresh(); else await new Promise(ok => setTimeout(ok, 100)); current(); }
  return built && compiled === modelText();
}

// Замечания lint — к тексту, по которому собрана модель: у другого текста строки уже не те
let findings            = [];
function remarks(d              , f        ) {
  if (compiled !== modelText() || sources.get(f) !== d.getText()) return;   // придёт сборка — придут и замечания
  let accepted = new Map                ();
  try { accepted = lintExceptions(existsSync(LINT_EXCEPTIONS) ? readFileSync(LINT_EXCEPTIONS, 'utf8') : undefined); } catch { /* об ошибке файла скажет specscript lint */ }
  const lines = d.getText().split('\n');
  connection.sendDiagnostics({ uri: d.uri, version: d.version, diagnostics: findings.filter(x => x.location?.file === f && !accepted.has(x.id)).map(x => {
    const line = x.location .line - 1, character = x.location .column - 1;
    return { severity: x.code === 'lint.label' ? DiagnosticSeverity.Hint : DiagnosticSeverity.Information, source: 'specscript', code: x.code, message: x.message,
      range: { start: { line, character }, end: { line, character: Math.max(character + 1, (lines[line] ?? '').trimEnd().length) } } };
  }) });
}

// Ошибки записи сценариев: YAML, неизвестные ключи, наборы и примеры
function check(d              ) {
  const f = pathOf(d.uri);
  if (f?.endsWith('.tsp')) return remarks(d, f);
  if (!f?.endsWith('.scenarios.yaml')) return;
  const diagnostics               = [];
  try { scenarioDocument(d.getText(), f, { ir }); } catch (e) {
    const at = e instanceof InputError ? e.diagnostic.location : undefined;
    const start           = { line: (at?.line ?? 1) - 1, character: (at?.column ?? 1) - 1 }, line = d.getText({ start, end: { line: start.line + 1, character: 0 } });
    diagnostics.push({ severity: DiagnosticSeverity.Error, source: 'specscript', code: e instanceof InputError ? e.diagnostic.code : undefined,
      message: e instanceof InputError ? e.diagnostic.message : String((e         ).message), range: { start, end: { line: start.line, character: start.character + Math.max(1, line.trimEnd().length) } } });
  }
  connection.sendDiagnostics({ uri: d.uri, version: d.version, diagnostics });
}

const KIND                                             = {
  field: CompletionItemKind.Field, relation: CompletionItemKind.Reference, variable: CompletionItemKind.Variable, rule: CompletionItemKind.Constant, let: CompletionItemKind.Variable,
  function: CompletionItemKind.Function, value: CompletionItemKind.EnumMember, type: CompletionItemKind.Class, command: CompletionItemKind.Method, key: CompletionItemKind.Property,
};
const ORDER                   = ['let', 'rule', 'field', 'value', 'variable', 'relation', 'command', 'type', 'key', 'function'];

// место запроса: файл проекта, индекс и смещение в тексте
function place(uri        , position          ) {
  const file = pathOf(uri), ix = current(), text = file ? sources.get(file) : undefined;
  if (!file || !ix || text === undefined) return;
  const doc = TextDocument.create(uri, '', 0, text);
  return { file, ix, doc, offset: doc.offsetAt(position) };
}
const range = (doc              , o                                ) => ({ start: doc.positionAt(o.start), end: doc.positionAt(o.end) });
function locations(list              )             {
  const docs = new Map                      ();
  return list.map(o => {
    if (!docs.has(o.file)) docs.set(o.file, TextDocument.create(uriOf(o.file), '', 0, sources.get(o.file) ));
    return { uri: uriOf(o.file), range: range(docs.get(o.file) , o) };
  });
}

let client                     = {}, machineCommand                    ;   // команда редактора, открывающая автомат: без неё ссылки над агрегатами не показываем
connection.onInitialize(p => {
  client = p.capabilities;
  machineCommand = p.initializationOptions?.machineCommand;
  // до первой сборки — модель прошлого запуска инструментов: подсказки есть и в проекте, который сейчас не собирается
  try { const last = JSON.parse(readFileSync('out/model.ir.json', 'utf8')); if (last.irVersion === IR_VERSION) ir = last; } catch { /* ещё не собирали */ }
  return { serverInfo: { name: 'specscript' }, capabilities: {
    textDocumentSync: TextDocumentSyncKind.Incremental,
    completionProvider: { triggerCharacters: ['.', "'", '"'] },
    definitionProvider: true, referencesProvider: true, hoverProvider: true, renameProvider: { prepareProvider: true },
    ...(machineCommand ? { codeLensProvider: {} } : {}),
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
    ...(o.symbol && p.ix.describe(o.symbol) ? { documentation: { kind: MarkupKind.Markdown, value: p.ix.describe(o.symbol)  } } : {}),
    textEdit: { range: range(p.doc, { start: r.from, end: p.offset }), newText: o.label },
  }));
});
connection.onDefinition(({ textDocument, position }) => {
  const p = place(textDocument.uri, position), o = p?.ix.at(p.file, p.offset);
  return o ? locations(p .ix.declaration(o.symbol)) : null;
});
connection.onReferences(({ textDocument, position, context }) => {
  const p = place(textDocument.uri, position), o = p?.ix.at(p.file, p.offset);
  return o ? locations(p .ix.all().filter(x => x.symbol === o.symbol && (context.includeDeclaration || !x.decl))) : null;
});
connection.onHover(({ textDocument, position }) => {
  const p = place(textDocument.uri, position), o = p?.ix.at(p.file, p.offset), value = o && p .ix.describe(o.symbol);
  return value ? { contents: { kind: MarkupKind.Markdown, value }, range: range(p .doc, o) } : null;
});

// ---------- переименование: правка проверяется на копии проекта (editor-rename.ts) ----------
connection.onPrepareRename(({ textDocument, position }) => {
  const p = place(textDocument.uri, position), o = p?.ix.at(p.file, p.offset);
  return o ? { range: range(p .doc, o), placeholder: oldName(o.symbol) } : null;
});
connection.onRenameRequest(async ({ textDocument, position, newName })                                                => {
  const refused = (message        ) => new ResponseError(LSPErrorCodes.RequestFailed, message);
  const p = place(textDocument.uri, position), o = p?.ix.at(p.file, p.offset);
  if (!p || !o) return null;
  if (!await settled() || !ir) return refused(BROKEN);
  const open = (f        ) => documents.all().find(d => pathOf(d.uri) === f);
  const read = (f        ) => open(f)?.getText() ?? (existsSync(f) ? readFileSync(f, 'utf8') : undefined);
  let r;
  // индекс и символ — по модели этого же текста, а не по той, что была при нажатии
  const ix = current() , symbol = ix.at(p.file, p.offset)?.symbol;
  if (symbol !== o.symbol || sources.get(p.file) !== p.doc.getText()) return refused('текст изменился — повторите переименование');
  const now = sources;
  try { r = await rename(ir, now, ix, symbol, newName.trim(), read); }
  catch (e) { if (e instanceof RenameRefused) return refused(e.message); throw e; }
  current();
  if (sources !== now || r.edits.some(e => !now.has(e.file) && (read(e.file) ?? '').slice(e.start, e.end) === '')) return refused('текст изменился — повторите переименование');
  const byFile = new Map                ();
  for (const e of r.edits) byFile.set(e.file, [...(byFile.get(e.file) ?? []), e]);
  // контракт (колонки, API, события, impl/): редактор показывает правку до применения
  const annotate = r.contract && !!client.workspace?.workspaceEdit?.changeAnnotationSupport, id = 'specscript.contract';
  const changes = [...byFile].map(([f, list]) => {
    const doc = TextDocument.create(uriOf(f), '', 0, now.get(f) ?? read(f) );
    return { textDocument: { uri: uriOf(f), version: open(f)?.version ?? null }, edits: list.map(e => ({ range: range(doc, e), newText: e.text, ...(annotate ? { annotationId: id } : {}) })) };
  });
  if (r.contract) void connection.sendNotification(ShowMessageNotification.type, { type: MessageType.Warning, message: `«${oldName(symbol)}» → «${newName.trim()}» меняет контракт: API, события, имена в Go; у полей и видов — ещё и базу. После применения: specscript gen; для миграции — решение в next.yaml: rename для поля и вида, enum для значения перечисления.${
    r.mentions.length ? ` Старое имя может встречаться и здесь, поправьте сами: ${r.mentions.slice(0, 8).join(', ')}${r.mentions.length > 8 ? ` и ещё ${r.mentions.length - 8}` : ''}.` : ''}` });
  if (!client.workspace?.workspaceEdit?.documentChanges) return { changes: Object.fromEntries(changes.map(c => [c.textDocument.uri, c.edits.map(({ range, newText }) => ({ range, newText }))])) };
  return { documentChanges: changes, ...(annotate ? { changeAnnotations: { [id]: { label: 'Меняет контракт', needsConfirmation: true, description: 'колонки, API, события, код impl/' } } } : {}) };
});

// ---------- запуск сценариев и автомат статусов (editor-run.ts): запросы расширения, описаны в docs/editor.md ----------
const scenarioTexts = () => new Map([...sources].filter(([f]) => f.endsWith('.scenarios.yaml')));
const running = () => runner ??= createRunner(ir , scenarioTexts());
// место модели или сценария — от точки до конца строки
const pointAt = (p             )           => {
  const line = (sources.get(p.file) ?? '').split('\n')[p.line - 1] ?? '';
  return { uri: uriOf(p.file), range: { start: { line: p.line - 1, character: p.column - 1 }, end: { line: p.line - 1, character: Math.max(p.column, line.trimEnd().length) } } };
};
connection.onRequest('specscript/scenarios', () => {
  current();
  if (!ir) return [];
  return running().list().map(f => ({ uri: uriOf(f.file), title: f.title, error: f.error, scenarios: f.scenarios.map(({ point, ...s }) => ({ ...s, range: pointAt(point).range })) }));
});
connection.onRequest('specscript/run', async (p                                ) => {
  if (!await settled()) return { problem: BROKEN };
  const { results, errors } = running().check(p?.ids);
  return { results: results.map(r => ({ ...r, errors: r.errors.map(e => ({ message: e.message, ...(e.point ? { location: pointAt(e.point) } : {}) })) })), errors };
});

const aggregateOf = (symbol        ) => { const x = /^(?:type|member|rel|let|op|rule):(\w+)/.exec(symbol)?.[1]; return x && ir .aggregates[x] ? x : undefined; };
// агрегат под курсором; иначе — чьё объявление (в сценарии — чья команда или запись) последним стоит выше
function aggregateAt(uri        , position          )                     {
  const p = place(uri, position), here = p?.ix.at(p.file, p.offset), own = here && aggregateOf(here.symbol);
  if (!p || own) return own;
  const above = p.ix.file(p.file).occurrences.filter(o => o.start <= p.offset && (o.decl || !p.file.endsWith('.tsp')) && aggregateOf(o.symbol)).sort((a, b) => b.start - a.start)[0];
  return above && aggregateOf(above.symbol);
}
connection.onRequest('specscript/machine', async (p                                                                             ) => {
  const fresh = await settled(), ix = current();
  if (!ix || !ir) return null;
  const aggregate = p.aggregate ?? (p.textDocument && p.position && aggregateAt(p.textDocument.uri, p.position));
  if (!aggregate || !Object.hasOwn(ir.aggregates, aggregate)) return null;
  const { title, body, anchors, failed } = running().machine(aggregate);
  // ссылки страницы → места в файлах; команду называет data-op карточки, а «#cancel» без неё — своего агрегата
  const links                           = {}, declared = new Map(ix.all().filter(o => o.decl).map(o => [o.symbol, o]));
  const link = (href        , symbol        ) => { const o = declared.get(symbol) ?? (body.includes(href) ? ix.declaration(symbol)[0] : undefined); if (o) links[href] = locations([o])[0]; };
  for (const [an, a] of Object.entries     (ir.aggregates)) for (const c of Object.keys(a.commands)) {
    link(`${an}.${c}`, `op:${an}.${c}`);
    if (an === aggregate) link(`#${c.toLowerCase()}`, `op:${an}.${c}`);
    for (const l of Object.keys(a.commands[c].lets ?? {})) link(`#${letAnchor(an, c, l)}`, `let:${an}.${c}.${l}`);
  }
  for (const [an, a] of Object.entries     (ir.aggregates)) for (const r of Object.keys(a.rules ?? {})) link(`#rule-${an}-${r}`.toLowerCase(), `rule:${an}.${r}`);
  for (const [a, point] of anchors) if (body.includes(`#${a}`)) links[`scenarios.html#${a}`] = pointAt(point);
  const notes = [...(fresh ? [] : ['Модель сейчас не собирается — показана последняя удачная.']), ...(failed ? [`Не прошло сценариев: ${failed}. Они не считаются примерами переходов.`] : [])];
  return { aggregate, title, notes, body, css: STATES_CSS, js: STATES_JS, links };
});
connection.onCodeLens(({ textDocument }) => {
  const file = pathOf(textDocument.uri), ix = current();
  if (!machineCommand || !file?.endsWith('.tsp') || !ix) return null;
  const doc = TextDocument.create(textDocument.uri, '', 0, sources.get(file) ?? '');
  return ix.file(file).occurrences.filter(o => o.decl && o.symbol.startsWith('type:') && aggregateOf(o.symbol))
    .map(o => ({ range: range(doc, o), command: { title: 'Автомат статусов', command: machineCommand , arguments: [textDocument.uri, aggregateOf(o.symbol)] } }));
});

documents.listen(connection);
connection.listen();
