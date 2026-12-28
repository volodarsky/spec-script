// Что изменилось с базовой ревизии (e2e --affected): снимок, профиль, сценарии и файлы — из Git и рабочей копии.
// Код из Git не исполняется. Здесь чтение, решение — в e2e-affected.ts.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, relative, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checksOf, loadScenarioSet, observationKeys, simulate,                      } from './check.js';
import { reportFor } from './diagnostics.js';
import { artifactsOf } from './artifacts.js';
import { affected,                                           } from './e2e-affected.js';
                                                 
import { graph } from './impact.js';
import { fingerprint, MARK, scenariosHash } from './generation.js';
import { resolveScenarioIds,         } from './lib.js';
import { baseFile, baseProfile, baseScenarios, baseSnapshot, compareRuns, resultText } from './plan-diff.js';
import { goPath, migrationsOf, sqlDirOf,              } from './rel.js';

const git = (...a          ) => execFileSync('git', ['--literal-pathspecs', ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const list = (s        ) => s.split('\0').filter(Boolean);
// изменённые, удалённые и новые файлы каталога; пути — от него
function changedFiles(commit        , dir = '.')           {
  const at = { cwd: dir, encoding: 'utf8'         , maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe']                               };
  return [...new Set([...list(execFileSync('git', ['diff', '--relative', '--no-ext-diff', '--no-renames', '--name-only', '-z', commit, '--', '.'], at)),
    ...list(execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z', '--', '.'], at))])].sort();
}
// Инструменты: версия и зависимости проекта; если они лежат в том же репозитории — ещё и их файлы
function toolsChange(commit        , files          )           {
  const out           = [], deps = (s         ) => { const p = JSON.parse(s ?? '{}'); return [p.dependencies, p.devDependencies, p.overrides]; };
  if (files.includes('package.json')) {
    let same = false;
    try { same = isDeepStrictEqual(deps(baseFile(commit, 'package.json')), deps(existsSync('package.json') ? readFileSync('package.json', 'utf8') : undefined)); } catch { /* не читается — изменился */ }
    if (!same) out.push('package.json: зависимости или инструменты');
  }
  const tools = process.env.SPEC_TOOLS && realpathSync(process.env.SPEC_TOOLS), root = realpathSync(git('rev-parse', '--show-toplevel').trim());
  if (tools && tools.startsWith(root + sep) && !relative(root, tools).split(sep).includes('node_modules')) {
    const used = changedFiles(commit, tools).filter(f => /^(src|bin|runtime|templates|tsp)\/|^package(-lock)?\.json$/.test(f) && !/\.(test|suite)\.ts$|_test\.go$|testdata\/|\.md$/.test(f));
    if (used.length) out.push(`инструменты SpecScript: ${used.slice(0, 3).join(', ')}${used.length > 3 ? ` и ещё ${used.length - 3}` : ''}`);
  }
  return out;
}

// код без комментариев; словарь подписей и тесты из сценариев не считаются: от них поведение сервера не зависит
const code = (s         ) => s === undefined ? '' : s.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');
                                                                                                                 
export function affectedSince(base        , now     )                                              {
  let commit        ;
  try { commit = git('rev-parse', '--verify', '--end-of-options', `${base}^{commit}`).trim(); } catch { throw new Error(`не найдена ревизия Git «${base}» в этом репозитории`); }
  const all = changedFiles(commit), own = artifactsOf(all), files = all.filter(f => !own.has(f)), unknown = toolsChange(commit, files);
  let side                  , generated = false;
  try {
    const { ir } = baseSnapshot(commit), profile = baseProfile(commit) ?? {}, texts = new Map(baseScenarios(commit).map(f => [f.path, f.text]));
    const mark = baseFile(commit, goPath(MARK, now.profile)), inner = reportFor('e2e', true);
    if (mark && JSON.parse(mark).model !== fingerprint(ir, profile                           )) throw new Error('снимок модели не соответствует её Go');
    const old = texts.size ? loadScenarioSet(inner, [...texts.keys()], ir, texts) : [], bad = inner.diagnostics.find(d => d.severity === 'error');
    if (bad) throw new Error(`сценарии не читаются: ${bad.message}`);
    // id — как у текущих сценариев: e2e переводит их до плана
    for (const f of old) for (const [id, x] of resolveScenarioIds(ir, f)) if (x.errors.length) throw new Error(`${id}: ${x.errors[0]}`);
    graph(ir);   // модель прежних инструментов может не разобраться
    side = { ir, profile, files: old };
    generated = files.some(f => /(^|\/)zz_(?!labels\.go$)[^/]*(?<!_test)\.go$/.test(f) && code(baseFile(commit, f)) !== code(existsSync(f) ? readFileSync(f, 'utf8') : undefined)) && fingerprint(ir, profile                           ) === fingerprint(now.ir, now.profile                           );
    // тесты Go другие, а сценарии прежние — изменил генератор: по сценариям этого не видно
    if (now.on.tests && !generated && files.some(f => /(^|\/)zz_[^/]*_test\.go$/.test(f) && code(baseFile(commit, f)) !== code(existsSync(f) ? readFileSync(f, 'utf8') : undefined)) && mark
      && JSON.parse(mark).scenarios === scenariosHash()) unknown.push('сгенерированные тесты Go изменились при тех же сценариях');
  } catch (e) { unknown.push(`нет совместимой базы ${base}: ${(e         ).message.split('\n')[0]}`); }
  const nested = [...new Set([...list(git('ls-files', '-zco', '--exclude-standard', '--', '.'))])].filter(f => /.\/package\.json$/.test(f)).map(dirname).filter(d => !d.startsWith(goPath('', now.profile)));
  const layout = { goDir: goPath('', now.profile), nested, sqlDir: sqlDirOf(now.profile), migrations: migrationsOf(now.profile).dir };
  const plan = affected({ base: side ?? now, now, catalog: now.catalog, files, layout, on: now.on, unknown, generated, ...(side && { checks: checksOf(now.ir, now.files), simulated: simulated(side.ir, now) }) });
  return { base, commit, ...plan };
}
// Итог сценария в симуляторе у двух моделей разный, или одна из них его не исполняет
function simulated(was    , { ir, files }     )                      {
  const runs = compareRuns(observationKeys(files), simulate(was, files), simulate(ir, files)), out = new Map                ();
  for (const c of runs.changed) if (!out.has(c.scenario)) out.set(c.scenario, resultText(c.before, c.after) || 'результат другой');
  for (const s of runs.skipped) if (!out.has(s.scenario) && !/^база: (.*); текущая модель: \1$/.test(s.reason)) out.set(s.scenario, s.reason);
  return out;
}
