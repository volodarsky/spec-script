// Раскладка статусных автоматов: стрелки не пересекаются, если такой рисунок находится, и вывод воспроизводим.
// node --test src/machine.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { loadIR } from './lib.ts';
import { crossings, machine } from './reading/machine.ts';
import { scenarioPaths } from './reading/paths.ts';
import { statusGraph } from './reading/status.ts';

const ROOT = join(import.meta.dirname, '../../..');
// ломаные стрелок без петель: петля нарисована дугами (Q)
const polylines = (svg: string) => [...svg.matchAll(/class="fsm-path" d="(M[^"Q]*)"/g)]
  .map(m => [...m[1].matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)].map(p => ({ x: +p[1], y: +p[2] })));

test('crossings: крест — одно пересечение; общий узел и параллельные линии — ни одного', () => {
  const line = (...p: number[]) => [{ x: p[0], y: p[1] }, { x: p[2], y: p[3] }];
  assert.equal(crossings([line(0, 0, 10, 10), line(0, 10, 10, 0)]), 1);
  assert.equal(crossings([line(0, 0, 10, 10), line(0, 0, 10, 0)]), 0);
  assert.equal(crossings([line(0, 0, 10, 0), line(0, 5, 10, 5)]), 0);
});

// два статуса, один ниже другого, ведут в одни и те же три статуса под ними: сверху вниз без пересечения это не нарисовать
const least: Record<string, number> = { LabOrder: 1 };
for (const project of ['examples/vetclinic', 'tools/lab'])
  test(`${project}: на схемах автоматов нет лишних пересечений, все переходы на месте, повтор даёт те же байты`, () => {
    const ir = loadIR(join(ROOT, project, 'out/model.ir.json'));
    for (const agg of Object.keys(ir.aggregates)) {
      const g = statusGraph(ir, agg), draw = () => machine(g, 'm', s => s, (_, c) => c, () => true), svg = draw();
      assert.equal(svg, draw(), agg);
      assert.equal(crossings(polylines(svg)), least[agg] ?? 0, agg);
      const arrows = new Set([...g.creation.map(c => `@>${c.to}`), ...g.edges.map(e => `${e.from}>${e.to}`)]);
      assert.equal(svg.match(/class="fsm-path"/g)?.length ?? 0, arrows.size, agg);
      const targets = [...svg.matchAll(/data-branches="([^"]+)"/g)].flatMap(m => m[1].split(' '));
      assert.equal(new Set(targets).size, g.creation.length + g.edges.length, agg);
    }
  });

test('scenarioPaths: шаги своего агрегата, вложенный переход, отказ со статусом; чужие шаги и одиночные сценарии не входят', () => {
  const files = [{ scenarios: [], flows: [{ id: 'f', title: 'Поток' }, { id: 'other', title: 'Без нас' }] }] as any;
  const acts = [
    { scenario: 'f', step: 1, command: 'Visit.Finish' },                                  // создаёт счёт вложенно
    { scenario: 'f', step: 2, command: 'Invoice.Pay', target: 'i', from: 'Issued', error: 'Overpayment' },
    { scenario: 'f', step: 3, command: 'Pet.Rename', target: 'p', from: 'Active' },
    { scenario: 'f', step: 4, read: 'Invoice' },
    { scenario: 'single', command: 'Invoice.Pay', from: 'Issued' },
    { scenario: 'other', step: 1, command: 'Pet.Rename' }];
  assert.deepEqual(scenarioPaths('Invoice', acts, files, new Map([['f|1', ['c0']]])), [{ scenario: 'f', title: 'Поток', steps: [
    { step: 1, command: 'Visit.Finish', targets: ['c0'] },
    { step: 2, command: 'Invoice.Pay', from: 'Issued', error: 'Overpayment', targets: [] }] }]);
});
