// Большая синтетическая модель (K0.3 плана application) и цена работы с ней. Из tools/specscript:
//   node scripts/big-model.ts [--aggregates 70] [--seed 1] [--out <новый каталог>] [--steps ir,check,render,gen,build] [--json <файл>]
// По умолчанию — 70 агрегатов, 300 команд, 100 обработчиков, 2000 сценариев; один seed — один и тот же проект до байта.
// Проект — во временном каталоге (с --out остаётся). Шаги идут по очереди: время, память процесса, размер результата.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const TOOLS = resolve(import.meta.dirname, '..');

// Агрегат — документ с ходом согласования: заводит автор, проверяет и утверждает руководитель; ссылается на соседей.
// первые три есть у всех: без них не дойти до «утверждён» и «в архиве»
const EXTRA = ['Submit', 'Approve', 'Archive', 'Edit', 'Reject'];
export function bigModel(aggregates = 70, seed = 1): Record<string, string> {
  let s = seed >>> 0;
  const rnd = (n: number) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor((s / 2 ** 32) * n); };
  const files: Record<string, string> = {}, name = (i: number) => `Doc${String(i).padStart(2, '0')}`, handlers: string[] = [], subscribers: string[] = [], groups = Math.ceil(aggregates / 10);
  const commandsWanted = Math.round((aggregates * 300) / 70), handlersWanted = Math.round((aggregates * 100) / 70), scenariosWanted = Math.round((aggregates * 2000) / 70);
  let commandsLeft = commandsWanted, scenariosLeft = scenariosWanted;
  for (let i = 0; i < aggregates; i++) {
    const D = name(i), left = aggregates - i, own = Math.max(4, Math.min(6, Math.round(commandsLeft / left)));
    commandsLeft -= own;
    const cmds = EXTRA.slice(0, own - 1), refs = i ? [...new Set([rnd(i), rnd(i)])] : [];
    const field = (r: number) => `link${r}`, limit = 100 + rnd(900) * 10;
    const emits = (e: string) => `  @emits(${D}${e})\n`;
    const body: Record<string, string> = {
      Edit: `  @label("Изменить") @by(Actor.Author) @from(${D}Status.Draft)
  @forbidden(${D}Status.Review, ${D}Locked) @forbidden(${D}Status.Approved, ${D}Locked)
  @keepStatus @guard("self.authorId == actor.id", ${D}NotYours) @effect("title", "input.title") @effect("amount", "input.amount")
  Edit${D}(@trim @nonEmpty(${D}TitleEmpty) title: string, @atLeast(1, ${D}AmountInvalid) @atMost(${limit}, ${D}AmountInvalid) amount: int64): void;\n`,
      Submit: `  @label("Отправить на проверку") @by(Actor.Author) @from(${D}Status.Draft)
  @forbidden(${D}Status.Review, ${D}Locked) @forbidden(${D}Status.Approved, ${D}Locked)
  @guard("self.authorId == actor.id", ${D}NotYours) @to(${D}Status.Review)\n${emits('Submitted')}  Submit${D}(): void;\n`,
      Approve: `  @label("Утвердить") @by(Actor.Manager) @from(${D}Status.Review)
  @forbidden(${D}Status.Draft, ${D}NotSubmitted) @forbidden(${D}Status.Approved, ${D}Locked)
${refs.length ? `  @guard("${field(refs[0])}.status == 'Approved'", ${D}LinkNotApproved)\n` : ''}  @to(${D}Status.Approved) @effect("approvedAt", "now")\n${emits('Approved')}  Approve${D}(): void;\n`,
      Reject: `  @label("Вернуть") @by(Actor.Manager) @from(${D}Status.Review)
  @forbidden(${D}Status.Draft, ${D}NotSubmitted) @forbidden(${D}Status.Approved, ${D}Locked)
  @to(${D}Status.Draft) @effect("note", "input.note")
  Reject${D}(@trim @nonEmpty(${D}TitleEmpty) note: string): void;\n`,
      Archive: `  @label("В архив") @by(Actor.Manager) @from(${D}Status.Draft, ${D}Status.Approved)
  @forbidden(${D}Status.Review, ${D}Locked) @to(${D}Status.Archived)
  Archive${D}(): void;\n`,
    };
    files[`tsp/${D.toLowerCase()}.tsp`] = `import "@specdev/specscript";
using SpecScript;
namespace Big;

@label("Статус документа ${i}")
enum ${D}Status { @label("черновик") Draft, @label("на проверке") Review, @label("утверждён") Approved, @label("в архиве") Archived }

/** Документ ${i}: черновик → проверка → утверждён; из архива не возвращается. */
@label("Документ ${i}")
@aggregate @initial(${D}Status.Draft) @terminal(${D}Status.Archived) @terminalError(${D}Closed)
@readBy(Actor.Author, Actor.Manager)
@sample(#{ id: "${D.toLowerCase()}_1", title: "Документ", amount: 50, authorId: "a-1"${refs.map(r => `, ${field(r)}Id: "${name(r).toLowerCase()}_1"`).join('')} })
@sampleFor(${D}Status.Approved, #{ approvedAt: "2026-11-01T09:00:00Z" })
model ${D} {
  @label("документ") id: string;
  @label("статус") @status status: ${D}Status;
  @label("название") title: string;
  @label("сумма") amount: int64;
  @label("автор") authorId: string;
  @label("замечание") note?: string;
  @label("утверждён в") approvedAt?: utcDateTime;
${refs.map(r => `  @label("документ ${r}") @ref(${name(r)}, "${field(r)}") ${field(r)}Id: string;\n`).join('')}}
/** Документ в архиве. */
@error model ${D}Closed {}
/** Документ уже на проверке или утверждён. */
@error model ${D}Locked {}
/** Чужой документ. */
@error model ${D}NotYours {}
/** Название или замечание не указано. */
@error model ${D}TitleEmpty {}
/** Сумма вне допустимого. */
@error model ${D}AmountInvalid {}
/** Документ ещё не отправлен на проверку. */
@error model ${D}NotSubmitted {}
/** Связанный документ не утверждён. */
@error model ${D}LinkNotApproved {}

@commands(${D})
interface ${D}Commands {
  @label("Завести") @by(Actor.Author) @factory(#{})
  @branch(#{ set: #{ title: "input.title", amount: "input.amount", authorId: "actor.id"${refs.map(r => `, ${field(r)}Id: "input.${field(r)}Id"`).join('')} }, emits: #["${D}Created"] })
  Create${D}(@trim @nonEmpty(${D}TitleEmpty) title: string, @atLeast(1, ${D}AmountInvalid) @atMost(${limit}, ${D}AmountInvalid) amount: int64${refs.map(r => `, @ref(${name(r)}, "${field(r)}") ${field(r)}Id: string`).join('')}): void;

${cmds.map(c => body[c]).join('\n')}}

@views(${D})
interface ${D}Views {
  /** Свои документы: автору — его, руководителю — все. */
  @label("Документы ${i}") @by(Actor.Author, Actor.Manager)
  @filter("actor.role == 'Manager' || self.authorId == actor.id") @orderBy("title")
  My${D}(): ${D}[];
}
@event @label("Документ ${i} заведён") model ${D}Created { ${D[0].toLowerCase() + D.slice(1)}Id: string; authorId: string; }
${cmds.includes('Submit') ? `@event @label("Документ ${i} на проверке") model ${D}Submitted { ${D[0].toLowerCase() + D.slice(1)}Id: string; authorId: string; }\n` : ''}${cmds.includes('Approve') ? `@event @label("Документ ${i} утверждён") @notify(#{ to: "event.authorId", text: "'Документ утверждён'" }) model ${D}Approved { ${D[0].toLowerCase() + D.slice(1)}Id: string; authorId: string; }\n` : ''}`;
    for (const e of ['Created', ...(cmds.includes('Submit') ? ['Submitted'] : [])]) if (handlers.length < handlersWanted) { subscribers.push(`\t\t${D}${e}: []func(context.Context, domain.${D}${e}) error{func(context.Context, domain.${D}${e}) error { return nil }},\n`); handlers.push(`  - { on: ${D}${e}, file: go/impl/handlers.go, note: "передаёт документ ${i} во внешнюю систему" }`); }

    // сценарии: сначала успех и отказы каждой команды, остаток — разные суммы при создании
    const mine = Math.round(scenariosLeft / left), out: string[] = [], id = `${D.toLowerCase()}_1`;
    scenariosLeft -= mine;
    const links = refs.map(r => `, ${name(r)}: { status: Approved }`).join('');
    const add = (key: string, title: string, given: string, when: string, by: string, then: string) => out.push(`  - id: ${D.toLowerCase()}/${key}\n    section: flow\n    title: "${title}"\n    given: { ${given} }\n    when: { ${when}, by: ${by} }\n    then: ${then}\n`);
    const self = (st: string) => `${D}: { status: ${st} }${links}`, error = (x: string) => `{ error: ${D}${x} }`;
    const create = (amount: number) => `Create${D}: { title: Акт, amount: ${amount}${refs.map(r => `, ${field(r)}Id: ${name(r).toLowerCase()}_1`).join('')} }`, linksOnly = links.slice(2);
    const created = (n: number) => `{ created: { ${D}: { status: Draft, amount: ${n} } }, events: [${D}Created] }`;
    const A = 'Author, as: a-1', M = 'Manager, as: m-1', to: Record<string, () => void> = {
      Edit: () => { const w = (n: number) => `Edit${D}: { title: Новое, amount: ${n} }`; add('edit', 'Автор меняет черновик', self('Draft'), w(limit), A, `{ ${D}: { title: Новое, amount: ${limit} }, events: [] }`); add('edit-foreign', 'Чужой черновик не изменить', self('Draft'), w(5), 'Author, as: a-2', error('NotYours')); for (const st of ['Review', 'Approved']) add(`edit-${st.toLowerCase()}`, `Не черновик не изменить: ${st}`, self(st), w(5), A, error('Locked')); add('edit-archived', 'Архивный не изменить', self('Archived'), w(5), A, error('Closed')); },
      Submit: () => { const w = `Submit${D}: {}`; add('submit', 'Автор отправляет на проверку', self('Draft'), w, A, `{ ${D}: { status: Review }, events: [${D}Submitted] }`); add('submit-foreign', 'Чужой не отправить', self('Draft'), w, 'Author, as: a-2', error('NotYours')); for (const st of ['Review', 'Approved']) add(`submit-${st.toLowerCase()}`, `Повторно не отправить: ${st}`, self(st), w, A, error('Locked')); add('submit-archived', 'Архивный не отправить', self('Archived'), w, A, error('Closed')); },
      Approve: () => { const w = `Approve${D}: {}`; add('approve', 'Руководитель утверждает', self('Review'), w, M, `{ ${D}: { status: Approved }, events: [${D}Approved] }`); if (refs.length) add('approve-link', 'Связанный документ не утверждён', self('Review').replace(`${name(refs[0])}: { status: Approved }`, `${name(refs[0])}: { status: Draft }`), w, M, error('LinkNotApproved')); add('approve-draft', 'Черновик не утвердить', self('Draft'), w, M, error('NotSubmitted')); add('approve-approved', 'Утверждённый не утвердить', self('Approved'), w, M, error('Locked')); add('approve-archived', 'Архивный не утвердить', self('Archived'), w, M, error('Closed')); },
      Reject: () => { const w = `Reject${D}: { note: Исправить }`; add('reject', 'Руководитель возвращает', self('Review'), w, M, `{ ${D}: { status: Draft, note: Исправить }, events: [] }`); add('reject-draft', 'Черновик не вернуть', self('Draft'), w, M, error('NotSubmitted')); add('reject-approved', 'Утверждённый не вернуть', self('Approved'), w, M, error('Locked')); add('reject-archived', 'Архивный не вернуть', self('Archived'), w, M, error('Closed')); },
      Archive: () => { const w = `Archive${D}: {}`; for (const st of ['Draft', 'Approved']) add(`archive-${st.toLowerCase()}`, `В архив: ${st}`, self(st), w, M, `{ ${D}: { status: Archived }, events: [] }`); add('archive-review', 'С проверки в архив не убрать', self('Review'), w, M, error('Locked')); add('archive-archived', 'Второй раз в архив не убрать', self('Archived'), w, M, error('Closed')); },
    };
    add('create', 'Автор заводит документ', linksOnly, create(limit), A, created(limit));
    add('create-too-big', 'Сумма больше допустимой', linksOnly, create(limit + 1), A, error('AmountInvalid'));
    for (const c of cmds) to[c]?.();
    for (let n = 1; out.length < mine; n++) add(`create-${n}`, `Документ на сумму ${n}`, linksOnly, create(n), A, created(n));
    files[`spec/${D.toLowerCase()}.scenarios.yaml`] = `title: "Документ ${i}"\nsections: { flow: { title: "Ход документа ${i}" } }\nscenarios:\n${out.slice(0, mine).join('')}`;
  }
  files['tsp/main.tsp'] = `import "@specdev/specscript";\n${Array.from({ length: aggregates }, (_, i) => `import "./${name(i).toLowerCase()}.tsp";\n`).join('')}using SpecScript;\n/** Синтетическая модель для замеров. */\nnamespace Big;\n@label("Роль") enum Actor { @label("автор") Author, @label("руководитель") Manager, @label("система") System }\n`;
  const range = (g: number) => Array.from({ length: Math.min(10, aggregates - g * 10) }, (_, k) => name(g * 10 + k));
  files['profile.yaml'] = `project: { name: big, module: specdev/big, model: tsp/main.tsp, timezone: Europe/Moscow }
storage: { kind: postgres }
api: { kind: http, allowed: true }
render: { html: true }
contexts:
${Array.from({ length: groups }, (_, g) => `  Part${g}: { aggregates: [${range(g).join(', ')}]${g ? `, allow: { ${Array.from({ length: g }, (_, x) => `Part${x}: [ref, read]`).join(', ')} }` : ''} }\n`).join('')}handlers:\n${handlers.join('\n')}\n`;
  files['go/impl/handlers.go'] = `package impl

import (
	"context"

	"specdev/big/domain"
)

// Subscribers — обработчики событий: в замере ничего не делают.
func Subscribers() domain.Subscribers {
	return domain.Subscribers{
${subscribers.join('')}	}
}
`;
  files['go/go.mod'] = `module specdev/big\n\ngo 1.27\n\nrequire specdev/specscript v0.0.0\n\nreplace specdev/specscript => ../node_modules/@specdev/specscript/runtime\n`;
  files['package.json'] = '{ "name": "big", "private": true, "type": "module" }\n';
  return files;
}

