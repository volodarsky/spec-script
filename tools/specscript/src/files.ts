// Файлы модели (File, @file): где в записях лежат номера файлов, какие маршруты сервис делает сам и какое хранилище им нужно.
import { readResources, type Resource } from './resources.ts';
import { httpRoutes } from './http.ts';
import { pascal } from './cel-go.ts';

/** Поля File: параметр команды типа File — это четыре её параметра. */
export const FILE_PARAMS = ['fileId', 'fileName', 'contentType', 'size'] as const;

/** Виды, которые сервис узнаёт по содержимому (filert.Accept.Types). text/html и SVG не принимаются: внутри бывает скрипт. */
export const OFFICE = ['document', 'sheet', 'presentation'].map(x => `application/vnd.openxmlformats-officedocument.${{ document: 'wordprocessingml', sheet: 'spreadsheetml', presentation: 'presentationml' }[x]}.${x}`);
export const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/zip', 'text/plain', ...OFFICE];

const UNITS: Record<string, number> = { KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 };
/** «20MB» → байты; не размер — undefined. */
export function fileSize(s: unknown): number | undefined {
  const m = typeof s === 'string' ? /^([1-9]\d{0,5})(KB|MB|GB)$/.exec(s) : null;
  return m ? Number(m[1]) * UNITS[m[2]] : undefined;
}

type Ir = any;
const holds = (ir: Ir, f: any, seen: string[] = []): boolean => !!f.file || (f.type === 'list' ? holds(ir, f.of, seen)
  : f.type === 'model' && !seen.includes(f.model) && Object.values<any>(ir.types[f.model] ?? {}).some(x => holds(ir, x, [...seen, f.model])));

/** Записи, у которых есть файлы. */
export const fileAggregates = (ir: Ir): string[] => Object.entries<any>(ir.aggregates).filter(([, a]) => Object.values<any>(a.fields).some(f => holds(ir, f))).map(([n]) => n);

/** Go: собрать номера файлов значения v в ids. */
export function goFileIDs(ir: Ir, fields: Record<string, any>, v: string, ind = '\t', depth = 0): string {
  let s = '';
  for (const [n, f] of Object.entries<any>(fields)) {
    if (!holds(ir, f)) continue;
    const x = `${v}.${pascal(n)}`;
    if (f.file) s += f.optional ? `${ind}if ${x} != nil {\n${ind}\tids = append(ids, *${x})\n${ind}}\n` : `${ind}ids = append(ids, ${x})\n`;
    else if (f.type === 'model') s += f.optional ? `${ind}if ${x} != nil {\n${goFileIDs(ir, ir.types[f.model], x, ind + '\t', depth)}${ind}}\n` : goFileIDs(ir, ir.types[f.model], x, ind, depth);
    else {
      const e = `e${depth || ''}`;
      s += `${ind}for _, ${e} := range ${x} {\n${goFileIDs(ir, ir.types[f.of.model], e, ind + '\t', depth + 1)}${ind}}\n`;
    }
  }
  return s;
}

export type FilePlan = { resources: Resource[]; aggregates: string[]; opens: { agg: string; path: string; view?: string }[] };
/** Что сервис делает с файлами модели сам. Хранилища — из @file; команд с ним нет — единственное в профиле. undefined — ничего. */
export function filePlan(ir: Ir, profile: any): FilePlan | undefined {
  const { list } = readResources(profile), aggregates = fileAggregates(ir);
  const cmds = Object.values<any>(ir.aggregates).flatMap(a => Object.values<any>(a.commands)).filter(c => c.file);
  const resources = cmds.length ? list.filter(r => cmds.some(c => c.file.resource === r.name)) : aggregates.length && list.length === 1 ? list : [];
  if (!resources.length) return;
  const { bases } = httpRoutes(ir);
  const opens = aggregates.flatMap(agg => {
    const a = ir.aggregates[agg], view = Object.values<any>(a.commands).map(c => c.file?.open ?? c.fileOpen).find(Boolean) as string | undefined;
    return a.read?.none && !view ? [] : [{ agg, path: `${bases[agg]}/{id}/files/{file}`, ...(view ? { view } : {}) }];
  });
  return { resources, aggregates, opens };
}

/** Отложена ли команда с файлом до его проверки (resources.<имя>.check: deferred). */
export const deferredFile = (profile: any, resource: string): boolean => readResources(profile).list.some(r => r.name === resource && r.deferred);
/** Загрузки, которые ждут проверки: их видит только приложивший. */
export const UPLOADS_PATH = '/uploads';

/** Ошибки профиля против модели: команда и что не так. */
export function fileProblems(ir: Ir, profile: any): { aggregate: string; command: string; message: string }[] {
  const names = readResources(profile).list.map(r => r.name);
  return Object.entries<any>(ir.aggregates).flatMap(([aggregate, a]) => Object.entries<any>(a.commands)
    .filter(([, c]) => c.file && !names.includes(c.file.resource))
    .map(([command, c]) => ({ aggregate, command, message: `${aggregate}.${command}: @file — хранилища «${c.file.resource}» нет в resources профиля (${names.length ? `есть ${names.join(', ')}` : 'раздела нет'})` })));
}

// Проба команды до приёма файла идёт с пробными видом и размером. Если от них зависит правило, ветка, вызов, вычисляемое значение
// или инвариант записи, пробных мало — нужен сам файл. Простая запись в поле ('size': input.size) не в счёт.
export function fileExact(ir: any, agg: string, cmd: string): boolean {
  const { params: _p, file: _f, letSrc: _s, ...rest } = ir.aggregates[agg].commands[cmd];
  const own = JSON.stringify({ ...rest, guards: (rest.guards ?? []).filter((g: any) => !(FILE_PARAMS as readonly string[]).includes(g.param)) });
  if (/\binput\.(contentType|size)\b/.test(own.replace(/'(contentType|size)': input\.\1\b/g, ''))) return true;
  const touched = Object.keys(ir.aggregates).filter(a => a === agg || own.includes(`"${a}"`) || own.includes(`"${a}.`));
  return touched.some(a => /\.(contentType|size)\b(?!\()/.test(JSON.stringify(ir.aggregates[a].invariants ?? [])));
}
