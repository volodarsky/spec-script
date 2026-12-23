// Сценарии проекта в панели тестов VS Code: список и итог — от сервера, по тексту из редактора (в том числе не сохранённому).
const vscode = require('vscode');

const range = r => new vscode.Range(r.start.line, r.start.character, r.end.line, r.end.character);
const location = l => new vscode.Location(vscode.Uri.parse(l.uri), range(l.range));

exports.createTests = (clients, startProjects) => {
  const controller = vscode.tests.createTestController('specscript', 'Сценарии SpecScript');
  const rootOf = new Map();   // файл сценариев -> корень проекта
  controller.resolveHandler = item => (item ? undefined : startProjects());
  controller.refreshHandler = async () => { await startProjects(); await Promise.all([...clients.keys()].map(refresh)); };

  async function refresh(root) {
    const client = clients.get(root);
    if (!client?.isRunning()) return;
    let files;
    try { files = await client.sendRequest('specscript/scenarios'); } catch { return; }   // инструменты проекта старше 1.26 или сервер остановлен
    if (clients.get(root) !== client) return;
    const seen = new Set(files.map(f => vscode.Uri.parse(f.uri).toString()));
    for (const [uri, r] of rootOf) if (r === root && !seen.has(uri)) { controller.items.delete(uri); rootOf.delete(uri); }
    for (const f of files) {
      const uri = vscode.Uri.parse(f.uri), id = uri.toString();
      const file = controller.items.get(id) ?? controller.createTestItem(id, f.title, uri);
      file.error = f.error;
      // файл с ошибкой записи — прежний список: сценарии вернутся, когда её исправят
      if (!f.error) {
        file.label = f.title;
        file.description = uri.path.split('/').pop();
        file.children.replace(f.scenarios.map((s, i) => {
          const item = file.children.get(s.id) ?? controller.createTestItem(s.id, s.title, uri);
          Object.assign(item, { label: s.title, description: s.id, range: range(s.range), sortText: String(i).padStart(6, '0') });
          return item;
        }));
      }
      rootOf.set(id, root);
      controller.items.add(file);
    }
  }

  async function run(request, token) {
    const run = controller.createTestRun(request), wanted = new Map(), skip = new Set(request.exclude ?? []), done = [];
    const add = item => { if (skip.has(item)) return; if (item.children.size || !item.parent) item.children.forEach(add); else { const root = rootOf.get(item.parent.id); if (!wanted.has(root)) wanted.set(root, new Map()); wanted.get(root).set(item.id, item); } };
    if (request.include) request.include.forEach(add); else controller.items.forEach(add);
    const say = text => run.appendOutput(`${text}\n`.replace(/\r?\n/g, '\r\n'));
    try {
      for (const [root, items] of wanted) {
        if (token?.isCancellationRequested) break;
        items.forEach(i => run.started(i));
        const fail = message => items.forEach(i => run.errored(i, new vscode.TestMessage(message)));
        let r;
        try { r = await clients.get(root).sendRequest('specscript/run', { ids: [...items.keys()] }); } catch (e) { fail(`SpecScript: ${e.message}`); continue; }
        if (r.problem) { fail(r.problem); say(`✖ ${r.problem}`); continue; }
        for (const e of r.errors) say(`✖ ${e}`);
        if (r.errors.length) vscode.window.showWarningMessage(`SpecScript: ошибки вне выбранных сценариев — ${r.errors[0]}${r.errors.length > 1 ? ` (и ещё ${r.errors.length - 1})` : ''}`);
        for (const x of r.results) {
          const item = items.get(x.id);
          items.delete(x.id);
          run.appendOutput(`${x.output}\n\n`.replace(/\r?\n/g, '\r\n'), undefined, item);
          if (x.ok) run.passed(item);
          else run.failed(item, x.errors.map(e => Object.assign(new vscode.TestMessage(e.message), { location: e.location ? location(e.location) : new vscode.Location(item.uri, item.range) })));
          done.push(x);
        }
        fail('сценария в тексте сейчас нет: файл изменился или не читается');   // остались те, о ком сервер не ответил
      }
    } finally { run.end(); }
    return done;
  }
  controller.createRunProfile('Проверить', vscode.TestRunProfileKind.Run, run, true);
  return { refresh, run, controller, clear: () => { controller.items.replace([]); rootOf.clear(); }, dispose: () => controller.dispose() };
};
