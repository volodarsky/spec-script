// Прогоны, подключённые к книге: матрица (render --matrix) и обмен между сервисами (render --services), замеры SQL (render --cost). Обычный render её не подключает.
import type { Execution } from './execution.ts';

export type Attached = { execution?: { marks: Execution; page: string }; dir: string; pages?: Record<string, string>; costs?: Map<string, string> };   // dir — куда писать книгу; page — от неё до e2e.html; pages — страницы вместо out/*.md; costs — замеры SQL по команде
let current: Attached | undefined;
export const attach = (x: Attached) => { current = x; };
export const attached = () => current;
