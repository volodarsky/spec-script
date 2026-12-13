// Раскладка сгенерированного пакета domain по папкам: генераторы собирают код одного пакета domain (как раньше),
// здесь объявления расходятся по пакетам (в Go папка — пакет):
//   domain/core/        типы, перечисления, ошибки, порты, проверки инвариантов, образцы — и Base: общая часть Service
//                       (транзакции, id, время, журнал, уведомления); Internal — вызовы между агрегатами
//   domain/<агрегаты>/  команды, представления, чтение и allowed агрегата — методы <Агрегат>Service (встраивает *Base)
//   domain/dict/        то же для всех справочников (DictService)
//   domain/             Service — встраивает Base и сервисы агрегатов (их методы — методы Service), хранилище в памяти,
//                       псевдонимы типов и значений core: в impl/, pg, api по-прежнему domain.KnoCase, domain.Err…, svc.TakeInWork
// Из пакета агрегата: core — точечным импортом (имена как были), команды других агрегатов — через s.In (Internal),
// иначе пакеты агрегатов импортировали бы друг друга по кругу.

import { goCode, mapGoCode } from './go-code.js';

                                                                                                              
                                           

const KEYWORDS = new Set('break default func interface select case defer go map struct chan else goto package switch const fallthrough if range type continue for import return var'.split(' '));
const cap = (s        ) => s[0].toUpperCase() + s.slice(1);

