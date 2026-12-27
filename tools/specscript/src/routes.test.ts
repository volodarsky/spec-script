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
import { upgrades, upgradesText } from './event-upgrade.ts';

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
    components: { messages: { MeterRegistered: msg('MeterRegistered', true), MeterLost: msg('MeterLost', true), Sent: msg('Sent', false, 'meterId') }, schemas: { Envelope: { type: 'object', required: ['id', 'type', 'source', 'data'], properties: { id: { type: 'string' }, type: { type: 'string' }, source: { type: 'string' }, data: { description: 'данные' } } },
      MeterRegistered: { type: 'object', required: ['serial', 'kind', 'takenAt', 'extra'], properties: { serial: int64, kind: { type: 'string', enum: ['Basic'] }, takenAt: { type: 'string', format: 'date-time' }, extra: { type: 'string' } } },
      MeterLost: { type: 'object', properties: {} },
      Sent: { type: 'object', additionalProperties: false, required: ['meterId', 'reading', 'marks'], properties: { meterId: { type: 'string' }, reading: int64, marks: { type: 'array', items: { type: 'integer', format: 'int64' } } } } } } };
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
    ['Sent', d => { delete schema(d).properties.reading; schema(d).required = ['meterId', 'marks']; }, /^нет поля reading$/],
    ['Sent', d => { schema(d).properties.reading = { type: 'integer', format: 'int64' }; }, /^reading: приходит integer \(int64\), а нужно string \(int64-decimal\)$/],
    ['Sent', d => { schema(d).properties.marks.items = { type: 'string' }; }, /^marks\[\]: приходит string/],
    ['Sent', d => { schema(d).required = ['reading', 'marks']; }, /^meterId: у отправителя необязательное/],
    ['Sent', d => { schema(d).properties.day = { type: 'string' }; }, /^day: приходит string, а нужно string \(date\)$/],
    ['MeterRegistered', d => { schema(d, 'MeterRegistered').properties.kind.enum.push('Solar'); }, /^kind: получатель не знает значений "Solar"$/],
    ['MeterRegistered', d => { delete schema(d, 'MeterRegistered').properties.kind.enum; }, /^kind: приходит любое значение string, а нужно одно из "/],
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

// --- контракт прочитан целиком или названо, что в нём не прочитано (R2 плана 1.63) ---
const PAIR = '#/channels/a/messages/Sent/payload';
// чужой сервис с одним сообщением в теме gateway.readings; schemas — components.schemas
const external = (payload: any, schemas: any = {}, edit: (d: any) => void = () => {}) => {
  const d: any = { asyncapi: '3.0.0', info: { title: 'External', version: '1.0.0' }, channels: { a: { address: 'gateway.readings', messages: { Sent: { payload } } } },
    operations: { sendA: { action: 'send', channel: { $ref: '#/channels/a' } } }, components: { schemas } };
  edit(d);
  return d;
};
const S = (n: string) => ({ $ref: `#/components/schemas/${n}` }), str = { type: 'string' };
const arrived = () => { const s = lab().components.schemas; return { ReadingArrived: s.ReadingArrived }; };
const meet = (d: any) => eventRoutes([{ service: 'ext', doc: d, file: 'ext.json' }, { service: 'lab', doc: lab() }]);
const flows = (x: ReturnType<typeof meet>) => x.routes.filter(r => r.from.service === 'ext').map(r => `${r.from.message} ${r.status}`);
// приём с одним сообщением Got, схемы — как у отправителя
const receiver = (payload: any, schemas: any = {}, edit: (d: any) => void = () => {}) => external(payload, schemas, d => { d.operations = { receive_got: { action: 'receive', channel: { $ref: '#/channels/a' }, 'x-command': 'Doc.Take' } }; edit(d); });
const between = (a: any, b: any) => eventRoutes([{ service: 'a', doc: a }, { service: 'b', doc: b }]);

test('битая ссылка — не «сошлось»: названы операция, место и ссылка; совместимая схема проходит, другой тип — расхождение', () => {
  const x = meet(external(S('Missing')));
  assert.deepEqual([flows(x), x.unread.filter(u => u.service === 'ext'), x.unchecked], [[], [],
    [{ service: 'ext', file: 'ext.json', operation: 'sendA', message: 'Sent', topic: 'gateway.readings', at: PAIR, ref: '#/components/schemas/Missing', reason: 'missing', text: 'по ссылке ничего нет: у #/components/schemas нет «Missing»' }]]);
  assert.ok(!x.unfed.some(u => u.topic === 'gateway.readings'), 'другая сторона есть, хоть и не проверена');
  assert.match(routesText(x).join('\n'), /не проверено: 1[\s\S]*ext: sendA, сообщение Sent — #\/channels\/a\/messages\/Sent\/payload → #\/components\/schemas\/Missing/);
  assert.deepEqual([flows(meet(external(S('ReadingArrived'), arrived()))), meet(external(S('ReadingArrived'), arrived())).unchecked], [['Sent ok'], []]);
  const wrong = arrived(); wrong.ReadingArrived.properties.reading = { type: 'boolean' };
  assert.deepEqual([flows(meet(external(S('ReadingArrived'), wrong))), meet(external(S('ReadingArrived'), wrong)).unchecked], [['Sent mismatch'], []]);
});

test('ссылки: цепочка, круг, другой документ, ключ с / и ~, индекс списка, чужие ключи, путь через ссылку', () => {
  const read = (payload: any, schemas: any, edit?: (d: any) => void) => { const x = meet(external(payload, { ...arrived(), ...schemas }, edit)); return x.unchecked.length ? x.unchecked.map(u => u.reason).join() : flows(x).join(); };
  const chain = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`L${i}`, i === n - 1 ? S('ReadingArrived') : S(`L${i + 1}`)]));
  assert.equal(read(S('L0'), chain(50)), 'Sent ok');
  assert.equal(read(S('L0'), chain(200)), 'limit');
  assert.equal(read(S('A'), { A: S('B'), B: S('A') }), 'cycle');
  assert.equal(read({ $ref: 'https://example.com/x.json#/a' }, {}), 'external');
  assert.equal(read({ $ref: './x.json' }, {}), 'external');
  assert.equal(read({ $ref: '#/components/schemas/a~1b~0c' }, { 'a/b~c': S('ReadingArrived') }), 'Sent ok');
  assert.equal(read({ $ref: '#/components/schemas/a%20b' }, { 'a b': S('ReadingArrived') }), 'Sent ok');
  assert.equal(read({ $ref: '#/components/schemas/a~2' }, { 'a~2': S('ReadingArrived') }), 'type');
  assert.equal(read({ $ref: '#/components/schemas/%zz' }, {}), 'type');
  assert.equal(read({ $ref: '#/components/list/1' }, {}, d => { d.components.list = [{}, S('ReadingArrived')]; }), 'Sent ok');
  for (const i of ['2', '01', '-1', 'length']) assert.equal(read({ $ref: `#/components/list/${i}` }, {}, d => { d.components.list = [{}, S('ReadingArrived')]; }), 'missing', i);
  assert.equal(read(S('toString'), {}), 'missing');
  assert.equal(read({ $ref: 5 }, {}), 'type');
  assert.equal(read(S('A'), { A: 'текст' }), 'type');
  assert.equal(read(S('A'), { A: null }), 'type');
  // канал — тоже ссылка, и сообщение операции названо через него
  assert.equal(read(S('ReadingArrived'), {}, d => { d.components.channels = { real: d.channels.a }; d.channels.a = { $ref: '#/components/channels/real' }; d.operations.sendA.messages = [{ $ref: '#/channels/a/messages/Sent' }]; }), 'Sent ok');
});

