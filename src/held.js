// Модель, которую процесс больше не меняет (explore: тысячи прогонов одной модели): разбор её выражений, профиль и схема
// строятся один раз. Держать можно только явно — hold(ir): модель при этом замораживается, и запись в неё — ошибка, а не
// устаревший ответ. Обычные вызовы (check, ir, тесты, мутации) ничего не держат: модель там меняют на месте.
const held = new WeakMap                              ();

function freeze(x         )       {
  if (typeof x !== 'object' || x === null || Object.isFrozen(x)) return;
  Object.freeze(x);
  for (const v of Object.values(x)) freeze(v);
}
export function hold                  (ir   )    {
  if (!held.has(ir)) { freeze(ir); held.set(ir, new Map()); }
  return ir;
}
/** Модель удержана: посчитанное по ней можно хранить. */
export const isHeld = (ir        )          => held.has(ir);
/** Значение, которое зависит только от модели (и файлов проекта на время процесса): у удержанной — одно на все вызовы. */
export function once   (ir        , key        , make         )    {
  const kept = held.get(ir);
  if (!kept) return make();
  if (!kept.has(key)) kept.set(key, make());
  return kept.get(key)     ;
}
