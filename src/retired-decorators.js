// Убранные декораторы: прежняя запись действует как её замена (specscript.js кладёт те же данные), но останавливает
// сборку ошибкой. Замену для сообщения и для specscript migrate decorators строит одно место — здесь.
import { getSourceLocation,              } from '@typespec/compiler';

// text — новая запись целиком; нет — между аргументами комментарий, который замена потеряла бы
                                                                                                                          

export const RETIRED                                                                  = {
  ownKey: { to: 'idKey', args: ([column, kind]) => [kind ?? '"text"', `#{ column: ${column} }`] },
  externalId: { to: 'idKey', args: () => ['"uuid"', '#{ surrogate: true }'] },
  check: { to: 'invariant', args: a => [...a, '#{ database: true }'] },
};

export function retiredDecorators(program         )            {
  const out = new Map              ();   // один узел у нескольких типов (is, spread) — одна запись
  for (const t of program.stateMap(Symbol.for('specscript.retired')).keys()                 ) for (const d of t.decorators ?? []) {
    const name = d.definition?.name?.replace(/^@/, ''), node = d.node;
    if (!node || out.has(node) || !Object.hasOwn(RETIRED, name) || d.definition.namespace?.name !== 'SpecScript') continue;
    const loc = getSourceLocation(node), source = loc.file.text, of = (n     ) => source.slice(n.pos, n.end).trim();
    const pos = loc.pos, before = source.slice(pos, loc.end).replace(/[\s;]+$/, ''), args = node.arguments.map(of)            ;
    // @SpecScript.ownKey, @@ownKey(Doc, …) — форма записи та же
    const target = of(node.target).replace(/\w+$/, RETIRED[name].to), on = node.targetType ? [of(node.targetType)] : [];
    const after = `${node.targetType ? '@@' : '@'}${target}(${[...on, ...RETIRED[name].args(args)].join(', ')})`;
    const rest = [...on, ...args].reduce((s, x) => s.replace(x, () => ''), before);
    out.set(node, { node, file: loc.file.path, pos, end: pos + before.length, before, after, ...(/\/[/*]/.test(rest) ? {} : { text: after }) });
  }
  return [...out.values()].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.pos - b.pos));
}
