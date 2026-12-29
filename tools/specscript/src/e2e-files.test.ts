import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileBytes, fileForm, withoutFile } from './e2e-files.ts';
import { FILE_TYPES } from './files.ts';
import { planE2E } from './e2e-plan.ts';

const file = (contentType: unknown, size: unknown) => ({ fileId: 'f1', fileName: 'a', contentType, size });

test('e2e: содержимое файла — точно названного размера и с началом своего вида; каждый вид, который принимает @file', () => {
  for (const t of FILE_TYPES) {
    const b = fileBytes(file(t, 1000));
    assert.ok(Buffer.isBuffer(b), `${t}: ${b}`);
    assert.equal(b.length, 1000, t);
  }
  const head = (t: string, n: number) => (fileBytes(file(t, 100)) as Buffer).subarray(0, n).toString('latin1');
  assert.deepEqual([head('application/pdf', 5), head('image/png', 4), head('image/jpeg', 2), head('application/zip', 2)], ['%PDF-', '\x89PNG', '\xff\xd8', 'PK']);
  assert.equal((fileBytes(file('application/pdf', 0)) as Buffer).length, 0);
  assert.equal((fileBytes(file('text/plain', '1')) as Buffer).length, 1);
  assert.equal((fileBytes(file('application/x-unknown', 3)) as Buffer)[0], 0);   // не узнает и сервис
});

test('e2e: файла не собрать — причина, а не ложное расхождение', () => {
  assert.match(fileBytes(file('application/pdf', 1)) as string, /application\/pdf размером 1 Б не бывает/);
  assert.match(fileBytes(file(FILE_TYPES.at(-1), 50)) as string, /не бывает/);
  assert.match(fileBytes(file('application/pdf', 1024 ** 3)) as string, /больше 256 МБ/);
  for (const bad of [file(undefined, 10), file('application/pdf', undefined), file('application/pdf', -1), { contentType: 'application/pdf', size: 1 }]) assert.match(fileBytes(bad) as string, /неполные/);
});

test('e2e: форма — остальные параметры раньше файла; без них поля input нет', async () => {
  const args = { title: 'договор', ...file('application/pdf', 10) };
  assert.deepEqual(withoutFile(args), { title: 'договор' });
  const f = fileForm(args, withoutFile(args));
  assert.deepEqual([...f.keys()], ['input', 'file']);
  assert.equal(await (f.get('input') as Blob).text(), '{"title":"договор"}');
  assert.equal((f.get('file') as File).name, 'a');
  assert.deepEqual([...fileForm(file('application/pdf', 10), {}).keys()], ['file']);
});

test('e2e: команда с файлом идёт по сети; файл сервиса (@internalCommand) и невозможный размер — прямым вызовом', () => {
  const ir = JSON.parse(readFileSync(new URL('../../lab/out/model.ir.json', import.meta.url), 'utf8'));
  const when = (command: string, args: object, actor = 'Clerk') => ({ id: command, title: '', section: 's', given: { Paper: [{ status: 'Draft' }] }, when: { command, args, actor }, then: { error: 'PaperSigned' } });
  const plan = (sc: any) => planE2E(ir, [{ path: 'f', scenarios: [sc], points: [], rawScenarios: [sc] } as any], () => [])[0].steps[0];
  assert.deepEqual((({ net, file }) => ({ net, file }))(plan(when('ReplaceOriginal', file('application/pdf', 10)))), { net: true, file: true });
  assert.match(plan(when('ReplaceOriginal', file('application/pdf', 1))).reason!, /ReplaceOriginal: файла вида/);
  const own = plan(when('AddCopy', file('application/pdf', 10), 'System'));
  assert.deepEqual([own.net, own.file], [false, undefined]);
});
