// Тесты транслятора CEL -> Go: сужение необязательных полей после has().
// node --test src/cel-go.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCelGo, pascal, relScope, guaranteedHas, eventScope, notifyRules, withInputs, ruleCall, type Scope } from './cel-go.ts';

const ir = {
  aggregates: { A: { fields: { due: { type: 'plainDate', optional: true }, last: { type: 'plainDate', optional: true }, n: { type: 'int' } }, derived: {} } },
  types: { In: { day: { type: 'plainDate' } } },
  enums: {},
};
const cg = createCelGo(ir, pascal);
const scope: Scope = { self: { go: 'x', type: { k: 'model', name: 'A' } }, input: { go: 'in', type: { k: 'model', name: 'In' } } };
const go = (e: string) => cg.translate(e, scope).code;
const fails = (e: string, msg: string) => assert.throws(() => go(e), (err: Error) => err.message.includes(msg));

test('@derived сохраняет диапазон и единицы в цепочке вычислений', () => {
  const fields = { ...ir.aggregates.A.fields, reading: { type: 'int', unit: 'Wh', big: true } };
  const derived = {
    delta: 'self.reading - 1', twice: '2 * self.delta', half: 'self.twice / 2',
    remainder: 'self.reading % 10', fallback: 'self.n > 0 ? 0 : self.delta',
    count: 'self.reading > 0 ? 1 : self.n', plain: 'self.n + 1',
  };
  const gen = createCelGo({ ...ir, aggregates: { A: { fields, derived } } }, pascal);
  for (const key of ['twice', 'fallback', 'delta'])
    assert.deepEqual(gen.derivedType('A', key), { k: 'int', unit: 'Wh', big: true }, key);
  for (const key of ['half', 'remainder'])
    assert.deepEqual(gen.derivedType('A', key), { k: 'int', big: true }, key);
  for (const key of ['count', 'plain'])
    assert.deepEqual(gen.derivedType('A', key), { k: 'int' }, key);
  assert.deepEqual(gen.translate('self.twice', scope).type, gen.derivedType('A', 'twice'));
});

test('ветка отказа снимает отрицание только в корне CEL', () => {
  assert.equal(cg.translate('!has(self.due)', scope).inverted, 'x.Due != nil');
  assert.equal(cg.translate('!(self.n > 0)', scope).inverted, 'x.N > 0');
  assert.equal(cg.translate('!has(self.due) || self.n > 0', scope).inverted, undefined);
});

test('без has() сравнивать необязательное нельзя', () => {
  fails('input.day > self.due', 'сначала has()');
  fails('has(self.last) && input.day > self.due', 'сначала has()');   // has() другого поля не помогает
  fails('has(self.due) || input.day > self.due', 'сначала has()');    // в || справа поля как раз может не быть
});

test('has(a) && выражение с a', () => {
  assert.equal(go('has(self.due) && input.day > self.due'), '(x.Due != nil) && (in.Day > (*x.Due))');
  assert.equal(go('has(self.due) && has(self.last) && self.last > self.due'), '((x.Due != nil) && (x.Last != nil)) && ((*x.Last) > (*x.Due))');
});

test('!has(a) || выражение с a; отрицание конъюнкции', () => {
  assert.equal(go('!has(self.last) || input.day > self.last'), '(x.Last == nil) || (in.Day > (*x.Last))');
  assert.equal(go('!(has(self.last) && self.last >= input.day)'), '!((x.Last != nil) && ((*x.Last) >= in.Day))');
});

test('has(a) ? выражение с a : без него', () => {
  assert.equal(go('has(self.due) ? self.due > input.day : false'), 'func() bool { if x.Due != nil { return (*x.Due) > in.Day }; return false }()');
  fails('has(self.due) ? true : self.due > input.day', 'сначала has()');
});

test('сужение не выходит за выражение', () => {
  fails('(has(self.due) && true) || input.day > self.due', 'сначала has()');
});

