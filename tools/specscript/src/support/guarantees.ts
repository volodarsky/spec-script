// Гарантии, которые одной моделью и одним ответом не проверить: доставка, миграции, одновременные команды. За каждой — настоящий тест;
// broken — поломка кода, которую он обязан заметить (node scripts/support.ts --guarantees --broken — в копии репозитория).
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from 'node:test';

type Need = 'Go' | 'Postgres' | 'Kafka' | 'теги выпусков';
export type Guarantee = { id: string; area: 'Доставка' | 'Миграции' | 'Одновременность'; what: string; needs: Need[];
  file: string; test: string;   // путь от tools/specscript; имя теста целиком (у node --test) или функция Go
  broken?: { what: string; file: string; from: string; to: string; says: RegExp }[] };   // says — что обязан сказать тест: сбой стенда поломкой не считается
export const GUARANTEES: Guarantee[] = [
  { id: 'path', area: 'Доставка', what: 'событие доходит до команды другого сервиса один раз; остановка, повтор темы и обновление версий эффекта не меняют', needs: ['Go', 'Postgres', 'Kafka'],
    file: 'src/e2e-services.test.ts', test: 'путь события, отказ, остановка, повтор темы и обновление версий; прогон убирает за собой',
    broken: [{ what: 'событие не отправлено', file: 'runtime/kafkart/kafka.go', from: 'func (p *Publisher) Publish(ctx context.Context, events []specrt.Envelope) error {\n', to: 'func (p *Publisher) Publish(ctx context.Context, events []specrt.Envelope) error {\n\tevents = nil\n', says: /последняя подтверждённая стадия: outbox billing/ }] },
  { id: 'senders', area: 'Доставка', what: 'у двух отправителей номера совпали — не теряется ни одно событие', needs: ['Go', 'Postgres', 'Kafka'],
    file: 'src/two-services.test.ts', test: 'два отправителя с одинаковыми номерами: не теряется ни один платёж, повтор каждого узнаётся',
    broken: [{ what: 'отправитель не различается', file: 'runtime/kafkart/consume.go', from: 'messageKey(c.Name, "event", source, id)', to: 'messageKey(c.Name, "event", "", id)', says: /New [12]\b/ }] },
  { id: 'upgrade', area: 'Доставка', what: 'получатель обновлён с прежнего выпуска: спорное сообщение отложено, решение человека остаётся; остановка между записью и закреплением места', needs: ['Go', 'Postgres', 'Kafka', 'теги выпусков'],
    file: 'src/e2e-services.test.ts', test: 'сервис прежней версии SpecScript обновлён: повтор темы спорен, решение остаётся; остановка между записью команды и закреплением места',
    broken: [{ what: 'решение не записано', file: 'runtime/specrt/journal.go', from: '\treturn &e, j.Add(ctx, JournalEntry{ActorID: actorID', to: '\treturn &e, func(context.Context, JournalEntry) error { return nil }(ctx, JournalEntry{ActorID: actorID', says: /ожидалось признанных повторов 1, было 0|команда выполнена 2 раза/ },
      { what: 'повтор не узнаётся', file: 'runtime/specrt/journal.go', from: '\tknown := KnownKeys(ctx, k.key)\n', to: '\tknown := KnownKeys(ctx, k.key)[:0]\n', says: /сообщения с отказом RepeatUnclear нет/ }] },
  { id: 'race', area: 'Доставка', what: 'одно сообщение доставлено двоим сразу — выполнение и решение одни', needs: ['Go', 'Postgres'],
    file: 'src/repeat-race.test.ts', test: 'две доставки одного сообщения: эффект один, решение одно' },
  { id: 'order', area: 'Доставка', what: 'порядок обновления сервисов, названный routes, подтверждается на брокере', needs: ['Go', 'Postgres', 'Kafka'],
    file: 'src/two-services.test.ts', test: 'обновление сообщения: порядок по контрактам — тот же, что на брокере; прежнее сообщение новый получатель откладывает, эффект один' },
  { id: 'schema', area: 'Миграции', what: 'схема из миграций — та же, что из модели', needs: ['Go', 'Postgres'], file: '../lab/go/pg/zz_migrate_test.go', test: 'TestMigrationsMatchModel' },
  { id: 'missed', area: 'Миграции', what: 'пропущенная миграция, снятая блокировка, потерянное событие замечены проверками проекта', needs: ['Go', 'Postgres'], file: 'src/controls.test.ts', test: 'каждую поломку замечает своя проверка, исправный проект проходит все' },
  { id: 'locks', area: 'Одновременность', what: 'команда читает изменяемую запись под блокировкой', needs: ['Go', 'Postgres'], file: '../lab/go/pg/zz_lock_test.go', test: 'TestGetLocks' },
  { id: 'hold', area: 'Одновременность', what: 'держатели записи (`@hold`) не отодвигают ту команду, что пришла её менять', needs: ['Go', 'Postgres'], file: '../lab/go/tests/hold_test.go', test: 'TestHoldQueue' },
  { id: 'stale', area: 'Одновременность', what: 'решение по устаревшим данным: анализ называет пару команд, общая блокировка пропускает одну', needs: ['Go', 'Postgres'], file: 'src/transactions.test.ts', test: 'решение по устаревшему: анализ называет пару; на Postgres обе команды проходят, а с общей блокировкой — одна' },
];
export type Verdict = { id: string; status: 'ok' | 'defect' | 'skipped'; note?: string; text?: string };
const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** Тест есть в своём файле ровно один раз; иначе таблица ссылается в пустоту. */
export const missing = (all = GUARANTEES) => all.filter(g => readFileSync(join(TOOLS, g.file), 'utf8').split(g.file.endsWith('.go') ? `func ${g.test}(` : `'${g.test}'`).length !== 2).map(g => `${g.id}: в ${g.file} нет теста «${g.test}»`);

