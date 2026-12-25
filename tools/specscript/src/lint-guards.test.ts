// node --test: lint.redundant-guard и повтор условия в другой записи (B4).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openViewRoles } from './role-conditions.ts';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..'), dirs: string[] = [];
after(() => dirs.forEach(d => rmSync(d, { recursive: true, force: true })));

function lint(guards: string, more = '', types = '') {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-lint-'));
  dirs.push(dir);
  for (const d of ['tsp', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), 'project: { name: t, module: specdev/t, model: tsp/main.tsp }\n');
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Clerk }
enum St { Open, Done }
@error model Bad {}
@error model Late {}
${types}@aggregate @initial(St.Open) @terminal(St.Done) @label("Счёт")
@rule("positive", "input.sum > 0")
model Bill { id: string; @status status: St; total: int64; note: string; }
@commands(Bill) interface C {
  @by(Actor.Clerk) @from(St.Open) @label("Оплата")
${guards}
  @branch(#{ to: St.Done, emits: #[] })
  Pay(sum: int64, code: string): void;
${more}
}
@aggregate @initial(St.Open) @terminal(St.Done) @label("Акт")
model Act { id: string; @status status: St; total: int64; }
@commands(Act) interface D { @by(Actor.Clerk) @from(St.Open) @to(St.Done) @label("Закрыть") Close(): void; }
`);
  const r = spawnSync(process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'lint', '--json'], { cwd: dir, encoding: 'utf8' }), d = JSON.parse(r.stdout);
  assert.ok(d.ok, r.stdout);
  return (code: string) => d.diagnostics.filter((x: any) => x.code === code);
}

test('проверка, которую гарантируют предыдущие, найдена с местом; порядок важен', () => {
  const [one, ...rest] = lint('  @guard("input.sum > 10", Bad)\n  @guard("input.sum > 5", Late)')('lint.redundant-guard');
  assert.equal(rest.length, 0);
  assert.match(one.message, /«input\.sum > 5» \(Late\)/);
  assert.deepEqual([one.command, one.location.file, one.location.line], ['Bill.Pay', 'tsp/main.tsp', 14]);
  // слабая раньше сильной — обе нужны; правило по имени — в сообщении имя
  assert.deepEqual(lint('  @guard("input.sum > 5", Late)\n  @guard("input.sum > 10", Bad)')('lint.redundant-guard'), []);
  assert.match(lint('  @guard("input.sum > 10", Bad)\n  @guard("positive", Late)')('lint.redundant-guard')[0].message, /«positive»/);
});

test('воздержание: разные поля, неизвестное условие, противоречивые проверки', () => {
  for (const g of [
    '  @guard("input.sum > 10", Bad)\n  @guard("self.total > 5", Late)',
    '  @guard("input.code.matches(\'^a\')", Bad)\n  @guard("input.code.matches(\'^[ab]\')", Late)',   // верно, но не доказать
    '  @guard("input.sum > 10", Bad)\n  @guard("input.sum < 5", Late)\n  @guard("input.sum == 7", Late)',   // об этом говорит analyze
    '  @guard("input.sum > 10 || input.code.matches(\'^a\')", Bad)\n  @guard("input.sum > 5", Late)',
  ]) assert.deepEqual(lint(g)('lint.redundant-guard'), [], g);
});

test('повтор условия: другая запись — повтор, параметр другого вида с тем же именем — нет', () => {
  const other = (params: string, expr: string) => `  @by(Actor.Clerk) @from(St.Open) @label("Иначе")\n  @guard("${expr}", Bad)\n  @branch(#{ to: St.Done, emits: #[] })\n  Other(${params}): void;`;
  const g = '  @guard("self.total > 3 && input.sum == input.sum", Bad)';
  assert.equal(lint(g, other('sum: int64', '(self.total>3) && input.sum==input.sum'))('lint.repeated-condition').length, 1);
  assert.equal(lint(g, other('sum: string', 'self.total > 3 && input.sum == input.sum'))('lint.repeated-condition').length, 0);
});