test('вложенные схемы: битая ссылка в списке и поле, соседнее поле той же схемы, рекурсия, с обеих сторон', () => {
  const sides = (a: any, b: any, s: any = {}) => { const x = between(external(a, s), receiver(b, s)); return [x.routes.map(r => r.status), x.routes.flatMap(r => r.problems), x.unchecked.map(u => `${u.service} ${u.reason} ${u.at}`)]; };
  const list = (items: any) => ({ type: 'object', properties: { xs: { type: 'array', items } } });
  assert.deepEqual(sides(list(S('Gone')), list(str)), [[], [], [`a missing ${PAIR}/properties/xs/items`]]);
  assert.deepEqual(sides(list(str), list(S('Gone'))), [[], [], [`b missing ${PAIR}/properties/xs/items`]]);
  // расхождение доказано рядом с непрочитанным полем: видно и то и другое
  const two = (x: any, y: any) => ({ type: 'object', properties: { x, y } });
  assert.deepEqual(sides(two({ type: 'boolean' }, S('Gone')), two(str, str)), [['mismatch'], ['x: приходит boolean, а нужно string'], [`a missing ${PAIR}/properties/y`]]);
  // одна схема в двух полях: ошибка видна в обоих
  const P = { P: { type: 'object', properties: { v: { type: 'integer' } } }, Q: { type: 'object', properties: { v: str } } };
  assert.deepEqual(sides(two(S('P'), S('P')), two(S('Q'), S('Q')), P)[1], ['x.v: приходит integer, а нужно string', 'y.v: приходит integer, а нужно string']);
  // дерево ссылается на себя — это не круг ссылок
  const tree = (v: any) => ({ type: 'object', required: ['v'], properties: { v, kids: { type: 'array', items: S(v.type === 'string' ? 'T' : 'U') } } });
  const T = { T: tree(str), U: tree({ type: 'integer' }) };
  assert.deepEqual(sides(S('T'), S('T'), T), [['ok'], [], []]);
  assert.deepEqual(sides(S('T'), S('U'), T)[1], ['v: приходит string, а нужно integer']);
  // вложенность и объём ограничены
  const deep = (n: number): any => (n ? { type: 'object', properties: { x: deep(n - 1) } } : str);
  assert.match(String(sides(deep(150), deep(150))[2]), /b limit/);
  assert.deepEqual(sides(deep(60), deep(60))[0], ['ok']);
  const wide = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`W${i}`, { type: 'object', properties: i === 19 ? { x: str } : { l: S(`W${i + 1}`), r: S(`W${i + 1}`) } }]));
  assert.match(String(sides(S('W0'), S('W0'), wide)[2]), /b limit/);
});

test('форма сообщения: нет payload, пустая схема, просто allOf, чужой формат, незнакомая запись, null', () => {
  const sides = (a: any, b: any, edit?: (d: any) => void) => { const x = between(external(a, {}, edit), receiver(b)); return x.unchecked.length ? x.unchecked.map(u => `${u.reason}: ${u.text}`).join() : x.routes.map(r => [r.status, ...r.problems].join(' ')).join(); };
  const obj = { type: 'object', required: ['x'], properties: { x: str } };
  assert.match(sides(obj, obj, d => { delete d.channels.a.messages.Sent.payload; }), /^unsupported: у сообщения нет payload/);
  assert.equal(sides({}, obj), 'mismatch данные: приходит любое, а нужно object');
  assert.equal(sides(obj, {}), 'ok');
  assert.equal(sides({ allOf: [obj] }, true), 'ok');
  assert.match(sides({ allOf: [obj, { properties: { data: str } }] }, obj), /^unsupported: allOf не сверяется/);
  assert.match(sides({ schemaFormat: 'application/vnd.apache.avro;version=1.9.0', schema: {} }, obj), /avro/);
  assert.equal(sides({ schemaFormat: 'application/vnd.aai.asyncapi+json;version=3.0.0', schema: obj }, obj), 'ok');
  for (const k of ['anyOf', 'not', 'patternProperties']) assert.match(sides(obj, { ...obj, properties: { x: { [k]: k === 'anyOf' ? [str, { type: 'integer' }] : {} } } }), new RegExp(`^unsupported: ${k} не сверяется`));
  // необязательная вложенная структура — так её пишет сам генератор
  const maybe = (x: any) => ({ type: 'object', required: ['x'], properties: { x: { oneOf: [x, { type: 'null' }] } } });
  assert.equal(sides(maybe(str), obj), 'mismatch x: приходит null, а получатель его не принимает');
  assert.equal(sides({ ...obj, required: [] }, { ...maybe(str), required: [] }), 'ok');
  assert.equal(sides({ type: 'array' }, { type: 'array', items: str }), 'mismatch []: приходит любое, а нужно string');
  assert.equal(sides({ ...obj, properties: { x: { type: ['integer', 'string'] } } }, { ...obj, properties: { x: { type: ['string', 'integer'] } } }), 'ok');
  assert.equal(sides({ type: 'object', properties: { x: { type: 'integer' } } }, { type: 'object', additionalProperties: str }), 'mismatch x: приходит integer, а нужно string {}: приходит любое, а нужно string');
});

test('повреждённая операция: остальные маршруты целы, отсутствия другой стороны не приписано', () => {
  const x = meet(external(S('ReadingArrived'), arrived(), d => {
    Object.assign(d.operations, { noChannel: { action: 'send' }, lost: { action: 'send', channel: { $ref: '#/channels/none' } }, odd: { action: 'publish', channel: { $ref: '#/channels/a' } }, nul: null, noAddress: { action: 'receive', channel: { $ref: '#/channels/b' } }, badList: { action: 'send', channel: { $ref: '#/channels/a' }, messages: {} } });
    d.channels.b = { address: null, messages: {} };
  }));
  assert.deepEqual([flows(x), x.unchecked.map(u => `${u.operation} ${u.reason}`)], [['Sent ok'], ['badList type', 'lost missing', 'noAddress unsupported', 'noChannel missing', 'nul type', 'odd type']]);
  assert.ok(![...x.unread, ...x.unfed].some(u => u.service === 'ext'));
});

// --- какие сообщения берёт операция (R3) ---
test('отправитель: только перечисленные операцией сообщения; пустой список — ни одного; порядок ключей не важен', () => {
  const pick = (names: string[] | undefined, edit: (d: any) => void = () => {}, flip = false) => external(S('ReadingArrived'), arrived(), d => {
    const m = d.channels.a.messages, all = { Sent: m.Sent, Unsent: { payload: { type: 'object' } } };
    d.channels.a.messages = flip ? Object.fromEntries(Object.entries(all).reverse()) : all;
    if (names) d.operations.sendA.messages = names.map(n => ({ $ref: `#/channels/a/messages/${n}` }));
    edit(d);
  });
  assert.deepEqual([flows(meet(pick(['Sent']))), meet(pick(['Sent'])).unread.filter(u => u.service === 'ext')], [['Sent ok'], []]);
  const other = meet(pick(['Unsent']));
  assert.deepEqual(flows(other), ['Unsent mismatch']);
  assert.ok(other.routes[0].problems.includes('нет поля meterId'), other.routes[0].problems.join());
  for (const names of [undefined, ['Sent', 'Unsent'], ['Unsent', 'Sent', 'Sent']]) for (const flip of [false, true]) assert.deepEqual(flows(meet(pick(names, undefined, flip))).sort(), ['Sent ok', 'Unsent mismatch'], String(names));
  assert.deepEqual(meet(pick(['Sent', 'Unsent'])), meet(pick(['Sent', 'Unsent'], undefined, true)));
  const none = meet(pick([]));
  assert.deepEqual([flows(none), none.unchecked, none.unread.filter(u => u.service === 'ext'), none.unfed.map(u => u.command)], [[], [], [], ['Meter.ImportMeter', 'Meter.Report']]);
  // невыбранное сообщение с битой схемой не мешает; чужой канал и сообщение из components — не сообщения канала
  assert.deepEqual(meet(pick(['Sent'], d => { d.channels.a.messages.Unsent.payload = S('Gone'); })).unchecked, []);
  for (const ref of ['#/channels/b/messages/Sent', '#/components/messages/Sent']) {
    const x = meet(pick(['Sent'], d => { d.channels.b = d.channels.a; d.channels.b = { address: 'b', messages: { Sent: { payload: {} } } }; d.components.messages = { Sent: { payload: {} } }; d.operations.sendA.messages.push({ $ref: ref }); }));
    assert.deepEqual([flows(x), x.unchecked.map(u => [u.reason, u.at, u.ref])], [['Sent ok'], [['unsupported', '#/operations/sendA/messages/1', ref]]]);
  }
});

