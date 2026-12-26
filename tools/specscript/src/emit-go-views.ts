// Представления в Go (Service): проверки участника и параметров, запрос кандидатов у хранилища (значения условий SQL,
// страница, порядок), условие @filter в Go, порядок, страница и курсор, проекция или сводка; <Вид>All, <Вид>Count.
// Вызывается из emit-go.ts для каждого агрегата: c — агрегат и помощники генератора.

import { ir, RT, READ_TX, NOW_SCOPE, RET, LOAD, guarded, q, enumConst, emptyRefsGo, cg, boolExpr, negatedBoolExpr, scopeAt, EXPRS, viewReads, structFields, plural, withRules, writtenIn } from './go-ctx.ts';
import { pascal, goName, calScope, ruleCall, type Scope } from './cel-go.ts';
import { summaryExpressions, type Expressions } from './dependencies.ts';
import type { DomainFiles } from './go-domain.ts';
import type { Placement } from './go-plan.ts';
import type { Dict } from './lib.ts';
import { checkInputIntegers, integerCheck } from './go-integers.ts';

type Loads = { pre: string; per: string; scope: Scope; prime: (xs: string) => string };
export type ViewCtx = {
  name: string; a: any; domain: Pick<DomainFiles, 'add' | 'define'>; place: Placement;
  readLoads: (exprs: Expressions, t: string) => Loads;   // связи агрегата для чтения: загрузка до цикла и для очередного x
  idArg: (r: any, e: string) => string;
  normalizeParams: (params: Dict, t: string) => string;
  calendarDecl: (t: string) => string;
  viewSql: (A: string, vn: string) => { args: { cel: string; when?: string }[]; exact: boolean; exactIf?: string } | undefined;
  viewSqlArgs: (A: string, vn: string) => { cel: string; when?: string }[];
  ID_KINDS: Record<string, string>;
};

