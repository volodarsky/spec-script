// Страница «Процессы через события» (D4 плана 1.70). node --test src/processes.test.ts
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { processesOf, processesText, unreached } from './event-process.ts';
import { checkHandlers } from './handlers.ts';
import { impact } from './impact.ts';
import { loadIR } from './lib.ts';
import { circle, eventAnchor, processesMarkdown } from './reading/processes.ts';
import { buildRel, loadProfile, type Profile } from './rel.ts';

const LAB = join(import.meta.dirname, '../../lab'), ir = loadIR(join(LAB, 'out/model.ir.json')), profile = loadProfile(join(LAB, 'profile.yaml')) as Profile;
const render = (p: Profile, handlers: any[] = [], code: any[] = []) => processesMarkdown(ir, p, processesOf('', ir, handlers, code), p.storage?.kind === 'postgres' ? buildRel(ir, p) : undefined);
const section = (md: string, event: string) => md.split(`<a id="${eventAnchor(event)}"></a>`)[1].split('<a id="process-')[0];

test('Case.OpenWithTasks → TaskAdded → тема: обе записи, таблицы шага, граница транзакции', () => {
  const s = section(render(profile), 'TaskAdded'), step = s.split('`Case.OpenWithTasks`')[1].split('\n- ')[0];
  assert.match(step, /создание → Open\]\(model\.md#case-states "step-process-taskadded\|Case\.OpenWithTasks\|fsm-Case-create-\d+"\)/);
  assert.match(step, /Task: \[создание → New\]\(model\.md#task-states "[^"]+"\) \(на каждый элемент списка\)/);
  assert.match(step, /\|kno_case,case_unit_ids,task\|er-map"/);
  assert.match(s, /одна транзакция[\s\S]*Уже после сохранения, отдельно от команды[\s\S]*Тема Kafka\*\* `lab\.task`/);
});

test('обработчик ведёт к следующей команде; круг назван; подписка без описания — неизвестное звено; ничего нет — так и сказано', () => {
  const local = { ...profile, events: { delivery: 'outbox' } } as Profile;
  const md = render(local, [{ on: 'CaseOpened', file: 'go/impl/a.go', calls: ['Case.OpenWithTasks'] }, { on: 'TaskTaken', file: 'go/impl/b.go', note: 'письмо' }], [{ event: 'TaskAdded', file: 'go/impl/subs.go', line: 5 }, { event: 'CaseOpened', file: 'go/impl/a.go', line: 1 }]);
  const opened = section(md, 'CaseOpened');
  assert.match(opened, /Код проекта\*\* `go\/impl\/a\.go`\n  - выполняет \[`Case\.OpenWithTasks`\][\s\S]*события: .*\[TaskAdded\]\(#process-taskadded\)/);
  assert.match(opened, /\*\*Круг:\*\* \[CaseOpened\]\(#process-caseopened\) → \[CaseOpened\]/);
  assert.doesNotMatch(opened, /Неизвестное звено/, 'код уже описан в handlers');
  assert.match(section(md, 'TaskAdded'), /Неизвестное звено\*\* — на событие подписан `go\/impl\/subs\.go`/);
  assert.match(section(md, 'TaskTaken'), /письмо\n  - команд не названо/);
  assert.match(section(md, 'TaskCancelled'), /\*\*Дальше\.\*\* Внутри системы никто не берёт/);
  assert.doesNotMatch(md, /Тема Kafka/);
  // памяти хватает: без таблиц ссылок на схему нет
  assert.doesNotMatch(render({ ...local, storage: undefined } as Profile), /schema\.md/);
});

test('приём своей же темы: сообщение возвращается в систему — путь и круг видны; чужие темы — отдельно', () => {
  const back = { ...profile, events: { ...profile.events, consume: { again: { topic: 'lab.meter', group: 'lab', message: 'ReadingArrived', type: 'MeterRead', command: 'Meter.Report', record: 'meterId' }, ...profile.events!.consume } } } as Profile;
  const md = render(back), read = section(md, 'MeterRead');
  assert.match(read, /Приём той же темы\*\* \(`again`, группа `lab`\)\n  - выполняет \[`Meter\.Report`\]/);
  assert.match(read, /\*\*Круг:\*\*/);
  const outside = md.split('<a id="process-incoming"></a>')[1];
  assert.match(outside, /`gateway\.readings`/);
  assert.doesNotMatch(outside, /`lab\.meter`/);
  assert.doesNotMatch(section(render(profile), 'MeterRead'), /Круг/);
});

test('круг: кратчайший путь; событие, которое в круг только ведёт, не в нём', () => {
  const next = new Map([['A', ['B']], ['B', ['C', 'D']], ['C', ['D']], ['D', ['B']], ['E', ['E']]]);
  assert.deepEqual([circle(next, 'A'), circle(next, 'B'), circle(next, 'E')], [undefined, ['B', 'D', 'B'], ['E', 'E']]);
});

test('HTML: место шага — запросом к странице; в Markdown адрес обычный', () => {
  const html = readFileSync(join(LAB, 'out/html/processes.html'), 'utf8');
  assert.match(html, /href="model\.html\?step=process-taskadded&(amp;)?show=Case\.OpenWithTasks#fsm-Case-create-\d+"/);
  assert.match(html, /href="schema\.html\?step=process-taskadded&(amp;)?show=kno_case,case_unit_ids,task#er-map"/);
  assert.doesNotMatch(html, /title="step-/);
});

test('external: исходы обращения в книге и routes; статус без выхода — ошибка; опоздавший ответ — предупреждение', () => {
  const local = { ...profile, events: { delivery: 'outbox' } } as Profile;
  const handler = (external: any, more = {}) => [{ on: 'CaseOpened', file: 'go/impl/effects.go', ...more, external }];
  const x = { to: 'реестр', answer: ['Ticket.Allocate'], unclear: 'Ticket.Allocate', again: 'Ticket.CloseTicket', repeats: 'сутки' };
  const list = checkHandlers(ir, handler(x), LAB), s = section(render(local, list), 'CaseOpened'), text = processesText(processesOf('', ir, list, [])).join('\n');
  assert.match(s, /обращается к чужому сервису:\*\* реестр\n    - есть ответ: \[`Ticket\.Allocate`\][\s\S]*точно не дошло: код повторяет сам — сутки[\s\S]*исход неизвестен: \[`Ticket\.Allocate`\][\s\S]*отправить снова: \[`Ticket\.CloseTicket`\]\(model\.md#closeticket\) — \S+/);
  assert.match(s, /опоздавший ответ модель не примет:\*\* после \[`Ticket\.Allocate`\]/);
  assert.equal(s.match(/- выполняет \[`Ticket\.Allocate`\]/g)?.length, 1, 'ответ и «неясно» одной командой — один шаг');
  assert.doesNotMatch(s, /выполняет \[`Ticket\.CloseTicket`\]/, 'снова отправляет человек, а не код');
  assert.match(text, /обращается: реестр; ответ — Ticket\.Allocate; исход неизвестен — Ticket\.Allocate, отправить снова — Ticket\.CloseTicket; сам повторяет: сутки\n      ⚠ ответ, опоздавший/);
  const kept = section(render(local, checkHandlers(ir, handler({ ...x, answer: ['Ticket.CloseTicket'], unclear: 'Ticket.Remind', repeats: undefined }), LAB)), 'CaseOpened');
  assert.match(kept, /что делает код, в профиле не сказано/);
  assert.doesNotMatch(kept, /опоздавший/, 'статус не меняется, и ответ из него принимается');
  for (const op of ['Ticket.Allocate', 'Ticket.CloseTicket']) assert.equal(impact(ir, op, [] as any, undefined, list).handlers.length, 1, op);
  for (const [bad, want] of [
    [{ ...x, again: 'Ticket.Allocate' }, /Ticket\.Allocate не выполняется из статуса Allocated, а Ticket\.Allocate оставляет запись в нём/],
    [{ ...x, unclear: 'Ticket.Nope' }, /external\.unclear — команда .*нет команды Ticket\.Nope/],
    [{ ...x, answer: [] }, /external\.answer — непустой список/], [{ ...x, to: '' }, /external\.to/], [{ ...x, retry: 3 }, /нет такой настройки «retry»/], [null, /external — запись/],
  ] as [any, RegExp][]) assert.throws(() => checkHandlers(ir, handler(bad), LAB), want);
  assert.throws(() => checkHandlers(ir, handler(x, { on: 'Ticket.Allocate' }), LAB), /external — у обработчика события/);
});

test('handlers: запись есть, а событие до кода не доходит — названо; view и by вместо подписки', () => {
  const own = mkdtempSync(join(tmpdir(), 'unreached-')), put = (f: string, text: string) => { mkdirSync(dirname(join(own, f)), { recursive: true }); writeFileSync(join(own, f), `package impl\n${text}\n`); };
  try {
    const view = Object.entries<any>(ir.aggregates).flatMap(([, a]) => Object.keys(a.views ?? {}))[0];
    const missed = (more = {}) => unreached(ir, checkHandlers(ir, [{ on: 'CaseOpened', file: 'go/impl/react.go', ...more }], own), own, 'go').map(u => u.message);
    put('go/impl/react.go', '// s.CaseOpened = append(s.CaseOpened, react)');
    put('go/impl/react_test.go', 'func t(s *S) { s.CaseOpened = append(s.CaseOpened, react) }');
    put('go/app/zz_app.go', 'var all = &S{ CaseOpened: []func(){} }');
    assert.match(missed().join(), /^handlers: CaseOpened — go\/impl\/react\.go: подписки на событие в коде нет/, 'комментарий, тест и сгенерированное — не подписка');
    assert.deepEqual(missed({ by: 'опрос раз в минуту' }), []);
    assert.match(missed({ view }).join(), new RegExp(`не вызывает представление ${view}`));
    put('go/impl/react.go', `func run(s *S) { s.${view}(ctx) }`);
    assert.deepEqual(missed({ view }), []);
    // подписывает точка запуска, а не файл обработчика
    put('go/cmd/x/main.go', 'func sub(s *S) {\n\ts.CaseOpened = append(s.CaseOpened, react)\n}');
    assert.deepEqual(missed(), []);
    for (const [more, want] of [[{ view: 'Nope' }, /нет представления Nope/], [{ view, by: 'x' }, /view и by вместе/], [{ by: '' }, /by — текст/]] as [any, RegExp][]) assert.throws(() => missed(more), want);
    assert.throws(() => checkHandlers(ir, [{ on: 'Ticket.Allocate', file: 'go/impl/react.go', by: 'x' }], own), /view и by — у обработчика события/);
    const text = processesText(processesOf('', ir, checkHandlers(ir, [{ on: 'CaseOpened', file: 'go/impl/react.go', view }], own), [])).join('\n');
    assert.match(text, new RegExp(`react\\.go; выбирает записи: ${view}`));
  } finally { rmSync(own, { recursive: true, force: true }); }
});
