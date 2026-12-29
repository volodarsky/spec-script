// Сборка пакета @specdev/specscript для установки в проект по версии: tools/specscript -> dist/.
//   node scripts/build.mjs
// Зачем сборка: Node не выполняет TypeScript из node_modules, а пакет по версии ставится именно туда
// (в разработке проект ссылается на рабочую копию через file: — там исходники .ts выполняются как есть).
// Что делает: .ts -> .js (только убирает типы, код тот же), ссылки на .ts -> .js; остальное копируется.
// В пакете: bin, src, tsp, templates, scripts (verify, pg, kafka), runtime (общий Go-код), README и docs/,
// плагин OpenCode (server.js, tui.js, opencode/) и скиллы (skills/) — OpenCode ставит плагин этим же пакетом.

import { stripTypeScriptTypes } from 'node:module';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.removeAllListeners('warning');   // stripTypeScriptTypes — экспериментальный: предупреждение не нужно
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');

// строка целиком — имя файла .ts (импорт './ir.ts', запуск 'emit-go.ts'): в пакете это .js.
// Текст внутри длинных строк (комментарии в сгенерированном коде) не трогается — результат генерации тот же.
const toJs = code => code.replace(/(['"`])((?:\.{1,2}\/)?[\w./-]+)\.ts\1/g, '$1$2.js$1');

// Модули .ts каталога и его подкаталогов (src/simulator/, src/coverage/), без тестов и их данных.
const modules = dir => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? (e.name === 'testdata' ? [] : modules(join(dir, e.name)))
  : e.name.endsWith('.ts') && !/\.(test|suite)\.ts$/.test(e.name) ? [join(dir, e.name)] : []);

rmSync(DIST, { recursive: true, force: true });
for (const dir of ['bin', 'src', 'opencode']) {
  for (const f of modules(dir)) {
    mkdirSync(join(DIST, dirname(f)), { recursive: true });
    const out = join(DIST, f.replace(/\.ts$/, '.js'));
    writeFileSync(out, toJs(stripTypeScriptTypes(readFileSync(join(ROOT, f), 'utf8'))));
    if (dir === 'bin') chmodSync(out, 0o755);
  }
}
for (const f of ['server', 'tui']) writeFileSync(join(DIST, `${f}.js`), toJs(stripTypeScriptTypes(readFileSync(join(ROOT, `${f}.ts`), 'utf8'))));   // части плагина OpenCode
for (const dir of ['tsp', 'templates', 'runtime', 'skills']) cpSync(join(ROOT, dir), join(DIST, dir), { recursive: true });
writeFileSync(join(DIST, 'tsp', 'specscript.js'), toJs(readFileSync(join(ROOT, 'tsp', 'specscript.js'), 'utf8')));
// Закреплённые версии линтеров доступны проекту без установки devDependencies инструментов.
for (const f of ['go.mod', 'go.sum', 'metrics/main.go']) cpSync(join(ROOT, 'quality', f), join(DIST, 'quality', f));   // metrics — quality --metrics
mkdirSync(join(DIST, 'scripts'));
for (const f of ['go-ast.go', 'go-observe.go', 'spectrace/trace.go']) cpSync(join(ROOT, 'scripts', f), join(DIST, 'scripts', f));
for (const f of ['verify.sh', 'pg.sh', 'kafka.sh', 'keycloak.sh', 'minio.sh']) {
  // В verify.sh исполняются .js из пакета, но проверяются именно .ts клиента проекта.
  writeFileSync(join(DIST, 'scripts', f), readFileSync(join(ROOT, 'scripts', f), 'utf8').replace(/(\$T\/(?:src|bin)\/[\w-]+)\.ts\b/g, '$1.js'));
  chmodSync(join(DIST, 'scripts', f), 0o755);
}
cpSync(join(ROOT, 'e2e-ui.d.ts'), join(DIST, 'e2e-ui.d.ts'));   // типы адаптера экранов (e2e --ui)
cpSync(join(ROOT, 'e2e-routes.d.ts'), join(DIST, 'e2e-routes.d.ts'));   // типы адаптера маршрутов (e2e --routes)
cpSync(join(ROOT, 'README.md'), join(DIST, 'README.md'));
cpSync(join(ROOT, 'CHANGELOG.md'), join(DIST, 'CHANGELOG.md'));
cpSync(join(ROOT, 'docs'), join(DIST, 'docs'), { recursive: true });   // docs/storage.md — хранение в Postgres

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
delete pkg.scripts;
delete pkg.devDependencies;   // типы плагина OpenCode и tsc — только для проверки в разработке
pkg.bin = { specscript: 'bin/specscript.js' };
// признак собранного пакета: по нему specscript init пишет в новый проект эту же версию
pkg.specscript = { release: `${pkg.repository}#npm-v${pkg.version}` };
writeFileSync(join(DIST, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');

const left = [...['src', 'opencode', 'bin'].flatMap(d => modules(d).map(f => f.replace(/\.ts$/, '.js'))), 'server.js', 'tui.js']
  .filter(f => /from '[^']*\.ts'/.test(readFileSync(join(DIST, f), 'utf8')));
if (left.length) { console.error(`✖ в сборке остались импорты .ts: ${left.join(', ')}`); process.exit(1); }
console.log(`Собрано: dist/ — @specdev/specscript ${pkg.version}`);
