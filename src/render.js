// YAML-сценарии -> Markdown для чтения: на бизнес-названиях из модели (@label), значения enum — названиями.
//   given: Invoice { status: Draft }  ->  Дано:   счёт «черновик»
//   when:  MarkOverdue by System      ->  Когда:  система — Отметить просрочку
//   then:  error NotIssued            ->  Тогда:  отказ «Не выставлен»
// Запуск: node src/render.ts  (после npm run ir; все spec/*.scenarios.yaml -> один out/scenarios.md с содержанием)

import { readdirSync, writeFileSync, rmSync } from 'node:fs';
import { loadIR, loadScenarios,                                     } from './lib.js';
import { labelOf, eventFieldLabel, valueText } from './labels.js';
import { scenarioNames, scAnchor } from './scenario-names.js';

const ir      = loadIR('out/model.ir.json');
const L = (key        , fallback         ) => labelOf(ir, key, fallback);

// поля через запятую: «название: значение»
const fieldsText = (data                         , label                       , type                    ) => {
  const parts = Object.entries(data).map(([k, v]) => `${label(k)}: ${valueText(ir, type(k), v)}`);
  return parts.length ? ` { ${parts.join(', ')} }` : '';
};

// агрегат: «счёт «черновик» { оплачено: 400 }» — статус отдельно, остальные поля в скобках
function aggText(type        , data                          = {}) {
  const a = ir.aggregates[type];
  if (!a) return type + fieldsText(data, k => k, () => undefined);
  const { [a.stateField]: status, ...rest } = data       ;
  const st = status !== undefined ? ` «${valueText(ir, a.fields[a.stateField], status)}»` : '';
  return L(type, type).toLowerCase() + st + fieldsText(rest, k => L(`${type}.${k}`, k), k => a.fields[k] ?? (a.derived?.[k] !== undefined ? { type: 'int' } : undefined));
}

// агрегат, к которому относится команда
const aggOf = (cmd        ) => Object.keys(ir.aggregates).find(an => ir.aggregates[an].commands[cmd]);

const pad = '\n        ';
const givenText = (s          ) => {
  const facts = Object.entries(s.given).flatMap(([t, list]) => list.map(d => aggText(t, d)));
  if (s.when) for (const [rule, result] of Object.entries(s.rules ?? {}))
    facts.push(`внешнее правило «${L(`rule.${rule}`, rule)}»: ${result ? 'выполнено' : 'не выполнено'}`);
  return facts.join(pad) || 'ничего';
};
const whenText = (s                 ) => {
  const an = aggOf(s.when.command), c = an ? ir.aggregates[an].commands[s.when.command] : undefined;
  const cmd = an ? L(`${an}.${s.when.command}`, s.when.command) : s.when.command;
  const args = fieldsText(s.when.args, k => (an ? L(`${an}.${s.when.command}.${k}`, k) : k), k => c?.params?.[k]);
  return `${L(`Actor.${s.when.actor}`, s.when.actor)}${s.when.as ? ` ${s.when.as}` : ''} — ${cmd}${s.when.on ? ` (${s.when.on})` : ''}${args}${s.when.at ? `, в ${s.when.at}` : ''}`;
};
const queryText = (s          ) => {
  const qv = s.query ;
  const an = Object.keys(ir.aggregates).find(a => ir.aggregates[a].views?.[qv.view]), v = an ? ir.aggregates[an].views[qv.view] : undefined;
  const args = fieldsText(qv.args, k => (an ? L(`${an}.${qv.view}.${k}`, k) : k), k => v?.params?.[k]);
  const sort = qv.sort?.split(',').map(part => {
    const key = part.trim(), field = key.replace(/^-/, '');
    return `${L(`${an}.${field}`, field)} ${key.startsWith('-') ? '↓' : '↑'}`;
  }).join(', ');
  const page = [sort ? `сортировка: ${sort}` : '', qv.after !== undefined ? `после ${qv.after}` : '',
    qv.limit !== undefined ? `не больше ${qv.limit}` : ''].filter(Boolean).join(', ');
  return `${L(`Actor.${qv.actor}`, qv.actor)}${qv.as ? ` ${qv.as}` : ''} ${qv.count ? 'считает' : 'смотрит'} «${an ? L(`${an}.${qv.view}`, qv.view) : qv.view}»${args}${page ? ` (${page})` : ''}${qv.at ? `, в ${qv.at}` : ''}`;
};
// элемент проекции или строка сводки: поля с @scale — с запятой (6000 -> "60,00"), остальное как записано
const itemText = (model                    , x     ) => {
  const fields = model ? ir.types[model] ?? {} : {};
  return JSON.stringify(x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, fields[k]?.scale ? valueText(ir, fields[k], v) : v])) : x);
};
const thenQueryText = (s          ) => {
  if ('error' in s.then) return `отказ «${L(s.then.error, s.then.error)}»`;
  const vw = Object.values     (ir.aggregates).map(a => a.views?.[s.query .view]).find(Boolean);
  if ('items' in s.then) return (s.then       ).items.length
    ? (s.then       ).items.map((x     , i        ) => `${i + 1}) ${itemText(vw?.projection?.model, x)}`).join(pad) : 'пусто';
  if ('count' in s.then) return `записей: ${s.then.count}`;
  if ('rows' in s.then) return (s.then       ).rows.length
    ? (s.then       ).rows.map((x     , i        ) => `${i + 1}) ${itemText(vw?.summary?.model, x)}`).join(pad) : 'пусто';
  const ids = (s.then       ).ids            , more = (s.then       ).more                       ;
  const an = Object.keys(ir.aggregates).find(a => ir.aggregates[a].views?.[s.query .view]);
  const tail = more === undefined ? '' : more ? '; дальше есть ещё' : '; дальше записей нет';
  return (ids.length ? `${an ? L(an, an).toLowerCase() : ''}: ${ids.join(', ')} (по порядку)` : 'пусто') + tail;
};
const readText = (s          ) => `${L(`Actor.${s.read .actor}`, s.read .actor)}${s.read .as ? ` ${s.read .as}` : ''} открывает ${L(s.read .type, s.read .type).toLowerCase()} ${s.read .id}${s.read .at ? `, в ${s.read .at}` : ''}`;
const thenText = (s          )         =>
  s.read ? ('error' in s.then ? `отказ «${L(s.then.error, s.then.error)}»` : aggText(s.read.type, (s.then       ).fields))
  : s.query ? thenQueryText(s) : 'error' in s.then
    ? `отказ «${L(s.then.error, s.then.error)}»`
    : [
        ...Object.entries((s.then       ).states                         ).flatMap(([t, list]) => list.map(d => aggText(t, d))),
        ...((s.then       ).created         ).map(c => `создан: ${aggText(c.type, c.data)}`),
        ...((s.then       ).events         ).map(e => `событие «${L(e.name, e.name)}»` +
          (e.data ? fieldsText(e.data, k => eventFieldLabel(ir, k), k => ir.events[e.name]?.[k]) : '')),
        ...(((s.then       ).notified                     )?.map(n => `уведомление ${n.to}: «${n.text}»${n.link ? ` → ${n.link}` : ''}`) ?? []),
        ...((s.then       ).notified?.length === 0 ? ['уведомлений нет'] : []),
        ...(((s.then       ).withdrawn                        )?.map(k => `снято уведомление ${k}`) ?? []),
      ].filter(Boolean).join(pad + '+ ');

