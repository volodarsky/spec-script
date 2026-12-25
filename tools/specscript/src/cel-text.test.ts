// Тесты CEL -> текст для читаемого вида модели.  node --test src/cel-text.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { celText } from './cel-text.ts';

test('поля, параметры, сравнения', () => {
  assert.equal(celText('self.paidAmount + input.amount <= self.total'), '`paidAmount` + *amount* ≤ `total`');
  assert.equal(celText("self.status != 'Draft'"), '`status` ≠ «Draft»');
  assert.equal(celText('invoice.status == "Issued"'), '`invoice.status` = «Issued»');
});

test('has, size, in, ?:', () => {
  assert.equal(celText('!has(self.email)'), '`email` не указан');
  assert.equal(celText('size(input.reason) > 0'), '*reason* не пусто');
  assert.equal(celText("self.status in ['Draft', 'Cancelled']"), '`status` ∈ {«Draft», «Cancelled»}');
  assert.equal(celText("input.value == 0 ? 'None' : input.kind"), 'если *value* = 0, то «None», иначе *kind*');
});

test('и внутри или — в скобках; равенство условий', () => {
  assert.equal(celText('self.a == 0 || self.b > 0 && self.c'), '`a` = 0 **или** (`b` > 0 **и** `c`)');
  assert.equal(celText("(self.status == 'Cancelled') == has(self.cancelReason)"), '(`status` = «Cancelled») ⇔ (`cancelReason` указан)');
});

test('срок в месяцах и число месяца (#27)', () => {
  assert.equal(celText('date(now) <= addMonths(self.begin, 3)'), 'date(now) ≤ `begin` + 3 мес.');
  assert.equal(celText('addMonths(self.begin, -self.n) == self.end'), '`begin` + −`n` мес. = `end`');
  assert.equal(celText('dayOfMonth(date(now)) == self.payDay'), 'число месяца date(now) = `payDay`');
});

test('списки', () => {
  assert.equal(celText('sum(self.lines.map(l, l.amount))'), 'сумма `amount` по `lines`');
  assert.equal(celText('self.lines.all(l, l.amount >= 0)'), 'для каждого из `lines`: `amount` ≥ 0');
});

test('названия из @label', () => {
  const ir = {
    aggregates: {
      Invoice: { fields: { status: { type: 'enum', enum: 'InvoiceStatus' }, paidAmount: { type: 'int' }, lines: { type: 'list', of: { type: 'model', model: 'InvoiceLine' } } },
        derived: { total: '' }, commands: { Pay: { params: { amount: { type: 'int' } } } } },
      Payment: { fields: { invoiceId: { type: 'ref:Invoice' } }, relations: { invoice: { aggregate: 'Invoice', field: 'invoiceId' } }, commands: {} },
    },
    types: { InvoiceLine: { amount: { type: 'int' } } },
    labels: { 'Invoice.paidAmount': 'оплачено', 'Invoice.total': 'к оплате', 'Invoice.Pay.amount': 'сумма', 'Invoice.status': 'статус',
      'InvoiceStatus.Overdue': 'просрочен', 'InvoiceStatus.Draft': 'черновик', 'InvoiceLine.amount': 'сумма строки', 'Invoice.lines': 'строки', 'Payment.invoiceId': 'счёт' },
  };
  const ctx = { ir, agg: 'Invoice', cmd: 'Pay' };
  assert.equal(celText('self.paidAmount + input.amount <= self.total', ctx), '`оплачено` + *сумма* ≤ `к оплате`');
  assert.equal(celText("self.status == 'Overdue'", ctx), '`статус` = «просрочен»');
  assert.equal(celText("self.status in ['Draft', 'Overdue']", ctx), '`статус` ∈ {«черновик», «просрочен»}');
  assert.equal(celText('sum(self.lines.map(l, l.amount))', ctx), 'сумма `сумма строки` по `строки`');
  assert.equal(celText("invoice.status == 'Draft'", { ir, agg: 'Payment' }), '`счёт.статус` = «черновик»');
  assert.equal(celText("true ? 'Overdue' : 'Draft'", ctx, { type: 'enum', enum: 'InvoiceStatus' }), 'если да, то «просрочен», иначе «черновик»');
});

test('кто выполняет и списки', () => {
  assert.equal(celText('actor.id in self.parentIds'), '**тот, кто выполняет** ∈ `parentIds`');
  assert.equal(celText('self.ids.filter(p, p != input.parentId)'), '`ids` без *parentId*');
  assert.equal(celText('self.ids + [actor.id]'), '`ids` + {**тот, кто выполняет**}');
});

test('вложенные лямбды — переменные по имени', () => {
  assert.equal(celText('self.st.exists(s, self.st.all(t, t.n >= s.n))'), 'хотя бы для одного *s* из `st`: для каждого *t* из `st`: *t*.`n` ≥ *s*.`n`');
});

test('строки: trim, lowerAscii, matches, startsWith', () => {
  assert.equal(celText("input.login.trim().lowerAscii().matches('^[a-z0-9._-]{3,32}$')"),
    '*login* без пробелов по краям в нижнем регистре подходит под `^[a-z0-9._-]{3,32}$`');
  assert.equal(celText("self.email.endsWith('@x.ru') && !self.title.contains('тест')"), '`email` заканчивается на «@x.ru» **и** не (`title` содержит «тест»)');
});

test('склейка строк — шаблон текста', () => {
  assert.equal(celText("sender.name + ' подтвердил(а): «' + self.title + '»'"), '"`sender.name` подтвердил(а): «`title`»"');
});

test('строки: replace — «без …» или «с заменой … на …»', () => {
  assert.equal(celText(`input.name.replace('^(ООО|АО)[ ]*', '').replace('[«»"]', '').trim()`),
    '*name* без `^(ООО|АО)[ ]*` без `[«»"]` без пробелов по краям');
  assert.equal(celText(`self.code.replace('[ ]+', '-')`), '`code` с заменой `[ ]+` на «-»');
});

test('рабочие часы', () => {
  assert.equal(celText('addWorkHours(now, 36)'), 'now + 36 рабочих часов');
  assert.equal(celText('workHoursBetween(self.allocatedAt, now) >= 24'), 'рабочих часов с `allocatedAt` по now ≥ 24');
  assert.equal(celText('addWorkHours(self.at, -input.h)'), '`at` + −*h* рабочих часов');
});

test('число рядом с полем @scale — с запятой, как поле', () => {
  const ir = { aggregates: { Lot: { fields: { tons: { type: 'int', scale: 2 }, wagons: { type: 'int' } }, commands: { Ship: { params: { minTons: { type: 'int', scale: 2 } } } } } }, types: {}, labels: {} };
  const ctx = { ir, agg: 'Lot', cmd: 'Ship' };
  assert.equal(celText('self.tons >= 6000', ctx), '`tons` ≥ 60,00');
  assert.equal(celText('input.minTons < 150', ctx), '*minTons* < 1,50');
  assert.equal(celText('self.wagons > 3', ctx), '`wagons` > 3');
  // множитель безразмерен: тонны = вагоны × 100 (хранимое × 10^2) — не «1,00»
  assert.equal(celText('self.wagons * 100', ctx, { type: 'int', scale: 2 } as any), '`wagons` × 100');
  assert.equal(celText('0', ctx, { type: 'int', scale: 2 } as any), '0,00');
});
