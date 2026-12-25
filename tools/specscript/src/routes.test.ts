// node --test: маршруты событий между сервисами (specscript routes, M4 плана 1.49).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { Ajv } from 'ajv';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { eventRoutes, routesText } from './event-routes.ts';

const LAB = new URL('../../lab/', import.meta.url).pathname, lab = () => JSON.parse(readFileSync(join(LAB, 'go/kafka/zz_asyncapi.json'), 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'specscript-routes-'));
after(() => rmSync(dir, { recursive: true, force: true }));

// отправитель под приём lab: registry.meter — конверт, type: MeterRegistered; gateway.readings — только данные
const int64 = { type: 'string', pattern: '^(0|-?[1-9][0-9]*)$', format: 'int64-decimal' };
const sender = (edit: (d: any) => void = () => {}) => {
  const msg = (name: string, envelope: boolean, key?: string) => ({ name, headers: { type: 'object', properties: { type: { type: 'string', const: name } } },
    ...(key ? { bindings: { kafka: { key: { type: 'string', 'x-event-field': key } } } } : {}),
    payload: envelope ? { allOf: [{ $ref: '#/components/schemas/Envelope' }, { properties: { data: { $ref: `#/components/schemas/${name}` } } }] } : { $ref: `#/components/schemas/${name}` } });
  const d: any = { asyncapi: '3.0.0', info: { title: 'registry events' },
    channels: { a: { address: 'registry.meter', messages: { MeterRegistered: { $ref: '#/components/messages/MeterRegistered' }, MeterLost: { $ref: '#/components/messages/MeterLost' } } }, b: { address: 'gateway.readings', messages: { Sent: { $ref: '#/components/messages/Sent' } } } },
    operations: { sendA: { action: 'send', channel: { $ref: '#/channels/a' } }, sendB: { action: 'send', channel: { $ref: '#/channels/b' } } },
    components: { messages: { MeterRegistered: msg('MeterRegistered', true), MeterLost: msg('MeterLost', true), Sent: msg('Sent', false, 'meterId') }, schemas: { Envelope: { type: 'object', properties: { data: {} } },
      MeterRegistered: { type: 'object', required: ['serial', 'kind', 'takenAt', 'extra'], properties: { serial: int64, kind: { type: 'string', enum: ['Basic'] }, takenAt: { type: 'string', format: 'date-time' }, extra: { type: 'string' } } },
      MeterLost: { type: 'object', properties: {} },
      Sent: { type: 'object', required: ['meterId', 'reading', 'marks'], properties: { meterId: { type: 'string' }, reading: int64, marks: { type: 'array', items: { type: 'integer', format: 'int64' } } } } } } };
  edit(d);
  return d;
};
const routes = (edit?: (d: any) => void) => eventRoutes([{ service: 'registry', doc: sender(edit) }, { service: 'lab', doc: lab() }]);
const of = (x: ReturnType<typeof routes>, event: string) => x.routes.find(r => r.from.event === event)!;

test('маршрут сходится; событие другого типа из той же темы не берётся и остаётся без получателя', () => {
  const x = routes();
  assert.deepEqual(x.routes.map(r => [r.from.event, r.to.command, r.status, r.problems, r.notes]).sort(), [
    ['MeterLost', 'Meter.ImportMeter', 'skipped', [], ['берутся только MeterRegistered']],
    ['MeterRegistered', 'Meter.ImportMeter', 'ok', [], []],
    ['Sent', 'Meter.Report', 'ok', [], []]]);
  assert.deepEqual(x.unfed, []);
  assert.deepEqual(x.unread.filter(u => u.service === 'registry').map(u => u.event), ['MeterLost']);
});

test('совпадения темы мало: формат, поля, типы, обязательность, значения enum, ключ', () => {
  const schema = (d: any, n = 'Sent') => d.components.schemas[n];
  const cases: [string, (d: any) => void, RegExp][] = [
    ['Sent', d => { d.components.messages.Sent.payload = { allOf: [{ $ref: '#/components/schemas/Envelope' }, { properties: { data: { $ref: '#/components/schemas/Sent' } } }] }; }, /^приходит конверт/],
    ['MeterRegistered', d => { d.components.messages.MeterRegistered.payload = { $ref: '#/components/schemas/MeterRegistered' }; }, /^приходят только данные/],
    ['Sent', d => { delete schema(d).properties.reading; }, /^нет поля reading$/],
    ['Sent', d => { schema(d).properties.reading = { type: 'integer', format: 'int64' }; }, /^reading: приходит integer \(int64\), а нужно string \(int64-decimal\)$/],
    ['Sent', d => { schema(d).properties.marks.items = { type: 'string' }; }, /^marks\[\]: приходит string/],
    ['Sent', d => { schema(d).required = ['reading', 'marks']; }, /^meterId: у отправителя необязательное/],
    ['Sent', d => { schema(d).properties.day = { type: 'string' }; }, /^day: приходит string, а нужно string \(date\)$/],
    ['MeterRegistered', d => { schema(d, 'MeterRegistered').properties.kind.enum.push('Solar'); }, /^kind: получатель не знает значений Solar$/],
    ['MeterRegistered', d => { delete schema(d, 'MeterRegistered').properties.kind.enum; }, /^kind: приходит любая строка/],
  ];
  for (const [event, edit, want] of cases) {
    const r = of(routes(edit), event);
    assert.deepEqual([r.status, r.problems.length], ['mismatch', 1], `${want}: ${r.problems.join('; ')}`);
    assert.match(r.problems[0], want);
  }
  const key = of(routes(d => { d.components.messages.Sent.bindings.kafka.key['x-event-field'] = 'reading'; }), 'Sent');
  assert.deepEqual([key.status, key.notes.length], ['ok', 1]);
  assert.match(key.notes[0], /порядок сообщений одной записи не гарантирован/);
  // другая тема — маршрута нет, получатель без отправителя
  assert.deepEqual(routes(d => { d.channels.b.address = 'other'; }).unfed.map(u => u.command), ['Meter.Report']);
});

