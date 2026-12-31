// Тесты планировщика миграций и сравнения API на синтетических изменениях текущей модели.
// node --test src/evolve.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planSchema, planApi, planEvents } from './evolve.ts';
import { upgradeRel, type Rel } from './rel.ts';

// исходные данные — снимок выходов прежнего примера billing (testdata/)
const base: Rel = JSON.parse(readFileSync(new URL('testdata/model.rel.json', import.meta.url), 'utf8'));
const api0 = JSON.parse(readFileSync(new URL('testdata/openapi.json', import.meta.url), 'utf8'));
const ev0 = JSON.parse(readFileSync(new URL('testdata/asyncapi.json', import.meta.url), 'utf8'));
const change = (f: (r: Rel) => void) => { const r = structuredClone(base); f(r); return r; };
const table = (r: Rel, n: string) => r.tables.find(t => t.name === n)!;
const col = (r: Rel, t: string, c: string) => table(r, t).columns.find(x => x.name === c)!;
const has = (sql: string[], s: string) => assert.ok(sql.includes(s), `нет «${s}» в\n${sql.join('\n')}`);
const problem = (ps: string[], s: string) => assert.ok(ps.some(p => p.includes(s)), `нет проблемы «${s}» в\n${ps.join('\n')}`);

test('без изменений — пусто', () => {
  assert.deepEqual(planSchema(base, base, {}), { sql: [], problems: [] });
});

test('nullable enum: исправление старого снимка не скрывает новых значений или смены типа', () => {
  const api = (values: (string | null)[], type: string | string[] = ['string', 'null']) => ({
    components: { schemas: { CaseView: { properties: { channel: { type, enum: values } } } } },
  });
  const old = api(['Mail']), fixed = api(['Mail', null]);
  assert.deepEqual(planApi(old, fixed), { breaking: [], compatible: [] });
  assert.deepEqual(planApi(old, api(['Mail', 'Sms', null])).breaking, ['CaseView.channel: новые значения Sms']);
  assert.ok(planApi(old, api(['Mail'], 'string')).breaking.some(s => s.includes('тип изменился')));
  assert.deepEqual(planApi(fixed, old).breaking, ['CaseView.channel: удалены значения null']);
});

test('новое необязательное поле — ADD COLUMN', () => {
  const r = change(r => table(r, 'invoices').columns.push({ name: 'note', path: ['note'], kind: 'text', nullable: true }));
  assert.deepEqual(planSchema(base, r, {}), { sql: ['ALTER TABLE invoices ADD COLUMN note text;'], problems: [] });
});

test('новое обязательное поле — нужно значение для существующих записей', () => {
  const r = change(r => table(r, 'invoices').columns.push({ name: 'currency', path: ['currency'], kind: 'text', nullable: false, check: ['RUB', 'USD'], enum: 'Currency' }));
  problem(planSchema(base, r, {}).problems, 'backfill: { Invoice.currency');
  const p = planSchema(base, r, { backfill: { 'Invoice.currency': "'RUB'" } });
  assert.deepEqual(p.problems, []);
  assert.deepEqual(p.sql, [
    'ALTER TABLE invoices ADD COLUMN currency text;',
    "UPDATE invoices SET currency = 'RUB' WHERE currency IS NULL;",
    'ALTER TABLE invoices ALTER COLUMN currency SET NOT NULL;',
    "ALTER TABLE invoices ADD CONSTRAINT invoices_currency_check CHECK (currency IN ('RUB', 'USD'));",
  ]);
});

test('номер @number: таблица или колонка названа иначе — последовательность та же, счёт не начинается сначала', () => {
  const numbered = (t: string, c: string) => change(r => {
    const x = table(r, 'invoices'), seq = `${t}_${c}_seq`;
    x.name = t;
    x.columns.push({ name: c, path: ['number'], kind: 'text', nullable: true });
    (x.extras ??= []).push({ kind: 'sequence', name: seq, def: 'sequence', create: `CREATE SEQUENCE ${seq} OWNED BY ${t}.${c};`, drop: `DROP SEQUENCE IF EXISTS ${seq};` });
    for (const y of r.tables) for (const k of y.columns) if (k.references === 'invoices') k.references = t;
  });
  for (const [t, c] of [['bills', 'number'], ['invoices', 'no']]) {
    const { sql } = planSchema(numbered('invoices', 'number'), numbered(t, c), {});
    has(sql, `ALTER SEQUENCE invoices_number_seq RENAME TO ${t}_${c}_seq;`);
    assert.doesNotMatch(sql.join('\n'), /(CREATE|DROP) SEQUENCE/);
  }
});

test('удаление поля — только с решением', () => {
  const r = change(r => { table(r, 'invoices').columns = table(r, 'invoices').columns.filter(c => c.name !== 'cancel_reason'); });
  problem(planSchema(base, r, {}).problems, 'drop: [Invoice.cancelReason]');
  has(planSchema(base, r, { drop: ['Invoice.cancelReason'] }).sql, 'ALTER TABLE invoices DROP COLUMN cancel_reason;');
});

