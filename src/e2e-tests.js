// e2e --tests: тесты Go, сгенерированные из сценариев, — тем же отчётом, что прогон через сервер. Сценарий и шаг берутся
// по имени теста, которое дал ему генератор (testName, «шаг N: операция»); по заголовку ничего не угадывается.
// Остальные тесты пакета к сценариям не привязаны: они в отчёте отдельно.
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { EnvironmentError, scenarioStatus, stepStatus,                                                        } from './e2e-plan.js';
                                          
import { testName } from './scenario-names.js';

export const MODES = { memory: { http: false, pg: false }, http: { http: true, pg: false }, postgres: { http: false, pg: true }, 'postgres-http': { http: true, pg: true } }         ;
                                      
                                                                                     
                                                                                      

export function readEvents(text        )           {
  const tests = new Map              (), rest           = [];
  let passed                     ;
  for (const l of text.split('\n').filter(Boolean)) {
    let e     ;
    try { e = JSON.parse(l); } catch { rest.push(l); continue; }
    if (!e.Test) { if (e.Output) rest.push(e.Output.trimEnd()); if (e.Action === 'pass' || e.Action === 'fail') passed = e.Action === 'pass'; continue; }
    if (!tests.has(e.Test)) tests.set(e.Test, { seconds: 0, output: [] });
    const t = tests.get(e.Test) ;
    if (e.Action === 'output') { if (!/^\s*(=== |--- )/.test(e.Output)) t.output.push(e.Output.trimEnd()); }
    else if (['pass', 'fail', 'skip'].includes(e.Action)) { t.status = e.Action; t.seconds = e.Elapsed ?? 0; }
  }
  return { tests, rest: rest.filter(x => x && !/^(PASS|FAIL|ok)\b/.test(x)), passed };
}

const text = (xs          ) => { const s = xs.map(x => x.trim()).filter(Boolean).join('; '); return s.length > 2000 ? s.slice(0, 2000) + '…' : s; };
                                                                

export function scenarioOf(x             , ev          , http         , head      )                 {
  const name = testName(x.id), whole = ev.tests.get(name), parts = new Map              ();
  for (const [k, t] of ev.tests) { const m = k.startsWith(name + '/') && /^шаг_(\d+):/.exec(k.slice(name.length + 1)); if (m) parts.set(+m[1], t); }
  const base = { ...head, required: !http || x.steps.every(s => s.net), durationMs: Math.round((whole?.seconds ?? 0) * 1000) };
  // тест начался и не закончился — на нём остановился весь пакет (паника, срок)
  if (!whole) return { ...base, status: 'skipped', reason: 'тест не запускался: в сгенерированных тестах его нет или пакет остановился раньше', steps: [] };
  if (whole.status === 'skip') return { ...base, status: 'skipped', reason: text(whole.output) || 'тест пропущен', steps: [] };
  if (http && whole.status === 'pass' && !x.steps.some(s => s.net)) return { ...base, status: 'not_applicable', reason: x.steps[0]?.reason ?? 'ни один шаг не вызывается по HTTP', steps: [] };
  const flow = !!x.flow, broken = [...parts].find(([, t]) => t.status !== 'pass')?.[0];
  // сценарий упал не на шаге (подготовка, общая сверка) — расхождение у первого шага, который не дошёл, или у последнего
  const at = whole.status === 'pass' ? undefined : !flow ? 1 : broken ?? Math.min(parts.size + 1, x.steps.length);
  const steps = x.steps.map((s, i)             => {
    const n = i + 1, t = flow ? parts.get(n) : whole, via = !http ? 'call'          : s.net ? 'handler'          : 'direct'         ;
    const one = { step: n, operation: s.operation, ...(s.title && { title: s.title }), transport: via, requests: [] };
    if (n !== at && !t) return { ...one, status: 'blocked', reason: 'до шага не дошло', observations: [] };
    const failed = n === at, observations                             = [{ expectation: 'ожидания сценария в тесте Go', source: 'test', status: failed ? 'failed' : 'passed',
      ...(failed && { expected: 'тест прошёл', actual: text([...(t?.output ?? []), ...(flow ? whole.output : [])]) || (whole.status ? 'тест не прошёл' : 'пакет остановился на этом тесте') }) }];
    return { ...one, ...(via === 'direct' && { reason: `${s.reason ?? s.operation}: проверено прямым вызовом` }), observations, status: stepStatus({ observations, transport: via }) };
  });
  return { ...base, status: scenarioStatus(steps), steps };
}

// остальные тесты пакета (верхнего уровня): пропуск — не пробел, их условия — дело самих тестов
export function otherTests(ev          , catalog               )          {
  const own = new Set(catalog.map(x => testName(x.id)));
  return [...ev.tests].filter(([k]) => !k.includes('/') && !own.has(k)).map(([check, t]) => ({ check, status: t.status === 'pass' ? 'passed' : t.status === 'skip' ? 'skipped' : 'failed',
    ...(t.status === 'skip' && { reason: text(t.output) || 'пропущен' }), ...(t.status !== 'pass' && t.status !== 'skip' && { expected: 'тест прошёл', actual: text(t.output) || 'не прошёл' }) }         ));
}

export function runTests(mode      , goDir        , selected                           )           {
  const { http, pg } = MODES[mode];
  let url = '';
  if (pg) try {
    // своя база: идущий рядом verify этого же проекта очищает свою
    url = process.env.SPEC_PG_URL || execFileSync(join(process.env.SPEC_TOOLS , 'scripts/pg.sh'), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, SPEC_PG_SUFFIX: process.env.SPEC_PG_SUFFIX || '_tests' } }).trim();
  } catch (e) { throw new EnvironmentError(`Postgres не запущен: нужен Docker или SPEC_PG_URL (${String((e       ).stderr ?? (e         ).message).trim()})`); }
  const env = { ...process.env, SPEC_VIA: http ? 'http' : '', SPEC_PG_URL: url };
  const r = spawnSync('go', ['test', '-json', '-count=1', ...(selected ? ['-run', `^(${selected.map(x => testName(x.id)).join('|')})$`] : []), './tests/'], { cwd: goDir, encoding: 'utf8', maxBuffer: 1 << 28, env });
  if (r.error) throw new EnvironmentError(`go test не запустился: ${r.error.message}`);
  const ev = readEvents(r.stdout);
  if (!ev.tests.size) throw new EnvironmentError(`go test: ${text([...ev.rest, r.stderr]) || `код ${r.status}, ни один тест не запускался`}`);
  return ev;
}
