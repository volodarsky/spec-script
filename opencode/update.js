// Версия плагина и есть ли новее (issue #21). OpenCode у пакета из git показывает коммит, а не номер версии, и о новой
// версии при закреплённом теге не сообщает — поэтому номер и сравнение свои.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './skills.js';

export const REPO = 'volodarsky/spec-script';
/** Ветка с последним выпуском пакета (её двигает release.sh): за ней OpenCode следит сам и умеет обновлять. */
export const LATEST = `github:${REPO}#npm-latest`;
const LATEST_PACKAGE = `https://raw.githubusercontent.com/${REPO}/npm-latest/package.json`;
/** Сама проверка при запуске — не чаще раза в сутки. */
export const DAY = 24 * 60 * 60 * 1000;

const VERSION = /^\d+\.\d+\.\d+$/;

/** Установленная версия — из package.json плагина. */
export function installed(root = ROOT)         {
  return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
}

/** a новее b (X.Y.Z). */
export function newer(a        , b        )          {
  if (!VERSION.test(a) || !VERSION.test(b)) return false;
  const [x, y] = [a, b].map(v => v.split('.').map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

/** Последняя выпущенная версия — с GitHub; наружу не передаётся ничего, кроме самого запроса файла. */
export async function latest(get               = fetch)                  {
  const r = await get(LATEST_PACKAGE, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`GitHub: ${r.status}`);
  const { version } = await r.json()                         ;
  if (typeof version !== 'string' || !VERSION.test(version)) throw new Error('GitHub: в package.json нет версии');
  return version;
}

/** Как обновить плагин, подключённый этим адресом, если OpenCode сам этого не умеет (тег не двигается). */
export function manual(target                    )         {
  return [...(target ? [`opencode plugin remove ${target}`] : []), `opencode plugin add ${LATEST}`].join('\n');
}