export function emitViews(c: ViewCtx): void {
  const { domain, place } = c;
  const { define } = domain;
  const { name, a, readLoads, idArg, normalizeParams, calendarDecl, viewSql, viewSqlArgs, ID_KINDS } = c;
  const repo = (agg: string) => `st.${plural(agg)}()`;
  const W = (e: string) => writtenIn(name, e);
  let s = '', core = '';

  // сводка (@groupBy, @totals) по кандидатам picked в Go: группы по ключам, итоги, строки — по ключам (пустые — в конце).
  // Ключи и итоги — поля или выражения над записью, её правилами и связями (связи — загрузчиками L, пачкой).
  // vs — «Агрегат.Представление»: область каждого выражения — его места (expr-scope.ts)
  const summaryGo = (S: any, vs: string, L: { per: string }): string => {
    const pm = ir.types[S.model], RowT = S.model, gt = (f: string) => cg.goOf(cg.fromField(pm[f])), baseT = (f: string) => gt(f).replace(/^\*/, '');
    const acc = S.totals.filter((t: any) => t.fn === 'avg' || t.fn === 'avgWeighted');
    const med = S.totals.filter((t: any) => t.fn === 'median');
    const sums = S.totals.filter((t: any) => t.fn === 'sum');
    let o = `\t\t// сводка: ${S.keys.map((k: any) => `${k.name}=${k.fn ? `${k.fn}(${k.expr ? W(k.expr) : k.field})` : k.expr ? W(k.expr) : k.field}`).join(', ') || 'одна группа'}\n\t\tgroups := map[string]*${RowT}{}\n\t\tvar rows []*${RowT}\n` +
      acc.map((t: any) => t.fn === 'avg' ? `\t\tavg${pascal(t.name)} := map[*${RowT}][]int64{} // значения для среднего по группе\n` : `\t\tavg${pascal(t.name)} := map[*${RowT}]*${RT}.Weighted{} // Σ(значение × вес), Σ вес по группе\n`).join('') +
      med.map((t: any) => `\t\tmed${pascal(t.name)} := map[*${RowT}][]int64{} // значения для медианы по группе\n`).join('') +
      sums.map((t: any) => `\t\tsum${pascal(t.name)} := map[*${RowT}]*${RT}.Total{} // сумма по группе: int64 проверяется у итога\n`).join('') +
      `\t\tfor _, x := range picked {\n` + L.per;
    // значение: поле или выражение; опт — может не быть (указатель)
    const value = (field: string | undefined, expr: string | undefined, site: string): { code: string; opt: boolean; ts?: boolean } => {
      if (field) { const fd = a.fields[field]; return { code: `x.${pascal(field)}`, opt: !!fd.optional, ts: fd.type === 'utcDateTime' }; }
      const t = cg.translate(expr!, scopeAt(site, expr!)), base: any = t.type.k === 'ptr' ? (t.type as any).of : t.type;
      return { code: t.code, opt: t.type.k === 'ptr', ts: !!base.ts };
    };
    const sites: [string, string][] = [...S.keys.flatMap((k: any, i: number) => (k.field ? [] : [[`${vs}.@groupBy#${i}`, k.expr]])),
      ...S.totals.flatMap((t: any, i: number) => (['cond', 'expr', 'weight'] as const).filter(f => t[f] && !(f === 'expr' && t.field)).map(f => [`${vs}.total#${i}.${f}`, t[f]]))];
    const head = o; o = '';
    o = head + withRules(name, sites, '\t\t\t', () => {
    const kOpt: boolean[] = [];   // ключ может быть пустым (указатель); поле строки необязательное, а ключ нет — &значение
    S.keys.forEach((k: any, i: number) => {
      const v = value(k.field, k.expr, `${vs}.@groupBy#${i}`), deref = v.opt ? `*k${i}v` : `k${i}v`;
      kOpt[i] = v.opt;
      if (!k.fn) { o += `\t\t\tk${i} := ${v.code}${k.expr ? ` // ${W(k.expr)}` : ''}\n`; return; }
      const date = (d: string) => (v.ts ? `${RT}.DateOf(${d}, TimeZone)` : d);
      const cut = (d: string) => k.fn === 'day' ? d : k.fn === 'month' ? `${d}[:7]` : k.fn === 'week' ? `${RT}.ISOWeek(${d})` : k.fn === 'quarter' ? `${RT}.Quarter(${d})` : `${baseT(k.name)}(${RT}.YearOf(${d}))`;
      o += `\t\t\tk${i}v := ${v.code}${k.expr ? ` // ${W(k.expr)}` : ''}\n`;
      if (v.opt) o += `\t\t\tvar k${i} *${baseT(k.name)}\n\t\t\tif k${i}v != nil {\n\t\t\t\tv := ${cut(date(deref))}\n\t\t\t\tk${i} = &v\n\t\t\t}\n`;
      else o += `\t\t\tk${i} := ${cut(date(deref))}\n`;
    });
    o += `\t\t\tgk := ${RT}.GroupKey(${S.keys.map((_: any, i: number) => `k${i}`).join(', ')})\n\t\t\tr := groups[gk]\n\t\t\tif r == nil {\n` +
      `\t\t\t\tr = &${RowT}{${S.keys.map((k: any, i: number) => `${pascal(k.name)}: ${gt(k.name).startsWith('*') && !kOpt[i] ? `${RT}.Ptr(k${i})` : `k${i}`}`).join(', ')}}\n\t\t\t\tgroups[gk] = r\n\t\t\t\trows = append(rows, r)\n${sums.map((t: any) => `\t\t\t\tsum${pascal(t.name)}[r] = &${RT}.Total{}\n`).join('')}\t\t\t}\n`;
    for (const [ti, t] of S.totals.entries()) {
      const N = pascal(t.name), ts = `${vs}.total#${ti}`;
      if (t.fn === 'count') { o += t.cond ? `\t\t\tif ${boolExpr(t.cond, scopeAt(`${ts}.cond`, t.cond))} { // ${W(t.cond)}\n\t\t\t\tr.${N}++\n\t\t\t}\n` : `\t\t\tr.${N}++\n`; continue; }
      const B = baseT(t.name), x = value(t.field, t.expr, `${ts}.expr`), tv = `t${pascal(t.name)}`;
      let body: string;
      const v = x.opt ? `${B}(*${tv})` : `${B}(${tv})`;
      if (t.fn === 'avg') body = `avg${N}[r] = append(avg${N}[r], int64(${v}))\n`;
      else if (t.fn === 'median') body = `med${N}[r] = append(med${N}[r], int64(${v}))\n`;
      else if (t.fn === 'avgWeighted') {
        const w = cg.translate(t.weight, scopeAt(`${ts}.weight`, t.weight)), wopt = w.type.k === 'ptr';
        body = `w := ${w.code} // вес: ${W(t.weight)}\n` + (wopt ? `if w != nil {\n` : '') +
          `if avg${N}[r] == nil {\n\tavg${N}[r] = &${RT}.Weighted{}\n}\navg${N}[r].Add(int64(${v}), int64(${wopt ? '*w' : 'w'}))\n` + (wopt ? `}\n` : '');
      }
      else if (t.fn === 'sum') body = `sum${N}[r].Add(${v})\n`;
      else body = `if v := ${v}; r.${N} == nil || v ${t.fn === 'min' ? '<' : '>'} *r.${N} {\n\tr.${N} = &v\n}\n`;
      o += `\t\t\t${tv} := ${x.code}${t.expr ? ` // ${W(t.expr)}` : ''}\n` +
        (x.opt ? `\t\t\tif ${tv} != nil {\n${body.replace(/^(?=.)/gm, '\t\t\t\t')}\t\t\t}\n` : body.replace(/^(?=.)/gm, '\t\t\t'));
    }
    return o;
    });
    o += `\t\t}\n`;
    for (const t of sums) o += `\t\tfor r, sum := range sum${pascal(t.name)} {\n\t\t\tr.${pascal(t.name)} = sum.Int64()\n\t\t}\n`;
    for (const t of acc) {
      const N = pascal(t.name), B = baseT(t.name);
      o += t.fn === 'avg'
        ? `\t\tfor r, vs := range avg${N} { // ${t.name}: среднее, половина — от нуля\n\t\t\tv := ${B}(${RT}.AvgRound(vs, ${t.shift ?? 0}))\n\t\t\tr.${N} = &v\n\t\t}\n`
        : `\t\tfor r, w := range avg${N} { // ${t.name}: среднее, взвешенное; половина — от нуля\n\t\t\tif v, ok := w.Round(${t.shift ?? 0}); ok {\n\t\t\t\tvv := ${B}(v)\n\t\t\t\tr.${N} = &vv\n\t\t\t}\n\t\t}\n`;
    }
    for (const t of med) {
      const N = pascal(t.name), B = baseT(t.name);
      o += `\t\tfor r, vs := range med${N} { // ${t.name}: медиана, половина — от нуля\n\t\t\tv := ${B}(${RT}.Median(vs, ${t.shift ?? 0}))\n\t\t\tr.${N} = &v\n\t\t}\n`;
    }
    o += `\t\tslices.SortFunc(rows, func(a, b *${RowT}) int {\n`;
    for (const k of S.keys) {
      const K = pascal(k.name), opt = gt(k.name).startsWith('*');
      // строковый ключ: пустой ("" и нет значения) — в конце, как в симуляторе и SQL
      const str = pm[k.name].type === 'string' || pm[k.name].type === 'ref' || String(pm[k.name].type).startsWith('ref:');
      o += `\t\t\tif c := ${str ? `${RT}.CompareGroupKey(${opt ? `a.${K}, b.${K}` : `&a.${K}, &b.${K}`})` : opt ? `${RT}.CompareOpt(a.${K}, b.${K}, false)` : pm[k.name].type === 'boolean' ? `${RT}.CompareBool(a.${K}, b.${K})` : `cmp.Compare(a.${K}, b.${K})`}; c != 0 {\n\t\t\t\treturn c\n\t\t\t}\n`;
    }
    o += `\t\t\treturn 0\n\t\t})\n\t\tfor _, r := range rows {\n\t\t\tres = append(res, *r)\n\t\t}\n`;
    return o;
  };

  // представления
  for (const [vn, v] of Object.entries<any>(a.views ?? {})) {
    core += `type ${define('type', `${vn}Input`)} struct {\n${structFields(v.params)}\n}\n\n`;
    core += `// ${vn}Query — запрос кандидатов ${vn} у хранилища: In — параметры; Args — значения условий SQL ($1, $2, …), их считает Service;\n` +
      `// After — только после этой записи (по порядку представления), Limit — сколько прочитать (0 — все).\n` +
      `// Exact — условие хранилища для этого запроса точное (SQL отбирает ровно то, что Go): счётчик можно считать в базе.\n` +
      `type ${define('type', `${vn}Query`)} struct {\n\tIn    ${vn}Input\n\tArgs  []any\n\tAfter *${name}\n\tLimit int\n\tExact bool\n\tSort  []${RT}.SortKey // @sortable: порядок из запроса (последний ключ — id)\n}\n\n`;
    const T = name, P = v.projection?.model ?? v.summary?.model;   // элемент результата: проекция, строка сводки или агрегат
    const R = P ?? `*${T}`;   // элемент результата: агрегат или проекция
    s += `// ${vn} — представление: ${v.filter ? W(v.filter) : 'все'}${v.order.length ? `; порядок: ${v.order.map((o: any) => (o.desc ? '-' : '') + o.field).join(', ')}` : ''}${P ? `; проекция ${P}` : ''}.\n`;
    const { usesCalendar: calUse, usesNow } = viewReads(name, vn);
    const PG = v.page as { size: number; max: number } | undefined, cmpFn = `cmp${vn}`;
    // порядок представления — одна функция: сортировка, курсор страницы (после какой записи)
    const cmpOf = (f: string, x: string, y: string) => a.fields[f].type === 'boolean' ? `${RT}.CompareBool(${x}.${pascal(f)}, ${y}.${pascal(f)})` : `cmp.Compare(${x}.${pascal(f)}, ${y}.${pascal(f)})`;
    // поле связанной записи (o.rel: «clinic.name») — значения по id записи: картой, собранной загрузчиком связи перед сортировкой
    const relOrd = v.order.filter((o: any) => o.rel);
    const relGo = (o: any) => cg.goOf(cg.fromField({ ...ir.aggregates[o.rel.aggregate].fields[o.rel.target], optional: false }));
    s += `// ${cmpFn} — порядок ${vn}: ${[...v.order.map((o: any) => (o.desc ? '-' : '') + o.field), 'id'].join(', ')}${v.order.some((o: any) => o.rel || a.fields[o.field].optional) ? ' (пустые — в конце)' : ''}.\n` +
      `func ${cmpFn}(a, b *${T}${relOrd.map((o: any, i: number) => `, k${i} map[string]*${relGo(o)}`).join('')}) int {\n`;
    for (const o of v.order) s += `\tif c := ${o.rel ? `${RT}.CompareOpt(k${relOrd.indexOf(o)}[a.ID], k${relOrd.indexOf(o)}[b.ID], ${!!o.desc})` : a.fields[o.field].optional ? `${RT}.CompareOpt(a.${pascal(o.field)}, b.${pascal(o.field)}, ${!!o.desc})` : o.desc ? cmpOf(o.field, 'b', 'a') : cmpOf(o.field, 'a', 'b')}; c != 0 {\n` +
      `\t\treturn c\n` +
      `\t}\n`;
    s += `\treturn ${ID_KINDS[name] === 'number' ? `${RT}.CompareNumID` : 'cmp.Compare'}(a.ID, b.ID)\n}\n\n`;
    const SORT: string[] | undefined = v.sortable, lc = vn[0].toLowerCase() + vn.slice(1);
    if (PG && SORT) {
      // порядок по выбору клиента (@sortable): сравнение, значения ключей и курсор — по выбранным ключам
      const fields = [...new Set([...SORT, ...v.order.map((o: any) => o.field)])];
      const def = `[]${RT}.SortKey{${v.order.map((o: any) => `{Field: ${q(o.field)}${o.desc ? ', Desc: true' : ''}}`).join(', ')}}`;
      core += `// ${vn}Sortable — поля сортировки по выбору клиента (@sortable); ${vn}Default — порядок по умолчанию (@orderBy).
` +
        `var ${define('var', `${vn}Sortable`)} = []string{${SORT.map(q).join(', ')}}

var ${define('var', `${vn}Default`)} = ${def}

`;
      s += `// cmp${vn}By — порядок ${vn} по ключам (последний — id; пустые — в конце).
func cmp${vn}By(keys []${RT}.SortKey) func(a, b *${T}) int {
	return func(a, b *${T}) int {
` +
        `		for _, k := range keys {
			c := 0
			switch k.Field {
` +
        fields.map(f => `			case ${q(f)}:
` + (a.fields[f].optional ? `				c = ${RT}.CompareOpt(a.${pascal(f)}, b.${pascal(f)}, k.Desc)
`
          : `				c = ${cmpOf(f, 'a', 'b')}
				if k.Desc {
					c = -c
				}
`)).join('') +
        `			}
			if c != 0 {
				return c
			}
		}
` +
        `		return ${ID_KINDS[name] === 'number' ? `${RT}.CompareNumID` : 'cmp.Compare'}(a.ID, b.ID)
	}
}

`;
      s += `// ${vn}SortValue — значение ключа порядка записи (условие «после курсора» в хранилище).
func ${define('var', `${vn}SortValue`, place.pkg)}(x *${T}, field string) any {
	switch field {
` +
        fields.map(f => `	case ${q(f)}:
		return x.${pascal(f)}
`).join('') + `	}
	return nil
}

`;
      s += `func ${lc}SortPtr(x *${T}, field string) any {
	switch field {
` + fields.map(f => `	case ${q(f)}:
		return &x.${pascal(f)}
`).join('') + `	}
	return nil
}

`;
      s += `// ${vn}Cursor — курсор страницы ${vn} после записи x при порядке sort (как в specrt.Page.Sort; пусто — по умолчанию).
` +
        `func ${define('var', `${vn}Cursor`, place.pkg)}(x *${T}, sort string) string {
	keys, err := ${RT}.ParseSort(sort, ${vn}Sortable, ${vn}Default)
	if err != nil {
		return ""
	}
	return ${lc}CursorBy(x, keys)
}

` +
        `func ${lc}CursorBy(x *${T}, keys []${RT}.SortKey) string {
	vals := []any{${RT}.SortSpec(keys)}
	for _, k := range keys {
		vals = append(vals, ${vn}SortValue(x, k.Field))
	}
	return ${RT}.Cursor(append(vals, x.ID)...)
}

` +
        `// ${lc}After — запись из курсора; курсор от другого порядка — неверный запрос.
func ${lc}After(s string, keys []${RT}.SortKey) (*${T}, error) {
	if s == "" {
		return nil, nil
	}
	x := &${T}{}
	var spec string
` +
        `	ptrs := []any{&spec}
	for _, k := range keys {
		ptrs = append(ptrs, ${lc}SortPtr(x, k.Field))
	}
` +
        `	if err := ${RT}.FromCursor(s, append(ptrs, &x.ID)...); err != nil || spec != ${RT}.SortSpec(keys) {
` +
        `		return nil, ${RT}.Invalid("after", "cursorOrder")
	}
	return x, nil
}

`;
    } else if (PG) {
      // значения ключей порядка — для условия «после курсора» в хранилище (specrt.Keyset)
      s += `// ${vn}SortValue — значение ключа порядка записи (условие «после курсора» в хранилище).\nfunc ${define('var', `${vn}SortValue`, place.pkg)}(x *${T}, field string) any {\n\tswitch field {\n` +
        v.order.map((o: any) => `\tcase ${q(o.field)}:\n\t\treturn x.${pascal(o.field)}\n`).join('') + `\t}\n\treturn nil\n}\n\n`;
      const keys = [...v.order.map((o: any) => `x.${pascal(o.field)}`), 'x.ID'];
      s += `// ${vn}Cursor — курсор страницы ${vn} после записи x (ключи порядка и id): specrt.Page.After.\n` +
        `func ${define('var', `${vn}Cursor`, place.pkg)}(x *${T}) string {\n\treturn ${RT}.Cursor(${keys.join(', ')})\n}\n\n` +
        `func ${vn[0].toLowerCase() + vn.slice(1)}After(s string) (*${T}, error) {\n\tif s == "" {\n\t\treturn nil, nil\n\t}\n\tx := &${T}{}\n` +
        `\tif err := ${RT}.FromCursor(s, ${keys.map(k => '&' + k).join(', ')}); err != nil {\n\t\treturn nil, err\n\t}\n\treturn x, nil\n}\n\n`;
    }
    // функция представления; у представления со страницами (@page) — общая для страницы и <Вид>All: page — nil, если целиком
    const emitView = () => {
      cg.takeNeeds();
      const rows = `${lc}Rows`;
      if (PG) s += `func (s *${place.receiver}) ${vn}(ctx context.Context, actor Actor, in ${vn}Input, page ${RT}.Page) (${RT}.PageOf[${R}], error) {\n` +
        `\tres, next, err := s.${rows}(ctx, actor, in, &page)\n\tif err != nil {\n\t\treturn ${RT}.PageOf[${R}]{}, err\n\t}\n\treturn ${RT}.PageOf[${R}]{Items: res, Cursor: next}, nil\n}\n\n` +
        `// ${vn}All — ${vn} целиком, без страниц (выгрузка в impl/).\n` +
        `func (s *${place.receiver}) ${vn}All(ctx context.Context, actor Actor, in ${vn}Input) ([]${R}, error) {\n\tres, _, err := s.${rows}(ctx, actor, in, nil)\n\treturn res, err\n}\n\n` +
        `// ${rows} — строки ${vn}: страница и курсор следующей; page — nil: все строки.\n`;
      if (v.single) s += `func (s *${place.receiver}) ${vn}(ctx context.Context, actor Actor, in ${vn}Input) (${R}, error) {\n` +
        `\tres, err := s.${rows}(ctx, actor, in)\n\tif err != nil {\n\t\treturn ${R}{}, err\n\t}\n\treturn res[0], nil\n}\n\n` +
        `// ${rows} — результат ${vn} одной строкой; записи нет или она не видна — NotFound.\n`;
      const bodyStart = s.length;
      s += `func (s *${place.receiver}) ${PG || v.single ? rows : vn}(ctx context.Context, actor Actor, in ${vn}Input${PG ? `, page *${RT}.Page` : ''}) (${PG ? `[]${R}, string, error` : `[]${R}, error`}) {\n` +
        `${usesNow ? '\tnow := s.NowMoment() // время запроса\n' : ''}\tvar res []${R}\n${PG ? '\tvar next string\n' : ''}` +
        `\terr := ${READ_TX}(ctx, func(st Store) ${RET} {\n` +
        `${LOAD}${P ? '\t\tres = nil // повтор транзакции — заново\n' : ''}`;
      const preStart = s.length;   // проверки и запрос кандидатов — общие с <Вид>Count
      s += `\t\tif !${RT}.OneOf(actor.Role, ${v.actors.map((x: string) => `Role${x}`).join(', ')}) {\n\t\t\treturn ${RT}.ErrActorNotAllowed\n\t\t}\n`;
      s += normalizeParams(v.params, '\t\t');
      s += emptyRefsGo(v, '\t\t', e => e);
      s += checkInputIntegers(v.params, '\t\t', false);
      for (const [pn, pd] of Object.entries<any>(v.params)) {
        if (pd.type !== 'enum') continue;
        const val = pd.optional ? `*in.${pascal(pn)}` : `in.${pascal(pn)}`;
        s += `\t\tif !(${pd.optional ? `in.${pascal(pn)} == nil || ` : ''}${RT}.OneOf(${val}, ${pd.values.map((m: string) => enumConst(pd.enum, m)).join(', ')})) {\n` +
          `\t\t\treturn ${RT}.ErrInvalidInput\n` +
          `\t\t}\n`;
      }
      const base: Scope = { input: { go: 'in', type: { k: 'model', name: `${vn}Input` } }, actor: { go: 'actor', type: { k: 'model', name: 'Actor' } }, ...(calUse ? calScope(ir) : {}), ...NOW_SCOPE };
      // связи параметров — для проверок (только те, на которые они ссылаются)
      const { roots } = EXPRS.where(x => x.owner.kind === 'view' && x.owner.aggregate === name && x.owner.name === vn && x.owner.part === 'guard');
      const lazyRels: Record<string, string> = {};   // ленивые связи параметров (R52): имя в CEL → вызов в Go
      for (const [rn, r] of Object.entries<any>(v.relations ?? {})) {
        if (!roots.has(rn)) continue;
        const src = `in.${pascal(r.param)}`;
        if (r.many)
          s += `\t\t${goName(rn)} := make([]${r.aggregate}, 0, len(${src}))\n` +
            `\t\tfor _, rid := range ${src} {\n` +
            `\t\t\tr, err := ${repo(r.aggregate)}.Peek(ctx, rid)\n` +
            `\t\t\tif err != nil {\n` +
            `\t\t\t\treturn err\n` +
            `\t\t\t}\n` +
            `\t\t\t${goName(rn)} = append(${goName(rn)}, *r)\n` +
            `\t\t}\n`;
        else if (v.params[r.param]?.optional) {   // связи параметров — только в @guard (ошибка модели иначе)
          // необязательный параметр (R52): запись — при первом обращении, только если значение передано (пустой код уже
          // отклонён выше); без значения обращение — NotFound, а условие с !has() до него не доходит
          s += `\t\t${goName(rn)} := ${RT}.Lazy(func() (*${r.aggregate}, error) {\n\t\t\tif ${src} == nil {\n\t\t\t\treturn nil, ${RT}.ErrNotFound\n\t\t\t}\n` +
            `\t\t\treturn ${repo(r.aggregate)}.Peek(ctx, ${idArg(r, `*${src}`)})\n\t\t})\n`;
          lazyRels[rn] = `${goName(rn)}()`;
        } else
          s += `\t\t${goName(rn)}, err := ${repo(r.aggregate)}.Peek(ctx, ${idArg(r, src)})\n\t\tif err != nil {\n\t\t\treturn err\n\t\t}\n`;
      }
      for (const [gi, g] of (v.guards ?? []).entries()) s += `\t\t// ${W(g.expr)}\n\t\tif ${negatedBoolExpr(g.expr, scopeAt(`${name}.${vn}.@guard#${gi}`, g.expr, lazyRels))} {\n\t\t\treturn Err${g.error}\n\t\t}\n`;
      const sqlArgs = viewSqlArgs(name, vn);
      s += sqlArgs.length ? `\t\t// значения условий для SQL (Postgres): ${sqlArgs.map(a => a.cel).join('; ')}\n` : '';
      const vf = viewSql(name, vn);
    // точность SQL для этого запроса: всегда, никогда или при условии на параметры (необязательные части только для Go)
    const exactGo = !vf ? '' : vf.exact ? ', Exact: true' : vf.exactIf ? `, Exact: ${boolExpr(vf.exactIf, base)}` : '';
    s += vf?.exactIf ? `\t\t// SQL точен, когда ${vf.exactIf}\n` : '';
    // значение нужно только при условии (when) — иначе NULL: необязательный параметр не разыменовывается
    const argGo = (a: { cel: string; when?: string }) => a.when
      ? `${RT}.SQLArg(func() any {\n\t\t\tif ${boolExpr(a.when, base)} {\n\t\t\t\treturn ${cg.translate(a.cel, base, undefined, a.when).code}\n\t\t\t}\n\t\t\treturn nil\n\t\t}())`
      : `${RT}.SQLArg(${cg.translate(a.cel, base).code})`;
    s += `\t\tq := ${vn}Query{In: in${sqlArgs.length ? `, Args: []any{${sqlArgs.map(argGo).join(', ')}}` : ''}${exactGo}}\n`;
      const pre = s.slice(preStart);
      // сводка: всё условие в SQL — группы и итоги считает база (Postgres); иначе (в памяти) — Go по кандидатам
      if (v.summary) s += `\t\tif rows, ok, err := ${repo(name)}.${vn}Summary(ctx, q); err != nil {\n\t\t\treturn err\n\t\t} else if ok {\n\t\t\tres = rows\n\t\t\treturn nil\n\t\t}\n`;
      const SK = !!(PG && SORT);   // порядок из запроса
      if (PG) s += `\t\t// страница: после записи из курсора, не больше limit; кандидатов — на одного больше (есть ли следующая)\n` +
        `\t\tvar after *${T}\n\t\tlimit := 0 // 0 — все\n` +
        (SK ? `\t\tkeys := ${vn}Default\n` : '') +
        `\t\tif page != nil {\n\t\t\tvar err error\n` +
        (SK ? `\t\t\tif keys, err = ${RT}.ParseSort(page.Sort, ${vn}Sortable, ${vn}Default); err != nil {\n\t\t\t\treturn err\n\t\t\t}\n\t\t\tq.Sort = keys\n`
          : `\t\t\tif page.Sort != "" {\n\t\t\t\treturn ${RT}.Invalid("sort", "sortFixed")\n\t\t\t}\n` +
            `\t\t\tq.Sort = []${RT}.SortKey{${v.order.map((o: any) => `{Field: ${q(o.field)}${o.desc ? ', Desc: true' : ''}}`).join(', ')}} // @orderBy\n`) +
        `\t\t\tif after, err = ${lc}After(page.After${SK ? ', keys' : ''}); err != nil {\n\t\t\t\treturn err\n\t\t\t}\n` +
        `\t\t\tif limit, err = ${RT}.PageLimit(page.Limit, ${PG.size}, ${PG.max}); err != nil {\n\t\t\t\treturn err\n\t\t\t}\n` +
        `\t\t\tq.After, q.Limit = after, limit+1\n\t\t}\n` + (SK ? `\t\tcmpK := cmp${vn}By(keys)\n` : '');
      // загрузчики связей (кеш по id) — один раз на выборку: общие для фильтра и проекции
      const pf = (v.projection?.fields ?? {}) as Record<string, string>;
      const calc = v.projection?.call ? ruleCall(ir, v.projection.call)! : undefined;   // результат считает impl/ (@externalRule)
      const shownExprs = calc ? calc.args : Object.values(pf);
      const relExpr = relOrd.map((o: any) => o.field);   // поля связей порядка — те же загрузчики
      const LV = readLoads([v.filter, ...shownExprs, ...summaryExpressions(v.summary), ...relExpr], '\t\t\t');
      s += LV.pre.replace(/^\t/gm, '');
      // кандидаты — порциями, пока не наберётся страница (часть условия — только в Go: хранилище отдаёт больше)
      s += `\t\tvar picked []*${T}\n\t\tfor {\n` +
        `\t\t\txs, more, err := ${repo(name)}.${vn}(ctx, q)\n\t\t\tif err != nil {\n\t\t\t\treturn err\n\t\t\t}\n` +
        LV.prime('xs');
      const L = readLoads(v.filter ?? '', '\t\t\t\t');
      const loop = (paged: boolean) => {
        const named = (t: () => string) => withRules(name, [[`${name}.${vn}.@filter`, v.filter]], '\t\t\t\t', t);
        const condsOf = () => [...(v.filter ? [boolExpr(v.filter, scopeAt(`${name}.${vn}.@filter`, v.filter))] : []), ...(paged ? [`(after == nil || ${SK ? 'cmpK' : cmpFn}(x, after) > 0)`] : [])];
        return `\t\t\tfor _, x := range xs {\n` + (v.filter ? L.per : '') + (v.filter ? named : (t: () => string) => t())(() => {
          const conds = condsOf();
          return (v.filter ? `\t\t\t\t// ${W(v.filter)}\n` : '') + (conds.length ? `\t\t\t\tif ${conds.join(' && ')} {\n\t\t\t\t\tpicked = append(picked, x)\n\t\t\t\t}\n` : `\t\t\t\tpicked = append(picked, x)\n`);
        }) +
          `\t\t\t}\n` +
          `\t\t\tif !more || len(xs) == 0${paged ? ' || limit > 0 && len(picked) > limit' : ''} {\n\t\t\t\tbreak\n\t\t\t}\n` +
          `\t\t\tq.After = xs[len(xs)-1]\n\t\t}\n`;
      };
      s += loop(!!PG);
      if (v.single) s += `\t\tif len(picked) == 0 {\n\t\t\treturn ${RT}.ErrNotFound\n\t\t}\n`;
      if (v.summary) { const LS = readLoads(summaryExpressions(v.summary), '\t\t\t'); s += summaryGo(v.summary, `${name}.${vn}`, LS); }
      else if (relOrd.length) {
        // значения полей связанных записей — по id записи (нет ссылки или записи — пусто, в конце)
        const LR = readLoads(relExpr, '\t\t\t');
        s += relOrd.map((o: any, i: number) => `\t\tk${i} := make(map[string]*${relGo(o)}, len(picked))\n`).join('') +
          `\t\tfor _, x := range picked {\n` + LR.per +
          relOrd.map((o: any, i: number) => {
            const opt = ir.aggregates[o.rel.aggregate].fields[o.rel.target].optional, F = pascal(o.rel.target);
            return `\t\t\tif ${goName(o.rel.name)} != nil {\n` + (opt ? `\t\t\t\tk${i}[x.ID] = ${goName(o.rel.name)}.${F}\n` : `\t\t\t\tv := ${goName(o.rel.name)}.${F}\n\t\t\t\tk${i}[x.ID] = &v\n`) + `\t\t\t}\n`;
          }).join('') + `\t\t}\n` +
          `\t\tslices.SortFunc(picked, func(a, b *${T}) int { return ${cmpFn}(a, b${relOrd.map((_: any, i: number) => `, k${i}`).join('')}) })\n`;
      }
      else s += `\t\tslices.SortFunc(picked, ${SK ? 'cmpK' : cmpFn})\n`;
      if (PG) s += `\t\tnext = ""\n\t\tif limit > 0 && len(picked) > limit {\n\t\t\tpicked = picked[:limit]\n\t\t\tnext = ${SK ? `${lc}CursorBy(picked[limit-1], keys)` : `${vn}Cursor(picked[limit-1])`}\n\t\t}\n`;
      if (v.summary) { /* строки — выше */ }
      else if (P) {
        // проекция: поля по агрегату после фильтра и порядка
        const pm = ir.types[P];
        const L = readLoads(shownExprs, '\t\t\t');
        let body = `\t\t\tres = append(res, ${P}{\n`;
        const site = (f: string) => `${name}.${vn}.@project.${f}`;
        const fields = () => { for (const [f, e] of Object.entries(pf)) {
          const want = cg.fromField(pm[f]), t = cg.translate(e, scopeAt(site(f), e), want);
          body += `\t\t\t\t${pascal(f)}: ${cg.toWant(t, want)}, // ${W(e)}\n`;
        } return body + `\t\t\t})\n`; };
        const calculated = () => {
          const rp = Object.values<any>((ir as any).rules[calc!.name].params);
          const args = calc!.args.map((e, i) => { const want = cg.fromField(rp[i]), t = cg.translate(e, scopeAt(`${name}.${vn}.@project`, e), want); return cg.toWant(t, want); });
          return `\t\t\t// ${W(v.projection.call)}\n\t\t\tif s.Fx.Rules == nil {\n\t\t\t\treturn ${RT}.ErrRulesMissing\n\t\t\t}\n` +
            `\t\t\tif r, err := s.Fx.Rules.${pascal(calc!.name)}(ctx${args.map(x => ', ' + x).join('')}); err != nil {\n\t\t\t\treturn err\n\t\t\t} else {\n\t\t\t\tres = append(res, r)\n\t\t\t}\n`;
        };
        body = L.per + (calc ? withRules(name, calc.args.map(e => [`${name}.${vn}.@project`, e]), '\t\t\t', calculated)
          : withRules(name, Object.entries(pf).map(([f, e]) => [site(f), e]), '\t\t\t', fields));
        // проекция из одних констант не читает запись: без неиспользуемой переменной (15)
        const reads = /\bx\b/.test(body.replace(/"(?:[^"\\]|\\.)*"|`[^`]*`/g, '""').replace(/\/\/[^\n]*/g, ''));
        s += `\t\tfor ${reads ? '_, x :=' : ''} range picked {\n`.replace('for  range', 'for range') + body + `\t\t}\n`;
      } else s += `\t\tres = picked\n`;
      // Общая граница для проекции, сводки в памяти и готовых строк из SQL.
      const check = integerCheck(P ?? name);
      s += `\t\treturn nil\n\t})\n`;
      if (check && !PG) s += `\treturn ${RT}.CheckedRows(res, err, ${check})\n}\n\n`;
      else s += (check ? `\tres, err = ${RT}.CheckedRows(res, err, ${check})\n` : `\tif res == nil {\n\t\tres = []${R}{}\n\t}\n`) + `\treturn res, ${PG ? 'next, ' : ''}err\n}\n\n`;
      const needs = cg.takeNeeds(), lazyView = Object.keys(lazyRels).length > 0;
      s = s.slice(0, bodyStart) + guarded(s.slice(bodyStart), { t: '\t\t', named: '(err_ error)', plain: 'error', err: 'err_', calendar: calUse ? calendarDecl('\t\t') : undefined, needs, lazy: lazyView, aggregate: P ?? name });
      return { pre, loop, lazy: lazyView };
    };
    const { pre, loop, lazy: lazyPre } = emitView();
    if (v.count) {
      // счётчик: те же проверки; всё условие в SQL — count(*) в базе, иначе — кандидаты и условие в Go
      const { usesCalendar: calC, usesNow: countNow } = viewReads(name, vn, true);   // проекция не считается
      // загрузчики — только для условия: связи проекции и сводки счётчику не нужны
      cg.takeNeeds();
      const LC = readLoads(v.filter ?? '', '\t\t\t');
      const c = `// ${vn}Count — сколько записей в ${vn} (@count), без страниц.\n` +
        `func (s *${place.receiver}) ${vn}Count(ctx context.Context, actor Actor, in ${vn}Input) (int, error) {\n` +
        `${countNow ? '\tnow := s.NowMoment() // время запроса\n' : ''}\tvar n int\n` +
        `\terr := ${READ_TX}(ctx, func(st Store) ${RET} {\n${LOAD}` + pre +
        `\t\tif c, exact, err := ${repo(name)}.${vn}Count(ctx, q); err != nil {\n\t\t\treturn err\n\t\t} else if exact {\n\t\t\tn = c\n\t\t\treturn nil\n\t\t}\n` +
        LC.pre.replace(/^\t/gm, '') +
        `\t\tvar picked []*${T}\n\t\tfor {\n` +
        `\t\t\txs, more, err := ${repo(name)}.${vn}(ctx, q)\n\t\t\tif err != nil {\n\t\t\t\treturn err\n\t\t\t}\n` +
        LC.prime('xs') + loop(false) +
        `\t\tn = len(picked)\n\t\treturn nil\n\t})\n\treturn n, err\n}\n\n`;
      s += guarded(c, { t: '\t\t', named: '(err_ error)', plain: 'error', err: 'err_', calendar: calC ? calendarDecl('\t\t') : undefined, needs: cg.takeNeeds(), lazy: lazyPre, aggregate: P ?? name });
    }
  }
  domain.add(place.core, core);
  domain.add(place.views, s);
}
