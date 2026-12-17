// Момент сценария (when.at, query.at, read.at) — RFC 3339 с поясом: дата, время до минут или секунд (дробные — да),
// Z или смещение ±ЧЧ:ММ. Одна проверка для check, симулятора и Go (specrt.FixedClock — строка домена после momentOf):
// иначе JS читал «2026-03-05» как полночь UTC, а часы Go — как нулевое время (R53).
export const MOMENT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|([+-])(\d{2}):(\d{2}))$/;
export const MOMENT_EXAMPLE = '2026-03-05T09:00:00+03:00 или 2026-03-05T06:00:00Z';

const days = (y: number, m: number) => [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

// что не так с моментом (или undefined): причина — для сообщения сценария
export function momentProblem(s: string): string | undefined {
  const m = MOMENT_RE.exec(s);
  if (!m) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'дата без времени и пояса';
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) return 'время без пояса (Z или ±ЧЧ:ММ)';
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?[+-]/.test(s)) return 'смещение пояса — ±ЧЧ:ММ';
    return 'не момент RFC 3339';
  }
  const [y, mo, d, h, mi, sec] = m.slice(1, 7).map(x => Number(x ?? 0));
  if (mo < 1 || mo > 12 || d < 1 || d > days(y, mo)) return 'неверная дата';
  if (h > 23 || mi > 59 || sec > 59) return 'неверное время';
  if (m[9] && (+m[10] > 23 || +m[11] > 59)) return 'неверное смещение пояса';
  // в домене момент — строка UTC с годом из четырёх цифр (specrt.MomentLayout): смещение может вывести за 0000–9999 —
  // такую строку часы Go не разберут и покажут нулевое время (R67)
  const utc = new Date(Math.floor(Date.parse(s) / 1000) * 1000).toISOString().replace('.000Z', 'Z');
  if (!/^\d{4}-/.test(utc)) return `в UTC — ${utc}: год вне 0000–9999, такой момент часы не представляют`;
  return undefined;
}
