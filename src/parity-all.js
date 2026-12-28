// parity --all: одни и те же сценарии на всех исполнителях — симулятор против Go в памяти, на Postgres, через сервер и через Kafka (D1 плана 1.89).
// Своего исполнителя здесь нет: работают parity и e2e, их отчёты сводятся по слоям. Эталон у всех один — симулятор.
import { execFile, execFileSync } from 'node:child_process';
import { connect } from 'node:net';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadScenarioSet } from './check.js';
import { parseJsonExact } from './bigint.js';
import { InputError, reportFor } from './diagnostics.js';
import { loadIR } from './lib.js';
import { loadProfile,              } from './rel.js';

export const LAYERS = ['memory', 'postgres', 'http', 'kafka']         ;
                                          
export const LAYER_NAMES                        = { memory: 'Go в памяти', postgres: 'Go на Postgres', http: 'сервер по HTTP', kafka: 'Kafka' };
// partial — что проверено, совпало, но часть ожиданий на этом слое проверить нельзя
                                                                                                        
export const VERDICTS                          = { matched: 'совпало', mismatch: 'расхождение', partial: 'частично', not_applicable: 'неприменимо', not_run: 'не запускалось', unavailable: 'среда недоступна' };
                                                                                                                                                                   
// expected — часть, которую слой не может проверить у этого сценария ни в каком прогоне: не пробел
                                                                         
                                                                                                                    
/** Отчёт исполнителя; missing — слой не запускали: среды нет или она проекту не нужна. */
                                                                                                                     
                                                                                                                                        
                                                                                                                                                                                                                     

const firstError = (r     ) => r.diagnostics.find(d => d.severity !== 'warning')?.message ?? 'исполнитель не дал отчёта';
                                                                    

// parity перечисляет расхождения и пропуски: остальные сценарии совпали
function fromParity(layer                       , { cases, parity }        )       {
  const r = parity .result, cells = new Map              (), differences               = [];
  if (!r) { for (const c of cases) cells.set(c.id, { status: 'not_run', reason: firstError(parity ) }); return { cells, differences }; }
  const skipped = new Map                (r.skipped.map((s     ) => [s.scenario, s.reason]));
  for (const c of cases) cells.set(c.id, skipped.has(c.id) ? { status: 'not_applicable', reason: skipped.get(c.id) } : { status: 'matched' });
  for (const f of r.failures) if (f.backend === layer) {
    cells.set(f.scenario, { status: 'mismatch' });
    differences.push({ scenario: f.scenario, layer, step: f.step, ...(f.operation && { operation: f.operation }), path: f.path, expected: f.expected, actual: f.actual,
      repeat: `npx specscript parity --include-reads${layer === 'postgres' ? ' --postgres' : ''} --scenario ${f.scenario}` });
  }
  return { cells, differences };
}

// Прогон с --events проверяет сразу два слоя: наблюдения в темах и шаги, начатые сообщением, — Kafka; остальное — сервер
function fromE2E(layer                  , { cases, e2e }        )       {
  const r = e2e .result, cells = new Map              (), differences               = [], known = new Map             ((r?.scenarios ?? []).map((s     ) => [s.id, s]));
  const broker = layer === 'kafka', repeat = (id        ) => `npx specscript e2e ${broker ? '--events' : '--http'} --scenario ${id}`;
  for (const c of cases) {
    const s = known.get(c.id);
    if (!s) { cells.set(c.id, { status: 'not_run', reason: firstError(e2e ) }); continue; }
    if (s.status === 'not_applicable') { cells.set(c.id, { status: 'not_applicable', reason: s.reason }); continue; }
    if (s.status === 'skipped' || !s.steps.length) { cells.set(c.id, { status: s.status === 'skipped' ? 'not_run' : 'unavailable', reason: s.reason }); continue; }
    let passed = 0, failed = 0, gap                    , broke                    ;
    for (const st of s.steps) {
      const own = st.observations.filter((o     ) => (st.transport === 'broker' || o.source === 'broker') === broker);
      for (const o of own) {
        if (o.status === 'passed') passed++;
        else if (o.status === 'skipped') gap ??= o.reason ?? `${o.expectation}: не проверено`;
        else { failed++; differences.push({ scenario: c.id, layer, step: st.step, operation: st.operation, path: `${o.expectation}${o.reason ? `: ${o.reason}` : ''} (${o.source})`, expected: o.expected, actual: o.actual, repeat: repeat(c.id) }); }
      }
      if ((st.transport === 'broker') !== broker) continue;
      if (st.status === 'error' || st.status === 'blocked') broke ??= st.reason ?? 'шаг не выполнен';
      // шаг не совпал, а наблюдения не названы: расхождение всё равно не теряется
      else if (st.status === 'failed' && !st.observations.some((o     ) => o.status === 'failed')) { failed++; differences.push({ scenario: c.id, layer, step: st.step, operation: st.operation, path: st.reason ?? 'шаг не совпал', repeat: repeat(c.id) }); }
      else if (st.status === 'partial') gap ??= st.reason ?? 'шаг выполнен в обход сервера';
    }
    cells.set(c.id, failed ? { status: 'mismatch' } : broke ? { status: 'unavailable', reason: broke } : passed ? gap ? { status: 'partial', reason: gap, ...(s.required ? {} : { expected: true          }) } : { status: 'matched' }
      : gap ? s.required ? { status: 'not_run', reason: gap } : { status: 'not_applicable', reason: gap } : broker && s.status !== 'passed' && s.status !== 'partial' ? { status: 'not_run', reason: 'сценарий остановился раньше, до Kafka не дошёл' }
      : { status: 'not_applicable', reason: broker ? 'в сценарии нет сообщений Kafka' : 'команду вызывает сообщение Kafka' });
  }
  if (broker) for (const d of r?.delivery ?? []) if (d.status === 'failed') differences.push({ scenario: d.scenario ?? '—', layer, path: `доставка: ${d.check}`, expected: d.expected, actual: d.actual, repeat: 'npx specscript e2e --events' });
  return { cells, differences };
}

