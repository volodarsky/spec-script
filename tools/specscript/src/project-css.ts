// Стили проекта в книге (profile.yaml). render.css — стили, написанные для книги: вшиваются после её стилей, по порядку списка.
// render.tokens — стили самого приложения: берутся только переменные и шрифты, иначе его правила (nav, table, .card)
// ломают разметку книги.
// Страница работает без сети и из любой папки, поэтому локальные @import раскрываются (слой и условие сохраняются),
// а картинки и шрифты из url(…) становятся data:. Адрес в сети — ошибка, а не молчаливая загрузка.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, relative, resolve } from 'node:path';

const MIME: Record<string, string> = {
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
};
// комментарий | @import … ; | url(…) | строка — одним проходом: ссылка внутри комментария или строки — не ссылка
const TOKEN = /\/\*[\s\S]*?\*\/|@import\s+(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^\s"');]+))\s*\)?([^;]*);|url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s"')]+))\s*\)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/gi;

export function projectCss(value: unknown, root = '.', setting = 'css'): string {
  if (value === undefined || value === null) return '';
  const list = Array.isArray(value) ? value : [value];
  const fail = (text: string): never => { throw new Error(`profile.yaml: render.${setting} — ${text}`); };
  if (list.some(x => typeof x !== 'string' || !x.trim())) fail('путь к файлу CSS от корня проекта или список путей');
  const base = resolve(root), name = (f: string) => relative(base, f);

  function locate(ref: string, from: string, where: string): string {
    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(ref)) fail(`${where}: «${ref}» — адрес в сети; книга открывается без сети, положите файл в проект`);
    const file = resolve(from, ref.replace(/[?#].*$/, '')), rel = name(file);
    if (isAbsolute(ref) || rel.startsWith('..') || isAbsolute(rel)) fail(`${where}: «${ref}» — вне проекта`);
    if (!existsSync(file) || !statSync(file).isFile()) fail(`${where}: нет файла «${rel}»`);
    return file;
  }
  function load(file: string, chain: string[]): string {
    if (chain.includes(file)) fail(`@import по кругу: ${[...chain, file].map(name).join(' → ')}`);
    const where = name(file), dir = dirname(file);
    return readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/^@charset[^;]*;/i, '').replace(TOKEN, (all, a, b, c, tail, u, v, w) => {
      const imported = a ?? b ?? c, ref = u ?? v ?? w;
      if (imported !== undefined) return wrap(load(locate(imported, dir, where), [...chain, file]), tail.trim(), where);
      if (ref === undefined || /^(data:|#)/i.test(ref)) return all;
      const asset = locate(ref, dir, where), mime = MIME[extname(asset).toLowerCase()] ?? fail(`${where}: «${ref}» — вшиваются шрифты и картинки (${Object.keys(MIME).join(', ')})`);
      return `url("data:${mime};base64,${readFileSync(asset).toString('base64')}${/#.*$/.exec(ref)?.[0] ?? ''}")`;
    });
  }
  // @import "x" layer(имя) supports(…) условие — те же слой и условия вокруг текста файла
  function wrap(css: string, tail: string, where: string): string {
    const m = /^(layer(?:\(\s*([\w.-]+)\s*\))?(?![\w-]))?\s*(?:supports\(((?:[^()]|\([^()]*\))*)\))?\s*([\s\S]*)$/i.exec(tail)!;
    let out = css;
    if (m[1]) out = `@layer ${m[2] ?? ''}{\n${out}\n}`;
    if (m[3]) out = `@supports ${/^\s*(\(|not\b|selector\()/i.test(m[3]) ? m[3] : `(${m[3]})`}{\n${out}\n}`;
    if (/^(layer|supports)\b/i.test(m[4])) fail(`${where}: @import … ${tail} — не разобрать условие`);
    if (m[4]) out = `@media ${m[4]}{\n${out}\n}`;
    return out;
  }
  const css = list.map(f => load(locate(f, base, 'профиль'), [])).join('\n');
  return css && `\n${(setting === 'tokens' ? tokensOf(css) : css).replace(/<\/(style)/gi, '<\\/$1')}\n`;
}

// Конец куска от i: ближайший из знаков stop вне строк, комментариев и скобок.
function until(css: string, i: number, stop: string): number {
  for (let depth = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '\\') i++;
    else if (c === '/' && css[i + 1] === '*') { const e = css.indexOf('*/', i + 2); i = e < 0 ? css.length : e + 1; }
    else if (c === '"' || c === "'") { for (i++; i < css.length && css[i] !== c; i++) if (css[i] === '\\') i++; }
    else if (!depth && stop.includes(c)) return i;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
  }
  return css.length;
}
// Переменные (--имя: значение) и @font-face; условия и слои вокруг них сохраняются, остальное отбрасывается.
export function tokensOf(css: string): string {
  const out: string[] = [];
  for (let i = 0; i < css.length;) {
    const open = until(css, i, '{;'), head = css.slice(i, open).replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (css[open] !== '{') { i = open + 1; continue; }   // @layer a, b; и подобное
    const close = until(css, open + 1, '}'), body = css.slice(open + 1, close);
    i = close + 1;
    if (/^@font-face$/i.test(head)) out.push(`${head}{${body}}`);
    else if (/^@(media|supports|layer|container)\b/i.test(head)) { const inner = tokensOf(body); if (inner) out.push(`${head}{\n${inner}\n}`); }
    else if (!head.startsWith('@')) {
      const own: string[] = [];
      for (let k = 0; k < body.length;) {
        const end = until(body, k, ';'), line = body.slice(k, end).replace(/^(\s|\/\*[\s\S]*?\*\/)+/, '').trim();
        if (/^--[\w-]+\s*:/.test(line)) own.push(line);
        k = end + 1;
      }
      if (own.length) out.push(`${head}{${own.join(';')}}`);
    }
  }
  return out.join('\n');
}
