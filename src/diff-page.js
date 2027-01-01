// diff --page (F04, M4): автономная страница для человека — один HTML-файл, стиль книги (светлая и тёмная тема по
// системе), без сети и скриптов. Шапка — обе версии со ссылками (D7); сводка; по команде: что изменилось (словами
// модели, выражения — в раскрывающемся блоке), как изменилось поведение (сценарии — «Почему так» автора отдельно, D5;
// соседние входы), затронутые сценарии; только описания; вне команд; ограничения анализа (D6). Всё — из результата
// diff (того же, что --json): страница ничего не вычисляет.
                                                   
                                                                 
                                               
                                                 
import { meaningRows,              } from './diff-meaning.js';
import { artifactLines, operationsText, renameText, sqlText, SQL_LIMIT, KIND, celOf, excludedText, reachText, wayText,                                                                      } from './diff-structure.js';
                                                        

                                                                                                                     
                        
                                                                                                                              
                                                                                                     
                                                                                                        
                                                                       
                                                          
                                                                                 
                                       
                                           
  

export const esc = (s         ) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const CSS = `
:root{color-scheme:light dark;--bg:#fff;--fg:#192b42;--soft:#f5f8fc;--line:#dbe3eb;--cur:#dfedff;--link:#155fbd;--muted:#52647c;--was:#fdecec;--now:#e6f6ea}
@media(prefers-color-scheme:dark){:root{--bg:#0e151f;--fg:#ebf2fa;--soft:#141d29;--line:#303e4e;--cur:#203c5a;--link:#88bcff;--muted:#a6b6cc;--was:#3a1f24;--now:#1c3524}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:980px;margin:0 auto;padding:32px 5% 80px}a{color:var(--link)}
h1{font-size:1.7rem;margin:0 0 6px}h2{margin-top:2.2em;font-size:1.35rem}h3{font-size:1.05rem;margin:1.4em 0 .5em}
.sub,.muted{color:var(--muted);font-size:14px}table{border-collapse:collapse;width:100%;font-size:14px;margin:12px 0}
td,th{border:1px solid var(--line);padding:8px 10px;text-align:left;vertical-align:top}th{background:var(--soft);font-weight:600}
.card{border:1px solid var(--line);border-radius:14px;padding:18px 22px;margin:22px 0}
.summary{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0}.summary div{background:var(--soft);border:1px solid var(--line);border-radius:10px;padding:8px 14px}
.summary b{font-size:1.25rem;display:block}.was{background:var(--was)}.now{background:var(--now)}
.pair{display:grid;grid-template-columns:5.5em 1fr;gap:2px 10px;margin:4px 0 10px}.pair span{padding:2px 6px;border-radius:6px}
.note{border-left:3px solid var(--line);padding:4px 12px;color:var(--muted);font-size:14px;margin:10px 0}
.why{border-left:3px solid var(--link);padding:4px 12px;margin:8px 0;font-size:14px}.why b{font-weight:600}
summary{cursor:pointer;color:var(--link);font-size:14px}pre,code{font-size:13px}pre{white-space:pre-wrap;background:var(--soft);padding:10px;border-radius:8px}
nav{display:flex;flex-wrap:wrap;gap:6px 16px;margin:14px 0}.scroll{overflow-x:auto;overflow-wrap:break-word}
.tag{display:inline-block;padding:1px 8px;border-radius:6px;white-space:nowrap;border:1px solid var(--line)}
ul{padding-left:1.3em}li+li{margin-top:.3em}`;

export function versionRow(v         ) {
  const commit = v.commit ? (v.tree ? `<a href="${esc(v.tree)}">${esc(v.commit.slice(0, 10))}</a>` : `<code>${esc(v.commit.slice(0, 10))}</code>`) : '—';
  return `<tr><th>${esc(v.label)}</th><td><code>${esc(v.rev)}</code></td><td>${commit}${v.dirty ? ' + незакоммиченные изменения' : ''}</td><td>${esc(v.date ?? '—')}</td></tr>`;
}

