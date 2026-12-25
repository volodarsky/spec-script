// Шаги генерации — один список для specscript (render, gen, evolve) и verify (scripts/verify.sh: specscript steps).
// Каждый шаг — отдельный процесс node src/<шаг>; модель (out/model.ir.json) к этому времени уже собрана.
export const RENDER = ['render.js', 'render-model.js', 'render-tech.js', 'render-html.js'];   // читаемый вид
// vendor-runtime.ts --refresh — копия рантайма в проекте (если есть) той же версии, что инструменты
// HTML собирается из уже обновлённых документов, в том числе при обычном gen.
export const GEN = ['emit-go.js', 'emit-pg.js', 'emit-http.js', 'emit-ts.js', 'emit-events.js', 'emit-app.js', 'vendor-runtime.js', ...RENDER];
