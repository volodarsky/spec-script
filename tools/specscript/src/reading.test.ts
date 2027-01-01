// Читаемый вид (1.9.0): опись адресов, факты, тексты и граф книги сценариев.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import { fileURLToPath } from 'node:url';
import { pageInventory, problems, inventory } from './reading/inventory.ts';
import { buildBook, readSpecFiles, type Book } from './reading/book.ts';
import { recordFacts, targetOf, valuesFacts, tableOf, rowModelOf, listTable } from './reading/facts.ts';
import { loadIR } from './lib.ts';
import { loadProfile } from './rel.ts';
import { scAnchor } from './scenario-names.ts';
import { shownValue, moneyText, momentText, moneyLabel } from './labels.ts';
import { buildCard, actionSentence } from './reading/card.ts';
import { scenariosHtml } from './reading/html.ts';
import { scenariosMarkdown } from './reading/markdown.ts';
import { statusGraph, outcomes } from './reading/status.ts';
import { flowSvg, wrap } from './reading/diagrams.ts';
import { apiReader } from './reading/reader.ts';
import { columnUses } from './reading/column-uses.ts';
import { statusHtml, erHtml, erEdges, erTables } from './reading/model-views.ts';
import { buildRel } from './rel.ts';
import { concepts } from './reading/concepts.ts';
import { modelSearch } from './reading/model-search.ts';

const ROOT = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
// книга проекта: IR из out/ (его свежесть проверяет verify), сценарии — из spec/ заново
const bookOf = (project: string, timezone = 'Europe/Moscow'): Book =>
  (pr => buildBook(loadIR(ROOT(`${project}/out/model.ir.json`)), readSpecFiles(ROOT(project)), { ...pr, project: { ...pr.project, name: project.split('/').pop(), timezone } } as any))(loadProfile(ROOT(`${project}/profile.yaml`)));
// текст для сравнения: неразрывные пробелы сумм — как обычные
const show = (...a: Parameters<typeof shownValue>) => N(shownValue(...a));
const money_ = (v: number | bigint) => N(moneyText(v));
const N = <T>(x: T): T => JSON.parse(JSON.stringify(x).replace(/\u00a0/g, ' '));
const baseline = (name: string) => JSON.parse(readFileSync(new URL(`./testdata/reading-1.8/${name}.json`, import.meta.url), 'utf8'));

test('опись страниц: id, явные якоря, заголовки, внутренние ссылки; повторы и битые ссылки, кириллица в адресе', () => {
  const a = pageInventory('<h2 id="содержание">Содержание</h2><a id="sc-x"></a><h3 id="a&amp;b">A &amp; <code>B</code></h3>' +
    '<a href="#sc-x">x</a><a href="#%D1%81%D0%BE%D0%B4%D0%B5%D1%80%D0%B6%D0%B0%D0%BD%D0%B8%D0%B5">c</a><a href="b.html#y">y</a>' +
    '<a href="https://example.org/#z">ext</a><a href="../spec/a.yaml">src</a><a href="#нет">bad</a><p id="sc-x"></p>');
  assert.deepEqual(a.ids, ['содержание', 'sc-x', 'a&b', 'sc-x']);
  assert.deepEqual(a.explicit, ['sc-x']);
  assert.deepEqual(a.headings, [{ level: 2, id: 'содержание', text: 'Содержание' }, { level: 3, id: 'a&b', text: 'A & B' }]);
  assert.deepEqual(a.links, ['#sc-x', '#%D1%81%D0%BE%D0%B4%D0%B5%D1%80%D0%B6%D0%B0%D0%BD%D0%B8%D0%B5', 'b.html#y', '#нет']);
  const b = pageInventory('<h1 id="y">Y</h1><a href="a.html">a</a><a href="c.html#q">c</a>');
  assert.deepEqual(problems({ 'a.html': a, 'b.html': b }), { duplicates: ['a.html: sc-x'], broken: ['a.html: #нет', 'b.html: c.html#q'] });
});

