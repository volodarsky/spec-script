// Маршруты проекта через штатный сервер (e2e --main … --routes <файл>): api.routes профиля и @httpImpl. Прогон знает, какие они есть,
// адаптер проекта — как их вызвать (e2e-routes.d.ts). Маршрут команды повторяет её сценарии, остальные проверяет код адаптера.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { RouteAction, RouteAnswer, RouteCommand, RouteProbe, RouteRequest, RoutesAdapter } from '../e2e-routes.d.ts';
import { EnvironmentError, type E2EScenario, type E2EStep } from './e2e-plan.ts';
import { DEFAULT_AT, givenIds, ownerOf, type IR } from './lib.ts';
import { projectRoutes } from './operations.ts';

export type RouteInfo = { id: string; route: string; operations: string[]; from?: string };
export type RouteCase = RouteInfo & { method: string; path: string; call?: RouteCommand; probe?: RouteProbe;
  missing?: string };   // проверить нечем: маршрут объявлен, а проверки для него нет

export const routeInfo = ({ id, route, operations, from }: RouteCase): RouteInfo => ({ id, route, operations, ...(from && { from }) });
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const isProbe = (x: RouteCommand | RouteProbe): x is RouteProbe => 'check' in x;

export async function loadRoutes(file: string): Promise<RoutesAdapter> {
  const path = resolve(file);
  if (!existsSync(path)) throw new EnvironmentError(`--routes: нет файла ${file}`);
  let adapter: RoutesAdapter;
  try { adapter = (await import(pathToFileURL(path).href)).default; } catch (e) { throw new EnvironmentError(`--routes ${file}: ${String((e as Error).message).split('\n')[0]}`); }
  if (!adapter?.routes || typeof adapter.routes !== 'object') throw new EnvironmentError(`--routes ${file}: нет export default с routes`);
  return adapter;
}

export function routeCases(ir: IR, profile: any, catalog: E2EScenario[], adapter: RoutesAdapter, file: string): E2EScenario[] {
  const own = projectRoutes(ir, profile), names = new Set(own.map(r => `${r.method} ${r.path}`)), out: E2EScenario[] = [];
  const bad = (text: string): never => { throw new EnvironmentError(`--routes ${file}: ${text}`); };
  for (const k of Object.keys(adapter.routes)) if (!names.has(k)) bad(`маршрута «${k}» нет в api.routes и @httpImpl; есть ${[...names].join(', ') || 'ни одного'}`);
  for (const r of own) {
    const route = `${r.method} ${r.path}`, list = [adapter.routes[route] ?? []].flat(), head = { route, method: r.method, path: r.path, operations: r.commands };
    const lost = (missing: string, operations = r.commands, key = '') => { const id = `route~${slug(route)}${key && '~' + slug(key)}`;
      out.push({ id, title: `${route}${operations.length ? ` — ${operations.join(', ')}` : ''}`, file: 'profile.yaml', raw: undefined, steps: [], applicable: true, required: true, route: { ...head, id, operations, missing } }); };
    if (!list.length) { lost(`нет проверки в ${file}`); continue; }
    for (const [n, x] of list.entries()) {
      if (typeof (x as any).check !== 'function' && typeof (x as any).request !== 'function') bad(`${route}: нужна функция request (команда) или check со scenario (своя проверка)`);
      if (isProbe(x)) {
        const from = catalog.find(s => s.id === x.scenario) ?? bad(`${route}: нет сценария ${x.scenario}`), id = `${from.id}~${slug(route)}${n ? `-${n + 1}` : ''}`;
        out.push({ ...from, id, title: `${route}: своя проверка на данных «${from.title}»`, steps: [{ ...from.steps[0], net: true }],
          applicable: true, required: true, reason: undefined, route: { ...head, id, from: from.id, probe: x } });
      }
    }
    const call = list.find((x): x is RouteCommand => !isProbe(x));
    if (call) {
      if (!r.commands.length) bad(`${route}: маршрут не про команду — нужна своя проверка: scenario и check`);
      for (const op of r.commands) {
        const command = op.split('.')[1], fit = catalog.filter(s => !s.flow && s.steps[0].sc.when?.command === command && ir.actors.includes(s.steps[0].sc.when.actor));
        if (!fit.length) lost('у команды нет сценария от участника, который входит по HTTP', [op], op);
        for (const s of fit) {
          const id = `${s.id}~${slug(route)}`, { reason: _, file: _file, timer: _timer, message: _message, gap: _gap, ...step } = s.steps[0];
          out.push({ ...s, id, title: `${s.title} — ${route}`, steps: [{ ...step, net: true }], applicable: true, required: true, reason: undefined, route: { ...head, id, operations: [op], from: s.id, call } });
        }
      }
    }
    // команда есть в маршруте, а повторить её нечем: своя проверка о её правах и эффектах прогону ничего не говорит
    else if (r.commands.length) for (const op of r.commands) lost(`маршрут выполняет ${op}, а в ${file} нет request — сценарии команды через него не повторены`, [op], op);
  }
  return out;
}

