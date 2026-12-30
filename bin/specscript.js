#!/usr/bin/env node
// spec — инструменты SpecScript для проекта. Запускается из корня проекта (там profile.yaml).
//   specscript ir [--json]        модель -> IR (out/model.ir.json)
//   specscript check [--strict] [--checks] [--json]  IR + проверка сценариев, матрица состояние × команда; --checks — покрытие проверок
//   specscript diff --base <rev> [--inputs scenarios] [--seed N] [--budget N] [--page файл] [--report-dir каталог] [--json]  изменения модели и поведения: сценарии и соседние входы
//   specscript explain Агрегат.Команда [--checks] [--json]  проверки и эффекты по веткам; --checks — проходы и отказы проверок по сценариям
//   specscript impact Агрегат.поле [--json]  зависимости и связанные сценарии
//   specscript parity [--postgres] [--trace | --trace-page файл] [--json]  сверка симулятора с Go
//   specscript parity --all [--layers …] [--strict] [--json]  одни сценарии на всех исполнителях: память, Postgres, HTTP, Kafka
//   specscript analyze [--json]  достижимость состояний и противоречия
//   specscript explore [--scenario id] [--command Агрегат.Команда] [--seed S] [--budget N] [--depth N] [--go | --postgres] [--mutants [--only id,…] [--drafts каталог]] [--property "Агрегат: условие"… | --properties] [--save файл] [--replay файл] [--json]  поиск контрпримеров
//   specscript explore --concurrency [--pair Агрегат.Команда,Агрегат.Команда]… [--budget N] [--save файл | --replay файл] [--json]  две команды одновременно на Postgres
//   specscript e2e [--list] [--http] [--scenario id]… [--main ./cmd/имя [--routes файл] [--clock system] [--no-background]] [--auth oidc] [--events] [--ui файл] [--merge отчёт]… [--tests режим] [--refusals] [--races] [--trace] [--replay отчёт] [--affected --base ревизия] [--strict] [--json] [--report-dir каталог]   сценарии через запущенный сервер и Postgres
//   specscript play [--port N] [--no-open]   исследование в браузере: изменить вход действия и увидеть проверки, ветку, итог
//   specscript lsp   языковой сервер: подсказки, переход и использования в условиях и сценариях (docs/editor.md)
//   specscript e2e --services <файл> [--scenario id]… [--list] [--json] [--report-dir каталог]   обмен событиями между сервисами: свои базы и брокер, путь события
//   specscript routes [<проект | asyncapi.json> …] [--json]  дойдут ли события до команд другого сервиса
//   specscript contexts [--json]  зависимости и разрешения бизнес-контекстов
//   specscript quality [--strict] [--json] [--metrics] [--against <отчёт.json>]   статический анализ Go и клиента TypeScript
//   specscript lint [--json]   подписи и повторяющиеся условия
//   specscript fmt [--check|--write] [--json] [файлы...]   форматирование TypeSpec и сценариев
//   specscript render [--matrix каталог] [--services отчёт] [--cost отчёт] [--report-dir каталог]   читаемый вид: out/README.md (содержание), model.md, scenarios.md, schema.md, api.md; --matrix, --services, --cost — копия книги с прогонами
//   specscript gen       генерация Go (domain, tests, pg, api, kafka)
//   specscript evolve    разница схемы и API с последней миграцией; specscript evolve --write <имя>
//   specscript seed <файл.yaml|.csv> [--write <имя>]   начальные строки справочников миграцией
//   specscript vendor-runtime [--off]   рантайм Go — копией в проект (сборка без node_modules)
//   specscript migrate <переход> [--write]   разовые переходы проекта (не каждодневные команды): без --write — отчёт
//       ids — на числовые ключи: переписать id в сценариях и образцах
//       strict — сценарии в строгие формы 1.17: момент с поясом, вход как его примет HTTP (и убрать adopt из профиля)
//   specscript verify [--strict|--ci]  модель, сценарии, генерация, go test, Postgres, Kafka, детерминизм
//   specscript doctor [--report <e2e.json>]… [--json]  сходятся ли версии инструментов, сгенерированное, миграции и отчёты; ничего не меняет
//   specscript upgrade --try <версия | путь> [--quick] [--e2e id]… [--out каталог] [--json]  пробное обновление в копии: что изменится и что решать
//   specscript init <каталог> <имя> <go-модуль>   новый проект
//   specscript version   версия инструментов

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeSync } from 'node:fs';
import { availableParallelism, constants } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..');
import { RENDER, GEN, runSteps, startNode } from '../src/steps.js';
const src = (f        ) => join(TOOLS, 'src', f);

