// Расширение VS Code: на каждый проект SpecScript (каталог с profile.yaml, где установлены инструменты) — свой сервер
// `specscript lsp` той версии, что стоит в проекте. Запускается, когда открыт первый файл проекта.
const vscode = require('vscode');
const { existsSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { LanguageClient, TransportKind } = require('vscode-languageclient/node');

const clients = new Map();   // корень проекта -> LanguageClient
let output;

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
  if (!root || clients.has(root)) return;
  const command = vscode.workspace.getConfiguration('specscript').get('nodePath') || 'node';
  const base = vscode.Uri.file(root), files = '**/*.{tsp,scenarios.yaml}', watch = glob => vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(base, glob));
  const client = new LanguageClient('specscript', `SpecScript: ${vscode.workspace.asRelativePath(root)}`,
    { command, args: [tools(root), 'lsp'], transport: TransportKind.stdio, options: { cwd: root } },
    // фильтр — в форме протокола (baseUri): vscode.RelativePattern клиент здесь не принимает
    { documentSelector: [{ scheme: 'file', pattern: { baseUri: base.toString(), pattern: files } }], outputChannel: output,
      synchronize: { fileEvents: [watch(files), watch('profile.yaml')] } });
  clients.set(root, client);
  client.start().catch(e => { clients.delete(root); vscode.window.showErrorMessage(`SpecScript: сервер не запустился (${command}): ${e.message}`); });
}

const stop = async () => { const all = [...clients.values()]; clients.clear(); await Promise.allSettled(all.map(c => c.dispose())); };
const startAll = () => vscode.workspace.textDocuments.forEach(start);

exports.activate = context => {
  output = vscode.window.createOutputChannel('SpecScript', { log: true });
  context.subscriptions.push(output, vscode.workspace.onDidOpenTextDocument(start),
    vscode.commands.registerCommand('specscript.restart', async () => { await stop(); startAll(); }));
  startAll();
};
exports.deactivate = stop;
