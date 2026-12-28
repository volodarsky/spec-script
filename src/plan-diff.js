// Сравниваем планы из IR, не исполняя код из Git. В обеих моделях
// симулятор получает одни и те же сценарии и профиль текущего проекта.
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { parse } from '@marcbachmann/cel-js';
import { parseIR,         } from './lib.js';
import { migrationsOf,              } from './rel.js';
import { parse as parseYaml } from 'yaml';
import { visitAggregate } from './dependencies.js';
                                                   
                                              

const git = (...args          ) => execFileSync('git', args, {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
});

export function migrationFiles(commit        ) {
  const dir = migrationsOf().dir;
  const tracked = git('--literal-pathspecs', 'diff', '--relative', '--no-ext-diff', '--no-renames', '--name-only', '-z', commit, '--', dir);
  const added = git('--literal-pathspecs', 'ls-files', '--others', '--exclude-standard', '-z', '--', dir);
  return [...new Set((tracked + added).split('\0').filter(f => f.endsWith('.sql')))].sort();
}

export function baseSnapshot(base        ) {
  let commit        , text        ;
  try { commit = git('rev-parse', '--verify', '--end-of-options', `${base}^{commit}`).trim(); }
  catch { throw new Error(`не найдена ревизия Git «${base}» в этом репозитории`); }
  const path = 'out/model.ir.json';
  // :./ — относительно проекта, в том числе в монорепозитории.
  try { text = git('cat-file', 'blob', `${commit}:./${path}`); }
  catch { throw new Error(`в ${base} нет снимка ${path} для текущего проекта`); }
  try {
    const ir = parseIR(text, `${base}:${path}`);
    // aggregates: {} — модель до первого агрегата: база для его добавления
    if (!Array.isArray(ir.errors) || !object(ir.aggregates) ||
        Object.values(ir.aggregates).some(a => !a.fields?.[a.stateField]?.values || !Array.isArray(a.invariants)))
      throw new Error('неполный снимок модели');
    return { commit, ir };
  }
  catch (e) { throw new Error(`не удалось прочитать базовый снимок ${base}:${path}: ${(e         ).message}`); }
}

// сценарии базы: файлы spec/*.scenarios.yaml той ревизии (coverage --base)
export function baseScenarios(commit        )                                   {
  return git('ls-tree', '-z', '--name-only', commit, '--', 'spec/').split('\0').filter(f => f.endsWith('.scenarios.yaml')).sort()
    .map(path => ({ path, text: git('cat-file', 'blob', `${commit}:./${path}`) }));
}

// файл базы относительно проекта; нет в той ревизии — undefined
export function baseFile(commit        , path        )                     {
  try { return git('cat-file', 'blob', `${commit}:./${path}`); } catch { return; }
}
// SQL-дополнения базы: <каталог>/*.sql той ревизии
export function baseSqlFiles(commit        , dir        )                         {
  const names = git('--literal-pathspecs', 'ls-tree', '-z', '--name-only', commit, '--', `${dir}/`).split('\0').filter(f => f.endsWith('.sql')).sort();
  return Object.fromEntries(names.map(f => [f.slice(f.lastIndexOf('/') + 1), baseFile(commit, f) ]));
}

// профиль базы: таблицы, вход и префикс API той версии; нет файла — undefined, повреждён — ошибка с причиной
export function baseProfile(commit        )                      {
  let text        ;
  try { text = git('cat-file', 'blob', `${commit}:./profile.yaml`); } catch { return; }
  return parseYaml(text) ?? {};
}

                                                  
               
                                                                          
                                                                              
  

// выражение без позиций и пробелов: одинаковый смысл записи — одинаковая строка
export const canonicalExpr = (expr        ) => JSON.stringify(parse(expr).ast, (k, v) =>
  ['pos', 'start', 'end'].includes(k) ? undefined : typeof v === 'bigint' ? { int: String(v) } : v);
// Сравнение по структуре CEL без позиций. В отчёте остаётся читаемая
// запись выражения. Числа разных типов и порядок операций существенны.
export const comparablePlan = (ir    ) => comparable(ir);
function comparable(ir    ) {
  const { commandSources, checkSources, checkWritten, ...model } = structuredClone(ir);
  for (const a of Object.values(model.aggregates)) {
    visitAggregate(a, canonicalExpr);
    for (const rule of Object.values(a.rules ?? {})) rule.expr = canonicalExpr(rule.expr);
  }
  for (const rule of [...(model.notify ?? []), ...(model.unnotify ?? [])]) {
    if (rule.when) rule.when = canonicalExpr(rule.when);
    if (rule.key) rule.key = canonicalExpr(rule.key);
    if ('to' in rule) {
      rule.to = canonicalExpr(rule.to);
      rule.text = canonicalExpr(rule.text);
      if (rule.link) rule.link = canonicalExpr(rule.link);
    }
  }
  return model;
}