test('переименование поля домена — RENAME, без потери данных', () => {
  const r = change(r => {
    Object.assign(col(r, 'invoices', 'due_date'), { name: 'pay_until', path: ['payUntil'] });
    table(r, 'invoices').indexes = table(r, 'invoices').indexes.map(ix => ix.map(c => (c === 'due_date' ? 'pay_until' : c)));
  });
  problem(planSchema(base, r, {}).problems, 'Invoice.dueDate удалено');
  const p = planSchema(base, r, { rename: { 'Invoice.dueDate': 'payUntil' } });
  assert.deepEqual(p.problems, []);
  has(p.sql, 'ALTER TABLE invoices RENAME COLUMN due_date TO pay_until;');
  has(p.sql, 'DROP INDEX IF EXISTS invoices_status_due_date_idx;');
  has(p.sql, 'CREATE INDEX invoices_status_pay_until_idx ON invoices (status, pay_until);');
  assert.ok(!p.sql.some(s => s.includes('DROP COLUMN')));
});

test('переименование колонки в хранении (домен тот же) — RENAME без решений', () => {
  const r = change(r => { col(r, 'invoices', 'paid_amount').name = 'paid'; });
  assert.deepEqual(planSchema(base, r, {}), { sql: ['ALTER TABLE invoices RENAME COLUMN paid_amount TO paid;'], problems: [] });
});

test('переименование таблицы — RENAME таблицы, ключа, индексов и внешних ключей', () => {
  const r = change(r => {
    table(r, 'payments').name = 'pays';
    for (const t of r.tables) for (const c of t.columns) if (c.references === 'payments') c.references = 'pays';
  });
  const p = planSchema(base, r, {});
  assert.deepEqual(p.problems, []);
  has(p.sql, 'ALTER TABLE payments RENAME TO pays;');
  has(p.sql, 'ALTER TABLE pays RENAME CONSTRAINT payments_pkey TO pays_pkey;');
  has(p.sql, 'ALTER TABLE refunds DROP CONSTRAINT refunds_payment_id_fk;');
  has(p.sql, 'ALTER TABLE refunds ADD CONSTRAINT refunds_payment_id_fk FOREIGN KEY (payment_id) REFERENCES pays(id) DEFERRABLE INITIALLY DEFERRED;');
  has(p.sql, 'CREATE INDEX pays_invoice_id_idx ON pays (invoice_id);');
});

test('enum: новое значение — пересоздать CHECK; удалённое — чем заменить в данных', () => {
  const add = change(r => col(r, 'invoices', 'discount_kind').check!.push('Gift'));
  assert.deepEqual(planSchema(base, add, {}).sql, [
    'ALTER TABLE invoices DROP CONSTRAINT invoices_discount_kind_check;',
    "ALTER TABLE invoices ADD CONSTRAINT invoices_discount_kind_check CHECK (discount_kind IN ('None', 'Amount', 'Percent', 'Gift'));",
  ]);
  const del = change(r => { col(r, 'invoices', 'discount_kind').check = ['None', 'Percent']; });
  problem(planSchema(base, del, {}).problems, 'enum: { Invoice.discountKind: { Amount');
  problem(planSchema(base, del, { enum: { 'Invoice.discountKind': { Amount: 'Fixed' } } }).problems, 'значения Fixed нет');
  const p = planSchema(base, del, { enum: { 'Invoice.discountKind': { Amount: 'None' } } });
  assert.deepEqual(p.problems, []);
  // порядок: снять CHECK -> заменить данные -> вернуть CHECK
  const i = (s: string) => p.sql.findIndex(x => x.startsWith(s));
  assert.ok(i('ALTER TABLE invoices DROP CONSTRAINT') < i('UPDATE') && i('UPDATE') < i('ALTER TABLE invoices ADD CONSTRAINT'));
});

test('необязательное стало обязательным — значение там, где его нет', () => {
  const r = change(r => { col(r, 'invoices', 'due_date').nullable = false; });
  problem(planSchema(base, r, {}).problems, 'стало обязательным');
  assert.deepEqual(planSchema(base, r, { backfill: { 'Invoice.dueDate': 'current_date' } }).sql, [
    'UPDATE invoices SET due_date = current_date WHERE due_date IS NULL;',
    'ALTER TABLE invoices ALTER COLUMN due_date SET NOT NULL;',
  ]);
});

test('смена типа — только с выражением USING', () => {
  const r = change(r => { col(r, 'invoices', 'paid_amount').kind = 'text'; });
  problem(planSchema(base, r, {}).problems, 'convert: { Invoice.paidAmount');
  has(planSchema(base, r, { convert: { 'Invoice.paidAmount': 'paid_amount::text' } }).sql,
    'ALTER TABLE invoices ALTER COLUMN paid_amount TYPE text USING paid_amount::text;');
});