test('получатель: сообщения операции — варианты приёма, разные операции — отдельные подписки', () => {
  const obj = (type: string) => ({ type: 'object', required: ['x'], properties: { x: { type } } });
  const take = (names: string[] | undefined, flip = false, edit: (d: any) => void = () => {}) => receiver({}, {}, d => {
    const all = { First: { payload: obj('integer') }, Second: { payload: obj('string') } };
    d.channels.a.messages = flip ? Object.fromEntries(Object.entries(all).reverse()) : all;
    if (names) d.operations.receive_got.messages = names.map(n => ({ $ref: `#/channels/a/messages/${n}` }));
    edit(d);
  });
  const got = (d: any) => { const x = between(external(obj('string')), d); return x.routes.map(r => `${r.to.operation} ${r.to.message} ${r.status}`); };
  for (const flip of [false, true]) {
    assert.deepEqual(got(take(['Second'], flip)), ['receive_got Second ok']);
    assert.deepEqual(got(take(['First'], flip)), ['receive_got First mismatch']);
    for (const names of [undefined, ['First', 'Second'], ['Second', 'First']]) assert.deepEqual(got(take(names, flip)), ['receive_got Second ok']);
  }
  // две операции одного канала — две подписки: одна сошлась, другая нет
  assert.deepEqual(got(take(['Second'], false, d => { d.operations.receive_all = { action: 'receive', channel: { $ref: '#/channels/a' }, messages: [{ $ref: '#/channels/a/messages/First' }] }; })), ['receive_all First mismatch', 'receive_got Second ok']);
  // вариант с битой схемой: подошёл другой — маршрут есть, но документ повреждён; не подошёл — не проверено
  const broken = (names: string[]) => between(external(obj('string')), take(names, false, d => { d.channels.a.messages.Bad = { payload: S('Gone') }; }));
  assert.deepEqual([broken(['Bad', 'Second']).routes.map(r => r.status), broken(['Bad', 'Second']).unchecked.length], [['ok'], 1]);
  assert.deepEqual([broken(['Bad', 'First']).routes, broken(['Bad', 'First']).unchecked.length, broken(['Bad', 'First']).unfed], [[], 1, []]);
  // пустой список: операция не берёт ничего — это не «нет отправителя»
  const none = between(external(obj('string')), take([]));
  assert.deepEqual([none.routes, none.unfed, none.unread.map(u => u.event)], [[], [], ['Sent']]);
});

test('порядок обновления: четыре сочетания прежних и новых версий; тема с прежними сообщениями; удалённое и новое сообщение', () => {
  const obj = (props: any, required = Object.keys(props)) => ({ type: 'object', additionalProperties: false, required, properties: props });
  const v = (send: any, take: any) => [{ service: 'a', doc: external(send) }, { service: 'b', doc: receiver(take) }], x = str, y = { type: 'integer' };
  const order = (was: any[], now: any[]) => { const u = upgrades(now, was); assert.equal(u.length, 1); return [u[0].order, Object.values(u[0].fits).join(' ')]; };
  const one = obj({ x }), two = obj({ x, y });
  assert.deepEqual(order(v(one, one), v(one, one)), ['any', 'ok ok ok ok']);
  assert.deepEqual(order(v(one, one), v(two, one)), ['any', 'ok ok ok ok']);                                   // отправитель добавил поле
  assert.deepEqual(order(v(one, one), v(two, two)), ['sender-first', 'ok ok mismatch ok']);                    // получатель его потребовал
  assert.deepEqual(order(v(two, two), v(one, one)), ['receiver-first', 'ok mismatch ok ok']);                  // поле убирают
  assert.deepEqual(order(v(one, one), v(obj({ y }), obj({ y }))), ['transition', 'ok mismatch mismatch ok']);   // поле переименовали
  assert.deepEqual(order(v(one, one), v(obj({ y }), obj({ y, x }, ['y']))), ['transition', 'ok mismatch mismatch ok']);
  assert.deepEqual(order(v(one, one), v(obj({ y }), obj({ y, x }, []))), ['receiver-first', 'ok mismatch ok ok']);   // переходный получатель берёт обе формы
  assert.deepEqual(order(v(one, one), v(one, two)), ['broken', 'ok ok mismatch mismatch']);
  assert.deepEqual(order(v(one, one), v(S('Gone'), one)), ['unknown', 'ok unchecked ok unchecked']);
  // приёма раньше не было; прежний контракт известен только у одной стороны
  const none = external(one, {}, d => { d.operations = {}; });
  assert.deepEqual(upgrades(v(one, one), [{ service: 'b', doc: none }]).map(u => [u.order, u.fits.oldOld, u.fits.newNew]), [['any', 'absent', 'ok']]);
  assert.deepEqual(upgrades(v(two, two), [{ service: 'b', doc: receiver(one) }]).map(u => u.order), ['any']);
  const text = upgradesText(upgrades(v(two, two), v(one, one))).join('\n');
  assert.match(text, /порядок важен или не проверен — у 1[\s\S]*сначала отправитель; получатель — когда прочитаны все[\s\S]*прежний отправитель — новый получатель: нет поля y/);
  // сервис берёт своё событие: стороны разведены, хотя имя одно
  const both = (p: any) => external(p, {}, d => { d.operations.receive_got = { action: 'receive', channel: { $ref: '#/channels/a' }, 'x-command': 'Doc.Take' }; });
  assert.deepEqual(upgrades([{ service: 'a', doc: both(two) }], [{ service: 'a', doc: both(one) }]).map(u => u.order), ['sender-first']);
});

test('порядок обновления: операция записана прямо или ссылкой — ответ один; непрочитанный прежний контракт — «не проверено» (R1 плана 1.70)', () => {
  const obj = (t: string) => ({ type: 'object', required: ['x'], properties: { x: { type: t } } });
  // операция ссылкой, в том числе ссылкой на ссылку
  const link = (d: any, hops: number) => { const [id, op] = Object.entries<any>(d.operations)[0]; d.components.operations = { real: op, hop: { $ref: '#/components/operations/real' } }; if (hops) d.operations[id] = { $ref: `#/components/operations/${hops > 1 ? 'hop' : 'real'}` }; return d; };
  const version = (t: string, a: number, b: number) => [{ service: 'a', doc: link(external(obj(t)), a), file: `a-${t}.json` }, { service: 'b', doc: link(receiver(obj(t)), b), file: `b-${t}.json` }];
  const plain = upgrades(version('string', 0, 0), version('integer', 0, 0));
  assert.deepEqual(plain.map(u => [u.order, Object.values(u.fits).join(' ')]), [['transition', 'ok mismatch mismatch ok']]);
  for (let i = 1; i < 16; i++) assert.deepEqual(upgrades(version('string', i & 1, (i >> 1 & 1) * 2), version('integer', (i >> 2 & 1) * 2, i >> 3 & 1)), plain, String(i));
  // сломанная прежняя операция: направление неизвестно — предел у обеих сторон, причина названа
  const was = (edit: (d: any) => void) => { const v = version('integer', 0, 0); edit(v[0].doc); return upgrades(version('string', 0, 0), v); };
  for (const [edit, reason] of [[(d: any) => { d.operations.sendA = { $ref: '#/components/operations/none' }; }, 'missing'], [(d: any) => { delete d.operations.sendA.action; }, 'missing'],
    [(d: any) => { d.operations.sendA = { $ref: '#/components/operations/x' }; d.components.operations.x = { $ref: '#/operations/sendA' }; }, 'cycle'], [(d: any) => { delete d.operations.sendA.channel; }, 'missing']] as const) {
    const [u, ...more] = was(edit);
    assert.deepEqual([more.length, u.order, u.fits.newNew, u.unchecked?.map(x => [x.service, x.operation, x.file, x.reason])], [0, 'unknown', 'ok', [['a', 'sendA', 'a-integer.json', reason]]]);
    assert.match(upgradesText([u]).join('\n'), /не проверено[^\n]*\n {2}a-integer\.json: a: sendA/);
  }
  // отправки раньше не было вовсе — это «нет», а не «не проверено»: нового сообщения прежний получатель не примет; ошибка в другой теме связи не касается
  assert.deepEqual(was(d => { d.operations = {}; }).map(u => [u.order, u.fits.oldOld]), [['receiver-first', 'absent']]);
  assert.deepEqual(was(d => { d.channels.b = { address: 'other', messages: { X: { payload: S('Gone') } } }; d.operations.sendB = { action: 'send', channel: { $ref: '#/channels/b' } }; }).map(u => u.order), ['transition']);
});

