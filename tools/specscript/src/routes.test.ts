// node --test: маршруты событий между сервисами (specscript routes, M4 плана 1.49).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { Ajv } from 'ajv';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { processesOf, stepOf } from './event-process.ts';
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

test('процесс внутри сервиса: команда → событие → код → команда; подписка без записи названа; брокер не нужен', () => {
  const own = join(dir, 'inside'), run = () => { const r = (...a: string[]) => spawnSync(process.execPath, [new URL('../bin/specscript.ts', import.meta.url).pathname, 'routes', ...a], { cwd: own, encoding: 'utf8' }).stdout; return { d: JSON.parse(r('--json')), text: r() }; };
  const ir = JSON.parse(readFileSync(join(LAB, 'out/model.ir.json'), 'utf8')), profile = readFileSync(join(LAB, 'profile.yaml'), 'utf8');
  for (const f of ['out/model.ir.json', 'out/model.md', 'out/schema.md', 'go/impl/effects.go']) { mkdirSync(join(own, dirname(f)), { recursive: true }); copyFileSync(join(LAB, f), join(own, f)); }
  // брокера и контракта нет — только модель, профиль и код
  const write = (calls: string) => writeFileSync(join(own, 'profile.yaml'), profile.replace(/^events:\n(?:[ #].*\n)+/m, 'events: { delivery: outbox }\n').replace(/^handlers:\n/m, `handlers:\n  - { on: CaseOpened, file: go/impl/effects.go, calls: [${calls}] }\n`));
  write('Case.Remark');
  writeFileSync(join(own, 'go/impl/subs.go'), 'package impl\n\n// s.CaseClosed = append(s.CaseClosed, x)\nfunc sub(s *S) {\n\ts.TaskAdded = append(s.TaskAdded, wake)\n}\n\nvar all = &S{\n\tLotShipped: []func(){},\n}\n');
  writeFileSync(join(own, 'go/impl/subs_test.go'), 'package impl\nfunc t(s *S) { s.TaskTaken = append(s.TaskTaken, x) }\n');
  const { d, text } = run(), of = (event: string) => d.result.processes.find((p: any) => p.event === event);
  assert.equal(d.ok, true, JSON.stringify(d.diagnostics));
  const validate = new Ajv().compile(JSON.parse(readFileSync(new URL('../docs/cli-report-v1.schema.json', import.meta.url), 'utf8')));
  assert.equal(validate(d) as boolean, true, JSON.stringify(validate.errors));
  assert.deepEqual([d.result.routes, d.result.unread, d.result.processes.length], [[], [], Object.keys(ir.events).length]);
  assert.deepEqual(of('CaseOpened').handlers.map((h: any) => [h.file, h.runs.map((s: any) => s.command)]), [['go/impl/effects.go', ['Case.Remark']]]);
  assert.ok(of('CaseOpened').steps.length);
  assert.deepEqual(d.result.processes.flatMap((p: any) => p.code), [{ event: 'TaskAdded', file: 'go/impl/subs.go', line: 5 }, { event: 'LotShipped', file: 'go/impl/subs.go', line: 9 }]
    .sort((a, b) => Object.keys(ir.events).indexOf(a.event) - Object.keys(ir.events).indexOf(b.event)));
  assert.match(text, /выполняет Case\.Remark/);
  assert.match(text, /а в handlers её нет:[\s\S]*TaskAdded — go\/impl\/subs\.go:5/);
  // каждая ссылка ведёт на место в книге
  const book = [...new Set<string>(d.result.processes.flatMap((p: any) => [...p.steps, ...p.handlers.flatMap((h: any) => h.runs)].flatMap((s: any) => s.book)))];
  assert.ok(book.some(b => b.startsWith('out/schema.md')) && book.some(b => b.endsWith('-states')), book.join());
  for (const b of book) { const [f, a] = b.split('#'); assert.ok(readFileSync(join(own, f), 'utf8').includes(`id="${a}"`), b); }
  write('Case.NoSuch');
  assert.match(run().d.diagnostics[0].message, /calls: нет команды Case\.NoSuch/);
});

test('источники события: и о самой записи, и о созданных; вложенный вызов — в сводке, но не источником; ветка с условием — один раз', () => {
  const cmd = (branches: any[], factory = false) => ({ actors: ['A'], from: factory ? [] : ['Open'], ...(factory ? { factory: {} } : {}), params: {}, guards: [], relations: {},
    branches: branches.map(b => ({ to: 'Open', emits: [], set: {}, creates: [], invokes: [], invokesEach: [], ...b })) });
  const task = (more = {}) => ({ aggregate: 'Task', state: 'New', emits: ['Added'], set: {}, copy: [], ...more });
  const ir: any = { events: { Added: {}, Opened: {}, Silent: {} }, aggregates: {
    Task: { stateField: 'status', fields: { id: { type: 'string' }, status: { type: 'enum', values: ['New'] } }, commands: {} },
    Case: { stateField: 'status', fields: { id: { type: 'string' }, status: { type: 'enum', values: ['Open'] }, parentId: { type: 'ref:Case' } }, relations: { parent: { aggregate: 'Case', field: 'parentId' } }, commands: {
      Open: cmd([{ emits: ['Opened'] }], true), One: cmd([{ creates: [task()] }]), Each: cmd([{ creates: [task(), task({ items: 'input.xs' })] }]),
      Maybe: cmd([{ when: 'input.a', creates: [task()] }, { when: '!input.a', creates: [task()] }]), Outer: cmd([{ invokes: [{ relation: 'parent', command: 'One' }] }]), Loop: cmd([{ invokes: [{ relation: 'parent', command: 'Loop' }] }]) } } } };
  const own = processesOf('s', ir, [], [], { Task: 'task', Case: 'cases' }), steps = (event: string) => own.find(p => p.event === event)!.steps;
  assert.deepEqual([steps('Opened').map(s => s.command), steps('Added').map(s => s.command), steps('Silent')], [['Case.Open'], ['Case.One', 'Case.Each', 'Case.Maybe'], []]);
  assert.deepEqual([stepOf(ir, 'Case.Outer').events, stepOf(ir, 'Case.Loop').events], [['Added'], []]);
  // событие — о задаче, а команда и её место в книге — у заявки; без таблиц ссылок на схему нет
  assert.deepEqual([steps('Added')[0].records, steps('Added')[0].book], [['Case', 'Task'], ['out/model.md#one', 'out/model.md#case-states', 'out/schema.md#t-cases', 'out/schema.md#t-task']]);
  assert.ok(!stepOf(ir, 'Case.One').book.some(b => b.startsWith('out/schema')));
});

test('lab: у TaskAdded названы все команды, которые заводят задачи, в том числе по списку', () => {
  const d = JSON.parse(spawnSync(process.execPath, [new URL('../bin/specscript.ts', import.meta.url).pathname, 'routes', '--json'], { cwd: LAB, encoding: 'utf8' }).stdout);
  const added = d.result.processes.find((p: any) => p.event === 'TaskAdded');
  const commands = added.steps.map((s: any) => s.command);
  assert.deepEqual([new Set(commands).size, commands.filter((c: string) => /WithTasks|PlanTasks/.test(c))], [commands.length, ['Case.OpenWithTasks', 'Case.PlanTasks']]);
  for (const s of added.steps) assert.ok(s.events.includes('TaskAdded') && s.records.includes('Task'), s.command);
});

test('маршрут между сервисами: шаги с обеих сторон — у того сервиса, чья модель известна', () => {
  const step = (command: string) => ({ command, from: ['Open'], to: ['Done'], records: [command.split('.')[0]], events: ['Next'], book: [`out/model.md#${command.split('.')[1].toLowerCase()}`] });
  const x = eventRoutes([{ service: 'registry', doc: sender(), processes: [{ service: 'registry', event: 'Sent', steps: [step('Post.Send')], handlers: [], code: [] }] }, { service: 'lab', doc: lab(), step }]);
  const r = of(x, 'Sent'), text = routesText(x).join('\n');
  assert.deepEqual([r.from.steps?.map(s => s.command), r.to.step?.command], [['Post.Send'], r.to.command]);
  assert.match(text, /записывает Post\.Send \(Open → Done\) — registry: out\/model\.md#send\n {4}выполняет Meter\.\w+ \(Open → Done\) — lab: .*; события: Next/);
  assert.equal(of(routes(), 'Sent').to.step, undefined);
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
