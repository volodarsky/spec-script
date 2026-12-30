// Группировка выживших мутаций (K8.1) и большая модель для замеров (K0.3). node --test src/mutate-groups.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bigModel } from '../scripts/big-model.ts';
import { groupLines, groupSurvivors, placeOf } from './mutate-groups.ts';
import type { MutationResult } from './mutate.ts';
import { loadProfile } from './rel.ts';

const m = (id: string, status: MutationResult['status'], description = 'x: >= → >', known = false): MutationResult =>
  ({ id, operator: id.split(':')[0], by: 'check', description, status, ...(known ? { known } : {}) });

test('выжившие мутации: одно условие — один пробел, причина — самая серьёзная, известные отдельно', () => {
  const results = [
    m('cmp:Bill.Pay.@guard.TooSmall:0', 'survived'), m('true:Bill.Pay.@guard.TooSmall', 'survived', 'Bill.Pay: условие всегда выполнено'),
    m('cmp:Bill.Pay.@guard.TooBig:0', 'survived'), m('cmp:Bill.Pay.@guard.Closed:0', 'survived', 'x: == → !=', true),
    m('drop-event:Bill.Pay.@branch.else.Paid', 'killed'), m('cmp:Bill.Pay.@effect.paid:0', 'equivalent'),
    m('logic:Bill.@readGuard:1', 'survived', 'Bill: || → &&'), m('true:Bill.Open.@guard.Empty', 'killed'),
  ];
  const groups = groupSurvivors(results);
  assert.deepEqual(groups.map(g => [g.owner, g.checked, g.survived, g.new]), [['Bill.Pay', 5, 4, 3], ['Bill', 1, 1, 1]]);
  assert.deepEqual(groups[0].gaps.map(g => [g.at, g.reason, g.new]), [['@guard.TooSmall', 'refusal', 2], ['@guard.TooBig', 'boundary', 1], ['@guard.Closed', 'comparison', 0]]);
  const lines = groupLines(groups, results, ids => ids.join(','));
  assert.match(lines[0], /новых пробелов 3, мест 2: отказ не проверен — 1, часть условия не проверена — 1, граница не проверена — 1/);
  assert.match(lines[1], /Bill\.Pay — обнаружено 1 из 5/);
  assert.ok(lines.includes('      повтор: cmp:Bill.Pay.@guard.TooSmall:0,true:Bill.Pay.@guard.TooSmall,cmp:Bill.Pay.@guard.TooBig:0'), 'повтор — только новые');
  assert.ok(!lines.join('\n').includes('Closed'), 'известный пробел текстом не повторяется');
  assert.deepEqual(groupLines(groupSurvivors([results[3]]), [results[3]], String), []);
});

test('место мутации Go — файл и функция, без номера сравнения', () => {
  assert.deepEqual(placeOf('go-cmp:impl/price.go:Total#2'), { owner: 'impl/price.go', at: 'Total' });
  assert.deepEqual(placeOf('true:Breed.CreateBreed.@guard.code.Bad'), { owner: 'Breed.CreateBreed', at: '@guard.code.Bad' });
});

test('профиль: тот же текст — тот же замороженный разбор, правка файла видна сразу', () => {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-profile-')), path = join(dir, 'profile.yaml');
  try {
    writeFileSync(path, 'project: { name: a, module: x/a }\n');
    const first = loadProfile(path);
    assert.equal(loadProfile(path), first);
    assert.throws(() => { (first.project as any).name = 'другое'; }, TypeError);
    writeFileSync(path, 'project: { name: b, module: x/b }\n');
    assert.equal(loadProfile(path).project!.name, 'b');
    writeFileSync(path, 'project: [');
    assert.throws(() => loadProfile(path));
    assert.throws(() => loadProfile(path), 'ошибка разбора не запоминается как удачный профиль');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('большая модель: размеры K0.3, повторяемость и проверка сценариев на малом размере', () => {
  const files = bigModel(), text = Object.values(files).join('\n'), count = (re: RegExp) => text.match(re)!.length;
  assert.deepEqual([count(/^@aggregate /gm), count(/^  (?:Create|Edit|Submit|Approve|Reject|Archive)Doc\d+\(/gm), count(/^  - \{ on: /gm), count(/^  - id: /gm)], [70, 300, 100, 2000]);
  assert.deepEqual(bigModel(), files);
  assert.notDeepEqual(bigModel(70, 2), files);
  const r = spawnSync(process.execPath, [join(import.meta.dirname, '../scripts/big-model.ts'), '--aggregates', '7', '--steps', 'check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^check\t/m);
});
