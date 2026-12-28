// Выборочный e2e против полного: в копию проекта вносится поломка, оба прогона идут на одном состоянии кода.
// Всё, что нашёл полный, должна найти выборка, иначе она должна сама расшириться до полного.
//   node scripts/affected-check.mjs [--jobs N] [--only имя,…] (имя* — по началу) [--out файл.json]
// Нужны Docker или SPEC_PG_URL и Go, для случаев «экраны» — Chrome и npm ci в examples/vetclinic/web. Проекты не меняются: копии — во временном каталоге.
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values: opt } = parseArgs({ options: { jobs: { type: 'string', default: '3' }, only: { type: 'string' }, out: { type: 'string' } } });
const TOOLS = resolve(import.meta.dirname, '..'), ROOT = resolve(TOOLS, '../..');
const VET = 'examples/vetclinic', LAB = 'tools/lab';
const swap = (file, a, b) => dir => { const p = join(dir, file), s = readFileSync(p, 'utf8'); if (s.split(a).length !== 2) throw new Error(`${file}: не одно вхождение «${a}»`); writeFileSync(p, s.replace(a, () => b)); };
// hits — полный прогон обязан найти поломку: иначе случай ничего не проверяет
const CASES = [
  { name: 'расчёт оплаты', edit: swap('tsp/invoice.tsp', '"coversRest ? self.remaining : input.amount"', '"input.amount"'), hits: true },
  { name: 'право участника', edit: swap('tsp/invoice.tsp', '@guard("insuranceCovers(self', '@guard("actor.role == \'Manager\'", NotClinicStaff)\n  @guard("insuranceCovers(self'), hits: true },
  { name: 'общее правило', edit: swap('tsp/invoice.tsp', '"actor.id in clinic.receptionistIds || actor.id in clinic.managerIds",', '"actor.id in clinic.managerIds",'), hits: true },
  { name: 'вычисляемое поле', edit: swap('tsp/invoice.tsp', '@derived("remaining", "self.total - self.paid"', '@derived("remaining", "self.total - self.paid - 1"'), hits: true },
  { name: 'гарантия записи', edit: swap('tsp/invoice.tsp', '"self.paid <= self.total")', '"self.paid < self.total")'), hits: true },
  { name: 'отбор представления', edit: swap('tsp/invoice.tsp', '"self.clinicId == input.clinicId && self.status in [\'Issued\', \'PartiallyPaid\']"', '"self.clinicId == input.clinicId && self.status in [\'Issued\']"'), hits: true },
  { name: 'состав события', edit: swap('tsp/invoice.tsp', '@eventField(PaymentReceived, "amount", "accepted")', '@eventField(PaymentReceived, "amount", "input.amount")'), hits: true },
  { name: 'чтение по id', edit: swap('tsp/pet.tsp', '"actor.role != \'Owner\' || self.ownerId == actor.id", "свой питомец"', '"true", "свой питомец"'), hits: true },
  { name: 'сценарий', edit: swap('spec/invoice.scenarios.yaml', 'paid: 1,\n          remaining: 229999,', 'paid: 1,\n          remaining: 229998,'), hits: true },
  { name: 'подпись', edit: swap('tsp/invoice.tsp', '@label("Принять оплату")', '@label("Оплата")') },
  { name: 'ручной код', project: LAB, edit: swap('go/impl/effects.go', '_ = in.Remark', 'panic("сбой " + in.Remark)'), gen: false, hits: true },
  { name: 'SQL', edit: dir => writeFileSync(join(dir, 'migrations/0099_limit.sql'), 'ALTER TABLE invoice ADD CONSTRAINT invoice_small CHECK (paid < 200000);\n'), gen: false, hits: true },
  { name: 'lab: вложенная команда', project: LAB, edit: swap('tsp/main.tsp', `@guard("added.status == 'Active'", UnitNotActive)`, `@guard("added.status != 'Active'", UnitNotActive)`), hits: true },
  { name: 'lab: правило', project: LAB, edit: swap('tsp/sim.tsp', '@rule("spare", "a.free - self.qty"', '@rule("spare", "a.free - self.qty + 5"'), hits: true },
  { name: 'lab: вычисляемое поле', project: LAB, edit: swap('tsp/label.tsp', `"self.name + ' (' + self.color + ')'"`, `"self.name + ' [' + self.color + ']'"`), hits: true },
  { name: 'lab: поиск по связи', project: LAB, edit: swap('tsp/main.tsp', "(self.note + ' ' + kase.title).lower()", 'self.note.lower()'), hits: true },
  // ui — оба прогона через экраны: Chrome и зависимости web/ обязательны
  { name: 'экраны: общее правило', ui: true, edit: swap('tsp/invoice.tsp', '"actor.id in clinic.receptionistIds || actor.id in clinic.managerIds",', '"actor.id in clinic.managerIds",'), hits: true },
  { name: 'экраны: расчёт оплаты', ui: true, edit: swap('tsp/invoice.tsp', '"coversRest ? self.remaining : input.amount"', '"input.amount"'), hits: true },
  { name: 'экраны: сценарий', ui: true, edit: swap('spec/invoice.scenarios.yaml', 'paid: 1,\n          remaining: 229999,', 'paid: 1,\n          remaining: 229998,'), hits: true },
  { name: 'экраны: код экрана', ui: true, gen: false, edit: swap('web/src/pages/Invoices.tsx', "replace(',', '.')) * 100)", "replace(',', '.')) * 10)"), hits: true },
  { name: 'экраны: адаптер', ui: true, gen: false, edit: swap('web/e2e/scenarios.ts', "rub(want.remaining)), () => text(page, 'tbody tr td:nth-child(6)')", "rub(want.remaining)), () => text(page, 'tbody tr td:nth-child(4)')"), hits: true },
  { name: 'экраны: подпись', ui: true, edit: swap('tsp/invoice.tsp', '@label("Принять оплату")', '@label("Оплата")') },
];
// тесты Go вместо сервера: ручной тест и его данные — часть прогона; каждый случай — во всех режимах --tests
const goTest = (body, imports = '\t"testing"') => `package tests\n\nimport (\n${imports}\n)\n\nfunc TestManualReview(t *testing.T) {\n${body}\n}\n`;
const write = (file, body) => dir => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), body); };
const all = (...xs) => dir => xs.forEach(f => f(dir));
const READS = goTest('\tif b, _ := os.ReadFile("testdata/want.txt"); string(b) != "ok" {\n\t\tt.Fatal(string(b))\n\t}', '\t"os"\n\t"testing"');
const DATA = 'go/tests/testdata/want.txt', MANUAL = 'go/tests/manual_test.go';
for (const mode of ['memory', 'http', 'postgres', 'postgres-http']) CASES.push(
  { name: `тесты ${mode}: новый ручной`, tests: mode, gen: false, edit: write(MANUAL, goTest('\tt.Fatal("review control")')), hits: true },
  { name: `тесты ${mode}: данные ручного`, tests: mode, gen: false, before: all(write(MANUAL, READS), write(DATA, 'ok')), edit: write(DATA, 'другое'), hits: true },
  { name: `тесты ${mode}: модель при сломанном ручном`, tests: mode, before: all(write(MANUAL, READS), write(DATA, 'другое')), edit: swap('tsp/invoice.tsp', '"coversRest ? self.remaining : input.amount"', '"input.amount"'), hits: true },
);
const only = opt.only?.split(',');
const cases = CASES.filter(c => !only || only.some(x => x.endsWith('*') ? c.name.startsWith(x.slice(0, -1)) : x === c.name));

