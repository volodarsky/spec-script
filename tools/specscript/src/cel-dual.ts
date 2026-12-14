// Двойной разбор на время перехода (этап 3, D4): translate из cel-go.ts и типизированный разбор
// из cel-typed.ts на одном выражении с одной областью имён. Включается SPECSCRIPT_DUAL_PARSE=1:
// npm test и verify проектов с ним проверяют, что новый разбор понимает каждое выражение так же.
import { createCelTyped } from './cel-typed.ts';
import { fieldPaths } from './dependencies.ts';
import type { Scope, T } from './cel-go.ts';

type Typed = ReturnType<typeof createCelTyped>;
// SPECSCRIPT_DUAL_PARSE=stats — в конце процесса число сравнённых выражений (что прогон действительно был)
let compared = 0;
if (process.env.SPECSCRIPT_DUAL_PARSE === 'stats') process.on('exit', () => console.error(`двойной разбор: сравнено ${compared}`));

export const dualParse = {
  create: (ir: any, pascal: (s: string) => string): Typed => createCelTyped(ir, pascal),
  compare(typed: Typed, expr: string, scope: Scope, want: T | undefined, assume: string | undefined,
    type: T | undefined, error: string | undefined, needs: string[], show: (t: T) => string) {
    compared++;
    let r, err: string | undefined;
    try { r = typed.resolve(expr, scope, want, assume); } catch (e: any) { err = e.message; }
    const problems: string[] = [];
    if (error !== err) problems.push(`ошибка: ${error ?? 'нет'} ≠ ${err ?? 'нет'}`);
    if (r && type && show(r.type) !== show(type)) problems.push(`тип: ${show(type)} ≠ ${show(r.type)}`);
    if (r && !error) {
      const lost = needs.filter(x => !r.loaders.includes(x));
      if (lost.length) problems.push(`загрузчики: нет ${lost.join(', ')}`);
      const paths = fieldPaths(expr);
      const a = [...paths].filter(p => !r.reads.has(p)), b = [...r.reads].filter(p => !paths.has(p));
      if (a.length || b.length) problems.push(`пути: только в fieldPaths ${a.join(', ') || '—'}; только в разборе ${b.join(', ') || '—'}`);
    }
    if (problems.length) throw new Error(`двойной разбор «${expr}»${assume ? ` при «${assume}»` : ''}: ${problems.join('; ')}`);
  },
};
