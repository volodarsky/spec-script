// Явные таблицы (SpecScript.Storage) -> ir.storage + проверки сопоставления с доменом.
// Вызывается из buildIR: ошибки видны в редакторе на конкретном свойстве.

                                                                        

                                                                                                                     
                                                                                                                              
                                                                                                                             

export const snake = (s        ) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

// тип поля домена -> вид колонки (для enum и ссылок — text)
export function domainKind(f     )                      {
  switch (f.type) {
    case 'string': case 'enum': return 'text';
    case 'int': return 'bigint';
    case 'boolean': return 'boolean';
    case 'plainDate': return 'date';
    default: return String(f.type).startsWith('ref:') ? 'text' : undefined;
  }
}

const SCALAR                          = {
  string: 'text', int64: 'bigint', boolean: 'boolean', plainDate: 'date', utcDateTime: 'timestamptz',
};

export function storageIR(program         , ir     , report                                    )                 {
  const st = (n        ) => program.stateMap(Symbol.for(`specscript.${n}`));
  const tables                 = [];
  const seen = new Set        ();

  for (const [t, { aggregate, name }] of st('table').entries()                          ) {
    const agg = ir.aggregates[aggregate.name];
    if (!agg) { report(`@table: ${aggregate.name} — не агрегат`, t); continue; }
    if (seen.has(aggregate.name)) { report(`@table: у ${aggregate.name} уже есть явная таблица`, t); continue; }
    seen.add(aggregate.name);
    const where = `${t.name} (${aggregate.name})`;

    // поля домена: пути до листьев; списки — отдельно
    const leaves                                                  = [];
    const lists           = [];
    const walk = (fields     , prefix          , nullable         ) => {
      for (const [n, f] of Object.entries     (fields)) {
        const path = [...prefix, n];
        if (f.type === 'list') prefix.length ? leaves.push({ path, f, nullable }) : lists.push(n);
        else if (f.type === 'model') walk(ir.types[f.model], path, nullable || !!f.optional);
        else leaves.push({ path, f, nullable: nullable || !!f.optional });
      }
    };
    walk(agg.fields, [], false);
    const fieldAt = (path          ) => {
      let fields = agg.fields, f     , nullable = false;
      for (const p of path) {
        f = fields?.[p];
        if (!f) return undefined;
        nullable ||= !!f.optional;
        fields = f.type === 'model' ? ir.types[f.model] : undefined;
      }
      return { f, nullable };
    };
    const bySnake = new Map                  ();
    for (const l of leaves) bySnake.set(snake(l.path.join('_')), l.path);
    for (const n of lists) bySnake.set(snake(n), [n]);
    for (const [n, f] of Object.entries     (agg.fields)) if (f.type === 'model') bySnake.set(snake(n), [n]);

    const columns                  = [];
    const failed = new Set        ();   // колонки и поля с ошибкой — о них уже сказано, следствия не повторяем
    for (const [pname, p] of t.properties                              ) {
      failed.add(pname);
      const def = st('dbDefault').get(p), json = st('json').has(p), explicit = st('field').get(p);
      let base      = p.type;
      while (base?.kind === 'Scalar' && !SCALAR[base.name] && base.baseScalar) base = base.baseScalar;   // scalar Rub extends int64
      const declared = base?.kind === 'Scalar' ? SCALAR[base.name] : undefined;
      if (def !== undefined) {
        if (explicit || json) { report(`${where}.${pname}: @dbDefault — колонка не из домена, @field/@json не нужны`, p); continue; }
        if (!declared) { report(`${where}.${pname}: тип колонки не поддержан`, p); continue; }
        columns.push({ name: pname, path: [], kind: declared, nullable: !!p.optional, default: def });
        failed.delete(pname);
        continue;
      }
      const path = explicit ? String(explicit).split('.') : bySnake.get(pname);
      if (!path) { report(`${where}.${pname}: нет поля ${aggregate.name} с именем ${pname} — укажите @field("поле") или @dbDefault`, p); continue; }
      failed.add(path.join('.'));
      const at = fieldAt(path);
      if (!at) { report(`${where}.${pname}: нет поля ${aggregate.name}.${path.join('.')}`, p); continue; }
      if (!!p.optional !== at.nullable) {
        report(`${where}.${pname}: необязательность колонки (${p.optional ? '?' : 'обязательная'}) не совпадает с полем ${path.join('.')}`, p);
        continue;
      }
      if (json) {
        columns.push({ name: pname, path, kind: 'jsonb', nullable: at.nullable, json: true });
        failed.delete(pname); failed.delete(path.join('.'));
        continue;
      }
      const want = domainKind(at.f);
      if (!want) { report(`${where}.${pname}: ${path.join('.')} — ${at.f.type === 'list' ? 'список' : 'структура'}: нужен @json (или уберите колонку — список станет дочерней таблицей)`, p); continue; }
      if (!declared || !(declared === want)) {
        report(`${where}.${pname}: тип колонки не подходит к полю ${path.join('.')} (${at.f.type})`, p);
        continue;
      }
      columns.push({ name: pname, path, kind: declared, nullable: at.nullable });
      failed.delete(pname); failed.delete(path.join('.'));
    }

    // каждое поле домена — ровно в одной колонке (json покрывает всё под собой); списки без колонки — дочерние таблицы
    const covers = (c               , path          ) => c.path.length > 0 && c.path.every((p, i) => path[i] === p) && (c.json || c.path.length === path.length);
    for (const l of [...leaves.map(l => l.path), ...lists.map(n => [n])]) {
      const by = columns.filter(c => covers(c, l));
      if (by.length > 1) report(`${where}: поле ${l.join('.')} попадает в несколько колонок (${by.map(c => c.name).join(', ')})`, t);
      else if (!by.length && !lists.includes(l.join('.')) && !failed.has(l.join('.'))) report(`${where}: нет колонки для поля ${aggregate.name}.${l.join('.')}`, t);
    }
    const idCol = columns.find(c => c.path.join('.') === 'id');
    if (idCol && idCol.name !== 'id') report(`${where}: колонка с ID агрегата должна называться id`, t);

    const names = new Set(columns.map(c => c.name));
    const indexes             = (st('index').get(t) ?? []).map((ix          ) => ix);
    for (const ix of indexes) for (const c of ix) if (!names.has(c) && !failed.has(c)) report(`${where}: @index — нет колонки ${c}`, t);
    tables.push({ aggregate: aggregate.name, name, model: t.name, columns, indexes });
  }
  return tables;
}
