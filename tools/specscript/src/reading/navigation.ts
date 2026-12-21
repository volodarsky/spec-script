// В модели одна запись может занимать несколько таблиц. У hostedIn, наоборот,
// несколько записей rel.tables относятся к одной физической таблице.
import type { Rel, Table } from '../rel.ts';
import type { Contexts } from '../contexts.ts';
import { mdText as text } from './markdown.ts';

type Label = (key: string, fallback: string) => string;

export function contextOverview(contexts: Contexts, label: Label, namespaces = false) {
  const rows = Object.entries(contexts).map(([name, group]) => {
    const links = group.aggregates.map(a => `[${text(label(a, a))}](#${a.toLowerCase()})`);
    return `- **${text(name)}**\n${links.map(link => '  - ' + link).join('\n')}`;
  });
  const heading = namespaces ? '<a id="model-namespaces"></a>\n\n## Агрегаты по пространствам имён' :
    '<a id="model-contexts"></a>\n\n## Агрегаты по контекстам';
  return heading + '\n\n' + rows.join('\n');
}

export const sectionOf = (t: Table) => `t-${t.name}` + (t.hosted ? `--${t.aggregate.toLowerCase()}` : '');

export function storageNavigation(rel: Rel, label: Label) {
  const byTable = new Map<string, Table[]>(), byAggregate = new Map<string, Table[]>();
  for (const t of rel.tables) {
    if (!byTable.has(t.name)) byTable.set(t.name, []);
    if (!byAggregate.has(t.aggregate)) byAggregate.set(t.aggregate, []);
    const owners = byTable.get(t.name)!;
    if (t.hosted) owners.push(t);
    else owners.unshift(t);
    byAggregate.get(t.aggregate)!.push(t);
  }
  function tablesFor(aggregate: string) {
    return (byAggregate.get(aggregate) ?? []).map(t => {
      const link = `[\`${t.name}\`](schema.md#t-${t.name})`;
      if (t.hosted) return `${link} (поля с префиксом \`${t.hosted.prefix}\`)`;
      if (t.role === 'root') return byTable.get(t.name)!.length > 1 ? `${link} (общая таблица)` : link;
      const role = t.role === 'list' ? label(t.aggregate + '.' + t.field, t.field!) :
        t.role === 'member' ? 'члены' : t.role === 'memberRole' ? 'роли членов' : 'часть агрегата';
      return `${link} (${text(role)})`;
    }).join(' · ');
  }
  function ownersOf(name: string, page: 'model.md' | 'model.html') {
    const owners = byTable.get(name);
    if (!owners) return '';
    const links = owners.map(t => {
      const a = t.aggregate, title = label(a, a);
      const link = `[${text(title)}${title === a ? '' : ' · \`' + a + '\`'}](${page}#${a.toLowerCase()})`;
      return t.hosted ? `${link} ([поля с префиксом \`${t.hosted.prefix}\`](#${sectionOf(t)}))` : link;
    });
    return (owners.length > 1 ? 'Агрегаты' : 'Агрегат') + ' — ' + links.join(' · ');
  }
  return { tablesFor, ownersOf };
}