test('новый агрегат — таблица, индексы, внешние ключи; удалённый — только с решением', () => {
  const r = change(r => r.tables.push({ name: 'notes', aggregate: 'Note', role: 'root', indexes: [['invoice_id']],
    columns: [{ name: 'id', path: ['id'], kind: 'text', nullable: false }, { name: 'invoice_id', path: ['invoiceId'], kind: 'text', nullable: false, references: 'invoices' }] }));
  const p = planSchema(base, r, {});
  assert.deepEqual(p.problems, []);
  assert.ok(p.sql[0].startsWith('CREATE TABLE notes'));
  has(p.sql, 'CREATE INDEX notes_invoice_id_idx ON notes (invoice_id);');
  has(p.sql, 'ALTER TABLE notes ADD CONSTRAINT notes_invoice_id_fk FOREIGN KEY (invoice_id) REFERENCES invoices(id) DEFERRABLE INITIALLY DEFERRED;');
  problem(planSchema(r, base, {}).problems, 'drop: [Note]');
  has(planSchema(r, base, { drop: ['Note'] }).sql, 'DROP TABLE notes;');
});

test('лишнее решение — ошибка (опечатка в ключе)', () => {
  problem(planSchema(base, base, { backfill: { 'Invoice.curency': "'RUB'" } }).problems, 'такого изменения нет');
  problem(planSchema(base, base, { drop: ['Invoice.nope'] }).problems, 'такого удаления нет');
  problem(planSchema(base, base, { rename: { 'Invoice.nope': 'x' } }).problems, 'нет такого агрегата или поля');
});

test('API: несовместимые и совместимые изменения', () => {
  const api = structuredClone(api0);
  const s = api.components.schemas;
  s.AddLineRequest.properties.note = { type: 'string' };
  s.AddLineRequest.required.push('note');                                // новое обязательное поле запроса
  s.SetDiscountRequest.properties.kind.enum = ['None', 'Percent'];       // удалено значение
  delete s.InvoiceView.properties.cancelReason;                          // удалено поле ответа
  s.InvoiceView.properties.note = { type: ['string', 'null'] };          // новое поле ответа
  s.InvoiceView.properties.status.enum.push('Archived');                 // новое значение в ответе
  delete api.paths['/invoices/{id}/cancel'];                             // удалён маршрут
  const p = planApi(api0, api);
  assert.deepEqual(p.breaking.sort(), [
    'AddLineRequest.note: новое обязательное поле запроса',
    'InvoiceView.cancelReason: поле удалено',
    'InvoiceView.status: новые значения Archived',
    'POST /invoices/{id}/cancel: маршрут удалён',
    'SetDiscountRequest.kind: удалены значения Amount',
  ]);
  assert.deepEqual(p.compatible, ['InvoiceView.note: новое поле']);
  assert.deepEqual(planApi(api0, api0), { breaking: [], compatible: [] });
});

test('события: получатель только читает', () => {
  const ev = structuredClone(ev0);
  const s = ev.components.schemas;
  delete s.InvoicePaid.properties.paidAmount;                             // удалено поле
  s.InvoiceIssued.properties.currency = { type: 'string' };              // новое поле
  s.InvoiceIssued.required.push('currency');                             // и обязательное — получателю не мешает
  s.DiscountSet.properties.discountKind.enum.push('Gift');               // новое значение — получатель может не знать
  delete ev.channels.refund.messages.RefundRequested;                    // событие больше не отправляется
  ev.channels.payment.address = 'billing.payments.v2';                   // сменилась тема
  ev.channels.invoice.messages.InvoiceArchived = { $ref: '#/components/messages/InvoiceArchived' };
  const p = planEvents(ev0, ev);
  assert.deepEqual(p.breaking.sort(), [
    'событие DiscountSet.discountKind: новые значения Gift',
    'событие InvoicePaid.paidAmount: поле удалено',
    'событие PaymentApplied: тема billing.payment → billing.payments.v2',
    'событие PaymentRejected: тема billing.payment → billing.payments.v2',
    'событие RefundRequested: удалено',
  ]);
  assert.deepEqual(p.compatible.sort(), ['событие InvoiceArchived: новое (billing.invoice)', 'событие InvoiceIssued.currency: новое поле']);
  assert.deepEqual(planEvents(ev0, ev0), { breaking: [], compatible: [] });
  // Kafka включили и выключили: у контракта без брокера темы нет
  const local = structuredClone(ev0);
  local.delivery = 'outbox';
  for (const ch of Object.values<any>(local.channels)) delete ch.address;
  assert.ok(planEvents(local, ev0).compatible.every(x => /теперь в Kafka/.test(x)) && !planEvents(local, ev0).breaking.length);
  assert.ok(planEvents(ev0, local).breaking.length > 0 && planEvents(ev0, local).breaking.every(x => /Kafka выключена/.test(x)));
});

test('представление: новое — совместимо; параметры — новый обязательный, удалённый и смена типа несовместимы', () => {
  const view = (params: any[]) => ({ ...api0, paths: { ...api0.paths, '/invoices/views/open': { get: { operationId: 'open', parameters: params, responses: {} } } } });
  const p0 = view([{ name: 'customer', in: 'query', required: true, schema: { type: 'string' } }]);
  assert.deepEqual(planApi(api0, p0), { breaking: [], compatible: ['GET /invoices/views/open: новый маршрут'] });
  const p1 = view([{ name: 'customer', in: 'query', required: true, schema: { type: 'integer' } }, { name: 'since', in: 'query', required: false, schema: { type: 'string' } }]);
  assert.deepEqual(planApi(p0, p1), {
    breaking: ['GET /invoices/views/open: параметр customer: тип изменился'],
    compatible: ['GET /invoices/views/open: параметр since: новый'],
  });
  const p2 = view([{ name: 'since', in: 'query', required: true, schema: { type: 'string' } }]);
  assert.deepEqual(planApi(p1, p2).breaking, ['GET /invoices/views/open: параметр customer удалён', 'GET /invoices/views/open: параметр since: стал обязательным']);
  assert.deepEqual(planApi(p0, api0).breaking, ['GET /invoices/views/open: маршрут удалён']);
});

