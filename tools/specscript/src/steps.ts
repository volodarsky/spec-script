// Шаги генерации — один список для specscript (render, gen, evolve) и verify (scripts/verify.sh: specscript steps).
// Каждый шаг — отдельный процесс node src/<шаг>; модель (out/model.ir.json) к этому времени уже собрана.
// Независимые шаги идут одновременно. after — чьи файлы шаг читает: новая зависимость без записи здесь — ошибка,
// её ловит steps.test.ts по настоящим обращениям к файлам.
import { spawn } from 'node:child_process';

export const RENDER = ['render.ts', 'render-model.ts', 'render-tech.ts', 'render-html.ts'];   // читаемый вид
// vendor-runtime.ts --refresh — копия рантайма в проекте (если есть) той же версии, что инструменты
// HTML собирается из уже обновлённых документов, в том числе при обычном gen.
export const GEN = ['emit-go.ts', 'emit-pg.ts', 'emit-http.ts', 'emit-ts.ts', 'emit-events.ts', 'emit-app.ts', 'vendor-runtime.ts', ...RENDER];
export const AFTER: Record<string, string[]> = {
  'emit-ts.ts': ['emit-http.ts'],            // go/api/zz_openapi.json
  'vendor-runtime.ts': ['emit-app.ts'],      // оба трогают go.mod: go get у emit-app смотрит на рантайм, который здесь заменяется
  'render-model.ts': ['emit-http.ts'],       // есть ли операция в zz_openapi.json: ссылка на out/api.md
  'render-tech.ts': ['emit-http.ts'],        // zz_openapi.json -> out/api.md
  'render-html.ts': ['render.ts', 'render-model.ts', 'render-tech.ts', 'emit-http.ts'],   // out/*.md и zz_openapi.json
};

type Done = { code: number; out: Buffer[]; err: Buffer[] };
export type Start = (step: string) => Promise<Done>;
/** Процесс шага; вывод копится: одновременные шаги не перемешивают строки. */
export const startNode = (path: (step: string) => string, args: (step: string) => string[], env: NodeJS.ProcessEnv): Start => step => new Promise((ok, fail) => {
  const p = spawn(process.execPath, [path(step), ...args(step)], { env, stdio: ['inherit', 'pipe', 'pipe'] }), out: Buffer[] = [], err: Buffer[] = [];
  p.stdout.on('data', b => out.push(b)); p.stderr.on('data', b => err.push(b));
  p.on('error', fail); p.on('close', code => ok({ code: code ?? 1, out, err }));
});
/** Шаги по зависимостям, не больше jobs сразу. Вывод — в порядке списка. После сбоя новые шаги не начинаются; код — первого по списку сбоя. */
export async function runSteps(list: string[], start: Start, print: (step: string, d: Done) => void, jobs: number): Promise<number> {
  const done = new Map<string, Done>(), running = new Map<string, Promise<void>>();
  let printed = 0, failed = false;
  const flush = () => { for (; printed < list.length && done.has(list[printed]); printed++) print(list[printed], done.get(list[printed])!); };
  const ready = (s: string) => !done.has(s) && !running.has(s) && (AFTER[s] ?? []).every(x => !list.includes(x) || done.has(x));
  for (;;) {
    if (!failed) for (const s of list) if (running.size < jobs && ready(s))
      running.set(s, start(s).then(d => { done.set(s, d); running.delete(s); if (d.code) failed = true; }));
    if (!running.size) break;
    await Promise.race(running.values());
    flush();
  }
  // после сбоя часть списка не запускалась: остальное из сделанного всё равно показать
  for (const s of list.slice(printed)) if (done.has(s)) print(s, done.get(s)!);
  if (!failed && done.size !== list.length) throw new Error(`шаги по кругу: ${list.filter(s => !done.has(s)).join(', ')}`);
  return list.map(s => done.get(s)?.code ?? 0).find(c => c) ?? 0;
}
