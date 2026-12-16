// Опись читаемого вида (out/html): страницы, их id, явные якоря (<a id>), заголовки и внутренние ссылки — для проверки
// адресов при смене вида (1.9.0, D01) и полноты (V05): повторные id, битые ссылки между страницами и внутри страницы.
// Разбор — по тексту страниц, которые пишет сам render (атрибуты в двойных кавычках); без браузера и сети.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type PageInventory = {
  ids: string[];        // все id по порядку
  explicit: string[];   // явные якоря <a id="…">
  headings: { level: number; id: string; text: string }[];
  links: string[];      // внутренние ссылки: «#id» и «страница.html#id» (внешние и на файлы проекта — нет)
};
export type Inventory = Record<string, PageInventory>;

const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
// фрагмент ссылки — как его понимает браузер: URL-кодированная кириллица — те же символы
const fragment = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

export function pageInventory(html: string): PageInventory {
  const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map(m => unescape(m[1]));
  const explicit = [...html.matchAll(/<a id="([^"]*)"/g)].map(m => unescape(m[1]));
  const headings = [...html.matchAll(/<h([1-6])(?:\s[^>]*?)?\sid="([^"]*)"[^>]*>([\s\S]*?)<\/h\1>/g)]
    .map(m => ({ level: +m[1], id: unescape(m[2]), text: unescape(m[3].replace(/<[^>]+>/g, '')).trim() }));
  const links = [...html.matchAll(/\shref="([^"]*)"/g)].map(m => unescape(m[1]))
    .filter(h => h.startsWith('#') || /^[\w.-]+\.html(#|$)/.test(h));
  return { ids, explicit, headings, links };
}

export function inventory(dir: string): Inventory {
  return Object.fromEntries(readdirSync(dir).filter(f => f.endsWith('.html')).sort()
    .map(f => [f, pageInventory(readFileSync(join(dir, f), 'utf8'))]));
}

// повторные id по страницам и битые внутренние ссылки («страница: ссылка»)
export function problems(inv: Inventory): { duplicates: string[]; broken: string[] } {
  const duplicates: string[] = [], broken: string[] = [];
  const idsOf = new Map(Object.entries(inv).map(([p, x]) => [p, new Set(x.ids)]));
  for (const [p, x] of Object.entries(inv)) {
    const seen = new Set<string>();
    for (const id of x.ids) { if (seen.has(id)) duplicates.push(`${p}: ${id}`); seen.add(id); }
    for (const l of x.links) {
      const [page, frag] = l.startsWith('#') ? [p, l.slice(1)] : [l.split('#')[0], l.includes('#') ? l.slice(l.indexOf('#') + 1) : ''];
      const target = idsOf.get(page);
      if (!target || (frag && !target.has(fragment(frag)))) broken.push(`${p}: ${l}`);
    }
  }
  return { duplicates: [...new Set(duplicates)], broken: [...new Set(broken)] };
}