test('@unique: на новой таблице — индекс сразу; на таблице с данными — только с решением', () => {
  const r = change(r => { table(r, 'invoices').unique = [{ columns: ['email'], error: 'EmailTaken' }]; });
  const p = planSchema(base, r, {});
  problem(p.problems, 'Invoice.email стало уникальным');
  assert.deepEqual(planSchema(base, r, { unique: ['Invoice.email'] }), { sql: ['CREATE UNIQUE INDEX invoices_email_key ON invoices (email);'], problems: [] });
  assert.deepEqual(planSchema(r, base, {}), { sql: ['DROP INDEX IF EXISTS invoices_email_key;'], problems: [] });
});

test('правило чтения: убрали роль, добавили или изменили условие — несовместимо; добавили роль — совместимо', () => {
  const get = (xr: any) => ({ paths: { '/a/{id}': { get: { parameters: [{ name: 'X-Actor', in: 'header', schema: { enum: ['P', 'S', 'A'] } }], ...(xr ? { 'x-read': xr } : {}) } } }, components: {} });
  assert.deepEqual(planApi(get(undefined), get({ roles: ['P', 'S', 'A'] })), { breaking: [], compatible: [] });
  assert.deepEqual(planApi(get(undefined), get({ roles: ['P'], guards: ['actor.id == self.id'] })).breaking,
    ['GET /a/{id}: кто видит — убраны роли S, A', 'GET /a/{id}: кто видит — условие изменилось']);
  assert.deepEqual(planApi(get({ roles: ['P'], guards: ['g'] }), get({ roles: ['P', 'A'] })),
    { breaking: [], compatible: ['GET /a/{id}: кто видит — добавлены роли A', 'GET /a/{id}: кто видит — условие убрано'] });
});

test('api: смена способа передать участника — одна несовместимость, параметры участника не сравниваются', () => {
  const hdr = { paths: { '/a/{id}': { get: { parameters: [
    { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
    { name: 'X-Actor', in: 'header', required: true, schema: { type: 'string', enum: ['P'] } },
    { name: 'X-Actor-Id', in: 'header', required: false, schema: { type: 'string' } }], 'x-read': { roles: ['P'] } } } } };
  const ses = { security: [{ session: [] }], components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 's' } } },
    paths: { '/a/{id}': { get: { parameters: [
      { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
      { name: 'X-Act-As', in: 'header', required: false, schema: { type: 'string', enum: ['P'] }, 'x-actor-role': true }], 'x-read': { roles: ['P'] } } } } };
  const r = planApi(hdr, ses);
  assert.deepEqual(r.breaking, ['способ передать участника изменился: заголовки X-Actor → сессия']);
  assert.deepEqual(r.compatible, []);
  assert.deepEqual(planApi(ses, ses), { breaking: [], compatible: [] });
});

test('миграции impl/: свои таблицы можно, таблицы модели и служебные — нет', async () => {
  const { implTables, implProblems } = await import('./evolve.ts');
  const sql = `-- impl: вход\nCREATE TABLE IF NOT EXISTS auth_sessions (x text);\nCREATE INDEX auth_idx ON auth_sessions (x);\nALTER TABLE children ADD COLUMN y text;`;
  assert.deepEqual(implTables(sql), ['auth_sessions', 'children']);
  const rel = { tables: [{ name: 'children' }] } as any;
  assert.deepEqual(implProblems([{ name: '0009_auth.sql', sql }], rel),
    ['migrations/0009_auth.sql: таблица children — из модели; миграции impl/ ведут только свои таблицы (модель — specscript evolve)']);
  assert.deepEqual(implProblems([{ name: '0009_auth.sql', sql: '-- impl:\nCREATE TABLE auth_x (a int);' }], rel), []);
});

test('имя колонки — зарезервированное слово Postgres: в кавычках', () => {
  const r = change(r => table(r, 'invoices').columns.push({ name: 'from', path: ['from'], kind: 'text', nullable: true, check: ['Parent', 'Child'] } as any));
  const { sql } = planSchema(base, r, {});
  has(sql, 'ALTER TABLE invoices ADD COLUMN "from" text;');
  has(sql, `ALTER TABLE invoices ADD CONSTRAINT invoices_from_check CHECK ("from" IN ('Parent', 'Child'));`);
});

