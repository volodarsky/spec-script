#!/usr/bin/env node
// spec — инструменты SpecScript для проекта. Запускается из корня проекта (там profile.yaml).
//   specscript ir [--json]        модель -> IR (out/model.ir.json)
//   specscript check [--strict] [--checks] [--json]  IR + проверка сценариев, матрица состояние × команда; --checks — покрытие проверок
//   specscript diff --base <rev> [--inputs scenarios] [--seed N] [--budget N] [--page файл] [--report-dir каталог] [--json]  изменения модели и поведения: сценарии и соседние входы
//   specscript explain Агрегат.Команда [--checks] [--json]  проверки и эффекты по веткам; --checks — проходы и отказы проверок по сценариям
//   specscript impact Агрегат.поле [--json]  зависимости и связанные сценарии
//   specscript parity [--postgres] [--trace | --trace-page файл] [--json]  сверка симулятора с Go
//   specscript analyze [--json]  достижимость состояний и противоречия
//   specscript explore [--scenario id] [--command Агрегат.Команда] [--seed S] [--budget N] [--depth N] [--go | --postgres] [--mutants [--only id,…] [--drafts каталог]] [--property "Агрегат: условие"… | --properties] [--save файл] [--replay файл] [--json]  поиск контрпримеров
//   specscript e2e [--list] [--http] [--scenario id]… [--main ./cmd/имя] [--auth oidc] [--events] [--ui файл] [--merge отчёт]… [--tests режим] [--refusals] [--races] [--trace] [--replay отчёт] [--affected --base ревизия] [--strict] [--json] [--report-dir каталог]   сценарии через запущенный сервер и Postgres
//   specscript play [--port N] [--no-open]   исследование в браузере: изменить вход действия и увидеть проверки, ветку, итог
//   specscript lsp   языковой сервер: подсказки, переход и использования в условиях и сценариях (docs/editor.md)
//   specscript e2e --services <файл> [--scenario id]… [--list] [--json] [--report-dir каталог]   обмен событиями между сервисами: свои базы и брокер, путь события
//   specscript routes [<проект | asyncapi.json> …] [--json]  дойдут ли события до команд другого сервиса
//   specscript contexts [--json]  зависимости и разрешения бизнес-контекстов
//   specscript quality [--strict] [--json] [--metrics] [--against <отчёт.json>]   статический анализ Go и клиента TypeScript
//   specscript lint [--json]   подписи и повторяющиеся условия
//   specscript fmt [--check|--write] [--json] [файлы...]   форматирование TypeSpec и сценариев
//   specscript render [--matrix каталог [--report-dir каталог]]   читаемый вид: out/README.md (содержание), model.md, scenarios.md, schema.md, api.md; --matrix — копия книги с отметками прогонов e2e
//   specscript gen       генерация Go (domain, tests, pg, api, kafka)
//   specscript evolve    разница схемы и API с последней миграцией; specscript evolve --write <имя>
//   specscript seed <файл.yaml|.csv> [--write <имя>]   начальные строки справочников миграцией
//   specscript vendor-runtime [--off]   рантайм Go — копией в проект (сборка без node_modules)
//   specscript migrate <переход> [--write]   разовые переходы проекта (не каждодневные команды): без --write — отчёт
//       ids — на числовые ключи: переписать id в сценариях и образцах
//       strict — сценарии в строгие формы 1.17: момент с поясом, вход как его примет HTTP (и убрать adopt из профиля)
//   specscript verify [--strict|--ci]  модель, сценарии, генерация, go test, Postgres, Kafka, детерминизм
//   specscript init <каталог> <имя> <go-модуль>   новый проект
//   specscript version   версия инструментов