const run = (cwd, cmd, args) => new Promise(done => {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, SPEC_TOOLS: TOOLS, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@invalid' } });
  let out = '', err = ''; p.stdout.setEncoding('utf8').on('data', b => { out += b; }); p.stderr.setEncoding('utf8').on('data', b => { err += b; });
  p.on('close', code => done({ code, out, err }));
});
const must = async (...a) => { const r = await run(...a); if (r.code) throw new Error(`${a[1]} ${a[2].join(' ')}: код ${r.code}\n${(r.err + r.out).slice(-1500)}`); return r; };
const e2e = async (dir, ...args) => {
  const began = Date.now(), r = await run(dir, process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'e2e', '--json', ...args]);
  let doc; try { doc = JSON.parse(r.out); } catch { throw new Error(`e2e ${args.join(' ')}: ${(r.err + r.out).slice(-1500)}`); }
  if (!doc.result) throw new Error(`e2e ${args.join(' ')}: ${doc.diagnostics.map(d => d.message).join('; ')}`);
  return { result: doc.result, seconds: Math.round((Date.now() - began) / 1000) };
};
// вместе с тестами пакета, которые к сценариям не привязаны
const bad = r => [...(r.scenarios ?? []).filter(s => ['failed', 'error'].includes(s.status)).map(s => s.id), ...(r.tests ?? []).filter(x => x.status === 'failed').map(x => `тест ${x.check}`)];

