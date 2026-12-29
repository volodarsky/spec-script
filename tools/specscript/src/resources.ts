// Внешние хранилища сервиса — раздел resources в profile.yaml. Модель о них не знает: имя и требования — в профиле, адреса и ключи —
// только в переменных окружения. Раздел строгий: незнакомый ключ — ошибка, иначе опечатка в retention тихо оставит файлы без защиты.
export type Resource = { name: string; go: string; envPrefix: string; required: boolean; retention: boolean; deferred: boolean };   // deferred — check: deferred: команда ждёт проверки файла

const KEYS = ['kind', 'provider', 'required', 'retention', 'check', 'envPrefix'];
const ENV = /^[A-Z][A-Z0-9_]*$/;
// переменные s3rt.FromEnv
const VARS = ['ENDPOINT', 'PUBLIC_ENDPOINT', 'REGION', 'BUCKET', 'PATH_STYLE', 'INSECURE', 'ACCESS_KEY', 'SECRET_KEY'];
const METHODS = ['Problems', 'Ready'];   // методы app.Resources: поле с таким именем Go не примет

export const envPrefixOf = (p: any): string => p?.project?.envPrefix ?? String(p?.project?.name ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '_');
/** svc.WithinCommand нужен: есть хранилища или storage.withinCommand. */
export const withinEnabled = (p: any): boolean => p?.storage?.withinCommand === true || readResources(p).list.length > 0;
const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();

/** Хранилища профиля и ошибки в нём: путь и что нужно. */
export function readResources(p: any): { list: Resource[]; problems: string[] } {
  const list: Resource[] = [], problems: string[] = [], section = p?.resources;
  if (section === undefined || section === null) return { list, problems };
  if (typeof section !== 'object' || Array.isArray(section)) return { list, problems };   // форму уже назвал profileProblems
  const prefix = envPrefixOf(p), vars = new Map<string, string>();
  for (const [name, raw] of Object.entries<any>(section)) {
    const at = `resources.${name}`, before = problems.length;
    if (!/^[a-z][A-Za-z0-9]*$/.test(name)) problems.push(`${at} — имя латиницей с маленькой буквы, например documents`);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    for (const k of Object.keys(raw)) if (!KEYS.includes(k)) problems.push(`${at}.${k} — незнакомый ключ; есть ${KEYS.join(', ')}`);
    if (raw.kind !== 'objectStorage') problems.push(`${at}.kind — нужно objectStorage, другого вида пока нет`);
    if (raw.provider !== 's3') problems.push(`${at}.provider — нужно s3 (AWS S3, MinIO), другого поставщика пока нет`);
    for (const k of ['required', 'retention']) if (raw[k] !== undefined && typeof raw[k] !== 'boolean') problems.push(`${at}.${k} — true или false`);
    if (raw.check !== undefined && raw.check !== 'deferred') problems.push(`${at}.check — deferred: команда выполнится, когда файл проверят; без ключа — сразу`);
    const envPrefix = raw.envPrefix ?? `${prefix}_${snake(name)}`, go = name[0].toUpperCase() + name.slice(1);
    if (typeof envPrefix !== 'string' || !ENV.test(envPrefix)) problems.push(`${at}.envPrefix — латиница в верхнем регистре, цифры, _ (например VET_DOCUMENTS)`);
    if (METHODS.includes(go)) problems.push(`${at} — имя занято методом app.Resources, возьмите другое`);
    if (problems.length > before) continue;
    // общий префикс или docs и docs_public: DOCS_PUBLIC_ENDPOINT читали бы оба
    const clash = VARS.map(v => `${envPrefix}_${v}`).find(v => vars.has(v));
    if (clash) { problems.push(`${at}.envPrefix — переменную ${clash} уже читает ${vars.get(clash)}`); continue; }
    for (const v of VARS) vars.set(`${envPrefix}_${v}`, `resources.${name}`);
    list.push({ name, go, envPrefix, required: raw.required !== false, retention: raw.retention === true, deferred: raw.check === 'deferred' });
  }
  if (list.length && (p.storage?.kind !== 'postgres' || p.api?.kind !== 'http' || p.project?.app === false))
    problems.push('resources — хранилища подключает go/app: нужны storage.kind: postgres, api.kind: http и нет project.app: false; в своей точке запуска — s3rt.FromEnv');
  return { list, problems };
}