import { spawnSync } from 'node:child_process';
import { readFileSync, writeSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..');
import { RENDER, GEN, runSteps, startNode } from '../src/steps.ts';
const src = (f: string) => join(TOOLS, 'src', f);

function run(cmd: string, args: string[], quiet = false): void {
  const r = spawnSync(cmd, args, { stdio: quiet ? ['inherit', 'ignore', 'inherit'] : 'inherit', env: { ...process.env, SPEC_TOOLS: TOOLS } });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
const node = (f: string, args: string[] = [], quiet = false) => run(process.execPath, [src(f), ...args], quiet);
// Вывод целиком: канал принимает его частями или занят; читатель ушёл (gen | head) — генерация всё равно идёт до конца
const show = (fd: number, parts: Buffer[]) => {
  for (let b = Buffer.concat(parts); b.length;) try { b = b.subarray(writeSync(fd, b)); } catch (e: any) {
    if (e.code !== 'EAGAIN') { if (e.code === 'EPIPE') return; throw e; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  }
};
// независимые шаги — одновременно, но не больше числа ядер (копия рантайма — только обновить, если есть)
const steps = async (list: string[], quiet = false) => {
  const start = startNode(src, f => (f === 'vendor-runtime.ts' ? ['--refresh'] : []), { ...process.env, SPEC_TOOLS: TOOLS });
  const code = await runSteps(list, start, (_, d) => { if (!quiet) show(1, d.out); show(2, d.err); }, availableParallelism());
  if (code) process.exit(code);
};
// полная генерация: отметка (go/zz_generation.json) снимается до шагов и пишется после всех — parity сверяет её
const clear = (...a: string[]) => { const r = spawnSync(process.execPath, [src('generation.ts'), '--clear', ...a], { encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'], env: { ...process.env, SPEC_TOOLS: TOOLS } }); if (r.status !== 0) process.exit(r.status ?? 1); return r.stdout.trim(); };
const gen = async (quiet = false) => { const was = clear(); await steps(GEN, quiet); node('generation.ts', ['--write', was, '--same']); };
// шаг, который после полной генерации меняет сгенерированное (встроенный список миграций): отметка — заново после него (R11);
// сбой шага оставляет проект без отметки, а не с отметкой успешной генерации
const regen = (f: string) => { const was = clear('--keep'); node(f, [], true); node('generation.ts', ['--write', was]); };

const [cmd, ...args] = process.argv.slice(2);
switch (cmd) {
  case 'ir': node('tsp-to-ir.ts', args); break;
  case 'check': node('check.ts', args); break;
  case 'parity': node('parity.ts', ['out/model.ir.json', ...args]); break;
  case 'analyze': node('analyze.ts', args); break;
  case 'coverage': node('coverage-cli.ts', args); break;   // каких примеров нет: переходы, исходы проверок, создание
  case 'mutate': node('mutate.ts', args); break;   // контрольные изменения модели (и Go с --go): полезны ли сценарии
  case 'explore': node('explore.ts', ['out/model.ir.json', ...args]); break;   // поиск контрпримеров: входы, на которых нарушена гарантия модели
  case 'e2e': if (args.some(a => /^--services(=|$)/.test(a))) node('e2e-services.ts', args); else node('e2e.ts', ['out/model.ir.json', ...args]); break;   // сценарии через сеть: свой сервер, своя база, отчёт
  case 'play': node('play.ts', args); break;   // исследование модели на копии состояния: страница на 127.0.0.1
  case 'lsp': node('lsp.ts', args); break;   // языковой сервер для редактора (stdin/stdout)
  case 'diff': case 'explain': case 'impact': case 'contexts': node('review.ts', [cmd, ...args]); break;
  case 'routes': node('routes.ts', args); break;   // события одного сервиса и команды другого: сойдутся ли контракты
  case 'lint': node('lint.ts', args); break;
  case 'quality': node('quality.ts', args); break;
  case 'fmt': node('fmt.ts', args); break;
  case 'render': node('tsp-to-ir.ts', [], true); await steps(RENDER); if (args.length) node('render-matrix.ts', args); break;
  case 'steps': await gen(); break;   // все шаги генерации (verify; модель уже собрана)
  case 'gen': node('tsp-to-ir.ts'); await gen(); break;
  // --write добавляет миграцию в папку миграций: при storage.migrations.embed встроенный список (go/pg/zz_migrations.go) — заново
  case 'evolve': node('tsp-to-ir.ts', [], true); await gen(true); node('evolve.ts', args); if (args[0] === '--write' || args[0] === '--impl') regen('emit-pg.ts'); break;
  // начальные строки справочников — миграцией (INSERT … ON CONFLICT DO NOTHING); при embed — встроенный список заново
  case 'seed': node('tsp-to-ir.ts', [], true); await gen(true); node('seed.ts', args); if (args.includes('--write')) regen('emit-pg.ts'); break;
  // разовые переходы проекта: отдельно от команд языка
  case 'migrate': {
    const MIGRATIONS: Record<string, string> = { ids: 'migrate-ids.ts', strict: 'migrate-strict.ts', addresses: 'migrate-addresses.ts', decorators: 'migrate-decorators.ts' };
    if (!MIGRATIONS[args[0]]) { console.log(`specscript migrate <${Object.keys(MIGRATIONS).join('|')}> [--write] — разовые переходы проекта, см. README: «Переходы проекта»`); process.exit(args[0] ? 1 : 0); }
    // strict, addresses и decorators собирают модель сами; strict — на копии: профиль с прежним adopt здесь не собрался бы
    if (args[0] === 'ids') node('tsp-to-ir.ts', [], true);
    node(MIGRATIONS[args[0]], args.slice(1));
    break;
  }
  // рантайм Go — копией в проект: сборка без node_modules (--off — обратно)
  case 'vendor-runtime': node('vendor-runtime.ts', args); break;
  case 'verify': run('bash', [join(TOOLS, 'scripts', 'verify.sh'), ...args]); break;
  case 'init': node('init.ts', args); break;
  case 'version': case '--version': {
    const p = JSON.parse(readFileSync(join(TOOLS, 'package.json'), 'utf8'));
    console.log(`${p.version}${p.specscript?.release ? '' : ' (рабочая копия)'}`);
    break;
  }
  default:
    console.log('specscript <ir|check|diff|explain|impact|parity|analyze|coverage|explore|e2e|play|mutate|contexts|routes|lint|quality|fmt|render|gen|evolve|seed|vendor-runtime|verify|init|version> — каждый день; specscript migrate — разовые переходы — см. tools/specscript/README.md');
    process.exit(cmd ? 1 : 0);
}
