// Запущенные инструменты — тот выпуск, что назван в package.json проекта (#10): npm install при прежней записи в
// package-lock.json молча оставляет старую версию, и verify проверял бы проект ею.
// Без тега выпуска (путь, ветка, коммит, диапазон) сверять не с чем.
import { existsSync, readFileSync } from 'node:fs';

export function installedProblem(pkg     , version        )                     {
  const spec = [pkg?.devDependencies, pkg?.dependencies, pkg?.optionalDependencies].map(d => d?.['@specdev/specscript']).find(s => typeof s === 'string');
  const want = /#npm-v(\d+\.\d+\.\d+)$/.exec(spec ?? '')?.[1];
  if (want && want !== version) return `package.json: npm-v${want}, запущено: ${version} — удалите запись пакета из package-lock.json и выполните npm install`;
}

if (import.meta.main && existsSync('package.json')) {
  const problem = installedProblem(JSON.parse(readFileSync('package.json', 'utf8')), JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  if (problem) { console.error(`✖ ${problem}`); process.exit(1); }
}
