// Ускорения поиска (1.89.2) не меняют ответа: быстрый путь сверяется с простым — разобранные выражения и только нужные имена, вид команды у
// удержанной модели, сценарии команды по индексу. Повтор — FAST_SEED=N; больше примеров — FAST_CASES=100.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { scenariosOf } from './explore-properties.ts';
import { hold } from './held.ts';
import { celValue, loadIR, Missing, ownerOf, scenarioInteger, setJsonFields, slowCel } from './lib.ts';

const SEED = Number(process.env.FAST_SEED ?? 1), CASES = Number(process.env.FAST_CASES ?? 12);
const at = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url)), projects = [at('examples/vetclinic'), at('tools/lab')];
const TRICKY = ['size(self) > 1', 'self == self', '{"a": self}.a.n == 1', 'has(self.n) ? self.n : 0', 'self["n"]', '[self].map(x, x.n)', 'self.items.filter(self, self.n > 1).size()', 'input.self.n', "'self' + self.name", 'self.n + ', 'missing.n > 0 || true', 'self . n'];

test('условия модели: быстрое вычисление даёт то же значение, ту же ошибку и то же обращение к отсутствующей записи', () => {
  let seed = SEED >>> 0; const r = (n: number) => { seed = (seed + 0x6D2B79F5) >>> 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) % n; };
  let values = 0, errors = 0, missing = 0;
  for (const dir of projects) {
    const ir: any = loadIR(join(dir, 'out/model.ir.json')), exprs = new Set(TRICKY);
    (function walk(x: any) { if (typeof x === 'string') { if (x.length < 600 && /\b(self|input|actor|now)\b/.test(x)) exprs.add(x); } else if (x && typeof x === 'object') Object.values(x).forEach(walk); })(ir);
    setJsonFields(Object.values<any>(ir.aggregates).flatMap(a => Object.entries<any>(a.fields).filter(([, f]) => f.type === 'json').map(([n]) => n)));
    assert.ok(exprs.size > 100, dir);
    for (const e of exprs) {
      const words = [...new Set(e.match(/[A-Za-z_]\w*/g) ?? []), 'n', 'junk'];
      const value = (depth: number): unknown => [() => r(20) - 5, () => ['a', '', '2026-01-02T10:00:00Z', 'Paid', 'Active'][r(5)], () => !r(2), () => null, () => new Missing('связь'), () => (depth > 1 ? 1 : [value(depth + 1), value(depth + 1)]), () => (depth > 1 ? 'x' : Object.fromEntries(words.slice(0, 12).map(w => [w, value(depth + 1)])))][r(7)]();
      for (let i = 0; i < CASES; i++) {
        const ctx = Object.fromEntries([...words, 'self', 'input', 'actor'].filter(() => r(7)).map(w => [w, ['self', 'input', 'actor'].includes(w) ? Object.fromEntries(words.map(k => [k, value(1)])) : value(0)]));
        const look = (prepare?: typeof slowCel) => { try { return ['значение', celValue(e, ctx, scenarioInteger, prepare as any)]; } catch (x: any) { return [x.constructor.name, x.message]; } };
        const fast = look(), slow = look(slowCel);
        assert.deepEqual(fast, slow, `FAST_SEED=${SEED}: ${e}`);
        if (fast[0] === 'значение') values++; else if (fast[0] === 'MissingRecord') missing++; else errors++;
      }
    }
  }
  assert.ok(values > 500 && errors > 100 && missing > 100, `проверка не пустая: значений ${values}, ошибок ${errors}, без записи ${missing}`);
});

test('вид команды и её сценарии: индекс отвечает как перебор; добавленный сценарий виден', () => {
  for (const dir of projects) {
    const ir: any = loadIR(join(dir, 'out/model.ir.json')), held = hold(loadIR(join(dir, 'out/model.ir.json'))), commands = Object.values<any>(ir.aggregates).flatMap(a => Object.keys(a.commands));
    for (const c of [...commands, 'НетТакой']) assert.equal(ownerOf(held, c), ownerOf(ir, c), c);
    const files: any[] = readdirSync(join(dir, 'spec')).filter(f => f.endsWith('.scenarios.yaml')).sort().map(f => ({ path: f, scenarios: parse(readFileSync(join(dir, 'spec', f), 'utf8')).scenarios.map((x: any) => (x.when ? { ...x, when: { command: Object.keys(x.when)[0] } } : x)) }));   // форма загрузчика
    const slow = (c: string) => files.flatMap(f => f.scenarios).filter((s: any) => s.when?.command === c), same = () => { for (const c of commands) assert.deepEqual(scenariosOf(files, c), slow(c), c); };
    assert.ok(commands.some(c => slow(c).length > 1));
    same();
    const [first] = files.flatMap(f => f.scenarios).filter((s: any) => s.when);
    files[0].scenarios.push({ ...first, id: 'ещё один' });
    same();
  }
});
