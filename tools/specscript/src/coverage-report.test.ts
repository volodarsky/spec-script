// specscript coverage (этап C): виды примеров порознь, причина пробела, ближайший сценарий; JSON — по схеме.
// node --test src/coverage-report.test.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Ajv } from 'ajv';
import { parse, stringify } from 'yaml';

const TOOLS = join(import.meta.dirname, '..');
const validate = new Ajv().compile(JSON.parse(readFileSync(join(TOOLS, 'docs/cli-report-v1.schema.json'), 'utf8')));
const dirs: string[] = [];
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
const cli = (dir: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), ...args], { cwd: dir, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
};
const json = (dir: string, ...args: string[]): any => {
  const doc: any = JSON.parse(cli(dir, ...args, '--json').out);
  assert.ok(validate(doc), JSON.stringify(validate.errors));
  return doc;
};
const MODEL = `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Clerk, System }
enum S { New, Open, Lost, Done }
@error model Bad {}
@error model Late {}
@aggregate @initial(S.New) @terminal(S.Done)
@sample(#{ id: "n-1", size: 1 })
model Note { id: string; size: int32; @status status: S; }
@commands(Note) interface Notes {
  @by(Actor.Clerk) @from(S.New, S.Open, S.Lost) @forbidden(S.Done, Late)
  @guard("input.n > 0", Bad)
  @branch(#{ when: "input.n > 5", to: S.Done })
  @branch(#{ when: "input.n > 9", to: S.Lost })
  @branch(#{ to: S.Open })
  Move(n: int32): void;
}
`;
const sc = (id: string, status: string, n: number, then: string) => ` - { id: ${id}, section: s, title: ${id}, given: { Note: { id: n-1, status: ${status}, size: 1 } }, when: { Move: { n: ${n} }, by: Clerk }, then: ${then} }\n`;
const OK = sc('new-open', 'New', 1, '{ Note: { status: Open } }') + sc('new-done', 'New', 7, '{ Note: { status: Done } }');
function project(scenarios: string) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-coverage-'));
  dirs.push(dir);
  for (const d of ['tsp', 'spec', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: memory }\n');
  writeFileSync(join(dir, 'tsp/main.tsp'), MODEL);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), `title: t\nsections: { s: { title: Раздел } }\nscenarios:\n${scenarios}`);
  return dir;
}

test('варианты порознь: пример из одного статуса не засчитывает другой; невозможное и недостижимое — с причиной', () => {
  const doc = json(project(OK), 'coverage', '--aggregate', 'Note');
  assert.equal(doc.ok, true, JSON.stringify(doc.diagnostics));
  const [a] = doc.result.aggregates;
  // Open → Open — сохранение статуса, остальное — переходы; у Done — запрет
  assert.deepEqual([a.cells, a.transitions, a.keep, a.checks], [{ covered: 1, total: 4 }, { covered: 2, total: 7 }, { covered: 0, total: 2 }, { total: 1, passed: 1, refused: 0 }], JSON.stringify(a));
  const at = (kind: string, from?: string, branch?: number) => a.missing.find((m: any) => m.kind === kind && m.from === from && m.branch === branch);
  assert.equal(at('cell', 'Done').error, 'Late');
  assert.deepEqual([at('transition', 'Open', 0).reason, at('transition', 'Open', 0).near], ['none', { scenario: 'new-done', why: 'та же ветка из статуса New' }]);
  assert.equal(at('transition', 'Open', 0).address, 'Note.Move.@branch.Done');
  // вторую ветку всегда перекрывает первая; Lost достижим только через неё
  assert.equal(at('transition', 'New', 1).reason, 'impossible');
  assert.equal(at('transition', 'Lost', 0).reason, 'unreachable');
  // успешные сценарии не доказывают отказа проверки
  assert.deepEqual([at('refused').address, at('refused').near.scenario], ['Note.Move.@guard.Bad', 'new-done']);
});

