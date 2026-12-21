// У pg и api один пакет. Здесь выбирается только файл внутри пакета, по самому
// длинному имени агрегата, команды или представления на границе слова CamelCase.
                                   
import { basename, join, dirname } from 'node:path';

                                                                                       

export function splitByAggregate(ir                        , sources          )        {
  const tokens                     = [];
  const lower = (s        ) => s[0].toLowerCase() + s.slice(1);
  for (const [a, x] of Object.entries(ir.aggregates)) {
    for (const t of [a, ...Object.keys(x.commands), ...Object.keys(x.views ?? {})]) tokens.push([t, a], [lower(t), a]);
  }
  tokens.sort((p, q) => q[0].length - p[0].length);
  const owner = (id        ) => {
    for (const [t, a] of tokens) {
      const i = id.indexOf(t);
      if (i < 0) continue;
      const end = i + t.length;
      if ((i === 0 || /[A-Z]/.test(t[0])) && (end === id.length || /[A-Z0-9_]/.test(id[end]))) return a;
    }
  };
  return (file, d) => {
    if (!sources.includes(basename(file))) return file;
    const a = owner(d.Receiver) ?? owner(d.Name);
    if (!a) return file;
    return join(dirname(file), ir.aggregates[a].dictionary ? 'zz_dictionaries.go' : `zz_${lower(a)}.go`);
  };
}