const LOOSE = ' (отправитель это поле не описал и лишних полей не запретил)';
test('null и обязательность — отдельно: каждое значение отправителя должен принять получатель (R4 плана 1.70)', () => {
  const got = (a: any, b: any) => { const x = between(external(a), receiver(b)); return x.unchecked.length ? `? ${x.unchecked.map(u => u.text).join()}` : x.routes.flatMap(r => r.problems).join('; ') || 'ok'; };
  const o = (x: any, need: boolean) => ({ type: 'object', ...(need ? { required: ['x'] } : {}), properties: { x } }), int = { type: 'integer' }, maybe = { type: ['integer', 'null'] };
  const NULL = 'x: приходит null, а получатель его не принимает', NEED = 'x: у отправителя необязательное, а нужно всегда';
  for (const sn of [false, true]) for (const sNeed of [false, true]) for (const rn of [false, true]) for (const rNeed of [false, true]) {
    const want = [...(rNeed && !sNeed ? [NEED] : []), ...(sn && !rn ? [NULL] : [])].join('; ') || 'ok';
    assert.equal(got(o(sn ? maybe : int, sNeed), o(rn ? maybe : int, rNeed)), want, JSON.stringify({ sn, sNeed, rn, rNeed }));
  }
  assert.equal(got({ type: ['string', 'null'] }, str), 'данные: приходит null, а получатель его не принимает');
  assert.equal(got({ type: 'array', items: { type: ['string', 'null'] } }, { type: 'array', items: str }), '[]: приходит null, а получатель его не принимает');
  assert.equal(got({ type: 'object', additionalProperties: maybe }, { type: 'object', additionalProperties: int }), '{}: приходит null, а получатель его не принимает');
  assert.equal(got(o(o(maybe, true), true), o(o(int, true), true)), 'x.x: приходит null, а получатель его не принимает');
  // записи одного и того же «строка или null»
  const either = [{ type: ['string', 'null'] }, { oneOf: [str, { type: 'null' }] }, { anyOf: [{ type: 'null' }, str] }, { oneOf: [str, { const: null }] }, { anyOf: [{ type: ['string', 'null'] }, { enum: [null] }] }];
  for (const a of either) { assert.equal(got(o(a, true), o(str, true)), NULL); for (const b of either) assert.equal(got(o(a, true), o(b, true)), 'ok', JSON.stringify([a, b])); }
  // oneOf — ровно один: null, подходящий обоим вариантам, не подходит
  assert.equal(got(o({ oneOf: [{ type: ['string', 'null'] }, { type: 'null' }] }, true), o(str, true)), 'ok');
  // enum и const: null — такое же значение
  const e = (...v: any[]) => ({ type: ['string', 'null'], enum: v });
  assert.equal(got(o(e('a', null), true), o(e('a'), true)), NULL);
  assert.equal(got(o(e('a'), true), o(str, true)), 'ok');
  assert.equal(got(o({ const: null }, true), o(int, true)), NULL);
  assert.equal(got(o({ const: null }, true), o(maybe, true)), 'ok');
  assert.equal(got(o(maybe, true), o({ const: null }, true)), 'x: приходит integer, а нужно только null');
  assert.equal(got(o({ enum: ['a', 'b'] }, true), o({ type: 'string', enum: ['a'] }, true)), 'x: получатель не знает значений "b"');
  assert.match(got(o({ type: 'string', enum: [null] }, true), o(str, true)), /^\? схема не допускает ни одного значения/);
  assert.match(got(o({ type: 'string', oneOf: [str, { type: 'null' }] }, true), o(str, true)), /^\? oneOf вместе с type не сверяется/);
  assert.equal(got(o({}, true), o(int, true)), 'x: приходит любое, а нужно integer');
  assert.equal(got(o(maybe, true), o({ description: 'что угодно' }, true)), 'ok');
  assert.deepEqual([got(o(int, true), o({ type: 'number' }, true)), got(o({ type: 'number' }, true), o(int, true))], ['ok', 'x: приходит number, а нужно integer']);
  // обещанный ключ без описания годится, только если получателю всё равно, что в нём; словарь отправителя описывает и его
  const promised = { type: 'object', required: ['x'] };
  assert.deepEqual([got(promised, o({}, true)), got(promised, o(int, true)), got(promised, { type: 'object', required: ['x'] }), got({ type: 'object' }, { type: 'object', required: ['x'] })], ['ok', `x: приходит любое, а нужно integer${LOOSE}`, 'ok', 'нет поля x']);
  assert.deepEqual([got(promised, o(int, false)), got(promised, o({}, false)), got({ type: 'object' }, o(int, false))], [`x: приходит любое, а нужно integer${LOOSE}`, 'ok', `x: приходит любое, а нужно integer${LOOSE}`]);   // не описано и не запрещено: придёт что угодно
  assert.equal(got({ type: 'object', additionalProperties: str }, o(int, false)), 'x: приходит string, а нужно integer');
  // порядок обновления: отправитель начал слать null — сначала получатель; получатель перестал брать — дочитать тему
  const v = (a: any, b: any) => [{ service: 'a', doc: external(o(a, true)) }, { service: 'b', doc: receiver(o(b, true)) }], order = (was: any[], now: any[]) => upgrades(now, was).map(u => u.order);
  assert.deepEqual([order(v(int, int), v(maybe, maybe)), order(v(maybe, maybe), v(int, int))], [['receiver-first'], ['sender-first']]);
});

const said = (a: any, b: any) => { const x = between(external(a), receiver(b)); return x.unchecked.length ? `? ${x.unchecked.map(u => u.text).join()}` : x.routes.flatMap(r => r.problems).join('; ') || 'ok'; };
test('поле, которого отправитель не описал: открытая схема пропустит любое значение, закрытая — ни одного (R2 плана 1.82)', () => {
  const int = { type: 'integer' }, want = { type: 'object', properties: { x: int } }, open = { type: 'object' }, ANY = `x: приходит любое, а нужно integer${LOOSE}`;
  for (const [more, verdict] of [[undefined, ANY], [true, ANY], [{}, ANY], [{ description: 'что угодно' }, ANY], [false, 'ok'], [int, 'ok'], [str, 'x: приходит string, а нужно integer']] as const) {
    const a = { ...open, ...(more === undefined ? {} : { additionalProperties: more }) };
    assert.equal(said(a, want), verdict, JSON.stringify(more));
    const nested = (s: any) => ({ type: 'object', additionalProperties: false, required: ['in'], properties: { in: s } }), list = (s: any) => ({ type: 'array', items: s }), maybe = (s: any) => ({ oneOf: [s, { type: 'null' }] });
    assert.deepEqual([said(nested(a), nested(want)), said(list(a), list(want)), said(maybe(a), maybe(want))], [verdict.replace('x:', 'in.x:'), verdict.replace('x:', '[].x:'), verdict]);
    // явное поле важнее словаря; лишнее, о котором получатель не говорит, не мешает
    assert.equal(said({ ...a, properties: { x: int } }, want), 'ok');
    assert.equal(said(a, { type: 'object', properties: { y: {} } }), 'ok');
  }
  // одноимённые поля разных уровней
  assert.equal(said({ type: 'object', properties: { x: int, in: { type: 'object' } }, required: ['in'] }, { type: 'object', properties: { x: int, in: want } }), ANY.replace('x:', 'in.x:'));
  // обязательное поле не описано, а лишние запрещены: такого сообщения не бывает — ни «сошлось», ни «не сошлось»
  for (const [a, b] of [[{ ...open, required: ['x'], additionalProperties: false }, want], [open, { ...open, required: ['x'], additionalProperties: false }]]) assert.match(said(a, b), /^\? схема не допускает ни одного объекта: x — обязательное/);
  // получатель без типа: правила об объекте чисел не касаются
  assert.equal(said(int, { properties: { x: int }, required: ['x'], items: str }), 'ok');
  // отправитель открыл схему — сначала получатель
  const v = (a: any, b: any) => [{ service: 'a', doc: external(a) }, { service: 'b', doc: receiver(b) }], shut = { ...open, additionalProperties: false }, all = { type: 'object', properties: { x: {} } };
  assert.deepEqual([...upgrades(v(open, all), v(shut, want)), ...upgrades(v(shut, want), v(open, all))].map(u => [u.order, Object.values(u.fits).join(' ')]), [['receiver-first', 'ok mismatch ok ok'], ['sender-first', 'ok ok mismatch ok']]);
});

