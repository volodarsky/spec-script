// node --test: explore --mutants по представлениям и чтению по id (M1 плана 1.49): вход найден, черновик проходит на модели и
// обнаруживает мутацию, проект не меняется. База не нужна.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadScenarioSet, scenarioFailures } from './check.ts';
import { reportFor } from './diagnostics.ts';
import { mutantRead, searchReads } from './explore-reads.ts';
import { parseIR } from './lib.ts';
import { modelMutations } from './mutate.ts';

const TOOLS = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const explore = (cwd: string, ...args: string[]) => new Promise<any>(res => {
  const p = spawn(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'explore', '--mutants', '--json', ...args], { cwd }); let out = '';
  p.stdout.setEncoding('utf8').on('data', d => { out += d; }); p.stderr.resume(); p.on('close', () => res(JSON.parse(out)));
});

test('граница времени и параметра, роль, участник, поле связанной записи, два отличия сразу', async () => {
  // мутация → что изменено в найденном входе
  const sets: [string, Record<string, RegExp>][] = [
    ['../lab', { 'cmp:Case.Overdue.@filter:0': /^время: /, 'cmp:Case.ClosedSince.@filter:0': /^since: /, 'logic:Deal.DealYear.@filter:3': /^роль: Clerk вместо System/,
      'cmp:Deal.DealStatsByLevel.@filter:2': /^Pool 1: free — 0/, 'cmp:Deal.DealYear.@filter:3': /^роль: .*; Pool 1: free — 0/ }],
    ['../../examples/vetclinic', { 'then:Visit.@readGuard:0': /^роль: Receptionist вместо Owner/, 'logic:Visit.@readGuard:0': /receptionistIds/, 'logic:Clinic.ClinicsOfStaff.@filter:1': /nurseIds/ }],
  ];
  await Promise.all(sets.map(async ([dir, want]) => {
    const cwd = resolve(TOOLS, dir), ids = Object.keys(want), a = await explore(cwd, '--only', ids.join(',')), found = new Map<string, any>(a.result.findings.map((f: any) => [f.guarantee.id, f]));
    assert.deepEqual(a.result.mutants.map((m: any) => m.status), ids.map(() => 'distinguished'), dir);
    const ir = parseIR(readFileSync(join(cwd, 'out/model.ir.json'), 'utf8'), 'модель'), here = process.cwd();
    for (const [id, input] of Object.entries(want)) {
      const f = found.get(id)!;
      assert.match(f.read.input.join('; '), input, id);
      assert.match(f.draft, /^# черновик explore: мутант отличим: /);
      assert.equal(f.repeat, `npx specscript explore --mutants --only '${id}' --seed 1 --budget 60 --depth 3`);
      assert.ok(f.draft.split('\n')[1] === `# повтор: ${f.repeat}`, f.draft);
      // независимо от поиска: файл черновика загружается, проходит на модели и падает на этой мутации
      process.chdir(cwd);
      try {
        const load = () => { const r = reportFor('check', true), fs = loadScenarioSet(r, ['d.scenarios.yaml'], ir, new Map([['d.scenarios.yaml', f.read.filled]])); assert.equal(r.summary.errors, 0); return fs; };
        const mutant = structuredClone(ir); modelMutations(ir).find(m => m.id === id)!.apply(mutant);
        assert.deepEqual([scenarioFailures(ir, load()).length, scenarioFailures(mutant, load()).length], [0, 1], id);
      } finally { process.chdir(here); }
    }
  }));
});

test('место мутации: представление, правило чтения с именем и номером, команда — нет', () => {
  const ir = { aggregates: { Doc: { views: { Mine: {} }, commands: { Close: {} } } } } as any;
  assert.deepEqual(['cmp:Doc.Mine.@filter:0', 'true:Doc.Mine.@guard.NotYours', 'logic:Doc.@readGuard:1', 'true:Doc.@readGuard.owner', 'true:Doc.@readGuard#1', 'cmp:Doc.Close.@guard.Bad:0'].map(id => mutantRead(ir, id)),
    [{ type: 'Doc', view: 'Mine' }, { type: 'Doc', view: 'Mine' }, { type: 'Doc' }, { type: 'Doc' }, { type: 'Doc' }, undefined]);
});

test('исходный сценарий уже различает, а then этого не проверяет: совет — усилить then, вход прежний', () => {
  const here = process.cwd(); process.chdir(resolve(TOOLS, '../lab'));
  try {
    const ir = parseIR(readFileSync('out/model.ir.json', 'utf8'), 'модель'), files = loadScenarioSet(reportFor('check', true), [], ir), id = 'logic:Probe.S01Stats.@filter:0', m = modelMutations(ir).find(x => x.id === id)!;
    const file = files.find(f => f.scenarios.some(s => s.id === 'probe/s01'))!, i = file.scenarios.findIndex(s => s.id === 'probe/s01'), sc = file.scenarios[i] as any, raw = file.rawScenarios![i] as any;
    sc.query.args.minN = 2; raw.query.S01Stats = { ...raw.query.S01Stats, minN: 2 }; sc.then = { rows: [{}, {}] };
    const mutant = structuredClone(ir); m.apply(mutant);
    const r = searchReads(ir, mutant, { type: 'Probe', view: 'S01Stats' }, files, id, [m.expr!], 40, 1);
    assert.deepEqual([r.finding?.weakThen, r.finding?.input, r.finding?.scenario], [true, [], 'probe/s01'], JSON.stringify(r));
  } finally { process.chdir(here); }
});