test('actor и списки: in, + [x], filter', () => {
  const ir2 = {
    aggregates: { H: { fields: { ids: { type: 'list', of: { type: 'string' } }, author: { type: 'string' } }, derived: {} } },
    types: { Actor: { id: { type: 'string' } }, In: { p: { type: 'string' } } },
    enums: {},
  };
  const c2 = createCelGo(ir2, pascal);
  const sc: Scope = { self: { go: 'x', type: { k: 'model', name: 'H' } }, input: { go: 'in', type: { k: 'model', name: 'In' } },
    actor: { go: 'actor', type: { k: 'model', name: 'Actor' } } };
  const g = (e: string) => c2.translate(e, sc).code;
  assert.equal(g('actor.id in self.ids'), 'slices.Contains(x.Ids, actor.ID)');
  assert.equal(g('actor.id == self.author'), 'actor.ID == x.Author');
  assert.equal(g('self.ids + [actor.id]'), 'specrt.Concat(x.Ids, []string{actor.ID})');
  assert.equal(g('self.ids.filter(p, p != input.p)'), 'specrt.Filter(x.Ids, func(p string) bool { return p != in.P })');
  assert.throws(() => g('self.ids + []'), (e: Error) => e.message.includes('пустой список'));
});

test('строка в списке enum — значение enum; enum ролей в Go — Role', () => {
  const ir2 = { aggregates: {}, enums: { Actor: ['Parent', 'Student'] }, roleEnum: 'Actor',
    types: { In: { roles: { type: 'list', of: { type: 'enum', enum: 'Actor', values: ['Parent', 'Student'] } } } } };
  const cg2 = createCelGo(ir2, pascal);
  const sc: Scope = { input: { go: 'in', type: { k: 'model', name: 'In' } } };
  assert.equal(cg2.translate("'Student' in input.roles", sc).code, 'slices.Contains(in.Roles, RoleStudent)');
  assert.throws(() => cg2.translate("'Teacher' in input.roles", sc), (e: Error) => e.message.includes('не значение Actor'));
});

test('строки: методы, size — в символах, matches — только RE2-совместимый литерал', () => {
  const ir3 = { aggregates: {}, enums: {}, types: { In: { login: { type: 'string' }, note: { type: 'string', optional: true } } } };
  const cg3 = createCelGo(ir3, pascal);
  const sc: Scope = { input: { go: 'in', type: { k: 'model', name: 'In' } } };
  const t = (e: string) => cg3.translate(e, sc).code;
  assert.equal(t("input.login.trim().lowerAscii()"), 'specrt.LowerASCII(strings.TrimSpace(in.Login))');
  assert.equal(t("input.login.matches('^[a-z]{3}$')"), 'specrt.Matches(in.Login, "^[a-z]{3}$")');
  assert.equal(t("input.login.startsWith('a') && input.login.contains(input.login)"), '(strings.HasPrefix(in.Login, "a")) && (strings.Contains(in.Login, in.Login))'.replace(/\((strings[^()]*\([^()]*\))\)/g, '$1'));
  assert.equal(t("size(input.login)"), 'int64(utf8.RuneCountInString(in.Login))');
  const bad = (e: string, msg: string) => assert.throws(() => t(e), (x: Error) => x.message.includes(msg), e);
  bad("input.login.matches(input.login)", 'только литералом');
  bad("input.login.matches('(?=a)b')", 'просмотр вперёд');
  bad("input.login.matches('(?i)ab')", 'флаги');
  bad("input.login.matches('a\\\\sb')", '\\s в Go и JS');
  bad("input.login.matches('[a-')", 'не регулярное выражение');
  bad("input.note.trim()", 'сначала has()');
  assert.equal(t("has(input.note) && input.note.trim() != ''"), '(in.Note != nil) && (strings.TrimSpace((*in.Note)) != "")');
});

