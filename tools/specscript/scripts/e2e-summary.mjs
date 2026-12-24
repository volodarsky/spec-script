// Сводка набора e2e (scripts/e2e.sh) для страницы запуска CI и проверка, что в отчётах нет секретов.
//   node scripts/e2e-summary.mjs <каталог отчётов>   — Markdown в stdout; код 1 — отчётов нет или в них похожее на секрет
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.argv[2];
if (!root || !existsSync(root)) { console.error('✖ нужен каталог отчётов'); process.exit(1); }
const files = readdirSync(root, { recursive: true }).map(f => join(root, String(f))).filter(f => statSync(f).isFile());
const RESULT = { passed: '✔ пройден', failed: '✖ не пройден', incomplete: '⚠ не полностью' };
const reports = files.filter(f => f.endsWith('/e2e.json')).map(f => ({ name: relative(root, f).replace(/\/e2e\.json$/, ''), ...JSON.parse(readFileSync(f, 'utf8')) })).sort((a, b) => a.name.localeCompare(b.name));
const cell = s => String(s).replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 200);
console.log('| Прогон | Итог | Прошли | Не полностью | Не прошли | Время, с |\n|---|---|---|---|---|---|');
for (const r of reports) {
  const s = (r.layers.ui ?? r.layers.http ?? r.layers.tests).statuses;
  const applicable = r.scenarios.filter(x => x.status !== 'not_applicable').length;
  console.log(`| ${r.name} | ${RESULT[r.outcome.status]} | ${s.passed} из ${applicable} | ${s.partial + s.skipped} | ${s.failed + s.error + s.blocked} | ${Math.round(r.run.durationMs / 1000)} |`);
}
const bad = reports.filter(r => r.outcome.status !== 'passed');
for (const r of bad) {
  console.log(`\n**${r.name}** — код версии \`${(r.run.revision ?? '?').slice(0, 12)}\``);
  for (const x of r.outcome.reasons.slice(0, 10)) {
    const repeat = x.scenario && r.scenarios.find(s => s.id === x.scenario)?.repeat;
    console.log(`- ${x.scenario ? `${cell(x.scenario)}: ` : ''}${cell(x.message)}${repeat ? ` — \`${repeat}\`` : ''}`);
  }
  if (r.outcome.reasons.length > 10) console.log(`- и ещё ${r.outcome.reasons.length - 10}`);
}

// токен, cookie сессии, пароль в адресе; *** — уже скрытое
const SECRETS = [/eyJ[\w-]{10,}\.[\w-]{10,}/, /_session=[^;\s"'*]{8,}/, /postgres(?:ql)?:\/\/[^:\s/]+:(?!\*\*\*)[^@\s]+@/, /"?(?:client_secret|access_token|refresh_token)"?\s*[=:]\s*"?[\w-]{8,}/];
const leaks = files.filter(f => /\.(json|html|txt|yaml)$/.test(f) && SECRETS.some(p => p.test(readFileSync(f, 'utf8'))));
if (leaks.length) { console.error(`✖ похоже на секрет: ${leaks.map(f => relative(root, f)).join(', ')}`); process.exit(1); }
if (!reports.length) { console.error('✖ отчётов нет'); process.exit(1); }