test('уведомления (@notify): таблица notifications появляется сама, удаляется только с решением', () => {
  const r = change(r => { r.notifications = true; });
  const p = planSchema(base, r, {});
  assert.deepEqual(p.problems, []);
  assert.ok(p.sql.length === 1 && p.sql[0].startsWith('CREATE TABLE notifications ('), p.sql.join('\n'));
  assert.ok(p.sql[0].includes('CREATE INDEX notifications_recipient_seq_idx ON notifications (recipient, seq);'));
  assert.deepEqual(planSchema(r, r, {}), { sql: [], problems: [] });
  problem(planSchema(r, base, {}).problems, 'drop: [notifications]');
  has(planSchema(r, base, { drop: ['notifications'] }).sql, 'DROP TABLE notifications;');
  problem(planSchema(base, base, { drop: ['notifications'] }).problems, 'такого удаления нет');
});

test('входной параметр: новое значение перечисления — совместимо, удалённое — нет', () => {
  const op = (roles: string[]) => ({ openapi: '3.1.0', paths: { '/x': { get: { parameters: [{ name: 'X-Actor', in: 'header', required: true, schema: { type: 'string', enum: roles } }] } } } });
  const wider = planApi(op(['A']), op(['A', 'B']));
  assert.deepEqual(wider.breaking, []);
  assert.ok(wider.compatible.some(c => c.includes('параметр X-Actor: новые значения B')), wider.compatible.join('\n'));
  assert.ok(planApi(op(['A', 'B']), op(['A'])).breaking.some(b => b.includes('параметр X-Actor: тип изменился')));
});

test('@noDelete: добавлен — триггеры; снят — только по решению allowDelete', () => {
  const r = change(r => { table(r, 'invoices').noDelete = true; });
  const p = planSchema(base, r, {});
  assert.deepEqual(p.problems, []);
  assert.ok(p.sql.some(s => s.startsWith('CREATE OR REPLACE FUNCTION specscript_no_delete()')), p.sql.join('\n'));
  assert.ok(p.sql.some(s => s.includes('CREATE TRIGGER specscript_no_delete BEFORE DELETE ON invoices')), p.sql.join('\n'));
  problem(planSchema(r, base, {}).problems, 'allowDelete: [Invoice]');
  has(planSchema(r, base, { allowDelete: ['Invoice'] }).sql, 'DROP TRIGGER specscript_no_delete ON invoices;\nDROP TRIGGER specscript_no_truncate ON invoices;');
  problem(planSchema(base, base, { allowDelete: ['Invoice'] }).problems, 'нет снятого @noDelete');
});

test('журнал действий (profile: journal): таблица появляется сама, удаляется только с решением', () => {
  const r = change(r => { r.journal = true; });
  const p = planSchema(base, r, {});
  assert.deepEqual(p.problems, []);
  assert.ok(p.sql.length === 1 && p.sql[0].startsWith('CREATE TABLE journal ('), p.sql.join('\n'));
  assert.ok(p.sql[0].includes('BEFORE UPDATE OR DELETE ON journal') && p.sql[0].includes('BEFORE TRUNCATE ON journal'));
  problem(planSchema(r, base, {}).problems, 'drop: [journal]');
  assert.ok(planSchema(r, base, { drop: ['journal'] }).sql.some(s => s.startsWith('DROP TABLE journal;')));
});

test('настройки хранения: audit — ADD COLUMN, versionColumn — RENAME, имена и схема — только recreate', () => {
  const audit = change(r => { r.audit = true; });
  const p = planSchema(base, audit, {});
  assert.deepEqual(p.problems, []);
  has(p.sql, 'ALTER TABLE invoices ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();');
  has(p.sql, 'ALTER TABLE invoices ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();');
  problem(planSchema(audit, base, {}).problems, 'drop: [audit]');
  has(planSchema(base, change(r => { r.versionColumn = 'row_version'; }), {}).sql, 'ALTER TABLE invoices RENAME COLUMN version TO row_version;');
  const named = change(r => { r.naming = { index: 'idx_{table}_{columns}' }; r.schema = 'kno'; });
  const q = planSchema(base, named, {});
  problem(q.problems, 'storage.naming'); problem(q.problems, 'storage.schema');
  const re = planSchema(base, named, { recreate: true });
  assert.deepEqual(re.problems, []);
  assert.ok(re.sql[0].startsWith('DROP TABLE IF EXISTS ') && re.sql[0].includes('invoices') && re.sql[0].endsWith('CASCADE;'));
  assert.ok(re.sql[1].includes('CREATE TABLE invoices (') && re.sql[1].includes('idx_'), re.sql[1].slice(0, 400));
  assert.deepEqual(planSchema(base, base, {}), { sql: [], problems: [] });   // настройки не «прилипают» к следующему плану
});

test('комментарии (storage.comments): новый текст — COMMENT ON', () => {
  const a = change(r => { table(r, 'invoices').comment = 'Счёт'; col(r, 'invoices', 'status').comment = 'статус'; });
  const b = change(r => { table(r, 'invoices').comment = 'Счёт клиенту'; col(r, 'invoices', 'status').comment = 'статус'; });
  has(planSchema(base, a, {}).sql, "COMMENT ON TABLE invoices IS 'Счёт';");
  assert.deepEqual(planSchema(a, b, {}).sql, ["COMMENT ON TABLE invoices IS 'Счёт клиенту';"]);
});

