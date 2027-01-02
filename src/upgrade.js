// specscript upgrade --try <версия | путь | запись пакета> [--quick] [--e2e id]… [--out <каталог>] [--json] — пробное обновление инструментов.
// Проект копируется (файлы, известные git, с незакоммиченными правками; вложенные репозитории — тоже), в копию ставится новый выпуск, выполняются
// переходы migrate, генерация, evolve и проверки. Отчёт — что изменилось и что решать человеку. Исходный каталог только читается.
// --out — оставить копию, правку одним файлом (update.patch), журналы и отчёт; без него всё временное удаляется.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reportFor } from './diagnostics.js';
import { declaredSpec } from './doctor.js';
import { hideCredentials, publicSpec } from './package-spec.js';
import { copySources, linkModules, physical, sourceRoot, within } from './upgrade-copy.js';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..'), PKG = '@specdev/specscript';
                                                                                                                                     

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

                                         
// запущенное пробой — каждое своей группой: прерывание останавливает и то, что запустило оно само
const children = new Set                          ();
const jsonOf = (r     )      => { try { const d = JSON.parse(r.out); return d && typeof d === 'object' ? d : undefined; } catch { return undefined; } };
/** Выпуск такого перехода не знает: вместо отчёта — перечень своих переходов или команд, и названного в нём нет. Всё остальное без отчёта — сбой. */
export function unknownTransition(name        , out        )          {
  const own = /^(?:✖ )?specscript migrate <([\w|-]+)>/m.exec(out)?.[1], commands = /^\s*specscript <([\w|-]+)>/m.exec(out)?.[1];
  return own ? !own.split('|').includes(name) : !!commands && !/\bspecscript migrate\b/.test(out);
}
                                                                                           // log — журнал шага, который не прошёл
