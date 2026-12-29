// specscript upgrade --try <версия | путь | запись пакета> [--quick] [--e2e id]… [--out <каталог>] [--json] — пробное обновление инструментов.
// Проект копируется (файлы, известные git, с незакоммиченными правками; вложенные репозитории — тоже), в копию ставится новый выпуск, выполняются
// переходы migrate, генерация, evolve и проверки. Отчёт — что изменилось и что решать человеку. Исходный каталог только читается.
// --out — оставить копию, правку одним файлом (update.patch), журналы и отчёт; без него всё временное удаляется.
import { spawn, spawnSync } from 'node:child_process';
import { constants, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reportFor } from './diagnostics.js';
import { declaredSpec } from './doctor.js';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..'), PKG = '@specdev/specscript';
                                                                                                                                     

/** Файлы для копии: известные git и новые неигнорируемые; каталог в этом списке — вложенный репозиторий или сабмодуль. Не git — все, кроме node_modules. */
export function sources(root        )           {
  const r = spawnSync('git', ['ls-files', '-zco', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 });
  const own = r.status === 0 && spawnSync('git', ['rev-parse', '--show-prefix'], { cwd: root, encoding: 'utf8' }).stdout?.trim() === '';
  const names = own ? [...new Set(r.stdout.split('\0').filter(Boolean))] : readdirSync(root).filter(x => x !== '.git' && x !== 'node_modules');
  return names.flatMap(f => {
    const path = f.replace(/\/$/, ''), st = lstatSync(join(root, path), { throwIfNoEntry: false });
    return !st ? [] : st.isDirectory() ? sources(join(root, path)).map(x => join(path, x)) : [path];   // удалённый, но не закоммиченный — пропускается
  }).sort();
}
/** Корень того, что копируется: репозиторий целиком (проект может ссылаться на соседние каталоги), вне git — сам проект. */
export function sourceRoot(project        )         {
  let at = project;
  for (;;) {   // проект в сабмодуле — вместе с внешним репозиторием
    const r = spawnSync('git', ['rev-parse', '--show-superproject-working-tree', '--show-toplevel'], { cwd: at, encoding: 'utf8' });
    const [top, inner] = r.status === 0 ? r.stdout.trim().split('\n') : [];
    if (!top) return at;
    at = realpathSync(top);
    if (!inner) return at;
  }
}
export function copySources(from        , to        )         {
  const files = sources(from);
  for (const f of files) {
    mkdirSync(dirname(join(to, f)), { recursive: true });
    cpSync(join(from, f), join(to, f), { mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true });
  }
  return files.length;
}

