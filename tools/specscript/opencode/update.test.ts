// node --test: версия плагина и новая версия; команда и сообщение — на подставном экране OpenCode.

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import tui from './tui.ts';
import { DAY, LATEST, installed, latest, manual, newer } from './update.ts';

const reply = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

test('сравнение версий — по числам, а не по строкам', () => {
  assert.ok(newer('1.10.0', '1.9.0'));
  assert.ok(newer('2.0.0', '1.99.99'));
  assert.ok(!newer('1.9.0', '1.9.0'));
  assert.ok(!newer('1.9.5', '1.10.0'));
  assert.ok(!newer('', '1.0.0'));
});

test('последняя версия — из package.json ветки npm-latest', async () => {
  assert.equal(await latest(reply({ version: '1.48.0' })), '1.48.0');
  await assert.rejects(latest(reply({}, 404)), /404/);
  await assert.rejects(latest(reply({ version: 'x' })), /нет версии/);
});

test('ручное обновление: убрать прежний адрес, добавить ветку', () => {
  assert.equal(manual('github:volodarsky/spec-script#npm-v1.9.0'),
    `opencode plugin remove github:volodarsky/spec-script#npm-v1.9.0\nopencode plugin add ${LATEST}`);
});

/** Экран OpenCode: что показано и вызвано. */
function screen({ target = LATEST, seen = { checkedAt: 0, latest: '' }, options = {}, confirm = true } = {}) {
  const log: string[] = [];
  let run!: () => Promise<void>;
  const ctx = {
    options, location: { directory: '/p' },
    keymap: { layer: (f: () => { commands: { run: () => Promise<void> }[] }) => { run = f().commands[0].run; } },
    storage: { store: () => [seen, async (m: (s: typeof seen) => void) => m(seen)] },
    client: { plugin: {
      list: async () => ({ data: [{ id: 'specscript', source: { type: 'package', target } }] }),
      update: async (a: { targets: string[] }) => { log.push(`update ${a.targets}`); },
    } },
    ui: {
      toast: { show: (o: { message: string }) => { log.push(`toast ${o.message}`); } },
      dialog: {
        alert: async (o: { title: string; message: string }) => { log.push(`alert ${o.title}: ${o.message}`); },
        confirm: async (o: { message: string }) => { log.push(`confirm ${o.message}`); return confirm; },
      },
    },
  };
  const start = async () => { await tui.setup(ctx as never); await new Promise(r => setTimeout(r, 20)); };
  return { log, seen, start, run: () => run() };
}

test('при запуске: новая версия — сообщение, проверка — раз в сутки', async () => {
  const net = mock.method(globalThis, 'fetch', reply({ version: '999.0.0' }));
  try {
    const a = screen();
    await a.start();
    assert.equal(a.log.length, 1);
    assert.match(a.log[0], new RegExp(`^toast Установлена ${installed()}, вышла 999\\.0\\.0`));
    assert.equal(net.mock.callCount(), 1);
    await a.start();   // второй запуск: сообщение есть, запроса нет
    assert.equal(a.log.length, 2);
    assert.equal(net.mock.callCount(), 1);
    a.seen.checkedAt = Date.now() - DAY;
    await a.start();
    assert.equal(net.mock.callCount(), 2);
    const off = screen({ options: { updates: false } });
    await off.start();
    assert.deepEqual(off.log, []);
    assert.equal(net.mock.callCount(), 2);
  } finally { net.mock.restore(); }
});

test('команда: обновляет ветку npm-latest, для тега — показывает команды, последняя — так и говорит', async () => {
  let net = mock.method(globalThis, 'fetch', reply({ version: '999.0.0' }));
  try {
    const seen = () => ({ checkedAt: Date.now(), latest: '' });
    const a = screen({ seen: seen() });
    await a.start(); await a.run();
    assert.match(a.log[0], /^confirm Вышла 999\.0\.0/);
    assert.equal(a.log[1], `update ${LATEST}`);
    const no = screen({ seen: seen(), confirm: false });
    await no.start(); await no.run();
    assert.equal(no.log.length, 1);
    const tag = screen({ seen: seen(), target: 'github:volodarsky/spec-script#npm-v1.9.0' });
    await tag.start(); await tag.run();
    assert.match(tag.log[0], /plugin remove github:volodarsky\/spec-script#npm-v1\.9\.0\nopencode plugin add/);
    net.mock.restore();
    net = mock.method(globalThis, 'fetch', reply({ version: installed() }));
    const last = screen({ seen: seen() });
    await last.start(); await last.run();
    assert.match(last.log[0], /последняя версия/);
  } finally { net.mock.restore(); }
});
