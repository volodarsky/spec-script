import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadIR } from './lib.ts';
import { loadProfile, buildRel } from './rel.ts';
import { statusGraph } from './reading/status.ts';
import { statusHtml } from './reading/model-views.ts';
import { catalog, physical } from './reading/catalog.ts';
import { erMap } from './reading/er-map.ts';

const dir = (path: string) => fileURLToPath(new URL('../../../' + path + '/', import.meta.url));

for (const project of ['tools/lab', 'examples/vetclinic']) {
  const root = dir(project);
  test(`${project}: автомат содержит все статусы и каждую ветку ровно один раз`, () => {
    const ir = loadIR(root + 'out/model.ir.json');
    for (const [name, a] of Object.entries(ir.aggregates)) {
      if (!a.stateField) continue;
      const g = statusGraph(ir, name), html = statusHtml(ir, name);
      const states = [...html.matchAll(/ data-state="([^"]+)"/g)].map(m => m[1]).filter(x => x !== '@start');
      assert.deepEqual(states, g.statuses, name);
      const targets = [...html.matchAll(/ data-branches="([^"]+)"/g)].flatMap(m => m[1].split(' '));
      const ids = [...g.creation.map((_, i) => `fsm-${name}-create-${i}`), ...g.edges.map((_, i) => `fsm-${name}-edge-${i}`)];
      assert.deepEqual(targets.sort(), ids.sort(), name);
      for (const id of ids) assert.ok(html.includes(`id="${id}"`), id);
      if (g.edges.some(e => e.to === e.from)) assert.ok(html.includes('↺'), name);
    }
  });

  test(`${project}: каталог для ER совпадает с DDL на диске, в том числе с составными ключами и полями гостя`, () => {
    const ir = loadIR(root + 'out/model.ir.json'), rel = buildRel(ir, loadProfile(root + 'profile.yaml'));
    const schema = physical(rel);
    assert.deepEqual(schema, catalog(readFileSync(root + 'go/pg/zz_schema.sql', 'utf8')));
    const html = readFileSync(root + 'out/html/schema.html', 'utf8');
    assert.equal(html.match(/ data-table="/g)?.length, schema.tables.length);
    assert.equal(html.match(/ data-parent="/g)?.length, schema.edges.length);
    for (const t of schema.tables) {
      assert.ok(html.includes(`id="erd-${t.table.name}"`));
      assert.ok(html.includes(`id="er-${t.table.name}"`));
    }
    const table = (name: string) => schema.tables.find(t => t.table.name === name)!;
    if (project === 'tools/lab') {
      assert.ok(table('kno_case').columns.some(c => c.name.startsWith('review_') && c.optional));
      assert.equal(schema.tables.filter(t => t.table.name === 'kno_case').length, 1);
    } else {
      assert.deepEqual(table('invoice_lines').primary, ['invoice_id', 'pos']);
      assert.equal(table('invoice_lines').columns[0].key, 'PK, FK');
      assert.deepEqual(table('clinic_staff_role').primary, ['clinic_staff_id', 'role_code']);
      assert.ok(schema.edges.some(e => e.parent === 'dict_species' && e.target === 'code'));
    }
  });
}

test('ER: изолированные таблицы, цикл, параллельные FK, уникальность и крупная схема', () => {
  const { tables, edges } = catalog(`CREATE TABLE a (id bigint PRIMARY KEY, b1 bigint NOT NULL, b2 bigint);
    CREATE TABLE b (id bigint PRIMARY KEY, a_id bigint REFERENCES a(id));
    ALTER TABLE a ADD FOREIGN KEY (b1) REFERENCES b(id);
    ALTER TABLE a ADD FOREIGN KEY (b2) REFERENCES b(id);
    CREATE UNIQUE INDEX uq ON a (b2);
    CREATE TABLE island (id bigint PRIMARY KEY);
    ${Array.from({ length: 60 }, (_, i) => `CREATE TABLE t${i}(id bigint PRIMARY KEY, a_id bigint REFERENCES a(id));`).join('\n')}`);
  assert.equal(edges.length, 63);
  assert.ok(edges.find(e => e.field === 'b2' && e.optional && e.unique));
  const map = erMap(tables, edges, name => name);
  assert.equal(map, erMap(tables, edges, name => name));
  assert.equal(map.match(/ data-table="/g)?.length, 63);
  assert.equal(map.match(/ data-parent="/g)?.length, 63);
  assert.ok(!map.includes('NaN'));
  assert.ok(erMap(tables.slice(2, 3), [], s => s).includes('data-table="island"'));
});
