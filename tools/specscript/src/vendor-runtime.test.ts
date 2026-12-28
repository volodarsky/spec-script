import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyProblems, replaceTarget, vendor, withReplace } from './vendor-runtime.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MOD = `module example/service\n\ngo 1.26\n\nrequire specdev/specscript v0.0.0\n`;

test('replace последней строкой: перевод строки в конце сохраняется', () => {
  const text = `${MOD}\nreplace specdev/specscript => ../node_modules/@specdev/specscript/runtime\n`;
  assert.equal(replaceTarget(text), '../node_modules/@specdev/specscript/runtime');
  assert.equal(withReplace(text, './third_party/specscript'), `${MOD}\nreplace specdev/specscript => ./third_party/specscript\n`);
});

test('replace последней строкой без перевода строки: его и не добавляем', () => {
  const text = `${MOD}\nreplace specdev/specscript => ../node_modules/@specdev/specscript/runtime`;
  assert.equal(withReplace(text, './third_party/specscript'), `${MOD}\nreplace specdev/specscript => ./third_party/specscript`);
});

test('та же строка replace: файл не меняется байт в байт', () => {
  const text = `${MOD}\nreplace specdev/specscript => ./third_party/specscript\n`;
  assert.equal(withReplace(text, './third_party/specscript'), text);
});

test('replace в середине файла: остальные строки, комментарии и пустые строки не меняются', () => {
  const text = `module example/service\n\n// копия рантайма\nreplace specdev/specscript => ./third_party/specscript\n\nrequire (\n\tspecdev/specscript v0.0.0\n)\n`;
  assert.equal(withReplace(text, '../node_modules/@specdev/specscript/runtime'),
    `module example/service\n\n// копия рантайма\nreplace specdev/specscript => ../node_modules/@specdev/specscript/runtime\n\nrequire (\n\tspecdev/specscript v0.0.0\n)\n`);
});

test('пробелы по краям строки replace: заменяются, перевод строки остаётся', () => {
  const text = `${MOD}\nreplace   specdev/specscript   =>   ./third_party/specscript   \n`;
  assert.equal(withReplace(text, './third_party/specscript'), `${MOD}\nreplace specdev/specscript => ./third_party/specscript\n`);
});

test('CRLF: разделитель строки сохраняется', () => {
  const text = `module example/service\r\n\r\nreplace specdev/specscript => ../node_modules/@specdev/specscript/runtime\r\n`;
  assert.equal(withReplace(text, './third_party/specscript'),
    `module example/service\r\n\r\nreplace specdev/specscript => ./third_party/specscript\r\n`);
});

test('нет строки replace: менять нечего', () => {
  const text = `${MOD}\n`;
  assert.equal(replaceTarget(text), undefined);
  assert.equal(withReplace(text, './third_party/specscript'), text);
});

test('подключён s3rt: его строка replace идёт за рантаймом', () => {
  const text = `${MOD}\nreplace specdev/specscript => ./third_party/specscript\n\nreplace specdev/specscript/s3rt => ./third_party/specscript/s3rt\n`;
  assert.equal(replaceTarget(text), './third_party/specscript');
  assert.equal(withReplace(text, '../rt'), `${MOD}\nreplace specdev/specscript => ../rt\n\nreplace specdev/specscript/s3rt => ../rt/s3rt\n`);
});

test('другая строка replace не подходит', () => {
  const text = `${MOD}\nreplace specdev/other => ./x\n`;
  assert.equal(replaceTarget(text), undefined);
  assert.equal(withReplace(text, './third_party/specscript'), text);
});

test('копия рантайма: состав файлов и VERSION сверяются с инструментами', () => {
  const go = mkdtempSync(join(tmpdir(), 'specscript-vendor-'));
  try {
    assert.deepEqual(copyProblems(go), []);   // копии нет — проверять нечего
    const dst = vendor(go);
    assert.deepEqual(copyProblems(go), []);
    rmSync(join(dst, 'specrt', 'events.go'));
    assert.ok(copyProblems(go).some(x => x.startsWith('нет файлов:') && x.includes('specrt/events.go')), copyProblems(go).join('\n'));
    writeFileSync(join(dst, 'specrt', 'extra.go'), 'package specrt\n');
    assert.ok(copyProblems(go).some(x => x.startsWith('лишние файлы:') && x.includes('specrt/extra.go')), copyProblems(go).join('\n'));
    writeFileSync(join(dst, 'VERSION'), '0.0.0\n');
    assert.ok(copyProblems(go).some(x => x.startsWith('VERSION:')), copyProblems(go).join('\n'));
  } finally {
    rmSync(go, { recursive: true, force: true });
  }
});