test('список enum по типу поля, в том числе в ветках ?:', () => {
  const ir4 = { aggregates: {}, enums: { Actor: ['Admin', 'Parent'] }, roleEnum: 'Actor',
    types: { In: { also: { type: 'boolean' } } } };
  const cg4 = createCelGo(ir4, pascal);
  const sc: Scope = { input: { go: 'in', type: { k: 'model', name: 'In' } } };
  const roles = { k: 'list', of: { k: 'enum', name: 'Actor' } } as const;
  assert.equal(cg4.translate("['Admin', 'Parent']", sc, roles).code, '[]Role{RoleAdmin, RoleParent}');
  assert.equal(cg4.translate("input.also ? ['Admin', 'Parent'] : ['Admin']", sc, roles).code,
    'func() []Role { if in.Also { return []Role{RoleAdmin, RoleParent} }; return []Role{RoleAdmin} }()');
  assert.equal(cg4.translate("input.also ? ['Admin'] : []", sc, roles).code, 'func() []Role { if in.Also { return []Role{RoleAdmin} }; return []Role{} }()');
  assert.throws(() => cg4.translate("['Admin', 'Teacher']", sc, roles), (e: Error) => e.message.includes('не значение Actor'));
});

test('проекции: литерал структуры по типу, map в список структур, индекс, addDays, унарный минус', () => {
  const ir5 = { aggregates: {}, enums: {},
    types: { St: { n: { type: 'int' }, text: { type: 'string' }, note: { type: 'string', optional: true } },
      Src: { stages: { type: 'list', of: { type: 'model', model: 'St' } }, day: { type: 'plainDate' }, title: { type: 'string' } } } };
  const cg5 = createCelGo(ir5, pascal);
  const sc: Scope = { self: { go: 'x', type: { k: 'model', name: 'Src' } } };
  const sts = { k: 'list', of: { k: 'model', name: 'St' } } as const;
  assert.equal(cg5.translate("self.stages.map(s, {'n': s.n + 1, 'text': s.text})", sc, sts).code,
    'specrt.Map(x.Stages, func(s St) St { return St{N: s.N + 1, Text: s.Text} })');
  assert.equal(cg5.translate("{'n': 1, 'text': 'a', 'note': 'b'}", sc, { k: 'model', name: 'St' }).code, 'St{N: 1, Text: "a", Note: specrt.Ptr[string]("b")}');
  assert.throws(() => cg5.translate("{'n': 1}", sc, { k: 'model', name: 'St' }), (e: Error) => e.message.includes('нет поля «text»'));
  assert.throws(() => cg5.translate("{'n': 'x', 'text': 'a'}", sc, { k: 'model', name: 'St' }), (e: Error) => e.message.includes('St.n'));
  assert.equal(cg5.translate("size(self.stages) > 0 ? self.stages[0].text : ''", sc).code,
    'func() string { if int64(len(x.Stages)) > 0 { return specrt.At(x.Stages, 0).Text }; return "" }()');
  assert.equal(cg5.translate("addDays(self.day, -13)", sc).code, 'specrt.AddDays(x.Day, -13)');
  assert.throws(() => cg5.translate("addDays(self.title, 1)", sc), (e: Error) => e.message.includes('первый аргумент — дата'));
});

test('склейка строк; литерал структуры в списке через + (set)', () => {
  const ir6 = { aggregates: {}, enums: {},
    types: { St: { n: { type: 'int' }, text: { type: 'string' } },
      Src: { stages: { type: 'list', of: { type: 'model', model: 'St' } }, title: { type: 'string' }, day: { type: 'plainDate' } } } };
  const cg6 = createCelGo(ir6, pascal);
  const sc: Scope = { self: { go: 'x', type: { k: 'model', name: 'Src' } } };
  const sts = { k: 'list', of: { k: 'model', name: 'St' } } as const;
  const r = cg6.translate("'«' + self.title + '» до ' + self.day", sc);
  assert.equal(r.code, '"«" + x.Title + "» до " + x.Day');
  assert.equal(r.type.k, 'string');
  assert.equal(cg6.translate("self.stages + [{'n': 1, 'text': self.title}]", sc, sts).code,
    'specrt.Concat(x.Stages, []St{St{N: 1, Text: x.Title}})');
  assert.throws(() => cg6.translate("self.stages + [{'n': 1}]", sc, sts), (e: Error) => e.message.includes('нет поля «text»'));
  assert.throws(() => cg6.translate("self.title + 1", sc), (e: Error) => e.message.includes('ожидались int'));
});