type Seen = Omit<Verdict, 'id'>;   // text — ответ теста целиком, note — его начало
const deep = (e: any): string => { for (; e?.cause instanceof Error;) e = e.cause; return String(e?.message ?? e); };
const failed = (text: string, note = text.split('\n').slice(0, 6).join(' ').slice(0, 400)): Seen => ({ status: 'defect', note, text });
/** Тесты одного файла за один запуск: имя → итог. Пропуск — с причиной, которую назвал сам тест. */
function nodeTests(tools: string, file: string, names: string[], env: NodeJS.ProcessEnv): Promise<Map<string, Seen>> {
  return new Promise((ok, no) => {
    const out = new Map<string, Seen>(), at = (d: any, s: Seen) => { if (names.includes(d.name)) out.set(d.name, s); };
    const s = run({ files: [join(tools, file)], cwd: tools, env, testNamePatterns: names.map(n => new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)) } as any);
    s.on('test:pass', (d: any) => at(d, d.skip !== undefined ? { status: 'skipped', note: String(d.skip) } : { status: 'ok' }));
    s.on('test:fail', (d: any) => at(d, failed(deep(d.details?.error))));
    s.on('error', no); s.on('end', () => ok(out)); s.resume();
  });
}
const goTest = (path: string, name: string, env: NodeJS.ProcessEnv) => new Promise<Seen>(ok => {
  const p = spawn('go', ['test', '-count=1', '-v', '-run', `^${name}$`, '.'], { cwd: dirname(path), env });
  let out = '';
  for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', x => { out += x; });
  p.on('error', e => ok({ status: 'skipped', note: e.message }));
  p.on('close', code => ok(code === 0 && out.includes(`--- PASS: ${name} `) ? { status: 'ok' } : out.includes(`--- SKIP: ${name} `) ? { status: 'skipped', note: /\.go:\d+: (.*)/.exec(out)?.[1] ?? 'пропущен' } : failed(out, out.trim().slice(-400))));
});
/** Файлы — по два сразу, у каждого своя база: иначе прогоны чистили бы её друг другу. */
export async function verdicts(list: Guarantee[], tools = TOOLS, mark = 'g'): Promise<Verdict[]> {
  const files = [...new Set(list.map(g => g.file))], seen = new Map<string, Seen>();
  const one = async (file: string, n: number) => {
    const suffix = `_${mark}${n}`, pg = join(tools, 'scripts/pg.sh'), known = process.env.SPEC_PG_URL, env: NodeJS.ProcessEnv = { ...process.env, SPEC_PG_SUFFIX: suffix };
    if (known) env.SPEC_PG_URL = execFileSync(pg, { cwd: tools, env, encoding: 'utf8' }).trim();
    try {
      const mine = list.filter(g => g.file === file);
      if (file.endsWith('.go')) for (const g of mine) seen.set(g.id, await goTest(join(tools, file), g.test, env));
      else { const got = await nodeTests(tools, file, mine.map(g => g.test), env); for (const g of mine) seen.set(g.id, got.get(g.test) ?? { status: 'defect', note: 'тест не исполнился' }); }
    } finally { if (known) execFileSync(pg, ['drop', tools], { cwd: tools, env, stdio: 'ignore' }); }
  };
  const queue = files.entries();
  await Promise.all([0, 1].map(async () => { for (const [n, file] of queue) await one(file, n); }));
  return list.map(g => ({ id: g.id, ...seen.get(g.id)! }));
}
/** Поломка в копии репозитория: тест обязан упасть и назвать её (says); упал по другой причине — не замечено. */
export async function caught(root: string, g: Guarantee, n: number): Promise<Verdict & { named: boolean }> {
  const b = g.broken![n], repo = join(root, `${g.id}-${n}`), tools = join(repo, 'tools/specscript');
  execFileSync('git', ['clone', '-q', '--shared', join(TOOLS, '../..'), repo]);
  // правки рабочей копии — тоже, но без установленных пакетов
  rmSync(tools, { recursive: true }); mkdirSync(tools);
  cpSync(TOOLS, tools, { recursive: true, verbatimSymlinks: true, filter: p => !/\/(node_modules|dist)$/.test(p) });
  symlinkSync(join(TOOLS, 'node_modules'), join(tools, 'node_modules'), 'dir');
  const path = join(tools, b.file), text = readFileSync(path, 'utf8');
  if (text.split(b.from).length !== 2) throw new Error(`${g.id}: «${b.from.trim()}» должно встретиться в ${b.file} один раз`);
  writeFileSync(path, text.replace(b.from, () => b.to));
  const [v] = await verdicts([g], tools, `b_${g.id}_${n}_`);
  return { ...v, named: v.status === 'defect' && b.says.test(v.text ?? '') };
}
const cell = (g: Guarantee) => `| ${g.what} | ${g.needs.join(', ')} | \`${g.file.replace('../lab', 'tools/lab')}\`${g.file.endsWith('.go') ? `, \`${g.test}\`` : ` — «${g.test.split(/[:;]/)[0]}…»`} | ${g.broken?.map(b => b.what).join('; ') ?? '—'} |`;
export const guaranteeTable = () => ['Доставка', 'Миграции', 'Одновременность'].map(a => `**${a}**\n\n| Гарантия | Нужно | Тест | Поломки, которые он ловит |\n|---|---|---|---|\n${GUARANTEES.filter(g => g.area === a).map(cell).join('\n')}`).join('\n\n');
