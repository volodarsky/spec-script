import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Peer } from './e2e-process.ts';

test('freeze возвращается, когда вся группа остановлена: на запрос после него ответа нет', { skip: process.platform === 'win32' }, async () => {
  const echo = `require('node:readline').createInterface({ input: process.stdin }).on('line', l => require('node:fs').writeSync(3, l + '\\n')); setInterval(() => {}, 1)`;
  const late = await Promise.all(Array.from({ length: 4 }, async () => {
    const p = new Peer('эхо', process.execPath, ['-e', echo], process.cwd(), process.env);
    try {
      assert.deepEqual(await p.ask({ n: 1 }), { n: 1 });
      await p.freeze();
      return await p.ask({ n: 2 }, 300).then(() => 'ответил', e => /нет ответа/.test(e.message) ? 'молчит' : e.message);
    } finally { await p.kill(); }
  }));
  assert.deepEqual(late, ['молчит', 'молчит', 'молчит', 'молчит']);
});