function words(w             ) {
  const rows = [...w.before.map(s => `<span>было</span><span class="was">${esc(s)}</span>`), ...w.after.map(s => `<span>стало</span><span class="now">${esc(s)}</span>`)];
  return `<h3>${esc(w.part)}${w.order ? ' — изменился порядок' : ''}${w.money ? ` <span class="muted">(в рублях: ${esc(w.money)})</span>` : ''}</h3>` +
    (rows.length ? `<div class="pair">${rows.join('')}</div>` : '');
}

const tag = (k      ) => `<span class="tag ${k === 'added' ? 'now' : k === 'removed' ? 'was' : ''}">${KIND[k]}</span>`;
const table = (head          , rows            ) => `<div class="scroll"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></div>`;
const cell = (x                    , side               ) => (x === undefined ? '—' : `<span class="${side}">${esc(x)}</span>`);
const fieldRows = (fields               ) => table(['', 'Поле', 'Было', 'Стало'], fields.map(f => [tag(f.kind), `<code>${esc(f.field)}</code>`, cell(f.before, 'was'), cell(f.after, 'now')]));

// Переходы, таблицы, HTTP и события: готовые различия diff-structure.ts, ссылки — на примеры книги и «Ограничения анализа»
function structureHtml(s           , scLink                                       )           {
  const out           = [];
  const list = (xs                                 ) => {
    const items = xs.map(e => `<li>${scLink(e.id, e.step)}</li>`);
    return items.length > 3 ? `<details><summary>Примеры (${items.length})</summary><ul>${items.join('')}</ul></details>` : `<ul>${items.join('')}</ul>`;
  };
  // один сценарий прошёл ветку в разных ролях — один пример
  const unique = (xs           ) => [...new Map(xs.map(w => [`${w.scenario}.${w.step ?? ''}`, { id: w.scenario, step: w.step }])).values()];
  const none = '<a href="#limits-structure">нет примера</a>';
  const skipped = (reason        ) => out.push(`<p class="note">Не сравнивалось: ${esc(reason)}. <a href="#limits-structure">Ограничения</a>.</p>`);
  const t = s.transitions;
  out.push('<h2 id="transitions">Переходы</h2>');
  if (!t.changes.length && !t.statuses.length && !t.reordered.length && !t.reach.length) out.push('<p class="muted">Переходы и статусы не изменились.</p>');
  if (t.statuses.length) out.push(`<ul>${t.statuses.map(x => `<li>${tag(x.kind)} ${x.status ? 'статус' : 'агрегат'} ${esc(x.label)} <code>${esc(x.status ? `${x.aggregate}.${x.status}` : x.aggregate)}</code></li>`).join('')}</ul>`);
  if (t.changes.length) {
    const way = (w                 , other                 , side               ) => cell(w && wayText(w), side) + (w?.cel ? `<br><code>${esc(celOf(w, other))}</code>` : '') +
      (w?.excluded ? `<p class="muted">Анализ: ветка ${esc(excludedText(w.excluded))}</p>` : '');
    const side = (label        , xs            ) => (xs === undefined ? `<p class="muted">${label}: данных нет</p>` : `<p class="muted">${label}:</p>${xs.length ? list(unique(xs)) : none}`);
    out.push(table(['', 'Агрегат', 'Из статуса', 'Команда', 'Было', 'Стало', 'Примеры'], t.changes.map(c => [tag(c.kind), esc(c.aggregate), esc(c.fromLabel ?? 'создание записи'),
      `${esc(c.label)}<br><code>${esc(`${c.source}.${c.command}`)}</code>`, way(c.before, c.after, 'was'), way(c.after, c.before, 'now'),
      (c.before ? side('в базе', c.examples.before) : '') + (c.after ? side('сейчас', c.examples.after) : '')])));
  }
  if (t.reordered.length) out.push(`<p>Изменился порядок веток (выполняется первая подходящая): ${t.reordered.map(r => `<code>${esc(r.command)}</code>${r.from ? ` в статусе <code>${esc(r.from)}</code>` : ''}`).join(', ')}.</p>`);

  if (t.reach.length) out.push(`<h3>Какие ветки выполняются</h3><ul>${t.reach.map(r => `<li>${esc(reachText(r))}</li>`).join('')}</ul>`);

  out.push('<h2 id="schema">Таблицы</h2>');
  if ('skipped' in s.schema) skipped(s.schema.skipped);
  else if (!s.schema.tables.length && !s.schema.sql.length) out.push('<p class="muted">Таблицы, колонки, индексы и ограничения не изменились.</p>');
  else for (const x of s.schema.tables) out.push(`<section class="card"><h3>${tag(x.kind)} <code>${esc(x.table)}</code>${x.aggregate ? ` <span class="muted">${esc(x.aggregate)}</span>` : ''}</h3>${fieldRows(x.fields)}</section>`);

  if (!('skipped' in s.schema)) {
    if (s.schema.renames.length) out.push(`<h3>Возможные переименования</h3><ul>${s.schema.renames.map(r => `<li>${esc(renameText(r))}</li>`).join('')}</ul>`);
    if (s.schema.sql.length) out.push(`<h3>SQL-дополнения проекта</h3><p class="note">Анализ неполный: ${SQL_LIMIT}.</p><ul>${s.schema.sql.map(x =>
      `<li>${esc(sqlText(x))}<ul>${[...x.added.map(t => ['now', t]), ...x.removed.map(t => ['was', t])].map(([c, t]) => `<li><code class="${c}">${esc(t)}</code></li>`).join('')}</ul></li>`).join('')}</ul>`);
  }

  const contract = (id        , title        , c                                ) => {
    out.push(`<h2 id="${id}">${title}</h2>`);
    if ('skipped' in c) { skipped(c.skipped); return; }
    if (!c.operations.length && !c.fields.length && !c.breaking.length && !c.compatible.length) { out.push('<p class="muted">Контракт не изменился.</p>'); return; }
    if (c.breaking.length) out.push(`<h3>Несовместимо</h3><ul>${c.breaking.map(b => `<li>${esc(b)}</li>`).join('')}</ul>`);
    if (c.compatible.length) out.push(`<details><summary>Совместимо (${c.compatible.length})</summary><ul>${c.compatible.map(b => `<li>${esc(b)}</li>`).join('')}</ul></details>`);
    if (c.operations.length) out.push('<h3>Операции</h3>' + table(['', 'Операция', 'Примеры'], c.operations.map(o => [tag(o.kind), `<code>${esc(o.route)}</code>`, o.examples.length ? list(o.examples) : none])));
    for (const f of c.fields) out.push(`<section class="card"><h3>${esc(f.owner)}</h3>${fieldRows(f.fields)}` +
      (f.usedBy.length && f.usedBy[0] !== f.owner ? `<details><summary>Где используется (${f.usedBy.length})</summary><ul>${f.usedBy.map(u => `<li><code>${esc(u)}</code></li>`).join('')}</ul></details>` : '') +
      (f.examples.length ? list(f.examples) : `<p>${none}</p>`) + '</section>');
  };
  contract('http', 'HTTP API', s.http);
  contract('events', 'События', s.events);
  const [inputs, ...changes] = operationsText(s.operations);
  out.push(`<h2 id="inputs">${esc(inputs)}</h2>`);
  if (changes.length) out.push(`<ul>${changes.map(x => `<li>${esc(x.trim())}</li>`).join('')}</ul>`);
  if (s.artifacts.length) {
    out.push('<h2 id="artifacts">Выпущенные файлы</h2><p class="muted">Разделы выше сравнивают две модели одним генератором. Здесь — файлы из Git и рабочей копии, каждый записан генератором своей версии.</p>');
    out.push(`<ul>${s.artifacts.map(f => { const [head, ...rest] = artifactLines(f); return `<li>${esc(head)}${rest.length ? `<ul>${rest.map(r => `<li>${esc(r.trim())}</li>`).join('')}</ul>` : ''}</li>`; }).join('')}</ul>`);
  }
  return out;
}