test('const и enum: порядок полей объекта не важен, элементов списка — важен (R3 плана 1.82)', () => {
  const xy = { x: 1, y: 2 }, yx = { y: 2, x: 1 }, forms: ((v: any) => any)[] = [v => ({ const: v }), v => ({ enum: [v] }), v => ({ enum: ['другое', v] }), v => ({ const: { in: v } }), v => ({ const: [0, v] })];
  for (const f of forms) {
    assert.equal(said(f(xy), f(yx)), 'ok');
    for (const other of [{ x: 1, y: 3 }, { x: 1 }, { x: 1, y: null }, { x: 1, y: '2' }, { x: 1, y: 2, z: 0 }]) for (const [a, b] of [[xy, other], [other, xy]]) assert.match(said(f(a), f(b)), /^данные: получатель не знает значений /, JSON.stringify([a, b]));
  }
  assert.equal(said({ const: xy, enum: [yx, 5] }, { enum: [yx] }), 'ok');
  assert.equal(said({ enum: [xy, 'a', 0] }, { enum: [0, 'a', yx] }), 'ok');
  assert.equal(said({ const: [1, 2] }, { const: [2, 1] }), 'данные: получатель не знает значений [1,2]');
  assert.equal(said({ const: '1' }, { enum: [1, '2'] }), 'данные: получатель не знает значений "1"');
  assert.equal(said({ const: xy }, { const: { x: 1, y: 3 } }), 'данные: получатель не знает значений {"x":1,"y":2}');
  assert.equal(said({ type: 'boolean' }, { enum: [true, false] }), 'ok');
  assert.equal(said({ type: 'integer' }, { enum: [1, 2, 3, 4, 5, 6, 7] }), 'данные: приходит любое значение integer, а нужно одно из 1, 2, 3, 4, 5 и ещё 2');
  assert.ok(said({ const: 'я'.repeat(5000) }, { const: 'б' }).length < 200);
  const v = (x: any) => [{ service: 'a', doc: external({ const: x }) }, { service: 'b', doc: receiver({ const: x }) }];
  assert.deepEqual(upgrades(v(xy), v(yx)).map(u => u.order), ['any']);
});

test('перечисленные значения сверяются по одному: тип, поля, элементы, null, пустой набор (R4 плана 1.82)', () => {
  const int = { type: 'integer' }, num = (x: any) => ({ type: 'number', ...x }), obj = { type: 'object', required: ['x'], properties: { x: int } }, NONE = /^\? схема не допускает ни одного значения/;
  assert.deepEqual([num({ const: 1 }), num({ enum: [1, 2] }), num({ enum: [1, 1.5] }), num({}), { enum: [1, null] }, num({ const: 0 })].map(a => said(a, int)),
    ['ok', 'ok', 'данные: приходит 1.5, а нужно integer', 'данные: приходит number, а нужно integer', 'данные: приходит null, а получатель его не принимает', 'ok']);
  for (const v of [0, false, '']) assert.deepEqual([said({ const: v }, { enum: [v] }), said({ const: v }, { type: 'array' })], ['ok', `данные: приходит ${JSON.stringify(v)}, а нужно array`]);
  for (const b of [int, str, {}, { enum: [1, 2] }]) assert.match(said({ const: 1, enum: [2] }, b), NONE);
  // объект и список: поле за полем
  assert.equal(said({ const: { x: 1 } }, obj), 'ok');
  assert.equal(said({ const: { x: 'a' } }, obj), 'x: приходит "a", а нужно integer');
  assert.equal(said({ enum: [{ x: 1 }, { y: 1 }] }, obj), 'нет поля x в значении {"y":1}');
  assert.equal(said({ const: { x: 1, y: 'a' } }, { type: 'object', properties: { x: int }, additionalProperties: int }), 'y: приходит "a", а нужно integer');
  assert.equal(said({ const: [{ x: 1 }, { x: null }] }, { type: 'array', items: obj }), '[].x: приходит null, а получатель его не принимает');
  // значение, которое не подходит под свою же схему, не бывает — у обеих сторон
  assert.equal(said({ ...obj, enum: [{ x: 1 }, { x: 'a' }, {}] }, obj), 'ok');
  assert.match(said({ ...obj, const: { x: 'a' } }, obj), NONE);
  assert.match(said({ const: { x: 1 } }, { const: { x: 1 }, properties: { x: str } }), NONE);
  // чего в схеме отправителя не прочитать, то и о значении не сказать
  assert.match(said({ const: { x: 1 }, properties: { x: { not: str } } }, obj), /^\? по этой схеме не проверить значение из const или enum/);
  // единица записана у поля — сверяется и у перечисленных значений
  assert.equal(said({ const: { x: 1 }, properties: { x: { type: 'integer', 'x-unit': 'rub' } } }, { type: 'object', properties: { x: { type: 'integer', 'x-unit': 'kopeck' } } }), 'x: единица у отправителя — rub, у получателя — kopeck');
  // дерево у получателя: обход кончается вместе со значением
  const tree = { type: 'object', properties: { next: { $ref: '#/components/schemas/Tree' } } };
  const x = between(external({ const: { next: { next: {} } } }), external(S('Tree'), { Tree: tree }, d => { d.operations = receiver(str).operations; d.channels = receiver(S('Tree')).channels; }));
  assert.deepEqual([x.unchecked, x.routes.map(r => r.status)], [[], ['ok']]);
});

test('единица и масштаб: та же форма с другим смыслом — не «сошлось»; названы одной стороной — предупреждение (D5 плана 1.70)', () => {
  const o = (x: any) => ({ type: 'object', required: ['x'], properties: { x } }), n = (more: any = {}) => ({ type: 'integer', ...more }), rub = n({ 'x-unit': 'ruble' }), kop = n({ 'x-unit': 'kopeck' });
  const got = (a: any, b: any) => { const r = between(external(o(a)), receiver(o(b))).routes[0]; return [r.status, ...r.problems, ...r.notes]; };
  assert.deepEqual(got(rub, kop), ['mismatch', 'x: единица у отправителя — ruble, у получателя — kopeck']);
  assert.deepEqual(got(n({ 'x-scale': 2 }), n({ 'x-scale': 3 })), ['mismatch', 'x: знаков после запятой у отправителя — 2, у получателя — 3']);
  assert.deepEqual([got(kop, kop), got(n(), n()), got(kop, {})], [['ok'], ['ok'], ['ok']]);
  assert.deepEqual(got(kop, n()), ['ok', 'смысл чисел не сверен: x (единица kopeck — только у отправителя)']);
  assert.deepEqual(got(n(), n({ 'x-scale': 2 })), ['ok', 'смысл чисел не сверен: x (знаков после запятой 2 — только у получателя)']);
  // необязательное значение: единица — внутри варианта или на обёртке; список — у элемента
  const maybe = (x: any, more: any = {}) => ({ anyOf: [x, { type: 'null' }], ...more });
  for (const a of [maybe(rub), maybe(n(), { 'x-unit': 'ruble' })]) assert.equal(got(a, maybe(kop))[0], 'mismatch', JSON.stringify(a));
  assert.deepEqual(got({ type: 'array', items: rub }, { type: 'array', items: kop })[1], 'x[]: единица у отправителя — ruble, у получателя — kopeck');
  // обе стороны перешли на другую единицу: сообщения, уже лежащие в теме, новый получатель понял бы неверно
  const v = (x: any) => [{ service: 'a', doc: external(o(x)) }, { service: 'b', doc: receiver(o(x)) }];
  assert.deepEqual(upgrades(v(kop), v(rub)).map(u => [u.order, Object.values(u.fits).join(' ')]), [['transition', 'ok mismatch mismatch ok']]);
});