// Все сценарии — один документ out/scenarios.md: файл сценариев — глава, раздел — подглава, сценарий — заголовок.
// Содержание в начале (главы и разделы), в начале главы — её сценарии; номера — как в заголовках.
// Якорь сценария — sc-<id> (по нему ссылается out/model.md), поэтому id сценариев уникальны во всех файлах.
const isReject = (s          ) => 'error' in s.then;
const register = scenarioNames();
const files = readdirSync('spec').filter(f => f.endsWith('.scenarios.yaml')).sort()
  .map(f => ({ src: `spec/${f}`, file: loadScenarios(`spec/${f}`, undefined, register) }));
const count = (xs            ) => { const bad = xs.filter(isReject).length; return `${xs.length}${bad ? `, из них отказов ${bad}` : ''}`; };
const toc           = [], body           = [];
files.forEach(({ src, file }, fi) => {
  const ch = `${fi + 1}`, chId = `ch-${src.slice(5).replace(/\.scenarios\.yaml$/, '').replace(/[^a-zA-Z0-9-]+/g, '-')}`;
  toc.push(`- [${ch}. ${file.title}](#${chId}) (${count(file.scenarios)})`);
  body.push(`<a id="${chId}"></a>\n\n## ${ch}. ${file.title}`, `*Источник: \`${src}\`*`);
  if (file.intro) body.push(file.intro.trim());
  const secs = Object.entries(file.sections).map(([key, sec]) => ({ key, sec, items: file.scenarios.filter(s => s.section === key) })).filter(x => x.items.length);
  // содержание главы: разделы и их сценарии
  body.push(secs.map(({ sec, items }, si) => `- **${ch}.${si + 1}. ${sec.title}**\n` +
    items.map((s, i) => `   - [${ch}.${si + 1}.${i + 1}. ${s.title}](#${scAnchor(s.id)})${isReject(s) ? ` — отказ «${L((s.then       ).error, (s.then       ).error)}»` : ''}`).join('\n')).join('\n'));
  secs.forEach(({ key, sec, items }, si) => {
    const sn = `${ch}.${si + 1}`, secId = `${chId}-${key.replace(/[^a-zA-Z0-9-]+/g, '-')}`;
    toc.push(`   - [${sn}. ${sec.title}](#${secId}) (${count(items)})`);
    body.push(`<a id="${secId}"></a>\n\n### ${sn}. ${sec.title}`);
    if (sec.text) body.push(sec.text.trim());
    items.forEach((s, i) => {
      body.push(`<a id="${scAnchor(s.id)}"></a>\n\n#### ${sn}.${i + 1}. ${s.title}${isReject(s) ? ' · отказ' : ''}`);
      if (s.why) body.push(`*Почему:* ${s.why}`);
      body.push(['```', `Дано:   ${givenText(s)}`, `Когда:  ${s.read ? readText(s) : s.query ? queryText(s) : whenText(s                   )}`, `Тогда:  ${thenText(s)}`, '```'].join('\n'));
    });
    body.push('[↑ к содержанию](#содержание)');
  });
});
const all = files.flatMap(f => f.file.scenarios);
const out = [
  `<!-- Сгенерировано из spec/*.scenarios.yaml и модели (названия — @label). Не редактировать. -->`,
  '# Сценарии',
  `Бизнес-сценарии — источник истины для поведения: ${count(all)}. Каждый — «Дано / Когда / Тогда»; ` +
  'по ним проверяются симулятор модели и сгенерированный код. Описание модели — [model.md](model.md).',
  '<a id="содержание"></a>\n\n## Содержание', toc.join('\n'), ...body,
];
// прежние файлы по одному на spec/*.scenarios.yaml — больше не пишутся
for (const f of readdirSync('out').filter(f => f.endsWith('.scenarios.md'))) rmSync(`out/${f}`);
writeFileSync('out/scenarios.md', out.join('\n\n') + '\n');
console.log(`Записано: out/scenarios.md (сценариев: ${all.length})`);