test('книга: главы, разделы и страницы в авторском порядке, три вида действий, индекс операций; якоря 1.8 (D02)', () => {
  // 1.12: + сценарий с шагами в каждом проекте; 1.13: + два сценария гарантий в lab (один из них с шагами);
  // после 1.15.1: + 33 сценария ветклиники, закрывшие пробелы контрольных изменений; этап C после 1.23: + 6; 1.48: + 14 (доступ к спискам филиала, чужой питомец); 1.94: + 22 (файлы к приёму); 1.99.1: + 25 (согласие на операцию); 1.101: + 91 (внешняя лаборатория); 1.105: + 95 (склад препаратов); 1.107: + 86 (календарь и часы работы); 1.111: + 20 (удаление лишних записей)
  for (const [project, name, n, reads] of [['examples/vetclinic', 'vetclinic', 641, 42], ['tools/lab', 'lab', 307, 4]] as const) {
    const b = bookOf(project);
    assert.equal(b.pages.length, n);
    assert.equal(b.pages.filter(p => p.kind === 'read').length, reads);
    assert.ok(b.pages.every(p => p.aggregate && b.ir.aggregates[p.aggregate]), 'операция каждого примера — в модели');
    assert.ok(b.pages.every(p => p.path.startsWith('spec/') && !p.path.includes(ROOT(''))), 'путь — относительно проекта');
    // адреса глав, разделов и сценариев — те же, что в 1.8 (scenarios.html)
    const old = baseline(name)['scenarios.html'].explicit as string[];
    // сценарии с шагами — с 1.12, проверочные сценарии гарантий lab — с 1.13 (их якорей в 1.8 не было)
    // и сценарии ветклиники после 1.15.1 и 1.17 (S2.1–S2.3), закрывшие пробелы контрольных изменений; счётчик lab (@bigint, S3)
    // напоминание позже и отбор по дню (1.42: atTime, addMinutes, startOfDay, @otherwise)
    const later = new Set(['sc-hours-remind-later', 'sc-hours-remind-later-quiet', 'sc-hours-remind-later-new', 'sc-hours-remind-later-zero', 'sc-hours-remind-later-too-far', 'sc-hours-remind-later-minute', 'sc-hours-remind-later-day', 'sc-hours-allocated-on', 'sc-l113-close-guarantees', 'ch-meter', 'ch-meter-meter',
      // необязательная структура (#22)
      'ch-payment', 'ch-payment-payment', 'sc-payment-open', 'sc-payment-try-full', 'sc-payment-try', 'sc-payment-try-zero', 'sc-payment-try-twice', 'sc-payment-reject', 'sc-payment-reject-empty', 'sc-payment-finish', 'sc-payment-finish-empty', 'sc-payment-done', 'sc-payment-from', 'sc-payment-quote', 'sc-payment-quote-zero', 'sc-payment-quote-done',
      // право на запись раньше статуса (@guardFirst, 1.63)
      'sc-release-own', 'sc-release-own-closed', 'sc-release-foreign-closed',
      // записи по списку (createsEach, 1.63)
      'sc-with-tasks-ok', 'sc-with-tasks-none', 'sc-plan-tasks-ok', 'sc-plan-tasks-closed', 'sc-repeat-tasks-ok', 'sc-repeat-tasks-closed',
      // расчёт impl/ (@externalRule с результатом-моделью, 1.64)
      'sc-payment-installment', 'sc-payment-installment-months', 'sc-payment-installment-done', 'sc-payment-installment-steps',
      // удаление записей (@delete, 1.110)
      'ch-shelf', 'ch-shelf-shelf', 'ch-shelf-box', 'sc-shelf-put', 'sc-shelf-put-taken', 'sc-shelf-put-place-taken', 'sc-shelf-delete', 'sc-shelf-delete-closed', 'sc-shelf-delete-without-reason', 'sc-shelf-delete-with-box', 'sc-shelf-delete-spare', 'sc-shelf-delete-near', 'sc-shelf-delete-copy', 'sc-shelf-clear', 'sc-shelf-clear-spare', 'sc-shelf-clear-closed', 'sc-shelf-close', 'sc-shelf-after', 'sc-box-put', 'sc-box-move', 'sc-box-delete', 'sc-box-delete-outer',
      // физическое удаление (1.111) и удаление лишних записей в ветклинике
      'ch-tag', 'ch-tag-tag', 'ch-tag-note', 'sc-tag-add', 'sc-tag-add-taken', 'sc-tag-add-title-taken', 'sc-tag-erase', 'sc-tag-erase-parent', 'sc-tag-erase-noted', 'sc-tag-erase-also', 'sc-tag-erase-with-notes', 'sc-tag-erase-with-notes-also', 'sc-tag-after', 'sc-note-add', 'sc-note-retag', 'sc-note-erase', 'sc-paper-erase', 'sc-paper-erase-signed',
      'ch-owner-removal', 'sc-pet-delete', 'sc-pet-delete-manager', 'sc-pet-delete-no-reason', 'sc-pet-delete-by-owner', 'sc-pet-delete-deceased', 'sc-pet-delete-cancelled-appointment', 'sc-pet-delete-visit', 'sc-pet-delete-vaccination', 'sc-pet-delete-lab-order', 'sc-pet-delete-invoice', 'sc-pet-deleted-after', 'sc-owner-delete', 'sc-owner-delete-with-pets', 'sc-owner-delete-pet-with-history', 'sc-owner-delete-pet-deceased', 'sc-owner-delete-own-history', 'sc-owner-delete-no-reason', 'sc-owner-delete-blocked', 'sc-owner-delete-by-owner', 'sc-owner-deleted-after',
      // документ с файлом (File, @file, 1.97)
      'ch-paper', 'ch-paper-paper', 'sc-paper-add', 'sc-paper-add-draft', 'sc-paper-add-draft-large', 'sc-paper-add-empty', 'sc-paper-add-large', 'sc-paper-add-least', 'sc-paper-replace-least', 'sc-paper-add-type', 'sc-paper-add-untitled', 'sc-paper-copy', 'sc-paper-copy-signed', 'sc-paper-read', 'sc-paper-read-other', 'sc-paper-replace', 'sc-paper-preview', 'sc-paper-preview-large', 'sc-paper-preview-empty', 'sc-paper-preview-least', 'sc-paper-preview-type', 'sc-paper-preview-signed', 'sc-paper-replace-empty', 'sc-paper-replace-large', 'sc-paper-replace-signed', 'sc-paper-replace-type', 'sc-paper-sign', 'sc-paper-sign-twice',
      // приём сообщений Kafka (1.45)
      'sc-meter-import',
      'sc-meter-import-basic',
      'sc-meter-import-future',
      'sc-meter-report',
      'sc-meter-report-back',
      'sc-meter-report-future',
      'sc-meter-report-many',
      'sc-meter-report-same',
      'sc-meter-report-sealed',
      'sc-meter-install',
      'sc-meter-install-min',
      'sc-meter-install-negative',
      'sc-meter-read',
      'sc-meter-read-zero',
      'sc-meter-read-to-limit',
      'sc-meter-read-over-limit',
      'sc-meter-read-negative',
      'sc-meter-seal',
      'sc-meter-sealed',
      'sc-meter-by-id',
      'sc-meter-from',
      'sc-appt-book-owner-blocked',
      'sc-appt-book-pet-deceased',
      'sc-appt-book-clinic-suspended',
      'sc-appt-book-vet-other-clinic',
      'sc-appt-walk-in-owner-blocked',
      'sc-appt-walk-in-pet-deceased',
      'sc-appt-walk-in-clinic-suspended',
      'sc-appt-walk-in-vet-other-clinic',
      'sc-clinic-assign-nurse',
      'sc-clinic-assign-receptionist',
      // этап C после 1.23: утверждены по пробелам coverage
      'sc-clinic-unassign-suspended',
      'sc-clinic-update-suspended',
      'sc-owner-contacts-blocked',
      'sc-inv-insurance-whole',
      'sc-inv-insurance-second-part',
      'sc-inv-pay-second-part',
      'sc-clinic-unassign-nurse',
      'sc-clinic-unassign-receptionist',
      'sc-clinic-unassign-manager',
      'sc-dict-service-price-code-invalid',
      'sc-clinic-open-code-invalid',
      'sc-clinic-update-phone-invalid',
      'sc-owner-register-phone-invalid',
      'sc-owner-contacts-phone-invalid',
      'sc-dict-breed-one-day',
      'sc-dict-breed-period-reversed',
      'sc-dict-service-price-one-day',
      'sc-dict-service-price-period-reversed',
      'sc-dict-species-one-day',
      'sc-dict-species-period-reversed',
      'sc-owner-contacts-email-invalid',
      'sc-staff-hire-name-empty',
      'sc-owner-contacts-name-empty',
      'sc-pet-add-name-empty',
      'sc-owner-block-reason-empty',
      'sc-inv-insurance-policy-empty',
      'sc-inv-insurance-one-kopeck',
      'sc-inv-insurance-zero',
      'sc-inv-insurance-other-clinic',
      'sc-inv-cancel-reason-empty',
      'sc-visit-exam-empty',
      'sc-visit-prescribe-drug-empty',
      'sc-visit-prescribe-dosage-empty',
      'sc-visit-prescribe-other-clinic',
      'sc-visit-remove-service-other-clinic',
      'sc-visit-vaccinate-other-clinic',
      'sc-visit-complete-other-clinic',
      'sc-pet-update-name-empty',
      'sc-pet-allergy-empty',
      'sc-appt-request-reason-empty',
      'sc-appt-book-reason-empty',
      'sc-appt-walk-in-reason-empty',
      'sc-appt-walk-in-other-clinic',
      'sc-appt-cancel-reason-empty',
      'sc-clinic-open-name-empty',
      'sc-clinic-update-name-empty',
      'sc-appt-confirm-vet',
      'sc-appt-cancel-vet',
      'sc-appt-check-in-vet',
      'sc-appt-reschedule-vet',
      'sc-appt-confirm-manager',
      'sc-appt-cancel-manager',
      'sc-appt-check-in-manager',
      'sc-appt-reschedule-manager',
      // 1.48: списки — только своего филиала, чужой питомец
      'sc-appt-of-owner-staff',
      'sc-appt-clinic-day-other-clinic',
      'sc-appt-clinic-day-nurse',
      'sc-appt-clinic-day-manager',
      'sc-visit-pet-history-nurse',
      'sc-visit-pet-history-receptionist',
      'sc-visit-pet-history-manager',
      'sc-appt-book-other-pet',
      'sc-appt-walk-in-other-pet',
      'sc-inv-of-owner-staff',
      'sc-inv-unpaid-other-clinic',
      'sc-inv-revenue-other-clinic',
      'sc-inv-revenue-admin',
      'sc-visit-pet-history-staff',
      // 1.53: мутация AppointmentsOfOwner.@filter:4 оказалась не эквивалентной
      'sc-appt-of-owner-vet-at-desk',
      // 1.94: файлы к приёму
      'ch-visit-consent', 'sc-visit-consent-receptionist', 'sc-visit-consent-vet', 'sc-visit-consent-other-clinic', 'sc-visit-consent-other-vet', 'sc-visit-consent-photo', 'sc-visit-consent-type', 'sc-visit-consent-too-large', 'sc-visit-consent-empty', 'sc-visit-consent-smallest', 'sc-visit-consent-completed', 'sc-visit-consent-replace', 'sc-visit-consent-replace-late', 'sc-visit-consent-replace-undone', 'sc-visit-consent-late-first', 'sc-visit-operation', 'sc-visit-operation-no-consent', 'sc-visit-service-no-consent', 'sc-visit-open-consent-owner', 'sc-visit-open-consent-receptionist', 'sc-visit-open-consent-vet', 'sc-visit-open-consent-manager', 'sc-visit-open-consent-nurse', 'sc-visit-open-consent-other-owner', 'sc-visit-open-consent-other-clinic', 'sc-visit-open-consent-replaced',   // 1.99.1
      'ch-visit-files', 'sc-visit-attach-file', 'sc-visit-attach-file-largest', 'sc-visit-attach-file-smallest', 'sc-visit-attach-file-too-large', 'sc-visit-attach-file-empty', 'sc-visit-attach-file-type', 'sc-visit-attach-file-tenth', 'sc-visit-attach-file-eleventh', 'sc-visit-attach-file-twice', 'sc-visit-attach-file-other-clinic', 'sc-visit-attach-file-completed', 'sc-visit-remove-file', 'sc-visit-remove-file-absent', 'sc-visit-remove-file-other-clinic', 'sc-visit-remove-file-completed', 'sc-visit-open-file-owner', 'sc-visit-open-file-other-owner', 'sc-visit-open-file-staff', 'sc-visit-open-file-nurse', 'sc-visit-open-file-manager', 'sc-visit-open-file-other-clinic', 'sc-visit-open-file-removed']);
    for (const x of [...b.chapters.flatMap(c => [c.anchor, ...c.sections.map(s => s.anchor)]), ...b.pages.map(p => p.anchor)]) if (/^(sc|ch)-lab(-|$)/.test(x) && project !== 'tools/lab') later.add(x);   // 1.101: глава лаборатории
    const added = (x: string) => later.has(x) || /^(ch|sc)-stock(-|$)|^ch-calendar(-|$)|^sc-cal-/.test(x); // склад ветклиники (1.105), календарь (1.107)
    const now = [...b.chapters.flatMap(c => [c.anchor, ...c.sections.filter(s => s.pages.length).map(s => s.anchor)]).filter(x => !added(x)), ...b.pages.filter(p => !p.steps && !added(p.anchor)).map(p => p.anchor)];
    assert.deepEqual([...new Set(now)].sort(), old.filter(a => a !== 'содержание').sort());
    // главы — по имени файла (код символов), внутри — порядок файла; индекс — все страницы по разу
    assert.deepEqual(b.chapters.map(c => c.path), [...b.chapters.map(c => c.path)].sort((x, y) => (x < y ? -1 : 1)));
    assert.deepEqual([...b.byKey.values()].flat().map(p => p.anchor).sort(), b.pages.flatMap(p => p.steps ?? [p]).map(p => p.anchor).sort());   // у многошагового — шаги
    for (const p of b.pages) assert.equal(b.byId.get(p.id), p);
  }
  const vet = bookOf('examples/vetclinic');
  assert.deepEqual(vet.byKey.get('Invoice.Pay')!.map(p => p.id).slice(0, 2), ['inv/pay-part', 'inv/pay-min']);
  const r = vet.byId.get('inv/read-owner')!;
  assert.deepEqual([r.kind, r.key, r.actor], ['read', 'Invoice.read', 'Owner']);
  const q = vet.byId.get('inv/revenue')!;
  assert.deepEqual([q.kind, q.aggregate, q.operation], ['query', 'Invoice', q.scenario.query!.view]);
  assert.equal(vet.project.timezone, 'Europe/Moscow');
});