test('необязательный @ref-параметр: связь — только под has(input.<параметр>)', () => {
  const ir7 = { aggregates: { T: { fields: { title: { type: 'string' } } } }, enums: {},
    types: { CInput: { previousId: { type: 'ref:T', optional: true } } } };
  const cg7 = createCelGo(ir7, pascal);
  const sc: Scope = { input: { go: 'in', type: { k: 'model', name: 'CInput' } },
    ...relScope({}, '', { relations: { previous: { aggregate: 'T', param: 'previousId', optional: true } } }) };
  assert.equal(cg7.translate("!has(input.previousId) || previous.title != ''", sc).code, '(in.PreviousID == nil) || (previous.Title != "")');
  assert.equal(cg7.translate("has(input.previousId) ? previous.title : ''", sc).code,
    'func() string { if in.PreviousID != nil { return previous.Title }; return "" }()');
  assert.throws(() => cg7.translate("previous.title != ''", sc), (e: Error) => e.message.includes('только под has(input.previousId)'));
});

test('необязательный @ref-поле: связь — только под has(self.<поле>)', () => {
  const ir8 = { aggregates: { H: { fields: { materialId: { type: 'ref:M', optional: true } } }, M: { fields: { text: { type: 'string' } } } }, enums: {}, types: {} };
  const cg8 = createCelGo(ir8, pascal);
  const agg = { relations: { mat: { aggregate: 'M', field: 'materialId', optional: true } } };
  const sc: Scope = { self: { go: 'x', type: { k: 'model', name: 'H' } }, ...relScope(agg, 'H') };
  assert.equal(cg8.translate("has(self.materialId) ? mat.text : ''", sc).code,
    'func() string { if x.MaterialID != nil { return mat.Text }; return "" }()');
  assert.throws(() => cg8.translate("mat.text", sc), (e: Error) => e.message.includes('только под has(self.materialId)'));
});

test('null — «нет значения» только для необязательного', () => {
  const ir9 = { aggregates: { H: { fields: { a: { type: 'string', optional: true }, b: { type: 'string' } } } }, enums: {}, types: {} };
  const cg9 = createCelGo(ir9, pascal);
  const sc: Scope = { self: { go: 'x', type: { k: 'model', name: 'H' } } };
  const t = cg9.translate('null', sc, cg9.fromField(ir9.aggregates.H.fields.a));
  assert.equal(t.code, 'nil');
  assert.throws(() => cg9.translate('null', sc, cg9.fromField(ir9.aggregates.H.fields.b)), (e: Error) => e.message.includes('только для необязательного'));
  assert.throws(() => cg9.translate("self.a == null", sc), (e: Error) => e.message.includes('!has'));
});

test('guaranteedHas: has() конъюнктом верхнего уровня', () => {
  assert.deepEqual([...guaranteedHas('self.published && has(self.schoolTaskId)')], ['self.schoolTaskId']);
  assert.deepEqual([...guaranteedHas('self.published || has(self.schoolTaskId)')], []);
  assert.deepEqual([...guaranteedHas('has(input.prevId)')], ['input.prevId']);
});

test('уведомление (@notify): event.<поле>, связи события, необязательная — под has()', () => {
  const ir2 = { ...ir, aggregates: { A: { ...ir.aggregates.A, commands: {} } }, events: { Paid: { invoiceId: { type: 'string' }, noteId: { type: 'string', optional: true }, amount: { type: 'int' } } },
    eventRelations: { Paid: { inv: { aggregate: Object.keys(ir.aggregates)[0], field: 'invoiceId' }, note: { aggregate: Object.keys(ir.aggregates)[0], field: 'noteId', optional: true } } },
    notify: [{ event: 'Paid', to: 'event.invoiceId', text: "'x' + inv.id" }], unnotify: [{ event: 'Other', key: "'k'" }] };
  const g = createCelGo(withInputs(ir2), pascal), sc = eventScope(ir2, 'Paid');
  assert.equal(g.translate("'Оплата: ' + event.invoiceId", sc).code, '"Оплата: " + ev.InvoiceID');
  assert.equal(g.translate('inv.n', sc).code, 'inv.N');
  assert.equal(g.translate('event.amount > 0', sc).code, 'ev.Amount > 0');
  assert.throws(() => g.translate('note.n', sc), /только под has\(event.noteId\)/);
  assert.equal(g.translate("has(event.noteId) ? note.n : 0", sc).type.k, 'int');
  assert.deepEqual(notifyRules(ir2, 'Paid').rels, ['inv']);
  assert.equal(notifyRules(ir2, 'Paid').notes.length, 1);
  assert.equal(notifyRules(ir2, 'Other').withdraws.length, 1);
});

