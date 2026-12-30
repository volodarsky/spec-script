// Маршруты в рукописном Go проекта: первый аргумент Handle и HandleFunc. Подсказка для check — забытое объявление видно без запуска.
// Что маршрут есть на самом деле, проверяет сервис при старте (api.CheckRoutes): собранный по частям путь из текста не прочитать.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

                                                                    
                                                                    

/** Строки и код Go по порядку; комментарии и символы ('"') пропущены. */
function tokens(src        )          {
  const out          = [], re = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|`([^`]*)`|"((?:[^"\\\n]|\\.)*)"|'(?:[^'\\\n]|\\.)+'|[A-Za-z_]\w*|\s+|[\s\S]/g;
  let line = 1;
  for (const m of src.matchAll(re)) {
    const s = m[0];
    if (m[1] !== undefined || m[2] !== undefined) out.push({ kind: 'text', value: m[1] ?? m[2].replace(/\\(.)/g, '$1'), line });
    else if (!/^(\/[/*]|'|\s)/.test(s)) out.push({ kind: 'code', value: s, line });
    line += s.split('\n').length - 1;
  }
  return out;
}

/** «api.BasePath + "/x"» → путь; что-то другое в сумме — undefined. */
function pattern(ts         , at        , basePath        )                     {
  let out = '';
  for (let i = at; ; i++) {
    const t = ts[i];
    if (t?.kind === 'text') out += t.value;
    else if (t?.value === 'api' && ts[i + 1]?.value === '.' && ts[i + 2]?.value === 'BasePath') { out += basePath; i += 2; }
    else return undefined;
    const next = ts[++i];
    if (next?.value === ',' && next.kind === 'code') return out;
    if (next?.value !== '+' || next.kind !== 'code') return undefined;
  }
}

export const goSources = (dir        ) => (existsSync(dir) ? readdirSync(dir, { recursive: true })             : [])
  .filter(f => f.endsWith('.go') && !f.endsWith('_test.go') && !/(^|[\\/])(zz_|vendor[\\/]|testdata[\\/])/.test(f)).sort();

/** routes — прочитанные регистрации; texts — все строки кода: маршрут, переданный через свою функцию, найдётся среди них. */
export function goRoutes(dir        , basePath = '')                                         {
  const routes            = [], texts           = [];
  for (const file of goSources(dir)) {
    const ts = tokens(readFileSync(join(dir, file), 'utf8'));
    ts.forEach((t, i) => {
      if (t.kind === 'text') texts.push(t.value);
      if (t.kind !== 'code' || !/^Handle(Func)?$/.test(t.value) || ts[i - 1]?.value !== '.' || ts[i + 1]?.value !== '(') return;
      const route = pattern(ts, i + 2, basePath);
      if (route !== undefined) routes.push({ route, file, line: t.line });
    });
  }
  return { routes, texts };
}
