// Трассы хранят до конца команды (parity, explore --go): трасса не должна держать симулятор с разобранной моделью (#9).
// Удерживаемое — в мегабайтах на трассу; с симулятором было 1,2 МБ на ветклинике, без него — сотые доли.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadScenarioSet, stepDetail, traceCommand } from './check.ts';
import { reportFor } from './diagnostics.ts';
import { loadIR, resolveScenarioIds, type CommandScenario } from './lib.ts';

test('трасса команды не держит симулятор: память на 60 трасс', () => {
  setFlagsFromString('--expose_gc');
  const gc = runInNewContext('gc') as () => void, heap = () => { gc(); gc(); return process.memoryUsage().heapUsed / 2 ** 20; };
  const was = process.cwd();
  process.chdir(fileURLToPath(new URL('../../../examples/vetclinic', import.meta.url)));
  try {
    const ir = loadIR('out/model.ir.json'), files = loadScenarioSet(reportFor('check', true), [], ir);
    for (const f of files) resolveScenarioIds(ir, f);
    const list = files.flatMap(f => f.scenarios).filter(s => s.when) as CommandScenario[];
    const run = (sc: CommandScenario) => traceCommand(ir, sc, [sc.when.args]);
    list.slice(0, 20).forEach(run);   // прогрев: код и кэши
    const before = heap(), kept = list.slice(20, 80).map(run), each = (heap() - before) / kept.length;
    assert.equal(kept.length, 60);
    assert.ok(each < 0.4, `на трассу — ${each.toFixed(2)} МБ`);
    assert.ok(Object.keys(stepDetail.get(kept[0].steps[0])!.before()).length > 0, 'записи до шага доступны');
  } finally { process.chdir(was); }
});