test('string(): число и bool строкой', () => {
  const s: Scope = { self: { go: 'x', type: { k: 'model', name: 'A' } } };
  assert.equal(cg.translate("'(' + string(self.n) + '★)'", s).code, '"(" + strconv.FormatInt(x.N, 10) + "★)"');
  assert.equal(cg.translate('string(self.n > 0)', s).code, 'strconv.FormatBool(x.N > 0)');
  assert.throws(() => cg.translate('string(self.due)', s), /string\(\) от optional/);
});

test('has() в цепочке || и &&: следующие операнды видят сужение предыдущих', () => {
  const ir3 = { aggregates: { A: { fields: { n: { type: 'int' } }, derived: {}, commands: {} }, P: { fields: { x: { type: 'int', optional: true } }, derived: {}, commands: {} } },
    types: { In: { p: { type: 'string', optional: true } } }, enums: {} };
  const g = createCelGo(ir3, pascal);
  const sc: Scope = { self: { go: 'x', type: { k: 'model', name: 'A' } }, input: { go: 'in', type: { k: 'model', name: 'In' } },
    ...relScope({}, '', { relations: { prev: { aggregate: 'P', param: 'p', optional: true } } }) };
  assert.equal(g.translate('!has(input.p) || !has(prev.x) || prev.x > self.n', sc).type.k, 'bool');
  assert.equal(g.translate('has(input.p) && has(prev.x) && prev.x > self.n', sc).type.k, 'bool');
  assert.throws(() => g.translate('!has(prev.x) || !has(input.p)', sc), /только под has\(input.p\)/);
});

test('пустой список в ветке ?: — тип по другой ветке', () => {
  const ir4 = { aggregates: { A: { fields: { e: { type: 'string', optional: true } }, derived: {}, commands: {} } }, types: {}, enums: {} };
  const g = createCelGo(ir4, pascal);
  const sc: Scope = { self: { go: 'x', type: { k: 'model', name: 'A' } } };
  const t = g.translate('has(self.e) ? [self.e] : []', sc);
  assert.equal(g.goOf(t.type), '[]string');
  assert.match(t.code, /return \[\]string\{\*?\(?\*x\.E\)?\}|return \[\]string\{\(\*x\.E\)\}/);
  assert.equal(g.goOf(g.translate('self.e', sc, undefined, 'has(self.e)').type), 'string');
});

test('?: с null и литералом значения перечисления — необязательное поле-перечисление', () => {
  const ir5 = { aggregates: { A: { fields: { doc: { type: 'enum', enum: 'Doc', values: ['Request', 'Reply'], optional: true } }, derived: {}, commands: {} } },
    types: { In: { kind: { type: 'string' } } }, enums: { Doc: ['Request', 'Reply'] } };
  const g = createCelGo(ir5, pascal);
  const sc: Scope = { self: { go: 'x', type: { k: 'model', name: 'A' } }, input: { go: 'in', type: { k: 'model', name: 'In' } } };
  const want = g.fromField(ir5.aggregates.A.fields.doc);
  const t = g.translate("input.kind == 'Odu' ? 'Request' : null", sc, want);
  assert.equal(g.goOf(t.type), '*Doc');
  assert.match(t.code, /specrt\.Ptr\[Doc\]\(DocRequest\)/);
  assert.throws(() => g.translate("input.kind == 'Odu' ? 'Nope' : null", sc, want), /не значение Doc/);
});

