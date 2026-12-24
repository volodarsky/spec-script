// node --test: lint.redundant-guard и повтор условия в другой записи (B4).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..'), dirs: string[] = [];
after(() => dirs.forEach(d => rmSync(d, { recursive: true, force: true })));

function lint(guards: string, more = '') {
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
@aggregate @initial(St.Open) @terminal(St.Done) @label("Счёт")
@rule("positive", "input.sum > 0")
model Bill { id: string; @status status: St; total: int64; note: string; }
@commands(Bill) interface C {
  @by(Actor.Clerk) @from(St.Open) @label("Оплата")
${guards}
  @branch(#{ to: St.Done, emits: #[] })
  Pay(sum: int64, code: string): void;
${more}
}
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
