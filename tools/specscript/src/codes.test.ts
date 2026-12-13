// node --test: каталог кодов совпадает с таблицей контракта 1.x в обе стороны.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODES } from './codes.ts';

const DOC = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'compatibility.md');

test('коды диагностик: таблица контракта и каталог совпадают', () => {
  const text = readFileSync(DOC, 'utf8');
  const section = text.slice(text.indexOf('## Коды диагностик'), text.indexOf('## Снимки и числа'));
  const severity = { 'ошибка': 'error', 'предупреждение': 'warning' } as Record<string, string>;
  const documented = [...section.matchAll(/^\| `([^`]+)` \| (\w+) \| ([^|]+?) \| [^|]+ \|([^|]*)\|$/gm)]
    .map(([, code, source, level, fields]) => [code, source, severity[level], [...fields.matchAll(/`(\w+)`/g)].map(m => m[1])]);
  assert.deepEqual(documented, Object.entries(CODES).map(([code, e]) => [code, e.source, e.severity, [...(('fields' in e ? e.fields : undefined) ?? [])]]));
});