const object = (v         )                               => !!v && typeof v === 'object' && !Array.isArray(v);

// Какой элемент прежнего списка каким стал: порядок сохраняется, неизменённые находят друг друга, даже если список сдвинулся.
// Остальные — по сходству; правила уведомлений разных событий — разные правила. undefined — элемент убран или добавлен.
export function alignLists(a           , b           )                                             {
  const alike = (x         , y         )         => {
    if (isDeepStrictEqual(x, y)) return 10;
    if (!object(x) || !object(y)) return 0.01;
    if (x.event !== y.event) return -1;
    const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])];
    return 0.01 + keys.filter(k => isDeepStrictEqual(x[k], y[k])).length / keys.length;
  };
  const score = a.map(x => b.map(y => alike(x, y)));
  const best = Array.from({ length: a.length + 1 }, () => Array        (b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], score[i][j] + best[i + 1][j + 1]);
  const out                                             = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && score[i][j] >= 0 && best[i][j] === score[i][j] + best[i + 1][j + 1]) out.push([i++, j++]);
    else if (i < a.length && (j === b.length || best[i][j] === best[i + 1][j])) out.push([i++, undefined]);
    else out.push([undefined, j++]);
  }
  return out;
}

export function planDiff(before    , after    ) {
  const changes           = [];
  const original = (ir    , parts          ) => parts.reduce         ((x, key) =>
    object(x) ? x[key] : Array.isArray(x) ? x[Number(key)] : undefined, ir);
  // was — путь в прежней модели: номер элемента списка в ней может быть другим
  function compare(a         , b         , parts          , was = parts) {
    if (isDeepStrictEqual(a, b)) return;
    if (object(a) && object(b)) {
      for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
        if (!parts.length && ['_comment', 'exprSrc'].includes(key)) continue;
        compare(a[key], b[key], [...parts, key], [...was, key]);
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      // у проверок, веток и событий команды порядок — часть поведения: список той же длины сравнивается по местам
      const pairs = a.length !== b.length || ['notify', 'unnotify'].includes(parts[0]) ? alignLists(a, b) : a.map((_, i) => [i, i]         );
      for (const [i, j] of pairs) compare(i === undefined ? undefined : a[i], j === undefined ? undefined : b[j], [...parts, String(j ?? i)], [...was, String(i ?? j)]);
      return;
    }
    const [root, type, group, name, section, index, effect, field] = parts;
    const category = root === 'labels' || root === 'builtinErrorLabels' || root === 'docs' || (group === 'rules' && section === 'label') || (root === 'aggregates' && parts.at(-1) === 'name' && ['guards', 'branches'].includes(parts.at(-3) )) || group === 'read' && name === 'guardNames' ? 'description'
      : root === 'aggregates' && group === 'examples' ? 'sample' : 'plan';
    const command = root === 'aggregates' && group === 'commands' && name ? `${type}.${name}` : undefined;
    const model = b === undefined ? before : after;
    const source = command ? model.commandSources?.[command] : undefined;
    let location = source?.declaration;
    if (source && section === 'branches') {
      location = source.branches[Number(index)] ?? location;
      const branches = model.aggregates[type].commands[name].branches;
      if (effect === 'set' && source.effects?.[field] && branches.every(x => x.set?.[field] === branches[0].set?.[field]))
        location = source.effects[field];
      if (effect === 'creates' && source.creates?.[Number(field)]) location = source.creates[Number(field)];
    }
    changes.push({ category, path: parts.join('.'), kind: a === undefined ? 'added' : b === undefined ? 'removed' : 'changed',
      before: a === undefined ? undefined : original(before, was), after: b === undefined ? undefined : original(after, parts), command, location });
  }
  compare(comparable(before), comparable(after), []);
  return changes;
}