// объявления верхнего уровня: с ключевого слова в начале строки; комментарий вплотную над ним — его.
// Объявление закрыто строкой `}` или `)` в начале строки (или оно в одну строку); дальше до следующего — его же хвост.
function decls(body        )         {
  const lines = body.replace(/^package \w+\n\n/, '').split('\n');
  const out         = [];
  let cur           = [], pending           = [], closed = true;
  const start = (l        ) => /^(func|type|var|const) /.test(l);
  const flush = () => {
    if (!cur.length) return;
    const text = cur.join('\n').replace(/\n+$/, '') + '\n';
    const head = cur.find(l => start(l)) ;
    let m                         ;
    if ((m = /^func \((\w+) \*?(\w+)\) (\w+)/.exec(head))) out.push({ text, kind: 'method', recv: m[2], name: m[3] });
    else if ((m = /^func (\w+)/.exec(head))) out.push({ text, kind: 'func', name: m[1] });
    else if ((m = /^type (\w+)/.exec(head))) out.push({ text, kind: 'type', name: m[1] });
    else if ((m = /^(var|const) (\(|\w+)/.exec(head))) out.push({ text, kind: m[1]                   , name: m[2] === '(' ? '' : m[2] });
    cur = [];
  };
  for (const l of lines) {
    if (start(l)) { flush(); cur = [...pending, l]; pending = []; closed = !/[{(]$/.test(l); continue; }
    if (cur.length && !closed) { cur.push(l); if (/^[})]/.test(l)) closed = true; continue; }
    if (/^\/\//.test(l)) { pending.push(l); continue; }
    if (!l.trim()) { pending = []; continue; }
    if (cur.length) { cur.push(...pending, l); pending = []; }
  }
  flush();
  return out;
}
// имена, которые объявление вводит в пакет (const и var списком — каждое)
function names(d      )           {
  if (d.kind === 'method') return [];
  if (d.name) return [d.name];
  return d.text.split('\n').map(l => /^\t(\w+)\b/.exec(l)?.[1]).filter((x)              => !!x && x !== '_');
}

export function splitDomain(files                        , opts                                                                                                                  )                         {
  // папка агрегата — его имя строчными (knocase); ключевое слово Go или занятое имя — во множественном числе (case -> cases)
  const pkgOf = (agg        ) => {
    if (opts.dicts.includes(agg)) return 'dict';
    const p = agg.toLowerCase();
    return KEYWORDS.has(p) || p === 'core' || p === 'dict' ? opts.plural(agg).toLowerCase() : p;
  };
  const recvOf = (pkg        ) => (pkg === 'dict' ? 'DictService' : `${cap(opts.aggs.find(a => pkgOf(a) === pkg) )}Service`);
  const seen = new Map                ();   // два агрегата в одну папку (Case и Cases) — ошибка
  for (const a of opts.aggs) { const p = pkgOf(a); if (p !== 'dict' && seen.has(p)) throw new Error(`пакет Go ${p}: и ${seen.get(p)}, и ${a}`); seen.set(p, a); }
  const fileAgg = new Map                ();   // domain/zz_<агрегат>.go -> агрегат
  const lowerName = (a        ) => a[0].toLowerCase() + a.slice(1);
  for (const a of opts.aggs) if (!opts.dicts.includes(a)) fileAgg.set(`domain/zz_${lowerName(a)}.go`, a);

  // в папке агрегата: команды, представления (со страницами и счётчиками), чтение и allowed
  const fileInAgg = (agg        , d      ) => {
    const vs = opts.views[agg] ?? [];
    const n = d.name;
    const views = (v        ) => [v, `${v}Count`, `${v}All`, `cmp${v}`, `cmp${v}By`, `${v}Cursor`, `${v}SortValue`, `${v}Sortable`,
      `${lowerName(v)}After`, `${lowerName(v)}SortPtr`, `${lowerName(v)}Default`, `${lowerName(v)}CursorBy`];
    if (vs.some(v => views(v).includes(n))) return 'zz_views.go';
    if ([`Read${agg}`, `Allowed${agg}`, `Get${agg}`].includes(n)) return 'zz_read.go';
    return 'zz_commands.go';
  };
  const out                         = {};
  const placed                           = [];
  for (const [path, body] of Object.entries(files)) {
    if (!path.startsWith('domain/') || path.includes('/', 'domain/'.length)) { out[path] = body; continue; }
    const base = path.slice('domain/'.length);
    if (base === 'zz_memstore.go') { out[path] = body; continue; }   // хранилище в памяти — в domain (через псевдонимы)
    const isDict = base === 'zz_dictionaries.go';
    // справочники — разделами по справочнику (// ---------- Имя ----------)
    const sections                                 = isDict
      ? body.split(/^\/\/ ---------- (\w+) ----------$/m).slice(1).reduce((acc                    , x, i, xs) => (i % 2 ? acc : [...acc, [x, xs[i + 1]]                    ]), [])
      : [[fileAgg.get(path), body]];
    for (const [agg, text] of sections) for (const d of decls(text)) {
      const logic = !!agg && ((d.kind === 'method' && d.recv === 'Service') || (d.kind === 'func' && !/^(check|Sample|mustJSON)/.test(d.name)));
      const pkg = logic ? pkgOf(agg ) : 'core';
      placed.push({ d, at: { pkg, file: pkg === 'core' ? base : isDict ? `zz_${lowerName(agg )}.go` : fileInAgg(agg , d) } });
    }
  }

  // методы Service: где объявлен (Base — core)
  const methodPkg = new Map                ();
  for (const { d, at } of placed) if (d.kind === 'method' && d.recv === 'Service') methodPkg.set(d.name, at.pkg);
  // строчные имена core, нужные снаружи core (пакеты агрегатов, domain), — с заглавной
  const coreLower = new Set(placed.filter(p => p.at.pkg === 'core').flatMap(p => names(p.d)).filter(n => /^[a-z]/.test(n)));
  const outside = goCode([...placed.filter(p => p.at.pkg !== 'core').map(p => p.d.text), files['domain/zz_memstore.go'] ?? ''].join('\n'));
  const exportCore = new Map([...coreLower].filter(n => new RegExp(`(?<![\\w.])${n}\\b`).test(outside)).map(n => [n, cap(n)]));
  // Base: поля и служебные методы Service — с заглавной (их видят пакеты агрегатов)
  const BASE                     = [[/\bs\.uow\b/g, 's.UOW'], [/\bs\.ids\b/g, 's.IDs'], [/\bs\.fx\b/g, 's.Fx'], [/\bs\.clock\b/g, 's.Clock'],
    [/\bs\.now\(\)/g, 's.NowMoment()'], [/\bs\.notify\(/g, 's.Notify('], [/\bs\.refused\(/g, 's.Refused(']];
  const BASE_DEF                         = { now: 'NowMoment', notify: 'Notify', refused: 'Refused' };

  // вызовы методов Service из другого пакета — через s.In (Internal); строчные — с заглавной и суффиксом Tx
  const txName = (n        ) => (/^[a-z]/.test(n) ? `${cap(n)}Tx` : n);
  const internal = new Map                ();   // имя в Internal -> сигнатура
  const crossCalled = new Set        ();
  for (const { d, at } of placed) {
    if (at.pkg === 'core') continue;
    for (const m of goCode(d.text).matchAll(/\bs\.(\w+)\(/g)) {
      const owner = methodPkg.get(m[1]);
      if (owner && owner !== 'core' && owner !== at.pkg) crossCalled.add(m[1]);
    }
  }
  const rename = (text        , pkg        ) => {
    for (const [re, to] of BASE) text = text.replace(re, to);
    for (const [from, to] of exportCore) text = text.replace(new RegExp(`(?<![\\w.])${from}\\b`, 'g'), to);
    text = text.replace(/\bs\.(\w+)\(/g, (all, n) => {
      const owner = methodPkg.get(n);
      if (!owner || owner === 'core') return all;
      if (owner !== pkg) return `s.In.${txName(n)}(`;
      return crossCalled.has(n) ? `s.${txName(n)}(` : all;
    });
    return text;
  };

  const byFile = new Map                  ();
  const push = (key        , text        ) => { if (!byFile.has(key)) byFile.set(key, []); byFile.get(key) .push(text); };
  for (const { d, at } of placed) {
    let text = mapGoCode(d.text, code => rename(code, at.pkg));
    if (d.kind === 'method' && d.recv === 'Service') {
      if (at.pkg === 'core') {
        text = text.replace(/^func \(s \*Service\) (\w+)/m, (_, n) => `func (s *Base) ${BASE_DEF[n] ?? exportCore.get(n) ?? n}`);
      } else {
        const n = crossCalled.has(d.name) ? txName(d.name) : d.name;
        text = text.replace(/^func \(s \*Service\) \w+/m, `func (s *${recvOf(at.pkg)}) ${n}`);
        if (crossCalled.has(d.name)) internal.set(n, /^func \(s \*\w+\) (\w+\(.*\)[^{]*) \{$/m.exec(text) [1].replace(/\s+$/, ''));
      }
    }
    if (at.pkg === 'core' && d.kind === 'type' && d.name === 'Service') text = BASE_STRUCT;
    if (at.pkg === 'core' && d.kind === 'func' && d.name === 'NewService')
      text = `// NewBase — общая часть сервиса; In задаёт NewService пакета domain.\nfunc NewBase(uow UnitOfWork, ids ${'specrt'}.IDs, fx Effects) *Base {\n\treturn &Base{UOW: uow, IDs: ids, Fx: fx}\n}\n`;
    push(`${at.pkg}/${at.file}`, text);
  }
  if (internal.size) push('core/zz_internal.go', `// Internal — команды агрегатов, которые вызывают другие агрегаты (invokes, creates): реализует Service пакета domain.\n` +
    `type Internal interface {\n${[...internal].sort(([a], [b]) => a.localeCompare(b)).map(([, sig]) => `\t${sig}`).join('\n')}\n}\n`);
  else push('core/zz_internal.go', `// Internal — команды агрегатов, которые вызывают другие агрегаты: здесь таких нет.\ntype Internal interface{}\n`);

  // файлы пакетов
  const pkgs = new Set        ();
  for (const [key, parts] of byFile) {
    const [pkg, file] = key.split('/');
    pkgs.add(pkg);
    const head = `package ${pkg}\n\n` + (pkg === 'core' ? '' : `import . "${opts.mod}/domain/core"\n\n`);
    const recv = pkg === 'core' ? '' : `// ${recvOf(pkg)} — ${pkg === 'dict' ? 'справочники' : `агрегат ${opts.aggs.find(a => pkgOf(a) === pkg)}`}: команды, представления, чтение (методы Service пакета domain).\ntype ${recvOf(pkg)} struct {\n\t*Base\n}\n\n`;
    const first = ![...byFile.keys()].some(k => k.startsWith(pkg + '/') && k < key);
    out[`domain/${pkg}/${file}`] = head + (first ? recv : '') + parts.join('\n');
  }

  // domain: Service и псевдонимы
  const aggPkgs = [...pkgs].filter(p => p !== 'core').sort();
  out['domain/zz_service.go'] = `package domain\n\nimport (\n\t"${opts.mod}/domain/core"\n${aggPkgs.map(p => `\t"${opts.mod}/domain/${p}"`).join('\n')}\n)\n\n` +
    `// Service — сервис модели: общая часть (core.Base) и сервисы агрегатов; их методы — методы Service.\n` +
    `type Service struct {\n\t*core.Base\n${aggPkgs.map(p => `\t${p}.${recvOf(p)}`).join('\n')}\n}\n\n` +
    `func NewService(uow UnitOfWork, ids specrt.IDs, fx Effects) *Service {\n\tb := core.NewBase(uow, ids, fx)\n` +
    `\ts := &Service{Base: b${aggPkgs.map(p => `, ${recvOf(p)}: ${p}.${recvOf(p)}{Base: b}`).join('')}}\n\tb.In = s\n\treturn s\n}\n`;
  const coreNames = placed.filter(p => p.at.pkg === 'core').flatMap(p => names(p.d).map(n => [exportCore.get(n) ?? n, p.d.kind]         ))
    .filter(([n]) => /^[A-Z]/.test(n) && n !== 'NewService' && n !== 'Service');   // Service в domain — свой, Base — в core
  const aggFuncs = placed.filter(p => p.at.pkg !== 'core' && p.d.kind === 'func' && /^[A-Z]/.test(p.d.name)).map(p => [p.d.name, p.at.pkg]         );
  const line = ([n, k]                           ) => k === 'type' ? `type ${n} = core.${n}` : k === 'const' ? `const ${n} = core.${n}` : `var ${n} = core.${n}`;
  out['domain/zz_aliases.go'] = `package domain\n\nimport (\n\t"${opts.mod}/domain/core"\n${[...new Set(aggFuncs.map(([, p]) => p))].sort().map(p => `\t"${opts.mod}/domain/${p}"`).join('\n')}\n)\n\n` +
    `// Имена core и пакетов агрегатов — в пакете domain: impl/, pg, api и тесты пишут их, как раньше, без core.\n` +
    [...new Map(coreNames.map(x => [x[0], x])).values()].sort(([a], [b]) => a.localeCompare(b)).map(line).join('\n') + '\n' +
    aggFuncs.sort(([a], [b]) => a.localeCompare(b)).map(([n, p]) => `var ${n} = ${p}.${n}`).join('\n') + '\n';
  return out;
}

// общая часть сервиса: то, что раньше было полями Service
const BASE_STRUCT = `// Base — общая часть сервиса: транзакции, id, внешние эффекты, часы. In — команды агрегатов для вызова из другого агрегата.
type Base struct {
	UOW   UnitOfWork
	IDs   specrt.IDs
	Fx    Effects
	Clock func() time.Time // часы сервиса: время команды и запроса (now); nil — системные
	In    Internal
}
`;

// Файл пакета (pg, api) — по агрегатам: объявление принадлежит агрегату, если в его имени (или в имени типа-получателя) —
// имя агрегата, его команды или представления (в начале слова CamelCase; самое длинное). Справочники — одним файлом,
// остальное — в общем файле. Пакет тот же: имена и импорты не меняются (импорты чистит генератор пакета).
export function splitByAggregate(body        , opts                           )                         {
  const m = /^package \w+\n\n(?:import \([\s\S]*?\n\)\n\n|import [^\n]+\n\n)*/.exec(body) ;
  const head = m[0];
  const tokens                     = [];   // имя -> агрегат
  for (const [a, x] of Object.entries     (opts.ir.aggregates)) {
    for (const t of [a, ...Object.keys(x.commands ?? {}), ...Object.keys(x.views ?? {})]) tokens.push([t, a], [t[0].toLowerCase() + t.slice(1), a]);
  }
  tokens.sort((p, q) => q[0].length - p[0].length);
  const owner = (id        )                     => {
    for (const [t, a] of tokens) {
      const i = id.indexOf(t);
      if (i < 0) continue;
      const end = i + t.length;
      if ((i === 0 || /[A-Z]/.test(t[0])) && (end === id.length || /[A-Z0-9_]/.test(id[end]))) return a;
    }
    return undefined;
  };
  const parts = new Map                  ();
  for (const d of decls(body)) {
    const a = (d.recv && owner(d.recv)) || owner(d.name);
    const key = !a ? opts.file : opts.ir.aggregates[a].dictionary ? 'zz_dictionaries.go' : `zz_${a[0].toLowerCase() + a.slice(1)}.go`;
    if (!parts.has(key)) parts.set(key, []);
    parts.get(key) .push(d.text);
  }
  const out                         = {};
  for (const [k, ps] of parts) out[k] = (out[k] ? '' : head) + ps.join('\n');
  return out;
}

// два файла одного пакета — в один: импорты — объединением (лишние уберёт генератор пакета)
export function mergeGo(a                    , b        )         {
  if (!a) return b;
  const imp = (x        ) => (/^import \(\n([\s\S]*?)\n\)/m.exec(x)?.[1] ?? '').split('\n').filter(l => l.trim());
  const bodyOf = (x        ) => x.replace(/^package \w+\n\n(?:import \([\s\S]*?\n\)\n\n)?/, '');
  const pkg = /^package \w+/.exec(a) [0];
  const lines = [...new Set([...imp(a), ...imp(b)])].sort();
  return `${pkg}\n\n${lines.length ? `import (\n${lines.join('\n')}\n)\n\n` : ''}${bodyOf(a)}\n${bodyOf(b)}`;
}