export function combine(x        )      {
  const cases         = x.cases.map(c => ({ ...c, layers: {} })), differences               = [], layers                = {};
  for (const layer of x.layers) {
    const none = x.missing[layer], ran = layer === 'memory' || layer === 'postgres' ? x.parity : x.e2e;
    const seen       = none || !ran ? { cells: new Map(x.cases.map(c => [c.id, none ?? { status: 'not_run'         , reason: 'исполнитель не запускался' }])), differences: [] }
      : layer === 'memory' || layer === 'postgres' ? fromParity(layer, x) : fromE2E(layer, x);
    const counts = Object.fromEntries(Object.keys(VERDICTS).map(k => [k, 0]))                           ;
    for (const c of cases) { const cell = seen.cells.get(c.id) ; c.layers[layer] = cell; counts[cell.status]++; }
    differences.push(...seen.differences);
    const delivery = layer === 'kafka' && !none ? ran?.result?.delivery                                                              : undefined;
    const checks = delivery && { passed: 0, failed: 0, skipped: 0, ...Object.fromEntries((['passed', 'failed', 'skipped']         ).map(k => [k, delivery.filter(d => d.status === k).length])) };
    // сбой исполнителя без единого расхождения — не «совпало»
    const broken = !none && ran && !ran.ok && !seen.differences.length && !counts.unavailable && !ran.result ? firstError(ran) : undefined;
    const status          = none ? none.status : seen.differences.length ? 'mismatch' : counts.unavailable ? 'unavailable' : broken || counts.not_run && !counts.matched && !counts.partial ? 'not_run'
      : counts.not_run || counts.partial ? 'partial' : counts.matched ? 'matched' : 'not_applicable';
    const reason = none?.reason ?? broken ?? (status === 'unavailable' || status === 'not_run' ? [...seen.cells.values()].find(c => c.status === status)?.reason : undefined);
    layers[layer] = { status, ...(reason && { reason }), ...counts, ...(checks && { checks }) };
  }
  return { cases, differences, layers };
}
/** Чего не хватило обязательным слоям: пропуск, недоступная среда, непроверенная часть. Неприменимое проекту — не пробел. */
export const gaps = (all     , full = true)           =>   // full — весь каталог: у выбранного сценария пропуск аварий доставки — следствие выбора
  Object.entries(all.layers).flatMap(([l, x]) => {
  const partial = all.cases.filter(c => c.layers[l         ]?.status === 'partial' && !c.layers[l         ] .expected).length;
  const name = LAYER_NAMES[l         ], skipped = full ? x.checks?.skipped : 0;
  return [...(x.status === 'unavailable' || x.status === 'not_run' ? [`${name}: ${VERDICTS[x.status]}${x.reason ? ` — ${x.reason}` : ''}`] : x.not_run || partial || x.unavailable ? [`${name}: проверено не полностью — ${[partial && `частично ${partial}`, x.not_run && `не запускалось ${x.not_run}`, x.unavailable && `среда недоступна ${x.unavailable}`].filter(Boolean).join(', ')}`] : []),
    ...(skipped ? [`${name}: аварии доставки не проверены: ${skipped}`] : [])];
});

