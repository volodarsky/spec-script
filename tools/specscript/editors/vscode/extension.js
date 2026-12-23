// Расширение VS Code: на каждый проект SpecScript (каталог с profile.yaml, где установлены инструменты) — свой сервер
// `specscript lsp` той версии, что стоит в проекте. Запускается, когда открыт первый файл проекта или панель тестов.
// Сценарии и автомат считает сервер (specscript/run, specscript/machine), здесь — только показ: tests.js и machine.js.
const vscode = require('vscode');
const { existsSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { LanguageClient, RenameRequest, TransportKind } = require('vscode-languageclient/node');

const { createTests } = require('./tests.js');
const { createMachines } = require('./machine.js');

const clients = new Map();   // корень проекта -> LanguageClient
let output, tests, machines;
const renames = new Map();   // корень проекта -> регистрация переименования

// VS Code отдаёт переименование последнему зарегистрированному поставщику, а отказ передаёт следующему. Следующий —
// TypeSpec: он переименует только .tsp вне строк, условия и сценарии останутся со старым именем. Поэтому наш поставщик
// регистрируется заново при смене редактора (TypeSpec мог запуститься позже), а отказ показывает сам и правку не отдаёт.
function claimRename(document) {
  const root = document && projectOf(document.uri), client = root && clients.get(root);
  if (!client?.isRunning()) return;
  const provider = client.getFeature(RenameRequest.method)?.getProvider(document);
  if (!provider) return;
  renames.get(root)?.dispose();
  renames.set(root, vscode.languages.registerRenameProvider({ scheme: 'file', pattern: new vscode.RelativePattern(vscode.Uri.file(root), FILES) }, provider));
}
const FILES = '{**/*.tsp,**/*.scenarios.yaml,profile.yaml,mutations.yaml}';
const middleware = {
  provideRenameEdits: async (document, position, name, token, next) => {
    try { return await next(document, position, name, token); }
    catch (e) { vscode.window.showErrorMessage(`Не переименовано: ${e.message}`); return new vscode.WorkspaceEdit(); }
  },
};

const tools = root => ['bin/specscript.js', 'bin/specscript.ts'].map(f => join(root, 'node_modules/@specdev/specscript', f)).find(existsSync);

// ближайший вверх каталог с profile.yaml внутри открытой папки
function projectOf(uri) {
  const folder = vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath;
  if (uri.scheme !== 'file' || !folder) return;
  for (let dir = dirname(uri.fsPath); dir.startsWith(folder); dir = dirname(dir)) {
    if (existsSync(join(dir, 'profile.yaml')) && tools(dir)) return dir;
    if (dir === dirname(dir)) return;
  }
}

function start(document) {
  if (!/\.tsp$|\.scenarios\.yaml$/.test(document.uri.path)) return;
  const root = projectOf(document.uri);
  if (root) startAt(root);
}
function startAt(root) {
  if (clients.has(root)) return;
  const command = vscode.workspace.getConfiguration('specscript').get('nodePath') || 'node';
  const base = vscode.Uri.file(root), watch = glob => vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(base, glob));
  const client = new LanguageClient('specscript', `SpecScript: ${vscode.workspace.asRelativePath(root)}`,
    { command, args: [tools(root), 'lsp'], transport: TransportKind.stdio, options: { cwd: root } },
    // фильтр — в форме протокола (baseUri): vscode.RelativePattern клиент здесь не принимает
    { documentSelector: [{ scheme: 'file', pattern: { baseUri: base.toString(), pattern: FILES } }], outputChannel: output, middleware, initializationOptions: { machineCommand: 'specscript.machine' },
      synchronize: { fileEvents: watch(FILES) } });
  clients.set(root, client);
  client.onNotification('specscript/changed', () => { void tests.refresh(root); machines.refresh(root); });
  client.start().then(() => claimRename(vscode.window.activeTextEditor?.document)).catch(e => { clients.delete(root); vscode.window.showErrorMessage(`SpecScript: сервер не запустился (${command}): ${e.message}`); });
}

const stop = async () => { const all = [...clients.values()]; clients.clear(); renames.forEach(r => r.dispose()); renames.clear(); tests?.clear(); await Promise.allSettled(all.map(c => c.dispose())); };
const startAll = () => vscode.workspace.textDocuments.forEach(start);
// проекты рабочей папки, даже если их файлы не открыты: сценарии нужны панели тестов
async function startProjects() {
  for (const uri of await vscode.workspace.findFiles('**/profile.yaml', '**/node_modules/**')) if (projectOf(uri) === dirname(uri.fsPath)) startAt(dirname(uri.fsPath));
}

exports.activate = context => {
  output = vscode.window.createOutputChannel('SpecScript', { log: true });
  context.subscriptions.push(output, vscode.workspace.onDidOpenTextDocument(start), vscode.window.onDidChangeActiveTextEditor(e => claimRename(e?.document)),
    vscode.commands.registerCommand('specscript.restart', async () => { await stop(); startAll(); }));
  tests = createTests(clients, startProjects);
  machines = createMachines(clients, projectOf);
  context.subscriptions.push(tests, machines, vscode.commands.registerCommand('specscript.machine', machines.open));
  startAll();
  return { tests, machines };   // для проверки расширения (test/suite.js)
};
exports.deactivate = stop;