const frozen = <T>(x: T): T => { if (x && typeof x === 'object') { for (const v of Object.values(x)) frozen(v); Object.freeze(x); } return x; };

test('факты: слои instantiate с источником, расчёт @derived с единицей, null, @scale, вход не меняется; цель действия (D03)', () => {
  const vet = bookOf('examples/vetclinic');
  const pay = vet.byId.get('inv/pay-change')!;
  frozen(pay.scenario);   // запись сценария не меняется ни фактами, ни целью
  const t = targetOf(vet.ir, pay)!;
  assert.deepEqual([t.type, t.index, t.id, t.byDefault], ['Invoice', 0, 'invoice_1', undefined]);
  const { facts, state } = recordFacts(vet.ir, 'Invoice', t.record);
  const f = (k: string) => facts.find(x => x.name === k)!;
  assert.deepEqual([f('id').origin, f('id').explicit], ['given', true]);
  assert.deepEqual([f('total').value, f('total').origin, f('total').sample, f('total').explicit, f('total').type.unit], [230000, 'sample', 'base', false, 'kopeck']);
  assert.deepEqual([f('paid').value, f('paid').origin, f('paid').sample], [100000, 'sample', 'PartiallyPaid']);
  assert.deepEqual([f('status').value, f('status').origin], ['PartiallyPaid', 'given']);
  const rest = f('remaining');
  assert.deepEqual([rest.value, rest.origin, rest.formula, rest.operands, rest.type], [130000, 'calculated', 'self.total - self.paid', ['total', 'paid'], { type: 'int', unit: 'kopeck' }]);
  assert.equal(state.paid, 100000);
  // отказ рядом: без явного id и времени — id из образца, не из соседнего примера
  const over = vet.byId.get('inv/overpay-limit')!;
  assert.equal(targetOf(vet.ir, over)!.id, 'invoice_1');   // id образца — как в сценарии, не UUID домена
  assert.equal(over.at, undefined);
  // фабрика и запрос — цели нет; чтение — запись с id чтения
  const factory = vet.pages.find(p => p.kind === 'command' && (vet.ir.aggregates[p.aggregate!] as any).commands[p.operation].factory)!;
  assert.equal(targetOf(vet.ir, factory), undefined);
  assert.equal(targetOf(vet.ir, vet.byId.get('inv/revenue')!), undefined);
  const read = vet.byId.get('inv/read-owner')!;
  assert.equal(targetOf(vet.ir, read)!.id, read.scenario.read!.id);
  // несколько записей: on — нужная, без on — первая по правилу языка (отмечено)
  const two = (on?: string) => ({ ...pay, ...(on ? { on } : {}), scenario: { ...pay.scenario, given: { Invoice: [{ id: 'a', status: 'Issued' }, { id: 'b', status: 'Issued' }] } } as any });
  assert.deepEqual([targetOf(vet.ir, two('b'))!.index, targetOf(vet.ir, two('b'))!.byDefault], [1, undefined]);
  assert.deepEqual([targetOf(vet.ir, two())!.index, targetOf(vet.ir, two())!.byDefault], [0, true]);
  assert.equal(targetOf(vet.ir, two('нет')), undefined);
  // null в given удаляет значение образца: факт «нет значения» из сценария
  const lab = bookOf('tools/lab');
  const ct = lab.pages.flatMap(p => p.scenario.given.Period ?? []).find(d => d.regionId === null)!;   // образец Period задаёт регион
  assert.equal((lab.ir.aggregates.Period as any).examples.base.regionId, 'msk');
  const reg = recordFacts(lab.ir, 'Period', frozen(ct));
  assert.deepEqual(pick(reg.facts.find(x => x.name === 'regionId')!), { raw: null, absent: true, origin: 'given', explicit: true });
  assert.ok(!('regionId' in reg.state));
  // @scale: «60.00» в given — 6000, исходная запись сохранена
  const lot = lab.byId.get('lot/heavy')!.scenario.given.Lot[0];
  const tons = recordFacts(lab.ir, 'Lot', lot).facts.find(x => x.name === 'tons')!;
  assert.deepEqual([tons.raw, tons.value, tons.type.scale], [lot.tons, 6000, 2]);
  assert.deepEqual(valuesFacts(lab.ir, 'Lot.HeavyLots', { minTons: '50,00' }, { minTons: { type: 'int', scale: 2 } }, 'input').map(x => [x.raw, x.value, x.origin]), [['50,00', 5000, 'input']]);
});
const pick = (f: any) => ({ raw: f.raw, absent: f.absent, origin: f.origin, explicit: f.explicit });

test('значения для людей: копейки, @scale (целое и запись), момент в поясе проекта, дата без сдвига, пустые и отсутствующие (D04a)', () => {
  const vet = bookOf('examples/vetclinic');
  const ir = vet.ir, money = { type: 'int', unit: 'kopeck' }, o = { timezone: 'Europe/Moscow' };
  assert.deepEqual([0, 1, 230000, 140001, -500, 123456789].map(v => show(ir, money, v)), ['0 ₽', '0,01 ₽', '2 300 ₽', '1 400,01 ₽', '−5 ₽', '1 234 567,89 ₽']);
  assert.equal(moneyText(230000), '2\u00a0300\u00a0₽');   // сумма не разрывается переносом
  assert.equal(money_(9007199254740991n * 10n), '900 719 925 474 099,1 ₽'.replace('099,1', '099,10'));
  assert.deepEqual([[2, 6000], [2, '60,00'], [2, '60.5'], [1, 125], [1, 80], [2, 12025]].map(([n, v]) => show(ir, { type: 'int', scale: n }, v)), ['60,00', '60,00', '60,50', '12,5', '8,0', '120,25']);
  assert.equal(show(ir, { type: 'int', unit: 'kg' }, 5), '5');   // код единицы не дописывается: его называет подпись
  assert.equal(show(ir, { type: 'int', unit: 't', scale: 2 }, 6000), '60,00');
  assert.deepEqual([['сумма, коп.', money], ['цена за тонну (коп.)', money], ['сумма, коп.', { type: 'int' }], ['коп.', money]].map(([l, t]) => moneyLabel(l as string, t)),
    ['сумма', 'цена за тонну', 'сумма, коп.', 'коп.']);
  assert.equal(show(ir, { type: 'int' }, 0), '0');
  assert.equal(show(ir, { type: 'utcDateTime' }, '2026-11-10T07:50:00Z', o), '10.11.2026 10:50');
  assert.equal(show(ir, { type: 'utcDateTime' }, '2026-11-10T21:30:05Z', o), '11.11.2026 00:30:05');
  assert.equal(show(ir, { type: 'utcDateTime' }, '2026-11-10T07:50:00Z'), '10.11.2026 07:50');   // по умолчанию UTC
  assert.equal(momentText('2026-11-10'), '2026-11-10');
  assert.equal(show(ir, { type: 'plainDate' }, '2026-03-01', { timezone: 'Pacific/Kiritimati' }), '01.03.2026');
  assert.deepEqual(['', null, undefined, [], {}, false, true].map(v => show(ir, undefined, v)),
    ['пустая строка («»)', 'нет значения', 'не задано', 'пустой список', 'пустой набор', 'нет', 'да']);
  assert.deepEqual(['', null, []].map(v => show(ir, undefined, v, { lang: 'en' })), ['empty string ("")', 'no value', 'empty list']);
  assert.equal(show(ir, { type: 'enum', enum: 'PaymentMethod' }, 'Cash'), ir.labels!['PaymentMethod.Cash']);
  assert.equal(show(ir, { type: 'enum', enum: 'Нет' }, 'Code'), 'Code');
  const pay = show(ir, { type: 'model', model: 'Payment' }, { method: 'Card', amount: 100000, paidAt: '2026-11-10T07:45:00Z' }, o);
  assert.equal(pay, `${ir.labels!['Payment.method'] ?? 'method'}: ${ir.labels!['PaymentMethod.Card']} · сумма: 1 000 ₽ · ${ir.labels!['Payment.paidAt'] ?? 'paidAt'}: 10.11.2026 10:45`);
});

