// node --test: типизированный разбор — то, чего нет у translate: вид имён, происхождение результата,
// прочитанные пути и загрузчики связей; без кода Go. Совпадение типов и ошибок с translate проверяет
// двойной прогон (SPECSCRIPT_DUAL_PARSE в features.test.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCelTyped, type TNode } from './cel-typed.ts';
import type { Scope } from './cel-go.ts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scopedExpressions } from './expr-scope.ts';
import { exprSites } from './expr-sites.ts';
import { withInputs } from './cel-go.ts';

const ir = {
  enums: { S: ['Open', 'Done'] },
  types: {},
  aggregates: {
    Team: { fields: { id: { type: 'string' }, name: { type: 'string' } }, relations: {} },
    User: { fields: { id: { type: 'string' }, name: { type: 'string' }, teamId: { type: 'ref:Team' } }, relations: { team: { aggregate: 'Team', field: 'teamId' } } },
    Note: { fields: { id: { type: 'string' }, status: { type: 'enum', enum: 'S' }, note: { type: 'string', optional: true }, watcherIds: { type: 'list', of: { type: 'ref:User' } } },
      relations: { watchers: { aggregate: 'User', field: 'watcherIds', many: true } } },
  },
};
const users = { k: 'list', of: { k: 'model', name: 'User' } } as const;
const scope: Scope = {
  self: { go: 'x', type: { k: 'model', name: 'Note' } },
  input: { go: 'in', type: { k: 'model', name: 'Note' } },
  watchers: { go: 'watchers', type: users, kind: 'relation' },
  approvers: { go: 'approvers', type: users, kind: 'relation' },
};
const { resolve, show } = createCelTyped(ir);
const find = (n: TNode, op: string, name?: string): TNode | undefined =>
  n.op === op && (name === undefined || n.name === name) ? n : n.children.map(c => find(c, op, name)).find(Boolean);

test('cel-typed: происхождение результата через «+», ?:, map и filter; чтение имени — не запись', () => {
  const sources = (e: string) => resolve(e, scope).node.sources.sort();
  assert.deepEqual(sources('watchers + approvers'), ['approvers', 'watchers']);
  assert.deepEqual(sources("size(watchers) > 0 ? watchers : approvers"), ['approvers', 'watchers']);
  assert.deepEqual(sources('watchers.filter(w, w.name != "")'), ['watchers']);
  assert.deepEqual(sources('watchers.map(w, w)'), ['watchers']);
  assert.deepEqual(sources('watchers.map(w, w.name)'), ['watchers.name']);
  const r = resolve("(watchers + approvers).exists(w, w.team.name != '')", scope);
  assert.ok(r.reads.has('watchers.team.name') && r.reads.has('approvers.team.name'), [...r.reads].join());
  assert.deepEqual(r.loaders, ['User.team']);
  assert.equal(show(r.type), 'bool');
});

test('cel-typed: вид имён, сужение has() и ошибки — как у translate', () => {
  const r = resolve("watchers.exists(w, w.name == self.id)", scope);
  assert.equal(find(r.node, 'id', 'w')?.symbol, 'local');
  assert.equal(find(r.node, 'id', 'watchers')?.symbol, 'relation');
  assert.equal(find(r.node, 'id', 'self')?.symbol, 'self');
  assert.equal(show(resolve("has(self.note) ? self.note : ''", scope).type), 'string');
  assert.equal(show(resolve("self.note", scope).type), 'optional<string>');
  assert.throws(() => resolve("self.note == 'a'", scope), /сравнение необязательного значения: сначала has\(\)/);
  assert.equal(show(resolve("self.status == 'Done'", scope).type), 'bool');
  assert.throws(() => resolve("self.status == 'Gone'", scope), /«Gone» — не значение S/);
  assert.equal(show(resolve("has(input.note) ? input.note : null", scope).type), 'optional<string>');
});

// Области имён по местам (expr-scope.ts) — те же, что у проверки модели: каждое выражение обоих проектов
// разбирается без ошибки и с типом места; места — все, что перечисляет exprSites (кроме определений @rule).
test('expr-scope: каждое выражение ветклиники и лаборатории разбирается в своей области с типом места', () => {
  for (const project of ['examples/vetclinic', 'tools/lab']) {
    const model = JSON.parse(readFileSync(fileURLToPath(new URL(`../../../${project}/out/model.ir.json`, import.meta.url)), 'utf8'));
    const typed = createCelTyped(withInputs(model));
    const scoped = scopedExpressions(model);
    const failures: string[] = [];
    for (const s of scoped) {
      try {
        const r = typed.resolve(s.expr, s.scope, s.want, s.assume);
        const base = (t: any) => (t?.k === 'ptr' ? t.of : t);
        if (s.want && typed.show(base(r.type)) !== typed.show(base(s.want))) failures.push(`${s.site}: тип ${typed.show(r.type)}, место ждёт ${typed.show(s.want)}`);
      } catch (e: any) { failures.push(`${s.site}: ${e.message}`); }
    }
    assert.deepEqual(failures, [], project);
    const want = new Set(exprSites(model).map(x => x.site).filter(x => !x.includes('.@rule.')));
    assert.deepEqual([...new Set(scoped.map(x => x.site))].sort(), [...want].sort(), project);
  }
});
