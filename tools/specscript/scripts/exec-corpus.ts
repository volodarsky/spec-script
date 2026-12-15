// Эталон исполнения команд (1.7.5, шаг 0 плана единого исполнения): одно поведение до и после перестройки
// симулятора и генератора Go на корпусе моделей — проекты, которые строят тесты features, и контрольные проекты.
//
//   node scripts/exec-corpus.ts collect <корпус>                  модели тестов features (SPEC_KEEP) — по каталогу на проект
//   node scripts/exec-corpus.ts snapshot <корпус> <снимки> [инструменты]
//                                                                  по каждому проекту: gen, затем scripts/baseline.ts
//                                                                  (инструменты — каталог tools/specscript, по умолчанию эти)
//   node scripts/exec-corpus.ts compare <снимки-до> <снимки-после>  различия по проектам; код 1, если есть
//
// Корпус не меняется между прогонами: снимок проекта делается в копии с node_modules/@specdev/specscript на нужные
// инструменты. Эталон прежней версии: worktree её тега, сюда — путь к его tools/specscript (baseline.ts берётся этот).
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = resolve(HERE, '../..');
const CONTROL = { vetclinic: join(ROOT, 'examples/vetclinic'), lab: join(ROOT, 'tools/lab') };

function collect(corpus: string) {
  mkdirSync(corpus, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'exec-corpus-'));
  const r = spawnSync(process.execPath, ['--test', 'src/features.test.ts'], { cwd: HERE, stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, SPEC_KEEP: '1', TMPDIR: tmp } });
  let n = 0;
  for (const d of readdirSync(tmp).filter(d => d.startsWith('specscript-features-')).sort()) {
    const src = join(tmp, d);
    if (!existsSync(join(src, 'profile.yaml')) || !existsSync(join(src, 'tsp'))) continue;
    cpSync(src, join(corpus, d), { recursive: true, verbatimSymlinks: true, filter: p => !/\/(node_modules|\.git)(\/|$)/.test(p) });
    n++;
  }
  rmSync(tmp, { recursive: true, force: true });
  console.log(`Корпус: ${corpus} — проектов ${n} (тесты features: код ${r.status})`);
}

const run = (cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env) => new Promise<{ status: number | null; out: string }>(res => {
  const p = spawn(cmd, args, { cwd, env }); let out = '';
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', status => res({ status, out }));
});

async function snapshot(corpus: string, outDir: string, tools: string) {
  mkdirSync(outDir, { recursive: true });
  const projects: [string, string][] = [...Object.entries(CONTROL),
    ...readdirSync(corpus).sort().map(d => [d, join(corpus, d)] as [string, string])];
  const work = mkdtempSync(join(tmpdir(), 'exec-snap-'));
  const failed: string[] = [];
  const one = async ([name, src]: [string, string]) => {
    const dir = join(work, name);
    cpSync(src, dir, { recursive: true, verbatimSymlinks: true, filter: p => !/\/(node_modules|\.git)(\/|$)/.test(p) });
    mkdirSync(join(dir, 'node_modules/@specdev'), { recursive: true });
    symlinkSync(tools, join(dir, 'node_modules/@specdev/specscript'), 'dir');
    // генерация с нуля: прежний сгенерированный Go и отметка — не в снимке
    const g = await run(process.execPath, [join(tools, 'bin/specscript.ts'), 'gen'], dir);
    writeFileSync(join(outDir, `${name}.gen.txt`), `status ${g.status}\n${g.out.replaceAll(dir, '<dir>').replaceAll(tools, '<tools>')}`);
    const b = await run(process.execPath, [join(HERE, 'scripts/baseline.ts'), join(outDir, `${name}.json`)], dir, { ...process.env, SPEC_BASELINE_TOOLS: tools });
    if (b.status !== 0) { failed.push(name); writeFileSync(join(outDir, `${name}.error.txt`), b.out.replaceAll(dir, '<dir>').replaceAll(tools, '<tools>').replaceAll(HERE, '<tools>')); }
    rmSync(dir, { recursive: true, force: true });
  };
  const queue = [...projects];
  await Promise.all(Array.from({ length: Math.max(2, Math.min(8, cpus().length - 2)) }, async () => { while (queue.length) await one(queue.shift()!); }));
  rmSync(work, { recursive: true, force: true });
  console.log(`Снимки: ${outDir} — проектов ${projects.length}, снимок не снят: ${failed.length}${failed.length ? ` (${failed.slice(0, 5).join(', ')}…)` : ''}`);
}

function compare(a: string, b: string): number {
  const names = [...new Set([...readdirSync(a), ...readdirSync(b)])].sort();
  let diff = 0;
  for (const f of names) {
    const pa = join(a, f), pb = join(b, f);
    if (!existsSync(pa) || !existsSync(pb)) { console.log(`${f}: ${existsSync(pa) ? 'нет после' : 'нет до'}`); diff++; continue; }
    if (readFileSync(pa, 'utf8') === readFileSync(pb, 'utf8')) continue;
    diff++;
    if (f.endsWith('.json')) {
      const r = spawnSync(process.execPath, [join(HERE, 'scripts/baseline.ts'), '--compare', pa, pb], { encoding: 'utf8' });
      console.log(`== ${basename(f, '.json')}\n${r.stdout.split('\n').filter(l => !/: без изменений/.test(l)).join('\n')}`);
    } else console.log(`== ${f}: текст различается`);
  }
  console.log(diff ? `Различий: ${diff} файлов из ${names.length}` : `Без различий: ${names.length} файлов`);
  return diff;
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'collect' && rest.length === 1) collect(resolve(rest[0]));
else if (cmd === 'snapshot' && rest.length >= 2) await snapshot(resolve(rest[0]), resolve(rest[1]), resolve(rest[2] ?? HERE));
else if (cmd === 'compare' && rest.length === 2) process.exit(compare(resolve(rest[0]), resolve(rest[1])) ? 1 : 0);
else { console.error('node scripts/exec-corpus.ts collect <корпус> | snapshot <корпус> <снимки> [инструменты] | compare <до> <после>'); process.exit(2); }