test('связь как поле значения: элемент @hasMany и связанный агрегат; в @derived — ошибка', () => {
  const ir6 = { aggregates: {
    Case: { fields: { id: { type: 'string' } }, derived: {}, commands: {}, hasMany: { tasks: { aggregate: 'Task', field: 'caseId' } } },
    Task: { fields: { id: { type: 'string' }, caseId: { type: 'ref:Case' }, unitId: { type: 'ref:Unit', optional: true } }, derived: {}, commands: {},
      relations: { kase: { aggregate: 'Case', field: 'caseId' }, unit: { aggregate: 'Unit', field: 'unitId', optional: true } } },
    Unit: { fields: { id: { type: 'string' }, headIds: { type: 'list', of: { type: 'string' } } }, derived: {}, commands: {} },
  }, types: { Actor: { id: { type: 'string' } } }, enums: {} };
  const g = createCelGo(ir6, pascal);
  const sc: Scope = { self: { go: 'x', type: { k: 'model', name: 'Case' } }, actor: { go: 'actor', type: { k: 'model', name: 'Actor' } },
    tasks: { go: 'tasks', type: { k: 'list', of: { k: 'model', name: 'Task' } } } };
  const t = g.translate('tasks.exists(t, has(t.unitId) && actor.id in t.unit.headIds)', sc);
  assert.match(t.code, /loadTaskUnit\(\*t\.UnitID\)\.HeadIds/);
  assert.equal(g.translate('size(self.tasks)', sc).code, 'int64(len(loadCaseTasks(x.ID)))');
  assert.deepEqual(g.takeNeeds(), ['Case.tasks', 'Task.unit']);
  assert.deepEqual(g.takeNeeds(), []);
  assert.throws(() => g.translate('tasks.exists(t, actor.id in t.unit.headIds)', sc), /только под has\(….unitId\)/);
  assert.throws(() => g.translate('size(self.tasks)', { self: sc.self }), /в @derived и @invariant связи недоступны/);
});

test('внешнее правило: аргументы в скобках и списки — текстом вызова (L-55)', () => {
  const ir = { rules: { f: { params: { c: {}, xs: {} } } } };
  assert.deepEqual(ruleCall(ir, "f(self, (has(self.a) ? ['a'] : []) + ['b'])")?.args, ['self', "(has(self.a) ? ['a'] : []) + ['b']"]);
  assert.deepEqual(ruleCall(ir, "!f(self, [] + (has(self.a) ? ['a'] : []))")?.args, ['self', "[] + (has(self.a) ? ['a'] : [])"]);
  assert.deepEqual(ruleCall(ir, "f(self, ['a, b)'])")?.args, ['self', "['a, b)']"]);   // запятая и скобка в строке
});

test('== необязательного поля с литералом — сначала has() (L-58)', () => {
  const ir: any = { aggregates: { M: { fields: { id: { type: 'string' }, mediaType: { type: 'string', optional: true } }, stateField: 'status' } }, enums: {}, types: {} };
  const cg = createCelGo(ir, pascal);
  const sc: Scope = { self: { go: 'x', type: { k: 'model', name: 'M' } } };
  assert.throws(() => cg.translate("self.mediaType == 'application/pdf'", sc), /сначала has\(\)/);
  assert.match(cg.translate("has(self.mediaType) && self.mediaType == 'application/pdf'", sc).code, /\(\*x\.MediaType\) == "application\/pdf"/);
});

test('replace: выражение — RE2-совместимый литерал, замена — строка', () => {
  const ir5 = { aggregates: {}, enums: {}, types: { In: { name: { type: 'string' }, note: { type: 'string', optional: true }, n: { type: 'int' } } } };
  const cg5 = createCelGo(ir5, pascal);
  const sc: Scope = { input: { go: 'in', type: { k: 'model', name: 'In' } } };
  const t = (e: string) => cg5.translate(e, sc).code;
  assert.equal(t(`input.name.replace('^(ООО|АО)[ ]*', '').replace('[«»"]', '').trim()`),
    'strings.TrimSpace(specrt.Replace(specrt.Replace(in.Name, "^(ООО|АО)[ ]*", ""), "[«»\\"]", ""))');
  assert.equal(t(`input.name.replace('-', input.name)`), 'specrt.Replace(in.Name, "-", in.Name)');
  const bad = (e: string, msg: string) => assert.throws(() => t(e), (x: Error) => x.message.includes(msg), e);
  bad(`input.name.replace(input.name, '')`, 'только литералом');
  bad(`input.name.replace('a\\\\s', '')`, '\\s в Go и JS');
  bad(`input.name.replace('(?=a)', '')`, 'просмотр вперёд');
  bad(`input.name.replace('a')`, 'два аргумента');
  bad(`input.name.replace('a', input.n)`, 'замена — строка');
  bad(`input.name.replace('a', input.note)`, 'сначала has()');
});

