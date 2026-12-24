import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMinutes, atTime, momentOf, dateOf, endOfDay, DEFAULT_AT } from './lib.ts';

// Те же значения проверяет runtime/specrt/moment_test.go: симулятор и Go считают моменты одинаково.
test('момент: строка домена (UTC, до секунды), дата и конец дня в поясе', () => {
  assert.equal(momentOf('2026-11-03T10:00:00.700+03:00'), '2026-11-03T07:00:00Z');
  assert.equal(momentOf('2026-11-03'), '2026-11-03');                 // дата — не момент: как есть
  assert.equal(momentOf('2026-11-03T10:00:00'), '2026-11-03T10:00:00'); // без пояса — не момент
  assert.equal(dateOf('2026-11-03T21:30:00Z', 'Europe/Moscow'), '2026-11-04');
  assert.equal(endOfDay('2026-11-23', 'Europe/Moscow'), '2026-11-23T20:59:59Z');
  assert.equal(endOfDay('2026-11-23', 'UTC'), '2026-11-23T23:59:59Z');
  assert.equal(DEFAULT_AT, '2026-01-01T06:00:00Z');
});

test('время дня в поясе и сутки с переводом часов — та же таблица, что в runtime/specrt/moment_test.go; сложение с минутами', () => {
  for (const [d, t, zone, want] of [
    ['2026-11-23', '07:00', 'Europe/Moscow', '2026-11-23T04:00:00Z'], ['2026-11-23', '00:00', 'Europe/Moscow', '2026-11-22T21:00:00Z'],
    ['2026-03-08', '02:30', 'America/New_York', '2026-03-08T07:30:00Z'], ['2026-11-01', '01:30', 'America/New_York', '2026-11-01T05:30:00Z'],
    ['2026-10-25', '02:30', 'Europe/Berlin', '2026-10-25T00:30:00Z'], ['2018-11-04', '00:00', 'America/Sao_Paulo', '2018-11-04T03:00:00Z'],
    ['2026-03-08', '23:50', 'America/New_York', '2026-03-09T03:50:00Z']]) assert.equal(atTime(d, t, zone), want, `${d} ${t} ${zone}`);
  assert.equal(addMinutes('2026-12-31T23:55:00Z', 10n), '2027-01-01T00:05:00Z');
  assert.equal(addMinutes('2026-01-01T00:00:00Z', -1n), '2025-12-31T23:59:00Z');
  for (const n of [1n << 62n, 1n << 40n, -(1n << 40n)]) assert.throws(() => addMinutes('2026-01-01T00:00:00Z', n), /вне 0001–9999/);
});
