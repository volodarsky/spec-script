// Контракт событий сервиса: файл AsyncAPI или каталог проекта (routes, e2e --services). Непригодный — исключение с причиной.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseJsonNumbers } from './exact.ts';
import { processesOf, stepOf, subscriptions } from './event-process.ts';
import type { Contract } from './event-routes.ts';
import { checkHandlers } from './handlers.ts';
import { parseIR } from './lib.ts';
import { buildRel, loadProfile } from './rel.ts';

const bad = (text: string): never => { throw new Error(text); };
export function readContract(file: string): any {
  if (!existsSync(file)) return bad(`нет файла ${file}`);
  let doc: any;
  try { doc = parseJsonNumbers(readFileSync(file, 'utf8')); } catch (e) { return bad(`${file}: ${(e as Error).message}`); }
  const map = (x: unknown) => typeof x === 'object' && x !== null && !Array.isArray(x);
  if (typeof doc?.asyncapi === 'string' && !/^3\.\d+\.\d+(-[\w.]+)?$/.test(doc.asyncapi)) return bad(`${file}: AsyncAPI ${doc.asyncapi} не читается — нужна версия 3`);
  return typeof doc?.asyncapi !== 'string' || !map(doc.channels) || !map(doc.operations) ? bad(`${file}: не контракт AsyncAPI 3 с channels и operations`) : doc;
}
export const nameOf = (doc: any, path: string) => String(doc.info?.title ?? path).replace(/ events$/, '');
// проект — каталог: кроме контракта, известны модель, профиль и код. Без брокера контракта нет: остаётся процесс внутри сервиса
export function projectContract(path: string): Contract {
  const within = <T>(f: () => T): T => { try { return f(); } catch (e) { return bad(`${path}: ${(e as Error).message}`); } };
  const profile = within(() => loadProfile(join(path, 'profile.yaml'))), go = profile.project?.goDir ?? 'go', file = join(path, go, 'kafka/zz_asyncapi.json'), model = join(path, 'out/model.ir.json');
  if (!existsSync(file) && (profile.events?.broker || !existsSync(model))) return bad(`${path}: нет контракта событий ${file} — нужен npm run gen`);
  const doc = existsSync(file) ? readContract(file) : { channels: {}, operations: {} };
  const service = nameOf(doc, profile.events?.source ?? profile.project?.name ?? path);
  if (!existsSync(model)) return profile.handlers?.length ? bad(`${path}: нет ${model} — нужен npm run gen`) : { service, doc, file };
  return within(() => {
    const ir = parseIR(readFileSync(model, 'utf8'), model), handlers = checkHandlers(ir, profile.handlers, path).filter(h => !h.on.includes('.'));
    const tables = profile.storage?.kind === 'postgres' ? Object.fromEntries(buildRel(ir, profile).tables.filter(t => t.role === 'root').map(t => [t.aggregate, t.name])) : {};
    const found = subscriptions(ir, join(path, go, 'impl')).map(s => ({ ...s, file: join(go, 'impl', s.file) }));
    return { service, doc, file, ...(handlers.length ? { handlers } : {}), processes: processesOf(service, ir, handlers, found, tables), step: (op: string) => stepOf(ir, op, tables) };
  });
}
