// Форма profile.yaml: где нужен объект, где список, где строка. Проверяется один раз при чтении профиля, поэтому дальше ни генератор, ни
// отчёт не наткнутся на null вместо настроек. Смысл значений (есть ли такой агрегат, верен ли пояс) проверяет тот, кто их берёт;
// незнакомые ключи не ошибка (кроме resources — resources.ts). Пустое значение ключа («tables:») — то же, что его отсутствие; пустой элемент списка или карты — ошибка.
import { readResources } from './resources.ts';

type Shape = { is: 'строка' | 'любое' } | { is: 'объект'; keys?: Record<string, Shape>; each?: Shape } | { is: 'список'; each: Shape } | { is: 'одно из'; of: Shape[] };
const text: Shape = { is: 'строка' }, any: Shape = { is: 'любое' };
const obj = (keys: Record<string, Shape>): Shape => ({ is: 'объект', keys }), map = (each: Shape): Shape => ({ is: 'объект', each }), list = (each: Shape): Shape => ({ is: 'список', each });
const either = (...of: Shape[]): Shape => ({ is: 'одно из', of });

const PROFILE: Shape = obj({
  contexts: map(obj({ aggregates: list(text) })),
  project: obj({ name: text, module: text, model: text, goDir: text, timezone: text, lang: text, envPrefix: text }),
  errors: obj({ builtinLabels: map(text) }),
  render: obj({ tokens: either(text, list(text)), css: either(text, list(text)) }),
  storage: obj({ schema: text, sqlDir: text, models: text, migrations: obj({ dir: text }), idPrefix: map(text), naming: map(text),
    tables: map(obj({ columns: map(text), indexes: list(list(text)), arrays: list(text), hostedIn: obj({}), extra: obj({ fields: either(list(text), map(text)) }),
      members: obj({ roles: obj({}), fields: map(text) }), part: map(obj({ fields: map(text) })) })) }),
  events: obj({ topics: map(either(text, map(either(text, obj({ topic: text, key: text, headers: list(text), format: text }))))) }),
  api: obj({ session: obj({}), routes: obj({}), ts: obj({}), auth: map(obj({})) }),
  resources: map(obj({})),
  e2e: obj({ required: map(any) }),
});

const nameOf = (s: Shape): string => (s.is === 'одно из' ? s.of.map(nameOf).join(' или ') : s.is);
const kind = (x: unknown) => (typeof x === 'string' ? 'строка' : Array.isArray(x) ? 'список' : x && typeof x === 'object' ? 'объект' : undefined);
const said = (x: unknown) => (x === null ? 'пусто' : kind(x) ?? String(x));

/** Ошибки формы: место и что нужно. */
export function profileProblems(profile: unknown): string[] {
  const out: string[] = [];
  const walk = (x: unknown, s: Shape, at: string[]) => {
    if (s.is === 'любое') return;
    if (s.is === 'одно из') { const fits = s.of.find(o => o.is === kind(x)); if (fits) return walk(x, fits, at); }
    if (s.is !== kind(x)) { out.push(`${at.join('.') || 'профиль'} — ${nameOf(s) === 'строка' ? 'нужна' : 'нужен'} ${nameOf(s)}, а здесь ${said(x)}`); return; }
    if (s.is === 'список') (x as unknown[]).forEach((v, i) => walk(v, s.each, [...at, String(i)]));
    if (s.is === 'объект') for (const [k, v] of Object.entries(x as object)) {
      const inner = s.each ?? (s.keys && Object.hasOwn(s.keys, k) ? s.keys[k] : undefined);
      if (inner && !(s.keys && v === null)) walk(v, inner, [...at, k]);
    }
  };
  walk(profile, PROFILE, []);
  return [...out, ...readResources(profile).problems];
}
