// Неподвижная точка форматирования (issue #48). Форматтер TypeSpec разбивает длинный элемент перечисления на строки, а пустую строку после него
// ставит только следующим проходом; были и версии, где третий её убирает. Берём вид, который больше не меняется, а если два вида чередуются —
// более короткий: он же получится и из второго, и из самого себя.
export async function settled(format                                   , text        )                  {
  let was = await format(text), now = await format(was);
  for (let i = 0; i < 6; i++) {
    if (now === was) return now;
    const next = await format(now);
    if (next === was) return was.length < now.length || was.length === now.length && was < now ? was : now;
    [was, now] = [now, next];
  }
  throw new Error('повторное форматирование изменило результат');
}
