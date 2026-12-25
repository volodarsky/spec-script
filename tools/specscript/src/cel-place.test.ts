// Место ошибки CEL: фрагмент внутри строки, а у @rule и @let — их определение, одно сообщение на виновника.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VET = fileURLToPath(new URL('../../../examples/vetclinic/', import.meta.url)), IR = fileURLToPath(new URL('./tsp-to-ir.ts', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'specscript-place-'));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
// что подчёркнуто: текст с места ошибки той же длины, что ожидается
async function errors(from: string, to: string) {
  const dir = join(root, String(n++));
  cpSync(VET, dir, { recursive: true, filter: p => !/node_modules|\/(go|out|web)(\/|$)/.test(p.slice(VET.length - 1)) });
  cpSync(join(VET, 'go/impl'), join(dir, 'go/impl'), { recursive: true });
  symlinkSync(join(VET, 'node_modules'), join(dir, 'node_modules'));
  const path = join(dir, 'tsp/invoice.tsp'), text = readFileSync(path, 'utf8');
  assert.equal(text.split(from).length, 2, from);
  writeFileSync(path, text.replace(from, () => to));
  const out = await new Promise<string>(ok => { const p = spawn(process.execPath, [IR, '--json'], { cwd: dir }); let s = ''; p.stdout.setEncoding('utf8').on('data', d => s += d); p.on('close', () => ok(s)); });
  const lines = readFileSync(path, 'utf8').split('\n');
  return JSON.parse(out).diagnostics.map((d: any) => ({ message: d.message, at: lines[d.location.line - 1].slice(d.location.column - 1) }));
}
const LIMIT = '"self.paid + input.amount <= self.total + 10000"';
const cases: [string, string, string, string, RegExp][] = [
  ['поле в @guard', '@guard("withinChange", Overpayment)', '@guard("withinChange && self.totl > 0", Overpayment)', 'self.totl > 0', /нет поля «totl»/],
  ['значение перечисления', `@guard("input.method != 'Insurance'"`, `@guard("input.method != 'Insurence'"`, `input.method != 'Insurence'`, /не значение PaymentMethod/],
  ['@rule — на определении', LIMIT, LIMIT.replace('self.paid', 'self.payd'), 'self.payd +', /@rule «withinChange» — у Invoice нет поля «payd»/],
  ['@rule — синтаксис', LIMIT, '"self.paid + + <= 1"', '"self.paid + +', /@rule «withinChange» — ошибка в выражении/],
  ['@let — на определении', 'coversRest ? self.remaining : input.amount', 'coversRest ? self.remainin : input.amount', 'self.remainin :', /Invoice\.Pay: @let «accepted» — у Invoice нет поля «remainin»/],
  ['общий @effect команды с ветками', '@effect("paid", "self.paid + accepted")', '@effect("paid", "self.paidd + accepted")', 'self.paidd +', /нет поля «paidd»/],
  ['тип значения', '@effect("paid", "self.paid + accepted")', '@effect("paid", "self.status")', '"self.status")', /ожидался int64/],
];
test('ошибка CEL: одно сообщение на точном месте', async () => {
  const found = await Promise.all(cases.map(c => errors(c[1], c[2])));
  for (const [i, [name, , , at, message]] of cases.entries()) {
    assert.equal(found[i].length, 1, `${name}: ${JSON.stringify(found[i])}`);
    assert.match(found[i][0].message, message, name);
    assert.ok(found[i][0].at.startsWith(at), `${name}: ${found[i][0].at}`);
  }
});
