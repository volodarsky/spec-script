// Проверка отчёта `parity --json` при выпуске: release.sh (рабочие копии) и compat.sh (обновлённые проекты).
//   node parity-check.mjs <отчёт.json> <проект: examples/vetclinic | tools/lab>
// Пропуск разрешён только для сценариев из списка ниже: их команды вызывают эффекты impl/,
// симулятор их не исполняет. Новый пропуск или расхождение останавливает выпуск до тегов.
import { readFileSync } from 'node:fs';

export const ALLOWED_SKIPS = {
  'examples/vetclinic': [],
  'tools/lab': ['l46/remark-plain', 'l46/remark-urgent'],
};

export function problems(report, project) {
  const allowed = ALLOWED_SKIPS[project];
  if (!allowed) return [`нет списка пропусков для ${project}`];
  const r = report?.result;
  if (report?.version !== 1 || report.command !== 'parity' || !r) return ['нет результата parity'];
  const out = [];
  if (!report.ok) out.push(`parity: ${report.diagnostics.map(d => `${d.code}: ${d.message}`).join('; ')}`);
  for (const f of r.failures) out.push(`расхождение ${f.scenario} (${f.backend}, шаг ${f.step})`);
  const skipped = r.skipped.map(s => s.scenario);
  for (const s of r.skipped) if (!allowed.includes(s.scenario)) out.push(`новый пропуск ${s.scenario}: ${s.reason}`);
  for (const id of allowed) if (!skipped.includes(id)) out.push(`${id} больше не пропускается — уберите из списка`);
  if (!r.backends.includes('postgres')) out.push('parity без Postgres');
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [path, project] = process.argv.slice(2);
  const report = JSON.parse(readFileSync(path, 'utf8'));
  const found = problems(report, project);
  if (found.length) { console.log(found.map(p => `✖ ${project}: ${p}`).join('\n')); process.exit(1); }
  const r = report.result;
  console.log(`  parity ${project}: ${r.steps} шагов на каждом стенде, пропущено ${r.skipped.length} из разрешённых`);
}