// R4 плана 1.49: сравнивается то, что условие действительно читает, а не вид параметра «enum»
test('повтор условия: перечисления, структуры, единицы, связи и @let — по самому типу, а не по общей категории', () => {
  const types = `enum Currency { Default, USD }\nenum Method { Default, Card }\nmodel One { code: Currency; n: int64; }\nmodel Two { code: Method; n: int64; }\nmodel Three { code: Currency; other: string; }
@unit("kopeck") scalar Money extends int64;\n@unit("kg") scalar Mass extends int64;\n`;
  const pair = (expr: string, a: string, b: string, let_ = ['', '']) => {
    const op = (n: string, p: string, l: string) => `  @by(Actor.Clerk) @from(St.Open) @label("${n}") ${l}\n  @guard("${expr}", Bad)\n  @branch(#{ to: St.Done, emits: #[] })\n  ${n}(${p}): void;`;
    return lint('', `${op('A', a, let_[0])}\n${op('B', b, let_[1])}`, types)('lint.repeated-condition');
  };
  const cases: [string, string, string, number][] = [
    ["input.code != 'Default'", 'code: Currency', 'code: Method', 0],
    ["input.code != 'Default'", 'code: Currency', 'code: Currency', 1],
    ["input.code != 'Default'", 'code: Currency, extra: string', 'code: Currency, extra: int64', 1],        // не читается — не мешает
    ["input.s.code != 'Default'", 's: One', 's: Two', 0],
    ["input.s.code != 'Default'", 's: One', 's: Three', 1],                                                    // структуры разные, прочитанное — одно
    ["input.xs.exists(x, x == 'Default')", 'xs: Currency[]', 'xs: Method[]', 0],
    ["input.xs.exists(x, x == 'Default')", 'xs: Currency[]', 'xs: Currency[]', 1],
    ['input.sum > 3', 'sum: Money', 'sum: Mass', 0],
    ['input.sum > 3', 'sum: Money', 'sum: Money', 1],
    ["self.note != 'input.code' && self.total > 1", 'code: Currency', 'code: Method', 1],                      // слова в литерале — не чтение
    ['has(input.code)', 'code?: Currency', 'code?: Method', 0],
    ['other.total > 1', '@ref(Bill, "other") a: string', '@ref(Act, "other") a: string', 0],
    ['other.total > 1', '@ref(Bill, "other") a: string', '@ref(Bill, "other") a: string', 1],
  ];
  for (const [expr, a, b, n] of cases) {
    const found = pair(expr, a, b);
    assert.equal(found.length, n, `${expr}: ${a} / ${b}`);
    if (n) assert.deepEqual([found[0].command, found[0].id ?? found[0].message.slice(0, 7)], ['Bill.B', found[0].id ?? 'Bill.B:']);
  }
  const lets = ['@let("rest", "self.total - 1", "остаток")', '@let("rest", "self.total - 2", "остаток")'];
  assert.equal(pair('rest > 3', '', '', lets).length, 0, 'одно имя, разные формулы');
  assert.equal(pair('rest > 3', '', '', [lets[0], lets[0]]).length, 1);
});

test('lint.open-view: по id закрыто условием на участника, а представление отбирает без него — для каждой роли отдельно', () => {
  const own = "actor.role != 'Owner' || self.ownerId == actor.id";
  const roles = (guards: string[], filter: string, viewGuards: string[] = [], actors = ['Owner', 'Clerk', 'System'], by = ['Owner', 'Clerk']) =>
    openViewRoles({ actors: by, guards }, { actors, filter, guards: viewGuards.map(expr => ({ expr })) });
  assert.deepEqual(roles([own], 'self.petId == input.petId'), ['Owner']);
  assert.deepEqual(roles([own], 'self.petId == input.petId', [], ['Clerk', 'System']), [], 'эту роль условие не ограничивает');
  assert.deepEqual(roles([own], `self.petId == input.petId && (${own})`), []);
  assert.deepEqual(roles([own], 'self.petId == input.petId', ["actor.role != 'Owner' || pet.ownerId == actor.id"]), []);
  // условие про участника есть, но не для этой роли
  assert.deepEqual(roles([own], "self.petId == input.petId && (actor.role != 'Clerk' || actor.id in clinic.ids)"), ['Owner']);
  const both = "actor.role == 'Owner' ? self.ownerId == actor.id : actor.id in clinic.ids";
  assert.deepEqual(roles([both], 'self.petId == input.petId'), ['Owner', 'Clerk']);
  assert.deepEqual(roles([both], 'self.petId == input.petId', [own]), ['Clerk']);
  assert.deepEqual(roles(["actor.role in ['Clerk'] || self.ownerId == actor.id"], ''), ['Owner']);
  assert.deepEqual(roles(["!(actor.role == 'Owner') || self.ownerId == actor.id"], 'true'), ['Owner']);
  assert.deepEqual(roles(["self.status == 'Open'"], ''), [], 'условие не про участника');
  assert.deepEqual(roles([both], '', [], ['Clerk'], ['Owner']), [], 'роль по id не читает вовсе — это @readBy');
  // целиком: место, id для lint.yaml
  const types = '', view = (filter: string) => lint('', `}
@aggregate @initial(St.Open) @terminal(St.Done) @label("Дело") @readGuard("self.clerkId == actor.id")
model Deal { id: string; @status status: St; clerkId: string; }
@commands(Deal) interface E { @by(Actor.Clerk) @from(St.Open) @to(St.Done) @label("Закрыть") Shut(): void; }
@views(Deal) interface V { @by(Actor.Clerk) @label("Дела") @filter("${filter}") Deals(): Deal[];`, types)('lint.open-view');
  assert.deepEqual(view("self.status == 'Open'").map((x: any) => [x.id, x.location.file, /Clerk видит/.test(x.message)]), [['open-view:Deal.Deals', 'tsp/main.tsp', true]]);
  assert.deepEqual(view('self.clerkId == actor.id'), []);
});
