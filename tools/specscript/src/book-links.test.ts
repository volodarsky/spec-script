// node --test: ссылки книги (таблицы переходов, автоматы, ER, сценарии) ведут на места, которые есть (D2 плана 1.63).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { test } from 'node:test';

const REPO = resolve(import.meta.dirname, '../../..');
const plain = (s: string) => s.replace(/&(amp|quot|lt|gt|#39);/g, (_, k) => ({ amp: '&', quot: '"', lt: '<', gt: '>', '#39': "'" })[k as 'amp']!);
function links(pages: Map<string, string>): { total: number; broken: string[] } {
  const ids = new Map([...pages].map(([f, s]) => [f, new Set([...s.matchAll(/\s(?:id|name)="([^"]+)"/g)].map(m => plain(m[1])))])), broken: string[] = [];
  let total = 0;
  for (const [f, s] of pages) for (const m of s.matchAll(/\shref="([^"]*)"/g)) {
    const href = plain(m[1]), cut = href.indexOf('#');
    if (cut < 0 || /^\w+:/.test(href)) continue;
    const to = cut ? normalize(join(dirname(f), href.slice(0, cut).replace(/\?.*$/, ''))) : f, at = href.slice(cut + 1), have = ids.get(to);
    total++;
    if (!have || at && !have.has(at) && !have.has(decodeURIComponent(at))) broken.push(`${f}: ${href}`);
  }
  return { total, broken };
}
const book = (project: string) => { const dir = join(REPO, project, 'out/html'); return new Map((readdirSync(dir, { recursive: true, encoding: 'utf8' })).filter(f => f.endsWith('.html')).map(f => [normalize(f), readFileSync(join(dir, f), 'utf8')])); };

for (const project of ['examples/vetclinic', 'tools/lab']) test(`книга ${project}: у каждой ссылки есть место`, () => {
  const pages = book(project), x = links(pages);
  assert.ok(x.total > 1000, `ссылок ${x.total}`);
  assert.deepEqual(x.broken, []);
  // контроль: пропавшее место замечено
  const [file, text] = [...pages].find(([, s]) => /\shref="#[^"]+"/.test(s))!, target = /\shref="#([^"]+)"/.exec(text)![1];
  assert.ok(links(new Map(pages).set(file, text.replaceAll(` id="${target}"`, ''))).broken.length > 0);
});
