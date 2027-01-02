// IR + сценарии -> Go.
//   go/domain/                Service, хранилище в памяти, псевдонимы (domain.KnoCase, domain.Err…)
//   go/domain/core/           типы, ошибки, порты, проверки, Base — общая часть Service
//   go/domain/<агрегат>/      команды, представления, чтение агрегата; go/domain/dict/ — справочники
//   Владельцы, имена и вызовы — go-plan.ts; сборка файлов и фасада — go-domain.ts.
//   go/tests/zz_*_test.go     — тесты из сценариев
// Запуск: node src/emit-go.ts   (после npm run ir)

import { siteAddresses } from './addresses.ts';
import { MOD, ir, DRY, HEADER, RT, ALLOWED, READ_TX, ROUTES, NOTIFY, JOURNAL, POLICY, WITHIN, NUMBERS, USES_NOW, USES_TIME, NOW_SCOPE, RET, LOAD, guarded, arithmeticFails, failingParts, setLazy, loadersGo, peekAll, plural, q, bq, enumConst, emptyRefsGo, cg, needsHook, boolExpr, negatedBoolExpr, scopeAt, EXPRS, goType, structFields, files, aggs, backFields, ruleNames, withRules, writtenIn, sharedRules, endSharedRules } from './go-ctx.ts';
import { dependencies, type Expressions } from './dependencies.ts';
import { fileAggregates, goFileIDs } from './files.ts';
import { RECORD_GENERATION, deletable, deleteCommands, erasable, goRefs, refPaths } from './deletes.ts';
import { branchesOf, createsOf, eachesOf, heldAggregates, intRange, idKinds, sharedRefusals, transitionSources, type Dict, type Branch } from './lib.ts';
import { goEnum, pascal, goName, calScope, relsOf, relOrMany, relScope, readScope, allOf, loaderName, chainHops, earlySteps, type Scope, type T, ruleCall } from './cel-go.ts';
import { eventSource, branchEmissions } from './events.ts';
import { consumers } from './events-contract.ts';
import { RUNTIME, goPath, projectOf, buildRel, loadProfile, extraReserved } from './rel.ts';
import { allowedGroups, allowedPlan, SYSTEM } from './http.ts';
import { writeTemplates } from './templates.ts';
import { sqlFilter } from './sql-filter.ts';
import { domainPlan } from './go-plan.ts';
import { checkedPlan, type Target } from './exec-plan.ts';
import { domainFiles, baseStruct } from './go-domain.ts';
import { emitViews } from './emit-go-views.ts';
import { checkInputIntegers, emitIntegerChecks, integerCheck } from './go-integers.ts';
import { writeGo } from './go-write.ts';
import { writeFileSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { emitNotify } from './emit-go-notify.ts';
import { emitMemstore } from './emit-go-memstore.ts';
import { emitTests } from './emit-go-tests.ts';
import { GenRefusal, probing } from './gen-refusal.ts';

// ключи настраиваемых полей, занятые полями модели (Postgres: storage.tables.<А>.extra)
const PG_REL = loadProfile().storage?.kind === 'postgres' ? buildRel(ir, loadProfile()) : undefined;
const CONSUMED = new Set(consumers(ir, loadProfile()).map(c => `${c.aggregate}.${c.command}`));   // команды приёма сообщений (events.consume)
const ID_KINDS = idKinds(ir, loadProfile());   // числовые id сравниваются как числа (порядок представлений)
const EXTRA_RES = PG_REL ? extraReserved(PG_REL) : {};
// значения условий представления для SQL (Postgres): выражения без self — их считает Service, по порядку $1, $2, … (src/sql-filter.ts)
const viewSql = (A: string, vn: string) => {
  const v = ir.aggregates[A].views![vn];
  const t = PG_REL?.tables.find(x => x.role === 'root' && x.aggregate === A);
  return t ? sqlFilter(v.filter, A, ir, t, v, false, { rel: PG_REL!, pk: () => 'id', key: (_t, _c, e) => e }, failingParts(A, vn)) : undefined;
};
const viewSqlArgs = (A: string, vn: string) => viewSql(A, vn)?.args ?? [];

// параметр внешнего правила: агрегат — указателем (self и связанные в Go — указатели), остальное — по типу поля
export const ruleParamGo = (pd: any) => (pd.type === 'model' && ir.aggregates[pd.model] ? `*${goType(pd)}` : goType(pd));

const plan = domainPlan(ir);
const domain = domainFiles(plan, MOD);
const { define } = domain;
domain.add('domain/core/zz_integers.go', emitIntegerChecks());

// ---------- zz_types.go ----------
{
  let s = '';
  // все значения enum ролей, если он — тип поля или параметра; иначе — роли из @by
  const roleValues = ir.roleEnum ? ir.enums[ir.roleEnum] : undefined;
  const roles = roleValues ?? ir.roles ?? ir.actors;   // все значения enum ролей
  s += `// Role — роль участника (@by в модели${roleValues ? `; enum ${ir.roleEnum}` : ''}).\n` +
    `type ${define('type', 'Role')} string\n\n` +
    `const (\n` +
    `${roles.map((a: string) => `\t${define('const', `Role${a}`)} Role = ${q(a)}`).join('\n')}\n` +
    `)\n\n`;
  s += `// Actor — кто выполняет команду: роль и идентификатор (actor.id в CEL).\ntype ${define('type', 'Actor')} struct {\n\tRole Role\n\tID   string\n}\n\n`;
  s += `// Участники без идентификатора — когда правила модели не смотрят, кто именно выполняет.\nvar (\n${ir.actors.map((a: string) => `\t${define('var', `Actor${a}`)} = Actor{Role: Role${a}}`).join('\n')}\n)\n\n`;
  for (const [name, values] of Object.entries<string[]>(ir.enums).filter(([n]) => n !== ir.roleEnum))
    s += `type ${define('type', name)} string\n\nconst (\n${values.map(v => `\t${define('const', enumConst(name, v))} ${name} = ${q(v)}`).join('\n')}\n)\n\n`;
  const FILES = fileAggregates(ir), DELETABLE = deletable(ir), ERASABLE = erasable(ir);
  for (const [name, fields] of Object.entries<any>(ir.types))
    s += `type ${define('type', name)} struct {\n${structFields(fields)}\n}\n\n`;
  for (const [name, a] of aggs) {
    if (a.fields.version) throw new Error(`${name}.version: имя занято версией агрегата`);
    s += `// ${name} — агрегат. Version — номер изменения (хранилище проверяет его при записи; ETag в HTTP).\n` +
      `type ${define('type', name)} struct {\n` +
      `${structFields(a.fields)}\n` +
      `\tVersion int64 \`json:"version"\`\n` +
      (ERASABLE.has(name) ? `\t// RecordGeneration — номер создания: его выдаёт хранилище, правки не меняют. Запись стёрли и под её id создали другую — номер другой (${RT}.IfGeneration).\n\t${pascal(RECORD_GENERATION)} int64 \`json:"${RECORD_GENERATION}" specrt:"service"\`\n` : '') +
      `}\n\n`;
    if (FILES.includes(name)) s += `// FileIDs — номера файлов записи (File): по ним сервис выдаёт файл и убирает его из хранилища вслед за записью.\nfunc (x *${name}) FileIDs() []string {\n\tvar ids []string\n${goFileIDs(ir, a.fields, 'x')}\treturn ids\n}\n\n`;
    const gone = refPaths(ir, name, DELETABLE);
    if (gone.length) s += `// DeletableRefs — ссылки ${name} на записи, которые удаляются (@delete): ссылка на удалённую — NotFound, а запись, на которую ссылаются, не удалить.\n` +
      `func (x *${name}) DeletableRefs() []${RT}.Ref {\n\tvar out []${RT}.Ref\n${goRefs(gone, 'x', `${RT}.Ref`)}\treturn out\n}\n\n`;
    // журнал: ссылки агрегата (@ref, @refs) — по ним JournalOf находит действия над дочерними объектами (расход сделки)
    if (JOURNAL) {
      const rs = Object.values<any>(a.relations ?? {}).filter((r: any) => r.field && !r.enum && !ir.aggregates[r.aggregate]?.dictionary);
      s += `// JournalRefs — ссылки ${name} на другие агрегаты (поля @ref, @refs; справочники — нет): в записи журнала, для хронологии объекта.
` +
        `func (x *${name}) JournalRefs() []${RT}.Ref {
	var out []${RT}.Ref
` +
        rs.map((r: any) => {
          const F = `x.${pascal(r.field)}`, R = (v: string) => `${RT}.Ref{Aggregate: ${q(r.aggregate)}, ID: ${v}}`;
          return r.many ? `	for _, id := range ${F} {
		out = append(out, ${R('id')})
	}
`
            : r.optional ? `	if ${F} != nil {
		out = append(out, ${R('*' + F)})
	}
`
            : `	if ${F} != "" {
		out = append(out, ${R(F)})
	}
`;
        }).join('') + `	return out
}

`;
    }
  }
  domain.add('domain/core/zz_types.go', s);
}

// ---------- zz_events.go ----------
// Subscribers — обработчики событий внутри процесса: поле на каждое событие, данные уже разобраны в его тип.
{
  const evs = Object.keys(ir.events);
  let s = Object.entries<any>(ir.events)
    .map(([n, f]) => `// ${n} — данные события (поле Data у Event).\ntype ${define('type', n)} struct {\n${structFields(f, true)}\n}\n`).join('\n');
  if (evs.length) {
    s += `\n// Subscribers — обработчики событий внутри процесса (без брокера): поле на каждое событие модели.\n` +
      `// Publish — ${RT}.Publisher для Relay (outbox): доставка «хотя бы один раз», обработчик идемпотентен,\n` +
      `// ошибку возвращает, только если повтор может помочь (подробнее — ${RT}.Deliver).\n` +
      `type ${define('type', 'Subscribers')} struct {\n${evs.map(e => `\t${e} []func(context.Context, ${e}) error`).join('\n')}\n` +
      `\t// Bad — данные события не разобрать (повтор не поможет) или событие этой версии неизвестно (${RT}.ErrUnknownEvent): оно пропускается. По умолчанию — молча.\n\tBad func(e ${RT}.Envelope, err error)\n}\n\n`;
    s += `// Publish вызывает обработчики по порядку событий. События без обработчиков пропускаются.\n` +
      `func (s *Subscribers) Publish(ctx context.Context, events []${RT}.Envelope) error {\n\tfor _, e := range events {\n\t\tvar err error\n\t\tswitch e.Type {\n` +
      evs.map(e => `\t\tcase ${q(e)}:\n\t\t\terr = ${RT}.Deliver(ctx, e, s.${e}, s.Bad)\n`).join('') +
      `\t\tdefault:\n\t\t\tif s.Bad != nil {\n\t\t\t\ts.Bad(e, ${RT}.ErrUnknownEvent)\n\t\t\t}\n\t\t}\n\t\tif err != nil {\n\t\t\treturn err\n\t\t}\n\t}\n\treturn nil\n}\n`;
  }
  domain.add('domain/core/zz_events.go', s);
}

// Аргумент вызова (invokes, invokesEach): обязательное значение в необязательный параметр — указателем типа параметра,
// как при записи в необязательное поле.
function argGo(e: string, scope: Scope, param: any, when?: string): string {
  const want = cg.fromField(param);
  return cg.toWant(cg.translate(e, scope, want, when), want);
}

// Значение поля события: правило из events.ts. v — агрегат, о котором событие (x или созданный n).
// own — событие о самом агрегате: значение @eventField посчитано в ветке заранее (ev<Событие><Поле>, по состоянию до команды).
// Разделитель «_»: иначе Edited.byName и EditedBy.name дали бы одно имя evEditedByName.
// устойчивый адрес проверки: из Go — к правилу модели (addresses.ts)
const ADDRESS = siteAddresses(ir as any);
const evVar = (event: string, field: string) => `ev${event}_${field}`;
function eventValue(event: string, about: string, cmd: any, v: string, field: string, own: boolean): string {
  const src = eventSource(ir, about, cmd, field, own ? { event } : undefined)!;
  const want = ir.events[event][field], a = ir.aggregates[about];
  if (src.kind === 'expr') return evVar(event, field);
  // одно приведение к типу поля события для всех источников (R07): обязательное в необязательное — указатель,
  // необязательное в обязательное — значение (нет значения — нулевое, как Deref)
  const to = (code: string, type: T) => type.k === 'ptr' && !want.optional ? `${RT}.Deref(${code})` : cg.toWant({ code, type }, cg.fromField(want));
  if (src.kind === 'id') return to(`${v}.ID`, { k: 'string' } as T);
  if (src.kind === 'derived') return to(`${v}.${pascal(src.name)}()`, cg.derivedType(about, src.name));
  const from = src.kind === 'field' ? a.fields[src.name] : cmd.params[src.name];
  return to(`${src.kind === 'field' ? v : 'in'}.${pascal(src.name)}`, cg.fromField(from));
}
function appendEvent(indent: string, list: string, event: string, about: string, cmd: any, v: string, own = false) {
  const data = `${event}{` + Object.keys(ir.events[event])
    .map(f => `${pascal(f)}: ${eventValue(event, about, cmd, v, f, own)}`).join(', ') + '}';
  const check = integerCheck(event);
  const item = `${RT}.Event{Name: ${q(event)}, Aggregate: ${q(about)}, ID: ${v}.ID, Data: ${check ? 'payload' : data}}`;
  const append = `${indent}${list} = append(${list}, ${item})\n`;
  if (!check) return append;
  return `${indent}{\n${indent}\tpayload := ${data}\n${indent}\tif err := ${check}(payload); err != nil {\n${indent}\t\treturn nil, err\n${indent}\t}\n\t${append}${indent}}\n`;
}

const HELD = heldAggregates(ir);   // @hold

// ---------- zz_errors.go ----------
domain.add('domain/core/zz_errors.go', `var (\n` +
  ir.errors.map((e: string) => `\t${define('var', `Err${e}`)} = &${RT}.DomainError{Code: ${q(e)}}`).join('\n') + `\n)\n`);

// ---------- zz_ports.go ----------
{
  let s = '';
  for (const [name, a] of aggs) {
    s += `type ${define('type', `${name}Repo`)} interface {\n` +
      `\t// Get — для команды, которая агрегат меняет: строка блокируется до конца транзакции (Postgres: FOR UPDATE)\n` +
      `\tGet(ctx context.Context, id string) (*${name}, error)\n` +
      `\t// Peek — как Get, но без блокировки: чтение (API, представления, правила по связанным агрегатам)\n` +
      `\tPeek(ctx context.Context, id string) (*${name}, error)\n` +
      (HELD.has(name) ? `\t// Hold — для команды, которая по записи решает, но не меняет её (@hold): до конца транзакции её не изменит никто (Postgres: FOR SHARE).\n` +
        `\tHold(ctx context.Context, id string) (*${name}, error)\n` : '') +
      `\t// PeekMany — несколько по id без блокировки (связанные для представлений); каких нет — пропущены.\n` +
      `\tPeekMany(ctx context.Context, ids []string) ([]*${name}, error)\n` +
      `\tSave(ctx context.Context, x *${name}) error\n` +
      `\tCreate(ctx context.Context, x *${name}) error\n` +
      (deletable(ir).has(name) ? `\t// Delete — последняя запись и удаление (@delete): дальше её нет ни для чтения, ни для ссылок.\n\tDelete(ctx context.Context, x *${name}) error\n` : '') +
      (deleteCommands(ir).some(d => d.aggregate === name && d.inUse) ? `\t// InUse — ссылается ли на запись другая.\n\tInUse(ctx context.Context, id string) (bool, error)\n` : '');
    for (const f of backFields(name))
      s += `\t// By${pascal(f)} — агрегаты, у которых ${f} ${a.fields[f].type === 'list' ? 'содержит' : '='} id (@hasMany; только чтение).\n` +
        `\tBy${pascal(f)}(ctx context.Context, id string) ([]${name}, error)\n` +
        `\t// By${pascal(f)}Many — то же для нескольких id одним запросом (представления: обратная связь у всех кандидатов).\n` +
        `\tBy${pascal(f)}Many(ctx context.Context, ids []string) ([]${name}, error)\n`;
    for (const vn of Object.keys(a.views ?? {}))
      s += `\t// ${vn} — кандидаты для представления ${vn}: все, что подходят под @filter (можно больше); точный фильтр и порядок — в Service.\n` +
        `\t// Второй результат — могут быть ещё (прочитано q.Limit): Service читает дальше с последней прочитанной.\n` +
        `\t${vn}(ctx context.Context, q ${vn}Query) ([]*${name}, bool, error)\n` +
        (a.views[vn].summary ? `\t// ${vn}Summary — строки сводки, если её целиком считает хранилище (второй результат — true); иначе считает Service.\n\t${vn}Summary(ctx context.Context, q ${vn}Query) ([]${a.views[vn].summary.model}, bool, error)\n` : '') +
        (a.views[vn].count ? `\t// ${vn}Count — сколько подходит, если условие целиком считает хранилище (второй результат — true); иначе считает Service.\n\t${vn}Count(ctx context.Context, q ${vn}Query) (int, bool, error)\n` : '');
    s += `}\n\n`;
  }
  s += `// Outbox — события пишутся в той же транзакции, что и изменения; доставкой занимается отдельный процесс.\n` +
    `type ${define('type', 'Outbox')} interface {\n` +
    `\tAdd(ctx context.Context, events []${RT}.Event) error\n` +
    `}\n\n`;
  if (NOTIFY) s += `// Notifications — уведомления участникам (@notify): пишутся в той же транзакции, что и изменения.\ntype ${define('type', 'Notifications')} interface {\n` +
    `\tAdd(ctx context.Context, notes []${RT}.Notification) error\n` +
    `\t// Withdraw помечает снятыми неснятые уведомления с этими ключами (@unnotify) и двигает их курсор.\n\tWithdraw(ctx context.Context, keys []string) error\n` +
    `\t// After — уведомления получателя с курсором больше after, по возрастанию курсора, не больше limit.\n` +
      `\tAfter(ctx context.Context, to string, after int64, limit int) ([]${RT}.Notification, error)\n` +
      `\t// Before — от новых к старым: уведомления получателя с курсором меньше before (0 — с самых новых), не больше limit.\n` +
      `\tBefore(ctx context.Context, to string, before int64, limit int) ([]${RT}.Notification, error)\n` +
      `}\n\n`;
  if (JOURNAL) s += `// Journal — журнал действий (profile: journal): запись — в транзакции команды; записи не меняются и не удаляются.\ntype ${define('type', 'Journal')} interface {\n` +
    `\tAdd(ctx context.Context, e ${RT}.JournalEntry) error\n` +
      `\t// After — записи с номером больше after, по порядку, не больше limit.\n` +
      `\tAfter(ctx context.Context, after int64, limit int) ([]${RT}.JournalEntry, error)\n` +
      `\t// Of — записи об объектах: команда над одним из них (агрегат и id) или создала его; номер больше after, по порядку, не больше limit.\n` +
      `\tOf(ctx context.Context, refs []${RT}.Ref, after int64, limit int) ([]${RT}.JournalEntry, error)\n` +
      `\t// Before — от новых к старым: записи с номером меньше before (0 — с самой новой), не больше limit.\n` +
      `\tBefore(ctx context.Context, before int64, limit int) ([]${RT}.JournalEntry, error)\n` +
      `\t// Done — успешная команда, выполненная по этому ключу запроса (specrt.WithRequestKey, WithFormerKey, WithUnsureKey); нет или ключ пуст — nil.\n` +
      `\tDone(ctx context.Context, requestKey string) (*${RT}.JournalEntry, error)\n` +
      (CONSUMED.size ? `\t// Found — записи с итогом ${RT}.JournalOK и ${RT}.JournalRepeat под ключами, по порядку: повтор сообщения (${RT}.Repeat).\n` +
      `\tFound(ctx context.Context, keys []string) ([]${RT}.JournalEntry, error)\n` : '') +
      `}\n\n`;
  if (NUMBERS.length) s += `// Numbers — номера из последовательностей (@number): очередной номер поля — в транзакции команды.\ntype ${define('type', 'Numbers')} interface {\n` +
    `\t// Next — номер по шаблону для поля key ("Агрегат.поле").\n\tNext(ctx context.Context, key, template string) (string, error)\n}\n\n`;
  s += `// Store — доступ к агрегатам внутри одной транзакции.\n` +
    `type ${define('type', 'Store')} interface {\n` +
    `${aggs.map(([n]) => `\t${plural(n)}() ${n}Repo`).join('\n')}\n` +
    `\tOutbox() Outbox\n` +
    `${NOTIFY ? '\tNotifications() Notifications\n' : ''}${JOURNAL ? '\tJournal() Journal\n' : ''}${NUMBERS.length ? '\tNumbers() Numbers\n' : ''}}\n\n`;
  s += `// UnitOfWork выполняет fn в одной транзакции: ошибка откатывает всё.\ntype ${define('type', 'UnitOfWork')} interface {\n\tDo(ctx context.Context, fn func(Store) error) error\n}\n\n`;

  // эффекты — то, что пишет агент: команды с параметрами меняют данные, а как именно — модель не знает
  const fxAggs: string[] = [];
  let missing = '';   // порт без реализации — ошибка с его именем, а не паника (#19)
  for (const [name, a] of aggs) {
    const hooks = Object.entries<any>(a.commands).filter(([, c]) => needsHook(c));
    if (!hooks.length) continue;
    fxAggs.push(name);
    s += `// ${name}Effects — изменения данных, которые модель не описывает. Реализуется в impl/.\ntype ${define('type', `${name}Effects`)} interface {\n`;
    for (const [cn, c] of hooks) {
      // созданный — из любой ветки; вид у команды с портом один (проверяет ir)
      const created = branchesOf(c).flatMap(createsOf)[0];
      s += `\t${cn}(x *${name}${created ? `, created *${created.aggregate}` : ''}, in ${cn}Input) error\n`;
      missing += `func (missing${name}Effects) ${cn}(*${name}, ${created ? `*${created.aggregate}, ` : ''}${cn}Input) error {\n\treturn ${RT}.PortMissing(${q(`${name}Effects.${cn}`)}, ${q(`Effects.${name}`)})\n}\n\n`;
    }
    s += `}\n\n`;
    missing += `type missing${name}Effects struct{}\n\n`;
  }
  const RULES = Object.entries<any>((ir as any).rules ?? {});
  const CALC = RULES.some(([, r]) => r.result);
  if (RULES.length) s += `// Rules — внешние правила модели (@externalRule): реализует impl/. Результат: выполнено ли и, если нет, почему\n` +
    `// (пояснение уходит в ответ с ошибкой). error — сбой самой проверки (нет связи и т. п.), а не отказ.\n` +
    (CALC ? `// Расчёт (результат — модель) отдаёт значение целиком; обязательный список без строк — пустой, а не nil.\n` : '') +
    `type ${define('type', 'Rules')} interface {\n` +
    RULES.map(([rn, r]) => `\t${pascal(rn)}(ctx context.Context${Object.entries<any>(r.params).map(([pn, pd]) => `, ${goName(pn)} ${ruleParamGo(pd)}`).join('')}) ${r.result ? `(${r.result}, error)` : '(ok bool, why string, err error)'}`).join('\n') + `\n` +
      `}\n\n`;
  s += `type ${define('type', 'Effects')} struct {\n${fxAggs.map(n => `\t${n} ${n}Effects`).join('\n')}${RULES.length ? '\n\tRules Rules // внешние правила (@externalRule)' : ''}\n}\n\n`;
  if (POLICY) s += `// SetPolicy — источник запретов (profile: policy): до первого запроса. Модель он не расширяет: запрещённое ею остаётся запрещённым.
func (s *Base) SetPolicy(p ${RT}.Policy) { s.Policy = p }

// Permit — не запретила ли команду настройка: ErrOperationDisabled или ErrUnavailable. Каждая команда проверяет это сама, до транзакции;
// своему обработчику — чтобы отказать раньше дорогой работы. Система (таймеры, сообщения, вызовы других команд) запретам не подчиняется.
func (s *Base) Permit(ctx context.Context, actor Actor, aggregate, command, id string) error {
\tif actor.Role == RoleSystem {
\t\treturn nil
\t}
\treturn s.Policy.Check(ctx, ${RT}.Question{ActorID: actor.ID, Role: string(actor.Role), Operation: aggregate + "." + command, Aggregate: aggregate, ID: id})
}

`;
  if (RULES.length) s += `// SetRules — внешние правила (тесты из сценариев: заглушка given.rules).\nfunc (s *Base) SetRules(r Rules) { s.Fx.Rules = r }\n\n`;
  s += baseStruct(POLICY);
  if (USES_TIME) s += `// TimeZone — пояс проекта (profile.yaml: project.timezone): date(момент), endOfDay(дата).\nconst ${define('const', 'TimeZone')} = ${q(projectOf().timezone)}\n\n`;
  s += `// SetClock — часы сервиса (тесты из сценариев: when.at; демо-стенд).\nfunc (s *Base) SetClock(f func() time.Time) { s.Clock = f }\n\n` +
    `// Now — время сервиса: те же часы, что у now в модели. Для impl/ (отметки времени в эффектах).\n` +
    `func (s *Base) Now() time.Time {\n` +
    `\tif s.Clock != nil {\n` +
    `\t\treturn s.Clock()\n` +
    `\t}\n` +
    `\treturn time.Now()\n` +
    `}\n\n`;
  if (USES_NOW) s += `// now — время команды: момент строкой домена (UTC, до секунды).\nfunc (s *Base) NowMoment() string { return ${RT}.Moment(s.Now()) }\n\n`;
  // поля модели ключами в jsonb (storage.tables.<А>.extra): их ключи заняты — настраиваемое поле так называть нельзя
  if (loadProfile().storage?.kind === 'postgres') for (const t of buildRel(ir, loadProfile()).tables) if (t.jsonKeys)
    s += `// ${t.aggregate}ExtraKeys — ключи ${t.jsonKeys.column}, занятые полями модели (storage.tables.${t.aggregate}.extra): так настраиваемое поле называть нельзя.\n` +
      `var ${define('var', `${t.aggregate}ExtraKeys`)} = []string{${t.jsonKeys.keys.map(k => q(k.name)).join(', ')}}\n\n`;
  if (missing) s += `// Порты без реализации в impl/: команда с эффектом откажет ошибкой с именем порта.\n${missing}`;
  s += `// NewBase — общая часть сервиса; In задаёт NewService пакета domain.\n` +
    `func NewBase(uow UnitOfWork, ids ${RT}.IDs, fx Effects) *Base {\n${fxAggs.map(n => `\tif fx.${n} == nil {\n\t\tfx.${n} = missing${n}Effects{}\n\t}\n`).join('')}\treturn &Base{UOW: uow, IDs: ids, Fx: fx}\n}\n`;
  if (ALLOWED) s += `
type together struct{}

// Together — чтения внутри fn идут в одной транзакции: ответ API складывается из записи и доступных участнику команд.
// Только для чтений: команда внутри fn откроет свою. Чтениям передаётся ctx, который получила fn.
func (s *Base) Together(ctx context.Context, fn func(context.Context) error) error {
${POLICY ? `	var later []func(context.Context) error
	err := s.UOW.Do(ctx, func(st Store) error {
		later = nil
		return fn(context.WithValue(context.WithValue(ctx, together{}, st), keepLater{}, &later))
	})
	for _, f := range later {
		if err == nil {
			err = f(ctx)
		}
	}
	return err` : `	return s.UOW.Do(ctx, func(st Store) error { return fn(context.WithValue(ctx, together{}, st)) })`}
}
${POLICY ? `
type keepLater struct{}

// KeepAllowed убирает из списков команд запрещённые настройкой. Внутри Together — когда транзакция уже закрыта: источник запретов может
// ходить в базу или сеть. Поэтому списки читают после Together, а не внутри.
func (s *Base) KeepAllowed(ctx context.Context, actor Actor, aggregate string, ids []string, lists [][]string) error {
	if actor.Role == RoleSystem {
		return nil
	}
	keep := func(ctx context.Context) error { return s.Policy.Keep(ctx, actor.ID, string(actor.Role), aggregate, ids, lists) }
	if later, ok := ctx.Value(keepLater{}).(*[]func(context.Context) error); ok {
		*later = append(*later, keep)
		return nil
	}
	return keep(ctx)
}
` : ''}

// ReadTx — транзакция одного чтения; внутри Together — общая.
func (s *Base) ReadTx(ctx context.Context, fn func(Store) error) error {
	if st, ok := ctx.Value(together{}).(Store); ok {
		return fn(st)
	}
	return s.UOW.Do(ctx, fn)
}
`;
  if (WITHIN) s += `
type within struct{}

// WithinCommand — команда, вызванная с этим ctx, выполнит fn в своей транзакции, когда сама уже выполнена: своя таблица impl/ (pg.Tx(st),
// filert.Bind) меняется вместе с записью. Ошибка fn откатывает команду. При отказе и при повторе запроса по ключу fn не вызывается;
// при повторе транзакции базой — вызывается снова, поэтому в сеть из fn не ходят. Одна fn — на одну команду.
func (s *Base) WithinCommand(ctx context.Context, fn func(ctx context.Context, st Store, out *${RT}.Outcome) error) context.Context {
	return context.WithValue(ctx, within{}, fn)
}

// Within — вызывает команда: то, что поручили через WithinCommand.
func (s *Base) Within(ctx context.Context, st Store, out *${RT}.Outcome) error {
	if fn, ok := ctx.Value(within{}).(func(context.Context, Store, *${RT}.Outcome) error); ok {
		return fn(ctx, st, out)
	}
	return nil
}
`;
  for (const [n] of aggs)
    s += `\n` +
      `// Get${n} читает агрегат (для API).\n` +
      `func (s *Base) Get${n}(ctx context.Context, id string) (*${n}, error) {\n` +
      `\tvar x *${n}\n` +
      `\terr := ${READ_TX}(ctx, func(st Store) error {\n` +
      `\t\tvar err error\n` +
      `\t\tx, err = st.${plural(n)}().Peek(ctx, id)\n` +
      `\t\treturn err\n` +
      `\t})\n` +
      (integerCheck(n) ? `\tif err == nil {\n\t\tif err := ${integerCheck(n)}(x); err != nil {\n\t\t\treturn nil, err\n\t\t}\n\t}\n` : '') +
      `\treturn x, err\n` +
      `}\n`;
  domain.add('domain/core/zz_ports.go', s);
}

const WITHIN_CALL = WITHIN ? `\t\tif err := s.Within(ctx, st, out); err != nil {\n\t\t\treturn err\n\t\t}\n` : '';
const NOTIFY_CALL = NOTIFY ? `\t\tif err := s.Notify(ctx, st, out.Events); err != nil {\n\t\t\treturn err\n\t\t}\n` : '';

// ---------- zz_journal.go: журнал действий (profile: journal) ----------
if (JOURNAL) files['domain/core/zz_journal.go'] = `package core\n\n` +
  `// refused — отказ по правилу: запись журнала отдельной транзакцией (команда откатилась). Сбой записи ответа не меняет.\n` +
  `func (s *Base) Refused(ctx context.Context, actor Actor, command, aggregate, id string, err error) {\n` +
    `\te := ${RT}.Refusal(actor.ID, string(actor.Role), command, aggregate, id, err)\n` +
    `\tif e == nil {\n` +
    `\t\treturn\n` +
    `\t}\n` +
  `\t_ = s.UOW.Do(ctx, func(st Store) error { return st.Journal().Add(ctx, *e) })\n}\n\n` +
  `// JournalAfter — записи журнала с номером больше after, по порядку (экран аудитора — в impl/: кто может читать журнал, решает проект).\n` +
  `func (s *Base) JournalAfter(ctx context.Context, after int64, limit int) ([]${RT}.JournalEntry, error) {\n\tvar res []${RT}.JournalEntry\n` +
  `\terr := s.UOW.Do(ctx, func(st Store) (err error) {\n\t\tres, err = st.Journal().After(ctx, after, limit)\n\t\treturn err\n\t})\n\treturn res, err\n}\n\n` +
  `// JournalOf — хронология объектов для экрана (история сделки): записи, где команда выполнялась над одним из refs\n` +
  `// (агрегат и id) или создала его; номер больше after, по порядку, не больше limit. Кто может смотреть — решает проект (impl/).\n` +
  `// Агрегат в ссылке обязателен: при числовых ключах id разных агрегатов совпадают.\n` +
  `func (s *Base) JournalOf(ctx context.Context, refs []${RT}.Ref, after int64, limit int) ([]${RT}.JournalEntry, error) {\n\tvar res []${RT}.JournalEntry\n` +
  `\terr := s.UOW.Do(ctx, func(st Store) (err error) {\n\t\tres, err = st.Journal().Of(ctx, refs, after, limit)\n\t\treturn err\n\t})\n\treturn res, err\n}\n\n` +
  `// JournalBefore — страница журнала от новых к старым (экран «последние действия»): записи с номером меньше before,\n` +
  `// before = 0 — с самой новой. Следующая страница — before = ID последней записи; меньше limit записей — дальше нет.\n` +
  `func (s *Base) JournalBefore(ctx context.Context, before int64, limit int) ([]${RT}.JournalEntry, error) {\n\tvar res []${RT}.JournalEntry\n` +
  `\terr := s.UOW.Do(ctx, func(st Store) (err error) {\n\t\tres, err = st.Journal().Before(ctx, before, limit)\n\t\treturn err\n\t})\n\treturn res, err\n}\n`;

// ---------- zz_notify.go: уведомления по событиям команды (emit-go-notify.ts) ----------
if (NOTIFY) emitNotify();

// @number: поля нового агрегата v — очередными номерами из последовательностей
// id связанного: у связи по значению enum (строка системного справочника) — string(значение)
const idArg = (r: any, e: string) => (r.enum ? `string(${e})` : e);
// given — поля, заданные явно (creates.copy и set): им номер не выдаётся (#17)
const numbersGo = (agg: string, v: string, t: string, given: string[] = []) => NUMBERS.filter(([a, f]) => a === agg && !given.includes(f)).map(([a, f, tplN]) =>
  `${t}num${pascal(f)}, err := st.Numbers().Next(ctx, ${q(`${a}.${f}`)}, ${tplN.includes('{yyyy}') ? `${RT}.NumberYear(${q(tplN)}, s.Now(), ${q(projectOf().timezone ?? 'UTC')})` : q(tplN)}) // @number\n` +
    `${t}if err != nil {\n` +
    `${t}\treturn nil, err\n` +
    `${t}}\n` +
    `${t}${v}.${pascal(f)} = num${pascal(f)}\n`).join('');

// @trim, @lowerAscii у параметров команды и представления: дальше (проверки, запрос, фильтр) in.<параметр> — нормализованный
const normalizeParams = (params: Dict, t: string) => Object.entries<any>(params).filter(([, pd]) => pd.normalize).map(([pn, pd]) => {
  const fn = (v: string) => pd.normalize.reduce((x: string, f: string) => (f === 'trim' ? `strings.TrimSpace(${x})` : f === 'lower' ? `strings.ToLower(${x})` : `${RT}.LowerASCII(${x})`), v);
  const P = pascal(pn);
  return pd.optional ? `${t}if in.${P} != nil {\n${t}\tv := ${fn(`*in.${P}`)}\n${t}\tin.${P} = &v\n${t}}\n` : `${t}in.${P} = ${fn(`in.${P}`)}\n`;
}).join('');

// календарь года из хранилища — без блокировки строки (Peek): команды с рабочими днями не ждут друг друга
const calendarDecl = (t: string) => `${t}wcal := ${RT}.NewWorkCalendar(func(y int) (*${RT}.CalendarYear, error) {\n` +
  `${t}\tc, err := st.${plural(ir.workCalendar!)}().Peek(ctx, ${RT}.CalendarID(y))\n${t}\tif err != nil {\n${t}\t\treturn nil, err\n${t}\t}\n` +
  `${t}\treturn &${RT}.CalendarYear{Holidays: c.Holidays, Workdays: c.Workdays}, nil\n${t}})\n`;

// ---------- zz_<aggregate>.go ----------
for (const [name, a] of aggs) {
  const place = plan.place(name);
  const status = a.stateField;
  const S = pascal(status);
  const enumName = a.fields[status].enum;
  const repo = (agg: string) => `st.${plural(agg)}()`;
  let s = '';
  const selfScope: Scope = { self: { go: 'x', type: { k: 'model', name } } };

  // вычисляемые поля — методы
  for (const [d, e] of Object.entries<string>(a.derived ?? {})) {
    const t = cg.translate(e, scopeAt(`${name}.@derived.${d}`, e));
    s += `// ${pascal(d)} = ${e}\nfunc (x *${name}) ${pascal(d)}() ${cg.goOf(t.type)} {\n\treturn ${t.code}\n}\n\n`;
  }

  // инварианты
  const checkStart = s.length;
  s += `func ${define('var', plan.check(name))}(x *${name}) ${RET} {\n${LOAD}`;
  const numbers = integerCheck(name);
  if (numbers) s += `\tif err := ${numbers}(x); err != nil {\n\t\treturn err\n\t}\n`;
  // целые int32, int16 — в диапазоне колонки (вычисленное значение вне его — нарушение модели)
  for (const [f, fd] of Object.entries<any>(a.fields)) {
    const r = fd.type === 'int' ? intRange(fd.bits) : undefined;
    if (!r) continue;
    const v = fd.optional ? `*x.${pascal(f)}` : `x.${pascal(f)}`;
    s += `\tif ${fd.optional ? `x.${pascal(f)} != nil && ` : ''}(${v} < ${r[0]} || ${v} > ${r[1]}) {\n\t\treturn &${RT}.InvariantError{Aggregate: ${q(name)}, ID: ${q(`range-${f}`)}}\n\t}\n`;
  }
  // список целых int32, int16 — каждый элемент в диапазоне (колонка-массив integer[], smallint[])
  for (const [f, fd] of Object.entries<any>(a.fields)) {
    const r = fd.type === 'list' && fd.of?.type === 'int' ? intRange(fd.of.bits) : undefined;
    if (r) s += `\tfor _, v := range x.${pascal(f)} {\n\t\tif v < ${r[0]} || v > ${r[1]} {\n\t\t\treturn &${RT}.InvariantError{Aggregate: ${q(name)}, ID: ${q(`range-${f}`)}}\n\t\t}\n\t}\n`;
  }
  // значение enum-поля — из списка (нулевое значение Go "" сюда не проходит)
  for (const [f, fd] of Object.entries<any>(a.fields)) {
    if (fd.type !== 'enum') continue;
    const v = fd.optional ? `*x.${pascal(f)}` : `x.${pascal(f)}`;
    const cond = `${RT}.OneOf(${v}, ${fd.values.map((m: string) => enumConst(fd.enum, m)).join(', ')})`;
    s += `\tif !(${fd.optional ? `x.${pascal(f)} == nil || ` : ''}${cond}) {\n\t\treturn &${RT}.InvariantError{Aggregate: ${q(name)}, ID: ${q(`enum-${f}`)}}\n\t}\n`;
  }
  for (const inv of a.invariants)
    s += `\t// ${writtenIn(name, inv.expr)}\n\tif ${negatedBoolExpr(inv.expr, scopeAt(`${name}.@invariant.${inv.id}`, inv.expr))} {\n\t\treturn &${RT}.InvariantError{Aggregate: ${q(name)}, ID: ${q(inv.id)}}\n\t}\n`;
  s += `\treturn nil\n}\n\n`;
  // имя результата — часть объявления: у Check<Агрегат> оно прежнее, defer — во внутренней функции
  const check = guarded(s.slice(checkStart), { t: '\t', named: '(err_ error)', plain: 'error', err: 'err_', needs: [], aggregate: name });
  s = s.slice(0, checkStart) + (check.includes(`func Check${name}(x *${name}) (err_ error)`)
    ? `func Check${name}(x *${name}) error { return check${name}(x) }\n\n` + check.replace(`func Check${name}(`, `func check${name}(`) : check);

  // образцы
  const ex = a.examples ?? {};
  s += `// Sample${name} — образец агрегата в нужном статусе (база + отличия для статуса).\nfunc ${define('var', `Sample${name}`)}(status ${enumName}) *${name} {\n\tx := &${name}{}\n`;
  for (const [f, fd] of Object.entries<any>(a.fields)) if (fd.type === 'json' && !fd.optional) s += `\tx.${pascal(f)} = map[string]any{}\n`;   // набор значений — пустой, не null
  if (ex.base) s += `\tmustJSON(x, ${bq(JSON.stringify(ex.base))})\n`;
  s += `\tswitch status {\n`;
  for (const [st, v] of Object.entries(ex)) if (st !== 'base') s += `\tcase ${enumConst(enumName, st)}:\n\t\tmustJSON(x, ${bq(JSON.stringify(v))})\n`;
  s += `\t}\n\tx.${S} = status\n\treturn x\n}\n\n`;

  let core = s;
  s = '';

  // команды
  for (const [cn, c] of Object.entries<any>(a.commands)) {
    const params = Object.entries<any>(c.params);
    const tx = plan.transaction(name, cn);
    core += `type ${define('type', `${cn}Input`)} struct {\n${structFields(c.params)}\n}\n\n`;

    // публичный метод: транзакция; события — в outbox той же транзакции
    const doc = c.delete ? 'запись удаляется' : c.keepStatus ? 'статус не меняется' : branchesOf(c).map((b: any) => b.to).join(' | ');
    const F = !!c.factory;
    s += `// ${cn}: ${F ? 'создаёт ' + name : c.from.join(', ')} → ${doc}.${c.internal ? ' Внутренняя команда.' : ''}${c.timer ? ' Запускается таймером.' : ''}${F ? ' Созданный — первый в Outcome.Created.' : ''}\n`;
    // журнал действий: запись — в транзакции команды (было → стало по её агрегату); отказ — отдельной записью после отката
    // ссылки агрегата после команды (у удалённого — его последнее состояние): JournalOf по родителю находит и эту запись
    const jAdd = (before: string) => JOURNAL ? `\t\tif err := st.Journal().Add(ctx, ${RT}.Journaled(actor.ID, string(actor.Role), ${q(cn)}, ${q(name)}, x.ID, ${RT}.Changes(${before}, x), out).About(x.JournalRefs())); err != nil {\n` +
      `\t\t\treturn err\n` +
      `\t\t}\n` : '';
    // повтор запроса: этот ключ уже выполнила эта команда — её итог без повторного выполнения; ключ другой команды — Conflict
    // команда приёма сообщений: ещё и по ключам прежних версий, а решение «это повтор» сохраняется в журнале
    const replay = (idArgs: string) => !JOURNAL ? '' : CONSUMED.has(`${name}.${cn}`) ? `\t\tif done, err := ${RT}.Repeat(ctx, st.Journal(), actor.ID, string(actor.Role), ${q(cn)}, ${q(name)}${idArgs}); err != nil {\n\t\t\treturn err\n` +
      `\t\t} else if done != nil {\n\t\t\tres = ${RT}.Replayed(*done)\n\t\t\treturn nil\n\t\t}\n` : `\t\tif done, err := st.Journal().Done(ctx, ${RT}.RequestKey(ctx)); err != nil {\n\t\t\treturn err\n` +
      `\t\t} else if again, err := ${RT}.Repeated(ctx, done, ${q(cn)}, ${q(name)}${idArgs}); err != nil {\n\t\t\treturn err\n` +
      `\t\t} else if again {\n` +
      `\t\t\tres = ${RT}.Replayed(*done)\n\t\t\treturn nil\n\t\t}\n`;
    const jRefused = (id: string) => JOURNAL ? `\tif err != nil {\n\t\ts.Refused(ctx, actor, ${q(cn)}, ${q(name)}, ${id}, err)\n\t}\n` : '';
    // запрет настройкой — до транзакции и до ключа запроса: повтор запрещённой команды тоже отказ
    const permit = (id: string) => !POLICY || !c.actors.some((x: string) => x !== SYSTEM) ? '' : `\tif err := s.Permit(ctx, actor, ${q(name)}, ${q(cn)}, ${id}); err != nil {\n` +
      `${JOURNAL ? `\t\ts.Refused(ctx, actor, ${q(cn)}, ${q(name)}, ${id}, err)\n` : ''}\t\treturn res, err\n\t}\n`;
    if (F) s += `func (s *${place.receiver}) ${cn}(ctx context.Context, actor Actor, in ${cn}Input) (${RT}.Outcome, error) {\n` +
      `\tvar res ${RT}.Outcome\n${permit('""')}\terr := s.UOW.Do(ctx, func(st Store) error {\n` + replay('') +
      `\t\tout, err := s.${tx.method}(ctx, st, actor, in)\n\t\tif err != nil {\n\t\t\treturn err\n\t\t}\n` +
      (JOURNAL ? `\t\tx, err := ${repo(name)}.Peek(ctx, out.Created[0].ID)\n\t\tif err != nil {\n\t\t\treturn err\n\t\t}\n` + jAdd('nil') : '') +
      `\t\tres = *out\n${NOTIFY_CALL}${WITHIN_CALL}\t\treturn st.Outbox().Add(ctx, out.Events)\n\t})\n${jRefused('""')}\treturn res, err\n}\n\n`;
    else s += `func (s *${place.receiver}) ${cn}(ctx context.Context, actor Actor, id string, in ${cn}Input, opts ...${RT}.CallOpt) (${RT}.Outcome, error) {\n` +
      `\tvar res ${RT}.Outcome\n${permit('id')}` +
      `\terr := s.UOW.Do(ctx, func(st Store) error {\n` + replay(', id') +
      `\t\tx, err := ${repo(name)}.Get(ctx, id)\n\t\tif err != nil {\n\t\t\treturn err\n\t\t}\n` +
      `\t\tif err := ${RT}.${erasable(ir).has(name) ? 'CheckRecord(x.Version, x.RecordGeneration, opts)' : 'CheckVersion(x.Version, opts)'}; err != nil {\n\t\t\treturn err\n\t\t}\n` +
      (JOURNAL ? `\t\tbefore := ${RT}.Snapshot(x)\n` : '') +
      `\t\tout, err := s.${tx.method}(ctx, st, actor, x, in)\n\t\tif err != nil {\n\t\t\treturn err\n\t\t}\n` + jAdd('before') +
      `\t\tres = *out\n${NOTIFY_CALL}${WITHIN_CALL}\t\treturn st.Outbox().Add(ctx, out.Events)\n\t})\n${jRefused('id')}\treturn res, err\n}\n\n`;

    // внутренний метод: вся логика команды
    // производственный календарь (addWorkDays, workDaysBetween): год читается в транзакции команды; года нет — ErrNoWorkCalendar
    const deps = EXPRS.command(name, cn), calUse = deps.usesCalendar;
    cg.takeNeeds();
    const cmdStart = s.length;
    s += `func (s *${place.receiver}) ${tx.method}(${tx.params}) (${RET}) {\n${LOAD}`;
    // @ensures — не чтения команды (deps), но время и прежнее состояние им тоже нужны
    const ens = (c.ensures ?? []) as { id: string; expr: string }[];
    // корни всех постусловий команды по разбору (@let и @rule уже раскрыты): время и прежний self
    const ensReads = EXPRS.where(x => x.owner.kind === 'ensures' && x.owner.aggregate === name && x.owner.name!.startsWith(`${cn}.`));
    const ensNow = ens.length > 0 && ensReads.usesNow, ensPrev = ens.length > 0 && !F && ensReads.roots.has('self');
    if (deps.usesNow || ensNow) s += `\tnow := s.NowMoment() // время команды\n`;
    const op = `${name}.${cn}`;
    const cplan = checkedPlan(ir as any, name, cn, EXPRS);
    let varsDone = false;
    const bs = branchesOf(c), written = (e: string) => writtenIn(name, e, c);
    // значения команды (@let) и правила — функциями с именем из модели, если они нужны проверкам или эффектам;
    // вычисляются там, где вызваны. Проверки начинаются с guardAt — после объявления связей
    let guardAt = 0;
    const nameValues = () => {
      const at: Scope = Object.assign({}, ...(c.guards ?? []).flatMap((g: any, gi: number) => (ruleCall(ir, g.expr) ? [] : [scopeAt(`${op}.@guard#${gi}`, g.expr)])),
        ...bs.flatMap((b, bi) => Object.entries<string>(b.set ?? {}).map(([f, e]) => scopeAt(`${op}#${bi}.set.${f}`, e))));
      cg.namesFor([...Object.entries<any>(c.lets ?? {}).map(([n, l]) => ({ go: `let${pascal(n)}`, expr: l.expr, scope: scopeAt(`${op}.@let.${n}`, l.expr), note: `@let ${n} — ${l.label}: ${l.src ?? l.expr}`, always: true })), ...ruleNames(name, at)]);
      guardAt = s.length;
    };
    // переменные CEL и связанные агрегаты — один раз, до первой проверки или выражения
    const scope: Scope = { ...(F ? {} : selfScope), input: { go: 'in', type: { k: 'model', name: `${cn}Input` } }, actor: { go: 'actor', type: { k: 'model', name: 'Actor' } }, ...(calUse ? calScope(ir) : {}), ...NOW_SCOPE };
    const rscope = F ? relScope({}, '', c) : relScope(a, name, c);
    const lazy: Record<string, string> = {};
    const relVars = () => {
      if (varsDone) return;
      varsDone = true;
      // переменные CEL и связанные агрегаты
      // связанные агрегаты загружаются, только если на них ссылаются выражения команды, и только при первом обращении (10):
      // связь — функция-загрузчик (specrt.Lazy), запись читается один раз; нет записи — NotFound в момент чтения
      // (Recover в defer), невыбранная ветка и непройденный операнд (?:, &&, ||) её не читают
      // фабрика: self нет (агрегат создаётся), связи — по параметрам; creates видит self — новый агрегат после set
      for (const [rn, r] of Object.entries(F ? c.relations ?? {} : relsOf(a, c)) as [string, any][]) {
        if (!rscope[rn] || !deps.loads.has(rn)) continue;
        scope[rn] = rscope[rn];
        lazy[rn] = `${goName(rn)}()`;
        // блокировка (Get) — у связанного, которого команда меняет (invokes); для правил — чтение без блокировки (Peek)
        const lock = deps.invoked.has(rn) ? 'Get' : c.hold?.includes(rn) ? 'Hold' : 'Peek';
        const src = r.param ? `in.${pascal(r.param)}` : `x.${pascal(r.field!)}`;
        if (r.many && lock === 'Peek') // @refs: список агрегатов (значения — для чтения в CEL), одним запросом
          s += `\t${goName(rn)} := ${RT}.Lazy(func() ([]${r.aggregate}, error) { // @refs ${rn}\n\t\t${peekAll(r.aggregate, src)}\n\t})\n`;
        else if (r.many)
          s += `\t${goName(rn)} := ${RT}.Lazy(func() ([]${r.aggregate}, error) { // @refs ${rn}\n` +
            `\t\tlist := make([]${r.aggregate}, 0, len(${src}))\n` +
            `\t\tfor _, rid := range ${src} {\n` +
            `\t\t\tr, err := ${repo(r.aggregate)}.${lock}(ctx, rid)\n` +
            `\t\t\tif err != nil {\n` +
            `\t\t\t\treturn nil, err\n` +
            `\t\t\t}\n` +
            `\t\t\tlist = append(list, *r)\n` +
            `\t\t}\n` +
            `\t\treturn list, nil\n` +
            `\t})\n`;
        else if (r.optional) // необязательный @ref: без значения — nil (в CEL — только под has())
          s += `\t${goName(rn)} := ${RT}.Lazy(func() (*${r.aggregate}, error) { // @ref ${rn}\n` +
            `\t\tif ${src} == nil {\n` +
            `\t\t\treturn nil, nil\n` +
            `\t\t}\n` +
            `\t\treturn ${repo(r.aggregate)}.${lock}(ctx, ${idArg(r, `*${src}`)})\n` +
            `\t})\n`;
        else
          s += `\t${goName(rn)} := ${RT}.Lazy(func() (*${r.aggregate}, error) { return ${repo(r.aggregate)}.${lock}(ctx, ${idArg(r, src)}) }) // @ref ${rn}\n`;
      }
      // @hasMany: агрегаты, которые ссылаются на этот (только чтение, по состоянию до команды, в той же транзакции)
      // переменная — имя связи само по себе, не поле (self.wishes, input.wishes — не она)
      if (!F) for (const [hn, h] of Object.entries<any>(a.hasMany ?? {})) {
        if (!deps.loads.has(hn)) continue;
        scope[hn] = { go: hn, type: { k: 'list', of: { k: 'model', name: h.aggregate } } };
        lazy[hn] = `${goName(hn)}()`;
        s += `\t${goName(hn)} := ${RT}.Lazy(func() ([]${h.aggregate}, error) { return ${repo(h.aggregate)}.By${pascal(h.field)}(ctx, x.ID) }) // @hasMany: ${h.aggregate}.${h.field}\n`;
      }
      setLazy(lazy);
      nameValues();
    };
    // пролог — по плану: участник, вход, статус, @guard, id нового агрегата фабрики, выбор ветки
    for (const p of cplan.prologue) switch (p.kind) {
      case 'load': break;   // запись читает обёртка транзакции (Get), до проверки версии
      case 'actor':
        s += `\tif !${RT}.OneOf(actor.Role, ${c.actors.map((x: string) => `Role${x}`).join(', ')}) {\n\t\treturn nil, ${RT}.ErrActorNotAllowed\n\t}\n`;

        s += normalizeParams(c.params, '\t');
        break;
      case 'input':
        s += emptyRefsGo(c, '\t', e => `nil, ${e}`);
        s += checkInputIntegers(c.params, '\t', true);
        // настраиваемые поля: ключ, занятый полем модели (storage.tables.<А>.extra), — отказ, а не тихая потеря в базе
        if (EXTRA_RES[name]) for (const [pn, pd] of params) if (pd.type === 'json')
          s += `\tfor _, k := range ${name}ExtraKeys {\n\t\tif _, ok := in.${pascal(pn)}[k]; ok {\n` +
            `\t\t\treturn nil, ${RT}.ErrInvalidInput.With("${pn}: ключ «" + k + "» занят полем модели (storage.tables.${name}.extra)")\n\t\t}\n\t}\n`;
        // целые int32, int16 — в своём диапазоне (параметр — ввод: InvalidInput)
        for (const [pn, pd] of params) {
          const r = pd.type === 'int' ? intRange(pd.bits) : undefined;
          if (!r) continue;
          const v = pd.optional ? `*in.${pascal(pn)}` : `in.${pascal(pn)}`;
          s += `\tif ${pd.optional ? `in.${pascal(pn)} != nil && ` : ''}(${v} < ${r[0]} || ${v} > ${r[1]}) {\n\t\treturn nil, ${RT}.ErrInvalidInput.With(${q(`${pn}: вне диапазона int${pd.bits}`)})\n\t}\n`;
        }
        // параметры-enum — из списка (нулевое значение Go "" сюда не проходит)
        for (const [pn, pd] of params) {
          if (pd.type === 'list' && pd.of.type === 'enum') {
            s += `\tfor _, e := range in.${pascal(pn)} {\n` +
              `\t\tif !${RT}.OneOf(e, ${pd.of.values.map((m: string) => enumConst(pd.of.enum, m)).join(', ')}) {\n` +
              `\t\t\treturn nil, ${RT}.ErrInvalidInput\n` +
              `\t\t}\n` +
              `\t}\n`;
            continue;
          }
          if (pd.type !== 'enum') continue;
          const v = pd.optional ? `*in.${pascal(pn)}` : `in.${pascal(pn)}`;
          const cond = `${RT}.OneOf(${v}, ${pd.values.map((m: string) => enumConst(pd.enum, m)).join(', ')})`;
          s += `\tif !(${pd.optional ? `in.${pascal(pn)} == nil || ` : ''}${cond}) {\n\t\treturn nil, ${RT}.ErrInvalidInput\n\t}\n`;
        }
        break;
      case 'status':
        // матрица состояний
        const states: string[] = a.fields[status].values;
        const byError: Record<string, string[]> = {};
        for (const [st, err] of Object.entries<string>(c.forbidden ?? {})) (byError[err] ??= []).push(st);
        for (const r of sharedRefusals(a, cn)) (byError[r.error] ??= []).push(...r.states);
        const decided = new Set([...c.from, ...Object.values(byError).flat()]);
        // запрет сильнее @from (как decide): статус — ровно в одном case
        const allowedFrom = transitionSources(c);
        if (!F && allowedFrom.length) {
          s += `\tswitch x.${S} {\n\tcase ${allowedFrom.map((v: string) => enumConst(enumName, v)).join(', ')}:\n`;
          for (const [err, sts] of Object.entries(byError))
            s += `\tcase ${sts.map(v => enumConst(enumName, v)).join(', ')}:\n\t\treturn nil, Err${err}\n`;
          s += `\tdefault:\n\t\treturn nil, ${RT}.ErrNotDecided${states.every(v => decided.has(v)) ? ' // все статусы решены; сюда попадает только мусор в данных' : ''}\n\t}\n\n`;
        } else if (!F) {
          // все исходные статусы запрещены: команда всегда отказывает; проверка — функцией, чтобы код ниже оставался достижимым для go vet
          s += `\tif err := func() error {\n\t\tswitch x.${S} {\n`;
          for (const [err, sts] of Object.entries(byError))
            s += `\t\tcase ${sts.map(v => enumConst(enumName, v)).join(', ')}:\n\t\t\treturn Err${err}\n`;
          s += `\t\t}\n\t\treturn ${RT}.ErrNotDecided\n\t}(); err != nil {\n\t\treturn nil, err\n\t}\n\n`;
        }
        break;
      case 'guard': {
        relVars();
        cg.letsOn(true);   // до первого изменения записи
        const gi = p.index!, g = c.guards![gi];
          const rc = ruleCall(ir, g.expr);
          if (!rc) { s += `\t// ${ADDRESS.get(`${op}.@guard#${gi}`)}: ${writtenIn(name, g.expr, c)}\n\tif ${negatedBoolExpr(g.expr, scopeAt(`${op}.@guard#${gi}`, g.expr))} {\n\t\treturn nil, Err${g.error}\n\t}\n`; continue; }
          // внешнее правило: реализация impl/, отказ — с её пояснением
          const rp = Object.values<any>((ir as any).rules[rc.name].params);
          const args = rc.args.map((e, i) => cg.translate(e, scopeAt(`${op}.@guard#${gi}`, e), cg.fromField(rp[i])).code);
          s += `\t// ${ADDRESS.get(`${op}.@guard#${gi}`)}: ${writtenIn(name, g.expr, c)}\n\tif s.Fx.Rules == nil {\n\t\treturn nil, ${RT}.ErrRulesMissing\n\t}\n` +
            `\tif ok, why, err := s.Fx.Rules.${pascal(rc.name)}(ctx${args.map(a => ', ' + a).join('')}); err != nil {\n` +
              `\t\treturn nil, err\n` +
              `\t} else if ${rc.negated ? 'ok' : '!ok'} {\n` +
              `\t\treturn nil, Err${g.error}.With(why)\n` +
              `\t}\n`;
    
        break;
      }
      case 'factory-id':
        relVars();
        cg.letsOn(false);
        s += `\tout := &${RT}.Outcome{}\n\tvar created []func() error\n`;
        // фабрика с invokes: вызовы — после записи нового агрегата (вызванная команда может сослаться на него, id из базы уже есть)
        const FI = F && branchesOf(c).some((b: any) => b.invokes?.length);
        if (FI) s += `\tvar invoked []func() error // invokes фабрики: после записи нового агрегата\n\tcalls := &${RT}.Outcome{}    // их события — перед событиями нового агрегата\n`;
        if (F) {
          s += `\tx := &${name}{}\n`;
          s += c.factory.id ? `\tx.ID = ${cg.translate(c.factory.id, scopeAt(`${op}.@factory.id`, c.factory.id)).code} // ${c.factory.id}\n` : `\tx.ID = ${RT}.NewID(ctx, st, s.IDs, ${q(name)}, "", 1)\n`;
          s += numbersGo(name, 'x', '\t');
          for (const [f, fd] of Object.entries<any>(a.fields)) if (fd.type === 'list' || fd.type === 'json') s += `\tx.${pascal(f)} = ${goType(fd)}{}\n`;
          s += `\tout.Created = append(out.Created, ${RT}.Ref{Aggregate: ${q(name)}, ID: x.ID})\n`;
        }
        break;
      case 'branch':
        relVars();
        if (!F) {
          s += `\tout := &${RT}.Outcome{}\n\tvar created []func() error\n`;
          // фабрика с invokes: вызовы — после записи нового агрегата (вызванная команда может сослаться на него, id из базы уже есть)
          const FI = F && branchesOf(c).some((b: any) => b.invokes?.length);
          if (FI) s += `\tvar invoked []func() error // invokes фабрики: после записи нового агрегата\n\tcalls := &${RT}.Outcome{}    // их события — перед событиями нового агрегата\n`;
        }
        break;
      default: throw new Error(`план ${op}: ${p.kind} в прологе`);
    }
    s += `\n`;

    // порядок действий ветки — из плана исполнения (exec-plan.ts), общего с симулятором; здесь — только их код на Go
    const emitBranch = (b: Branch, bi: number, indent: string) => {
      let o = '';
      const br = `${op}#${bi}`;
      const sets = Object.entries<string>(b.set ?? {});
      const setT = new Map<string, T>();   // тип значения: уже необязательное (input.x?, поле?) — в необязательное поле как есть
      const whenOf = (inv: any) => `call${b.invokes.indexOf(inv) + 1}`;
      // (у фабрики — по новому агрегату после set, при вызове)
      const invWhen = (inv: any, bind: Record<string, string> = {}) => scopeAt(`${br}.invokes#${b.invokes.indexOf(inv)}.when`, inv.when, bind);
      // создаваемые — по порядку записи; переменные первого — n, doCreate (как при одном), следующих — n2, doCreate2…
      const crs = createsOf(b), nv = (k: number) => `n${k ? k + 1 : ''}`, dv = (k: number) => `doCreate${k ? k + 1 : ''}`;
      // события о созданных по условию копятся по порядку создания и идут после событий самого агрегата
      const buffered = crs.some(cr => (cr.when || cr.items !== undefined) && cr.emits?.length);
      let bufferedDone = false;
      const bufferedVar = () => { if (buffered && !bufferedDone) { bufferedDone = true; o += `${indent}var createdEvents []${RT}.Event\n`; } };
      // creates.when: у обычной команды — по состоянию ДО команды; у фабрики — по новому агрегату после set.
      // Условие, читающее ранее созданный объект по имени, — при его построении (план: create-when с deferred)
      const deferred: boolean[] = [];
      // созданные раньше в ветке — по имени (as): в Go — переменные n, n2…
      const createdGo: Record<string, string> = {};
      crs.forEach((cr, k) => { if (cr.as) createdGo[cr.as] = nv(k); });
      const crAt = (k: number, part: string, e: string) => scopeAt(`${br}.creates#${k}.${part}`, e, createdGo);
      const outerOf: Record<number, string> = {};   // отступ вокруг if creates.when
      const many = (b.invokes ?? []).length > 1;
      // Вызовы меняют связанные агрегаты. Выражения следующих вызовов читают прежнее состояние, как в симуляторе.
      const before: Record<string, string> = {};   // связанные до вызовов: переменные …Before
      // фабрика: вызовы выполняются после записи нового агрегата (план: в завершении, с номером ветки) — здесь
      // регистрируются по порядку плана; условие — своё, по новому агрегату (whenSite)
      let registered = !F;
      const registerCalls = () => {
        if (registered) return;
        registered = true;
        for (const p of cplan.finish.filter(p => p.kind === 'invoke' && p.branch === bi)) {
          const ii = p.index!, inv = b.invokes[ii];
          const r = relsOf(a, c)[inv.relation];
          if (!ir.aggregates[r.aggregate].commands[inv.command]) throw new Error(`нет команды ${r.aggregate}.${inv.command}`);
          const tp = ir.aggregates[r.aggregate].commands[inv.command].params;
          const snap = before[inv.relation] ? `_ = ${before[inv.relation]}\n` : '';
          const argList = Object.entries<string>(inv.args ?? {}).map(([p, e]) => `${pascal(p)}: ${argGo(e, scopeAt(`${br}.invokes#${ii}.args.${p}`, e, before), tp[p], allOf(b.when, inv.when))}`).join(', ');
          // фабрика: вызов — после записи нового агрегата; when и args — по нему после set (self), как у creates
          const call = `${snap}sub, err := ${plan.call(name, r.aggregate, inv.command)}(ctx, st, ActorSystem, ${goName(inv.relation)}(), ${inv.command}Input{${argList}})\nif err != nil {\n\treturn err\n}\ncalls.Add(sub)\n`;
          const body = p.whenSite ? `// ${inv.when}\nif ${boolExpr(inv.when!, invWhen(inv, before), b.when)} {\n${call.split('\n').filter(Boolean).map(l => '\t' + l).join('\n')}\n}\n` : call;
          o += `${indent}invoked = append(invoked, func() error { // ${inv.relation}.${inv.command}\n${(body + 'return nil\n').split('\n').filter(Boolean).map(l => `${indent}\t${l}`).join('\n')}\n${indent}})\n`;
        }
      };
      // имена @let — только там, где выражение считается по состоянию до команды: дальше x уже изменён
      for (const p of cplan.branches[bi].ops) switch (cg.letsOn(['set', 'event-field', 'invoke-when', 'create-when'].includes(p.kind)), p.kind) {
        case 'each-ids': {
          // invokesEach — по списку ДО команды (эффекты ниже могут его изменить), как и всё остальное в ветке
          const t = p.writes as Extract<Target, { to: 'each-ids' }>, N = t.index ? String(t.index + 1) : '';
          // @hasMany: id тех, кто ссылается на этот агрегат (по порядку id)
          if (t.from === 'hasMany') o += `${indent}eachList${N}, err := ${repo(t.aggregate)}.By${pascal(t.key)}(ctx, x.ID)\n${indent}if err != nil {\n${indent}\treturn nil, err\n${indent}}\n` +
            `${indent}eachIDs${N} := ${RT}.Map(eachList${N}, func(e ${t.aggregate}) string { return e.ID })\n`;
          else o += `${indent}eachIDs${N} := slices.Clone(${t.from === 'param' ? 'in' : 'x'}.${pascal(t.key)})\n`;
          break;
        }
        case 'set': {
          // эффекты: сначала все значения по состоянию ДО команды, присваивание — после
          const f = p.name!, e = b.set![f];
          const t = cg.translate(e, scopeAt(`${br}.set.${f}`, e), cg.fromField(a.fields[f]), b.when);   // в ветке when уже истинно
          setT.set(f, t.type);
          // явный тип: литерал (0, "") иначе получит тип Go по умолчанию (int), а не тип поля
          o += `${indent}var set${pascal(f)} ${cg.goOf(t.type)} = ${t.code} // ${f} = ${written(e)}\n`;
          break;
        }
        case 'event-field': {
          // поля событий о самом агрегате (@eventField) — тоже по состоянию ДО команды
          // Одно значение на пару «событие, поле» в ветке: повтор события в emits публикуется, но не пересчитывается.
          const [e, f] = p.name!.split('.'), expr = c.eventSet[e][f];
          const want = cg.fromField(ir.events[e][f]), t = cg.translate(expr, scopeAt(`${op}.@eventField.${e}.${f}`, expr, {}, bi), want, b.when);
          const opt = want.k === 'ptr' && t.type.k !== 'ptr';
          o += `${indent}var ${evVar(e, f)} ${cg.goOf(opt ? want : t.type)} = ${cg.toWant(t, want)} // ${e}.${f} = ${written(expr)}\n`;
          break;
        }
        case 'invoke-when': {
          // условия вызовов (invokes.when) — тоже по состоянию ДО команды
          const inv = b.invokes[p.index!];
          o += `${indent}${whenOf(inv)} := ${boolExpr(inv.when!, invWhen(inv), b.when)} // ${inv.relation}.${inv.command}, если ${written(inv.when!)}\n`;
          break;
        }
        case 'create-when': {
          const k = p.index!, cr = crs[k];
          deferred[k] = !!p.deferred;
          if (!deferred[k]) o += `${indent}${dv(k)} := ${boolExpr(cr.when!, crAt(k, 'when', cr.when!), b.when)} // создать ${cr.aggregate}, если ${written(cr.when!)}\n`;
          break;   // условие, читающее созданного раньше (as), — в if при построении
        }
        case 'assign':
          if (F) {
            // фабрика: новый агрегат получает поля до creates — creates видит его после set
            bufferedVar();
            for (const [f] of sets) o += `${indent}x.${pascal(f)} = ${cg.toWant({ code: `set${pascal(f)}`, type: setT.get(f)! }, cg.fromField(a.fields[f]))}\n`;
            if (b.to) o += `${indent}x.${S} = ${enumConst(enumName, b.to)}\n`;
          } else {
            // set и статус — в агрегат после вызовов: их аргументы и условия считаются по состоянию до команды (как в check)
            for (const [f] of sets) o += `${indent}x.${pascal(f)} = ${cg.toWant({ code: `set${pascal(f)}`, type: setT.get(f)! }, cg.fromField(a.fields[f]))}\n`;
            if (b.to) o += `${indent}x.${S} = ${enumConst(enumName, b.to)}\n`;
          }
          break;
        case 'create': {
          bufferedVar();
          const k = p.index!, cr = crs[k], T = cr.aggregate, tgt = ir.aggregates[T], n = nv(k);
          outerOf[k] = indent;
          if (cr.items !== undefined) {
            // createsEach: по записи на элемент; закрывает цикл check-created. Элемент без чтений — без переменной
            const uses = dependencies([cr.id, cr.when, ...Object.values(cr.set ?? {})]).roots.has('item');
            o += `${indent}var ${n}List []*${T}\n`;   // запись — пачкой, после цикла
            const list = cg.translate(cr.items, crAt(k, 'items', cr.items), undefined, b.when).code;
            // id берутся из базы пачкой: сколько их ещё понадобится, видно по остатку списка (при when — не больше, чем уже создано: лишние пропадают)
            o += cr.id ? `${indent}for ${uses ? '_, item := ' : ''}range ${list} { // ${written(cr.items)}\n`
              : `${indent}${n}Items := ${list} // ${written(cr.items)}\n${indent}for ${n}At${uses ? ', item' : ''} := range ${n}Items {\n`;
            indent += '\t';
            if (cr.when) o += `${indent}// ${written(cr.when)}\n${indent}if ${negatedBoolExpr(cr.when, crAt(k, 'when', cr.when), b.when)} {\n${indent}\tcontinue\n${indent}}\n`;
          } else if (cr.when) { o += `${indent}if ${deferred[k] ? boolExpr(cr.when, crAt(k, 'when', cr.when), b.when) : dv(k)} {\n`; indent += '\t'; }
          o += `${indent}${n} := &${T}{${pascal(tgt.stateField)}: ${enumConst(tgt.fields[tgt.stateField].enum!, cr.status)}}\n`;
          o += cr.id ? `${indent}${n}.ID = ${cg.translate(cr.id, crAt(k, 'id', cr.id), undefined, allOf(b.when, cr.when)).code} // ${cr.id}\n` : `${indent}${n}.ID = ${RT}.NewID(ctx, st, s.IDs, ${q(T)}, ${cr.items === undefined ? 'x.ID, 1' : `${RT}.NthSource(x.ID, ${q(T)}, out.Created${F ? '[1:]' : ''}), ${cr.when ? `min(len(${n}Items)-${n}At, len(${n}List)+1)` : `len(${n}Items)-${n}At`}`})\n`;
          o += numbersGo(T, n, indent, [...cr.copy ?? [], ...Object.keys(cr.set ?? {})]);
          // списки — пустые, а не nil: так же, как после чтения из хранилища (JSON [] и в памяти, и в Postgres, и по HTTP)
          for (const [f, fd] of Object.entries<any>(tgt.fields)) if (fd.type === 'list' || fd.type === 'json') o += `${indent}${n}.${pascal(f)} = ${goType(fd)}{}\n`;
          if (cr.link) o += `${indent}${n}.${pascal(cr.link)} = ${tgt.fields[cr.link].optional ? '&x.ID' : 'x.ID'}\n`;
          for (const f of cr.copy ?? []) o += `${indent}${n}.${pascal(f)} = *${RT}.Clone(&x.${pascal(f)})\n`;
          for (const [f, e] of Object.entries<string>(cr.set ?? {})) {
            const want = cg.fromField(tgt.fields[f]), t = cg.translate(e, crAt(k, `set.${f}`, e), want, allOf(b.when, cr.when));
            const ptr = cg.goOf(want) === '*' + cg.goOf(t.type);
            if (cg.goOf(t.type) !== cg.goOf(want) && !ptr) throw new Error(`CEL «${e}»: тип ${cg.goOf(t.type)}, а поле ${T}.${f} — ${cg.goOf(want)}`);
            o += `${indent}${n}.${pascal(f)} = ${cg.toWant(t, want)} // ${e}\n`;
          }
          break;
        }
        case 'agent-hook':
          // эффект агента: у команды с портом созданный один (ir)
          if (p.index !== undefined) o += `${indent}if err := s.Fx.${name}.${cn}(x, ${nv(p.index)}, in); err != nil {\n${indent}\treturn nil, err\n${indent}}\n`;
          // у команды есть ветка с creates — порт принимает созданного: здесь его нет
          else o += `${indent}if err := s.Fx.${name}.${cn}(x, ${branchesOf(c).some((bb: any) => createsOf(bb).length) ? 'nil, ' : ''}in); err != nil {\n${indent}\treturn nil, err\n${indent}}\n`;
          break;
        case 'backlink': {
          // backlink: ссылка на созданного в поле этого агрегата; список — дополняется
          const k = p.index!, cr = crs[k], n = nv(k), bf = a.fields[cr.backlink!];
          o += bf.type === 'list' ? `${indent}x.${pascal(cr.backlink!)} = append(x.${pascal(cr.backlink!)}, ${n}.ID)\n` : `${indent}x.${pascal(cr.backlink!)} = ${bf.optional ? `&${n}.ID` : `${n}.ID`}\n`;
          break;
        }
        case 'check-created': {
          const k = p.index!, cr = crs[k], T = cr.aggregate, n = nv(k);
          o += `${indent}if err := ${plan.check(T)}(${n}); err != nil {\n${indent}\treturn nil, err\n${indent}}\n`;
          o += cr.items !== undefined ? `${indent}${n}List = append(${n}List, ${n})\n` : `${indent}created = append(created, func() error { return ${repo(T)}.Create(ctx, ${n}) })\n`;
          o += `${indent}out.Created = append(out.Created, ${RT}.Ref{Aggregate: ${q(T)}, ID: ${n}.ID})\n`;
          // события о созданном — только если создан; копятся по порядку создания (после — события самого агрегата, как в симуляторе)
          if (buffered) for (const e of cr.emits ?? []) o += appendEvent(indent, 'createdEvents', e, T, c, n);
          if (cr.items !== undefined) { indent = outerOf[k]; o += `${indent}}\n${indent}created = append(created, func() error { return ${RT}.CreateAll(ctx, ${repo(T)}, ${n}List) })\n`; }
          else if (cr.when) {
            // не создан — эффект агента всё равно вызывается, с nil
            indent = outerOf[k]; o += `${indent}}${needsHook(c) ? ` else if err := s.Fx.${name}.${cn}(x, nil, in); err != nil {\n${indent}\treturn nil, err\n${indent}}` : ''}\n`;
          }
          break;
        }
        case 'snapshot': {
          const { early, before: snapped } = p.snap!;
          // self: вложенная команда может изменить эту же запись (связь на неё) — выражения следующих вызовов читают
          // копию до первого вызова, как симулятор (R28)
          if (p.snap!.self) { o += `${indent}selfBefore := ${RT}.Clone(x) // self до вызовов: вызов может изменить эту запись\n`; before.self = 'selfBefore'; }
          for (const rn of snapped) {
            // снимок — при первом обращении: до первого вызова по этой связи (он меняет запись) или в аргументе раньше
            const v = `${goName(rn)}Before`, T = relsOf(a, c)[rn].aggregate;
            o += `${indent}${v} := ${RT}.Lazy(func() (*${T}, error) {\n${indent}\tif r := ${goName(rn)}(); r != nil {\n${indent}\t\treturn ${RT}.Clone(r), nil\n${indent}\t}\n${indent}\treturn nil, nil\n${indent}})\n`;
            before[rn] = `${v}()`;
          }
          // чтение до первого вызова — при условии плана: читают только циклы — если один из них не пуст (R22);
          // необязательное поле — если задано (R21)
          const guarded = (e: { loops?: number[] }, line: string) => !e.loops ? `${indent}${line}\n`
            : `${indent}if ${e.loops.map(j => `len(eachIDs${j ? j + 1 : ''}) > 0`).join(' || ')} {\n${indent}\t${line}\n${indent}}\n`;
          // две связи могут указывать на одну запись (21): такие связи — до первого вызова (readBeforeCalls)
          for (const e of early) if (scope[e.path])
            o += guarded(e, `_ = ${before[e.path] ?? `${goName(e.path)}()`} // ${e.path}: до первого вызова — запись может быть той, что меняет вызов`);
          // путь по связям (self.target.hits, group.team.hits, self.members) — загрузчиками по шагам, каждый шаг до первого
          // вызова (R01, R29); необязательное поле или связь без значения — дальше читать нечего (R21)
          // выбор элемента списка (R48): индекс — если элемент есть, любой элемент — каждый; дальше путь — от элемента
          for (const e of early) {
            const steps = earlySteps(e);
            if (steps.length < 2) continue;
            const r0 = (steps[0] as { field: string }).field, root = r0 !== 'self' ? relOrMany(a, c, r0)! : undefined;
            const hops = chainHops(steps, { aggregate: root ? root.aggregate : name, list: !!root?.many }, ir.aggregates);
            if (hops.at(-1)?.path !== e.path) throw new Error(`${name}.${cn}: путь ${e.path} — не по связям`);
            const lines: string[] = [];
            let v = root ? (before[r0] ?? `${goName(r0)}()`) : 'x', A = root ? root.aggregate : name, open = 0;
            const put = (l: string) => lines.push('\t'.repeat(open) + l);
            if (root?.optional) { put(`if r0 := ${v}; r0 != nil {`); open++; v = 'r0'; }
            hops.forEach((h, i) => {
              if (h.pick === 'each') { put(`for _, e${i} := range ${v} {`); open++; v = `e${i}`; }
              else if (h.pick !== undefined) { put(`if len(${v}) > ${h.pick} {`); open++; v = `${v}[${h.pick}]`; }
              const fn = loaderName(A, h.name!), last = i === hops.length - 1;
              let arg = h.hasMany ? `${v}.ID` : `${v}.${pascal(h.field!)}`;
              // наличие значения и представление ключа в Go — раздельно (R50): указатель — проверить nil и разыменовать,
              // необязательный список (@refs) — срез как есть: без значения он пуст, загрузчик ничего не читает
              if (h.optional && h.field && goType(ir.aggregates[A].fields[h.field]).startsWith('*')) { put(`if ${arg} != nil {`); open++; arg = '*' + arg; }
              if (last) put(`_ = ${fn}(${arg}) // ${e.path}: до первого вызова — запись может изменить вызов`);
              else { put(`r${i + 1} := ${fn}(${arg})`); v = `r${i + 1}`; }
              A = h.aggregate;
            });
            while (open > 0) { open--; put('}'); }
            const block = lines.length > 1 && lines.some(l => l.includes(':=')) ? ['{', ...lines.map(l => '\t' + l), '}'] : lines;
            o += guarded(e, block.join(`\n${indent}${e.loops ? '\t' : ''}`));
          }
          break;
        }
        case 'invoke': {
          // вызовы команд связанных агрегатов (по полю или @ref-параметру) — по порядку, в той же транзакции
          const ii = p.index!, inv = b.invokes[ii];
          const r = relsOf(a, c)[inv.relation];
          if (!ir.aggregates[r.aggregate].commands[inv.command]) throw new Error(`нет команды ${r.aggregate}.${inv.command}`);
          const tp = ir.aggregates[r.aggregate].commands[inv.command].params;
          // вызов меняет запись связи: прежнее состояние для следующих вызовов — снимком до него
          const snap = before[inv.relation] ? `_ = ${before[inv.relation]}\n` : '';
          const argList = Object.entries<string>(inv.args ?? {}).map(([p, e]) => `${pascal(p)}: ${argGo(e, scopeAt(`${br}.invokes#${ii}.args.${p}`, e, before), tp[p], allOf(b.when, inv.when))}`).join(', ');
          const call = `${snap}sub, err := ${plan.call(name, r.aggregate, inv.command)}(ctx, st, ActorSystem, ${goName(inv.relation)}(), ${inv.command}Input{${argList}})\n`;
          const body = `if err != nil {\n\treturn nil, err\n}\nout.Add(sub)\n`;
          // вызов по условию: условие — по состоянию до команды (значения set уже посчитаны выше, в self ещё не записаны)
          if (inv.when) o += `${indent}if ${whenOf(inv)} {\n${(call + body).split('\n').filter(Boolean).map(l => `${indent}\t${l}`).join('\n')}\n${indent}}\n`;
          else o += many ? `${indent}{\n${(call + body).split('\n').filter(Boolean).map(l => `${indent}\t${l}`).join('\n')}\n${indent}}\n`
            : (call + body).split('\n').filter(Boolean).map(l => indent + l).join('\n') + '\n';
          break;
        }
        case 'invoke-each': {
          registerCalls();
          const ei = p.index!, ie = eachesOf(b)[ei], N = ei ? String(ei + 1) : '';
          const r = relOrMany(a, c, ie.relation)!, T = r.aggregate;
          if (!ir.aggregates[T].commands[ie.command]) throw new Error(`нет команды ${T}.${ie.command}`);
          const src = `eachIDs${N}`;
          const es = `${br}.invokesEach#${ei}`;
          const tp = ir.aggregates[T].commands[ie.command].params;
          const argList = Object.entries<string>(ie.args ?? {}).map(([p, e]) => `${pascal(p)}: ${argGo(e, scopeAt(`${es}.args.${p}`, e, before), tp[p], allOf(b.when, ie.when))}`).join(', ');
          // каждый связанный агрегат — его собственной командой, в той же транзакции
          const skip = ie.when ? `${indent}\t// ${ie.when}\n${indent}\tif ${negatedBoolExpr(ie.when, scopeAt(`${es}.when`, ie.when, before), b.when)} {\n${indent}\t\tcontinue\n${indent}\t}\n` : '';
          o += `${indent}for _, rid := range ${src} {\n${indent}\titem, err := ${repo(T)}.Get(ctx, rid)\n${indent}\tif err != nil {\n${indent}\t\treturn nil, err\n${indent}\t}\n` + skip +
            `${indent}\tsub, err := ${plan.call(name, T, ie.command)}(ctx, st, ActorSystem, item, ${ie.command}Input{${argList}})\n` +
              `${indent}\tif err != nil {\n` +
              `${indent}\t\treturn nil, err\n` +
              `${indent}\t}\n` +
              `${indent}\tout.Add(sub)\n` +
              `${indent}}\n`;
          break;
        }
        case 'publish':
          registerCalls();
        {
          // порядок событий (и уведомлений по ним): вызванных команд (invokes, invokesEach), самого агрегата, созданного
          const t = p.writes as Extract<Target, { to: 'events' }>;
          for (const e of t.own) o += appendEvent(indent, 'out.Events', e, name, c, 'x', true);
          if (buffered) o += `${indent}out.Events = append(out.Events, createdEvents...)\n`;
          else for (const x of t.about) o += appendEvent(indent, 'out.Events', x.event, x.aggregate, c, nv(x.index));
          break;
        }
        default: throw new Error(`план ${op}: ${p.kind} в ветке`);
      }
      cg.letsOn(false);
      registerCalls();
      return o;
    };

    // запись до команды — если постусловие читает self; глубокая копия: эффекты и impl/ меняют x и его списки
    if (ensPrev) s += `\tprev := ${RT}.Clone(x) // до команды: self в @ensures\n`;
    const bodyAt = s.length;
    // У явно записанной @branch сохраняем оформление switch даже с одним default.
    if (bs.length > 1 || bs[0].when || ir.commandSources?.[`${name}.${cn}`]?.branches.length || c.standard) {
      s += `\tswitch {\n`;
      cg.letsOn(true);
      for (const [bi, b] of bs.entries()) s += (b.when ? `\tcase ${boolExpr(b.when, scopeAt(`${op}#${bi}.when`, b.when))}: // ${written(b.when)}\n` : `\tdefault:\n`) + emitBranch(b, bi, '\t\t') + (cg.letsOn(true), '');
      if (bs.every((b: any) => b.when)) s += `\tdefault:\n\t\treturn nil, ${RT}.ErrNoBranch\n`;
      s += `\t}\n`;
    } else s += emitBranch(bs[0], 0, '\t');
    s = s.slice(0, guardAt) + cg.takeNames([s.slice(guardAt, bodyAt), s.slice(bodyAt)], '\t');

    // завершение — по плану: инвариант, постусловия, запись своей, отложенные вызовы фабрики, запись созданных
    const saveSelf = (c.delete?.inUse ? `\tif used, err := ${repo(name)}.InUse(ctx, x.ID); err != nil {\n\t\treturn nil, err\n\t} else if used {\n\t\treturn nil, Err${c.delete.inUse}\n\t}\n` : '') +
      `\tif err := ${repo(name)}.${F ? 'Create' : c.delete ? 'Delete' : 'Save'}(ctx, x); err != nil {\n\t\treturn nil, err\n\t}\n`;
    let invokedDone = false;
    for (const p of cplan.finish) switch (p.kind) {
      case 'check-self': s += `\n\tif err := ${plan.check(name)}(x); err != nil {\n\t\treturn nil, err\n\t}\n`; break;
      case 'ensures': {
        // постусловия — после всей команды (эффекты, impl/, статус, вызовы), до записи: нарушение откатывает транзакцию
        const e = ens.find(x => x.id === p.name)!;
        s += `\t// @ensures ${e.id}: ${written(e.expr)}\n\tif ${negatedBoolExpr(e.expr, scopeAt(`${op}.@ensures.${e.id}`, e.expr, F ? {} : { self: 'prev' }))} {\n` +
          `\t\treturn nil, &${RT}.EnsuresError{Aggregate: ${q(name)}, Command: ${q(cn)}, ID: ${q(e.id)}}\n\t}\n`;
        break;
      }
      // созданные — после своего агрегата (фабрика: на него ссылаются); с backlink у существующего — до него: ссылка на
      // созданного с суррогатным ключом (UUID, табельный номер) ищется в базе при записи своей строки
      case 'save-self': s += saveSelf; break;
      case 'invoke':
        // фабрика: вызовы по порядку; события вызванных — перед событиями нового агрегата, созданные ими — сразу после него
        if (invokedDone) break;
        invokedDone = true;
        s += `\tfor _, call := range invoked {\n\t\tif err := call(); err != nil {\n\t\t\treturn nil, err\n\t\t}\n\t}\n` +
          `\tout.Events = append(calls.Events, out.Events...)\n\tout.Created = slices.Insert(out.Created, 1, calls.Created...)\n`;
        break;
      case 'save-created': s += `\tfor _, create := range created {\n\t\tif err := create(); err != nil {\n\t\t\treturn nil, err\n\t\t}\n\t}\n`; break;
      default: throw new Error(`план ${op}: ${p.kind} в завершении`);
    }
    s += `\treturn out, nil\n}\n\n`;
    s = s.slice(0, cmdStart) + guarded(s.slice(cmdStart), { t: '\t', named: `res_ *${RT}.Outcome, err_ error`, plain: `*${RT}.Outcome, error`, err: 'err_', calendar: calUse ? calendarDecl('\t') : undefined, lazy: Object.keys(lazy).length > 0, aggregate: name });
    setLazy({});
  }
  domain.add(place.commands, s);
  s = '';

  // связи агрегата для чтения (@ref, @refs, @hasMany), на которые ссылаются выражения: код загрузки внутри цикла по x.
  // pre — до цикла (кеш по id: связанный агрегат читается один раз), per — для очередного x; t — отступ.
  const readLoads = (exprs: Expressions, t: string) => {
    const { roots } = dependencies(exprs);
    const scope: Scope = { ...selfScope };
    const irs = readScope(a, name);
    let pre = '', per = '';
    const primes: ((xs: string) => string)[] = [];
    const primeOf = (rel: string, add: string) => (xs: string) => `${t}if err := ${RT}.PrimeOf(${rel}Of, ${xs}, func(ids []string, x *${name}) []string { return ${add} }); err != nil {\n${t}\treturn err\n${t}}\n`;
    // связь очередного x, которая читается при первом обращении: имя в CEL → [вызов в Go, объявление]
    const lazy: Record<string, [string, string]> = {};
    const lazyRel = (n: string, type: string, body: string) => {
      const go = ['i', 'ok', 'xs', 'now'].includes(n) ? `${n}_` : goName(n);
      lazy[n] = [`${go}()`, `${t}${go} := ${RT}.Lazy(func() (${type}, error) {${body.includes('\n') ? `\n${body}${t}}` : ` ${body} }`})\n`];
    };
    for (const [rn, r] of Object.entries<any>(relsOf(a))) {
      if (!irs[rn] || !roots.has(rn)) continue;
      scope[rn] = irs[rn];
      pre += `${t}${rn}Of := ${RT}.NewRelated(func(id string) (*${r.aggregate}, error) { return ${repo(r.aggregate)}.Peek(ctx, id) },\n` +
        `${t}\tfunc(ids []string) ([]*${r.aggregate}, error) { return ${repo(r.aggregate)}.PeekMany(ctx, ids) }, func(x *${r.aggregate}) string { return x.ID })\n`;
      // заранее, пачкой: id связанных у всех кандидатов
      primes.push(primeOf(rn, r.many ? `append(ids, x.${pascal(r.field)}...)` : r.optional ? `${RT}.AppendOpt(ids, x.${pascal(r.field)})` : `append(ids, ${idArg(r, `x.${pascal(r.field)}`)})`));
      const byId = `return ${rn}Of.Get(${idArg(r, `${r.optional ? '*' : ''}x.${pascal(r.field)}`)})`;
      if (r.many) lazyRel(rn, `[]${r.aggregate}`, `${t}\tlist := make([]${r.aggregate}, 0, len(x.${pascal(r.field)}))\n${t}\tfor _, rid := range x.${pascal(r.field)} {\n` +
        `${t}\t\tr, err := ${rn}Of.Get(rid)\n${t}\t\tif err != nil {\n${t}\t\t\treturn nil, err\n${t}\t\t}\n${t}\t\tlist = append(list, *r)\n${t}\t}\n${t}\treturn list, nil\n`);
      else lazyRel(rn, `*${r.aggregate}`, r.optional ? `${t}\tif x.${pascal(r.field)} == nil {\n${t}\t\treturn nil, nil\n${t}\t}\n${t}\t${byId}\n` : byId);
      if (r.many)
        per += `${t}${goName(rn)} := make([]${r.aggregate}, 0, len(x.${pascal(r.field)}))\n` +
          `${t}for _, rid := range x.${pascal(r.field)} {\n` +
          `${t}\tr, err := ${rn}Of.Get(rid)\n` +
          `${t}\tif err != nil {\n` +
          `${t}\t\treturn err\n` +
          `${t}\t}\n` +
          `${t}\t${goName(rn)} = append(${goName(rn)}, *r)\n` +
          `${t}}\n`;
      else if (r.optional) // необязательный @ref: без значения — nil (в CEL — только под has())
        per += `${t}${goName(rn)}, err := ${RT}.GetOpt(${rn}Of, x.${pascal(r.field)})\n${t}if err != nil {\n${t}\treturn err\n${t}}\n`;
      else
        per += `${t}${goName(rn)}, err := ${rn}Of.Get(${idArg(r, `x.${pascal(r.field)}`)})\n${t}if err != nil {\n${t}\treturn err\n${t}}\n`;
    }
    for (const [hn, h] of Object.entries<any>(a.hasMany ?? {})) {
      if (!roots.has(hn)) continue;
      scope[hn] = irs[hn];
      lazyRel(hn, `[]${h.aggregate}`, `return ${hn}Of.Get(x.ID)`);
      // обратная связь — пачкой на всех кандидатов (Prime), иначе по одному: запрос на таблицу, а не на запись
      const hf = ir.aggregates[h.aggregate].fields[h.field], HF = pascal(h.field);
      const keys = hf.type === 'list' ? `x.${HF}` : hf.optional ? `func() []string {\n${t}\tif x.${HF} == nil {\n${t}\t\treturn nil\n${t}\t}\n${t}\treturn []string{*x.${HF}}\n${t}}()` : `[]string{x.${HF}}`;
      pre += `${t}${hn}Of := ${RT}.NewBacks(func(id string) ([]${h.aggregate}, error) { return ${repo(h.aggregate)}.By${HF}(ctx, id) },\n` +
        `${t}\tfunc(ids []string) ([]${h.aggregate}, error) { return ${repo(h.aggregate)}.By${HF}Many(ctx, ids) },\n` +
        `${t}\tfunc(x *${h.aggregate}) []string { return ${keys} }) // @hasMany: ${h.aggregate}.${h.field}\n`;
      primes.push(primeOf(hn, 'append(ids, x.ID)'));
      per += `${t}${goName(hn)}, err := ${hn}Of.Get(x.ID) // @hasMany: ${h.aggregate}.${h.field}\n${t}if err != nil {\n${t}\treturn err\n${t}}\n`;
    }
    // связь упомянута в тексте выражения, но в Go может не понадобиться (ветка ?: , правило, которое не вошло в код) —
    // переменная всё равно объявлена: Go не принимает неиспользуемые
    const bound = Object.keys(scope).filter(k => k !== 'self');
    if (bound.length) per += `${t}${bound.map(() => '_').join(', ')} = ${bound.map(goName).join(', ')}\n`;
    return { pre, per, lazy, scope, prime: (xs: string) => primes.map(f => f(xs)).join('') };
  };

  // чтение по id: роль (@readBy) и условие (@readGuard); условие ложно — NotFound (чужое неотличимо от несуществующего)
  {
    const rd = a.read ?? {};
    const roles: string[] = rd.none ? [] : (rd.actors ?? ir.actors.filter((x: string) => x !== SYSTEM));
    s += `// Read${name} — чтение по id для участника: ${rd.none ? 'никому (@noRead)' : `роли ${roles.join(', ') || '—'}${rd.guards ? `; условие: ${rd.guards.map((g: string) => writtenIn(name, g)).join(' && ')}` : ''}`}.\n`;
    s += `// Роль не та — ActorNotAllowed; условие ложно — NotFound. Get${name} (без участника) — для impl.\n`;
    s += `func (s *${place.receiver}) Read${name}(ctx context.Context, actor Actor, id string) (*${name}, error) {\n`;
    if (!roles.length) s += `\treturn nil, ${RT}.ErrActorNotAllowed\n}\n\n`;
    else {
      s += `\tif !${RT}.OneOf(actor.Role, ${roles.map(x => `Role${x}`).join(', ')}) {\n\t\treturn nil, ${RT}.ErrActorNotAllowed\n\t}\n`;
      cg.takeNeeds();
      const readStart = s.length;
      // now — время запроса (часы сервиса), как в @filter и @guard представлений (#2); календарь — если его читает условие
      const { usesCalendar: calR, usesNow: nowR } = dependencies(rd.guards ?? []);
      if (nowR) s += `\tnow := s.NowMoment() // время запроса\n`;
      s += `\tvar x *${name}\n\terr := ${READ_TX}(ctx, func(st Store) ${RET} {\n${LOAD}\t\tvar err error\n\t\tif x, err = ${repo(name)}.Peek(ctx, id); err != nil {\n\t\t\treturn err\n\t\t}\n`;
      if (rd.guards) {
        const L = readLoads(rd.guards, '\t\t');
        const guards: string[] = rd.guards, site = (gi: number) => `${name}.@readGuard#${gi}`;
        s += L.pre + L.per + withRules(name, guards.map((g, gi) => [site(gi), g]), '\t\t', () => guards.map((g, gi) =>
          `\t\t// ${writtenIn(name, g)}\n\t\tif ${negatedBoolExpr(g, scopeAt(site(gi), g))} {\n\t\t\treturn ${RT}.ErrNotFound\n\t\t}\n`).join(''));
      }
      s += `\t\treturn ${numbers ? `${numbers}(x)` : 'nil'}\n\t})\n\tif err != nil {\n\t\treturn nil, err\n\t}\n\treturn x, nil\n}\n\n`;
      s = s.slice(0, readStart) + guarded(s.slice(readStart), { t: '\t\t', named: '(err_ error)', plain: 'error', err: 'err_', calendar: calR ? calendarDecl('\t\t') : undefined, aggregate: name });
    }
  }

  // allowed: команды, которые участник может вызвать сейчас — те же проверки, что в команде
  if (ALLOWED) {
    const plan = allowedPlan(ir, ROUTES, name);
    const skipped = plan.flatMap(p => p.skipped.filter(g => g.state).map(g => `//\t${p.cmd}: ${writtenIn(name, g.expr)} (${g.error})\n`)).join('');
    s += `// Allowed${name} — для каждого x: команды ${name}, которые участник может вызвать сейчас (кнопки интерфейса; профиль: allowed).\n` +
      `// Проверяется то же, что в команде: роль (@by), статус, @guard без параметров команды.\n` +
      `// Проверки ввода (input.*) — только при вызове.${skipped ? ' Так же — проверки состояния с параметрами (команда из списка может отказать):\n//\n' + skipped : '\n'}` +
      `func (s *${place.receiver}) Allowed${name}(ctx context.Context, actor Actor, xs ...*${name}) ([][]string, error) {\n\tres := make([][]string, len(xs))\n`;
    if (!plan.length) s += `\tfor i := range xs {\n\t\tres[i] = []string{}\n\t}\n\treturn res, nil\n}\n\n`;
    else {
      const guards = plan.flatMap(p => p.guards.map(g => g.expr));
      const L = readLoads(guards, '\t\t\t');
      // now — время запроса чтения (часы сервиса), как в @filter представлений
      // календарь (@workCalendar) — если его читают правила: в той же транзакции, как у команды
      const { usesCalendar: calA, usesNow } = dependencies(guards);
      const sc: Scope = { ...L.scope, ...Object.fromEntries(Object.entries(L.lazy).map(([n, [go]]) => [n, { ...L.scope[n], go }])), actor: { go: 'actor', type: { k: 'model', name: 'Actor' } }, ...NOW_SCOPE, ...(calA ? calScope(ir) : {}) };
      cg.takeNeeds();
      const allowedStart = s.length, allNeeds: string[] = [];
      if (usesNow) s += `\tnow := s.NowMoment() // время запроса\n`;
      s += `\terr := ${READ_TX}(ctx, func(st Store) error {\n${LOAD}` + L.pre.replace(/^\t/gm, '') + `\t\tfor i, x := range xs {\n\t\t\tok := []string{}\n`;
      // связь читается при первом обращении — только для команды, которой подходят роль и статус (как в самой команде)
      cg.namesFor(ruleNames(name, sc));
      cg.letsOn(true);
      const groups = allowedGroups(plan).map(group => {
        const p = group[0], cmds = group.map(x => q(x.cmd)).join(', ');
        const head = `${RT}.OneOf(actor.Role, ${p.actors.map(x => `Role${x}`).join(', ')}) && ${RT}.OneOf(x.${S}, ${p.from.map(v => enumConst(enumName, v)).join(', ')})`;
        const print = (on: boolean) => { cg.letsOn(on); return p.guards.map(g => boolExpr(g.expr, sc)).map(e => (e.startsWith('\u0001') && /^\u0001\d+\(\)$/.test(e) ? e.replace('()', 'p()') : `(${e})`)); };
        const raw = print(false).join(' && '), gs = print(true);
        const nested = cg.takeNeeds(), reads = dependencies(p.guards.map(g => g.expr));   // связи, прочитанные как поля значений
        allNeeds.push(...nested);
        const note = p.guards.map(g => `\t\t\t// ${p.cmd}: ${writtenIn(name, g.expr)}\n`).join('');
        // чтение связи, календарь и арифметика могут прервать вычисление: нет записи или календаря — команда тоже отказала бы
        if (!nested.length && !reads.usesCalendar && !arithmeticFails(raw) && !Object.keys(L.lazy).some(n => reads.roots.has(n)))
          return `${note}\t\t\tif ${[head, ...gs].join(' && ')} {\n\t\t\t\tok = append(ok, ${cmds})\n\t\t\t}\n`;
        return `${note}\t\t\tif ${head} {\n\t\t\t\tif ok, err = ${RT}.Allow(ok, func() bool { return ${gs.length > 1 ? gs.join(' && ') : gs[0].startsWith('(') ? gs[0].slice(1, -1) : gs[0].replace('p()', '()')} }, ${cmds}); err != nil {\n\t\t\t\t\treturn err\n\t\t\t\t}\n\t\t\t}\n`;
      }).join('');
      const text = cg.takeNames(groups, '\t\t\t').replace(/func\(\) bool \{ return (rule\w+)\(\) \}, /g, '$1, ');
      s += (text.includes(`${RT}.Allow(`) ? '\t\t\tvar err error\n' : '') + Object.values(L.lazy).filter(([go]) => new RegExp(`\\b${go.slice(0, -2)}\\(\\)`).test(text)).map(([, decl]) => decl).join('') + text;
      s += `\t\t\tres[i] = ok\n\t\t}\n\t\treturn nil\n\t})\n` + (!POLICY ? `\treturn res, err\n}\n\n`
        : `\tif err != nil {\n\t\treturn nil, err\n\t}\n\treturn res, s.KeepAllowed(ctx, actor, ${q(name)}, ${RT}.Map(xs, func(x *${name}) string { return x.ID }), res)\n}\n\n`);
      s = s.slice(0, allowedStart) + s.slice(allowedStart).replace(LOAD, (calA ? calendarDecl('\t\t') : '') + loadersGo('\t\t', [...new Set(allNeeds)].sort()));
    }
  }

  domain.add(place.read, s);
  domain.add(place.core, core);
  const views = (d: Pick<typeof domain, 'add' | 'define'>) => emitViews({ name, a, domain: d, place, readLoads, idArg, normalizeParams, calendarDecl, viewSql, viewSqlArgs, ID_KINDS });
  domain.add(place.views, sharedRules(name, () => views({ add: () => {}, define: (_, n) => n })));
  views(domain);
  endSharedRules();
  if (aggs[0][0] === name) domain.add(place.core, `// mustJSON — JSON образца поверх записи: названные в нём поля заменяются целиком.\nfunc mustJSON(x any, s string) {\n\tif err := ${RT}.ResetFields([]byte(s), x); err != nil {\n\t\tpanic(err)\n\t}\n\tif err := json.Unmarshal([]byte(s), x); err != nil {\n\t\tpanic(err)\n\t}\n}\n`);
}
Object.assign(files, domain.render());

// ---------- zz_memstore.go (emit-go-memstore.ts), тесты из сценариев (emit-go-tests.ts) ----------
emitMemstore();
// отказ на тестах из сценариев — отказ сценария, а не модели (check сообщает его по-своему, R36)
try { emitTests(); } catch (e) { throw new GenRefusal('scenario', (e as Error).message); }

// ---------- подписи модели (@label) для impl/: выгрузки, журнал, экраны — domain/core/zz_labels.go ----------
// Тексты — ровно из модели (те же, что в out/model.md); нет подписи — имя.
{
  const L: Record<string, string> = ir.labels ?? {};
  const lab = (k: string, fb: string) => q(L[k] ?? fb);
  let g = `package core\n\n`;
  for (const en of Object.keys(ir.enums ?? {})) {
    const T = goEnum(ir, en), vals: string[] = ir.enums[en];
    g += `// Label — подпись значения ${en} из модели (@label); нет — само значение.\nfunc (v ${T}) Label() string {\n\tswitch v {\n` +
      vals.map(v => `\tcase ${enumConst(en, v)}:\n\t\treturn ${lab(`${en}.${v}`, v)}\n`).join('') + `\t}\n\treturn string(v)\n}\n\n`;
  }
  // роли (@by): перечисление ролей — тип Role
  if (ir.roleEnum && !(ir.enums ?? {})[ir.roleEnum] && (ir.roles ?? []).length)
    g += `// Label — подпись роли из модели (@label у значения ${ir.roleEnum}); нет — имя роли.\nfunc (v Role) Label() string {\n\tswitch v {\n` +
      (ir.roles as string[]).map(r => `\tcase Role${r}:\n\t\treturn ${lab(`${ir.roleEnum}.${r}`, r)}\n`).join('') + `\t}\n\treturn string(v)\n}\n\n`;
  const map = (name: string, doc: string, entries: [string, string][]) =>
    `// ${doc}\nvar ${name} = map[string]string{\n${entries.map(([k, v]) => `\t${q(k)}: ${q(v)},\n`).join('')}}\n\n`;
  const aggsL = Object.keys(ir.aggregates).map(an => [an, L[an] ?? an] as [string, string]);
  const cmds = Object.entries<any>(ir.aggregates).flatMap(([an, a]) => Object.keys(a.commands).map(cn => [cn, L[`${an}.${cn}`] ?? cn] as [string, string]));
  const views = Object.entries<any>(ir.aggregates).flatMap(([an, a]) => Object.keys(a.views ?? {}).map(vn => [vn, L[`${an}.${vn}`] ?? vn] as [string, string]));
  const errs: string[] = ir.errors ?? [];
  g += map('aggregateLabels', 'подписи агрегатов', aggsL) + map('commandLabels', 'подписи команд (имена команд уникальны в модели)', cmds) +
    map('viewLabels', 'подписи представлений', views) + map('errorLabels', 'подписи ошибок модели (@label; нет — код)', [...errs.map(e => [e, L[e] ?? e] as [string, string]), ...Object.entries<string>(ir.builtinErrorLabels ?? {}).filter(([e]) => !errs.includes(e))]) +
    map('errorDocs', 'описания ошибок модели (doc-комментарий)', errs.filter(e => ir.docs?.[e]).map(e => [e, String(ir.docs?.[e])]));
  g += `// AggregateLabel — подпись агрегата («User» → «Пользователь»); нет — имя.\nfunc AggregateLabel(name string) string { return labelOr(aggregateLabels, name) }\n\n` +
    `// CommandLabel — подпись команды («BlockUser» → «Заблокировать»): журнал хранит имя команды строкой.\nfunc CommandLabel(name string) string { return labelOr(commandLabels, name) }\n\n` +
    `// ViewLabel — подпись представления.\nfunc ViewLabel(name string) string { return labelOr(viewLabels, name) }\n\n` +
    `// ErrorLabel — подпись ошибки модели по коду (поле code ответа API: «CancelTooLate»); нет подписи — код.\nfunc ErrorLabel(code string) string { return labelOr(errorLabels, code) }\n\n` +
    `// ErrorDoc — описание ошибки модели (doc-комментарий, как в out/model.md); нет — пусто.\nfunc ErrorDoc(code string) string { return errorDocs[code] }\n\n` +
    `func labelOr(m map[string]string, k string) string {\n\tif v, ok := m[k]; ok {\n\t\treturn v\n\t}\n\treturn k\n}\n\n` +
    // имя перечисления и значение строками — там, где модель приходит извне (выгрузки, журнал, экраны)
    `// EnumLabel — подпись значения перечисления по имени перечисления и значению (строки: выгрузки, журнал, экраны) — та же,\n` +
    `// что у типизированного Label(); роли — по имени перечисления ролей. Нет перечисления или подписи — само значение.\n` +
    `func EnumLabel(enum, value string) string {\n\tswitch enum {\n` +
    Object.keys(ir.enums ?? {}).map(en => `\tcase ${q(en)}:\n\t\treturn ${goEnum(ir, en)}(value).Label()\n`).join('') +
    (ir.roleEnum && !(ir.enums ?? {})[ir.roleEnum] && (ir.roles ?? []).length
      ? `\tcase ${q(ir.roleEnum)}:\n\t\treturn Role(value).Label()\n` : '') +
    `\t}\n\treturn value\n}\n\n`;
  // поля агрегатов и моделей (строки представлений, проекции, части): имя в JSON, подпись, масштаб — по порядку модели
  const models: [string, Record<string, any>][] = [...Object.entries<any>(ir.aggregates).map(([an, a]) => [an, a.fields] as [string, any]),
    ...Object.entries<any>(ir.types ?? {}).map(([tn, f]) => [tn, f] as [string, any])];
  g += `// FieldMeta — поле модели для выгрузок и экранов: имя (как в JSON), подпись (@label), знаков после запятой (@scale), необязательное.\n` +
    `type FieldMeta struct {\n\tName     string\n\tLabel    string\n\tScale    int\n\tOptional bool\n}\n\n` +
    `var fieldsOf = map[string][]FieldMeta{\n` + models.map(([m, fs]) => `\t${q(m)}: {\n` + Object.entries<any>(fs ?? {}).map(([f, fd]) =>
      `\t\t{Name: ${q(f)}, Label: ${lab(`${m}.${f}`, f)}${fd?.scale ? `, Scale: ${fd.scale}` : ''}${fd?.optional ? ', Optional: true' : ''}},\n`).join('') + `\t},\n`).join('') + `}\n\n` +
    `// Fields — поля модели (агрегата или строки представления) по порядку модели: заголовки выгрузки без повторения текстов.\n` +
    `func Fields(model string) []FieldMeta { return fieldsOf[model] }\n\n` +
    `// FieldLabel — подпись поля модели («ClientDealRow», «pricePerTon»); нет — имя поля.\nfunc FieldLabel(model, field string) string {\n` +
    `\tfor _, f := range fieldsOf[model] {\n\t\tif f.Name == field {\n\t\t\treturn f.Label\n\t\t}\n\t}\n\treturn field\n}\n`;
  files['domain/core/zz_labels.go'] = g;
  files['domain/zz_labels.go'] = `package domain\n\nimport "${MOD}/domain/core"\n\n// Подписи модели (@label) — для impl/: выгрузки, журнал, экраны (см. core/zz_labels.go).\nvar (\n` +
    `\tAggregateLabel = core.AggregateLabel\n\tCommandLabel   = core.CommandLabel\n\tViewLabel      = core.ViewLabel\n\tErrorLabel     = core.ErrorLabel\n\tErrorDoc       = core.ErrorDoc\n\tEnumLabel      = core.EnumLabel\n\tFieldLabel     = core.FieldLabel\n\tFields         = core.Fields\n)\n\n` +
    `// FieldMeta — поле модели: имя, подпись, масштаб.\ntype FieldMeta = core.FieldMeta\n`;

}

// ---------- проходы таймеров (@timer(#{ view, every, at })): domain/zz_timers.go ----------
{
  const runs = aggs.flatMap(([an, a]) => Object.entries<any>(a.commands).filter(([, c]) => c.timerRun).map(([cn, c]) => ({ an, cn, v: a.views[c.timerRun.view], ...c.timerRun })));
  if (runs.length) {
    const groups = new Map<string, typeof runs>();
    for (const r of runs) { const k = r.every === 'day' ? `day ${r.at ?? '00:05'}` : r.every; groups.set(k, [...(groups.get(k) ?? []), r]); }
    const dur = (hm: string) => { const [h, m] = hm.split(':').map(Number); return [h ? `${h} * time.Hour` : '', m ? `${m} * time.Minute` : ''].filter(Boolean).join(' + ') || '0'; };
    let g = `package domain\n\n// RunTimers — проходы команд-таймеров (@timer(#{ view, every })): каждой записи из представления «кому пора» — её\n` +
      `// команда от имени системы. Работает, пока не отменят ctx; loc — пояс проекта (проходы every: day — по нему).\n` +
      `// Запись, которую успели изменить, отказывает проверкой — это не сбой; прочие ошибки — в log, запись подождёт.\n` +
      `func RunTimers(ctx context.Context, svc *Service, loc *time.Location, log *slog.Logger) error {\n\treturn ${RT}.RunTimers(ctx, loc, log,\n`;
    for (const [k, rs] of groups) {
      const t = k === 'minute' ? 'Every: time.Minute' : k === 'hour' ? 'Every: time.Hour' : `Daily: true, At: ${dur(k.slice(4))}`;
      g += `\t\t${RT}.Timer{${t}, Run: func(ctx context.Context) {\n${rs.map(r => `\t\t\tTimer${r.an}${r.cn}(ctx, svc, log)\n`).join('')}\t\t}},\n`;
    }
    g += `\t)\n}\n`;
    // один проход — функцией: её зовут RunTimers и тесты
    // стираемая запись: команда — только той, что была в списке, а не занявшей её id
    for (const r of runs) g += `\n// Timer${r.an}${r.cn} — проход ${r.an}.${r.cn}: записи из ${r.view} (${r.every === 'day' ? `раз в день в ${r.at ?? '00:05'}` : r.every === 'hour' ? 'раз в час' : 'раз в минуту'}).\n` +
      `func Timer${r.an}${r.cn}(ctx context.Context, svc *Service, log *slog.Logger) {\n\t${RT}.EachRecord(ctx, log, ${q(`${r.an}.${r.cn}`)},\n` +
      `\t\tfunc() ([]*${r.an}, error) { return svc.${r.view}${r.v.page ? 'All' : ''}(ctx, ActorSystem, ${r.view}Input{}) },\n` +
      `\t\tfunc(x *${r.an}) error { _, err := svc.${r.cn}(ctx, ActorSystem, x.ID, ${r.cn}Input{}${erasable(ir).has(r.an) ? `, ${RT}.IfGeneration(x.RecordGeneration)` : ''}); return err })\n}\n`;
    files['domain/zz_timers.go'] = g;
  }
}

// ---------- запись + gofmt ----------
if (DRY) { console.log(probing() ? JSON.stringify({ ok: true }) : 'OK: генерация прошла без ошибок'); process.exit(0); }
// сгенерированное — в domain и его папках (пакеты агрегатов прежней модели — тоже): zz_* удаляются, пустые папки — тоже
const clean = (dir: string) => {
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    if (f.isDirectory() && dir === goPath('domain')) { clean(`${dir}/${f.name}`); if (!readdirSync(`${dir}/${f.name}`).length) rmSync(`${dir}/${f.name}`, { recursive: true }); }
    else if (f.name.startsWith('zz_')) rmSync(`${dir}/${f.name}`);
  }
};
for (const dir of [goPath('domain'), goPath('tests')]) clean(dir);

const KNOWN: Record<string, string> = {
  context: 'context', time: 'time', strconv: 'strconv', errors: 'errors', json: 'encoding/json', cmp: 'cmp', maps: 'maps', url: 'net/url', strings: 'strings', utf8: 'unicode/utf8', http: 'net/http', api: `${MOD}/api`, slices: 'slices', testing: 'testing', os: 'os', pg: `${MOD}/pg`,
  [RT]: `${RUNTIME}/${RT}`, domain: `${MOD}/domain`, slog: 'log/slog',
};
const tmpl = writeTemplates('tests', HEADER, { setup: POLICY ? '\tsvc.SetPolicy(specrt.AllowAll)\n' : '' });
const written = writeGo(Object.fromEntries(Object.entries(files).map(([p, b]) => [goPath(p), b])), HEADER, { known: KNOWN, own: [MOD, RUNTIME], extra: tmpl });
console.log(`Записано файлов: ${written.length}\n` + written.map(p => `  ${p}`).join('\n'));