test('текст, пример закрывает пробел, непрошедшие сценарии и неверный агрегат — ошибка', () => {
  const dir = project(OK + sc('bad', 'New', 0, '{ error: Bad }') + sc('open-done', 'Open', 8, '{ Note: { status: Done } }'));
  const text = cli(dir, 'coverage');
  assert.equal(text.status, 0, text.out);
  assert.match(text.out, /Note: ячейки 2\/4 · переходы 3\/7 · создание 0\/0|Note: ячейки 2\/4 · переходы 3\/7 · статус сохраняется 0\/2 · проверки: проход 1\/1, отказ 1\/1/);
  assert.match(text.out, /New → Lost: Note\.Move\.@branch\.Lost \(input\.n > 9\) — ветка невозможна/);
  assert.equal(json(dir, 'coverage', '--aggregate', 'Nope').diagnostics[0].code, 'cli.option');
  const failing = json(project(sc('wrong', 'New', 1, '{ Note: { status: Done } }')), 'coverage');
  assert.deepEqual([failing.ok, failing.result, /wrong/.test(failing.diagnostics[0].message)], [false, undefined, true]);
});

test('--find: вход подобран поиском; черновик с ожиданием человека закрывает пробел; черновики — отдельно от сценариев', () => {
  const dir = project(OK), drafts = join(dir, 'drafts.yaml');
  const doc = json(dir, 'coverage', '--find', '--drafts', 'drafts.yaml'), missing = doc.result.aggregates[0].missing;
  const open = missing.find((m: any) => m.kind === 'transition' && m.from === 'Open' && m.branch === 0);
  assert.equal(open.found.outcome.at(-1), 'выполнена', JSON.stringify(open));
  const refused = missing.find((m: any) => m.kind === 'refused');
  assert.deepEqual([refused.found.outcome, refused.found.sequence[0].args], [['отказ Bad'], { n: 0 }], JSON.stringify(refused));
  // невозможное и недостижимое не ищется
  assert.ok(missing.filter((m: any) => ['impossible', 'unreachable'].includes(m.reason)).every((m: any) => !m.found));
  const yaml = readFileSync(drafts, 'utf8');
  assert.match(yaml, /^# черновик coverage: /);
  assert.ok(!/мутант|mutant/.test(yaml), yaml);
  // человек решил: на нуле — отказ
  const own = parse(yaml).find((x: any) => 'when' in x && x.when.Move.n === 0);
  writeFileSync(join(dir, 'spec/more.scenarios.yaml'), stringify({ title: 'ещё', sections: { s: { title: 'Раздел' } }, scenarios: [{ ...own, id: 'zero', title: 'Ноль', then: { error: 'Bad' } }] }));
  assert.equal(json(dir, 'coverage').result.aggregates[0].checks.refused, 1);
  // существующий файл не перезаписывается, набор сценариев черновиками не засоряется
  for (const f of ['drafts.yaml', 'spec/x.scenarios.yaml']) assert.equal(json(dir, 'coverage', '--find', '--drafts', f).diagnostics[0].code, 'cli.option', f);
  assert.equal(readFileSync(drafts, 'utf8'), yaml);
});

test('контрольная база: ветклиника 44/66 (до шести сценариев этапа C — 41), lab 38/48; ячейки — как у check --strict', () => {
  for (const [p, base] of [['examples/vetclinic', [44, 66]], ['tools/lab', [38, 48]]] as const) {
    const t = json(join(TOOLS, '../..', p), 'coverage').result;
    assert.equal(t.total.cells.covered, t.total.cells.total, p);
    // база плана считала вместе переходы, создание и явные самопереходы, включая встроенные команды
    const self = p === 'tools/lab' ? [1, 1] : [4, 4], std = p === 'tools/lab' ? [3, 13] : [2, 24];
    assert.deepEqual([t.total.transitions.covered + t.total.creation.covered + self[0] + std[0], t.total.transitions.total + t.total.creation.total + self[1] + std[1]], base, p);
  }
});

test('migrate addresses и decorators: JSON — по схеме отчёта', () => {
  const dir = project(OK);
  for (const m of ['addresses', 'decorators']) assert.equal(json(dir, 'migrate', m).ok, true, m);
  writeFileSync(join(dir, 'mutations.yaml'), 'known:\n  - true:Note.Move.@guard#0\n');
  assert.equal(json(dir, 'migrate', 'addresses').result.changes[0].after, 'true:Note.Move.@guard.Bad');
});
