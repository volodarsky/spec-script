// Выполняется внутри VS Code (test/run.sh): расширение, сервер проекта и расширение TypeSpec вместе.
const vscode = require('vscode');
const assert = require('node:assert/strict');
const { join } = require('node:path');

const wait = async (what, fn) => { let last; for (let i = 0; i < 100; i++) { last = await fn(); if (last) return last; await new Promise(r => setTimeout(r, 300)); } throw new Error(`не дождались: ${what}`); };
const extension = () => vscode.extensions.getExtension('specdev.specscript-vscode').activate();
exports.run = async () => {
  const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const doc = await vscode.workspace.openTextDocument(join(root, 'tsp/invoice.tsp')), editor = await vscode.window.showTextDocument(doc);
  const text = doc.getText(), at = (s, n) => doc.positionAt(text.indexOf(s) + n);
  assert.equal(doc.languageId, 'typespec');
  const rule = at('@guard("withinChange"', 9);
  const places = await wait('переход', async () => { const l = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, rule); return l?.length && l; });
  assert.equal(places.length, 1);
  const range = places[0].range ?? places[0].targetRange;
  assert.equal(doc.getText(range), 'withinChange');
  assert.ok(range.start.line < rule.line);
  // поле — из модели (объявление знают оба сервера), условий и сценариев
  const refs = await vscode.commands.executeCommand('vscode.executeReferenceProvider', doc.uri, at('self.paid + accepted', 6));
  assert.ok(refs.some(r => r.uri.path.endsWith('.scenarios.yaml')) && refs.some(r => r.uri.path.endsWith('.tsp')), 'использования');
  // недописанное условие
  const end = at('@guard("withinChange"', 8 + 'withinChange'.length);
  await editor.edit(e => e.insert(end, ' && self.'));
  const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, end.translate(0, 9), '.');
  const labels = list.items.map(i => (typeof i.label === 'string' ? i.label : i.label.label));
  assert.ok(labels.includes('paid') && labels.includes('remaining'), labels.slice(0, 20).join());
  // ошибку показывает только сервер TypeSpec — один раз и на фрагменте
  await editor.edit(e => e.insert(end.translate(0, 9), 'payd > 0'));
  const errors = await wait('ошибка модели', () => { const d = vscode.languages.getDiagnostics(doc.uri).filter(x => x.message.includes('payd')); return d.length && d; });
  assert.equal(errors.length, 1);
  assert.equal(doc.getText(errors[0].range), 'self.payd');
  await vscode.commands.executeCommand('workbench.action.files.revert');
  // сценарий
  const spec = await vscode.workspace.openTextDocument(join(root, 'spec/invoice.scenarios.yaml'));
  await vscode.window.showTextDocument(spec);
  const pay = spec.positionAt(spec.getText().indexOf('Pay: { method') + 1);
  const [command] = await wait('переход из сценария', async () => { const l = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', spec.uri, pay); return l?.length && l; });
  assert.ok((command.uri ?? command.targetUri).path.endsWith('tsp/invoice.tsp'));
  // переименование: на имени вне строки TypeSpec тоже умеет — правка должна быть наша, с условиями и сценариями
  const tsp = await vscode.workspace.openTextDocument(join(root, 'tsp/invoice.tsp'));
  await vscode.window.showTextDocument(tsp);
  const source = tsp.getText(), method = tsp.positionAt(source.indexOf(' Pay(') + 1);
  const edit = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', tsp.uri, method, 'Settle');
  const touched = edit.entries().map(([u]) => u.path.split('/').pop());
  assert.ok(touched.includes('invoice.scenarios.yaml') && touched.includes('invoice.tsp'), touched.join());
  // отказ не должен достаться TypeSpec: правок нет совсем
  const field = tsp.positionAt(source.search(/\n\s+(@label\([^)]*\) )?paid: /) + 1);
  const paid = tsp.positionAt(source.indexOf('paid:', tsp.offsetAt(field)));
  const none = await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', tsp.uri, paid, 'settled');
  assert.equal(none.size, 0);
  // сценарии в панели тестов: список всех файлов, запуск по тексту из редактора, ошибка — на строке сценария
  const { tests, machines } = await extension(), items = tests.controller.items, find = (id, list = items) => { let hit; list.forEach(i => { hit ??= i.id === id ? i : find(id, i.children); }); return hit; };
  await wait('список сценариев', () => items.size > 1 && find('inv/pay-part'));
  const partly = find('inv/pay-part'), [good] = await tests.run({ include: [partly] });
  assert.ok(good.ok && spec.lineAt(partly.range.start.line).text.includes('inv/pay-part'));
  const sheet = await vscode.window.showTextDocument(spec), sum = spec.getText().indexOf('paid: 100000,', spec.getText().indexOf('inv/pay-part'));
  await sheet.edit(e => e.replace(new vscode.Range(spec.positionAt(sum), spec.positionAt(sum + 13)), 'paid: 200000,'));
  const [bad] = await tests.run({ include: [partly] });
  assert.match(bad.errors[0].message, /paid = 200000/);
  await vscode.commands.executeCommand('testing.runAll');   // настоящая кнопка: все сценарии
  await vscode.commands.executeCommand('workbench.action.files.revert');
  // автомат: ссылка над агрегатом, вкладка, переход к команде, обновление вслед за текстом
  const lenses = await wait('ссылка «Автомат статусов»', async () => { const l = (await vscode.commands.executeCommand('vscode.executeCodeLensProvider', tsp.uri, 50)).filter(x => x.command?.command === 'specscript.machine'); return l.length && l; });
  assert.deepEqual(lenses.map(l => l.command.arguments[1]), ['Invoice']);
  const m = await vscode.commands.executeCommand('specscript.machine', ...lenses[0].command.arguments);
  await wait('вкладка автомата', () => vscode.window.tabGroups.all.flatMap(g => g.tabs).some(t => t.label === m.panel.title));
  assert.match(m.panel.webview.html, /class="fsm"/);
  await machines.go(m, 'Invoice.Pay');
  const active = vscode.window.activeTextEditor;
  assert.ok(active.document.uri.path.endsWith('tsp/invoice.tsp') && active.document.lineAt(active.selection.start.line).text.includes(' Pay('));
  const html = m.panel.webview.html, lost = active.document.getText().indexOf('  @branch(#{ to: InvoiceStatus.PartiallyPaid })\n  Pay(');
  assert.ok(lost > 0);
  await active.edit(e => e.replace(new vscode.Range(active.document.positionAt(lost + 24), active.document.positionAt(lost + 47)), 'InvoiceStatus.Issued'));
  await wait('автомат обновился', () => m.panel.webview.html !== html);
  await vscode.commands.executeCommand('workbench.action.files.revert');
  console.log('✔ расширение: сценарии, автомат, переименование, отказ, переход, использования, подсказки, ошибка на фрагменте, сценарий');
};
