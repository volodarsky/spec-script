// diff словами модели (F04, D3–D4): обе версии — текстом книги модели (render-model.ts, как out/model.md), текст
// делится на части (часть команды: «Кто», «Проверки», «Варианты»…; строка таблицы: правило, инвариант, поле; абзац
// раздела); у изменённой части — было/стало словами модели. Части команды и правила, которые команда использует
// (ссылка из строки правила), собираются у команды; к команде — различия наблюдений (сценарии, соседние входы) её шага.
// Какое из нескольких изменений команды дало различие, не утверждается (D4).
import { modelMarkdown } from './render-model.ts';
import { isMoney, moneyText } from './labels.ts';
import type { IR } from './lib.ts';

export type WordsChange = { part: string; before: string[]; after: string[]; order?: boolean; money?: string };
type Block = { key: string; part: string; command?: string; rule?: { type: string; name: string; users: string[] }; section: string; items: string[] };

const plain = (s: string) => s.replace(/<a id="[^"]*"><\/a>/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\*\*/g, '').replace(/(^|[^\w])\*([^*]+)\*/g, '$1$2').replace(/`/g, '').replace(/\s+/g, ' ').trim();

// части текста модели: ключ — раздел и часть (строка таблицы — по коду в ней)
function blocks(ir: IR, md: string) {
  const out = new Map<string, Block>();
  let agg = '', section = '', sectionTitle = '', command: string | undefined, head: string[] = [];
  let part: Block | undefined, para = 0;
  const codeOf = (h: string) => /`([^`]+)`\s*$/.exec(h)?.[1];
  const open = (key: string, b: Omit<Block, 'key' | 'items'>) => {
    const x = out.get(key) ?? { key, items: [], ...b };
    out.set(key, x);
    return x;
  };
  for (const line of md.split('\n')) {
    const anchor = /^<a id="([^"]+)"><\/a>$/.exec(line);
    if (anchor) { section = anchor[1]; continue; }
    const h = /^(#{2,4}) (.*)$/.exec(line);
    if (h) {
      const level = h[1].length, title = plain(h[2]);
      if (level === 2) { agg = codeOf(h[2]) && ir.aggregates[codeOf(h[2])!] ? codeOf(h[2])! : ''; head = [title]; command = undefined; }
      else if (level === 3) { head = [head[0], title]; command = undefined; }
      else {
        head = [head[0], head[1], title];
        const c = codeOf(h[2]) ?? plain(h[2]);
        command = agg && c && ir.aggregates[agg].commands[c] && /-commands$/.test(sectionTitle) ? `${agg}.${c}` : undefined;
      }
      if (level < 4) sectionTitle = section;
      part = undefined; para = 0;
      continue;
    }
    if (!line.trim() || /^\| ?-{3}/.test(line)) { if (!line.trim()) part = undefined; continue; }
    const where = head.filter(Boolean).join(' / ');
    // статусы и матрица «что можно» — производные от команд: их изменения видны в частях команды
    if (/-(states|matrix)$/.test(sectionTitle) && !command) continue;
    if (line.startsWith('|')) {
      const cells = line.split(/(?<!\\)\|/).slice(1, -1).map(c => c.trim());
      if (/^(Всегда верно|Правило|Поле|Ошибка|Событие|Из статуса|Статус)\b/.test(plain(cells[0] ?? '')) && !/<a id=/.test(line)) { part = undefined; continue; }   // шапка
      const code = cells.map(c => /^`([^`]+)`$/.exec(c)?.[1]).find(Boolean) ?? plain(cells[0]);
      const ruleAnchor = /<a id="rule-[^"]+-([^"]+)"><\/a>/.exec(line);
      let rule: Block['rule'];
      if (ruleAnchor && agg) {
        const name = Object.keys(ir.aggregates[agg].rules ?? {}).find(r => r.toLowerCase() === ruleAnchor[1]) ?? ruleAnchor[1];
        // команды, где правило используется: ссылки в последней ячейке (#команда)
        const users = [...(cells.at(-1) ?? '').matchAll(/\]\(#([^)]+)\)/g)].map(m => Object.keys(ir.aggregates[agg].commands).find(c => c.toLowerCase() === m[1]))
          .filter((c): c is string => !!c).map(c => `${agg}.${c}`);
        rule = { type: agg, name, users };
      }
      // строка правила — подпись и выражение; другая строка — ячейки без кода
      const text = rule ? `${plain(cells[0])}: ${plain(cells[2] ?? '')}` : cells.filter(c => c !== `\`${code}\``).map(plain).join(' | ');
      open(`${where}\u0000row\u0000${code}`, { part: rule ? `правило ${rule.name}` : code, section: where, command, rule }).items.push(text);
      continue;
    }
    const bullet = /^- \*\*([^*]+?)(?::)?\*\*/.exec(line) ?? /^- \*\*([^*]+?)\*\*/.exec(line);
    if (bullet && command) {
      const name = bullet[1].replace(/:$/, '');
      part = open(`${where}\u0000part\u0000${name}`, { part: name, section: where, command });
      const rest = plain(line.slice(2)).replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\([^)]*\\))?:?`), '').trim();
      if (rest) part.items.push(rest);
      continue;
    }
    if (part && /^\s+(\d+\.|-) /.test(line)) { part.items.push(plain(line.replace(/^\s+\d+\. /, '').replace(/^\s+- /, ''))); continue; }
    open(`${where}\u0000p\u0000${para++}`, { part: command ? 'описание' : where, section: where, command }).items.push(plain(line));
  }
  return out;
}

// числа, которые изменились, — в рублях, если в части есть денежное поле или параметр (по подписи из модели)
function moneyNote(ir: IR, type: string | undefined, before: string[], after: string[]) {
  const nums = (xs: string[]) => xs.join(' ').match(/(?<![\d,.])\d{3,}(?![\d,])/g) ?? [];
  const a = nums(before), b = nums(after);
  if (!type || a.join() === b.join() || a.length !== b.length) return;
  const labels = new Set<string>();
  const agg = ir.aggregates[type];
  for (const [f, t] of Object.entries<any>(agg?.fields ?? {})) if (isMoney(t)) labels.add(ir.labels?.[`${type}.${f}`] ?? f);
  for (const [c, cmd] of Object.entries<any>(agg?.commands ?? {}))
    for (const [p, t] of Object.entries<any>(cmd.params ?? {})) if (isMoney(t)) { labels.add(ir.labels?.[`${type}.${c}.${p}`] ?? p); labels.add(p); }
  const text = [...before, ...after].join(' ');
  if (![...labels].some(l => text.includes(l))) return;
  const pairs = a.map((x, i) => [x, b[i]]).filter(([x, y]) => x !== y);
  return pairs.map(([x, y]) => `${moneyText(BigInt(x))} → ${moneyText(BigInt(y))}`).join('; ');
}

// descriptionOnly — план команды не изменился: изменились только подписи и описания (поведение то же)
export type CommandWords = { command: string; label: string; words: WordsChange[]; plan: string[]; single: boolean; descriptionOnly: boolean;
  scenarios: { scenario: string; step?: number; text: string }[]; differences: number[] };
export type WordsDiff = { commands: CommandWords[]; other: (WordsChange & { section: string })[] };

export function wordsDiff(base: IR, ir: IR, planPaths: { path: string; command?: string }[]) {
  const a = blocks(base, modelMarkdown(base).text), b = blocks(ir, modelMarkdown(ir).text);
  const byCommand = new Map<string, WordsChange[]>();
  const other: WordsDiff['other'] = [];
  const add = (cmd: string, w: WordsChange) => { const l = byCommand.get(cmd) ?? []; l.push(w); byCommand.set(cmd, l); };
  for (const key of [...new Set([...a.keys(), ...b.keys()])]) {
    const x = a.get(key), y = b.get(key), was = x?.items ?? [], now = y?.items ?? [];
    if (was.join('\n') === now.join('\n')) continue;
    const before = was.filter(s => !now.includes(s)), after = now.filter(s => !was.includes(s));
    const blk = (y ?? x)!;
    const type = blk.command?.split('.')[0] ?? blk.rule?.type;
    const money = moneyNote(ir, type, before, after);
    const w: WordsChange = { part: blk.part, before, after, ...(!before.length && !after.length ? { order: true } : {}), ...(money ? { money } : {}) };
    if (blk.command) add(blk.command, w);
    else if (blk.rule) {
      const users = new Set([...(x?.rule?.users ?? []), ...(y?.rule?.users ?? [])]);
      if (users.size) for (const u of users) add(u, w);
      else other.push({ ...w, section: blk.section });
    } else other.push({ ...w, section: blk.section });
  }
  return { byCommand, other, plan: planPaths };
}

export function commandWords(ir: IR, base: IR, words: ReturnType<typeof wordsDiff>, commands: string[]): CommandWords[] {
  return commands.map(command => {
    const label = ir.labels?.[command] ?? base.labels?.[command] ?? command.split('.')[1];
    const w = words.byCommand.get(command) ?? [];
    const plan = words.plan.filter(p => p.command === command).map(p => p.path);
    return { command, label, words: w, plan, single: w.length === 1, descriptionOnly: !plan.length && !!w.length, scenarios: [], differences: [] };
  });
}

export function wordsText(list: CommandWords[], other: WordsDiff['other']) {
  const out: string[] = [];
  const show = (w: WordsChange, pad: string) => {
    out.push(`${pad}${w.part}${w.order ? ': изменился порядок' : ''}${w.money ? ` (в рублях: ${w.money})` : ''}`);
    for (const s of w.before) out.push(`${pad}  было: ${s}`);
    for (const s of w.after) out.push(`${pad}  стало: ${s}`);
  };
  out.push(`По командам: ${list.length}`);
  for (const c of list) {
    out.push(`  ${c.label} (${c.command})${c.descriptionOnly ? ' — только подписи и описания: поведение не меняется' : ''}`);
    if (!c.words.length) out.push('    словами модели не изменилось (изменения — в выражениях без подписи или вне текста книги, см. «План»)');
    for (const w of c.words) show(w, '    ');
    if (c.scenarios.length || c.differences.length)
      out.push(`    ${c.single ? 'Изменение в тексте модели у этой команды одно: различия ниже — при нём' : c.words.length > 1 ? `Изменений у этой команды ${c.words.length}: какое из них дало различие, сравнение не говорит` : 'Различия ниже'}`);
    for (const s of c.scenarios) out.push(`    сценарий ${s.scenario}${s.step ? ` (шаг ${s.step})` : ''}: ${s.text}`);
    if (c.differences.length) out.push(`    соседние входы: различий ${c.differences.length} (см. «Соседние входы»)`);
  }
  if (other.length) {
    out.push(`Вне команд: ${other.length}`);
    for (const w of other) show({ ...w, part: w.part === w.section ? w.section : `${w.section}: ${w.part}` }, '  ');
  }
  return out;
}