/** Переход: просмотр, запись (если есть что и вопросов нет) и ещё один просмотр — обязательных правок остаться не должно. */
export async function transition(name        , run                                              )                 {
  const count = (d     ) => (d.result?.changes?.length ?? 0) + (d.result?.retired?.length ?? 0), asked = (d     ) => (d.diagnostics ?? []).filter((x     ) => x.code === 'migrate.question');
  const told = (d     ) => (d?.diagnostics ?? []).slice(0, 5).map((x     ) => `${name}: ${x.message}`);
  const bad = (log        , what        , r     , d     )        => ({ status: 'problem', log, details: [`${name}: ${what} (код ${r.code})`, ...(d ? told(d) : r.out.trim().split('\n').slice(-3).filter(Boolean).map(x => `${name}: ${x.slice(0, 300)}`))] });
  const good = (r     , d     ) => r.code === 0 && d?.ok === true;
  const id = `migrate-${name}`, look = await run(id, ['migrate', name, '--json']), d = jsonOf(look);
  if (!d && look.code !== 0 && unknownTransition(name, look.out)) return { status: 'ok', details: [`${name}: выпуск этого перехода не знает`] };
  if (d && asked(d).length) return d.diagnostics.some((x     ) => x.severity === 'error') ? bad(id, 'просмотр не прошёл', look, d) : { status: 'decision', details: [...told(d), `${name}: есть вопросы — правки не записаны`] };
  if (!good(look, d)) return bad(id, d ? 'просмотр не прошёл' : 'просмотр не дал отчёта', look, d);
  const n = count(d);
  if (!n) return { status: 'ok', details: told(d) };
  const write = await run(`${id}-write`, ['migrate', name, '--write', '--json']), w = jsonOf(write);
  if (!good(write, w) || w.result?.written !== true) return bad(`${id}-write`, w ? 'правки не записаны' : 'запись не дала отчёта', write, w);
  const again = await run(`${id}-again`, ['migrate', name, '--json']), a = jsonOf(again);
  if (!good(again, a)) return bad(`${id}-again`, 'после записи просмотр не прошёл', again, a);
  return count(a) || asked(a).length ? { status: 'problem', log: `${id}-again`, details: [`${name}: записано правок ${n}, а переход находит ещё ${count(a) + asked(a).length}`, ...told(a)] } : { status: 'ok', details: [...told(d), `${name}: правок ${n}`] };
}
async function trial(o                                                              , say                     ) {
  const steps         = [], project = realpathSync(process.cwd()), root = sourceRoot(project), copy = join(o.out, 'project'), at = join(copy, relative(root, project)), logs = join(o.out, 'logs');
  const done = (s      ) => { steps.push(s); say(`${{ ok: '✔', problem: '✖', decision: '?', skipped: '·' }[s.status]} ${s.title}${s.details.length ? `\n${s.details.map(x => '    ' + x).join('\n')}` : ''}`); return s.status !== 'problem'; };
  mkdirSync(logs, { recursive: true });
  const run = (id        , cmd        , args          , cwd = at) => new Promise     (res => {
    // адрес базы и внешних служб — свои у копии: проверки чистят базу, которую им дали
    const { SPEC_TOOLS: _t, SPEC_PG_URL: _p, ...env } = process.env, child = spawn(cmd, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }), parts           = [], only           = [];
    child.stdout.on('data', d => { parts.push(d); only.push(d); }); child.stderr.on('data', d => parts.push(d));
    children.add(child);
    const end = (code        , extra = '') => { children.delete(child); writeFileSync(join(logs, `${id}.txt`), hideCredentials(`$ ${cmd} ${args.map(publicSpec).join(' ')}\n${Buffer.concat(parts)}${extra}`)); res({ code, out: hideCredentials(Buffer.concat(only).toString() || extra) }); };
    child.on('error', e => end(127, e.message)); child.on('close', (code, signal) => end(code ?? 1, signal ? `остановлен сигналом ${signal}` : ''));
  });
  const git = (...a          ) => spawnSync('git', ['-c', 'user.name=specscript', '-c', 'user.email=specscript@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.autocrlf=false', ...a], { cwd: copy, encoding: 'utf8', maxBuffer: 1 << 30 });
  const commit = (message        ) => { git('add', '-A', '-f', '.', ':(exclude,glob)**/node_modules/**', ':(exclude,glob)**/node_modules'); git('commit', '-qm', message, '--allow-empty'); };
  const doc = jsonOf;
  const tail = (r     , n = 6) => r.out.trim().split('\n').slice(-n).map(x => x.slice(0, 300));

  // 1. копия
  const count = copySources(root, copy);
  git('init', '-q'); commit('до обновления');
  done({ id: 'copy', title: 'Копия проекта', status: 'ok', details: [`файлов: ${count}; игнорируемые git (.env, сборки) не копируются`] });

  // 2. проверка прежней версией — её установленным пакетом
  const modules = join(project, 'node_modules'), before = existsSync(join(modules, '.bin/specscript'));
  let was     ;
  if (before) {
    linkModules(modules, join(at, 'node_modules'));
    was = doc(await run('check-before', join(modules, '.bin/specscript'), ['check', '--json']));
    rmSync(join(at, 'node_modules'), { recursive: true, force: true });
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
  if (!done(version ? { id: 'install', title: `Установка: ${version}`, status: 'ok', details: [], log: 'install' } : { id: 'install', title: 'Установка', status: 'problem', details: [publicSpec(spec), ...tail(installed)], log: 'install' })) return { steps, version, spec, copy, files: {} };

  // 4. переходы: не прошёл — остальное проверяло бы проект, переведённый наполовину
  const moved          = [];
  for (const name of ['decorators', 'strict', 'addresses']) { moved.push(await transition(name, (id, args) => run(id, cli, args))); if (moved.at(-1) .status === 'problem') break; }
  commit('переходы migrate');
  const worst = (['problem', 'decision']         ).find(s => moved.some(m => m.status === s)) ?? 'ok', said = moved.flatMap(m => m.details);
  if (!done({ id: 'migrate', title: 'Переходы записи (migrate)', status: worst, details: said.length ? said : ['не нужны'], ...(worst === 'problem' && { log: moved.at(-1) .log }) })) return { steps, version, spec, copy, files: {} };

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
    const asked = resolve(o.out), root = sourceRoot(realpathSync(process.cwd())), st = lstatSync(asked, { throwIfNoEntry: false });
    try { o.out = physical(asked); } catch { wrong = `--out: ссылка ${asked} никуда не ведёт`; }
    if (!wrong && st && !lstatSync(o.out).isDirectory()) wrong = `--out: ${asked} — не каталог`;
    else if (!wrong && st && readdirSync(o.out).length) wrong = `--out: каталог ${asked} не пуст`;
    else if (!wrong && within(root, o.out)) wrong = '--out: каталог — вне проекта и его репозитория';
  }
  if (wrong) { report.error(`upgrade --try <версия | путь> [--quick] [--e2e id]… [--out <каталог>] [--json]: ${wrong}`, 'cli', 'cli.option'); report.finish(); }
  else {
    if (keep) mkdirSync(o.out, { recursive: true }); else o.out = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-upgrade-')));
    const clean = () => { if (!keep) rmSync(o.out, { recursive: true, force: true }); };
    for (const [s, n] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]         ) process.on(s, () => { for (const c of children) try { process.kill(-c.pid , 'SIGKILL'); } catch { /* уже закончилась */ } clean(); process.exit(n); });
    try {
      if (realpathSync(o.out) !== o.out || within(sourceRoot(realpathSync(process.cwd())), o.out)) throw new Error(`каталог ${o.out} — внутри проекта или его репозитория: копия менялась бы вместе с ним`);
      const r = await trial(o, report.log), from = declaredSpec(JSON.parse(readFileSync('package.json', 'utf8'))), result = { from: from ? publicSpec(from) : null, to: publicSpec(r.spec), version: r.version, steps: r.steps.map(s => ({ ...s, log: keep ? s.log && `logs/${s.log}.txt` : undefined })), files: r.files, ...(keep && { out: o.out }) };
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