test('SQL-дополнения (storage/*.sql): новый файл — текстом, изменённый — изменёнными операторами, убранный — по решению', () => {
  const a = change(r => { r.sql = { '10_views.sql': 'CREATE OR REPLACE VIEW v AS SELECT 1;' }; });
  const b = change(r => { r.sql = { '10_views.sql': 'CREATE OR REPLACE VIEW v AS SELECT 2;' }; });
  assert.deepEqual(planSchema(base, a, {}).sql, ['-- storage/10_views.sql\nCREATE OR REPLACE VIEW v AS SELECT 1;']);
  assert.deepEqual(planSchema(a, b, {}).sql, ['-- storage/10_views.sql\nCREATE OR REPLACE VIEW v AS SELECT 2;']);
  assert.deepEqual(planSchema(a, a, {}).sql, []);
  problem(planSchema(a, base, {}).problems, 'drop: [storage/10_views.sql]');
  assert.deepEqual(planSchema(a, base, { drop: ['storage/10_views.sql'], sql: ['DROP VIEW v;'] }), { sql: ['DROP VIEW v;'], problems: [] });
});

test('@uniqueBy, @invariant в базе, @indexBy и ON DELETE: создать, заменить при изменении, снять', () => {
  const x = (def: string) => ({ kind: 'unique' as const, name: 'uidx_invoices_a_b_partial', def, error: 'Dup',
    create: `CREATE UNIQUE INDEX uidx_invoices_a_b_partial ON invoices (a, b) WHERE ${def};`, drop: 'DROP INDEX IF EXISTS uidx_invoices_a_b_partial;' });
  const a = change(r => { table(r, 'invoices').extras = [x("status = 'Draft'")]; });
  const b = change(r => { table(r, 'invoices').extras = [x("status <> 'Paid'")]; });
  assert.deepEqual(planSchema(base, a, {}).sql, [a.tables.find(t => t.name === 'invoices')!.extras![0].create]);
  assert.deepEqual(planSchema(a, b, {}).sql, ['DROP INDEX IF EXISTS uidx_invoices_a_b_partial;', b.tables.find(t => t.name === 'invoices')!.extras![0].create]);
  assert.deepEqual(planSchema(a, base, {}).sql, ['DROP INDEX IF EXISTS uidx_invoices_a_b_partial;']);
  const fk = planSchema(base, change(r => { r.onDelete = 'restrict'; }), {});
  assert.ok(fk.sql.some(s => s.includes('DROP CONSTRAINT')) && fk.sql.some(s => s.includes('ON DELETE RESTRICT')), fk.sql.join('\n'));
});

test('списки -> членство: строки переносятся, прежние таблицы удаляются; поле, убранное из членства, — по решению', () => {
  const list = (field: string, name: string): any => ({ name, aggregate: 'Invoice', role: 'list', field, parentColumn: 'invoice_id', indexes: [],
    elem: { scalar: 'text' }, columns: [{ name: 'value', path: [], nullable: false, kind: 'text' }] });
  const withLists = change(r => { r.tables.push(list('watcherIds', 'invoice_watcher'), list('ownerIds', 'invoice_owner')); });
  const withMembers = change(r => {
    r.tables.push({ name: 'invoice_member', aggregate: 'Invoice', role: 'member', field: '#members', parentColumn: 'invoice_id', indexes: [],
      members: { fields: { watcherIds: 'Watcher', ownerIds: 'Owner' }, memberColumn: 'employee_id', roleTable: 'member_role', roleColumn: 'role_code' },
      columns: [{ name: 'employee_id', path: [], nullable: false, kind: 'text' }] } as any);
    r.tables.push({ name: 'member_role', aggregate: 'Invoice', role: 'memberRole', field: '#members.roles', parentColumn: 'invoice_member_id', indexes: [],
      columns: [{ name: 'role_code', path: [], nullable: false, kind: 'text' }] } as any);
  });
  const p = planSchema(withLists, withMembers, {});
  assert.deepEqual(p.problems, []);
  const sql = p.sql.join('\n');
  for (const s of ['CREATE TABLE invoice_member', 'CREATE TABLE member_role', "SELECT m.id, 'Watcher' FROM invoice_watcher l", 'DROP TABLE invoice_owner;'])
    assert.ok(sql.includes(s), `нет «${s}» в\n${sql}`);
  assert.ok(sql.indexOf('INSERT INTO invoice_member') < sql.indexOf('DROP TABLE invoice_watcher'), 'перенос — до удаления');
  // поле ушло из членства
  const fewer = structuredClone(withMembers);
  (fewer.tables.find(t => t.role === 'member') as any).members.fields = { ownerIds: 'Owner' };
  fewer.tables.push(list('watcherIds', 'invoice_watcher'));
  problem(planSchema(withMembers, fewer, {}).problems, 'drop: [Invoice.members.watcherIds]');
  assert.ok(planSchema(withMembers, fewer, { drop: ['Invoice.members.watcherIds'] }).sql.some(s => s.includes("DELETE FROM member_role WHERE role_code = 'Watcher'")));
});

