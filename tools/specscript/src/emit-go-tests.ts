// go/tests/zz_spec_<файл>_test.go (по файлу сценариев) и zz_store_test.go — тесты из сценариев и хранилище для них.

import { unknownExpectationKeys } from './expectations.ts';
import { idWalker, plain, paramField } from './scenario-ids.ts';
import { scenarioNames, testName } from './scenario-names.ts';
import { ir, RT, ALLOWED, ROUTES, NOTIFY, NUMBERS, POLICY, USES_NOW, lower, q, bq, enumConst, files, aggs, JOURNAL, goType } from './go-ctx.ts';
import { rulesGo, zeroAnswer } from './calc.ts';
import { loadScenarios, ownerOf, viewOwnerOf, errGo, createdIdOf, idKinds, idNumber, resolveScenarioIds, givenNumberSeq, formatNumber, DEFAULT_AT, idNotation, resolveIdText, branchesOf, createsOf, givenProblems, givenIds, instantiate, stepWorlds, type StepsScenario, type Scenario, type Dict } from './lib.ts';
import { goName, pascal } from './cel-go.ts';
import { loadProfile, buildRel, stubPlan } from './rel.ts';
import { httpRoutes, httpEnabled, routeOf, viewRouteOf, queryString, countPath, allowedPlan, SYSTEM } from './http.ts';
import { readdirSync } from 'node:fs';
import { wireOf } from './bigint.ts';

// Участник сценария: константа domain.Actor<Роль> есть только у ролей, которым что-то разрешено (ir.actors);
// объявленная, но нигде не разрешённая роль (сценарий отказа по роли) — литерал с domain.Role<Роль> (R63)
// Роль не из объявленных (опечатка) — ошибка генерации, как неизвестное представление: Go-тест с ней не собрался бы.
// По HTTP приходят только внешние роли (api.External: разрешённые хоть где-то, кроме System); остальные — прямой вызов (R63)
const viaHTTP = (role: string) => role !== SYSTEM && (ir.actors as string[]).includes(role);
// роль объявлена, но по HTTP не принимается: в режиме HTTP — прямой вызов, запись в журнал теста (check: scenario.http-role)
const directNote = (role: string) => role !== SYSTEM && !viaHTTP(role)
  ? `\tif h.api != nil {\n\t\tt.Log(${q(`роль ${role} не принимается по HTTP — сценарий проверен прямым вызовом`)})\n\t}\n` : '';
function actorGo(role: string, as?: string): string {
  const declared: string[] = (ir.roleEnum ? ir.enums?.[ir.roleEnum] : undefined) ?? ir.roles ?? ir.actors;
  if (!declared.includes(role)) throw new Error(`сценарий: роль «${role}» не объявлена в модели (роли: ${declared.join(', ')}) — specscript check`);
  return as !== undefined || !(ir.actors as string[]).includes(role)
    ? `domain.Actor{Role: domain.Role${role}${as !== undefined ? `, ID: ${q(as)}` : ''}}` : `domain.Actor${role}`;
}

// given сценария -> Go: агрегат из образца статуса, отличия, запись в хранилище. Запись — так, чтобы тот, на кого ссылаются,
// уже был (при числовых ключах ссылка на агрегат с @idKey("uuid") ищет его в базе); порядок given сохраняется, когда это и так верно.
export function givenGo(sc: { given: Record<string, any[]> }, quote = bq): { code: string; vars: Record<string, { v: string; id: string }[]> } {
  const enumOf = (t: string) => ir.aggregates[t].fields[ir.aggregates[t].stateField].enum!;
  const statusOf = (t: string) => ir.aggregates[t].stateField;
  const vars: Record<string, { v: string; id: string }[]> = {};
  const items: { t: string; v: string; id: string; decl: string; data: any }[] = [];
  const seq: Record<string, number> = {};   // наибольший номер @number среди given — созданный получит следующий
  for (const t of Object.keys(sc.given)) if (!ir.aggregates[t]) throw new Error(`${(sc as any).id}: given: нет агрегата ${t} (specscript check покажет подробности)`);
  for (const [t, list] of Object.entries(sc.given)) list.forEach((data, i) => {
    const { [statusOf(t)]: st, ...rest } = data;
    const v = goName(lower(t) + (i ? i + 1 : ''));
    // те же условия, что у check: без id и обязательного enum Go-тест не должен молча пройти
    const missing = givenProblems(ir.aggregates[t], t, instantiate(ir.aggregates[t], st, data));
    if (missing.length) throw new Error(`${(sc as any).id}: ${missing[0]} (specscript check)`);
    const id = givenIds(ir, sc.given, t)[i];
    (vars[t] ??= []).push({ v, id });
    items.push({ t, v, id, data: { ...(ir.aggregates[t].examples?.base ?? {}), ...(ir.aggregates[t].examples?.[st] ?? {}), ...data },
      decl: `\t${v} := domain.Sample${t}(domain.${enumConst(enumOf(t), st)})\n` + (Object.keys(rest).length ? `\th.patch(${v}, ${quote(JSON.stringify(rest))})\n` : '') +
        // @number без значения в given — номер из числа id (как в симуляторе)
        NUMBERS.filter(([a, f]) => a === t && !(f in data)).map(([, f, tplN]) => {
          const n = givenNumberSeq(KINDS[t], String(id), i);
          seq[`${t}.${f}`] = Math.max(seq[`${t}.${f}`] ?? 0, n);
          return `\t${v}.${pascal(f)} = ${q(formatNumber(tplN, n))}\n`;
        }).join('') });
  });
  // кто на кого ссылается среди given
  const deps = (x: typeof items[number]) => Object.values<any>(ir.aggregates[x.t].relations ?? {}).flatMap(r => {
    const val = x.data[r.field];
    return (r.many ? val ?? [] : val == null ? [] : [val]).map((rid: string) => items.find(y => y !== x && y.t === r.aggregate && y.id === rid)).filter(Boolean);
  }) as typeof items;
  const order: typeof items = [], done = new Set<typeof items[number]>();
  const visit = (x: typeof items[number], path: Set<typeof items[number]>) => {
    if (done.has(x) || path.has(x)) return;
    path.add(x);
    for (const d of deps(x)) visit(d, path);
    done.add(x); order.push(x);
  };
  for (const x of items) visit(x, new Set());
  const put = (x: typeof items[number]) => `\th.st.Put${x.t}(${x.v})\n`;
  // порядок важен только при числовых ключах (ссылка ищет агрегат в базе); иначе — как в given
  const asGiven = loadProfile().storage?.keys !== 'bigint' || order.every((x, i) => x === items[i]);
  const code = asGiven ? items.map(x => x.decl + put(x)).join('') : items.map(x => x.decl).join('') + order.map(put).join('');
  return { code: code + Object.entries(seq).map(([k, n]) => `\th.st.SeedNumber(${q(k)}, ${n})\n`).join(''), vars };
}