// Сигнал получает и сама программа: иначе прерванный прогон продолжал бы работать без родителя, со своими базами и серверами.
// Ctrl-C в терминале приходит всей группе процессов — там её не повторяем, только ждём, пока программа уберёт за собой
// quiet — вывод вспомогательного шага не нужен, пока он удался: при сбое в нём причина (ошибки модели), и она — в stderr
async function run(cmd        , args          , quiet = false)                {
  let got                            ;
  const pass = (s                ) => { got = s; if (s !== 'SIGINT' || !process.stdin.isTTY) child.kill(s); }, signals = ['SIGTERM', 'SIGINT', 'SIGHUP']         ;
  // слушаем до запуска: сигнал сразу после него завершил бы нас, а программа осталась бы одна (pass выполнится, когда child уже есть)
  for (const s of signals) process.on(s, pass);
  const child = spawn(cmd, args, { stdio: quiet ? ['inherit', 'pipe', 'inherit'] : 'inherit', env: { ...process.env, SPEC_TOOLS: TOOLS } });
  const out           = [];
  child.stdout?.on('data', d => out.push(d));
  const status = await new Promise               (res => {
    child.on('error', e => { console.error(`✖ ${cmd}: ${e.message}`); res(1); });
    child.on(quiet ? 'close' : 'exit', code => res(code));
  });
  for (const s of signals) process.off(s, pass);
  // прерванная команда не бывает успешной и не идёт дальше, даже если программа успела закончить
  if (got) process.exit(status || 128 + constants.signals[got]);
  if (status !== 0) { show(2, out); process.exit(status ?? 1); }
}
const node = (f        , args           = [], quiet = false) => run(process.execPath, [src(f), ...args], quiet);
// Вывод целиком: канал принимает его частями или занят; читатель ушёл (gen | head) — генерация всё равно идёт до конца
const show = (fd        , parts          ) => {
  for (let b = Buffer.concat(parts); b.length;) try { b = b.subarray(writeSync(fd, b)); } catch (e     ) {
    if (e.code !== 'EAGAIN') { if (e.code === 'EPIPE') return; throw e; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  }
};
// независимые шаги — одновременно, но не больше числа ядер (копия рантайма — только обновить, если есть)
const steps = async (list          , quiet = false) => {
  const start = startNode(src, f => (f === 'vendor-runtime.js' ? ['--refresh'] : []), { ...process.env, SPEC_TOOLS: TOOLS });
  const code = await runSteps(list, start, (_, d) => { if (!quiet || d.code) show(quiet ? 2 : 1, d.out); show(2, d.err); }, availableParallelism());
  if (code) process.exit(code);
};
// полная генерация: отметка (go/zz_generation.json) снимается до шагов и пишется после всех — parity сверяет её
const clear = (...a          ) => { const r = spawnSync(process.execPath, [src('generation.js'), '--clear', ...a], { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'], env: { ...process.env, SPEC_TOOLS: TOOLS } }); if (r.status !== 0) process.exit(r.status ?? 1); return r.stdout.trim(); };
const gen = async (quiet = false) => { const was = clear(); await steps(GEN, quiet); await node('generation.js', ['--write', was, '--same']); };
// шаг, который после полной генерации меняет сгенерированное (встроенный список миграций): отметка — заново после него (R11);
// сбой шага оставляет проект без отметки, а не с отметкой успешной генерации
const regen = async (f        ) => { const was = clear('--keep'); await node(f, [], true); await node('generation.js', ['--write', was]); };

const [cmd, ...args] = process.argv.slice(2);
// Команды без своего разбора: опечатка во флаге — отказ до любой работы. Иначе evolve --chek не проверяет ничего и отвечает «успешно»,
// а vendor-runtime --chek вместо проверки пишет копию. alone — флаги без других аргументов; with — флаги со значением; words — сколько имён
const SHAPES                                                                                                         = {
  gen: { usage: 'gen' }, steps: { usage: 'steps' }, version: { usage: 'version' },
  evolve: { usage: 'evolve [--check | --write <имя> | --impl <имя>]', alone: ['--check'], with: ['--write', '--impl'] },
  seed: { usage: 'seed <файл.yaml|файл.csv> [--dict <Справочник>] [--write <имя>]', with: ['--dict', '--write'], words: 1 },
  'vendor-runtime': { usage: 'vendor-runtime [--check | --off]', alone: ['--check', '--off', '--refresh'] },
  'migrate ids': { usage: 'migrate ids [--write]', flags: ['--write'] },
  init: { usage: 'init <каталог> <имя> <go-модуль> [--go-dir <каталог>]', with: ['--go-dir'], words: 3 },
};
function misused(name        , given          )                     {
  const s = SHAPES[name];
  if (!s) return;
  let words = 0; const seen = new Set        ();
  for (let i = 0; i < given.length; i++) {
    const a = given[i];
    if (!a.startsWith('-')) { if (++words > (s.words ?? 0)) return `лишний аргумент: ${a}`; continue; }
    if (seen.has(a)) return `опция повторяется: ${a}`;
    seen.add(a);
    if (s.with?.includes(a)) { if (given[i + 1]?.startsWith('-')) return `у ${a} нет значения`; i++; }
    else if (s.alone?.includes(a)) { if (given.length > 1) return `${a} — без других аргументов`; }
    else if (!s.flags?.includes(a)) return `неизвестная опция: ${a}`;
  }
  if (name === 'evolve' && seen.size > 1) return '--write и --impl — по одной';
}
const [shape, given] = cmd === 'migrate' ? [`migrate ${args[0]}`, args.slice(1)] : [cmd, args], wrong = misused(shape, given);
if (wrong) { console.error(`✖ ${wrong}\nспособ вызова: specscript ${SHAPES[shape].usage}`); process.exit(1); }
switch (cmd) {
  case 'ir': await node('tsp-to-ir.js', args); break;
  case 'check': await node('check.js', args); break;
  case 'parity': if (args.includes('--all')) await node('parity-all.js', args); else await node('parity.js', ['out/model.ir.json', ...args]); break;   // --all — все исполнители: память, Postgres, HTTP, Kafka
  case 'analyze': await node('analyze.js', args); break;
  case 'coverage': await node('coverage-cli.js', args); break;   // каких примеров нет: переходы, исходы проверок, создание
  case 'mutate': await node('mutate.js', args); break;   // контрольные изменения модели (и Go с --go): полезны ли сценарии
  case 'explore': await node('explore.js', ['out/model.ir.json', ...args]); break;   // поиск контрпримеров: входы, на которых нарушена гарантия модели
  case 'e2e': if (args.some(a => /^--services(=|$)/.test(a))) await node('e2e-services.js', args); else await node('e2e.js', ['out/model.ir.json', ...args]); break;   // сценарии через сеть: свой сервер, своя база, отчёт
  case 'play': await node('play.js', args); break;   // исследование модели на копии состояния: страница на 127.0.0.1
  case 'lsp': await node('lsp.js', args); break;   // языковой сервер для редактора (stdin/stdout)
  case 'diff': case 'explain': case 'impact': case 'contexts': await node('review.js', [cmd, ...args]); break;
  case 'routes': await node('routes.js', args); break;   // события одного сервиса и команды другого: сойдутся ли контракты
  case 'lint': await node('lint.js', args); break;
  case 'quality': await node('quality.js', args); break;
  case 'fmt': await node('fmt.js', args); break;
  case 'render': await node('tsp-to-ir.js', [], true); await steps(RENDER); if (args.length) await node('render-matrix.js', args); break;
  case 'steps': await gen(); break;   // все шаги генерации (verify; модель уже собрана)
  case 'gen': await node('tsp-to-ir.js'); await gen(); break;
  // --write добавляет миграцию в папку миграций: при storage.migrations.embed встроенный список (go/pg/zz_migrations.go) — заново
  case 'evolve': await node('tsp-to-ir.js', [], true); await gen(true); await node('evolve.js', args); if (args[0] === '--write' || args[0] === '--impl') await regen('emit-pg.js'); break;
  // начальные строки справочников — миграцией (INSERT … ON CONFLICT DO NOTHING); при embed — встроенный список заново
  case 'seed': await node('tsp-to-ir.js', [], true); await gen(true); await node('seed.js', args); if (args.includes('--write')) await regen('emit-pg.js'); break;
  // разовые переходы проекта: отдельно от команд языка
  case 'migrate': {
    const MIGRATIONS                         = { ids: 'migrate-ids.js', strict: 'migrate-strict.js', addresses: 'migrate-addresses.js', decorators: 'migrate-decorators.js' };
    if (!MIGRATIONS[args[0]]) { console.log(`specscript migrate <${Object.keys(MIGRATIONS).join('|')}> [--write] — разовые переходы проекта, см. README: «Переходы проекта»`); process.exit(args[0] ? 1 : 0); }
    // strict, addresses и decorators собирают модель сами; strict — на копии: профиль с прежним adopt здесь не собрался бы
    if (args[0] === 'ids') await node('tsp-to-ir.js', [], true);
    await node(MIGRATIONS[args[0]], args.slice(1));
    break;
  }
  // рантайм Go — копией в проект: сборка без node_modules (--off — обратно)
  case 'vendor-runtime': await node('vendor-runtime.js', args); break;
  case 'verify': await run('bash', [join(TOOLS, 'scripts', 'verify.sh'), ...args]); break;
  case 'doctor': await node('doctor.js', args); break;   // сходятся ли версии, сгенерированное, миграции, отчёты; ничего не пишет
  case 'upgrade': await node('upgrade.js', args); break;   // пробное обновление инструментов в копии проекта
  case 'init': await node('init.js', args); break;
  case 'version': case '--version': {
    const p = JSON.parse(readFileSync(join(TOOLS, 'package.json'), 'utf8'));
    console.log(`${p.version}${p.specscript?.release ? '' : ' (рабочая копия)'}`);
    break;
  }
  default:
    console.log('specscript <ir|check|diff|explain|impact|parity|analyze|coverage|explore|e2e|play|mutate|contexts|routes|lint|quality|fmt|render|gen|evolve|seed|vendor-runtime|verify|doctor|upgrade|init|version> — каждый день; specscript migrate — разовые переходы — см. tools/specscript/README.md');
    process.exit(cmd ? 1 : 0);
}
