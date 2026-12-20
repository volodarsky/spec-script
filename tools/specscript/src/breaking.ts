// Реестр несовместимых решений (F05, план 1.16): мажорной версии нет, поэтому в 1.x новое (более строгое) поведение
// включает сам проект — раздел adopt в profile.yaml; без него поведение 1.x не меняется ни в одной версии 1.x.
// Один источник: проверка adopt, поле breaking у предупреждений старой формы, таблица docs/breaking.md (тест сверяет).
import type { Profile } from './rel.ts';

export type Decision = {
  id: string;
  title: string;
  status: 'available' | 'planned' | 'resolved';   // есть переключатель | нужен отдельный план | решено без несовместимости
  change: string;                                  // что меняется при включении (или почему без переключателя)
  since?: string;                                  // с какой версии у старой формы есть предупреждение
  warning?: string;                                // код предупреждения у старой формы (без переключателя)
  error?: string;                                  // код ошибки при включённом переключателе
  migrate?: boolean;                               // есть автоматический переход: specscript adopt <id>
};

export const DECISIONS: Decision[] = [
  {
    id: 'moment-strict', title: 'Момент сценария — всегда RFC 3339 с поясом', status: 'available', since: '1.10.0',
    change: 'момент `at` (`when.at`, `read.at`, `query.at`, строки `examples`) не в форме RFC 3339 с поясом — ошибка, даже если операция часы не читает',
    warning: 'scenario.moment', error: 'scenario.moment-strict', migrate: true,
  },
  {
    id: 'inputs-strict', title: 'Вход сценария — как его примет HTTP', status: 'available', since: '1.10.0',
    change: 'пропущенное (или `null`) обязательное поле тела POST, которое HTTP отклонит (400 `InvalidInput`), а прямой вызов примет нулевым значением, — ошибка; то же, что `api.scenarioInputs: strict`',
    warning: 'scenario.http-input', error: 'scenario.http-input-strict', migrate: true,
  },
  {
    id: 'int64-string', title: 'Полный диапазон int64 в HTTP, событиях и SDK', status: 'planned',
    change: 'десятичные строки в HTTP и событиях, `bigint` в SDK, новый формат IR (docs/int64.md) — несовместимо для клиентов; нужен отдельный план с `evolve` и `api.breaking`',
  },
  {
    id: 'events-order', title: 'Порядок событий в ожидании', status: 'resolved',
    change: 'без несовместимости: `then.events` сравнивается по именам и кратности, строгий порядок — отдельное ожидание `eventsInOrder` (1.13.0)',
  },
];

const byId = new Map(DECISIONS.map(d => [d.id, d]));

// включённые решения проекта; неизвестный или нереализованный id — ошибка (profile.invalid у вызывающего)
export function adopted(profile: Profile): Set<string> {
  const raw = profile.adopt;
  if (raw !== undefined && (!Array.isArray(raw) || raw.some(x => typeof x !== 'string')))
    throw new Error('profile.yaml: adopt — список id решений из реестра (docs/breaking.md)');
  const ids = new Set<string>(raw ?? []);
  for (const id of ids) {
    const d = byId.get(id);
    const known = DECISIONS.filter(x => x.status === 'available').map(x => x.id).join(', ');
    if (!d) throw new Error(`profile.yaml: adopt — неизвестное решение «${id}»; известные: ${known}`);
    if (d.status === 'planned') throw new Error(`profile.yaml: adopt — решение «${id}» ещё не реализовано (нужен отдельный план); доступные: ${known}`);
    if (d.status === 'resolved') throw new Error(`profile.yaml: adopt — «${id}» решено без несовместимости, включать нечего: ${d.change}`);
  }
  const si = profile.api?.scenarioInputs;
  if (si !== undefined && si !== 'strict') throw new Error(`profile.yaml: api.scenarioInputs — только strict, а не «${si}»`);
  if (si === 'strict') ids.add('inputs-strict');   // прежний ключ (R56) — то же решение
  return ids;
}

// id решения по коду предупреждения старой формы — для поля breaking и подсказки перехода
export const decisionOfWarning = (code: string) => DECISIONS.find(d => d.warning === code)?.id;
export const adoptHint = (id: string) => `переход: specscript adopt ${id}`;

// таблица docs/breaking.md — из реестра (тест сверяет документ с реестром)
export function decisionsTable(): string {
  const status = { available: 'включается: `adopt`', planned: 'не начато', resolved: 'решено без несовместимости' } as const;
  return ['| id | Решение | Состояние | Что меняется | Старая форма | При включении | Переход |', '|---|---|---|---|---|---|---|',
    ...DECISIONS.map(d => `| \`${d.id}\` | ${d.title} | ${status[d.status]} | ${d.change} | ${d.warning ? `\`${d.warning}\` (с ${d.since})` : '—'} | ${d.error ? `\`${d.error}\`` : '—'} | ${d.migrate ? `\`specscript adopt ${d.id}\`` : '—'} |`)].join('\n');
}