// агрегат после команды: поля — h.expect (JSON), вычисляемые (@derived) — значением метода (h.derived)
function expectGo(t: string, get: string, data: Record<string, unknown>): string {
  const der = ir.aggregates[t]?.derived ?? {};
  // опечатка в then (в том числе с null) не должна стать проходящим тестом: check сообщает её с путём
  const unknown = unknownExpectationKeys(ir, t, data);
  if (unknown.length) throw new Error(`then: у ${t} нет полей ${unknown.join(', ')} — исправьте сценарий (specscript check)`);
  const plainData = Object.fromEntries(Object.entries(data).filter(([k]) => !(k in der)));
  let o = `\th.expect(${get}, ${bq(JSON.stringify(plainData))})\n`;
  for (const [k, v] of Object.entries(data)) if (k in der) o += `\th.derived(${q(`${t}.${k}`)}, ${get}.${pascal(k)}(), ${bq(JSON.stringify(v))})\n`;
  return o;
}

const KINDS = idKinds(ir);
// Заготовки для Postgres-тестов: команда может записать ссылку на запись, которой нет в given, — участника, исполнителя
// из параметра, значение из образца. Кому — stubPlan (rel.ts). Не тем, кого команда создаёт сама: иначе её id был бы занят.
// Стенд Postgres заводит их заготовкой (Fixtures.Ensure<Агрегат>); в памяти — ничего не нужно.
const PROFILE = loadProfile();
const ENSURE = PROFILE.storage?.kind !== 'postgres' ? [] : stubPlan(ir, buildRel(ir, PROFILE)).ensure;
const NOTATION = idNotation(ir, PROFILE);
// id каждого вида из образцов всех агрегатов: фабрика и команды копируют их в новые записи
const SAMPLE_IDS: Record<string, Set<string>> = {};
{
  const walk = idWalker(ir, plain, (_n, v, type) => { if (type && ENSURE.includes(type)) (SAMPLE_IDS[type] ??= new Set()).add(String(v)); });
  for (const [t, a] of Object.entries<any>(ir.aggregates)) for (const ex of Object.values<any>(a.examples ?? {})) walk.sample(ex, t, t);
}
export function ensureGo(sc: any, raw: unknown, owner: string, world?: Record<string, Record<string, Dict>>): string {
  if (!ENSURE.length) return '';
  const ids: Record<string, Set<string>> = {};
  const cmd = (ir.aggregates as any)[owner]?.commands?.[sc.when?.command];
  const creates = new Set<string>([...(cmd?.factory ? [owner] : []), ...(cmd ? branchesOf(cmd) : []).flatMap(createsOf).map(cr => cr.aggregate)]);
  // то, что команда создаёт сама, — не заготовка (иначе AlreadyExists): id из then.created или предсказуемый
  const made = new Set<string>();
  if (!('error' in sc.then)) for (const cr of sc.then.created ?? []) {
    try { made.add(`${cr.type}|${cr.data.id ?? createdIdOf(ir, sc, owner, cr.type, cr.nth, world)}`); } catch { /* id не вычислить — тогда он есть в then.created */ }
  }
  const add = (t: string, v: unknown) => {
    if (v === undefined || v === null || v === '' || creates.has(t)) return;
    const id = String(resolveIdText(NOTATION, String(v)));
    if (!made.has(`${t}|${id}`)) (ids[t] ??= new Set()).add(id);
  };
  // откуда: then (что команда записала), параметры без @ref, которые она пишет в поле-ссылку (параметр с @ref домен проверяет сам:
  // сценарий отказа «нет такого» должен остаться отказом), образцы, участник (@participant). given заводит Put.
  const visit = (_n: unknown, v: unknown, type?: string) => { if (type && ENSURE.includes(type)) add(type, v); };
  const r: any = raw;
  if (r?.then) idWalker(ir, plain, visit).scenario({ id: r.id, then: r.then });
  const [cn, args] = Object.entries<any>(r?.when ?? {}).find(([k]) => /^[A-Z]/.test(k)) ?? [];
  if (cn && cmd) for (const [p, v] of Object.entries<any>(args ?? {})) {
    const declared = String(cmd.params?.[p]?.type ?? '').startsWith('ref:') || String(cmd.params?.[p]?.of?.type ?? '').startsWith('ref:')
      || Object.values<any>(cmd.relations ?? {}).some(x => x.param === p);
    const f = declared ? undefined : paramField(ir, owner, cmd, p), t = [f?.type, f?.of?.type].find((x: any) => typeof x === 'string' && x.startsWith('ref:'))?.slice(4);
    if (t && ENSURE.includes(t)) for (const x of [v].flat()) add(t, x);
  }
  for (const t of ENSURE) for (const v of SAMPLE_IDS[t] ?? []) add(t, v);
  const who = (sc.when ?? sc.query)?.as;
  if (who !== undefined && ir.participant && ENSURE.includes(ir.participant)) add(ir.participant, who);
  return Object.entries(ids).filter(([, xs]) => xs.size).map(([t, xs]) => `\th.ensure(${q(t)}, ${[...xs].sort().map(q).join(', ')})\n`).join('');
}
const RULES = Object.entries<any>((ir as any).rules ?? {});   // внешние правила (@externalRule)

