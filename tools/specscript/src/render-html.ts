// Страницы HTML (html-book.ts) — только если включены в профиле: render: { html: true }.
// Отдельным файлом, чтобы не загружать книгу зря и не выходить через process.exit() сразу после загрузки больших модулей:
// Node 26 на этом изредка зависал — выход ждёт фоновые потоки V8, а они ждут сборку мусора.
import { rmSync } from 'node:fs';
import { shortInputErrors } from './diagnostics.ts';
import { loadProfile } from './rel.ts';

shortInputErrors();
if (loadProfile()?.render?.html) await import('./html-book.ts');
else rmSync('out/html', { recursive: true, force: true });   // выключили — старых страниц не остаётся