test('ручные обработчики из profile.yaml: событие берёт код проекта; команды и чужой контракт в список не попадают, устаревшая запись — ошибка', () => {
  const x = eventRoutes([{ service: 'registry', doc: sender(), handlers: [{ on: 'MeterLost', file: 'go/impl/lost.go', changes: ['письмо дежурному'], note: 'раз в день' }] }, { service: 'lab', doc: lab() }]);
  assert.deepEqual(x.manual, [{ service: 'registry', event: 'MeterLost', topic: 'registry.meter', file: 'go/impl/lost.go', changes: ['письмо дежурному'], note: 'раз в день' }]);
  assert.ok(x.unread.some(u => u.event === 'MeterLost'));   // другой сервис его по-прежнему не берёт
  assert.match(routesText(x).join('\n'), /не проверено\):\n  registry: MeterLost → go\/impl\/lost\.go; меняет: письмо дежурному; раз в день/);
  assert.deepEqual(routes().manual, []);
  // проект целиком: запись о событии — из профиля, запись о команде — нет
  const own = join(dir, 'own'), event = Object.keys(JSON.parse(readFileSync(join(LAB, 'out/model.ir.json'), 'utf8')).events)[0], profile = readFileSync(join(LAB, 'profile.yaml'), 'utf8');
  for (const f of ['out/model.ir.json', 'go/kafka/zz_asyncapi.json', 'go/impl/effects.go']) { mkdirSync(join(own, dirname(f)), { recursive: true }); copyFileSync(join(LAB, f), join(own, f)); }
  const run = (on: string) => {
    writeFileSync(join(own, 'profile.yaml'), profile.replace(/^handlers:\n/m, `handlers:\n  - { on: ${on}, file: go/impl/effects.go }\n`));
    return JSON.parse(spawnSync(process.execPath, [new URL('../bin/specscript.ts', import.meta.url).pathname, 'routes', '--json'], { cwd: own, encoding: 'utf8' }).stdout);
  };
  assert.deepEqual(run(event).result.manual.map((m: any) => [m.service, m.event, m.file]), [['lab', event, 'go/impl/effects.go']]);
  const old = run('NoSuchEvent');
  assert.equal(old.ok, false);
  assert.match(old.diagnostics[0].message, /нет события NoSuchEvent/);
});

test('команда routes: код выхода, код диагностики, ошибки аргументов', () => {
  const run = (...a: string[]) => { const r = spawnSync(process.execPath, [new URL('../bin/specscript.ts', import.meta.url).pathname, 'routes', ...a, '--json'], { cwd: LAB, encoding: 'utf8' }); return { status: r.status, d: JSON.parse(r.stdout) }; };
  const file = (name: string, doc: unknown) => { const f = join(dir, name); writeFileSync(f, typeof doc === 'string' ? doc : JSON.stringify(doc)); return f; };
  const good = run(file('ok.json', sender()));
  const validate = new Ajv().compile(JSON.parse(readFileSync(new URL('../docs/cli-report-v1.schema.json', import.meta.url), 'utf8')));
  assert.equal(validate(good.d) as boolean, true, JSON.stringify(validate.errors));
  assert.deepEqual([good.status, good.d.result.services, good.d.diagnostics], [0, ['lab', 'registry'], []]);
  const bad = run(file('bad.json', sender(d => { delete d.components.schemas.Sent.properties.reading; })));
  assert.deepEqual([bad.status, bad.d.diagnostics.map((x: any) => x.code)], [1, ['routes.mismatch']]);
  for (const [arg, want] of [[join(dir, 'none.json'), /нет файла/], [dir, /нет контракта событий/], [file('x.json', '{'), /x\.json/], [file('y.json', {}), /не контракт AsyncAPI/], [LAB, /два сервиса с именем lab/], ['--what', /неизвестный аргумент/]] as const) {
    const r = run(arg);
    assert.deepEqual([r.status, r.d.diagnostics[0].code], [1, 'cli.option'], arg);
    assert.match(r.d.diagnostics[0].message, want);
  }
});