test('ключ агрегата: снимок прежних версий читается без миграции; смена ключа одного агрегата — пересоздание', () => {
  const legacy = change(r => { (r.tables[0] as any).key = 'uuid'; r.keys = 'bigint'; });
  const now = change(r => { r.tables[0].id = { sql: 'uuid', column: 'external_uuid', surrogate: true, issued: 'code' }; r.keys = 'bigint'; });
  assert.deepEqual(upgradeRel(legacy), upgradeRel(now));
  assert.deepEqual(planSchema(legacy, now, {}).problems, []);
  const uuidKey = change(r => { r.tables[0].id = { sql: 'uuid', column: 'id', issued: 'code' }; r.keys = 'bigint'; r.tables[0].columns.find(c => c.name === 'id')!.kind = 'uuid'; });
  problem(planSchema(now, uuidKey, {}).problems, 'ключ изменился: Invoice (uuid + суррогат → uuid');
  assert.ok(planSchema(now, uuidKey, { recreate: true }).sql.some(s => s.includes('id uuid PRIMARY KEY')));
});

test('поля агрегата -> часть: строка части на каждую строку, ссылка, прежние колонки удаляются', () => {
  const inv = (r: Rel) => r.tables.find(t => t.name === 'invoices')!;
  const after = change(r => {
    const t = inv(r), moved = t.columns.filter(c => ['email', 'due_date'].includes(c.name));
    t.columns = t.columns.filter(c => !moved.includes(c));
    t.columns.push({ name: 'doc_id', path: [], nullable: false, kind: 'bigint', references: 'invoice_doc', partRef: 'invoice_doc' });
    r.tables.push({ name: 'invoice_doc', aggregate: 'Invoice', role: 'part', field: '#part.invoice_doc', parentColumn: 'doc_id', indexes: [],
      columns: moved.map(c => ({ ...c, name: c.name === 'email' ? 'doc_email' : c.name })) });
  });
  assert.ok(inv(base).columns.some(c => c.name === 'email') && inv(base).columns.some(c => c.name === 'due_date'), 'в образце есть email и due_date');
  const p = planSchema(base, after, {});
  assert.deepEqual(p.problems, []);
  const sql = p.sql.join('\n');
  for (const s of ['CREATE TABLE invoice_doc', 'ALTER TABLE invoices ADD COLUMN doc_id bigint;', 'INSERT INTO invoice_doc (due_date, doc_email) VALUES (r.v0, r.v1) RETURNING id INTO k;',
    'ALTER TABLE invoices ALTER COLUMN doc_id SET NOT NULL;', 'ALTER TABLE invoices DROP COLUMN email;'])
    assert.ok(sql.includes(s), `нет «${s}» в\n${sql}`);
  assert.ok(sql.indexOf('DO $$') < sql.indexOf('DROP COLUMN email'), 'перенос — до удаления колонок');
});

test('allowed: новая команда в списке — совместимо, удалённая — нет; другие списки-перечисления в ответе — как раньше', () => {
  const api = (allowed: string[], kinds: string[]) => ({ components: { schemas: { CaseView: { type: 'object', properties: {
    allowed: { type: 'array', readOnly: true, uniqueItems: true, items: { type: 'string', enum: allowed } },
    kinds: { type: 'array', items: { type: 'string', enum: kinds } } } } } }, paths: {} });
  assert.deepEqual(planApi(api(['Close'], ['A']), api(['Close', 'Reopen'], ['A'])), { breaking: [], compatible: ['CaseView.allowed: новые значения Reopen'] });
  assert.deepEqual(planApi(api(['Close', 'Reopen'], ['A']), api(['Close'], ['A'])).breaking, ['CaseView.allowed: удалены значения Reopen']);
  assert.deepEqual(planApi(api(['Close'], ['A']), api(['Close'], ['A', 'B'])).breaking, ['CaseView.kinds: новые значения B']);
});

test('API: смена префикса (api.basePath, servers[0].url) — несовместимо', () => {
  const now = { ...api0, servers: [{ url: '/api/v1' }] };
  assert.ok(planApi(api0, now).breaking.some(b => b.includes('префикс API (api.basePath): «/» → «/api/v1»')));
  assert.deepEqual(planApi(now, now).breaking, []);
});

// ---------- storage/*.sql: изменившийся файл — только новые и изменённые операторы ----------
const withSql = (files: Record<string, string>) => { const r = structuredClone(base); r.sql = files; return r; };
const FILE = '44_command_receipt.sql';
const OLD_SQL = [
  'CREATE TABLE receipt (id bigint PRIMARY KEY, status text);',
  'CREATE INDEX receipt_status_idx ON receipt (status);',
  "COMMENT ON TABLE receipt IS 'квитанция';",
  "COMMENT ON COLUMN receipt.status IS 'статус';",
  'INSERT INTO receipt (id, status) VALUES (1, \'new\');',
].join('\n') + '\n';
const diffSql = (next: string, decisions = {}) => planSchema(withSql({ [FILE]: OLD_SQL }), withSql({ [FILE]: next }), decisions);

test('storage: изменился один COMMENT ON — в миграцию один оператор', () => {
  const p = diffSql(OLD_SQL.replace("'статус'", "'состояние'"));
  assert.deepEqual(p.problems, []);
  assert.equal(p.sql.length, 1);
  assert.equal(p.sql[0], `-- storage/${FILE}\nCOMMENT ON COLUMN receipt.status IS 'состояние';`);
});

