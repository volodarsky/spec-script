// Физическая схема для HTML и Markdown. Ключи и служебные поля читаем из DDL генератора,
// включая ограничения, добавленные после CREATE TABLE. SQL пользователя и миграции impl/ не выполняются.
import { loadModule, parseSync } from 'libpg-query';
import { schemaSQL } from '../ddl.js';
                                     

await loadModule();
                      
                                                                                   
                                              
  
                                                                                                             
                                                                                                                              
                                
const strings = (list         = []) => list.map(n => n.String.sval          );
const aliases                         = { int8: 'bigint', int4: 'integer', int2: 'smallint', bool: 'boolean' };

export function catalog(sql        ) {
  const tables = new Map                  (), edges               = [];
  function constraint(t          , c      , field         ) {
    const cols = field ? [field] : strings(c.keys ?? c.fk_attrs);
    switch (c.contype) {
      case 'CONSTR_PRIMARY': t.primary = cols; break;
      case 'CONSTR_UNIQUE': t.unique.push(cols); break;
      case 'CONSTR_FOREIGN':
        for (const [i, f] of cols.entries()) {
          const col = t.columns.find(k => k.name === f) ;
          col.ref = c.pktable.relname;
          col.target = strings(c.pk_attrs)[i];
        }
        break;
    }
  }
  function column(t          , c      ) {
    const name = strings(c.typeName.names).at(-1) ;
    const type = (aliases[name] ?? name) + (c.typeName.arrayBounds ? '[]' : '');
    const cons         = c.constraints ?? [];
    const optional = !cons.some(x => ['CONSTR_NOTNULL', 'CONSTR_IDENTITY'].includes(x.Constraint.contype));
    t.columns.push({ name: c.colname, type, optional, primary: false, unique: false });
    for (const entry of cons) constraint(t, entry.Constraint, c.colname);
  }
  for (const { stmt } of parseSync(sql).stmts ?? []) {
    const { CreateStmt: create, AlterTableStmt: alter, IndexStmt: index } = stmt        ;
    if (create) {
      const t           = { table: { name: create.relation.relname }, columns: [], primary: [], unique: [] };
      tables.set(t.table.name, t);
      for (const entry of create.tableElts) if (entry.ColumnDef) column(t, entry.ColumnDef);
      for (const entry of create.tableElts) if (entry.Constraint) constraint(t, entry.Constraint);
    }
    if (alter) for (const { AlterTableCmd: cmd } of alter.cmds) {
      const t = tables.get(alter.relation.relname) ;
      if (cmd.subtype === 'AT_AddConstraint') constraint(t, cmd.def.Constraint);
      if (cmd.subtype === 'AT_AddColumn') column(t, cmd.def.ColumnDef);
    }
    if (index?.unique && !index.whereClause) {
      const names = index.indexParams.map((x      ) => x.IndexElem.name);
      if (names.every(Boolean)) tables.get(index.relation.relname) .unique.push(names);
    }
  }
  for (const t of tables.values()) for (const col of t.columns) {
    col.primary = t.primary.includes(col.name);
    if (col.primary) col.optional = false;
    col.unique = t.unique.some(cols => cols.length === 1 && cols[0] === col.name);
    col.key = [col.primary && 'PK', col.ref && 'FK', col.unique && 'UK'].filter(Boolean).join(', ') || undefined;
    if (col.ref) edges.push({ child: t.table.name, parent: col.ref, field: col.name, target: col.target ,
      optional: col.optional, unique: col.unique || (col.primary && t.primary.length === 1) });
  }
  return { tables: [...tables.values()], edges };
}

// render строит актуальную схему и до записи zz_schema.sql. SQL-дополнения описаны отдельно.
export const physical = (rel     ) => catalog(schemaSQL({ ...rel, sql: undefined }));
