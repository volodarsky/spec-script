// Матрица, подключённая к книге (render --matrix). Обычный render её не подключает.
import type { Execution } from './execution.ts';

export type Attached = { execution: Execution; dir: string; page: string };   // dir — куда писать книгу; page — от неё до e2e.html
let current: Attached | undefined;
export const attach = (x: Attached) => { current = x; };
export const attached = () => current;
