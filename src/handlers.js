// Ручные обработчики (profile.yaml: handlers) — какой код вне модели отвечает на событие или команду и что он меняет.
// Сведения для impact: на генерацию и поведение не влияют. Устаревшая запись — ошибка: событие, команда, поле или файл
// исчезли, а раздел о них ещё говорит. Что код делает на самом деле, инструменты не проверяют.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize } from 'node:path';
                                   

                                                                                                        
const KEYS = ['on', 'file', 'changes', 'calls', 'note'];
// «Агрегат.поле» — поле модели (проверяется); остальное — внешний эффект словами
const FIELD = /^[A-Z]\w*\.\w+$/;

export function checkHandlers(ir    , list         , root = '.')            {
  if (list === undefined) return [];
  if (!Array.isArray(list)) throw new Error('handlers: нужен список записей { on, file, changes, calls, note }');
  const seen = new Set        (), problems           = [];
  const bad = (i        , text        ) => { problems.push(`handlers[${i}]: ${text}`); };
  list.forEach((h     , i) => {
    if (h === null || typeof h !== 'object' || Array.isArray(h)) return bad(i, 'нужна запись { on, file, changes, calls, note }');
    for (const k of Object.keys(h)) if (!KEYS.includes(k)) bad(i, `нет такой настройки «${k}» (есть: ${KEYS.join(', ')})`);
    const isCommand = (v        ) => { const [t, c, more] = v.split('.'); return more === undefined && Object.hasOwn(ir.aggregates, t) && Object.hasOwn(ir.aggregates[t].commands, c ?? ''); };
    const text = (v         )              => typeof v === 'string' && !!v.trim();
    if (!text(h.on)) bad(i, 'on — событие (InvoicePaid) или команда (Invoice.Pay)');
    else {
      const known = h.on.includes('.') ? isCommand(h.on) : Object.hasOwn(ir.events ?? {}, h.on);
      if (!known) bad(i, `${h.on.includes('.') ? 'нет команды' : 'нет события'} ${h.on}`);
    }
    if (!text(h.file)) bad(i, 'file — файл обработчика относительно проекта');
    else if (isAbsolute(h.file) || normalize(h.file).startsWith('..')) bad(i, `file: ${h.file} — путь относительно проекта, внутри него`);
    else if (!existsSync(join(root, h.file)) || !statSync(join(root, h.file)).isFile()) bad(i, `нет файла ${h.file}`);
    if (h.note !== undefined && !text(h.note)) bad(i, 'note — текст');
    if (h.changes !== undefined) {
      if (!Array.isArray(h.changes) || !h.changes.length || !h.changes.every(text)) bad(i, 'changes — непустой список: поля (Invoice.paid) или внешние эффекты словами');
      else for (const c of h.changes) if (FIELD.test(c)) {
        const [type, field] = c.split('.');
        if (!Object.hasOwn(ir.aggregates, type) || !Object.hasOwn(ir.aggregates[type].fields, field)) bad(i, `changes: нет поля ${c}`);
      }
    }
    // команды, которые код выполняет в ответ: по ним routes строит процесс, а impact находит обработчик
    if (h.calls !== undefined) {
      if (!Array.isArray(h.calls) || !h.calls.length || !h.calls.every(text)) bad(i, 'calls — непустой список команд (Invoice.Pay)');
      else for (const c of h.calls) if (!isCommand(c)) bad(i, `calls: нет команды ${c}`);
    }
    const key = `${h.on}|${typeof h.file === 'string' ? normalize(h.file) : ''}`;
    if (seen.has(key)) bad(i, `${h.on} и ${h.file} уже записаны`);
    seen.add(key);
  });
  if (problems.length) throw new Error(problems.join('\n'));
  return list             ;
}

// Копия проекта для проверки (migrate strict, переименование) — без Go; файлы обработчиков нужны checkHandlers.
// Чего нет или что вне проекта — не копируется: об этом скажет сама проверка.
export function copyHandlerFiles(list         , from        , to        ) {
  for (const h of Array.isArray(list) ? list : []) {
    if (typeof h?.file !== 'string' || isAbsolute(h.file) || normalize(h.file).startsWith('..')) continue;
    const source = join(from, h.file), target = join(to, h.file);
    if (!existsSync(source) || !statSync(source).isFile() || existsSync(target)) continue;
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
  }
}