// Одни и те же образцы, порядок записи, заготовки Postgres и счётчики id
// для обычного сценария и сопоставления с симулятором.
// Подготовка многошагового сценария (F01): given один раз; заготовки и счётчики id — как у одиночного, по первому
// шагу-команде; заготовки остальных шагов-команд — по данным перед своим шагом (stepWorlds). Без команд — только given.
export function flowSetup(f: StepsScenario, raw: any, quote = bq) {
  const worlds = stepWorlds(ir, f);
  const scs: any[] = stepScenarios(f);
  const first = scs.findIndex(x => x.when);
  if (first < 0) return givenGo(f as any, quote);
  const setup = commandSetup(scs[first], { ...raw, ...raw?.steps?.[first] }, ownerOf(ir, scs[first].when.command)!, quote);
  const extra = new Set<string>();
  scs.forEach((x, n) => {
    if (x.when && n !== first) for (const l of ensureGo(x, { id: f.id, ...raw?.steps?.[n] }, ownerOf(ir, x.when.command)!, worlds[n]).split('\n'))
      if (l && !setup.code.includes(l)) extra.add(l);
  });
  return { code: setup.code + [...extra].map(l => l + '\n').join(''), vars: setup.vars };
}

// шаг как одиночный сценарий: общие given, rules, заголовок — у сценария; операция и ожидания — у шага
export const stepScenarios = (f: StepsScenario): any[] => f.steps.map((stp: any) => ({ id: f.id, section: f.section, title: f.title, why: f.why,
  given: f.given, rules: f.rules, ...(stp.when ? { when: stp.when } : stp.query ? { query: stp.query } : { read: stp.read }), then: stp.then }));

// наибольший номер среди id given по видам: созданные записи получают следующие (ScenarioIDs.Start)
export const lastIds = (vars: Record<string, { id: string }[]>): Record<string, number> => Object.fromEntries(Object.entries(vars).filter(([t]) => KINDS[t] !== 'text')
  .map(([t, xs]) => [t, Math.max(0, ...xs.map(x => idNumber(KINDS[t], String(x.id)) ?? 0))] as const).filter(([, n]) => n > 0));

export function commandSetup(sc: import('./lib.ts').CommandScenario, raw: unknown, type: string, quote = bq) {
  const { code, vars } = givenGo(sc, quote);
  let setup = code + ensureGo(sc, raw, type);
  if (Object.values(KINDS).some(k => k !== 'text')) {
    const last = Object.entries(lastIds(vars));
    setup += `\ttestIDs.Start(${last.length ? `map[string]int64{${last.map(([t, n]) => `${q(t)}: ${n}`).join(', ')}}` : 'nil'})\n`;
  }
  return { code: setup, vars };
}

// id созданных записей и внешние правила в тестах: одни и те же у тестов из сценариев и у тестового сервера e2e
export function idsStub(): string {
  const kinds = Object.entries(idKinds(ir)).filter(([, k]) => k !== 'text');
  return kinds.length ? `var testIDs = ${RT}.NewScenarioIDs(map[string]string{${kinds.map(([a, k]) => `${q(a)}: ${RT}.${k === 'number' ? 'IDNumber' : 'IDUUID'}`).join(', ')}})\n\n`
    : `var testIDs = ${RT}.DerivedIDs{}\n\n`;
}
const CALC = RULES.some(([, r]) => r.result);   // есть расчёты: ответы — не только да/нет
export function rulesStub(): string {
  // внешние правила (@externalRule): в тестах из сценариев — заглушка given.rules (нет — выполнено)
  const params = (r: any) => `context.Context${Object.values<any>(r.params).map(pd => `, ${(pd.type === 'model' && ir.aggregates[pd.model] ? '*' : '') + goType(pd).replace(/(?<![\w.])([A-Z]\w*)/g, 'domain.$1')}`).join('')}`;
  return !RULES.length ? '' : `// testRules — заглушка внешних правил: результат из сценария (given.rules), по умолчанию выполнено.\n` +
    (CALC ? `// Ответ расчёта — JSON его модели.\n` : '') + `type testRules map[string]${CALC ? 'any' : 'bool'}\n\n` +
    `func (r testRules) ok(name string) (bool, string, error) {\n` +
      `\tif v, set := r[name]${CALC ? '.(bool)' : ''}; set && !v {\n` +
      `\t\treturn false, "заглушка сценария: " + name + " не выполнено", nil\n` +
      `\t}\n` +
      `\treturn true, "", nil\n` +
      `}\n\n` +
    (CALC ? `// answer — ответ расчёта из сценария; нет — нулевое значение (как в симуляторе).\nfunc (r testRules) answer(name, zero string, x any) error {\n\ts, ok := r[name].(string)\n\tif !ok {\n\t\ts = zero\n\t}\n` +
      `\td := json.NewDecoder(strings.NewReader(s))\n\td.UseNumber()\n\treturn d.Decode(x)\n}\n\n` : '') +
    RULES.map(([rn, r]) => r.result ? `func (r testRules) ${pascal(rn)}(${params(r)}) (x domain.${r.result}, err error) {\n\terr = r.answer(${q(rn)}, ${q(zeroAnswer(ir, rn))}, &x)\n\treturn x, err\n}\n\n`
      : `func (r testRules) ${pascal(rn)}(${params(r)}) (bool, string, error) {\n` +
      `\treturn r.ok(${q(rn)})\n` +
      `}\n\n`).join('');
}