/** Каким слоям в проекте нечего проверять. */
export function absent(profile         )                               {
  const p = profile       , no = (reason        )       => ({ status: 'not_applicable', reason }), out                               = {};
  if (p.storage?.kind !== 'postgres') out.postgres = out.http = out.kafka = no('в профиле нет storage.kind: postgres');
  else if (p.api?.kind !== 'http') out.http = out.kafka = no('в профиле нет api.kind: http');
  if (!out.kafka && p.events?.broker !== 'kafka') out.kafka = no('в профиле нет events.broker: kafka');
  return out;
}

const reach = (host        , port        ) => new Promise                    (done => {
  const s = connect({ host, port, timeout: 5000 }), end = (r         ) => { s.destroy(); done(r); };
  s.once('connect', () => end()).once('timeout', () => end('нет ответа за 5 с')).once('error', e => end((e       ).code ?? e.message));
});
// Стенд — до исполнителей: недоступная среда не должна выглядеть ни расхождением, ни сбоем проекта. Возвращает адрес; причина — без самого адреса: в нём бывает пароль
async function stand(name        , env        , script        , at                    )                                             {
  let url = process.env[env];
  if (!url) try { url = execFileSync(join(process.env.SPEC_TOOLS , 'scripts', script), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
  catch (e) { return { reason: `${name} не запущен: нужен Docker или ${env} (${String((e       ).stderr ?? '').trim().split('\n').at(-1)})` }; }
  let u     ;
  try { u = at(url); } catch { return { reason: `${env} — не адрес` }; }
  const down = await reach(u.hostname.replace(/^\[|\]$/g, ''), Number(u.port) || 5432);
  return down ? { reason: `${name} не отвечает: ${down}` } : { url };
}

const child = (file        , args          , env                        )               => new Promise(done => {
  execFile(process.execPath, [join(import.meta.dirname, file), 'out/model.ir.json', ...args, '--json'], { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 30 }, (e, stdout, stderr) => {
    try { done(parseJsonExact(stdout)); } catch { done({ ok: false, diagnostics: [{ code: 'parity.execution', severity: 'error', message: `${file}: ${(stderr || e?.message || 'нет отчёта').trim().split('\n').slice(-3).join(' ')}` }] }); }
  });
});

export async function parityAll(argv          )                {
  const report = reportFor('parity', argv.includes('--json')), invalid = (message        )        => { throw new InputError({ code: 'cli.option', source: 'cli', severity: 'error', message }); };
  try {
    let opt;
    try { ({ values: opt } = parseArgs({ args: argv, options: { all: { type: 'boolean' }, json: { type: 'boolean' }, strict: { type: 'boolean' }, layers: { type: 'string' }, scenario: { type: 'string' }, cases: { type: 'string' }, seed: { type: 'string' } } })); }
    catch (e) { return invalid(`${(e         ).message}; с --all: --layers, --scenario, --cases, --seed, --strict, --json`); }
    report.strict = !!opt.strict;
    const asked = opt.layers?.split(',').map(s => s.trim()), profile = loadProfile(), missing = absent(profile);
    for (const l of asked ?? []) if (!(LAYERS                     ).includes(l)) invalid(`--layers ${l}: ${LAYERS.join(', ')}`); else if (missing[l         ]) invalid(`--layers ${l}: ${missing[l         ] .reason}`);
    const layers = LAYERS.filter(l => !asked || asked.includes(l));
    const ir = loadIR('out/model.ir.json'), files = loadScenarioSet(report, [], ir);
    if (report.summary.errors) return report.finish();
    const cases = files.flatMap(f => [...f.scenarios.map((s, i) => ({ id: s.id, title: s.title, file: f.path, ...(f.points[i] && { line: f.points[i].line }) })),
      ...(f.flows ?? []).map((s, i) => ({ id: s.id, title: s.title, file: f.path, ...(f.flowPoints?.[i] && { line: f.flowPoints[i].line }) }))]).filter(c => opt.scenario === undefined || c.id === opt.scenario);
    if (!cases.length) invalid(opt.scenario === undefined ? 'в проекте нет сценариев' : `нет сценария ${opt.scenario}`);
    const need = (l       ) => layers.includes(l) && !missing[l], env                         = {};
    const [pg, kafka] = await Promise.all([
      need('postgres') || need('http') || need('kafka') ? stand('Postgres', 'SPEC_PG_URL', 'pg.sh', s => new URL(s)) : {}                                     ,
      need('kafka') ? stand('Kafka', 'SPEC_KAFKA_BROKERS', 'kafka.sh', s => new URL(`tcp://${s.split(',')[0]}`)) : {}                                     ]);
    if (pg.reason) for (const l of ['postgres', 'http', 'kafka']         ) if (need(l)) missing[l] = { status: 'unavailable', reason: pg.reason };
    if (kafka.reason && need('kafka')) missing.kafka = { status: 'unavailable', reason: kafka.reason };
    if (pg.url) env.SPEC_PG_URL = pg.url;
    if (kafka.url) env.SPEC_KAFKA_BROKERS = kafka.url;
    const one = opt.scenario === undefined ? [] : ['--scenario', opt.scenario], more = (['cases', 'seed']         ).flatMap(k => opt[k] === undefined ? [] : [`--${k}`, opt[k] ]);
    // у e2e база своя на прогон: с parity они не встречаются
    const [parity, e2e] = await Promise.all([
      need('memory') || need('postgres') ? child('parity.js', ['--include-reads', ...(need('postgres') ? ['--postgres'] : []), ...one, ...more], env) : undefined,
      need('http') || need('kafka') ? child('e2e.js', [need('kafka') ? '--events' : '--http', ...one], env) : undefined]);
    // ошибка ввода или устаревшая генерация — не итог слоя
    const codes = new Set(['parity.snapshot', 'cli.option', 'scenario.check', 'scenario.command']), wrong = parity?.diagnostics.find(d => codes.has(d.code));
    if (wrong) throw new InputError(wrong       );
    const all = combine({ cases, layers, missing, parity, e2e });
    // исполнитель не дошёл до сравнения при живой среде — это сбой, а не пробел
    for (const [ran, own] of [[parity, ['memory', 'postgres']], [e2e, ['http', 'kafka']]]         ) if (ran && !ran.ok && !all.differences.some(d => (own                     ).includes(d.layer))) {
      const message = `${own[0] === 'memory' ? 'parity' : 'e2e'}: ${firstError(ran)}`; report.add({ code: 'parity.execution', source: 'parity', severity: 'error', message }, `✖ ${message}`);
    }
    finish(report, all, opt.scenario === undefined, { seed: parity?.result?.seed, model: parity?.result?.model, tools: e2e?.result?.tools, cleanup: e2e?.result?.run?.cleanup });
  } catch (e) { report.error(e, 'parity', 'parity.execution'); report.finish(); }
}

function finish(report                              , all     , full         , run                         ) {
  const show = (v         ) => JSON.stringify(v) ?? 'отсутствует';
  report.log(`Сценариев: ${all.cases.length}; эталон — симулятор`);
  for (const [l, x] of Object.entries(all.layers)) report.log(`  ${LAYER_NAMES[l         ]}: ${VERDICTS[x.status]}${x.reason ? ` — ${x.reason}` : ` (${(Object.keys(VERDICTS)             ).filter(k => x[k]).map(k => `${VERDICTS[k]} ${x[k]}`).join(', ')}${x.checks ? `; аварии доставки: ${x.checks.passed} из ${x.checks.passed + x.checks.failed + x.checks.skipped}` : ''})`}`);
  // одно расхождение видно сразу в нескольких наблюдениях: в тексте — первое на сценарий и слой, в JSON — все
  const first = new Map                    (), more = new Map                    ();
  for (const d of all.differences) { const k = JSON.stringify([d.scenario, d.layer]), f = first.get(k); if (f) more.set(f, (more.get(f) ?? 0) + 1); else first.set(k, d); }
  for (const d of first.values()) {
    const where = `${d.scenario} (${LAYER_NAMES[d.layer]}${d.step ? `, шаг ${d.step}` : ''}${d.operation ? ` ${d.operation}` : ''})`, message = `${where} ${d.path}: ${show(d.expected)} → ${show(d.actual)}`;
    report.add({ code: 'parity.mismatch', source: 'parity', severity: 'error', scenario: d.scenario, field: d.path, message }, `✖ ${message}${more.has(d) ? ` (и ещё наблюдений: ${more.get(d)})` : ''}\n    ${d.repeat}`);
  }
  for (const message of gaps(all, full)) {
    report.add({ code: 'parity.incomplete', source: 'parity', severity: 'warning', message }, `⚠ ${message}`);
    if (report.strict) report.add({ code: 'parity.strict', source: 'parity', severity: 'error', message }, `✖ --strict: ${message}`);
  }
  report.finish({ result: { schemaVersion: 1, run, ...all } });
}
if (import.meta.main) await parityAll(process.argv.slice(3));