test('вложенные данные: таблица по модели строки (проекция/сводка по представлению, не по ключу), список моделей, пустые ячейки (D04b)', () => {
  const lab = bookOf('tools/lab'), o = { timezone: 'Europe/Moscow' };
  const heavy = lab.byId.get('lot/heavy')!;
  const { model, fields } = rowModelOf(lab.ir, heavy.aggregate!, heavy.operation);
  assert.equal(model, (lab.ir.aggregates.Lot as any).views.HeavyLots.projection.model);
  const text = (t: ReturnType<typeof tableOf>) => N(t.rows.map(r => r.map(c => c.text)));
  const items = (heavy.scenario.then as any).items;
  // форма items из сценария и та же строка под rows с хранимыми целыми — одинаковый вид
  const a = tableOf(lab.ir, model, fields, items, o);
  const b = tableOf(lab.ir, model, fields, [{ tons: 6000, moisture: 125 }, items[1]], o);
  assert.deepEqual(text(a), [['60,00', '12,5'], ['120,25', '8,0']]);
  assert.deepEqual(text(b), text(a));
  assert.deepEqual(a.columns.map(c => c.key), ['tons', 'moisture']);
  // сводка: денежные столбцы, порядок полей модели строки, заголовки — подписи
  const vet = bookOf('examples/vetclinic');
  const rev = vet.byId.get('inv/revenue')!, rm = rowModelOf(vet.ir, rev.aggregate!, rev.operation);
  const t = tableOf(vet.ir, rm.model, rm.fields, (rev.scenario.then as any).rows, o);
  assert.deepEqual(t.columns.map(c => c.key), ['month', 'invoices', 'billed', 'collected']);
  assert.deepEqual(text(t), [['2026-10', '1', '2 300 ₽', '2 300 ₽'], ['2026-11', '2', '4 600 ₽', '3 300 ₽']]);
  assert.ok(t.columns.every(c => c.label && !c.label.includes('undefined')));
  // проекция владельцев с rows; ключ, которого нет в модели, — в конце; пропуск — «не задано»
  const own = lab.byId.get('cases/owners-of-unit')!, om = rowModelOf(lab.ir, own.aggregate!, own.operation);
  assert.ok(om.model !== 'Case');
  const x = tableOf(lab.ir, om.model, om.fields, [{ owner: 'Анна', title: 'Заявка' }, { title: '', extra: 1 }], o);
  assert.deepEqual(x.columns.map(c => c.key), ['title', 'owner', 'extra']);
  assert.deepEqual(text(x), [['Заявка', 'Анна', 'не задано'], ['пустая строка («»)', 'не задано', '1']]);
  assert.equal(x.rows[1][1].missing, true);
  // список моделей в поле агрегата — таблица; пустой список и не модели — нет
  const pays = listTable(vet.ir, vet.ir.aggregates.Invoice.fields.payments, [{ method: 'Card', amount: 100000, paidAt: '2026-11-10T07:45:00Z' }], o)!;
  assert.deepEqual(text(pays), [[vet.ir.labels!['PaymentMethod.Card'], '1 000 ₽', '10.11.2026 10:45']]);
  assert.equal(listTable(vet.ir, vet.ir.aggregates.Invoice.fields.payments, [], o), undefined);
  assert.equal(listTable(vet.ir, { type: 'list', of: { type: 'string' } }, ['a'], o), undefined);
});

const cardOf = (b: Book, id: string) => N(buildCard(b, b.byId.get(id)!));
const rowsText = (rows: { label: string; value: string }[] = []) => N(rows.map(r => `${r.label}: ${r.value}`));

test('рассказ: ситуация, кто что делает, ожидание; словарь глаголов, иначе нейтрально; запрос, чтение, отказ (D05a)', () => {
  const vet = bookOf('examples/vetclinic');
  const pay = cardOf(vet, 'inv/pay-change');
  assert.deepEqual(pay.lead, ['Счёт invoice_1: частично оплачен.', 'Администратор регистратуры 1003 принимает оплату.', 'Способ: наличные; сумма: 1 400 ₽.', 'Ожидается успех.']);
  assert.deepEqual(pay.flow, { before: ['До действия', 'частично оплачен'], action: ['Действие', 'Принять оплату'], after: ['Ожидается', 'оплачен'], events: ['Платёж принят', 'Счёт оплачен'] });
  assert.ok(pay.context.includes('Время действия: 10.11.2026 10:50 (Europe/Moscow; записано: 2026-11-10T10:50:00+03:00)'));
  const over = cardOf(vet, 'inv/overpay-limit');
  assert.equal(over.lead[1], 'Администратор регистратуры 1003 пытается принять оплату.');
  assert.ok(!over.context.some(c => c.startsWith('Время')), 'времени в отказе нет — не переносится из соседнего примера');
  assert.ok(over.context.includes('Id записи «Счёт» в сценарии не задан: invoice_1 — из образца модели'));
  assert.ok(!pay.context.some(c => c.startsWith('Id записи')));
  assert.equal(over.flow.after[0], 'Ожидается отказ');
  const read = cardOf(vet, 'inv/read-owner');
  assert.equal(read.lead[1], 'Владелец питомца owner_1 открывает запись «Счёт» invoice_1.');
  const rev = cardOf(vet, 'inv/revenue');
  assert.match(rev.lead[0], /^Управляющий филиалом 1004 запрашивает сводку «/);
  assert.equal(rev.lead[1], 'Филиал: msk_center.');   // подпись параметра-ссылки — агрегат ссылки
  const counts = vet.pages.filter(p => p.kind === 'query' && 'count' in (p.scenario.then as any));
  for (const p of counts) assert.match(buildCard(vet, p).lead[0], /запрашивает число записей/);
  // словарь: только проверенные формы; иначе — нейтрально, без склонения произвольного названия
  assert.equal(actionSentence('Врач', 'Принять оплату', false), 'Врач принимает оплату');
  assert.equal(actionSentence('Врач', 'Принять оплату', true), 'Врач пытается принять оплату');
  assert.equal(actionSentence('Врач', 'Осмотр питомца', false), 'Врач выбирает действие «Осмотр питомца»');
  assert.equal(actionSentence('Врач', 'Осмотр питомца', true), 'Врач пытается выполнить действие «Осмотр питомца»');
  assert.equal(actionSentence('Врач', 'Принять', false), 'Врач выбирает действие «Принять»');
  assert.equal(actionSentence('Doctor', 'Accept payment', false, 'en'), 'Doctor chooses action “Accept payment”');
  // каждая страница обоих проектов: рассказ без «undefined», ход из трёх шагов
  for (const b of [vet, bookOf('tools/lab')]) for (const p of b.pages.flatMap(x => x.steps ?? [x])) {
    const c = buildCard(b, p);
    assert.ok(!JSON.stringify(c.lead).includes('undefined') && !JSON.stringify(c.flow).includes('undefined'), p.id);
    assert.ok(c.flow.after[1], p.id);
  }
});

