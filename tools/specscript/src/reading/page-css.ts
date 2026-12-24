// Общий вид страниц книги (html-book.ts) и предпросмотра автомата в редакторе (editor-run.ts).
import { COLOR_CSS } from './theme.ts';

export const PAGE_CSS = COLOR_CSS + `
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--book-bg);color:var(--book-fg);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;display:grid;grid-template-columns:300px minmax(0,1fr)}
aside{position:sticky;top:0;height:100vh;overflow:auto;border-right:1px solid var(--book-line);background:var(--book-soft);padding:16px;font-size:14px}
main{padding:24px 40px 80px;max-width:1100px;min-width:0}
a{color:var(--book-link);text-decoration:none}a:hover{text-decoration:underline}
.docs{display:flex;flex-direction:column;gap:2px;margin-bottom:16px}
.docs a{padding:6px 10px;border-radius:6px;color:var(--book-fg)}.docs a.cur{background:var(--book-cur);font-weight:600}
.toc summary{cursor:pointer;color:var(--book-muted);margin-bottom:6px}
.toc ol{list-style:none;padding-left:0;margin:0}.toc ol ol{padding-left:14px}
.toc li{margin:2px 0}.toc a{color:var(--book-fg)}
h1,h2,h3,h4{line-height:1.25;margin:1.6em 0 .6em}h1{font-size:1.9em;margin-top:0}h2{font-size:1.45em;border-bottom:1px solid var(--book-line);padding-bottom:.3em}
h2,h3,h4,[id]{scroll-margin-top:16px}
code{font:13px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--book-soft);padding:.15em .35em;border-radius:4px;overflow-wrap:anywhere}
pre{background:var(--book-soft);padding:12px 14px;border-radius:6px;overflow:auto}pre code{background:none;padding:0}
.table{overflow-x:auto;margin:1em 0}
table{border-collapse:collapse;font-size:14px}th,td{border:1px solid var(--book-line);padding:6px 10px;text-align:left;vertical-align:top}th{background:var(--book-soft)}
blockquote{margin:1em 0;padding:0 1em;color:var(--book-muted);border-left:4px solid var(--book-line)}
hr{border:0;border-top:1px solid var(--book-line);margin:2em 0}
/* узкий экран: оглавление — свернутым блоком над страницей (не скрыто), прокручиваются таблица и код, не вся страница */
@media (max-width:860px){body{display:block}aside{position:static;height:auto;border-right:0;border-bottom:1px solid var(--book-line)}.toc{max-height:45vh;overflow:auto}main{padding:16px}}
:focus-visible{outline:2px solid var(--book-link);outline-offset:2px}
@media print{aside{display:none}body{display:block}main{max-width:none;padding:0}details{display:block}details>*{display:block}a{color:inherit}h2,h3,h4{break-after:avoid}}
`;