/** Что ставить: номер — выпуск из того же источника, что в package.json; путь — от каталога проекта; остальное — как есть. */
export function specOf(want        , declared                    , release                    , cwd        )         {
  if (/^\d+\.\d+\.\d+$/.test(want)) {
    const from = [declared, release].find(s => s?.includes('#npm-v')) ?? 'github:volodarsky/spec-script#npm-v';
    return from.replace(/#npm-v.*$/, `#npm-v${want}`);
  }
  const path = want.replace(/^file:/, '');
  return existsSync(resolve(cwd, path)) ? `file:${resolve(cwd, path)}` : want;
}

/** Изменённые файлы — по назначению: что смотреть первым. */
export function groupOf(file        )         {
  if (/(^|\/)zz_(openapi|asyncapi)\.json$/.test(file)) return 'контракт HTTP и событий';
  if (/(^|\/)migrations\//.test(file) || /(^|\/)zz_schema\.sql$/.test(file)) return 'база';
  if (/(^|\/)third_party\/specscript\//.test(file)) return 'общий код Go';
  if (/(^|\/)zz_/.test(file)) return 'сгенерированный код';
  if (/(^|\/)out\//.test(file)) return 'читаемый вид';
  if (/(^|\/)package(-lock)?\.json$/.test(file)) return 'версия инструментов';
  return 'исходники проекта (переходы migrate)';
}

                                         
async function trial(o                                                              , say                     ) {
  const steps         = [], project = realpathSync(process.cwd()), root = sourceRoot(project), copy = join(o.out, 'project'), at = join(copy, relative(root, project)), logs = join(o.out, 'logs');
  const done = (s      ) => { steps.push(s); say(`${{ ok: '✔', problem: '✖', decision: '?', skipped: '·' }[s.status]} ${s.title}${s.details.length ? `\n${s.details.map(x => '    ' + x).join('\n')}` : ''}`); return s.status !== 'problem'; };
  mkdirSync(logs, { recursive: true });
  const run = (id        , cmd        , args          , cwd = at) => new Promise     (res => {
    // адрес базы и внешних служб — свои у копии: проверки чистят базу, которую им дали
    const { SPEC_TOOLS: _t, SPEC_PG_URL: _p, ...env } = process.env, child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] }), parts           = [], only           = [];
    child.stdout.on('data', d => { parts.push(d); only.push(d); }); child.stderr.on('data', d => parts.push(d));
    const end = (code        , extra = '') => { writeFileSync(join(logs, `${id}.txt`), `$ ${cmd} ${args.join(' ')}\n${Buffer.concat(parts)}${extra}`); res({ code, out: Buffer.concat(only).toString() || extra }); };
    child.on('error', e => end(127, e.message)); child.on('close', code => end(code ?? 1));
  });
  const git = (...a          ) => spawnSync('git', ['-c', 'user.name=specscript', '-c', 'user.email=specscript@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.autocrlf=false', ...a], { cwd: copy, encoding: 'utf8', maxBuffer: 1 << 30 });
  const commit = (message        ) => { git('add', '-A', '-f', '.', ':(exclude,glob)**/node_modules/**', ':(exclude,glob)**/node_modules'); git('commit', '-qm', message, '--allow-empty'); };
  const doc = (r     )      => { try { return JSON.parse(r.out); } catch { return undefined; } };
  const tail = (r     , n = 6) => r.out.trim().split('\n').slice(-n).map(x => x.slice(0, 300));

  // 1. копия
  const count = copySources(root, copy);
  git('init', '-q'); commit('до обновления');
  done({ id: 'copy', title: 'Копия проекта', status: 'ok', details: [`файлов: ${count}; игнорируемые git (.env, сборки) не копируются`] });

  // 2. проверка прежней версией — её установленным пакетом
  const modules = join(project, 'node_modules'), before = existsSync(join(modules, '.bin/specscript'));
  let was     ;
  if (before) {
    symlinkSync(modules, join(at, 'node_modules'), 'dir');
    was = doc(await run('check-before', join(modules, '.bin/specscript'), ['check', '--json']));
    rmSync(join(at, 'node_modules'));
    git('checkout', '-q', '--', '.'); git('clean', '-fdq');
  }
  done(was ? { id: 'before', title: 'Сценарии до обновления', status: 'ok', details: [`пройдено ${was.summary.passed}/${was.summary.total}, ошибок ${was.summary.errors}`], log: 'check-before' }
    : { id: 'before', title: 'Сценарии до обновления', status: 'skipped', details: [before ? 'прежняя версия отчёта не дала' : 'пакет не установлен: сравнить не с чем'] });

  // 3. установка; скрипты пакетов не запускаются, папки ставятся копией: со ссылкой npm писал бы зависимости в саму папку
  const pkg = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')), own = JSON.parse(readFileSync(join(TOOLS, 'package.json'), 'utf8'));
  const spec = specOf(o.want, declaredSpec(pkg), own.specscript?.release, project), cli = join(at, 'node_modules/.bin/specscript');
  const flag = pkg.dependencies?.[PKG] ? '--save' : pkg.optionalDependencies?.[PKG] ? '--save-optional' : '--save-dev';
  const installed = await run('install', 'npm', ['install', flag, '--ignore-scripts', '--install-links', '--no-audit', '--no-fund', '--loglevel=error', spec]);
  const version = installed.code === 0 ? (await run('version', cli, ['version'])).out.trim() : '';
  if (!done(version ? { id: 'install', title: `Установка: ${version}`, status: 'ok', details: [], log: 'install' } : { id: 'install', title: 'Установка', status: 'problem', details: [spec, ...tail(installed)], log: 'install' })) return { steps, version, spec, copy, files: {} };

  // 4. переходы: сначала просмотр; менять есть что и вопросов нет — запись в копии
  const moved           = []; let questions = 0, broken = false;
  for (const name of ['decorators', 'strict', 'addresses']) {
    const look = await run(`migrate-${name}`, cli, ['migrate', name, '--json']), d = doc(look), n = (d?.result?.changes?.length ?? 0) + (d?.result?.retired?.length ?? 0);
    if (!d) { moved.push(`${name}: выпуск этого перехода не знает`); continue; }
    questions += d.diagnostics.filter((x     ) => x.code === 'migrate.question').length;
    for (const x of d.diagnostics.slice(0, 5)) moved.push(`${name}: ${x.message}`);
    if (!d.ok) { broken = true; continue; }
    if (!n) continue;
    const wrote = doc(await run(`migrate-${name}-write`, cli, ['migrate', name, '--write', '--json']));
    moved.push(`${name}: правок ${n}${wrote?.result?.written ? '' : ' — не записаны'}`);
  }
  commit('переходы migrate');
  done({ id: 'migrate', title: 'Переходы записи (migrate)', status: broken ? 'problem' : questions ? 'decision' : 'ok', details: moved.length ? moved : ['не нужны'] });

  // 5. сценарии новой версией
  const now = doc(await run('check', cli, ['check', '--json'])), codes = (x     ) => new Set        (x?.diagnostics.map((d     ) => `${d.code}: ${d.message}`));
  const fresh = [...codes(now)].filter(x => !codes(was).has(x)), same = now?.ok && (!was || now.summary.total === was.summary.total && now.summary.passed >= was.summary.passed);
  done({ id: 'check', title: 'Сценарии после обновления', status: same ? 'ok' : 'problem', log: 'check',
    details: [now ? `пройдено ${now.summary.passed}/${now.summary.total}, ошибок ${now.summary.errors}` : 'отчёта нет', ...(was ? fresh.slice(0, 10).map(x => `новое: ${x}`) : []), ...(was && fresh.length > 10 ? [`и ещё ${fresh.length - 10}`] : [])] });

  // 6. генерация и что она изменила
  const gen = await run('gen', cli, ['gen']);
  if (!done({ id: 'gen', title: 'Генерация', status: gen.code ? 'problem' : 'ok', details: gen.code ? tail(gen) : [], log: 'gen' })) return { steps, version, spec, copy, files: {} };
  const evolve = await run('evolve', cli, ['evolve']), same2 = /^изменений нет/m.test(evolve.out);
  done({ id: 'evolve', title: 'База, HTTP и события', log: 'evolve', status: evolve.code ? 'decision' : 'ok',
    details: same2 ? ['изменений нет'] : evolve.out.trim().split('\n').filter(x => /^(Схема|API|Нужны|  [✖+?] |✖)/.test(x)).slice(0, 25).map(x => x.trimEnd().slice(0, 300)) });

  git('add', '-A', '-f', '.', ':(exclude,glob)**/node_modules/**');
  const files                                                                    = {}, first = git('rev-list', '--max-parents=0', 'HEAD').stdout.trim();
  for (const line of git('diff', '--cached', '--numstat', '--no-renames', first).stdout.split('\n').filter(Boolean)) {
    const [a, r, f] = line.split('\t'), g = files[groupOf(f)] ??= { files: 0, added: 0, removed: 0 };
    g.files++; g.added += Number(a) || 0; g.removed += Number(r) || 0;
  }
  writeFileSync(join(o.out, 'update.patch'), git('diff', '--cached', '--binary', '--no-renames', first).stdout);
  commit('обновление');
  done({ id: 'diff', title: 'Изменённые файлы', status: 'ok', details: Object.entries(files).map(([g, x]) => `${g}: файлов ${x.files}, строк +${x.added} −${x.removed}`) });

  // 7. проверки
  const heavy                               = o.quick ? [] : [['verify', 'Полная проверка (verify)', ['verify']], ['parity', 'Симулятор и Go (parity)', ['parity', '--json']]];
  if (o.e2e.length) heavy.push(['e2e', 'Сценарии через сеть (e2e)', ['e2e', '--http', '--json', ...o.e2e.flatMap(x => ['--scenario', x])]]);
  for (const [id, title, args] of heavy) {
    const r = await run(id, cli, args), d = doc(r), bad = d?.diagnostics?.filter((x     ) => x.severity === 'error').map((x     ) => x.message          );
    done({ id, title, status: r.code ? 'problem' : 'ok', log: id, details: r.code ? (bad?.length ? bad.slice(0, 6) : tail(r, 12)) : r.out.split('\n').filter(x => /^пропущено: /.test(x)).slice(0, 8) });
  }
  if (o.quick) done({ id: 'verify', title: 'Полная проверка (verify) и parity', status: 'skipped', details: ['--quick'] });
  if (heavy.length) spawnSync('bash', [join(TOOLS, 'scripts/pg.sh'), 'drop', at], { stdio: 'ignore' });
  return { steps, version, spec, copy, files };
}

if (import.meta.main) {
  const args = process.argv.slice(2), report = reportFor('upgrade', args.includes('--json')), o = { want: '', quick: false, e2e: []            , out: '' };
  let wrong                    ;
  for (let i = 0; i < args.length; i++) {
    const a = args[i], value = () => { const v = args[++i]; if (!v || v.startsWith('-')) wrong ??= `у ${a} нет значения`; return v ?? ''; };
    if (a === '--try') o.want = value(); else if (a === '--e2e') o.e2e.push(value()); else if (a === '--out') o.out = value();
    else if (a === '--quick') o.quick = true; else if (a !== '--json') wrong ??= `неизвестная опция: ${a}`;
  }
  if (!wrong && !o.want) wrong = 'назовите версию: --try 1.2.3';
  if (!wrong && !(existsSync('profile.yaml') && existsSync('package.json'))) wrong = 'нет profile.yaml или package.json: запускайте в корне проекта';
  const keep = !!o.out;
  if (!wrong && keep) {
    o.out = resolve(o.out);
    const inside = relative(sourceRoot(realpathSync(process.cwd())), o.out);
    if (existsSync(o.out) && readdirSync(o.out).length) wrong = `--out: каталог ${o.out} не пуст`;
    else if (inside !== '..' && !inside.startsWith('..' + sep) && !isAbsolute(inside)) wrong = '--out: каталог — вне проекта и его репозитория';
  }
  if (wrong) { report.error(`upgrade --try <версия | путь> [--quick] [--e2e id]… [--out <каталог>] [--json]: ${wrong}`, 'cli', 'cli.option'); report.finish(); }
  else {
    if (!keep) o.out = mkdtempSync(join(tmpdir(), 'specscript-upgrade-'));
    const clean = () => { if (!keep) rmSync(o.out, { recursive: true, force: true }); };
    for (const [s, n] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]         ) process.on(s, () => { clean(); process.exit(n); });
    try {
      const r = await trial(o, report.log), result = { from: declaredSpec(JSON.parse(readFileSync('package.json', 'utf8'))) ?? null, to: r.spec, version: r.version, steps: r.steps.map(s => ({ ...s, log: keep ? s.log && `logs/${s.log}.txt` : undefined })), files: r.files, ...(keep && { out: o.out }) };
      for (const s of r.steps) {
        const message = [s.title, ...s.details].join('; ');
        if (s.status === 'problem') report.add({ code: 'upgrade.failed', source: 'doctor', severity: 'error', message, field: s.id });
        else if (s.status === 'decision') report.add({ code: 'upgrade.decision', source: 'doctor', severity: 'warning', message, field: s.id });
      }
      if (keep) { writeFileSync(join(o.out, 'report.json'), JSON.stringify(result, null, 2) + '\n'); report.log(`\nКопия, правка (update.patch), журналы и отчёт: ${o.out}`); }
      report.log(report.summary.errors ? '\n✖ обновление требует работы: см. шаги выше' : `\n✔ пробное обновление прошло${report.summary.warnings ? '; решения человека — «?» выше' : ''}. Исходный проект не изменён`);
      report.finish({ result });
    } catch (e) { report.error(e, 'doctor', 'upgrade.execution'); report.finish(); } finally { clean(); }
  }
}
