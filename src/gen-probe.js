// Сухой прогон генератора Go для check (R36): явный результат вместо разбора строки stderr.
//   node src/gen-probe.ts <ir.json>   — одна строка JSON в stdout:
//     {"ok":true}
//     {"ok":false,"kind":"model","message":…}     отказ генератора на модели (например, имя в пакете domain дважды, R14)
//     {"ok":false,"kind":"scenario","message":…}  отказ на тестах из сценариев (check проверяет сценарии сам)
//     {"ok":false,"kind":"plan","message":…}      план исполнения построен неверно (PlanError, R41) — как у симулятора
//     {"ok":false,"kind":"internal","message":…}  сбой генератора (ошибка JavaScript, а не отказ) — ошибка инструментов
// Нет строки JSON или ненулевой код — сбой процесса: check сообщает его как есть.
import { GenRefusal,                  } from './gen-refusal.js';
import { PlanError } from './exec-plan.js';
                            


if (import.meta.main) {
  process.argv.push('--dry', '--probe');
  try { await import('./emit-go.js'); }
  catch (e) {
    // отказ — Error с сообщением генератора; TypeError, ReferenceError… — сбой самого генератора
    const kind = e instanceof GenRefusal ? e.kind : e instanceof PlanError ? 'plan' : e instanceof Error && e.constructor === Error ? 'model' : 'internal';
    const message = e instanceof Error ? (kind === 'internal' ? `${e.name}: ${e.message}` : e.message) : String(e);
    console.log(JSON.stringify({ ok: false, kind, message }                      ));
    process.exit(0);
  }
}