// Таблица D/R5 плана 1.82: ответы записаны руками по смыслу, а не взяты у routes, — Ajv единиц не проверяет и ошибку здесь не увидел бы
test('единица и масштаб: таблица ответов для всех записей числа — с типом, без типа, ссылкой, с null', () => {
  const FORMS: Record<string, (x: any) => { schema: any; schemas?: any; typed: boolean }> = {
    'с типом': x => ({ schema: { type: 'integer', ...x }, typed: true }),
    'без типа': x => ({ schema: { ...x }, typed: false }),
    'ссылка на тип': x => ({ schema: S('Sum'), schemas: { Sum: { type: 'integer', ...x } }, typed: true }),
    'ссылка без типа': x => ({ schema: S('Sum'), schemas: { Sum: { ...x } }, typed: false }),
    'ссылка через ссылку': x => ({ schema: S('Sum'), schemas: { Sum: S('Base'), Base: { type: 'integer', ...x } }, typed: true }),
  };
  // у отправителя, у получателя → сходится ли; у кого одного названо
  const TABLE: [string | undefined, string | undefined, 'ok' | 'mismatch', ('отправителя' | 'получателя')?][] = [
    [undefined, undefined, 'ok'], ['A', 'A', 'ok'], ['A', 'B', 'mismatch'], ['B', 'A', 'mismatch'], ['A', undefined, 'ok', 'отправителя'], [undefined, 'A', 'ok', 'получателя'],
  ];
  const MEANINGS = [['x-unit', { A: 'RUB', B: 'USD' }, 'единица'], ['x-scale', { A: 0, B: 2 }, 'знаков после запятой']] as const;
  const wrong: string[] = []; let seen = 0;
  for (const [key, values, label] of MEANINGS) for (const [mine, its, status, only] of TABLE) for (const [an, af] of Object.entries(FORMS)) for (const [bn, bf] of Object.entries(FORMS)) {
    const at = (k?: string) => (k ? { [key]: (values as any)[k] } : {}), a = af(at(mine)), b = bf(at(its));
    if (!a.typed && b.typed) continue;   // отправитель не обещал и целого: это другая ошибка, о типе
    const wrap = (x: typeof a, d: (s: any, c: any) => any) => d({ type: 'object', properties: { x: x.schema } }, x.schemas ?? {});
    const r = between(wrap(a, external), wrap(b, receiver)), got = r.unchecked.length ? ['unchecked', ...r.unchecked.map(u => u.text)] : r.routes.flatMap(q => [q.status, ...q.problems, ...q.notes]);
    // получатель, который о числе не сказал ничего, не обязан сверять и единицу
    const note = only && !(only === 'отправителя' && !b.typed) ? [`смысл чисел не сверен: x (${label} ${(values as any).A} — только у ${only})`] : [];
    const want = [status, ...(status === 'mismatch' ? [`x: ${label} у отправителя — ${(values as any)[mine!]}, у получателя — ${(values as any)[its!]}`] : note)];
    seen++;
    if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${key}, ${an} (${mine ?? '—'}) → ${bn} (${its ?? '—'}): ${got.join('; ')} вместо ${want.join('; ')}`);
  }
  assert.deepEqual([wrong, seen], [[], 2 * 6 * 19]);
});

test('выбранная схема прочитана целиком: битая ссылка видна, куда бы сверка ни дошла (R5 плана 1.70)', () => {
  const lost = { type: 'object', properties: { lost: { $ref: '#/missing' } } }, any = { type: 'object' };
  const seen = (x: ReturnType<typeof between>) => [x.routes.map(r => r.status), x.unchecked.map(u => [u.operation, u.at, u.ref])];
  const LOST = [['sendA', `${PAIR}/properties/lost`, '#/missing']];
  assert.deepEqual(seen(between(external(lost), receiver(any))), [[], LOST]);
  assert.deepEqual(seen(between(external(lost), receiver({}))), [[], LOST]);
  assert.deepEqual(seen(eventRoutes([{ service: 'a', doc: external(lost) }])), [[], LOST]);                 // получателя нет
  assert.deepEqual(seen(between(external(lost), receiver(str)))[1], LOST);                                   // разошлось раньше
  assert.deepEqual(seen(between(external(lost, {}, d => { d.missing = str; }), receiver(any))), [['ok'], []]);
  // в невыбранном сообщении — не мешает; компонент двух операций — по разу у каждой
  const both = (edit: (d: any) => void) => external(any, { Lost: lost }, d => { d.channels.a.messages.Other = { payload: S('Lost') }; d.operations.sendA.messages = [{ $ref: '#/channels/a/messages/Sent' }]; edit(d); });
  assert.deepEqual(seen(between(both(() => {}), receiver(any))), [['ok'], []]);
  const twice = both(d => { d.operations.sendB = { action: 'send', channel: { $ref: '#/channels/a' }, messages: [{ $ref: '#/channels/a/messages/Other' }] }; d.operations.sendC = structuredClone(d.operations.sendB); });
  assert.deepEqual(eventRoutes([{ service: 'a', doc: twice }, { service: 'b', doc: receiver(any) }, { service: 'c', doc: receiver(any) }]).unchecked.map(u => u.operation), ['sendB', 'sendC']);
  // все места схем; в данных $ref — обычный ключ; незнакомая запись — не ошибка документа
  const gone = { $ref: '#/missing' }, count = (x: any) => eventRoutes([{ service: 'a', doc: external(x) }]).unchecked.length;
  for (const x of [{ items: gone }, { items: [str, gone] }, { prefixItems: [gone] }, { additionalProperties: gone }, { patternProperties: { a: gone } }, { allOf: [str, gone] }, { anyOf: [gone, str] }, { oneOf: [str, gone] }, { not: gone }, { if: gone }, { properties: { a: { items: { properties: { b: gone } } } } }, { required: 'x' }]) assert.equal(count(x), 1, JSON.stringify(x));
  for (const x of [{ examples: [gone] }, { default: gone }, { const: gone }, { enum: [gone] }, { additionalProperties: false }, { patternProperties: { a: str } }, { properties: { $ref: str } }]) assert.equal(count(x), 0, JSON.stringify(x));
  // конверт и рекурсивное дерево; объём ограничен
  const enveloped = { allOf: [S('Envelope'), { properties: { data: S('Data') } }] }, Envelope = { type: 'object', properties: Object.fromEntries(['id', 'type', 'source', 'data'].map(k => [k, {}])) };
  assert.equal(eventRoutes([{ service: 'a', doc: external(enveloped, { Envelope, Data: lost }) }]).unchecked.length, 1);
  assert.deepEqual(eventRoutes([{ service: 'a', doc: external(S('T'), { T: { type: 'object', properties: { kids: { type: 'array', items: S('T') } } } }) }]).unchecked, []);
  const huge = { type: 'object', properties: Object.fromEntries(Array.from({ length: 21_000 }, (_, i) => [`f${i}`, str])) };
  assert.deepEqual(eventRoutes([{ service: 'a', doc: external(huge) }]).unchecked.map(u => u.reason), ['limit']);
});

// --- план после 1.78.0 ---
const tree = (next: any, more: any = {}) => ({ Tree: { type: 'object', properties: { next }, ...more } }), T = { $ref: '#/components/schemas/Tree' }, orNull = (x: any) => ({ anyOf: [x, { type: 'null' }] });
const pair = (a: any, b: any) => [{ service: 'a', doc: external(T, a) }, { service: 'b', doc: receiver(T, b) }];

test('рекурсивная схема: null, тип и единица сверяются и там, где дерево замыкается; порядок обновления — receiver-first (R2 плана 1.78)', () => {
  const old = tree(T), next = tree(orNull(T)), NULL = 'next: приходит null, а получатель его не принимает';
  const seen = (a: any, b: any) => { const x = eventRoutes(pair(a, b)); assert.deepEqual(x.unchecked, []); return x.routes.flatMap(r => r.problems); };
  assert.deepEqual([seen(next, old), seen(old, old), seen(next, next), seen(old, next)], [[NULL], [], [], []]);
  const up = (was: any[], now: any[]) => upgrades(now, was).map(u => [u.order, u.fits, u.problems.newToOld, u.problems.oldToNew]);
  assert.deepEqual(up(pair(old, old), pair(next, next)), [['receiver-first', { oldOld: 'ok', newToOld: 'mismatch', oldToNew: 'ok', newNew: 'ok' }, [NULL], []]]);
  assert.deepEqual(up(pair(next, next), pair(old, old)), [['sender-first', { oldOld: 'ok', newToOld: 'ok', oldToNew: 'mismatch', newNew: 'ok' }, [], [NULL]]]);
  assert.match(upgradesText(upgrades(pair(old, old), pair(next, next))).join('\n'), /дочит|когда прочитаны все сообщения прежнего/);
  assert.deepEqual(up(pair(old, old), pair(old, next)).map(u => u[0]), ['any']);
  // круг через две схемы, список потомков, oneOf, единица у ссылки на то же дерево, два пути к одной паре
  const two = (n: any) => ({ Tree: { type: 'object', properties: { b: S('B') } }, B: { type: 'object', properties: { a: n } } });
  assert.deepEqual(seen(two(orNull(T)), two(T)), ['b.a: приходит null, а получатель его не принимает']);
  const kids = (n: any) => tree(T, { properties: { kids: { type: 'array', items: n } } });
  assert.deepEqual(seen(kids(orNull(T)), kids(T)), ['kids[]: приходит null, а получатель его не принимает']);
  assert.deepEqual(seen(kids({ oneOf: [T, { type: 'null' }] }), kids(orNull(T))), []);
  const unit = (u: string) => tree(orNull(T), { properties: { next: { anyOf: [T, { type: 'null' }], 'x-unit': u } } });
  assert.deepEqual(seen(unit('RUB'), unit('USD')), ['next: единица у отправителя — RUB, у получателя — USD']);
  const both = (l: any, r: any) => tree(T, { properties: { left: l, right: r } });
  assert.deepEqual(seen(both(T, orNull(T)), both(T, T)), ['right: приходит null, а получатель его не принимает']);
  assert.deepEqual(seen(both(orNull(T), orNull(T)), both(T, T)).length, 2);
  // «любое» на том же месте — не то же, что само дерево: поля, которых отправитель не описал, не сошлись
  assert.deepEqual(seen({ Tree: { type: 'object', properties: { next: T } } }, tree(T, { required: ['id'], properties: { id: str, next: T } })), ['нет поля id']);
  // чистый круг ссылок — не дерево
  assert.deepEqual(eventRoutes(pair({ Tree: S('Loop'), Loop: T }, old)).unchecked.map(u => u.reason), ['cycle']);
});

test('единицы сверяются и без типа: корень, поле, список, словарь, дерево, null (R6 плана 1.78)', () => {
  const o = (x: any) => ({ type: 'object', properties: { x } }), RUB = { type: 'integer', 'x-unit': 'RUB' }, USD = { 'x-unit': 'USD' };
  const got = (a: any, b: any) => { const x = between(external(a), receiver(b)); return x.unchecked.length ? x.unchecked.map(u => u.text) : x.routes.flatMap(r => [r.status, ...r.problems, ...r.notes]); };
  const places: [(x: any) => any, string][] = [[x => x, 'данные'], [o, 'x'], [x => ({ type: 'array', items: x }), '[]'], [x => ({ type: 'object', additionalProperties: x }), '{}'], [x => o(o(x)), 'x.x']];
  for (const [at, name] of places) {
    assert.deepEqual(got(at(RUB), at(USD)), ['mismatch', `${name}: единица у отправителя — RUB, у получателя — USD`]);
    assert.deepEqual(got(at({ type: 'integer', 'x-scale': 0 }), at({ 'x-scale': 2 })), ['mismatch', `${name}: знаков после запятой у отправителя — 0, у получателя — 2`]);
    assert.deepEqual(got(at(RUB), at({ 'x-unit': 'RUB' })), ['ok']);
    assert.deepEqual([got(at(RUB), at({})), got(at({ type: 'integer' }), at({}))], [['ok'], ['ok']]);   // получатель о числе ничего не сказал
    assert.deepEqual(got(at({ type: 'integer' }), at(USD)), ['ok', `смысл чисел не сверен: ${name} (единица USD — только у получателя)`]);
    assert.deepEqual(got(at(orNull(RUB)), at(USD)), ['mismatch', `${name}: единица у отправителя — RUB, у получателя — USD`]);
  }
  assert.deepEqual(got(o({ type: 'null' }), o(USD)), ['ok']);
  assert.deepEqual(got(o({ anyOf: [RUB, { type: 'null' }], 'x-unit': 'USD' }), o(orNull(RUB))), ['x-unit записан дважды по-разному: RUB и USD']);
  const v = (x: any) => [{ service: 'a', doc: external(o({ type: 'integer', ...x })) }, { service: 'b', doc: receiver(o(x)) }];
  assert.deepEqual(upgrades(v(USD), v({ 'x-unit': 'RUB' })).map(u => u.order), ['transition']);
});

test('ошибка записи схемы названа точным местом; те же слова в данных и незнакомая запись — не ошибка (R4, R5 плана 1.78)', () => {
  const of = (x: any) => eventRoutes([{ service: 'a', doc: external(x) }]).unchecked.map(u => [u.reason, u.at.replace(PAIR, ''), u.text]), id = { id: str }, gone = { $ref: '#/missing' };
  const wrong: [any, string, RegExp][] = [
    [{ type: 'object', required: { includes: 1 }, properties: { data: { type: 'integer' } } }, '/required', /^required — не список, а объект/],
    [{ type: 'object', required: 5, properties: { data: str } }, '/required', /number 5/],
    [{ required: [null] }, '/required/0', /нужна строка, а не null/], [{ required: ['id', 'id'], properties: id }, '/required/1', /"id" повторяется/],
    [{ properties: { x: { type: 'bogus' } } }, '/properties/x/type', /нет такого типа "bogus"/], [{ type: ['string', 'bogus'] }, '/type/1', /нет такого типа/],
    [{ type: [] }, '/type', /пустой список/], [{ type: 5 }, '/type', /number 5/], [{ type: ['null', 'null'] }, '/type/1', /повторяется/], [{ type: null }, '/type', /null/],
    [{ dependencies: { x: gone } }, '/dependencies/x', /по ссылке ничего нет/], [{ dependencies: { x: [1] } }, '/dependencies/x/0', /нужна строка/], [{ dependencies: [] }, '/dependencies', /не объект/], [{ dependencies: { x: 'y' } }, '/dependencies/x', /схема — не объект/],
    [{ dependentRequired: { x: 'y' } }, '/dependentRequired/x', /не список/], [{ dependentSchemas: { x: gone } }, '/dependentSchemas/x', /ничего нет/], [{ patternProperties: { a: { items: { required: [null] } } } }, '/patternProperties/a/items/required/0', /null/],
    [{ properties: [] }, '/properties', /не объект, а список/], [{ properties: { a: 5 } }, '/properties/a', /схема — не объект/], [{ items: 'x' }, '/items', /схема — не объект/], [{ items: [{ items: [{ type: 'x' }] }] }, '/items/0/items/0/type', /типа/],
    [{ additionalProperties: 'x' }, '/additionalProperties', /не объект/], [{ additionalProperties: [] }, '/additionalProperties', /не объект/], [{ enum: 'a' }, '/enum', /не список/], [{ format: 5 }, '/format', /не строка/], [{ anyOf: [] }, '/anyOf', /непустой/], [{ oneOf: {} }, '/oneOf', /непустой/], [{ allOf: 5 }, '/allOf', /непустой/], [{ anyOf: [str, gone] }, '/anyOf/1', /ничего нет/]];
  for (const [x, at, text] of wrong) { const u = of(x); assert.equal(u.length, 1, JSON.stringify([x, u])); assert.equal(u[0][1], at, JSON.stringify(x)); assert.match(u[0][2], text); assert.notEqual(u[0][0], 'unsupported'); }
  for (const x of [{ required: ['id'], properties: id }, { required: [] }, { dependencies: { x: ['id'], y: str } }, { dependencies: { x: true } }, { examples: [{ dependencies: { x: gone } }], default: { type: 'bogus' }, const: { required: [null] }, enum: [{ type: 5 }] },
    { properties: { $ref: str, type: { type: 'integer' }, required: str } }, { 'x-мой': { type: 'bogus' } }, { items: true }, { additionalProperties: {} }, { незнакомое: 5 }]) assert.deepEqual(of(x), [], JSON.stringify(x));
  // ошибка видна при свободном получателе, при раннем расхождении и при подходящем варианте; исправный маршрут того же файла цел
  const bad = { type: 'object', properties: { x: { type: 'bogus' } } };
  for (const b of [{}, str, { type: 'object' }]) { const x = between(external(bad), receiver(b)); assert.deepEqual([x.routes.filter(r => r.status === 'ok').length, x.unchecked.map(u => u.operation)], [0, ['sendA']], JSON.stringify(b)); }
  // конверт: узнаётся по-прежнему, а его поля могут называться как угодно
  const short = (required: any) => ({ type: 'object', required, properties: { data: { type: 'integer' } } });
  assert.deepEqual(between(external({ type: 'integer' }), receiver(short(['data']))).routes[0].problems, ['приходят только данные, а получатель ждёт конверт: format: data у получателя или format: envelope у отправителя']);
  assert.deepEqual(between(external({ type: 'integer' }), receiver(short({ includes: 1 }))).unchecked.map(u => u.at.split('/').at(-1)), ['required']);
  // заголовки — тоже схема; пределы видны
  const head = external(str, {}, d => { const m = Object.values<any>(d.channels.a.messages)[0]; m.headers = { type: 'object', properties: 5 }; });
  assert.deepEqual(eventRoutes([{ service: 'a', doc: head }]).unchecked.map(u => u.text), ['properties — не объект, а number 5']);
  let deep: any = str; for (let i = 0; i < 150; i++) deep = { type: 'object', properties: { a: deep } };
  assert.deepEqual([between(external(deep), receiver(deep)).routes, between(external(deep), receiver(deep)).unchecked.map(u => u.reason)], [[], ['limit']]);
});

test('порча контракта в любом месте — всегда ответ, а не исключение (R3 плана 1.70)', () => {
  const junk = [null, 5, 'текст', true, [], {}, { $ref: '#/channels/a/messages/%ZZ' }, { $ref: '%' }, { $ref: '#/%C3%28' }, { $ref: '#/a~2' }, { $ref: '#' }, { $ref: '#/' }, { $ref: null }, undefined];
  let count = 0;
  for (const make of [() => structuredClone(sender()), () => lab()]) {
    const places: (string | number)[][] = [], walk = (x: any, path: (string | number)[]) => { if (path.length) places.push(path); if (x && typeof x === 'object') for (const k of Object.keys(x)) walk(x[k], [...path, k]); };
    walk({ channels: make().channels, operations: make().operations, components: make().components }, []);
    for (const path of places.filter((p, i) => p.length > 1 && (p.length < 5 || i % 9 === 0))) for (const [j, x] of junk.entries()) if ((path.length < 4 || (count + j) % 3 === 0)) {
      const d = make(); let o = d; for (const k of path.slice(0, -1)) o = o[k];
      if (x === undefined) { if (Array.isArray(o)) o.splice(Number(path.at(-1)), 1); else delete o[path.at(-1)!]; } else o[path.at(-1)!] = x;
      count++;
      assert.doesNotThrow(() => { const c = [{ service: 'x', doc: d }, { service: 'lab', doc: lab() }]; routesText(eventRoutes(c)); upgrades(c, [{ service: 'x', doc: sender() }]); }, `${path.join('/')} = ${JSON.stringify(x)}`);
    } else count++;
  }
  assert.ok(count > 1000, String(count));
});

test('команда routes: код выхода, код диагностики, ошибки аргументов', () => {
  const run = (...a: string[]) => { const r = spawnSync(process.execPath, [new URL('../bin/specscript.ts', import.meta.url).pathname, 'routes', ...a, '--json'], { cwd: LAB, encoding: 'utf8' }); return { status: r.status, d: JSON.parse(r.stdout) }; };
  const file = (name: string, doc: unknown) => { const f = join(dir, name); writeFileSync(f, typeof doc === 'string' ? doc : JSON.stringify(doc)); return f; };
  const good = run(file('ok.json', sender()));
  const validate = new Ajv().compile(JSON.parse(readFileSync(new URL('../docs/cli-report-v1.schema.json', import.meta.url), 'utf8')));
  assert.equal(validate(good.d) as boolean, true, JSON.stringify(validate.errors));
  assert.deepEqual([good.status, good.d.result.services, good.d.diagnostics], [0, ['lab', 'registry'], []]);
  const bad = run(file('bad.json', sender(d => { delete d.components.schemas.Sent.properties.reading; d.components.schemas.Sent.required = ['meterId', 'marks']; })));
  assert.deepEqual([bad.status, bad.d.diagnostics.map((x: any) => x.code)], [1, ['routes.mismatch']]);
  // прежний контракт: порядок обновления — в отчёте, на код выхода не влияет
  const next = file('next.json', sender()), was = file('was.json', sender(d => { delete d.components.schemas.Sent.properties.reading; d.components.schemas.Sent.required = ['meterId', 'marks']; }));
  const up = run(next, '--was', was);
  assert.equal(validate(up.d) as boolean, true, JSON.stringify(validate.errors));
  assert.deepEqual([up.status, up.d.result.upgrades.map((u: any) => [u.from.event, u.order])], [0, [['MeterRegistered', 'any'], ['Sent', 'sender-first']]]);
  for (const [a, want] of [[['--was'], /нужен файл/], [[next, '--was', file('else.json', external(str))], /сервиса External нет среди сверяемых/], [[next, '--was', join(dir, 'none.json')], /нет файла/]] as const) {
    const r = run(...a);
    assert.equal(r.status, 1, String(a));
    assert.match(r.d.diagnostics[0].message, want);
  }
  // битая ссылка: один разбираемый документ, свой код, без строки «✔»; текстом — то же
  const f = file('ref.json', external(S('Missing'))), lost = run(f);
  assert.equal(validate(lost.d) as boolean, true, JSON.stringify(validate.errors));
  assert.deepEqual([lost.status, lost.d.ok, lost.d.diagnostics.map((x: any) => [x.code, x.location.file])], [1, false, [['routes.unchecked', f]]]);
  const plain = spawnSync(process.execPath, [new URL('../bin/specscript.ts', import.meta.url).pathname, 'routes', f], { cwd: LAB, encoding: 'utf8' });
  assert.equal(plain.status, 1);
  assert.match(plain.stdout, /Не проверено — контракт не прочитан целиком:\n {2}External: sendA/);
  // повреждённая запись (R3): один документ JSON без стека, соседняя операция на месте; у прежнего контракта — замечание, код прежний
  const hurt = (edit: (d: any) => void) => external(S('ReadingArrived'), arrived(), d => { d.operations.op = { action: 'send', channel: { $ref: '#/channels/a' } }; edit(d); });
  for (const [name, edit, at] of [['empty', (d: any) => { d.operations.op = {}; }, /op — #\/operations\/op: у операции нет action/], ['escape', (d: any) => { d.operations.op.messages = [{ $ref: '#/channels/a/messages/%ZZ' }]; }, /op — #\/operations\/op\/messages\/0 → #\/channels\/a\/messages\/%ZZ: ссылка записана с ошибкой/]] as const) {
    const f = file(`${name}.json`, hurt(edit)), raw = spawnSync(process.execPath, [new URL('../bin/specscript.ts', import.meta.url).pathname, 'routes', f, '--json'], { cwd: LAB, encoding: 'utf8' }), d = JSON.parse(raw.stdout);
    assert.equal(validate(d) as boolean, true, JSON.stringify(validate.errors));
    assert.deepEqual([raw.status, d.ok, raw.stderr, d.diagnostics.map((x: any) => [x.code, x.location.file])], [1, false, '', [['routes.unchecked', f]]]);
    assert.match(d.diagnostics[0].message, at);
    assert.ok(d.result.routes.some((r: any) => r.from.operation === 'sendA' && r.status === 'ok'));
    const w = run(file('now.json', external(S('ReadingArrived'), arrived())), '--was', f);
    assert.equal(validate(w.d) as boolean, true, JSON.stringify(validate.errors));
    assert.deepEqual([w.status, w.d.diagnostics.map((x: any) => [x.code, x.severity, x.location.file]), w.d.result.wasUnchecked.length, w.d.result.upgrades.map((u: any) => u.order)], [0, [['routes.was-unchecked', 'warning', f]], 1, ['unknown']]);
  }
  // повреждённый required (R4 плана 1.78): публичная команда — один документ, место названо, соседний маршрут цел; тот же файл прежним контрактом — предупреждение
  const torn = file('required.json', hurt(d => { d.channels.a.messages.Broken = { payload: { type: 'object', required: { includes: 1 }, properties: { data: { type: 'integer' } } } }; d.operations.op.messages = [{ $ref: '#/channels/a/messages/Broken' }]; }));
  for (const json of [true, false]) {
    const raw = spawnSync(process.execPath, [new URL('../bin/specscript.ts', import.meta.url).pathname, 'routes', torn, ...(json ? ['--json'] : [])], { cwd: LAB, encoding: 'utf8' });
    assert.deepEqual([raw.status, raw.stderr], [1, '']);
    assert.match(raw.stdout, /op, сообщение Broken — #\/channels\/a\/messages\/Broken\/payload\/required: required — не список, а объект/);
    if (json) { const d = JSON.parse(raw.stdout); assert.equal(d.ok, false); assert.ok(d.diagnostics.every((x: any) => x.code === 'routes.unchecked')); }
  }
  const before = run(next, '--was', was, '--was', torn).d;
  assert.equal(before.command, 'routes');
  assert.match(run(next, '--was', was, '--was', was).d.diagnostics[0].message, /прежний контракт registry уже задан/);
  for (const [arg, want] of [[join(dir, 'none.json'), /нет файла/], [dir, /нет контракта событий/], [file('x.json', '{'), /x\.json/], [file('y.json', {}), /не контракт AsyncAPI/], [file('v2.json', { asyncapi: '2.6.0', channels: {}, operations: {} }), /AsyncAPI 2\.6\.0 не читается/], [file('l.json', { asyncapi: '3.0.0', channels: [], operations: {} }), /не контракт AsyncAPI/], [file('n.json', 'null'), /не контракт AsyncAPI/], [LAB, /два сервиса с именем lab/], ['--what', /неизвестный аргумент/]] as const) {
    const r = run(arg);
    assert.deepEqual([r.status, r.d.diagnostics[0].code], [1, 'cli.option'], arg);
    assert.match(r.d.diagnostics[0].message, want);
  }
});