test('причина и правило: why как есть, название отказа — @label/описание/словарь/код, проверки с этим кодом без выбора одной; пустая строка (D05b)', () => {
  const vet = bookOf('examples/vetclinic');
  const pay = cardOf(vet, 'inv/pay-change');
  assert.equal(pay.why, vet.byId.get('inv/pay-change')!.scenario.why);
  const over = cardOf(vet, 'inv/overpay-limit');
  assert.equal(over.reason!.code, 'Overpayment');
  assert.equal(over.reason!.label, vet.ir.docs!.Overpayment);   // @label нет — описание
  assert.deepEqual(over.reason!.checks.map(c => c.cel), ['self.paid + input.amount <= self.total + 10000']);
  assert.match(over.reason!.checks[0].md, /\(#rule-invoice-withinchange\)/);
  // пустая строка — «пустая строка», «Ошибка ввода», InvalidInput; не «нет поля» и не «не найдено»
  const empty = cardOf(vet, 'visit/pet-history-empty');
  assert.ok(empty.lead.includes('Питомец: пустая строка («»).'));
  assert.equal(empty.lead.at(-1), 'Ожидается отказ: Ошибка ввода.');
  assert.equal(empty.reason!.code, 'InvalidInput');
  assert.match(empty.reason!.checks[0].md, /пустой код в параметре-ссылке/);
  assert.ok(!JSON.stringify([empty.lead, empty.params, empty.reason, empty.flow]).match(/не найден|нет значения|не задано/));
  const lab = bookOf('tools/lab');
  const unit = cardOf(lab, 'unit/create-empty-case');
  assert.equal(unit.reason!.code, 'InvalidInput');
  assert.ok(JSON.stringify(unit.lead).includes('пустая строка («»)'));
  // отказ чтения не раскрывает запись как полученную
  const hidden = vet.pages.find(p => p.kind === 'read' && p.error)!;
  const h = buildCard(vet, hidden);
  assert.equal(h.reason!.hidden, true);
  assert.deepEqual(h.expect, []);
  // внешнее правило: ответ из сценария, не реальный ответ сервиса
  const ext = vet.pages.find(p => (p.scenario as any).rules)!;
  assert.ok(buildCard(vet, ext).given.some(g => g.title.startsWith('Внешние правила (ответ задан в сценарии')));
});

test('ожидания: запись после действия, список моделей, события с полями по порядку, снятые уведомления, пустые и опущенные уведомления (D06a)', () => {
  const vet = bookOf('examples/vetclinic'), pay = cardOf(vet, 'inv/pay-change');
  const after = pay.expect.find(e => e.title === 'Счёт invoice_1 (цель действия) после действия')!;
  assert.deepEqual(rowsText(after.rows).slice(0, 3), ['Статус: оплачен', 'Оплачено: 2 300 ₽', 'К оплате: 0 ₽']);
  const pays = after.rows!.find(r => r.label === 'Платежи')!.table!;
  assert.deepEqual(pays.rows.map(r => r.map(c => c.text)), [['карта', '1 000 ₽', '10.11.2026 10:45'], ['наличные', '1 300 ₽', '10.11.2026 10:50']]);
  const ev = pay.expect.find(e => e.title === 'События в записи сценария')!;   // очерёдность не проверяется (R62): без номеров
  assert.deepEqual(rowsText(ev.rows), ['Платёж принят: способ: наличные · принятая сумма: 1 300 ₽', 'Счёт оплачен: поля не проверяются']);
  assert.match(ev.text!, /Общая очерёдность разных событий не проверяется/);
  assert.deepEqual(ev.rows!.map(r => r.note), ['PaymentReceived', 'InvoicePaid']);
  assert.equal(pay.expect.find(e => e.title.startsWith('Снять уведомления'))!.text, 'inv:invoice_1');
  // уведомлений нет (notified: []) — проверяется; опущено — ничего не сказано
  const quiet = vet.pages.find(p => Array.isArray((p.scenario.then as any).notified) && !(p.scenario.then as any).notified.length)!;
  assert.ok(buildCard(vet, quiet).expect.some(e => e.text === 'Уведомлений нет (проверяется, что их не было).'));
  assert.ok(!pay.expect.some(e => e.title.startsWith('Уведомления')));
  // запрос: пустая выборка, счётчик и строки различаются; чтение — поля записи
  const lab = bookOf('tools/lab');
  const heavy = cardOf(lab, 'lot/heavy').expect[0];
  assert.deepEqual(heavy.table!.rows.map(r => r.map(c => c.text)), [['60,00', '12,5'], ['120,25', '8,0']]);
  const read = cardOf(lab, 'lot/read').expect[0];
  assert.deepEqual(rowsText(read.rows), ['Вес (т): 60,00', 'Влажность (%): 12,5']);
  for (const b of [vet, lab]) for (const p of b.pages.filter(x => x.kind === 'query' && !x.error)) {
    const t: any = p.scenario.then, e = buildCard(b, p).expect[0];
    if ('count' in t) assert.equal(e.text, String(t.count), p.id);
    else if ((t.ids ?? t.items ?? t.rows).length === 0) assert.match(e.text!, /^Пустая выборка/, p.id);
  }
});

test('расчёт и сравнение: разница введённой и принятой сумм по правилу события; соседний пример в обе стороны с прочими различиями (D06b)', () => {
  const vet = bookOf('examples/vetclinic');
  const pay = cardOf(vet, 'inv/pay-change'), over = cardOf(vet, 'inv/overpay-limit');
  assert.deepEqual(rowsText(pay.numbers), ['Указано (сумма): 1 400 ₽', 'В событии «Платёж принят»: 1 300 ₽', 'Разница: 100 ₽']);
  assert.deepEqual(over.numbers, []);   // отказ: принятой суммы нет
  assert.deepEqual(pay.compare.map(c => [c.ref.key, c.success, c.text, c.also]), [['inv/overpay-limit', false, 'Сумма: 1 400,01 ₽ — отказ (здесь 1 400 ₽; разница 0,01 ₽)', ['время действия', 'исходные данные']]]);
  assert.deepEqual(over.compare.map(c => c.ref.key), ['inv/pay-change']);
  // пара картой — между собой; страховка (другой способ и команда) — не смешивается
  assert.deepEqual(cardOf(vet, 'inv/pay-change-card').compare.map(c => c.ref.key), ['inv/overpay-limit-card']);
  assert.deepEqual(cardOf(vet, 'inv/overpay-limit-card').compare.map(c => c.ref.key), ['inv/pay-change-card']);
  for (const p of vet.pages.flatMap(x => x.steps ?? [x])) for (const c of buildCard(vet, p).compare) {
    assert.ok(!/единственн|доказыва/.test(c.text + c.also.join()), p.id);
    assert.equal(vet.byId.get(c.ref.key)!.key, p.key);
    assert.notEqual(!vet.byId.get(c.ref.key)!.error, !p.error);
  }
});

test('граф статусов: решения decide, ветки по дереву условия (in, ||, !, неизвестное), все способы создания, creates другого агрегата (D07a)', () => {
  const vet = bookOf('examples/vetclinic');
  const ir: any = structuredClone(vet.ir);
  const ap = statusGraph(ir, 'Appointment');
  assert.deepEqual(ap.creation.map(c => `${c.command}→${c.to}`), ['Request→Requested', 'Book→Confirmed', 'WalkIn→CheckedIn']);
  assert.equal(ap.initial, 'Requested');
  assert.deepEqual(statusGraph(ir, 'Vaccination').creation.map(c => [c.aggregate, c.command, c.factory, c.to]), [['Pet', 'RecordVaccination', false, 'Active']]);
  // запрет, конечный и «не решено» различаются; запрещённый переход не рисуется
  assert.equal(ap.cells.Completed.Confirm.kind, 'terminal');
  assert.equal(ap.cells.CheckedIn.Confirm.kind, 'forbidden');
  assert.equal(ap.cells.Requested.MarkNoShow.kind, 'undecided');
  assert.ok(!ap.edges.some(e => e.from === 'CheckedIn' && e.command === 'Cancel'));
  assert.ok(ap.keep.includes('Reschedule') && !ap.edges.some(e => e.command === 'Reschedule'));
  assert.equal(outcomes('Confirmed', ap.cells.Confirmed.Reschedule).join(), 'Confirmed');
  // самопереход (явный to = исходный) — ребро «в тот же»; данные решают — несколько исходов
  const inv = statusGraph(ir, 'Invoice');
  assert.deepEqual(outcomes('PartiallyPaid', inv.cells.PartiallyPaid.Pay), ['Paid', 'PartiallyPaid']);
  assert.ok(inv.edges.some(e => e.from === 'PartiallyPaid' && e.to === 'PartiallyPaid' && e.command === 'Pay' && !e.when));   // «иначе» после ветки «оплачен»
  // условия по статусу — деревом, не текстом: in, ||, !; прочее — видно и «зависит от данных»
  const pay = ir.aggregates.Invoice.commands.Pay;
  const [b0, b1] = pay.branches;
  pay.branches = [
    { ...b0, when: "self.status in ['Issued'] && input.amount > 0", to: 'Paid' },
    { ...b1, when: "!(self.status == 'Issued') || input.amount < 0", to: 'PartiallyPaid' },
    { ...b1, when: undefined, to: 'Cancelled' },
  ];
  const g = statusGraph(ir, 'Invoice');
  const ways = (s: string) => (g.cells[s].Pay as any).ways.map((w: any) => `${w.branch}:${w.to}:${w.always}`);
  assert.deepEqual(ways('Issued'), ['0:Paid:false', '1:PartiallyPaid:false', '2:Cancelled:true']);
  assert.deepEqual(ways('PartiallyPaid'), ['1:PartiallyPaid:true']);   // !(…) || … — верно всегда: «иначе» недостижимо
  // правило по имени без дерева (или незнакомая форма) — условие неизвестно, ветка остаётся
  pay.branches[0].when = "size(self.payments) > 0 && self.status != 'Paid'";   // статус не исключает, остальное — данные
  assert.deepEqual((statusGraph(ir, 'Invoice').cells.PartiallyPaid.Pay as any).ways.map((w: any) => w.branch), [0, 1]);
  // агрегат без переходов: рёбер нет, создание — фабрика
  const owner = statusGraph(ir, 'Breed');
  assert.ok(owner.creation.length === 1 && owner.creation[0].factory);
  // в model.md: создание, рёбра списком и матрица — из той же таблицы
  const md = readFileSync(ROOT('examples/vetclinic/out/model.md'), 'utf8');
  const sec = md.slice(md.indexOf('<a id="appointment-states">'), md.indexOf('<a id="appointment-rules">'));
  assert.match(sec, /\*\*Создание:\*\* \[Записаться\]\(#request\) → «заявка»; \[Записать\]\(#book\) → «подтверждена»; \[Принять без записи\]\(#walkin\) → «пришёл»/);
  assert.match(sec, /\[\*\] --> Confirmed: Записать/);
  assert.match(sec, /✗ AppointmentClosed \(конечный\)/);
  assert.match(sec, /\| заявка \| \[Подтвердить\]\(#confirm\) \| — \| подтверждена \|/);
  const vacc = md.slice(md.indexOf('<a id="vaccination-states">'));
  assert.match(vacc, /\*\*Создание:\*\* \[Питомец: Записать прививку\]\(#recordvaccination\) \(создаёт другой агрегат\) → «действует»/);
});

test('схема сценария: команда, фабрика, отказ без статуса после, чтение, выборка, известный эффект, события отдельно; SVG детерминирован (D08a)', () => {
  const vet = bookOf('examples/vetclinic');
  const flow = (id: string) => { const f = cardOf(vet, id).flow; return [f.before, f.action, f.after].map(x => x.join(': ')); };
  assert.deepEqual(flow('inv/pay-change'), ['До действия: частично оплачен', 'Действие: Принять оплату', 'Ожидается: оплачен']);
  assert.deepEqual(flow('appt/request'), ['Кто: Владелец питомца owner_1', 'Создание: Записаться', 'Новая запись: заявка']);
  assert.deepEqual(flow('appt/request-other-pet'), ['Кто: Владелец питомца owner_1', 'Создание: Записаться', 'Ожидается отказ: Это питомец другого владельца.']);
  assert.deepEqual(flow('appt/read-owner'), ['Кто: Владелец питомца owner_1', 'Запись: Запись на приём appointment_1', 'Доступно: поля: запись, статус, номер']);
  assert.deepEqual(flow('appt/read-other-owner').slice(1), ['Запись: Запись на приём appointment_1', 'Ожидается отказ: запись не найдена']);
  assert.equal(flow('visit/pet-history-empty')[1], 'Выборка: Приёмы питомца');
  // статус после не проверяется — только известный эффект
  assert.equal(flow('appt/remind')[2], 'Ожидается: события: Напоминание о приёме');
  assert.equal(flow('owner/contacts-self')[2], 'Ожидается: изменено: фио, телефон, email');
  for (const p of vet.pages.flatMap(x => x.steps ?? [x])) {
    const f = buildCard(vet, p).flow;
    if (p.error) assert.equal(f.after[0], 'Ожидается отказ', p.id);
    assert.ok(!/undefined|^$/.test(f.after[1]), p.id);
  }
  // события — отдельной цепочкой (по три в ряд), не шаги выполнения
  const died = cardOf(vet, 'appt/pet-died');
  assert.deepEqual(died.flow.events, ['Запись отменена', 'Запись отменена', 'Питомец умер']);
  const svg = flowSvg(buildCard(vet, vet.byId.get('appt/pet-died')!));
  assert.equal(svg, flowSvg(buildCard(vet, vet.byId.get('appt/pet-died')!)));
  assert.equal((svg.match(/<svg /g) ?? []).length, 2);
  assert.ok(svg.includes('id="flow-sc-appt-pet-died-t"') && svg.includes('id="flow-sc-appt-pet-died-ev1-t"'));
  assert.ok(svg.includes('События в записи сценария (очерёдность не проверяется): Запись отменена, Запись отменена, Питомец умер'));
  assert.ok(!/class="arrow"/.test(svg.slice(svg.indexOf('flow-sc-appt-pet-died-ev1'))));   // между событиями стрелок нет
  assert.ok(!/mermaid|https?:|Math\.random/.test(svg));
  // длинная причина — в блоке не больше 4 строк, целиком — в подписи
  const over = flowSvg(buildCard(vet, vet.byId.get('inv/overpay-limit')!));
  assert.match(over, /<figcaption>[^<]*страховкой — не больше остатка/);
  assert.ok(over.includes('…'));
  assert.deepEqual(wrap('Отменить неподтверждённую', 12), ['Отменить', 'неподтверждё', 'нную']);
});

test('ER-схема — как DDL: тип служебной колонки списка — тип ключа корня, PK справочника и суррогатный id, гость — колонками хозяина (R58)', () => {
  for (const project of ['examples/vetclinic', 'tools/lab']) {
    const ir: any = loadIR(ROOT(`${project}/out/model.ir.json`)), rel = buildRel(ir, loadProfile(ROOT(`${project}/profile.yaml`)));
    // CREATE TABLE из zz_schema.sql (gen): колонка -> тип, все колонки первичного ключа
    const sql = readFileSync(ROOT(`${project}/go/pg/zz_schema.sql`), 'utf8');
    const tables = new Map<string, { cols: Map<string, string>; pk: string[] }>();
    for (const m of sql.matchAll(/CREATE TABLE (\w+) \(\n([\s\S]*?)\n\);/g)) {
      const cols = new Map<string, string>(); let pk: string[] = [];
      for (const line of m[2].split('\n').map(l => l.trim().replace(/,$/, ''))) {
        const c = /^"?(\w+)"? ([a-z]+(?:\[\])?)/.exec(line);
        if (/^CONSTRAINT|^PRIMARY KEY|^UNIQUE/.test(line)) { const k = /PRIMARY KEY \(([^)]+)\)/.exec(line); if (k) pk = k[1].split(',').map(s => s.trim().replaceAll('"','')); continue; }
        if (c) { cols.set(c[1], c[2]); if (/PRIMARY KEY/.test(line)) pk = [c[1]]; }
      }
      tables.set(m[1], { cols, pk });
    }
    for (const m of sql.matchAll(/^ALTER TABLE (\w+) ADD COLUMN (\w+) ([a-z]+)/gm)) tables.get(m[1])!.cols.set(m[2], m[3]);   // номер создания
    const md = readFileSync(ROOT(`${project}/out/schema.md`), 'utf8');
    const names = erTables(rel).map(x => x.table.name);
    assert.equal(new Set(names).size, names.length, `${project}: таблица схемы — один блок`);
    for (const { table, columns } of erTables(rel)) {
      const t = tables.get(table.name);
      assert.ok(t, `${project}: ${table.name} нет в DDL`);
      for (const c of columns) {
        assert.equal(c.type, t!.cols.get(c.name), `${project}: ${table.name}.${c.name}`);
        assert.equal(c.primary, t!.pk.includes(c.name), `${project}: PK ${table.name}.${c.name}`);
      }
      // таблица раздела schema.md: тип и первичный ключ каждой колонки — как в DDL (у гостя — раздел о колонках хозяина)
      for (const sec of md.split(/(?=<a id="t-)/).filter(x => x.startsWith(`<a id="t-${table.name}"`) || x.startsWith(`<a id="t-${table.name}--`)))
        for (const r of sec.matchAll(/^\| `(\w+)` \| ([a-z]+(?:\[\])?) \| [^|]* \| [^|]* \| ([^\n]*)\|$/gm)) {
          assert.equal(r[2], t!.cols.get(r[1]), `${project}: schema.md ${table.name}.${r[1]}`);
          assert.equal(/\*\*первичный ключ\*\*/.test(r[3]), t!.pk.includes(r[1]), `${project}: schema.md PK ${table.name}.${r[1]}`);
        }
      // Mermaid в schema.md — из тех же колонок
      assert.ok(md.includes(`  ${table.name} {\n${columns.map(c => `    ${c.type} ${c.name}${c.key ? ' ' + c.key : ''}`).join('\n')}\n  }`), `${project}: ${table.name} в schema.md`);
    }
  }
});

test('схемы без сети: статусы и ER из модели, Mermaid — только в Markdown; циклы, длинные подписи, агрегат без переходов (D08b)', () => {
  const vet = bookOf('examples/vetclinic'), ir: any = vet.ir;
  const ap = statusHtml(ir, 'Appointment');
  assert.equal(ap, statusHtml(ir, 'Appointment'));
  assert.deepEqual([...ap.matchAll(/<figcaption><a href="#(\w+)">([^<]*)<\/a>/g)].slice(0, 3).map(m => [m[1], m[2]]),
    [['request', 'Новая запись → Записаться → заявка'], ['book', 'Новая запись → Записать → подтверждена'], ['walkin', 'Новая запись → Принять без записи → пришёл']]);
  assert.match(ap, /Из статуса «завершена» — конечный/);
  assert.match(ap, /Статус не меняют: <a href="#reschedule">Перенести<\/a>/);
  assert.ok(new Set([...ap.matchAll(/ id="([^"]+)"/g)].map(m => m[1])).size === [...ap.matchAll(/ id="([^"]+)"/g)].length, 'id не повторяются');
  // самопереход и условие ветки — видно; «иначе» — словом
  const inv = statusHtml(ir, 'Invoice');
  assert.match(inv, /частично оплачен \(тот же\)/);
  assert.match(inv, /Иначе/);
  assert.match(statusHtml(ir, 'Vaccination'), /Новая запись → Питомец: Записать прививку → действует/);
  assert.match(statusHtml(ir, 'Owner'), /<details class="from">/);
  // ER — те же рёбра, что Mermaid в schema.md
  const rel = buildRel(ir, loadProfile(ROOT('examples/vetclinic/profile.yaml')));
  const L = (k: string, f: string) => ir.labels?.[k] ?? f;
  const er = erHtml(rel, L);
  for (const t of rel.tables) assert.ok(er.includes(`id="er-${t.name}"`) && er.includes(`href="#t-${t.name}"`), t.name);
  const md = readFileSync(ROOT('examples/vetclinic/out/schema.md'), 'utf8');
  for (const e of erEdges(rel, L)) assert.ok(md.includes(`${e.parent} ${e.optional ? '|o' : '||'}--${e.unique ? 'o|' : 'o{'} ${e.child} : "${e.label}"`), `${e.parent}->${e.child}`);
  // страницы HTML: ни CDN, ни скрипта Mermaid, ни внешних адресов в схемах
  for (const project of ['examples/vetclinic', 'tools/lab']) for (const f of ['model.html', 'schema.html', 'scenarios.html']) {
    const html = readFileSync(ROOT(`${project}/out/html/${f}`), 'utf8');
    assert.ok(!/cdn\.jsdelivr|mermaid\.esm|<pre class="mermaid">|https?:\/\//.test(html), `${project}/${f}`);
  }
  assert.match(readFileSync(ROOT('examples/vetclinic/out/model.md'), 'utf8'), /```mermaid\nstateDiagram-v2\n  %% specscript:status Appointment\n/);
});

test('концептуальная схема сохраняет все роли, самоссылки и агрегаты без связей', () => {
  for (const project of ['examples/vetclinic', 'tools/lab']) {
    const ir = loadIR(ROOT(project + '/out/model.ir.json'));
    const { nodes, arcs } = concepts(ir, loadProfile(ROOT(project + '/profile.yaml')).contexts);
    const html = readFileSync(ROOT(project + '/out/html/model.html'), 'utf8');
    const md = readFileSync(ROOT(project + '/out/model.md'), 'utf8');
    assert.deepEqual([...html.matchAll(/class="concept-node" data-model="(\w+)"/g)].map(m => m[1]), Object.keys(ir.aggregates));
    const refs = Object.values(ir.aggregates).flatMap(a => Object.values(a.relations ?? {}));
    assert.equal(arcs.flatMap(a => a.roles).length, refs.length);
    assert.equal((html.match(/class="concept-edge"/g) ?? []).length, arcs.length);
    assert.equal((md.match(/^  a\d+ -->/gm) ?? []).length, arcs.length);
    for (const node of nodes) {
      assert.ok(html.includes('id="links-' + node.key.toLowerCase() + '"'));
      assert.ok(html.includes('href="#' + node.key.toLowerCase() + '-states"'));
    }
    if (project === 'examples/vetclinic') {
      const clinic = arcs.find(a => a.from === 'Clinic' && a.to === 'Staff')!;
      assert.deepEqual(clinic.counts, Array(4).fill('0..*'));
      for (const f of ['vetIds', 'nurseIds', 'receptionistIds', 'managerIds']) assert.ok(clinic.roles.some(r => r.includes(f)));
      assert.equal(nodes.find(n => n.key === 'Invoice')?.group, 'Billing');
    } else {
      assert.equal(arcs.filter(a => a.from === a.to).length, 6);
      assert.ok(arcs.some(a => a.from === 'Review' && a.to === 'Case'));
    }
  }
});

test('модель и ER: все таблицы агрегата, обратные ссылки, совместное хранение и контексты', () => {
  for (const project of ['examples/vetclinic', 'tools/lab']) {
    const profile = loadProfile(ROOT(project + '/profile.yaml'));
    const rel = buildRel(loadIR(ROOT(project + '/out/model.ir.json')), profile);
    const read = (file: string) => readFileSync(ROOT(project + '/out/' + file), 'utf8');
    const model = read('model.md'), schema = read('schema.md'), html = read('html/schema.html'), modelHtml = read('html/model.html');
    const section = (doc: string, id: string) => doc.split(`<a id="${id}"></a>`)[1].split('<a id="')[0];
    for (const agg of new Set(rel.tables.map(t => t.aggregate))) {
      const links = section(model, agg.toLowerCase()).matchAll(/\(schema\.md#t-(\w+)\)/g);
      assert.deepEqual([...links].map(m => m[1]), rel.tables.filter(t => t.aggregate === agg).map(t => t.name), agg);
    }
    for (const { table: { name } } of erTables(rel)) {
      const expected = rel.tables.filter(t => t.name === name).map(t => t.aggregate.toLowerCase()).sort();
      const cards = html.split(`id="er-${name}"`);
      assert.equal(cards.length, 2, name);
      const card = cards[1].split('</section>')[0];
      const owners = card.split('class="er-owners"')[1]?.split('</p>')[0] ?? '';   // ниже — запросы и кто использует колонки
      assert.deepEqual([...owners.matchAll(/href="model\.html#(\w+)"/g)].map(m => m[1]).sort(), expected, name);
      // у каждой ссылки на операцию есть цель в книге модели
      for (const [, id] of card.matchAll(/href="model\.html#([^"]+)"/g)) assert.ok(modelHtml.includes(`id="${id}"`), `${name}: ${id}`);
      if (expected.length) {
        const links = section(schema, 't-' + name).matchAll(/\(model\.md#(\w+)\)/g);
        assert.deepEqual([...links].map(m => m[1]).sort(), expected, name);
      }
    }
    if (profile.contexts) {
      const overview = section(model, 'model-contexts');
      assert.deepEqual([...overview.matchAll(/^- \*\*(\w+)\*\*/gm)].map(m => m[1]), Object.keys(profile.contexts));
      assert.deepEqual([...overview.matchAll(/\(#(\w+)\)/g)].map(m => m[1]),
        Object.values(profile.contexts).flatMap(c => c.aggregates.map(a => a.toLowerCase())));
    } else {
      assert.ok(!model.includes('model-contexts'));
      assert.match(section(schema, 't-kno_case'), /Case.*Review.*review_.*#t-kno_case--review/);
    }
  }
});

test('поиск модели индексирует все агрегаты, команды, представления и правила, экранирует подписи', () => {
  for (const project of ['examples/vetclinic', 'tools/lab']) {
    const ir = loadIR(ROOT(project + '/out/model.ir.json'));
    const search = modelSearch(ir);
    const html = readFileSync(ROOT(project + '/out/html/model.html'), 'utf8');
    assert.ok(html.includes(search));
    const keys = Object.entries(ir.aggregates).flatMap(([name, a]) => [name,
      ...[a.commands, a.views, a.rules].flatMap(items => Object.keys(items ?? {}).map(item => name + '.' + item))]);
    assert.deepEqual([...search.matchAll(/data-key="([^"]+)"/g)].map(m => m[1]), keys);
    const ids = new Set(pageInventory(html).ids);
    for (const link of pageInventory(search).links) assert.ok(ids.has(link.slice(1)), link);
    ir.labels = { [keys[0]]: '</b><script>alert(1)</script>' };
    assert.doesNotMatch(modelSearch(ir), /<script>/);
  }
});

test('книга связывает проверку с конкретными шагами, сохраняя ссылку на весь сценарий', () => {
  const md = readFileSync(ROOT('examples/vetclinic/out/model.md'), 'utf8');
  const block = md.split('id="evidence-invoice-pay-guard-3"')[1].split('</details>')[0];
  const parts = block.split('Отказ на этом условии');
  assert.equal(parts.length, 2);
  for (const part of parts) assert.ok(part.includes('(scenarios.md#sc-inv-pay-flow)'));
  const steps = parts.map(part => [...part.matchAll(/sc-inv-pay-flow\.(\d+)/g)].map(m => Number(m[1])));
  assert.deepEqual(steps, [[1, 3], [2]]);
  assert.doesNotMatch(block, /sc-inv-pay-zero/);
});

test('адреса и переходы: id без повторов, ссылки целы, адреса 1.8 на месте, id на заголовке, оглавление без разметки, правило → где применяется (D09)', () => {
  for (const [project, name] of [['examples/vetclinic', 'vetclinic'], ['tools/lab', 'lab']] as const) {
    const inv = inventory(ROOT(`${project}/out/html`));
    assert.deepEqual(problems(inv), { duplicates: [], broken: [] }, project);
    for (const [page, b] of Object.entries<any>(baseline(name))) {
      const ids = new Set(inv[page].ids);
      assert.deepEqual(b.explicit.filter((x: string) => !ids.has(x)), [], `${project}/${page}: адреса 1.8`);
    }
    for (const page of Object.keys(inv)) assert.ok(inv[page].ids.filter(x => x === 'содержание').length <= 1, `${project}/${page}: одно «содержание»`);
  }
  const model = readFileSync(ROOT('examples/vetclinic/out/html/model.html'), 'utf8');
  // явный якорь — id самого заголовка; прежний адрес по тексту заголовка сохранён внутри
  assert.match(model, /<h4 id="pay"><a id="принять-оплату-pay"><\/a>Принять оплату · <code>Pay<\/code><\/h4>/);
  assert.ok(!/<a id="pay"><\/a>/.test(model));
  // оглавление слева — текст, как видит читатель (без обратных кавычек Markdown)
  const toc = model.slice(model.indexOf('<details class="toc"'), model.indexOf('</details>', model.indexOf('<details class="toc"')));
  assert.ok(!toc.includes('`') && toc.includes('Счёт · Invoice'));
  // правило → где применяется → действие (оттуда — примеры)
  assert.match(readFileSync(ROOT('examples/vetclinic/out/model.md'), 'utf8'), /\| <a id="rule-invoice-withinchange"><\/a>[^|]+\| `withinChange` \|[^|]+\| \[Принять оплату\]\(#pay\) \|/);
  assert.match(readFileSync(ROOT('tools/lab/out/model.md'), 'utf8'), /`spare` \|[^|]+\| \[DealStatsByLevel\]\(#dealstatsbylevel\), \[DealYear\]\(#dealyear\) \|/);
  // стили и поведение для всех страниц: фокус, печать, оглавление на узком экране не скрыто
  assert.ok(model.includes(':focus-visible{') && model.includes('@media print{') && model.includes("addEventListener('beforeprint'") && !/\.toc\{display:none\}/.test(model));
});

test('справочник HTTP: все операции OpenAPI, точные пути, разделение count и списка, ссылки на реальные примеры', () => {
  for (const project of ['examples/vetclinic', 'tools/lab']) {
    const api = JSON.parse(readFileSync(ROOT(`${project}/go/api/zz_openapi.json`), 'utf8'));
    const html = readFileSync(ROOT(`${project}/out/html/api.html`), 'utf8');
    const sections = new Map([...html.matchAll(/<section class="operation" id="op-([^"]+)"[^>]*>(.*?)<\/section>/gs)].map(m => [m[1], m[2]]));
    const operations = Object.entries<any>(api.paths).flatMap(([path, item]) =>
      Object.entries<any>(item).map(([method, op]) => ({ path, method, op })));
    assert.equal(sections.size, operations.length);
    for (const { path, method, op } of operations) {
      const card = sections.get(op.operationId.toLowerCase())!;
      assert.ok(card.includes(`>${method.toUpperCase()}</b><code>${api.servers?.[0]?.url ?? ''}${path}</code>`), path);
      for (const status of Object.keys(op.responses)) assert.ok(card.includes(`<b>${status}</b>`), path);
    }
    if (project === 'tools/lab') {
      assert.match(sections.get('metersfrom')!, /meters-from\?from=0/);
      assert.match(sections.get('installmeter')!, /&quot;serial&quot;: &quot;0&quot;/);
      assert.match(sections.get('getmeter')!, /&quot;reading&quot;: &quot;0&quot;/);
    }
    if (project === 'examples/vetclinic') {
      assert.match(sections.get('pay')!, /scenarios.html#sc-inv-pay-change"/);
      assert.match(sections.get('getappointment')!, /model.html#read-appointment"/);
      assert.match(sections.get('unpaidinvoicescount')!, /model.html#unpaidinvoices"/);
      assert.doesNotMatch(sections.get('unpaidinvoicescount')!, /scenarios.html#sc-/);
    }
  }
  const op = { operationId: 'find', responses: { 200: { description: '</summary><script>' } } };
  const ir = { aggregates: { Doc: { views: { Find: { actors: ['Clerk'], count: true } } } }, labels: { 'Doc.Find': 'A" <b>' } };
  const { body, menu } = apiReader({ paths: { '/docs/count': { get: { ...op, operationId: 'findCount' } } } }, ir,
    new Map([['find', [{ anchor: 'sc-list', title: 'list' }, { anchor: 'sc-count', title: 'count', count: true }]]]));
  assert.match(body, /scenarios.html#sc-count/);
  assert.doesNotMatch(body, /sc-list|<script>/);
  assert.match(menu, /A&quot; &lt;b&gt;/);
});

test('экранирование по контексту: кавычки, &, <, |, перевод строки, разметка Markdown, </script>, длинный id — в тексте, атрибутах, SVG и поиске (D10)', () => {
  const ir = loadIR(ROOT('examples/vetclinic/out/model.ir.json')), pr = loadProfile(ROOT('examples/vetclinic/profile.yaml'));
  const files = readSpecFiles(ROOT('examples/vetclinic'));
  const nasty = 'Кавычки "двойные" и \'одинарные\' & <b>теги</b> | труба </script><script>alert(1)</script> *звёзды* _подчёркивание_ [ссылка](javascript:alert(1)) `код` #решётка';
  const long = 'inv/' + 'very-long-identifier-'.repeat(12) + 'x';
  const sc: any = files.flatMap(f => f.file.scenarios).find(x => x.id === 'inv/pay-change');
  Object.assign(sc, { id: long, title: nasty, why: nasty + '\nвторая строка' });
  const book = buildBook(ir, files, pr);
  const { body } = scenariosHtml(book), md = scenariosMarkdown(book);
  const at = body.indexOf(`<article class="card" id="${scAnchor(long)}"`), card = body.slice(at, body.indexOf('</article>', at));
  assert.ok(at > 0);
  // HTML: ни одного живого тега или скрипта из данных; атрибуты закрыты; подпись схемы — экранирована
  assert.ok(!/<script>alert|<b>теги<\/b>|href="javascript:/i.test(body));
  assert.ok(card.includes('&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;') && card.includes('&quot;двойные&quot;') && card.includes('&amp; &lt;b&gt;'));
  const search = /data-search="([^"]*)"/.exec(card)![1];
  assert.ok(!/[<>"]/.test(search) && search.includes('&quot;'));
  assert.ok(/<title id="flow-sc-inv-[\w-]+-t">/.test(card), 'id SVG — только безопасные символы');
  assert.ok(!/<title[^>]*>[^<]*<script/.test(card));
  // длинный id — якорь целиком (безопасные символы), повторов нет
  const ids = [...body.matchAll(/ id="([^"]*)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  // Markdown: разметка из данных не срабатывает, таблица не ломается трубой, HTML — сущностями, перевод строки — пробел
  const mcard = md.slice(md.indexOf(nasty.slice(0, 8)) - 200);
  assert.ok(!md.includes('</script><script>') && !/[^\\]\]\(javascript:/.test(md), 'ссылка из данных — только экранированной');
  assert.ok(mcard.includes('\\*звёзды\\*') && mcard.includes('\\| труба') && mcard.includes('&lt;b&gt;'));
  assert.ok(!/#решётка\n\nвторая/.test(md));
});

test('render во временной копии: свежий вывод совпадает с примером, повтор поверх и с чистого листа — те же байты, ни повторов, ни битых ссылок; html выключен — out/html нет (D11)', () => {
  const { mkdtempSync, cpSync, mkdirSync, symlinkSync, rmSync, readdirSync, writeFileSync } = require('node:fs') as typeof import('node:fs');
  const { execFileSync } = require('node:child_process') as typeof import('node:child_process');
  const { tmpdir } = require('node:os') as typeof import('node:os');
  const { join } = require('node:path') as typeof import('node:path');
  const tools = ROOT('tools/specscript'), src = ROOT('examples/vetclinic');
  const dir = mkdtempSync(join(tmpdir(), 'render-'));
  try {
    cpSync(src, dir, { recursive: true, filter: p => !/\/(node_modules|web|\.git)(\/|$)/.test(p.slice(src.length)) });
    // стили книги из веб-кабинета (профиль: render.tokens, render.css)
    for (const f of ['web/book.css', 'web/src/styles.css']) if (existsSync(join(src, f))) cpSync(join(src, f), join(dir, f));
    mkdirSync(join(dir, 'node_modules/@specdev'), { recursive: true });
    symlinkSync(tools, join(dir, 'node_modules/@specdev/specscript'), 'dir');
    const render = () => execFileSync(process.execPath, [join(tools, 'bin/specscript.ts'), 'render'], { cwd: dir, stdio: 'pipe' });
    const snap = () => Object.fromEntries([...readdirSync(join(dir, 'out')).filter(f => f.endsWith('.md')).map(f => [f, join(dir, 'out', f)]),
      ...readdirSync(join(dir, 'out/html')).map(f => [`html/${f}`, join(dir, 'out/html', f)])].map(([k, f]) => [k, readFileSync(f, 'utf8')]));
    // с чистого листа
    rmSync(join(dir, 'out/html'), { recursive: true, force: true });
    for (const f of readdirSync(join(dir, 'out'))) if (f.endsWith('.md')) rmSync(join(dir, 'out', f));
    render();
    const first = snap();
    // свежий вывод — тот же, что в примере (в git); значит, остальные проверки по out/ читают не устаревшее
    for (const [k, v] of Object.entries(first)) assert.equal(v, readFileSync(join(src, 'out', k), 'utf8'), k);
    assert.deepEqual(problems(inventory(join(dir, 'out/html'))), { duplicates: [], broken: [] });
    // повтор поверх существующего — те же байты
    render();
    assert.deepEqual(snap(), first);
    // html выключен — страниц не остаётся, Markdown тот же
    writeFileSync(join(dir, 'profile.yaml'), readFileSync(join(dir, 'profile.yaml'), 'utf8').replace(/html: true/, 'html: false'));
    render();
    assert.ok(!require('node:fs').existsSync(join(dir, 'out/html')));
    assert.equal(readFileSync(join(dir, 'out/scenarios.md'), 'utf8'), first['scenarios.md']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('колонки: кто записывает, читает, отбирает; правила; общая таблица — у каждой колонки своё поле', () => {
  const at = (project: string) => { const ir = loadIR(ROOT(project + '/out/model.ir.json')); return columnUses(ir, buildRel(ir, loadProfile(ROOT(project + '/profile.yaml')))); };
  const paid = at('examples/vetclinic').get('invoice.paid')!;
  assert.deepEqual(paid.fields, ['Invoice.paid']);
  assert.deepEqual(paid.writes.sort(), ['Invoice.Pay', 'Invoice.PayByInsurance', 'Visit.Complete']);
  assert.ok(paid.reads.includes('Invoice.Pay') && paid.queries.includes('Invoice.ClinicRevenue') && paid.rules.includes('Invoice.remaining'));
  const lab = at('tools/lab'), shared = [...lab].filter(([c]) => c.startsWith('kno_case.')).map(([, u]) => u.fields[0].split('.')[0]);
  assert.deepEqual([...new Set(shared)].sort(), ['Case', 'Review']);
});

test('файл сценариев без title: книга собирается, глава названа по имени файла', () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-untitled-'));
  try {
    for (const d of ['tsp', 'spec', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
    symlinkSync(resolve(import.meta.dirname, '..'), join(dir, 'node_modules/@specdev/specscript'), 'dir');
    writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\nrender: { html: true }\n');
    writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Clerk }
enum St { Open, Closed }
@aggregate @initial(St.Open) @sample(#{ id: "b-1" }) model Bill { id: string; @status status: St; }
@commands(Bill) interface C { @by(Actor.Clerk) @from(St.Open) @branch(#{ to: St.Closed, emits: #[] }) Close(): void; }
`);
    writeFileSync(join(dir, 'spec/bills.scenarios.yaml'), `sections: { main: { title: Счета } }
scenarios:
  - { id: b/close, section: main, title: Закрыть, given: { Bill: { status: Open } }, when: { Close: {}, by: Clerk }, then: { Bill: { status: Closed } } }
`);
    const r = spawnSync(process.execPath, [resolve(import.meta.dirname, '../bin/specscript.ts'), 'render'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(join(dir, 'out/scenarios.md'), 'utf8'), /## 1\. bills/);
    assert.match(readFileSync(join(dir, 'out/README.md'), 'utf8'), /в 1 главах: bills/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
