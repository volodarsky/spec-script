// Шаги генерации — один список для specscript (render, gen, evolve) и verify (scripts/verify.sh: specscript steps).
// Каждый шаг — отдельный процесс node src/<шаг>; модель (out/model.ir.json) к этому времени уже собрана.
export const RENDER = ['render.ts', 'render-model.ts', 'render-tech.ts', 'render-html.ts'];   // читаемый вид
// vendor-runtime.ts --refresh — копия рантайма в проекте (если есть) той же версии, что инструменты
// HTML собирается из уже обновлённых документов, в том числе при обычном gen.
export const GEN = ['emit-go.ts', 'emit-pg.ts', 'emit-http.ts', 'emit-ts.ts', 'emit-events.ts', 'emit-app.ts', 'vendor-runtime.ts', ...RENDER];