export function actionOf(ir: IR, x: E2EScenario, s: E2EStep): RouteAction {
  const sc: any = s.sc, op = sc.when ?? sc.query ?? sc.read, type = sc.when ? ownerOf(ir, sc.when.command) : sc.read?.type;
  const own = type && !(sc.when && (ir.aggregates[type].commands[sc.when.command] as any).factory), target = own ? sc.when?.on ?? sc.read?.id ?? givenIds(ir, sc.given, type)[0] : undefined;
  return { scenario: x.route!.from!, ...(sc.when && { command: sc.when.command }), role: op.actor, ...(op.as && { actor: op.as }), ...(target !== undefined && { target: String(target) }), args: sc.when?.args ?? {}, given: sc.given };
}

/** Путь запроса; значение, которого в маршруте нет или не хватает, — ошибка адаптера, а не поведение сервиса. */
export function pathOf(x: RouteCase, r: RouteRequest, target?: string): string {
  const params: Record<string, string> = { ...(target !== undefined && { id: target }), ...r.params };
  const path = x.path.replace('{$}', '').replace(/\{(\w+)(\.\.\.)?\}/g, (_, k: string, rest: string) => {
    const v = params[k];
    if (v === undefined) throw new EnvironmentError(`--routes, ${x.route}: не задано значение {${k}} — верните его в params`);
    return rest ? v.split('/').map(encodeURIComponent).join('/') : encodeURIComponent(v);
  });
  const query = new URLSearchParams(r.query).toString();
  return path + (query && `?${query}`);
}

const PLAIN = (b: unknown) => typeof b === 'string' || b instanceof Uint8Array || b instanceof URLSearchParams || b instanceof FormData || b instanceof Blob;
export async function requestRoute(base: string, x: RouteCase, r: RouteRequest, who: Record<string, string>, target?: string): Promise<RouteAnswer> {
  const json = r.body !== undefined && !PLAIN(r.body);
  const res = await fetch(base + pathOf(x, r, target), { method: x.method, redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { ...who, ...(json && { 'Content-Type': 'application/json' }), ...r.headers },
    ...(r.body !== undefined && { body: (json ? JSON.stringify(r.body) : r.body) as BodyInit }) });
  const bytes = new Uint8Array(await res.arrayBuffer()), text = new TextDecoder().decode(bytes);
  let parsed: unknown;
  try { parsed = text ? JSON.parse(text) : undefined; } catch { /* не JSON */ }
  return { status: res.status, headers: Object.fromEntries(res.headers), bytes, text, json: parsed };
}
export const momentOf = (s: E2EStep): string => { const sc: any = s.sc; return (sc.when ?? sc.query ?? sc.read).at ?? DEFAULT_AT; };
