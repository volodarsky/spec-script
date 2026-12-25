// Сводки представлений: календарные ключи и округление средних — как specrt и Postgres.
                                               

export const cmpVal = (a         , b         ) => (a === b ? 0 : (a          ) < (b          ) ? -1 : 1);
// сводка: ключ — поле или day/month/year от даты (момента — в поясе проекта); итоги — как в Go и SQL
// ISO-неделя (2026-W05) и квартал (2026-Q1) даты ГГГГ-ММ-ДД — как specrt.ISOWeek / specrt.Quarter
export function isoWeek(d        )         {
  const t = new Date(d + 'T00:00:00Z'), day = (t.getUTCDay() + 6) % 7;   // понедельник — 0
  t.setUTCDate(t.getUTCDate() - day + 3);                                // четверг этой недели — её год
  const y = t.getUTCFullYear(), first = new Date(Date.UTC(y, 0, 4));
  const w = 1 + Math.round(((t.getTime() - first.getTime()) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
export const quarterOf = (d        ) => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
// среднее, взвешенное: Σ(значение × вес) × 10^shift / Σ вес, половина — от нуля (как specrt.Weighted)
export function weightedRound(num        , den        , shift        , resultInteger               )                  {
  const n = num * 10n ** BigInt(shift), neg = (n < 0n) !== (den < 0n), a = n < 0n ? -n : n, d = den < 0n ? -den : den;
  const q = (2n * a + d) / (2n * d);
  return resultInteger(neg ? -q : q);
}
