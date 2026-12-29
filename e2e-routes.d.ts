// Проверка маршрутов, которые пишет проект (specscript e2e --main … --routes <файл>): docs/e2e.md, «Маршруты проекта».
//
//   import type { RoutesAdapter } from '@specdev/specscript/e2e-routes';
//   export default { routes: {
//     'PUT /labels/{id}/color': { request: a => ({ body: new URLSearchParams({ color: String(a.args.color) }) }) },
//     'GET /labels/{id}/print': { scenario: 'label/recolor', check: async c => { … } },
//   } } satisfies RoutesAdapter;

/** Что делает сценарий: команда, участник, данные и запись, над которой она выполняется. */
export type RouteAction = { scenario: string; command?: string; role: string; actor?: string; target?: string; args: Record<string, unknown>; given: Record<string, unknown[]> };

export type RouteRequest = {
  /** Значения в пути, кроме {id}: он — запись сценария. */
  params?: Record<string, string>;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  /** Объект и список отправляются как JSON, остальное — как есть. */
  body?: unknown;
};
export type RouteAnswer = { status: number; headers: Record<string, string>; bytes: Uint8Array; text: string; json: unknown };

/** Маршрут команды: прогон повторяет её сценарии через него. Ожидания — из сценариев: записи, события, отказ, код ответа отказа. */
export type RouteCommand = {
  request: (a: RouteAction) => RouteRequest;
  /** Код отказа, если тело ответа — не { error }. */
  error?: (r: RouteAnswer) => string | undefined;
  /** Код успешного ответа; не задан — любой меньше 400. */
  status?: number;
};

/** Своя проверка маршрута на исходных данных сценария: скачивание, готовность, печатная форма. */
export type RouteProbe = { scenario: string; check: (c: RouteProbeContext) => Promise<void> | void };
export type RouteProbeContext = RouteAction & {
  /** Запрос к маршруту от участника сценария; as — от другого, null — без участника. */
  request: (r?: RouteRequest & { as?: { role: string; actor?: string } | null }) => Promise<RouteAnswer>;
  /** Сравнить: в отчёт попадут название и, при расхождении, оба значения. */
  expect: (what: string, actual: unknown, expected: unknown) => void;
};

/** Ключ — маршрут, как в api.routes профиля; у команды из @httpImpl — её метод и полный путь. */
export type RoutesAdapter = { routes: Record<string, RouteCommand | RouteProbe | (RouteCommand | RouteProbe)[]> };