test('storage: добавлен оператор — в миграцию только он; комментарий перед ним — с ним', () => {
  const p = diffSql(OLD_SQL + '-- новый индекс\nCREATE INDEX receipt_id_idx ON receipt (id);\n');
  assert.deepEqual(p.problems, []);
  assert.equal(p.sql[0], `-- storage/${FILE}\n-- новый индекс\nCREATE INDEX receipt_id_idx ON receipt (id);`);
});

test('storage: файл без изменений в миграцию не попадает; пробелы в конце строк и пустые строки не в счёт', () => {
  assert.deepEqual(planSchema(withSql({ [FILE]: OLD_SQL }), withSql({ [FILE]: OLD_SQL }), {}), { sql: [], problems: [] });
  assert.deepEqual(diffSql(OLD_SQL.replace(/\n/g, '  \n\n')), { sql: [], problems: [] });
});

test('storage: убранный оператор — проблема с файлом и началом оператора; drop подтверждает потерю', () => {
  const next = OLD_SQL.replace("COMMENT ON TABLE receipt IS 'квитанция';\n", '');
  const p = diffSql(next);
  assert.equal(p.sql.length, 0);
  assert.ok(p.problems.some(x => x.includes(`storage/${FILE}: оператор убран`) && x.includes("COMMENT ON TABLE receipt IS 'квитанция'")), p.problems.join('\n'));
  const ok = diffSql(next, { drop: [`storage/${FILE}`] });
  assert.deepEqual(ok.problems, []);
});

test('storage: перестановка неизменённых операторов — проблема, в миграцию ничего не переносится', () => {
  const lines = OLD_SQL.trimEnd().split('\n');
  const next = [lines[0], lines[2], lines[1], ...lines.slice(3)].join('\n') + '\n';
  const p = diffSql(next);
  assert.equal(p.sql.length, 0);
  assert.ok(p.problems.some(x => x.includes('порядок операторов изменился')), p.problems.join('\n'));
});

test('storage: новый файл — целиком; изменение типа оператора того же объекта — «изменённый», без проблемы', () => {
  const added = planSchema(withSql({}), withSql({ '50_more.sql': 'CREATE TABLE more (id bigint);\n' }), {});
  assert.equal(added.sql[0], '-- storage/50_more.sql\nCREATE TABLE more (id bigint);');
  const p = diffSql(OLD_SQL.replace('CREATE INDEX receipt_status_idx ON receipt (status);', 'CREATE INDEX receipt_status_idx ON receipt (status, id);'));
  assert.deepEqual(p.problems, []);
  assert.ok(p.sql[0].includes('CREATE INDEX receipt_status_idx ON receipt (status, id);'), p.sql[0]);
});

test('API: ответ другой формы — несовместимо; переименованная модель с теми же полями — нет (#25)', () => {
  const row = { type: 'object', required: ['cost'], properties: { cost: { type: 'integer', description: 'стоимость' } } };
  const api = (ref: string, schemas: object) => ({ components: { schemas },
    paths: { '/routes/views/cost': { get: { responses: { 200: { content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } } } } } } } });
  const list = (of: string) => ({ type: 'object', required: ['items'], properties: { items: { type: 'array', items: { $ref: `#/components/schemas/${of}` } } } });
  const many = api('QuoteList', { QuoteView: row, QuoteList: list('QuoteView') }), one = api('QuoteView', { QuoteView: row });
  assert.deepEqual(planApi(many, one).breaking.filter(x => x.includes('формы')), ['GET /routes/views/cost: ответ другой формы — QuoteList → QuoteView']);
  assert.deepEqual(planApi(one, many).breaking.filter(x => x.includes('формы')), ['GET /routes/views/cost: ответ другой формы — QuoteView → QuoteList']);
  assert.deepEqual(planApi(many, many).breaking, []);
  const renamed = api('PriceList', { PriceView: { ...row, properties: { cost: { type: 'integer' } } }, PriceList: list('PriceView') });
  assert.ok(!planApi(many, renamed).breaking.some(x => x.includes('формы')));
});

test('x-normalized: появление в старом снимке — не изменение, другой предел — совместимое изменение ввода; пояснение параметра — не его тип (#42)', () => {
  const api = (name: object, query: object) => ({ paths: { '/labels': { get: { parameters: [{ name: 'q', in: 'query', schema: query }], responses: { 200: {} } },
    post: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateRequest' } } } }, responses: { 200: {} } } } },
    components: { schemas: { CreateRequest: { type: 'object', properties: { name } } } } });
  const limit = (maxLength: number) => ({ type: 'string', description: `не длиннее ${maxLength}`, 'x-normalized': { maxLength } });
  const old = api({ type: 'string', description: 'латиницу' }, { type: 'string', description: 'латиницу' }), cur = api(limit(20), { type: 'string', description: 'буквы' });
  assert.deepEqual(planApi(old, cur), { breaking: [], compatible: [] });
  assert.deepEqual(planApi(cur, api(limit(30), { type: 'string' })), { breaking: [], compatible: ['CreateRequest.name: ограничения ввода изменились'] });
  assert.deepEqual(planApi(cur, api({ type: 'integer' }, { type: 'string' })).breaking, ['CreateRequest.name: тип изменился']);
});
