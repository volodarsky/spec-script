// Встроенные ошибки (specrt.Err…) и их HTTP-статус: у них нет @error в модели, подпись проекта — errors.builtinLabels.
export const BUILTIN_ERROR_STATUS: Record<string, number> = { NoWorkCalendar: 422, NotFound: 404, AlreadyExists: 409, ActorNotAllowed: 403, InvalidInput: 400,
  Conflict: 409, PreconditionFailed: 412, Unauthenticated: 401, IdempotencyKeyReused: 422, OperationDisabled: 403 };
export function builtinErrorLabels(p: { errors?: unknown }): Record<string, string> | undefined {
  const e: any = p.errors;
  if (e === undefined || e === null) return;
  const map = (x: any) => !!x && typeof x === 'object' && !Array.isArray(x);
  if (!map(e)) throw new Error('profile.yaml: errors — раздел с ключом builtinLabels');
  for (const k of Object.keys(e)) if (k !== 'builtinLabels') throw new Error(`profile.yaml: errors.${k} — нет такой настройки (есть builtinLabels)`);
  const l = e.builtinLabels;
  if (l === undefined || l === null) return;
  if (!map(l)) throw new Error('profile.yaml: errors.builtinLabels — код встроенной ошибки: подпись');
  for (const [code, text] of Object.entries(l)) {
    if (!Object.hasOwn(BUILTIN_ERROR_STATUS, code)) throw new Error(`profile.yaml: errors.builtinLabels.${code} — нет такой встроенной ошибки (есть ${Object.keys(BUILTIN_ERROR_STATUS).join(', ')}); подпись ошибки модели — @label у @error`);
    if (typeof text !== 'string' || !text.trim()) throw new Error(`profile.yaml: errors.builtinLabels.${code} — нужен непустой текст`);
  }
  return Object.keys(l).length ? Object.fromEntries(Object.entries<string>(l).map(([k, v]) => [k, v.trim()])) : undefined;
}
