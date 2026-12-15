#!/usr/bin/env node
// Разбор отчёта specscript mutate --strict --json для релиза: итог одной строкой; при ошибке — новые выжившие
// (их нет в mutations.yaml) с местом и командой повтора, сбои, нарушения полноты, а также команда повтора всего набора.
// node scripts/mutate-check.mjs <отчёт.json> <проект> <код выхода mutate> <режим: model | go>
//
// Выпуск требует полного обязательного набора контрольного проекта: model — все мутации модели (selected == generated > 0),
// go — 8 мутаций Go с seed 27 из не меньше чем 8. Сводка пересчитывается по массиву мутаций с уникальными id;
// killed — со свидетельством (тесты или сценарии), equivalent — с причиной. Отчёт с ok: true и кодом 0, но без
// этих доказательств выпуск не пропускает. Изменить размер выборки — явная правка этого файла и release.sh.
import { readFileSync } from 'node:fs';

// как shellArg в src/mutate.ts: аргумент команды повтора в кавычках, если в нём есть знаки оболочки (R39)
const shellArg = s => /^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`;

export const GO_LIMIT = 8, GO_SEED = 27;
const STATUSES = ['killed', 'survived', 'equivalent', 'invalid', 'error'];

// Нарушения отчёта: пустой список — отчёт доказывает проверку.
export function problems(doc, status, mode) {
  const out = [];
  const need = (cond, msg) => { if (!cond) out.push(msg); };
  if (mode !== 'model' && mode !== 'go') return [`режим «${mode}» — ожидался model или go`];
  if (!doc || typeof doc !== 'object') return ['отчёт — не объект JSON'];
  need(String(status) === '0', `код выхода mutate ${status}, ожидался 0`);
  need(doc.version === 1, `version ${JSON.stringify(doc.version)}, ожидалась 1`);
  need(doc.command === 'mutate', `command ${JSON.stringify(doc.command)}, ожидалась mutate`);
  need(doc.strict === true, 'отчёт без --strict');
  need(doc.ok === true, 'ok не true');
  const errs = (doc.diagnostics ?? []).filter(d => d?.severity === 'error');
  need(errs.length === 0, `ошибок в диагностике: ${errs.length}`);
  const r = doc.result;
  if (!r || typeof r !== 'object') return [...out, 'нет result'];
  need(r.go === (mode === 'go'), `режим отчёта ${r.go ? 'go' : 'model'}, ожидался ${mode}`);
  need(!r.only, 'отчёт по --only: выпуск проверяет обязательный набор');
  const s = r.summary ?? {}, ms = r.mutations;
  if (!Array.isArray(ms)) return [...out, 'нет массива mutations'];
  for (const k of ['generated', 'selected', 'killed', 'survived', 'new', 'equivalent', 'invalid', 'errors'])
    need(Number.isInteger(s[k]) && s[k] >= 0, `summary.${k} — не неотрицательное целое`);
  if (mode === 'model') {
    need(s.generated > 0, 'мутаций модели нет (generated = 0)');
    need(s.selected === s.generated, `выбрано ${s.selected} из ${s.generated}: для модели нужны все`);
    need(!r.limit, `limit ${r.limit}: для модели выборка не ограничивается`);
  } else {
    need(r.limit === GO_LIMIT && r.seed === GO_SEED, `limit ${r.limit}, seed ${r.seed}: ожидались ${GO_LIMIT} и ${GO_SEED}`);
    need(s.generated >= GO_LIMIT, `мутаций Go ${s.generated}: нужно не меньше ${GO_LIMIT}`);
    need(s.selected === GO_LIMIT, `выбрано ${s.selected} мутаций Go, ожидалось ${GO_LIMIT}`);
  }
  // сводка — по самому массиву: длина, уникальные id, статусы
  need(ms.length === s.selected, `мутаций в массиве ${ms.length}, а selected ${s.selected}`);
  const ids = new Set();
  const count = Object.fromEntries(STATUSES.map(k => [k, 0]));
  let fresh = 0;
  for (const m of ms) {
    if (!m || typeof m.id !== 'string' || !m.id) { out.push('мутация без id'); continue; }
    if (ids.has(m.id)) out.push(`id ${m.id} повторяется`);
    ids.add(m.id);
    if (!STATUSES.includes(m.status)) { out.push(`${m.id}: статус ${JSON.stringify(m.status)}`); continue; }
    count[m.status]++;
    if (m.status === 'survived' && !m.known) fresh++;
    if (m.status === 'killed' && !((m.tests?.length ?? 0) + (m.scenarios?.length ?? 0)))
      out.push(`${m.id}: обнаружена без свидетельства (нет тестов и сценариев)`);
    if (m.status === 'equivalent' && !(typeof m.why === 'string' && m.why.trim())) out.push(`${m.id}: эквивалентная без причины`);
  }
  for (const [k, key] of [['killed', 'killed'], ['survived', 'survived'], ['equivalent', 'equivalent'], ['invalid', 'invalid'], ['error', 'errors']])
    need(count[k] === s[key], `summary.${key} ${s[key]}, по массиву ${count[k]}`);
  need(fresh === s.new, `summary.new ${s.new}, по массиву ${fresh}`);
  need(STATUSES.reduce((n, k) => n + count[k], 0) === s.selected, 'сумма статусов не равна selected');
  need(count.error === 0, `сбоев проверки: ${count.error}`);
  need(fresh === 0, `новых выживших: ${fresh}`);
  need(count.killed + count.survived + count.equivalent > 0, 'ни одна мутация не проверила поведение (все не собрались)');
  return out;
}

if (import.meta.main) {
  const [path, project, status, mode] = process.argv.slice(2);
  let doc;
  try { doc = JSON.parse(readFileSync(path, 'utf8')); }
  catch (e) { console.log(`✖ ${project}: отчёт mutate не читается (${e.message}), код выхода ${status}`); process.exit(1); }
  const r = doc?.result;
  const at = l => (l ? `  ${l.file}:${l.line}` : '');
  if (r?.summary) {
    const s = r.summary;
    console.log(`  ${project}${r.go ? ' (Go)' : ''}: мутаций ${s.selected} из ${s.generated}, обнаружено ${s.killed}, выжило ${s.survived} (новых ${s.new}), эквивалентных ${s.equivalent}, не собралось ${s.invalid}`);
  }
  const bad = problems(doc, status, mode);
  if (bad.length) {
    for (const p of bad) console.log(`    ✖ ${p}`);
    for (const m of Array.isArray(r?.mutations) ? r.mutations : []) {
      if (m?.status === 'survived' && !m.known) console.log(`    ! выжила ${m.id} — ${m.description}${at(m.location)}\n        повтор: (cd ${shellArg(project)} && npx specscript mutate --only ${shellArg(m.id)}${r.go ? ' --go' : ''})`);
      if (m?.status === 'error') console.log(`    ✖ сбой ${m.id}: ${m.message}`);
    }
    for (const d of (doc?.diagnostics ?? []).filter(d => d?.severity === 'error')) console.log(`    ✖ ${d.code}: ${d.message}`);
    if (r?.replay) console.log(`    весь набор: (cd ${shellArg(project)} && ${r.replay} --strict)`);
    console.log('    новая выжившая — нужен сценарий (граница, отказ) или запись в mutations.yaml: equivalent с причиной; принять как известную — mutate --record');
    process.exit(1);
  }
}