// Команды, у которых изменился план, без повторов. Агрегат или его команды, добавленные
// или удалённые целиком, — все их команды из той модели, где они есть.
export function changedCommands(before    , after    , changes          ) {
  const out = new Set        ();
  for (const c of changes) {
    if (c.category !== 'plan') continue;
    if (c.command) { out.add(c.command); continue; }
    const [root, type, group] = c.path.split('.');
    if (root !== 'aggregates' || !type || (group !== undefined && group !== 'commands')) continue;
    const agg = (c.kind === 'removed' ? before : after).aggregates[type] ?? before.aggregates[type];
    for (const name of Object.keys(agg?.commands ?? {})) out.add(`${type}.${name}`);
  }
  return [...out];
}

export function resultText(before         , after         ) {
  const outcome = (x         ) => object(x) && x.error ? `отказ ${x.error}` : object(x) && x.ensures ? `нарушено постусловие ${x.ensures}` : 'успех';
  if (outcome(before) !== outcome(after)) return `${outcome(before)} → ${outcome(after)}`;
  const fields           = [];
  function walk(a         , b         , path          ) {
    if (isDeepStrictEqual(a, b)) return;
    if (Array.isArray(a) && Array.isArray(b)) {
      for (let i = 0; i < Math.max(a.length, b.length); i++)
        walk(a[i], b[i], [...path.slice(0, -1), `${path.at(-1)}[${i}]`]);
    } else if (object(a) && object(b)) {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], [...path, k]);
    } else fields.push(`${path.join('.')}: ${JSON.stringify(a) ?? '—'} → ${JSON.stringify(b) ?? '—'}`);
  }
  walk(before, after, []);
  return fields.join('; ');
}

// ids — id сценариев или ключи наблюдений (observationKeys): у шага многошагового в итоге — step (D13)
// broken — нарушенные гарантии текущей модели (brokenGuarantees, F02): у изменения — guarantees (сообщения check)
export function compareRuns(ids                                                               , base                          , current                          ,
  broken                        = new Map()) {
  const changed                                                                                                = [];
  const skipped                                                        = [];
  for (const id of ids) {
    const { key, scenario, step } = typeof id === 'string' ? { key: id, scenario: id, step: undefined } : id;
    const at = step === undefined ? {} : { step };
    const a = base.get(key), b = current.get(key);
    if (!a || !b || 'reason' in a || 'reason' in b) {
      const why = (side        , x              ) => !x ? `${side}: нет результата` : 'reason' in x ? `${side}: ${x.reason}` : undefined;
      const reasons = [why('база', a), why('текущая модель', b)];
      skipped.push({ scenario, ...at, reason: reasons.filter(Boolean).join('; ') });
    } else if (!isDeepStrictEqual(a.input, b.input)) {
      // шаг после разошедшегося шага того же сценария: данные перед ним другие из-за него
      const prior = step === undefined ? undefined : changed.find(c => c.scenario === scenario && c.step !== undefined);
      skipped.push({ scenario, ...at, reason: prior ? `данные перед шагом другие: разошёлся шаг ${prior.step}` : 'различаются исходные данные или параметры' });
    } else if (!isDeepStrictEqual(a.result, b.result)) {
      changed.push({ scenario, ...at, before: a.result, after: b.result, ...(broken.get(key) ? { guarantees: broken.get(key) } : {}) });
    }
  }
  return { compared: ids.length - skipped.length, changed, skipped };
}

// версия для страницы diff (F04, D7): дата коммита, HEAD и незакоммиченные изменения проекта, дерево на GitHub
export function commitInfo(commit        ) {
  const date = git('show', '-s', '--format=%cI', commit).trim();
  let tree                    ;
  try {
    const url = git('remote', 'get-url', 'origin').trim();
    const m = /github\.com[:/]([^/]+)\/(.+?)(?:\.git)?$/.exec(url);
    const prefix = git('rev-parse', '--show-prefix').trim().replace(/\/$/, '');
    if (m) tree = `https://github.com/${m[1]}/${m[2]}/tree/${commit}${prefix ? `/${prefix}` : ''}`;
  } catch { /* нет origin */ }
  return { date, tree };
}
export function headInfo() {
  try {
    const commit = git('rev-parse', '--verify', 'HEAD').trim();
    const dirty = git('status', '--porcelain', '--', '.').split('\n').some(l => l.trim() && !/^\?\? /.test(l) || /^\?\? (tsp|spec)\//.test(l.trim()));
    return { commit, dirty, ...commitInfo(commit) };
  } catch { return { dirty: true }; }
}