export function diffPage(d          ) {
  const out           = [];
  const cmds = d.described.commands;
  const changedObs = cmds.reduce((n, c) => n + c.scenarios.length, 0), diffs = d.behavior?.differences.length ?? 0;
  const und = d.limits.undecided;
  const scLink = (id        , step         ) => {
    const t = d.scenarios.get(id)?.title;
    const name = `${esc(id)}${step ? ` (шаг ${step})` : ''}`;
    const anchor = `sc-${id.replace(/[^a-zA-Z0-9-]+/g, '-')}`;
    return `${d.book ? `<a href="${esc(d.book)}#${anchor}">${name}</a>` : name}${t ? ` — ${esc(t)}` : ''}`;
  };
  out.push(`<header><h1>Что изменилось в поведении</h1><div class="sub">${esc(d.project)} · specscript diff</div></header>`);
  out.push(`<table><tr><th>Версия</th><th>Ревизия</th><th>Коммит</th><th>Дата коммита</th></tr>${versionRow(d.base)}${versionRow(d.current)}</table>`);
  if (d.book) out.push(`<p class="muted">Книга текущей версии: <a href="${esc(d.book)}">сценарии</a>. Книгу базы страница не строит.</p>`);
  const behaviorCmds = cmds.filter(c => !c.descriptionOnly);
  out.push('<div class="summary">' + [
    [behaviorCmds.length, 'команд с изменённым планом'], [changedObs, 'различий в сценариях'], [d.behavior ? diffs : '—', 'различий на соседних входах'],
    [und.appeared.length + und.disappeared.length + und.both.length, '«не определено» в сценариях'], [d.limits.notCompared.length, 'не сравнено'],
    [cmds.filter(c => c.descriptionOnly).length, 'только описания'],
  ].map(([n, t]) => `<div><b>${esc(n)}</b>${esc(t)}</div>`).join('') + '</div>');
  out.push('<p class="note">Результат сравнения — прогоны обеих версий модели на одних входах. Причину изменения страница не выводит: '
    + 'пояснение «Почему так» — слова автора сценария, а не результат сравнения.</p>');
  if (d.described.error) out.push(`<p class="note">Словами модели: не удалось построить текст модели (${esc(d.described.error)}).</p>`);

  const mean = d.meaning;
  out.push('<h2 id="meaning">Права, смысл полей и события</h2>');
  if ('error' in mean) out.push(`<p class="note">Не сравнивалось: ${esc(mean.error)}.</p>`);
  else {
    const parts = meaningRows(mean).filter(s => s.rows.length);
    if (!parts.length) out.push('<p class="muted">Роли и условия доступа, вычисление полей и моменты публикации не изменились.</p>');
    for (const s of parts) out.push(`<h3>${esc(s.title)}</h3>` + table(['Что', 'Было', 'Стало', 'Подтверждение'], s.rows.map(r =>
      [`${esc(r.head)}${r.note ? `<p class="muted">${esc(r.note)}</p>` : ''}`, cell(r.before, 'was'), cell(r.after, 'now'), esc(r.seen)])));
  }
  const st = d.structure;
  if ('error' in st) out.push(`<p class="note">Переходы, таблицы и контракты не сравнивались: ${esc(st.error)}.</p>`);
  else {
    const count = (x                                ) => ('skipped' in x ? '—' : x.operations.length + x.fields.reduce((n, f) => n + f.fields.length, 0));
    out.push('<nav aria-label="Разделы"><a href="#meaning">Права и смысл</a>' + [['transitions', 'Переходы', st.transitions.changes.length + st.transitions.statuses.length + st.transitions.reordered.length + st.transitions.reach.length], ['schema', 'Таблицы', 'skipped' in st.schema ? '—' : st.schema.tables.length],
      ['http', 'HTTP API', count(st.http)], ['events', 'События', count(st.events)], ['commands', 'Команды', behaviorCmds.length]]
      .map(([id, t, n]) => `<a href="#${id}">${t}: ${n}</a>`).join('') + '<a href="#limits">Ограничения анализа</a></nav>');
    out.push(...structureHtml(st, scLink));
  }
  out.push('<h2 id="commands">Команды</h2>');
  if (!behaviorCmds.length) out.push('<p class="muted">Команд с изменённым планом нет.</p>');
  for (const c of behaviorCmds) {
    out.push(`<section class="card" id="cmd-${esc(c.command)}"><h2>${esc(c.label)} <span class="muted">${esc(c.command)}</span></h2>`);
    out.push('<h3>Что изменилось</h3>');
    if (!c.words.length) out.push('<p class="muted">Словами модели не изменилось — изменения в выражениях без подписи (см. выражения ниже).</p>');
    for (const w of c.words) out.push(words(w));
    // выражения команды и правил из её частей («правило <имя>»)
    const rules = c.words.map(w => /^правило (\S+)$/.exec(w.part)?.[1]).filter(Boolean).map(r => `aggregates.${c.command.split('.')[0]}.rules.${r}.`);
    const plan = d.changes.filter(x => x.category === 'plan' && (x.command === c.command || rules.some(r => x.path.startsWith(r))));
    if (plan.length) out.push(`<details><summary>Выражения модели (${plan.length})</summary><pre>${plan.map(x => `${esc(x.path)}\n  было:  ${esc(JSON.stringify(x.before) ?? '—')}\n  стало: ${esc(JSON.stringify(x.after) ?? '—')}`).join('\n')}</pre></details>`);
    out.push('<h3>Как изменилось поведение</h3>');
    if (c.scenarios.length || c.differences.length)
      out.push(`<p class="note">${c.single ? 'Изменение в тексте модели у этой команды одно — различия ниже получены при нём.'
        : c.words.length > 1 ? `Изменений у этой команды ${c.words.length}: какое из них дало различие, сравнение не говорит.` : 'Различия ниже — при изменениях этой команды.'}</p>`);
    else out.push(`<p class="muted">Различий не найдено ${d.behavior ? 'ни в сценариях, ни на соседних входах (выборка — см. ограничения)' : 'в сценариях (соседние входы не искали)'}.</p>`);
    for (const s of c.scenarios) {
      const why = d.scenarios.get(s.scenario)?.why;
      out.push(`<p>Сценарий ${scLink(s.scenario, s.step)}: <b>${esc(s.text)}</b></p>` + (why ? `<div class="why"><b>Почему так (автор сценария):</b> ${esc(why)}</div>` : ''));
    }
    for (const i of c.differences) {
      const x = d.behavior .differences[i];
      out.push(`<div><p>Соседний вход от ${scLink(x.scenario, x.flowStep)}${x.also ? ` <span class="muted">(ещё входов с этим различием: ${x.also})</span>` : ''}</p>` +
        `<ul>${x.input.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` +
        `<div class="pair"><span>база</span><span class="was">${esc(x.base.join(' → '))}</span><span>текущая</span><span class="now">${esc(x.current.join(' → '))}</span></div>` +
        `<p class="muted">Первое различие: ${esc(x.differ)}</p></div>`);
    }
    const rel = d.related.find(r => r.command === c.command);
    if (rel?.scenarios.length) out.push(`<details><summary>Затронутые сценарии (${rel.scenarios.length})</summary><ul>${rel.scenarios.map(s => `<li>${scLink(s.id, s.step)}</li>`).join('')}</ul></details>`);
    const impl = d.limits.impl.find(x => x.command === c.command);
    if (impl) out.push(`<p class="note">Часть результата задаёт код агента (impl/): ${esc([...impl.rules, ...impl.agentParams].join(', '))} — сравнение условное${impl.changedCalls.length ? '; изменённый вызов не проверен' : ''}.</p>`);
    out.push('</section>');
  }

  const descr = cmds.filter(c => c.descriptionOnly), labels = d.changes.filter(x => x.category === 'description');
  if (descr.length || labels.length) {
    out.push('<h2 id="descriptions">Только подписи и описания</h2><p class="muted">План модели не изменился — поведение то же.</p>');
    for (const c of descr) { out.push(`<section class="card"><h3>${esc(c.label)} <span class="muted">${esc(c.command)}</span></h3>`); for (const w of c.words) out.push(words(w)); out.push('</section>'); }
    if (labels.length) out.push(`<details><summary>Все изменённые подписи и описания (${labels.length})</summary><pre>${labels.map(x => `${esc(x.path)}: ${esc(JSON.stringify(x.before) ?? '—')} → ${esc(JSON.stringify(x.after) ?? '—')}`).join('\n')}</pre></details>`);
  }
  if (d.described.other.length) {
    out.push('<h2 id="other">Вне команд</h2>');
    for (const w of d.described.other) out.push(words({ ...w, part: w.part === w.section ? w.section : `${w.section}: ${w.part}` }));
  }
  if (d.migrations.length) out.push(`<p class="muted">Изменённые файлы миграций: ${d.migrations.map(esc).join(', ')}</p>`);

  const l = d.limits, li           = [];
  const named = (x                                     ) => scLink(x.scenario, x.step);
  if (und.appeared.length) li.push(`<li>«Не определено» стало в текущей версии: ${und.appeared.map(named).join(', ')}</li>`);
  if (und.disappeared.length) li.push(`<li>«Не определено» было только в базе (теперь определено): ${und.disappeared.map(named).join(', ')}</li>`);
  if (und.both.length) li.push(`<li>«Не определено» в обеих версиях: ${und.both.map(named).join(', ')}</li>`);
  if (und.neighbours?.appeared || und.neighbours?.disappeared) li.push(`<li>«Не определено» на соседних входах: стало ${und.neighbours.appeared}, перестало ${und.neighbours.disappeared} (различия — у команд)</li>`);
  for (const s of l.notCompared) li.push(`<li>Не сравнено ${named(s)}: ${s.after !== undefined ? `следствие шага ${s.after} — ` : ''}${esc(s.reason)}</li>`);
  for (const x of l.impl) li.push(`<li>${esc(x.command)}: ${esc([...x.rules.map(r => `ответ правила ${r}`), ...(x.agentParams.length ? [`эффект параметров ${x.agentParams.join(', ')}`] : [])].join(' и '))} задаёт код агента (impl/) — симулятор берёт ответ из сценария, сравнение условное${x.changedCalls.length ? '; изменён вызов — изменение не проверено' : ''}</li>`);
  li.push(l.sample ? (l.sample.tried ? `<li>Соседние входы — выборка: seed ${l.sample.seed}, до ${l.sample.budget} на сценарий, цепочки до ${l.sample.depth}, последовательностей ${l.sample.tried}. «Различий нет» не доказывает, что их нет.</li>` : '<li>Соседние входы не искали: план команд не изменился.</li>')
    : '<li>Соседние входы не искали (--inputs scenarios): сравнение только на входах сценариев.</li>');
  if (l.outside.length) li.push(`<li>Изменения вне команд соседними входами не проверялись: ${l.outside.map(p => `<code>${esc(p)}</code>`).join(', ')}</li>`);
  li.push('<li>Сравнивается модель (симулятор), не Go: сверка кода с моделью — specscript parity и explore --go.</li>');
  li.push('<li id="limits-structure">Переходы, таблицы и контракты: сравнивается то, что описано моделью и профилем. '
    + '«Нет примера» — ни один сценарий текущего набора не прошёл по этой ветке или не вызывает операцию; это не доказывает, что она недостижима. '
    + 'Примеры базы — те же текущие сценарии на прежней модели. Ветка с одновременно другим условием и другим результатом показана как удалённая и добавленная. '
    + 'Переименование — тоже удаление и добавление. SQL-дополнения проекта (storage/*.sql) сравниваются как текст операторов: что они меняют, не анализируется; миграции impl/, триггеры и права в сравнение не входят; у маршрута impl/ (@httpImpl) без описанного тела известны только путь, роли и ошибки.</li>');
  if (!('error' in st)) for (const n of st.transitions.notes) li.push(`<li>Примеры переходов: ${esc(n)}</li>`);
  out.push(`<h2 id="limits">Ограничения анализа</h2><ul>${li.join('')}</ul>`);
  return `<!DOCTYPE html>\n<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>Что изменилось — ${esc(d.project)}</title><style>${CSS}</style></head><body><main>\n${out.join('\n')}\n</main></body></html>\n`;
}