test('рабочие часы: моменты, только с календарём', () => {
  const ir6 = { workCalendar: 'WorkCalendar', aggregates: { A: { fields: { at: { type: 'utcDateTime' }, day: { type: 'plainDate' } }, derived: {} } }, enums: {}, types: { In: { h: { type: 'int' } } } };
  const cg6 = createCelGo(ir6, pascal);
  const base: Scope = { self: { go: 'x', type: { k: 'model', name: 'A' } }, input: { go: 'in', type: { k: 'model', name: 'In' } }, now: { go: 'now', type: { k: 'string', ts: true } as any } };
  const sc: Scope = { ...base, $workCalendar: { go: 'wcal', type: { k: 'bool' } } };
  const t = (e: string, s = sc) => cg6.translate(e, s).code;
  assert.equal(t('addWorkHours(now, 36)'), 'wcal.AddWorkHours(now, 36, TimeZone)');
  assert.equal(t('workHoursBetween(self.at, now) >= 24'), 'wcal.WorkHoursBetween(x.At, now, TimeZone) >= 24');
  assert.equal(t('addWorkHours(self.at, input.h) < now'), 'wcal.AddWorkHours(x.At, in.H, TimeZone) < now');
  const bad = (e: string, msg: string, s = sc) => assert.throws(() => t(e, s), (x: Error) => x.message.includes(msg), e);
  bad('addWorkHours(self.day, 1)', 'момент');
  bad('workHoursBetween(self.at, self.day)', 'второй аргумент — момент');
  bad('addWorkHours(now, self.at)', 'целое число рабочих часов');
  bad('addWorkHours(now, 1)', 'только в командах и представлениях', base);
});