async function check(c) {
  const project = c.project ?? VET, src = join(ROOT, project), dir = realpathSync(mkdtempSync(join(tmpdir(), 'specscript-affected-')));
  try {
    cpSync(src, dir, { recursive: true, filter: p => !/\/(node_modules|dist|test-results)(\/|$)/.test(p.slice(src.length)) });
    symlinkSync(realpathSync(join(src, 'node_modules')), join(dir, 'node_modules'), 'dir');
    if (c.ui) symlinkSync(realpathSync(join(src, 'web/node_modules')), join(dir, 'web/node_modules'), 'dir');
    writeFileSync(join(dir, '.gitignore'), 'node_modules\ndist\n');
    const mod = join(dir, 'go/go.mod');
    writeFileSync(mod, readFileSync(mod, 'utf8').replace(/^replace specdev\/specscript(\/\w+|) => .*$/gm, (_, sub) => `replace specdev/specscript${sub} => ${join(TOOLS, 'runtime')}${sub}`));
    c.before?.(dir);
    for (const a of [['init', '-q'], ['add', '-A'], ['commit', '-qm', 'база']]) await must(dir, 'git', a);
    c.edit(dir);
    if (c.gen !== false) await must(dir, process.execPath, [join(TOOLS, 'bin/specscript.ts'), 'gen']);
    if (c.ui) await must(join(dir, 'web'), 'npm', ['run', 'build']);
    const ui = c.ui ? ['--ui', 'web/e2e/scenarios.ts'] : c.tests ? ['--tests', c.tests] : [];
    const part = await e2e(dir, ...ui, '--affected', '--base', 'HEAD'), plan = part.result.affected ?? part.result.selection.affected;
    const full = await e2e(dir, ...ui), found = bad(full.result), caught = bad(part.result), missed = found.filter(id => !caught.includes(id));
    const problem = missed.length ? `выборка пропустила: ${missed.join(', ')}` : c.hits && !found.length ? 'полный прогон поломку не нашёл: случай ничего не проверяет' : undefined;
    return { name: c.name, status: plan.status, ...(plan.full.length && { why: plan.full }), selected: plan.status === 'full' ? full.result.selection && full.result.scenarios.length : plan.scenarios.length,
      total: full.result.scenarios.length, found: found.length, caught: caught.length, seconds: { full: full.seconds, affected: part.seconds }, ...(problem && { problem }) };
  } catch (e) { return { name: c.name, problem: e.message }; } finally { rmSync(dir, { recursive: true, force: true }); }
}

const results = [], queue = [...cases];
await Promise.all(Array.from({ length: Math.min(+opt.jobs, cases.length) }, async () => {
  for (let c; (c = queue.shift());) {
    const r = await check(c); results.push(r);
    console.log(r.problem ? `✖ ${r.name}: ${r.problem}` : `✔ ${r.name}: ${r.status === 'full' ? 'расширен до полного' : `выбрано ${r.selected} из ${r.total}`}; падений у полного ${r.found}, у выборки ${r.caught}; ${r.seconds.full} с и ${r.seconds.affected} с`);
  }
}));
if (opt.out) writeFileSync(opt.out, JSON.stringify(cases.map(c => results.find(r => r.name === c.name)), null, 2) + '\n');
if (results.some(r => r.problem)) process.exitCode = 1;