export function emitTests(): void {
  let s = `package tests\n\n`;
  const http = httpEnabled(loadProfile()), routes = httpRoutes(ir);
  const pathExpr = (path: string, id: string) => { const [a, b] = path.split('{id}'); return `${q(a)}+${id}` + (b ? `+${q(b)}` : ''); };
  const register = scenarioNames();

  for (const f of readdirSync('spec').filter(f => f.endsWith('.scenarios.yaml')).sort()) {
    const file = loadScenarios(`spec/${f}`, undefined, register, ir);
    for (const [id, x] of resolveScenarioIds(ir, file)) if (x.errors.length) throw new Error(`${id}: ${x.errors[0]}`);   // запись id «агрегат_число» -> id домена
    s += `// ---------- spec/${f} ----------\n\n`;
    const fileStart = s.length;
    type StepCtx = { n: number; title?: string; vars: Record<string, { v: string; id: string }[]>; world: Record<string, Record<string, Dict>> };
    // тело теста одной операции: одиночный сценарий — целая функция; шаг (st) — блок внутри теста сценария
    const emitOne = (sc: Scenario, raw: unknown, st?: StepCtx): void => {
      const enumOf = (t: string) => ir.aggregates[t].fields[ir.aggregates[t].stateField].enum;
      const statusOf = (t: string) => ir.aggregates[t].stateField;
      const description = `${sc.title}${sc.why ? ' — ' + sc.why : ''}`.replace(/\r?\n/g, '\n// ');
      // шаг — подтест «шаг N: операция»: ошибка называет шаг; первая ошибка останавливает сценарий (дальше шаги не идут)
      if (st) s += `${st.title ? `\t// ${st.title.replace(/\r?\n/g, ' ')}\n` : ''}\tif !t.Run(${q(`шаг ${st.n + 1}: ${sc.when?.command ?? sc.query?.view ?? `чтение ${sc.read!.type}`}`)}, func(t *testing.T) {\n\th.t = t\n\th.step()\n`;
      else s += `// ${description}\nfunc ${testName(sc.id)}(t *testing.T) {\n\th := newHarness(t)\n`;
      if (http) s += directNote((sc.when ?? sc.query ?? sc.read)!.actor);
      if (USES_NOW || NUMBERS.some(([, , tplN]) => tplN.includes('{yyyy}'))) s += `\th.svc.SetClock(${RT}.FixedClock(${q((sc.when ?? sc.query ?? sc.read)?.at ?? DEFAULT_AT)}))\n`;
      if (RULES.length && !st) s += `\th.svc.SetRules(testRules{${rulesGo(ir, sc.when || CALC ? (sc as any).rules : {}, [': ', ', '])}})\n`;
      if (sc.read) {
        if (!st) s += givenGo(sc).code;
        const rd = sc.read;
        const actorLit = actorGo(rd.actor, rd.as);
        const path = http && viaHTTP(rd.actor) && !ir.aggregates[rd.type].read?.none ? routes.bases[rd.type] + '/' + encodeURIComponent(rd.id) : '';
        s += `\t${'error' in sc.then ? '_' : 'got'}, err := h.read(${actorLit}, ${q(path)}, func() (any, error) {\n\t\treturn h.svc.Read${rd.type}(h.ctx, ${actorLit}, ${q(rd.id)})\n\t})\n`;
        if ('error' in sc.then) s += `\th.isErr(err, ${errGo(sc.then.error)})\n`;
        else {
          const unknown = unknownExpectationKeys(ir, rd.type, sc.then.fields);
          if (unknown.length) throw new Error(`${sc.id}: then: у ${rd.type} нет полей ${unknown.join(', ')} — исправьте сценарий (specscript check)`);
          s += `\th.ok(err)\n\th.fields("", got, ${bq(JSON.stringify(sc.then.fields))})\n`;
        }
        s += st ? `\t}) {\n\t\treturn\n\t}\n` : `}\n\n`;
        return;
      }
      if (sc.query) {
        if (!st) s += givenGo(sc).code;
        const qv = sc.query, T = viewOwnerOf(ir, qv.view)!;
        if (!T) throw new Error(`сценарий ${sc.id}: нет представления ${qv.view} — specscript check`);
        s += `\tvar in domain.${qv.view}Input\n`;
        if (Object.keys(qv.args).length) s += `\th.patch(&in, ${bq(JSON.stringify(qv.args))})\n`;
        const actorLit = actorGo(qv.actor, qv.as);
        const PG = !!ir.aggregates[T].views[qv.view].page;
        // страница: курсор после записи after — по её ключам порядка (domain.<Вид>Cursor)
        const SORTABLE = !!ir.aggregates[T].views[qv.view].sortable;
        if (PG && qv.after !== undefined) s += `\tafterX, err := h.svc.Get${T}(h.ctx, ${q(qv.after)})\n\th.ok(err)\n\tafter := domain.${qv.view}Cursor(afterX${SORTABLE ? `, ${q(qv.sort ?? '')}` : ''})\n`;
        const pageLit = PG ? `, specrt.Page{${[qv.after !== undefined ? 'After: after' : '', qv.limit !== undefined ? `Limit: ${qv.limit}` : '', qv.sort !== undefined ? `Sort: ${q(qv.sort)}` : ''].filter(Boolean).join(', ')}}` : '';
        const direct = PG
          ? `func() ([]string, string, error) {\n\t\tp, err := h.svc.${qv.view}(h.ctx, ${actorLit}, in${pageLit})\n\t\treturn specrt.Map(p.Items, func(x *domain.${T}) string { return x.ID }), p.Cursor, err\n\t}`
          : `func() ([]string, error) {\n\t\txs, err := h.svc.${qv.view}(h.ctx, ${actorLit}, in)\n\t\treturn specrt.Map(xs, func(x *domain.${T}) string { return x.ID }), err\n\t}`;
        const route = http && viaHTTP(qv.actor) ? viewRouteOf(routes, qv.view) : undefined;
        const qs = queryString(ir.aggregates[T].views[qv.view], qv);
        const afterQ = PG && qv.after !== undefined ? ` + ${q((qs ? '&' : '') + 'after=')} + after` : '';
        const path = route ? q(route.path + (qs || afterQ ? '?' + qs : '')) + afterQ : q('');
        if (qv.count) {
          const cpath = route ? q(countPath(route.path, qs, PG)) : q('');
          s += `\t${'error' in sc.then ? '_' : 'n'}, err := h.count(${actorLit}, ${cpath}, func() (int, error) {\n\t\treturn h.svc.${qv.view}Count(h.ctx, ${actorLit}, in)\n\t})\n`;
          if ('error' in sc.then) s += `\th.isErr(err, ${errGo(sc.then.error)})\n`;
          else s += `\th.ok(err)\n\tif n != ${(sc.then as any).count} {\n\t\tt.Errorf("count: %d, ожидалось ${(sc.then as any).count}", n)\n\t}\n`;
        } else if (ir.aggregates[T].views[qv.view].projection || ir.aggregates[T].views[qv.view].summary) {
          // проекция: поля каждого элемента по порядку
          s += `\t${'error' in sc.then ? '_' : 'items'}, err := h.${ir.aggregates[T].views[qv.view].single ? 'result' : 'items'}(${actorLit}, ${path}, func() (any, error) {\n` +
            (PG ? `\t\tp, err := h.svc.${qv.view}(h.ctx, ${actorLit}, in${pageLit})\n\t\treturn p.Items, err\n\t})\n` : `\t\treturn h.svc.${qv.view}(h.ctx, ${actorLit}, in)\n\t})\n`);
          if ('error' in sc.then) s += `\th.isErr(err, ${errGo(sc.then.error)})\n`;
          else s += `\th.ok(err)\n\th.itemsAre(items, ${bq(JSON.stringify((sc.then as any).items ?? (sc.then as any).rows))})\n`;   // проекция — items, сводка — rows
        } else {
          const more = (sc.then as any).more;
          s += PG ? `\t${'error' in sc.then ? '_, _' : `ids, ${more === undefined ? '_' : 'cursor'}`}, err := h.page(${actorLit}, ${path}, ${direct})\n`
            : `\t${'error' in sc.then ? '_' : 'ids'}, err := h.query(${actorLit}, ${path}, ${direct})\n`;
          if ('error' in sc.then) s += `\th.isErr(err, ${errGo(sc.then.error)})\n`;
          else s += `\th.ok(err)\n\th.ids(ids${(sc.then as any).ids.map((x: string) => ', ' + q(x)).join('')})\n` + (PG && more !== undefined ? `\th.more(cursor, ${more})\n` : '');
        }
        s += st ? `\t}) {\n\t\treturn\n\t}\n` : `}\n\n`;
        return;
      }
      const type = ownerOf(ir, sc.when.command)!;
      if (!type) throw new Error(`сценарий ${sc.id}: нет команды ${sc.when.command} — specscript check`);
      // несколько агрегатов одного вида: переменные invoice, invoice2, ...; id — из given или образца
      const { code, vars } = st ? { code: '', vars: st.vars } : commandSetup(sc, raw, type);
      s += code;
      const cmdIR = ir.aggregates[type].commands[sc.when.command], F = !!cmdIR.factory;
      // снятие (@unnotify) видно только на существующем уведомлении: перед командой — по одному с каждым ожидаемым ключом
      // шаг: уведомление с ключом могло появиться в прошлом шаге — кладётся только недостающее (до отметки шага)
      if (NOTIFY && !('error' in sc.then) && sc.then.withdrawn?.length) s += st
        ? `\th.seedMissing(${sc.then.withdrawn.map(q).join(', ')})\n\th.step()\n`
        : `\th.seedNotes(${sc.then.withdrawn.map(q).join(', ')})\n`;
      const tv = F ? undefined : (sc.when.on ? vars[type]?.find(x => x.id === sc.when.on) : vars[type]?.[0]);
      // запись команды: из given — переменная; созданная прошлым шагом — по id
      const tid = F ? '' : tv ? `${tv.v}.ID` : q(sc.when.on!);
      const tget = F ? '' : st ? `h.st.${type}(${tid})` : tv!.v;
      s += `\tvar in domain.${sc.when.command}Input\n`;
      if (Object.keys(sc.when.args).length) s += `\th.patch(&in, ${bq(JSON.stringify(sc.when.args))})\n`;
      const actorLit = actorGo(sc.when.actor, sc.when.as);
      const direct = `h.svc.${sc.when.command}(h.ctx, ${actorLit}, ${F ? '' : `${tid}, `}in)`;
      const route = http && viaHTTP(sc.when.actor) ? routeOf(routes, sc.when.command) : undefined;
      // allowed до команды: успех — команда была в списке; отказ по роли или статусу — не было
      const removed = !!st && !F && !st.world[type]?.[sc.when.on ?? tv?.id ?? ''];   // запись удалена прошлым шагом: спросить её команды нельзя
      const ap = ALLOWED && !F && !removed ? allowedPlan(ir, ROUTES, type).find(p => p.cmd === sc.when.command) : undefined;
      if (ap) {
        s += `\tallowed := h.allowedOf(func() ([][]string, error) { return h.svc.Allowed${type}(h.ctx, ${actorLit}, ${tget}) })\n`;
        if (st) {
          // шаг: статус перед шагом — у записи в хранилище (его знает только прогон)
          const actorOk = ap.actors.includes(sc.when.actor);
          s += `\tstatusBefore := string(${tget}.${pascal(statusOf(type))})\n`;
          (sc as any)._allowed = `\th.allowedAgrees(${q(sc.when.command)}, allowed, err, ${actorOk ? (ap.from.length ? ap.from.map(x => `statusBefore != ${q(x)}`).join(' && ') : 'true') : 'true'})\n`;
        } else {
          const gst = sc.given[type][vars[type].indexOf(tv!)][statusOf(type)];
          const deny = !ap.actors.includes(sc.when.actor) || !ap.from.includes(gst);
          (sc as any)._allowed = `\th.allowedAgrees(${q(sc.when.command)}, allowed, err, ${deny})\n`;
        }
      }
      // гарантии (F02): ожидаемый отказ — снимок хранилища до вызова (D4: после — те же записи и уведомления);
      // успех с then.unchanged — снимок для сравнения; вычисляемые поля — значением метода до вызова
      const U = 'error' in sc.then ? undefined : sc.then.unchanged;
      const goIdOf = (t: string, id: string) => { const v = vars[t]?.find(x => x.id === id); return v ? `${v.v}.ID` : q(id); };
      const idsBefore = (t: string): string[] => st ? Object.keys(st.world[t] ?? {}) : (vars[t] ?? []).map(x => x.id);
      const derivedCaptures: { name: string; get: string; v: string }[] = [];
      if ('error' in sc.then) s += `\tbefore := h.frozen()\n`;
      else if (U) s += `\tbefore := h.snapshot()\n`;
      for (const r of U?.records ?? []) if (r.fields !== 'all') for (const f of r.fields) if (f in (ir.aggregates[r.type].derived ?? {})) {
        const get = `h.st.${r.type}(${goIdOf(r.type, r.id ?? idsBefore(r.type)[0])}).${pascal(f)}()`, v = `derived${derivedCaptures.length}`;
        derivedCaptures.push({ name: `${r.type}.${f}`, get, v });
        s += `\t${v} := ${get}\n`;
      }
      // через HTTP (SPEC_VIA=http) — если команда доступна снаружи; иначе напрямую
      const callGo = (): string => `h.call(${actorLit}, ${F ? q(route!.path) : pathExpr(route!.path, tid)}, ${bq(JSON.stringify(wireOf(cmdIR.params, sc.when!.args, ir.types)))}, func() error {\n\t\t_, err := ${direct}\n\t\treturn err\n\t})`;
      if (POLICY && !('error' in sc.then) && sc.when.actor !== SYSTEM)
        s += `\th.disabled(${q(`${type}.${sc.when.command}`)}, func() error {\n${route ? `\t\treturn ${callGo()}\n` : `\t\t_, err := ${direct}\n\t\treturn err\n`}\t})\n`;
      if (route) s += `\terr := h.call(${actorLit}, ${F ? q(route.path) : pathExpr(route.path, tid)}, ${bq(JSON.stringify(wireOf(cmdIR.params, sc.when.args, ir.types)))}, func() error {\n` +
        `\t\t_, err := ${direct}\n` +
        `\t\treturn err\n` +
        `\t})\n`;
      else s += `\t_, err := ${direct}\n`;
      s += (sc as any)._allowed ?? '';
      // журнал действий: успешная команда и отказ по правилу модели — последней записью (встроенные ошибки могут не дойти до сервиса)
      const model = 'error' in sc.then && ir.errors.includes(sc.then.error);
      const journal = JOURNAL && (!('error' in sc.then) || model)
        ? `\th.journaled(${q(sc.when.command)}, ${q('error' in sc.then ? sc.then.error : 'ok')}, ${q(sc.when.as ?? '')}, ${q(sc.when.actor)})\n` : '';
      // сначала итог команды (её ошибка — самая точная причина), потом журнал
      if ('error' in sc.then) s += `\th.isErr(err, ${errGo(sc.then.error)})\n\th.untouched(before)\n` + journal;
      else {
        s += `\th.ok(err)\n` + journal;
        // ответ по HTTP: созданная запись, если маршрут отвечает ею, иначе — запись команды
        const gone = !!(cmdIR as any).delete;   // ответ на удаление — 204, записи в нём нет
        if (route && !(gone && !sc.then.created.some(c => c.type === route.creates))) {
          const made = F ? type : route.creates && sc.then.created.some(c => c.type === route.creates) ? route.creates : undefined;
          const answer = made ?? type, first = made && sc.then.created.find(c => c.type === made)!;
          const id = !first ? tid : q(first.data.id ? String(first.data.id) : createdIdOf(ir, sc, type, made!, first.nth, st?.world));
          s += `\tif h.api != nil {\n\t\tx := h.st.${answer}(${id})\n\t\th.answered(x, x.Version, ${made ? 201 : 200})\n\t}\n`;
        }
        for (const [t, list] of Object.entries(sc.then.states)) list.forEach((data, i) => {
          const ref = data.id ? q(data.id) : `${vars[t]?.[i]?.v ?? goName(lower(t))}.ID`;
          s += expectGo(t, `h.st.${t}(${ref})`, data);
          if (http) s += `\th.view(h.st.${t}(${ref}), ${bq(JSON.stringify(data))})\n`;
        });
        for (const d of sc.then.deleted ?? []) s += `\tif h.st.${d.type}(${q(d.id)}) != nil {\n\t\tt.Errorf(${q(`${d.type} ${d.id} не удалён`)})\n\t}\n`;
        // id созданных — по тем же правилам, что в модели (DerivedIDs, id: CEL); указан в then.created — он
        for (const cr of sc.then.created) {
          let cid: string;
          if (cr.data.id) cid = String(cr.data.id);
          else try { cid = createdIdOf(ir, sc, type, cr.type, cr.nth, st?.world); } catch (e: any) { throw new Error(`${sc.id}: ${e.message}`); }
          s += expectGo(cr.type, `h.st.${cr.type}(${q(cid)})`, cr.data);
          // несколько записей одного вида: Location — у первой
          if (http && cr.nth === 0 && routeOf(routes, sc.when.command)?.creates === cr.type && viaHTTP(sc.when.actor))
            s += `\th.createdAt(${q(routes.bases[cr.type] + '/' + cid)})\n`;
          if (http) s += `\th.view(h.st.${cr.type}(${q(cid)}), ${bq(JSON.stringify(cr.data))})\n`;
        }
        s += `\th.events(${sc.then.events.map(e => q(e.name)).join(', ')})\n`;
        if (sc.then.eventsInOrder) s += `\th.eventsInOrder(${sc.then.events.map(e => q(e.name)).join(', ')})\n`;
        // then.unchanged (F02): записи — как до действия; others — все, кроме названных в then.<Вид> и в unchanged
        if (U) {
          const listed: string[] = [];
          for (const [t, list] of Object.entries(sc.then.states)) list.forEach((data, i) =>
            listed.push(`${q(t + '|')}+${data.id ? goIdOf(t, String(data.id)) : `${vars[t]?.[i]?.v ?? goName(lower(t))}.ID`}`));
          for (const r of U.records) {
            const der = ir.aggregates[r.type].derived ?? {}, idExpr = goIdOf(r.type, r.id ?? idsBefore(r.type)[0]);
            const plain = r.fields === 'all' ? [] : r.fields.filter(f => !(f in der));
            if (r.fields === 'all' || plain.length) s += `\th.same(before, ${q(r.type)}, ${idExpr}${plain.map(f => `, ${q(f)}`).join('')})\n`;
            listed.push(`${q(r.type + '|')}+${idExpr}`);
          }
          for (const d of sc.then.deleted ?? []) listed.push(q(`${d.type}|${d.id}`));
          for (const d of derivedCaptures) s += `\th.sameDerived(${q(d.name)}, ${d.v}, ${d.get})\n`;
          if (U.others) s += `\th.sameExcept(before${listed.map(x => `, ${x}`).join('')})\n`;
        }
        if (NOTIFY && sc.then.notified) s += `\th.notified(${bq(JSON.stringify(sc.then.notified))})\n`;
        if (NOTIFY && sc.then.withdrawn) s += `\th.withdrawn(${sc.then.withdrawn.map(q).join(', ')})\n`;
        const nth: Record<string, number> = {};
        for (const e of sc.then.events) {
          const k = nth[e.name] = (nth[e.name] ?? -1) + 1;
          if (e.data) s += `\th.event(${q(e.name)}, ${k}, ${bq(JSON.stringify(e.data))})\n`;
        }
      }
      s += st ? `\t}) {\n\t\treturn\n\t}\n` : `}\n\n`;
    };
    // многошаговый (F01): один тест, given и правила — один раз, шаги — блоками подряд в одном хранилище
    const emitFlow = (f: StepsScenario, raw: any) => {
      const worlds = stepWorlds(ir, f);
      const scs = stepScenarios(f);
      const description = `${f.title}${f.why ? ' — ' + f.why : ''}`.replace(/\r?\n/g, '\n// ');
      s += `// ${description}\nfunc ${testName(f.id)}(t *testing.T) {\n\th := newHarness(t)\n`;
      if (RULES.length) s += `\th.svc.SetRules(testRules{${rulesGo(ir, f.rules, [': ', ', '])}})\n`;
      const { code, vars } = flowSetup(f, raw);
      s += code;
      scs.forEach((x: any, n: number) => emitOne(x, raw.steps[n], { n, title: f.steps[n].title, vars, world: worlds[n] }));
      s += `}\n\n`;
    };
    const flowAt = new Map((file.flows ?? []).map((f, k) => [f.index, k]));
    for (let pos = 0, i = 0; pos < file.scenarios.length + flowAt.size; pos++) {
      const k = flowAt.get(pos);
      if (k !== undefined) emitFlow(file.flows![k], (file.rawFlows ?? [])[k]);
      else { emitOne(file.scenarios[i], file.rawScenarios?.[i]); i++; }
    }
    // тесты — файлом на файл сценариев: spec/case.scenarios.yaml -> tests/zz_spec_case_test.go
    const path = `tests/zz_spec_${f.replace(/\.scenarios\.yaml$/, '').replace(/[^A-Za-z0-9]+/g, '_')}_test.go`;
    if (path in files) throw new Error(`spec/${f}: имя файла тестов ${path} уже занято другим файлом сценариев`);
    files[path] = `package tests\n\n` + s.slice(fileStart);
  }

  // хранилище для тестов: в памяти или Postgres (SPEC_PG_URL), если профиль это предусматривает
  const pg = loadProfile().storage?.kind === 'postgres';
  let st = `package tests\n\n// store — то, что тестам нужно от хранилища: транзакции, прямая запись и чтение агрегатов, outbox.\ntype store interface {\n\tdomain.UnitOfWork\n`;
  for (const [n] of aggs) st += `\tPut${n}(*domain.${n})\n\t${n}(id string) *domain.${n}\n`;
  if (NUMBERS.length) st += `\tSeedNumber(key string, n int64)\n`;
  st += `\tIDs(aggregate string) []string\n`;
  st += `\tEvents() []${RT}.Event\n${NOTIFY ? `\tNotifications() []${RT}.Notification\n` : ''}${JOURNAL ? `\tJournal() []${RT}.JournalEntry\n` : ''}}\n\n`;
  // снимок хранилища (гарантии F02): все записи всех видов и уведомления; журнал — нет (отказ по правилу пишется в него)
  st += `// snapshot — все записи хранилища (вид → id → поля, без номера версии строки)${NOTIFY ? ' и уведомления' : ''}: до и после действия.\n` +
    `func (h *harness) snapshot() snapshot {\n\th.t.Helper()\n\tw := snapshot{recs: map[string]map[string]map[string]any{}}\n` +
    aggs.map(([n]) => `\tfor _, id := range h.st.IDs(${q(n)}) {\n\t\tw.put(${q(n)}, id, h.st.${n}(id))\n\t}\n`).join('') +
    (NOTIFY ? `\tw.notes = jsonText(h.st.Notifications())\n` : '') + `\treturn w\n}\n\n`;
  // отказ сравнивает хранилище целиком: Postgres отдаёт все строки одним запросом, память — тем же снимком
  st += `// frozen — содержимое хранилища для проверки «отказ ничего не изменил».\nfunc (h *harness) frozen() snapshot {\n\th.t.Helper()\n` +
    (pg ? `\tf, ok := h.st.(*pg.Fixtures)\n\tif !ok {\n\t\treturn h.snapshot()\n\t}\n\tw := snapshot{recs: map[string]map[string]map[string]any{}}\n` +
      `\tfor _, r := range f.Rows() {\n\t\tw.putJSON(r.Kind, r.ID, r.Data)\n\t}\n${NOTIFY ? `\tw.notes = jsonText(f.Notifications())\n` : ''}\treturn w\n}\n\n`
      : `\treturn h.snapshot()\n}\n\n`);
  if (POLICY) st += `// disabled: запрещённая настройкой команда отказывает и ничего не меняет — на данных каждого успешного сценария.
func (h *harness) disabled(operation string, run func() error) {
	h.t.Helper()
	before := h.frozen()
	h.svc.SetPolicy(specrt.Disabled(operation))
	err := run()
	h.svc.SetPolicy(specrt.AllowAll)
	h.isErr(err, specrt.ErrOperationDisabled)
	h.untouched(before)
}

`;
  if (JOURNAL) st += `// journaled: последняя запись журнала — эта команда этого участника с этим итогом ("ok" или код отказа).
func (h *harness) journaled(command, outcome, actorID, role string) {
	h.t.Helper()
	j := h.st.Journal()
	if len(j) == 0 {
		h.t.Fatalf("журнал пуст, ожидалась запись %s: %s", command, outcome)
	}
	e := j[len(j)-1]
	if e.Command != command || e.Outcome != outcome || e.ActorID != actorID || e.ActorRole != role {
		h.t.Errorf("журнал: %s %s от %s (%s), ожидалось %s %s от %s (%s)", e.Command, e.Outcome, e.ActorID, e.ActorRole, command, outcome, actorID, role)
	}
}

`;
  // id созданных в тестах — предсказуемые, по виду id агрегата (строка, число, UUID): так же считает симулятор
  st += idsStub() + rulesStub();
  if (ENSURE.length) st += `// ensure — заготовки агрегата для id сценария (Postgres: Fixtures.Ensure<Агрегат>; в памяти не нужны).\n` +
    `func (h *harness) ensure(aggregate string, ids ...string) {\n` +
    `\th.t.Helper()\n` +
    `\tswitch aggregate {\n` +
    ENSURE.map(t => `\tcase ${q(t)}:\n\t\tif e, ok := h.st.(interface{ Ensure${t}(...string) }); ok {\n\t\t\te.Ensure${t}(ids...)\n\t\t}\n`).join('') + `\t}\n}\n\n`;
  st += `func newStore(t *testing.T) store {\n`;
  if (pg) st += `\tif url := os.Getenv("SPEC_PG_URL"); url != "" {\n\t\treturn pg.ForTest(t, url)\n\t}\n`;
  st += `\treturn domain.NewMemStore()\n}\n`;
  st += `\n// newAPI — HTTP API для прогона сценариев через транспорт (SPEC_VIA=http); nil — вызывать сервис напрямую.\nfunc newAPI(svc *domain.Service) http.Handler {\n`;
  if (httpEnabled(loadProfile())) st += `\tif os.Getenv("SPEC_VIA") == "http" {\n\t\treturn api.New(svc)\n\t}\n`;
  st += `\treturn nil\n}\n`;
  if (NOTIFY) st += `
// notified сравнивает уведомления команды (не снятые) по порядку: получатель, текст и то, что ещё указано в сценарии (link, key).
// Каждый получатель видит свои через Service.Notifications (как GET /notifications).
func (h *harness) notified(want string) {
	h.t.Helper()
	var w []map[string]any
	_ = jsonDecode([]byte(want), &w)
	var got []${RT}.Notification
	for _, n := range h.st.Notifications()[h.notesFrom:] {
		if !n.Withdrawn {
			got = append(got, n)
		}
	}
	if len(got) != len(w) {
		h.t.Fatalf("уведомлений %d, ожидалось %d: %+v", len(got), len(w), got)
	}
	for i, n := range got {
		g := map[string]any{"to": n.To, "text": n.Text, "link": n.Link, "key": n.Key, "event": n.Event, "class": n.Class}
		for k, v := range w[i] {
			if g[k] != v {
				h.t.Errorf("уведомление %d: %s = %v, ожидалось %v", i+1, k, g[k], v)
			}
		}
		mine, err := h.svc.Notifications(h.ctx, domain.Actor{ID: n.To}, 0, 0)
		h.ok(err)
		if !slices.ContainsFunc(mine, func(x ${RT}.Notification) bool { return x.ID == n.ID }) {
			h.t.Errorf("уведомление %d: получатель %s не видит его в своих", i+1, n.To)
		}
	}
}

// seedNotes кладёт по уведомлению с каждым ключом — чтобы команде было что снять.
func (h *harness) seedNotes(keys ...string) {
	h.t.Helper()
	h.ok(h.st.Do(h.ctx, func(st domain.Store) error {
		for _, k := range keys {
			if err := st.Notifications().Add(h.ctx, ${RT}.Notes("Seed", []string{"seed"}, "seed", "", k)); err != nil {
				return err
			}
		}
		return nil
	}))
}

// seedMissing — как seedNotes, но только ключи без действующего уведомления (шаг: его мог оставить прошлый шаг).
func (h *harness) seedMissing(keys ...string) {
	h.t.Helper()
	var missing []string
	for _, k := range keys {
		if !slices.ContainsFunc(h.st.Notifications(), func(n ${RT}.Notification) bool { return n.Key == k && !n.Withdrawn }) {
			missing = append(missing, k)
		}
	}
	if len(missing) > 0 {
		h.seedNotes(missing...)
	}
}

// withdrawn сравнивает ключи снятых уведомлений (без порядка и повторов); у шага — снятых этим шагом.
func (h *harness) withdrawn(want ...string) {
	h.t.Helper()
	got := []string{}
	for _, n := range h.st.Notifications() {
		if n.Withdrawn && !h.wasWithdrawn[n.ID] && !slices.Contains(got, n.Key) {
			got = append(got, n.Key)
		}
	}
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		h.t.Errorf("сняты уведомления %v, ожидалось %v", got, want)
	}
}
`;
  // отметка шага (harness.step): сколько уведомлений уже есть и какие из них уже сняты
  st += NOTIFY ? `
// markNotes — уведомления до шага: их число и уже снятые (по id).
func (h *harness) markNotes() (int, map[int64]bool) {
	ns := h.st.Notifications()
	was := map[int64]bool{}
	for _, n := range ns {
		if n.Withdrawn {
			was[n.ID] = true
		}
	}
	return len(ns), was
}
` : `
// markNotes — уведомлений в модели нет.
func (h *harness) markNotes() (int, map[int64]bool) { return 0, nil }
`;
  files['tests/zz_store_test.go'] = st;
}