test('@let и @rule в Go: совпавшее подвыражение — вызовом по имени, длинное — через короткое; ненужное, другое состояние и одиночное простое — без имени', () => {
  const m = { ...ir, aggregates: { A: { fields: { a: { type: 'int' }, b: { type: 'int' }, note: { type: 'string', optional: true }, items: { type: 'list', of: { type: 'int' } } } } } };
  const g = createCelGo(m, pascal), sc = (go = 'x'): Scope => ({ self: { go, type: { k: 'model', name: 'A' } } });
  const defs = (always: boolean) => [['Big', 'self.a > self.b ? self.a / 2 : 0'], ['Half', 'self.a / 2'], ['Field', 'self.a'], ['Idle', 'self.b / 3'], ['Noted', 'has(self.note)'], ['Input', 'input.n > 1']]
    .filter(([n]) => !always || n !== 'Input').map(([n, expr]) => ({ go: `n${n}`, expr, scope: sc(), note: n, always }));
  const go = (always: boolean, ...exprs: string[]) => {
    g.namesFor(defs(always)); g.letsOn(true);
    return g.takeNames(exprs.map(e => g.translate(e, sc()).code).join('\n'), '').split('\n').filter(l => !l.startsWith('//'));
  };
  g.namesFor(defs(true));
  assert.equal(g.translate('1 + self.a / 2', sc()).code, '1 + (x.A / 2)');   // имена выключены
  assert.deepEqual(go(true, '1 + (self.a > self.b ? self.a / 2 : 0)', 'self.a'),
    ['nHalf := func() int64 { return x.A / 2 }', 'nBig := func() int64 { if x.A > x.B { return nHalf() }; return 0 }', '1 + nBig()', 'x.A']);
  // правило: одиночное простое остаётся выражением — со скобками операнда; с функцией внутри или повторное — по имени
  assert.deepEqual(go(false, '3 - self.a / 2'), ['3 - (x.A / 2)']);
  assert.deepEqual(go(false, '3 - self.a / 2', 'self.a / 2'), ['nHalf := func() int64 { return x.A / 2 }', '3 - nHalf()', 'nHalf()']);
  assert.deepEqual(go(false, '1 + (self.a > self.b ? self.a / 2 : 0)'), ['nBig := func() int64 { if x.A > x.B { return x.A / 2 }; return 0 }', '1 + nBig()']);
  assert.deepEqual(go(false, '!(has(self.note)) && self.a > 1', 'has(self.note)'), ['nNoted := func() bool { return x.Note != nil }', '!nNoted() && (x.A > 1)', 'nNoted()']);
  g.namesFor(defs(false)); g.letsOn(true);
  const no = g.translate('has(self.note)', sc()).inverted!;
  assert.equal(g.takeNames(no, ''), '!(x.Note != nil)');
  // сумма условных: функция — вся сумма, а не первое условие
  const sum = '(self.a > 1 ? 1 : 0) + (self.b > 1 ? 1 : 0)', one = (x: string) => `func() int64 { if x.${x} > 1 { return 1 }; return 0 }()`;
  g.namesFor([{ go: 'nSum', expr: sum, scope: sc(), note: 'sum' }]); g.letsOn(true);
  assert.equal(g.takeNames(g.translate(sum, sc()).code, ''), `// sum\nnSum := func() int64 { return ${one('A')} + ${one('B')} }\nnSum()`);
  // место из двух частей: объявление — перед первой, где функция нужна (и через другую функцию)
  g.namesFor(defs(true)); g.letsOn(true);
  const parts = ['self.b / 3', 'self.a > self.b ? self.a / 2 : 0'].map(e => g.translate(e, sc()).code + '\n');
  assert.deepEqual(g.takeNames(parts, '').split('\n').filter(l => l && !l.startsWith('//')).map(l => l.split(' :=')[0]), ['nIdle', 'nIdle()', 'nHalf', 'nBig', 'nBig()']);
  // другая запись и занятое имя
  g.namesFor(defs(true)); g.letsOn(true);
  assert.equal(g.translate('self.a / 2', sc('prev')).code, 'prev.A / 2');
  assert.match(g.takeNames(`nHalf(${g.translate('self.a / 2', sc()).code})`, ''), /nHalf_ := .*\nnHalf\(nHalf_\(\)\)$/s);
  // переменная лямбды с именем связи — не эта связь
  const rel = { ...sc(), i: { go: 'i', type: { k: 'int' }, kind: 'relation' } } as Scope;
  g.namesFor([{ go: 'nI', expr: 'i > 2', scope: rel, note: 'i', always: true }]); g.letsOn(true);
  assert.equal(g.takeNames(g.translate('self.items.exists(i, i > 2) && i > 2', rel).code, '').split('\n').at(-1), 'specrt.Exists(x.Items, func(i int64) bool { return i > 2 }) && nI()');
});

test('цепочка условий в Go — условия подряд в одной функции; другой тип ветки — отдельной', () => {
  const m = { ...ir, aggregates: { A: { fields: { a: { type: 'int' }, note: { type: 'string', optional: true } } } } };
  const g = createCelGo(m, pascal), scope: Scope = { self: { go: 'x', type: { k: 'model', name: 'A' } } };
  assert.equal(g.translate('self.a > 3 ? 3 : self.a > 2 ? 2 : self.a > 1 ? 1 : 0', scope).code,
    'func() int64 { if x.A > 3 { return 3 }; if x.A > 2 { return 2 }; if x.A > 1 { return 1 }; return 0 }()');
  assert.equal(g.translate('self.a > 3 ? (self.a > 4 ? 4 : 3) : (self.a > 2 ? 2 : 0) + 1', scope).code,
    'func() int64 { if x.A > 3 { if x.A > 4 { return 4 }; return 3 }; return func() int64 { if x.A > 2 { return 2 }; return 0 }() + 1 }()');
  assert.equal(g.translate("self.a > 3 ? null : self.a > 2 ? 'b' : 'c'", scope).code,
    'func() *string { if x.A > 3 { return nil }; return specrt.Ptr[string](func() string { if x.A > 2 { return "b" }; return "c" }()) }()');
});
