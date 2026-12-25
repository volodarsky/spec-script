// node --test: проверенные черновики мутаций команд и набор из них (explore --mutants, M1 плана 1.49).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { written } from './explore-confirm.ts';

const TOOLS = resolve(import.meta.dirname, '..');

test('значение с @scale — всегда с дробной частью: целое 1 загрузчик прочёл бы как 0,01', () => {
  assert.deepEqual([written({ scale: 2 }, 100), written({ scale: 2 }, 99), written({ scale: 2 }, -5), written({}, 100), written({ scale: 2 }, 'x')], ['1,00', '0,99', '-0,05', 100, 'x']);
});

test('lab: дробный параметр у границы и id, который задаёт код, — черновики подтверждены', async () => {
  const ids = ['cmp:CaseType.CreateCaseType.@guard.DictionaryPeriodInvalid:0', 'cmp:Lot.CreateLot.@guard.norm.TooLight:0'];
  const out = await new Promise<string>(res => { const p = spawn(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'explore', '--mutants', '--only', ids.join(','), '--json'], { cwd: resolve(TOOLS, '../lab') }); let s = ''; p.stdout.on('data', x => { s += x; }); p.on('close', () => res(s)); });
  const r = JSON.parse(out).result;
  assert.deepEqual(r.findings.map((f: any) => [f.guarantee.id, f.verified, f.problem]), ids.map(id => [id, true, undefined]));
  assert.deepEqual(r.set.flatMap((x: any) => x.kills).sort(), ids);
});