const size = (dir: string, want: (p: string) => boolean): number => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).reduce((n, e) => { const p = join(dir, e.name); return n + (e.name === 'node_modules' ? 0 : e.isDirectory() ? size(p, want) : want(p) ? statSync(p).size : 0); }, 0) : 0);

if (process.argv[1] === import.meta.filename) {
  const { values: o } = parseArgs({ options: { aggregates: { type: 'string', default: '70' }, seed: { type: 'string', default: '1' }, out: { type: 'string' }, steps: { type: 'string', default: 'ir,check,render,gen,build' }, json: { type: 'string' } } });
  const n = Number(o.aggregates), seed = Number(o.seed);
  if (!Number.isInteger(n) || n < 1 || n > 100 || !Number.isInteger(seed)) { console.error('✖ --aggregates — от 1 до 100, --seed — целое'); process.exit(2); }
  if (o.out && existsSync(o.out)) { console.error(`✖ --out ${o.out}: каталог уже есть, нужен новый`); process.exit(2); }
  const dir = o.out ? resolve(o.out) : mkdtempSync(join(tmpdir(), 'specscript-big-')), files = bigModel(n, seed);
  try {
    for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), text); }
    mkdirSync(join(dir, 'node_modules/@specdev'), { recursive: true }); symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
    symlinkSync(join(TOOLS, 'node_modules/@typespec'), join(dir, 'node_modules/@typespec'), 'dir');
    const all = Object.values(files).join('\n'), count = (re: RegExp) => (all.match(re) ?? []).length;
    const model = { aggregates: n, commands: count(/^  (?:.*\) )?(?:Create|Edit|Submit|Approve|Reject|Archive)Doc\d+\(/gm), scenarios: count(/^  - id: /gm), handlers: count(/^  - \{ on: /gm), seed, hash: createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16) };
    console.log(`${cpus()[0].model}, Node ${process.version}; модель: ${JSON.stringify(model)}`);
    const steps: Record<string, [string, string[], string, () => number]> = {
      ir: ['ir', [], 'IR', () => size(join(dir, 'out'), p => p.endsWith('model.ir.json'))],
      check: ['check', [], 'IR', () => size(join(dir, 'out'), p => p.endsWith('model.ir.json'))],
      render: ['render', [], 'книга HTML', () => size(join(dir, 'out/html'), () => true)],
      gen: ['gen', [], 'Go', () => size(join(dir, 'go'), p => p.endsWith('.go'))],
      build: ['', ['build', './...'], 'Go', () => size(join(dir, 'go'), p => p.endsWith('.go'))],
    };
    const rows = [];
    for (const id of o.steps.split(',')) {
      const step = steps[id];
      if (!step) throw new Error(`шага ${id} нет: ${Object.keys(steps).join(', ')}`);
      if (id === 'build') { const t = spawnSync('go', ['mod', 'tidy'], { cwd: join(dir, 'go'), encoding: 'utf8' }); if (t.status) throw new Error(`go mod tidy: ${t.stderr.slice(-800)}`); }
      const cmd = id === 'build' ? ['go', ...step[1]] : [process.execPath, join(TOOLS, 'bin/specscript.ts'), step[0], ...step[1]];
      const from = performance.now(), r = spawnSync('/usr/bin/time', [process.platform === 'darwin' ? '-l' : '-v', ...cmd], { cwd: id === 'build' ? join(dir, 'go') : dir, encoding: 'utf8', maxBuffer: 1 << 30 }), ms = Math.round(performance.now() - from);
      if (r.status) throw new Error(`${id}: код ${r.status}\n${(r.stdout + r.stderr).split('\n').filter(l => /✖|error:|\.go:\d/.test(l)).slice(0, 15).join('\n')}`);
      const rss = /(\d+)\s+maximum resident/.exec(r.stderr)?.[1] ?? /Maximum resident.*: (\d+)/.exec(r.stderr)?.[1] ?? '0';
      const row = { step: id, ms, rssMB: Math.round(Number(rss) / (process.platform === 'darwin' ? 1 << 20 : 1 << 10)), what: step[2], sizeKB: Math.round(step[3]() / 1024) };
      rows.push(row); console.log(`${id}\t${(ms / 1000).toFixed(1)} с\tпамять ${row.rssMB} МБ\t${row.what} ${row.sizeKB} КБ`);
    }
    if (o.json) writeFileSync(o.json, JSON.stringify({ machine: cpus()[0].model, model, rows }, null, 1) + '\n');
    if (o.out) console.log(`проект: ${dir}`);
  } catch (e: any) { console.error(`✖ ${e.message}`); process.exitCode = 1; } finally { if (!o.out) rmSync(dir, { recursive: true, force: true }); }
}
