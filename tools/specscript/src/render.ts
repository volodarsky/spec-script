// Книга сценариев (1.9.0) -> out/scenarios.md: все spec/*.scenarios.yaml — главы, разделы, карточки примеров.
// Карточка: ситуация, кто что делает, ожидаемый успех или отказ, исходные условия, ожидания, связанные примеры;
// названия — из модели (@label), суммы — по единице модели, время — в поясе проекта. Ничего не исполняется.
// Тот же смысл в HTML строит render-html.ts из той же книги (src/reading/).
// Запуск: node src/render.ts  (после npm run ir)

import { readdirSync, writeFileSync, rmSync } from 'node:fs';
import { loadBook } from './reading/book.ts';
import { shortInputErrors } from './diagnostics.ts';
import { scenariosMarkdown } from './reading/markdown.ts';

shortInputErrors();
const book = loadBook();
// прежние файлы по одному на spec/*.scenarios.yaml — больше не пишутся
for (const f of readdirSync('out').filter(f => f.endsWith('.scenarios.md'))) rmSync(`out/${f}`);
writeFileSync('out/scenarios.md', scenariosMarkdown(book));
console.log(`Записано: out/scenarios.md (сценариев: ${book.pages.length})`);
