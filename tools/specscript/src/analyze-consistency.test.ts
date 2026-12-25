// node --test: противоречия модели (analyze, M3 плана 1.49) — пары моделей, которые отличаются одним условием, и сверка перебором.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { againstInvariants } from './analyze-model.ts';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..'), dirs: string[] = [];
after(() => dirs.forEach(d => rmSync(d, { recursive: true, force: true })));

type Opt = { guard?: string; when?: string; invariant?: string; read?: string; closeFrom?: string };
async function analyze(o: Opt = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-consistency-'));
  dirs.push(dir);
  for (const d of ['tsp', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\n');
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Owner, Clerk, Audit }
enum St { Open, Part, Paid, Lost }
@error model Bad {}
@error model No {}
@event model Closed { billId: string; }
@event model Paused { billId: string; }
@aggregate @initial(St.Open) @terminal(St.Paid, St.Lost) @terminalError(No)
@invariant("open-unpaid", "${o.invariant ?? "self.status != 'Open' || self.paid == 0"}")
@invariant("not-over", "self.paid <= self.total")
@invariant("lost-why", "self.status != 'Lost' || self.total > 0")
${o.read ?? ''}
@sample(#{ id: "b-1", total: 10, paid: 0, ownerId: "u-1" })
model Bill { id: string; @status status: St; total: int64; paid: int64; ownerId: string; }
@commands(Bill) interface C {
  @by(Actor.Clerk) @from(St.Open, St.Part)
  @branch(#{ when: "input.sum == self.total", to: St.Paid, emits: #["Closed"], set: #{ paid: "self.total" } })
  @branch(#{ to: St.Part, emits: #[] })
  Pay(sum: int64): void;
  @by(Actor.Owner) @from(${o.closeFrom ?? 'St.Open'})
  @guard("${o.guard ?? 'self.total > 0'}", Bad)
  @branch(#{ when: "${o.when ?? 'self.total > 5'}", to: St.Lost, emits: #["Paused"] })
  @branch(#{ to: St.Lost, emits: #["Closed"] })
  Drop(): void;
}
`);
  const out = await new Promise<string>(res => { const p = spawn(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'analyze', '--json'], { cwd: dir }); let s = ''; p.stdout.setEncoding('utf8').on('data', x => { s += x; }); p.on('close', () => res(s)); });
  const d = JSON.parse(out);
  assert.ok(d.ok, out);
  return d.diagnostics.map((x: any) => ({ code: x.code.replace('analysis.', ''), ...x.evidence, message: x.message, line: x.location?.line }));
}

test('условие против гарантии записи: статусы, участники противоречия, место; исправленная модель — без замечаний', async () => {
  const [clean, bad, partly, branch, needs] = await Promise.all([analyze(), analyze({ guard: 'self.paid > 0' }), analyze({ guard: 'self.paid > 0 && self.total > 0', closeFrom: 'St.Open, St.Part' }),
    analyze({ when: 'self.paid > 3' }), analyze({ guard: 'self.paid > 0', invariant: "self.status != 'Paid' || self.paid == self.total" })]);
  assert.deepEqual(clean, []);
  const [x] = bad.filter((f: any) => f.code === 'invariants');
  assert.deepEqual([x.states, x.guards, x.invariants], [['Open'], ['self.paid > 0'], ['open-unpaid']], 'лишние гарантии (not-over) не названы');
  assert.match(x.message, /^Bill\.Drop: не выполнится никогда из Open/);
  assert.ok(x.line > 20);
  // из Part — можно: названо только Open
  assert.deepEqual(partly.filter((f: any) => f.code === 'invariants').map((f: any) => f.states), [['Open']]);
  // ветка: и событие, которое публикует только она
  assert.deepEqual(branch.map((f: any) => [f.code, f.states ?? f.event]), [['invariants', ['Open']]]);
  assert.match(branch[0].message, /ветка 1 \(self\.paid > 3\): не выбирается никогда/);
  assert.deepEqual(needs, [], 'убрали одну причину — противоречия нет');
});

test('событие только из невозможной ветки', async () => {
  const got = await analyze({ when: 'self.total < 0' });
  assert.deepEqual(got.map((f: any) => f.code), ['branch', 'unpublished']);
  assert.deepEqual([got[1].event, got[1].branches], ['Paused', ['Bill.Drop#0']]);
});

test('роль меняет то, чего не может прочитать: одно замечание на роль; условие на участника в команде или чтение роли — без него', async () => {
  const own = `@readGuard("actor.role != 'Owner' || self.ownerId == actor.id")`;
  const [byRole, open, closed, other] = await Promise.all([analyze({ read: '@readBy(Actor.Clerk, Actor.Audit)' }), analyze({ read: own }), analyze({ read: own, guard: 'self.ownerId == actor.id' }), analyze({ read: `@readGuard("actor.role != 'Audit' || self.ownerId == actor.id")` })]);
  assert.deepEqual(byRole.map((f: any) => [f.code, f.role, f.by, f.commands]), [['action-without-read', 'Owner', 'role', ['Bill.Drop']]]);
  assert.deepEqual(open.map((f: any) => [f.code, f.role, f.by, f.commands]), [['action-without-read', 'Owner', 'condition', ['Bill.Drop']]]);
  assert.deepEqual([closed, other], [[], []]);
});

test('сверка с полным перебором: противоречие найдено тогда и только тогда, когда подходящей записи нет', () => {
  let s = 11; const rnd = (n: number) => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) % n, ops = ['<', '<=', '==', '!=', '>=', '>'];
  const atom = () => { const k = rnd(3); return k === 0 ? `self.status == '${['A', 'B'][rnd(2)]}'` : k === 1 ? `self.n ${ops[rnd(6)]} ${rnd(4)}` : 'self.flag'; };
  const expr = (d: number): string => { const k = d ? rnd(4) : 3; return k === 0 ? `!(${expr(d - 1)})` : k === 1 ? `(${expr(d - 1)} && ${expr(d - 1)})` : k === 2 ? `(${expr(d - 1)} || ${expr(d - 1)})` : atom(); };
  let found = 0;
  for (let i = 0; i < 400; i++) {
    const inv = [expr(2), expr(1)], guards = [expr(2), expr(1)];
    const agg = { stateField: 'status', fields: { status: { type: 'enum', values: ['A', 'B'] }, n: { type: 'int' }, flag: { type: 'boolean' } }, invariants: inv.map((e, k) => ({ id: `i${k}`, expr: e })), relations: {}, hasMany: {} } as any;
    const cmd = { params: {}, from: ['A', 'B'], forbidden: {}, guards: guards.map(e => ({ expr: e, error: 'Bad' })), branches: [{ emits: [], creates: [] }], actors: [] } as any;
    const js = (e: string) => new Function('self', `return ${e}`) as (r: any) => boolean, worlds = ['A', 'B'].flatMap(status => [-1, 0, 1, 2, 3, 4].flatMap(n => [true, false].map(flag => ({ status, n, flag }))));
    for (const state of ['A', 'B']) {
      const x = againstInvariants(agg, cmd, state), own = worlds.filter(w => w.status === state), sat = (es: string[]) => own.some(w => es.every(e => js(e)(w)));
      const expected = !sat([...inv, ...guards]) && sat(guards);
      // гарантии, которые спорят между собой, — статус без записей: вывод не о команде
      if (x) { found++; assert.ok(!sat([...x.guards, ...x.invariants.map(id => inv[+id.slice(1)])]), `${state}: ${JSON.stringify({ inv, guards, x })}`); }
      else if (expected && sat(inv)) assert.fail(`пропущено: ${state} ${JSON.stringify({ inv, guards })}`);
    }
  }
  assert.ok(found > 20, `найдено ${found}`);
});
