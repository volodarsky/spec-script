// node --test: обход выражений по местам (expr-sites.ts) видит всё, что видит обход зависимостей,
// и даёт каждому месту свой ключ — на IR ветклиники и лаборатории.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exprSites } from './expr-sites.ts';
import { visitAggregate } from './dependencies.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

for (const project of ['examples/vetclinic', 'tools/lab']) test(`expr-sites: ${project}`, () => {
  const ir = JSON.parse(readFileSync(join(ROOT, project, 'out/model.ir.json'), 'utf8'));
  const sites = exprSites(ir);
  assert.equal(new Set(sites.map(s => s.site)).size, sites.length, 'ключи мест уникальны');
  const seen = new Map<string, number>();
  for (const s of sites) seen.set(s.expr, (seen.get(s.expr) ?? 0) + 1);
  // каждое выражение обхода зависимостей — хотя бы в одном месте (правила — только в exprSites)
  for (const a of Object.values<any>(ir.aggregates)) visitAggregate(structuredClone(a), e => {
    assert.ok(seen.has(e), `нет места для «${e}»`);
  });
  assert.ok(sites.some(s => /\.@guard#0$/.test(s.site)));
});
