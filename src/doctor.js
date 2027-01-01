// specscript doctor [--report <e2e.json>]… [--json] — сходится ли то, из чего собран проект: версия инструментов в package.json,
// lock-файле, node_modules и запущенная; Node и Go; копия рантайма; сгенерированный Go; миграции; отчёты прогонов; плагин.
// Ничего не записывает: модель собирается в копии проекта. Чего узнать нельзя — «неизвестно», а не «в порядке».
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reportFor } from './diagnostics.js';
import { mismatch,                } from './e2e-verdict.js';
import { opencode } from './doctor-opencode.js';
import { sourceOf } from './package-spec.js';
import { candidateOf } from './e2e-candidate.js';
import { MARK, markProblem, scenarioPaths, scenariosHash, testsProblem } from './generation.js';
import { loadIR,         } from './lib.js';
import { projectCopy } from './project-copy.js';
import { goPath, loadProfile, migrationsOf } from './rel.js';
import { copyDiffers, copyProblems, replaceTarget } from './vendor-runtime.js';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..'), PKG = '@specdev/specscript';
                                                              // none — в проекте этого нет, сверять нечего
                                                                                              
const json = (path        )      => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return undefined; } };

/** Версия выпуска в записи зависимости: …#npm-v1.2.3 или путь к архиву с версией; иначе — undefined. */
export const taggedVersion = (spec         ) => /(?:#npm-v|specscript-)(\d+\.\d+\.\d+)(?:\.tgz)?$/.exec(spec ?? '')?.[1];
export const declaredSpec = (pkg     )                     =>
  [pkg?.devDependencies, pkg?.dependencies, pkg?.optionalDependencies].map(d => d?.[PKG]).find(s => typeof s === 'string');

/** Запись пакета в package-lock.json: link — папка на диске, её номер npm не обновляет и не сверяет. */
export function lockedVersion(lock     )                                                  {
  const own = lock?.packages?.[`node_modules/${PKG}`], old = lock?.dependencies?.[PKG];
  if (own?.link) return { link: String(own.resolved) };
  const x = own ?? old;
  return x && { version: taggedVersion(x.resolved) ?? x.version };
}

/** Удовлетворяет ли версия наименьшей: сравниваются числа, хвост (rc1) не учитывается. */
export function atLeast(version        , least        )          {
  const n = (s        ) => s.split('.').map(x => parseInt(x, 10) || 0), [a, b] = [n(version), n(least)];
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

function versions(running        )         {
  const title = 'Инструменты', pkg = json('package.json'), spec = declaredSpec(pkg), want = taggedVersion(spec);
  const installedAt = join('node_modules', PKG, 'package.json'), installed = json(installedAt)?.version                      ;
  const reinstall = 'npm install (если версия прежняя — удалите запись пакета из package-lock.json)';
  const of = (id        , what        , v                    , absent      )       => {
    if (!v) return absent;
    const other = want ?? installed ?? running;
    return { id, title: what, ...(v === other ? { status: 'ok', found: v } : { status: 'problem', found: `${v}, а ${want ? 'в package.json' : 'установлена'} ${other}`, fix: reinstall }) };
  };
  const lockFile = ['package-lock.json', 'npm-shrinkwrap.json'].find(existsSync), other = ['pnpm-lock.yaml', 'yarn.lock', 'bun.lock'].find(existsSync);
  const lock = lockFile ? lockedVersion(json(lockFile)) : undefined;
  return [
    { id: 'package', title: `${title}: package.json`, ...(!pkg ? { status: 'unknown', found: 'файла нет или он не читается' }
      : !spec ? { status: 'unknown', found: `зависимость ${PKG} не названа` }
        : want ? { status: 'ok', found: want } : { status: 'unknown', found: `${sourceOf(spec)} — номера выпуска в записи нет` }) },
    lock?.link ? { id: 'lock', title: `${title}: lock-файл`, status: 'ok', found: `ссылка на ${lock.link}` } : of('lock', `${title}: lock-файл`, lock?.version, { id: 'lock', title: `${title}: lock-файл`, status: 'unknown',
      found: lock ? 'версия не записана' : other ? `${other}: этот формат не читается` : lockFile ? `в ${lockFile} нет записи пакета` : 'файла нет', ...(!lock && !other && { fix: 'npm install' }) }),
    of('installed', `${title}: установлены`, installed, { id: 'installed', title: `${title}: установлены`, status: 'problem', found: `нет ${installedAt}`, fix: 'npm install' }),
    of('running', `${title}: запущены`, running, undefined         ),
  ];
}

function languages(goDir        )         {
  const node       = { id: 'node', title: 'Node.js', ...(atLeast(process.versions.node, '24.0.0') ? { status: 'ok', found: process.versions.node }
    : { status: 'problem', found: `${process.versions.node}, нужен 24 или новее`, fix: 'обновите Node.js' }) };
  const mod = join(goDir, 'go.mod'), title = 'Go';
  if (!existsSync(mod)) return [node, { id: 'go', title, status: 'unknown', found: `нет ${mod}` }];
  const want = /^go[ \t]+(\S+)/m.exec(readFileSync(mod, 'utf8'))?.[1];
  // GOTOOLCHAIN=local — версия того Go, что установлен: сверка ничего не скачивает
  const r = spawnSync('go', ['env', 'GOVERSION'], { encoding: 'utf8', env: { ...process.env, GOTOOLCHAIN: 'local' } }), have = /^go(\d\S*)/.exec(r.stdout ?? '')?.[1];
  if (!have) return [node, { id: 'go', title, status: 'problem', found: 'команда go не найдена', fix: `установите Go ${want ?? ''}`.trim() }];
  if (!want) return [node, { id: 'go', title, status: 'unknown', found: `${have}; в go.mod версии нет` }];
  return [node, { id: 'go', title, ...(atLeast(have, want) ? { status: 'ok', found: have } : { status: 'problem', found: `${have}, в go.mod — ${want}`, fix: `установите Go ${want}` }) }];
}

function runtime(goDir        )       {
  const id = 'runtime', title = 'Общий код Go', mod = join(goDir, 'go.mod');
  if (!existsSync(mod)) return { id, title, status: 'unknown', found: `нет ${mod}` };
  const target = replaceTarget(readFileSync(mod, 'utf8'));
  if (!target) return { id, title, status: 'problem', found: `в ${mod} нет строки replace`, fix: 'replace specdev/specscript => ../node_modules/@specdev/specscript/runtime' };
  if (!target.includes('third_party')) {
    const at = resolve(goDir, target);
    return existsSync(join(at, 'go.mod')) ? { id, title, status: 'ok', found: `из ${target}` } : { id, title, status: 'problem', found: `${target}: папки нет`, fix: 'npm install' };
  }
  const bad = existsSync(resolve(goDir, target)) ? [...copyProblems(goDir), ...copyDiffers(goDir)] : ['копии нет'];
  return { id, title, ...(bad.length ? { status: 'problem', found: `копия в проекте: ${bad.join('; ')}`, fix: 'npx specscript vendor-runtime' } : { status: 'ok', found: 'копия в проекте совпадает с инструментами' }) };
}

/** Модель собирается в копии проекта: out/ не меняется. */
function model()                            {
  const work = projectCopy(process.cwd());
  try {
    const r = spawnSync(process.execPath, [join(TOOLS, 'src/tsp-to-ir.js'), '--json'], { cwd: work, encoding: 'utf8', env: process.env, maxBuffer: 1 << 28 });
    if (r.status === 0) return { ir: loadIR(join(work, 'out/model.ir.json')) };
    let first                    ;
    try { first = JSON.parse(r.stdout).diagnostics.find((d     ) => d.severity === 'error')?.message; } catch { /* не отчёт — причина ниже */ }
    return { why: first ?? (`${r.stdout}${r.stderr}`.trim().split('\n')[0] || `сборка завершилась с кодом ${r.status}`) };
  } finally { rmSync(work, { recursive: true, force: true }); }
}

function generated(goDir        , m                          )         {
  const go       = { id: 'generated', title: 'Сгенерированный Go', status: 'ok', found: 'построен из текущей модели' }, tests       = { id: 'tests', title: 'Сгенерированные тесты', status: 'ok', found: 'построены из текущих сценариев' };
  if (!m.ir) return [go, tests].map(x => ({ ...x, status: 'unknown', found: 'модель не собирается' }));
  const why = markProblem(m.ir, goDir);
  if (why) Object.assign(go, { status: 'problem', found: why, fix: 'npx specscript gen' });
  if (!existsSync(join(goDir, MARK))) return [go, { ...tests, status: 'unknown', found: 'нет отметки генерации' }];
  let stale                    ;
  try { stale = testsProblem(scenariosHash(), goDir); } catch { stale = 'отметка генерации не читается'; }
  return [go, stale ? { ...tests, status: 'problem', found: stale, fix: 'npx specscript gen' } : tests];
}

function migrations(fresh         )       {
  const id = 'migrations', title = 'Миграции', profile = loadProfile()       ;
  if (profile.storage?.kind !== 'postgres') return { id, title, status: 'none', found: 'хранилище без миграций' };
  // evolve --check сверяет снимок с тем, что сгенерировано: по устаревшему ответ был бы неверным
  if (!fresh) return { id, title, status: 'unknown', found: 'сначала обновите сгенерированное' };
  if (!existsSync(migrationsOf(profile).dir)) return { id, title, status: 'unknown', found: `нет каталога ${migrationsOf(profile).dir}` };
  const r = spawnSync(process.execPath, [join(TOOLS, 'src/evolve.js'), '--check'], { encoding: 'utf8', env: process.env, maxBuffer: 1 << 28 }), line = `${r.stdout}${r.stderr}`.trim().split('\n')[0];
  return { id, title, ...(r.status === 0 ? { status: 'ok', found: line } : { status: 'problem', found: line.replace(/^✖ /, ''), fix: 'npx specscript evolve' }) };
}

function reports(paths          , ir                )         {
  return paths.map(path => {
    const base = { id: 'report', title: `Отчёт ${path}` }, r = json(path)                         ;
    if (!r?.run || !Array.isArray(r.scenarios)) return { ...base, status: 'unknown', found: 'это не отчёт e2e, или он не читается' };
    if (!ir) return { ...base, status: 'unknown', found: 'модель не собирается' };
    const { stale, unsure } = mismatch(r, candidateOf(ir, scenarioPaths()));
    return stale ? { ...base, status: 'problem', found: stale, fix: 'повторите прогон' } : unsure ? { ...base, status: 'unknown', found: unsure } : { ...base, status: 'ok', found: 'снят с текущей версии проекта' };
  });
}

/** Плагин Claude Code: установленная версия — из его списка, загруженную знает только сам процесс (CLAUDE_PLUGIN_ROOT). */
export function plugin(running        , config = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), root = process.env.CLAUDE_PLUGIN_ROOT)         {
  const list = json(join(config, 'plugins/installed_plugins.json'))?.plugins                                     ;
  const found = Object.entries(list ?? {}).filter(([k]) => k.startsWith('specscript@')).flatMap(([, v]) => v), here = found.find(x => x.projectPath === process.cwd()) ?? found.find(x => !x.projectPath);
  const fix = 'обновите плагин specscript и перезапустите Claude Code', id = 'plugin', title = 'Плагин: установлен';
  const installed       = !list ? { id, title, status: 'none', found: 'Claude Code не настроен' } : !here ? { id, title, status: 'none', found: 'не установлен' }
    : typeof here.version !== 'string' ? { id, title, status: 'unknown', found: 'версия не записана' }
      : here.version === running ? { id, title, status: 'ok', found: here.version } : { id, title, status: 'problem', found: `${here.version}, а инструменты проекта ${running}`, fix };
  const loaded = root && json(join(root, '.claude-plugin/plugin.json')), now = { id: 'plugin-loaded', title: 'Плагин: загружен' };
  if (installed.status === 'none') return [installed];
  return [installed, loaded?.name !== 'specscript' ? { ...now, status: 'unknown', found: 'запущенный процесс свою версию не сообщил' }
    : loaded.version === here.version ? { ...now, status: 'ok', found: loaded.version } : { ...now, status: 'problem', found: `${loaded.version}, а установлен ${here.version}`, fix: 'перезапустите Claude Code' }];
}

export function examine(paths           = [])         {
  const running = json(join(TOOLS, 'package.json')).version          , first = versions(running);
  if (!existsSync('profile.yaml')) return [...first, { id: 'project', title: 'Проект', status: 'problem', found: 'нет profile.yaml', fix: 'запустите в корне проекта' }];
  const goDir = goPath(), m = model(), gen = generated(goDir, m);
  return [...first, ...languages(goDir), runtime(goDir),
    { id: 'model', title: 'Модель', ...(m.ir ? { status: 'ok'         , found: 'собирается' } : { status: 'problem'         , found: m.why , fix: 'npx specscript ir' }) },
    ...gen, migrations(gen[0].status === 'ok'), ...reports(paths, m.ir), ...plugin(running), ...opencode(running)];
}

const SIGN                         = { ok: '✔', problem: '✖', unknown: '?', none: '·' };
if (import.meta.main) {
  const args = process.argv.slice(2), report = reportFor('doctor', args.includes('--json')), paths           = [];
  let wrong                    ;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--report' && args[i + 1] && !args[i + 1].startsWith('-')) paths.push(args[++i]);
    else if (args[i] !== '--json') wrong ??= args[i];
  }
  if (wrong) { report.error(`doctor [--report <e2e.json>]… [--json]: ${wrong}`, 'cli', 'cli.option'); report.finish(); }
  else {
    let items                    ;
    try { items = examine(paths); } catch (e) { report.error(e, 'doctor', 'doctor.execution'); }
    for (const x of items ?? []) {
      const line = `${SIGN[x.status]} ${x.title}: ${x.found}${x.fix ? ` → ${x.fix}` : ''}`, message = `${x.title}: ${x.found}`;
      // плагин — среда человека, а не проекта: проверку проекта он не роняет
      if (x.status === 'problem' && x.id.startsWith('plugin')) report.add({ code: 'doctor.plugin', source: 'doctor', severity: 'warning', message, field: x.id }, line);
      else if (x.status === 'problem') report.add({ code: 'doctor.mismatch', source: 'doctor', severity: 'error', message, field: x.id }, line);
      else if (x.status === 'unknown') report.add({ code: 'doctor.unknown', source: 'doctor', severity: 'warning', message, field: x.id }, line);
      else report.log(line);
    }
    report.finish({ result: { items: items ?? [] } });
  }
}
