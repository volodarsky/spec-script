// Статические схемы (1.9.0, D07–D08): SVG строится при генерации из структурированных данных — без CDN, браузера и
// измерения шрифтов. Раскладка детерминирована: фиксированный порядок, ширина символа — оценка по числу символов,
// переносы — по словам, id внутри SVG — с префиксом документа и сущности. У каждой схемы — текстовая версия.

                                      

const esc = (s        ) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeId = (s        ) => s.replace(/[^a-zA-Z0-9_-]+/g, '-');

// перенос по словам на строки не длиннее n символов; слово длиннее строки — режется (без потери символов)
export function wrap(text        , n        )           {
  const out           = [];
  let line = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    for (let word = w; word; ) {
      const room = line ? n - line.length - 1 : n;
      if (word.length <= room) { line = line ? `${line} ${word}` : word; word = ''; }
      else if (!line && word.length > n) { out.push(word.slice(0, n)); word = word.slice(n); }
      else { out.push(line); line = ''; }
    }
  }
  if (line) out.push(line);
  return out.length ? out : [''];
}

// в блоке — не больше 4 строк: длинное описание обрывается по слову с «…», целиком — в подписи схемы
const short = (t        , n = 88) => (t.length <= n ? t : t.slice(0, t.lastIndexOf(' ', n - 1) > 0 ? t.lastIndexOf(' ', n - 1) : n - 1).replace(/[\s,.:;—-]+$/, '') + '…');

                                                                                   
// цепочка блоков слева направо со стрелками: «до → действие → ожидается»
export function chainSvg(id        , boxes       , label        , slots = boxes.length, arrows = true)         {
  const W = 180, GAP = 36, CH = 7.4, LINE = 17, PAD = 12, chars = Math.floor((W - 2 * PAD) / CH);
  const lines = boxes.map(b => wrap(b.text, chars));
  const H = PAD * 2 + 14 + Math.max(...lines.map(l => l.length)) * LINE;
  const n = Math.max(slots, boxes.length), width = n * W + (n - 1) * GAP;   // неполный ряд — в масштабе полного
  const t = `${id}-t`;
  const parts = boxes.map((b, i) => {
    const x = i * (W + GAP);
    const cls = b.tone === 'act' ? 'act' : b.tone;
    const text = lines[i].map((l, j) => `<text x="${x + W / 2}" y="${PAD + 30 + j * LINE}" text-anchor="middle"${b.tone === 'act' ? ' class="on-act"' : ''}>${esc(l)}</text>`).join('');
    const arrow = i && arrows ? `<path class="arrow" d="M${x - GAP + 4} ${H / 2}H${x - 6}M${x - 12} ${H / 2 - 5}L${x - 6} ${H / 2}L${x - 12} ${H / 2 + 5}"/>` : '';
    return `${arrow}<rect class="${cls}" x="${x}" y="1" width="${W}" height="${H - 2}" rx="8"/>` +
      `<text class="small${b.tone === 'act' ? ' on-act' : ''}" x="${x + W / 2}" y="${PAD + 10}" text-anchor="middle">${esc(b.kicker)}</text>${text}`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${H}" role="img" aria-labelledby="${t}"><title id="${t}">${esc(label)}</title>${parts}</svg>`;
}

// схема сценария (D08a): команда — «до → действие → ожидается», фабрика — «кто → создание → новая запись»,
// отказ — отдельный исход с причиной (статуса после нет), чтение и запрос — «кто → что → результат»
export function flowSvg(card      )         {
  const f = card.flow;
  const boxes        = [
    { kicker: f.before[0], text: f.before[1], tone: 'node' },
    { kicker: f.action[0], text: f.action[1], tone: 'act' },
    { kicker: f.after[0], text: short(f.after[1]), tone: card.success ? 'good' : 'bad' },
  ];
  const label = [f.before, f.action, f.after].map(([k, t]) => `${k}: ${t}`).join(' → ');   // целиком, без сокращения
  // ожидаемые события — отдельной цепочкой (это проверяемый итог, не шаги выполнения)
  // без номеров и стрелок: проверяются имена и количество, не очерёдность (R62)
  const ev = f.events?.length ? f.events.map(e => ({ kicker: 'Событие', text: e, tone: 'node'          })) : [];
  const evLabel = !ev.length ? '' : f.ordered ? `События — в этом порядке: ${f.events .join(' → ')}` : `События в записи сценария (очерёдность не проверяется): ${f.events .join(', ')}`;
  return `<figure class="flow">${chainSvg(`flow-${safeId(card.page.anchor)}`, boxes, label)}` +
    // по три в ряд — тот же масштаб, что у основной схемы; номер события — в подписи блока
    Array.from({ length: Math.ceil(ev.length / 3) }, (_, r) => chainSvg(`flow-${safeId(card.page.anchor)}-ev${r + 1}`, ev.slice(r * 3, r * 3 + 3), r ? `${evLabel} (продолжение)` : evLabel, 3, !!f.ordered)).join('') +
    `<figcaption>${esc(label)}${ev.length ? `<br>${esc(evLabel)}` : ''}</figcaption></figure>`;
}

// стили схем — для книги сценариев и страниц модели (цвета — переменные темы страницы)
export const FLOW_CSS = `.flow{margin:10px 0;max-width:640px}.flow svg{display:block;width:100%;height:auto}.flow svg+svg{margin-top:12px}.flow svg+svg .node{stroke-dasharray:4 3}.flow figcaption{font-size:13px;color:var(--book-muted)}
.flow .node{fill:var(--book-soft);stroke:var(--book-line)}.flow .act{fill:var(--book-fg)}.flow .act+text,.flow text.on-act{fill:var(--book-bg)}
.flow .good{fill:var(--book-ok-bg);stroke:var(--book-ok)}.flow .bad{fill:var(--book-bad-bg);stroke:var(--book-bad)}.flow text{fill:var(--book-fg);font:13px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}
.flow text.small{fill:var(--book-muted);font-size:10px;letter-spacing:.06em;text-transform:uppercase}.flow .arrow{stroke:var(--book-muted);fill:none;stroke-width:1.6}`;
