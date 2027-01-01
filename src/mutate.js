// Контрольные изменения (мутации): полезны ли сценарии и тесты. Каждая мутация — одно небольшое изменение поведения:
// модели (на копии IR, проверяет check — прогон сценариев) или Go (на копии каталога go/, проверяет go test).
// Мутация обнаружена, если хоть один сценарий или тест упал; выжила — если нет: либо сценариев не хватает, либо
// изменение эквивалентно (тогда — в mutations.yaml с причиной). Проект не меняется.
// Запуск: node src/mutate.ts [--go] [--limit N] [--seed S] [--only id,…] [--record] [--strict] [--list] [--jobs N] [--help] [--json]
import { parseArgs } from 'node:util';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { spawnSync } from 'node:child_process';
import { parse } from '@marcbachmann/cel-js';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { compileModel } from './compile-model.js';
import { reportFor } from './diagnostics.js';
import { loadScenarioSet, scenarioFailures,                      } from './check.js';
import { branchesOf, parseIR,         } from './lib.js';
import { goPath } from './rel.js';
import { hold, once } from './held.js';
import { addressId, isNumbered, siteAddresses, formerAddresses, movedId } from './addresses.js';
import { expressionIndex } from './expr-scope.js';
                                                   
import { groupLines, groupSurvivors } from './mutate-groups.js';

                        
                                                                                                                                              
                   
                                                      
                      
                                                     
                         
                                                                
                                                                                             
  
                                                                                
                                                                                                                                                                                     

// ---------- мутации модели ----------
const FLIP                         = { '<=': '<', '<': '<=', '>=': '>', '>': '>=', '==': '!=', '!=': '==' };
const LOGIC                         = { '&&': '||', '||': '&&' };
                                                                  

// узлы выражения по порядку обхода (слева направо)
function nodes(expr        )         {
  const out         = [];
  const walk = (n     ) => {
    if (!n || typeof n !== 'object' || typeof n.op !== 'string') return;
    out.push(n);
    if (Array.isArray(n.args)) n.args.forEach((a     ) => Array.isArray(a) ? a.forEach(walk) : walk(a));
  };
  walk(parse(expr).ast);
  return out;
}

// границы узла по разбору не включают скобки на краях вложенного выражения: «(a || b» — дополнить до баланса
function span(expr        , n      )                   {
  let [st, en] = [n.start, n.end];
  const bal = () => {
    let d = 0, q = '';
    for (const ch of expr.slice(st, en)) {
      if (q) { if (ch === q) q = ''; continue; }
      if (ch === "'" || ch === '"') q = ch;
      else if (ch === '(') d++;
      else if (ch === ')') d--;
    }
    return d;
  };
  for (let d = bal(); d > 0; d = bal()) { const i = expr.indexOf(')', en); if (i < 0) break; en = i + 1; }
  for (let d = bal(); d < 0; d = bal()) { const i = expr.lastIndexOf('(', st - 1); if (i < 0) break; st = i; }
  return [st, en];
}

// варианты выражения: сравнение и логика — на противоположное, условие ?: — на одну из ветвей
function exprVariants(expr        )                                                          {
  let ns        ;
  try { ns = nodes(expr); } catch { return []; }
  const res                                                          = [];
  const count                         = {};
  const next = (op        ) => (count[op] = (count[op] ?? -1) + 1);
  for (const n of ns) {
    const table = FLIP[n.op] ? FLIP : LOGIC[n.op] ? LOGIC : undefined;
    if (table && Array.isArray(n.args) && n.args.length === 2) {
      const [l, r] = n.args, gap = expr.slice(l.end, r.start), i = gap.indexOf(n.op);
      if (i < 0) continue;
      const at = l.end + i;
      res.push({ op: table === FLIP ? 'cmp' : 'logic', k: next(table === FLIP ? 'cmp' : 'logic'),
        text: expr.slice(0, at) + table[n.op] + expr.slice(at + n.op.length), what: `${n.op} → ${table[n.op]}` });
    } else if (n.op === '?:') {
      const k = next('ternary');
      const [, a, b] = n.args, [st, en] = span(expr, n);
      for (const [op, arm] of [['then', a], ['else', b]]         ) {
        const [x, y] = span(expr, arm), t = expr.slice(x, y);
        res.push({ op, k, text: `${expr.slice(0, st)}(${t})${expr.slice(en)}`, what: `условие ?: → всегда «${t}»` });
      }
    }
  }
  return res;
}

export function modelMutations(ir    )             {
  const out             = [], adr = siteAddresses(ir), at = (s        ) => adr.get(s) ;
  const cs = (op        ) => ir.commandSources?.[op];
  // выражение по месту: get/set на копии IR (по тем же ключам)
  const site = (id        , label        , expr        , set                             , location              , guard = false) => {
    for (const v of exprVariants(expr))
      out.push({ id: `${v.op}:${id}:${v.k}`, operator: v.op, by: 'check', description: `${label}: ${v.what}`, expr, location, apply: x => set(x, v.text) });
    if (guard && expr !== 'true')
      out.push({ id: `true:${id}`, operator: 'true', by: 'check', description: `${label}: условие всегда выполнено`, expr, location, apply: x => set(x, 'true') });
  };
  for (const [an, a] of Object.entries     (ir.aggregates)) {
    (a.read?.guards ?? []).forEach((g        , i        ) => site(at(`${an}.@readGuard#${i}`), `${an} @readGuard`, g,
      (x, e) => { (x.aggregates[an]       ).read.guards[i] = e; }, ir.checkSources?.[`${an}.@readGuard#${i}`], true));
    for (const [vn, v] of Object.entries     (a.views ?? {})) {
      (v.guards ?? []).forEach((g     , i        ) => site(at(`${an}.${vn}.@guard#${i}`), `${an}.${vn} @guard → ${g.error}`, g.expr,
        (x, e) => { (x.aggregates[an]       ).views[vn].guards[i].expr = e; }, ir.checkSources?.[`${an}.${vn}.@guard#${i}`], true));
      if (v.filter) site(`${an}.${vn}.@filter`, `${an}.${vn} @filter`, v.filter, (x, e) => { (x.aggregates[an]       ).views[vn].filter = e; });
    }
    for (const [cn, c] of Object.entries     (a.commands)) {
      const op = `${an}.${cn}`, src = cs(op);
      (c.guards ?? []).forEach((g     , i        ) => site(at(`${op}.@guard#${i}`), `${op} ${g.param ? `${g.param}: ограничение` : '@guard'} → ${g.error}`, g.expr,
        (x, e) => { (x.aggregates[an]       ).commands[cn].guards[i].expr = e; }, ir.checkSources?.[`${op}.@guard#${i}`] ?? src?.declaration, true));
      const bs        = branchesOf(c);
      // эффект, одинаковый во всех ветках (@effect), — одно место; свой у ветки — по ветке
      const fields = new Set(bs.flatMap(b => Object.keys(b.set ?? {})));
      for (const f of fields) {
        const exprs = bs.map(b => b.set?.[f]);
        if (exprs.every(e => e === exprs[0]))
          site(`${op}.@effect.${f}`, `${op} эффект ${f}`, exprs[0], (x, e) => { for (const b of (x.aggregates[an]       ).commands[cn].branches) b.set[f] = e; }, src?.effects?.[f] ?? src?.declaration);
        else bs.forEach((b, bi) => b.set?.[f] !== undefined && site(`${at(`${op}#${bi}`)}.set.${f}`, `${op} ветка ${bi + 1}, эффект ${f}`, b.set[f],
          (x, e) => { (x.aggregates[an]       ).commands[cn].branches[bi].set[f] = e; }, src?.effects?.[f] ?? src?.branches[bi] ?? src?.declaration));
      }
      bs.forEach((b, bi) => {
        if (b.when) site(`${at(`${op}#${bi}`)}.when`, `${op} условие ветки ${bi + 1}`, b.when, (x, e) => { (x.aggregates[an]       ).commands[cn].branches[bi].when = e; }, src?.branches[bi]);
        // порядок веток: первая подходящая выигрывает. Меняем местами условную и ветку «иначе»: две условные с
        // непересекающимися условиями (active / !active) от порядка не зависят — такая мутация была бы эквивалентной
        if (bi + 1 < bs.length && !b.when !== !bs[bi + 1].when)
          out.push({ id: `swap:${at(`${op}#${bi}`)}`, operator: 'swap', by: 'check', description: `${op}: ветки ${bi + 1} и ${bi + 2} местами`, location: src?.branches[bi] ?? src?.declaration,
            apply: x => { const br = (x.aggregates[an]       ).commands[cn].branches; [br[bi], br[bi + 1]] = [br[bi + 1], br[bi]]; } });
        // один id на пару «ветка, вид события»: мутация убирает все публикации этого вида (повтор в emits — одна мутация)
        for (const ev of new Set(b.emits ?? []))
          out.push({ id: `drop-event:${at(`${op}#${bi}`)}.${ev}`, operator: 'drop-event', by: 'check', description: `${op} ветка ${bi + 1}: событие ${ev} не публикуется`, location: src?.emits ?? src?.branches[bi] ?? src?.declaration,
            apply: x => { const br = (x.aggregates[an]       ).commands[cn].branches[bi]; br.emits = br.emits.filter((e        ) => e !== ev); } });
      });
      if (c.delete) {
        out.push({ id: `keep-record:${op}`, operator: 'keep-record', by: 'check', description: `${op}: запись не удаляется`, location: src?.declaration, apply: x => { delete (x.aggregates[an]       ).commands[cn].delete; } });
        if (c.delete.inUse) out.push({ id: `in-use:${op}`, operator: 'in-use', by: 'check', description: `${op}: удаляется, даже если на запись ссылаются (без отказа ${c.delete.inUse})`, location: src?.declaration,
          apply: x => { delete (x.aggregates[an]       ).commands[cn].delete.inUse; } });
      }
      // поле события: своё выражение и подмена одноимённым параметром (сумма события — внесённая, а не принятая)
      for (const [ev, fs] of Object.entries                        (c.eventSet ?? {})) for (const [f, expr] of Object.entries(fs)) {
        const id = `${op}.@eventField.${ev}.${f}`, loc = src?.eventFields?.[`${ev}.${f}`] ?? src?.declaration;
        const set = (x    , e        ) => { (x.aggregates[an]       ).commands[cn].eventSet[ev][f] = e; };
        site(id, `${op} поле события ${ev}.${f}`, expr, set, loc);
        if (c.params?.[f] && expr !== `input.${f}`)
          out.push({ id: `event-input:${id}`, operator: 'event-input', by: 'check', description: `${op} поле события ${ev}.${f} = input.${f} (вместо «${expr}»)`, location: loc, apply: x => set(x, `input.${f}`) });
      }
    }
  }
  return out;
}

// ---------- мутации Go (на копии go/) ----------
const goFiles = (dir        , pred                          )           => {
  const out           = [];
  const walk = (d        ) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name))) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.go') && !e.name.endsWith('_test.go') && pred(relative(dir, p))) out.push(relative(dir, p));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
};
const GO_CMP = /(\s)(<=|>=|==|!=|<|>)(\s)/;
const GO_FLIP                         = { '<=': '<', '<': '<=', '>=': '>', '>': '>=', '==': '!=', '!=': '==' };

export function goMutations(goDir        )             {
  const out             = [];
  const lineEdit = (file        , n        , f                          ) => (text        ) => {
    const ls = text.split('\n');
    ls[n] = f(ls[n]);
    return ls.join('\n');
  };
  const at = (file        , n        )              => ({ file: `go/${file}`, line: n + 1, column: 1 });
  // id — функция и номер мутации этого вида в ней: перегенерация, сдвигающая строки, его не меняет.
  // Имя, которое в файле повторяется (в Go — только func init()), — с номером по порядку: init[1], init[2] (R13); прежнее
  // неоднозначное init не совпадает ни с одним из них — его исключение в mutations.yaml не переносится сразу на несколько
  const FUNC = /^func (?:\((?:\w+ )?\*?(\w+)\) )?(\w+)/;
  const ider = (file        , lines          ) => {
    const name = (f                 ) => (f[1] ? `${f[1]}.${f[2]}` : f[2]);
    const count                         = {};
    for (const l of lines) { const f = FUNC.exec(l); if (f) count[name(f)] = (count[name(f)] ?? 0) + 1; }
    let fn = '', seen                         = {};
    const nth                         = {};
    return {
      line(l        ) { const f = FUNC.exec(l); if (f) { const n = name(f); nth[n] = (nth[n] ?? 0) + 1; fn = count[n] > 1 ? `${n}[${nth[n]}]` : n; seen = {}; } },
      id(op        ) { const k = seen[op] = (seen[op] ?? -1) + 1; return `${op}:${file}:${fn || '-'}#${k}`; },
    };
  };
  // сгенерированные команды: событие не публикуется; сравнение в проверке — противоположное
  for (const file of goFiles(goDir, r => r.endsWith('zz_commands.go'))) {
    const ls = readFileSync(join(goDir, file), 'utf8').split('\n'), ids = ider(file, ls);
    ls.forEach((l, n) => {
      ids.line(l);
      if (/^\s*out\.Events = append\(out\.Events, \w*\.?Event\{.*\)\s*$/.test(l))
        out.push({ id: ids.id('go-drop-event'), operator: 'go-drop-event', by: 'go test', description: `Go: событие не публикуется (${l.trim().slice(0, 80)})`,
          location: at(file, n), apply: () => {}, file, edit: lineEdit(file, n, x => x.replace(/out\.Events = append\(out\.Events, (.*)\)\s*$/, '_ = $1 // мутация: событие не публикуется')) });
      const m = /^\s*if !\(.*\) \{$/.test(l) && GO_CMP.exec(l);
      if (m) out.push({ id: ids.id('go-cmp'), operator: 'go-cmp', by: 'go test', description: `Go: в проверке ${m[2]} → ${GO_FLIP[m[2]]} (${l.trim().slice(0, 80)})`,
        location: at(file, n), apply: () => {}, file, edit: lineEdit(file, n, x => x.replace(GO_CMP, (_, a, op, b) => a + GO_FLIP[op] + b)) });
    });
  }
  // код агента: сравнение в условии — противоположное
  for (const file of goFiles(goDir, r => r.startsWith('impl/') && !/\/zz_|^impl\/zz_/.test(r))) {
    const ls = readFileSync(join(goDir, file), 'utf8').split('\n'), ids = ider(file, ls);
    ls.forEach((l, n) => {
      ids.line(l);
      const m = /^\s*(if|} else if) .*\{$/.test(l) && !/err != nil/.test(l) && GO_CMP.exec(l);
      if (m) out.push({ id: ids.id('go-cmp'), operator: 'go-cmp', by: 'go test', description: `Go impl/: ${m[2]} → ${GO_FLIP[m[2]]} (${l.trim().slice(0, 80)})`,
        location: at(file, n), apply: () => {}, file, edit: lineEdit(file, n, x => x.replace(GO_CMP, (_, a, op, b) => a + GO_FLIP[op] + b)) });
    });
  }
  return out;
}

// id — ключ повтора (--only) и исключений (mutations.yaml): в полном наборе режима каждый один раз
export const duplicateMessage = (dup          ) =>
  `мутации с одинаковым id: ${dup.join(', ')} — --only и mutations.yaml были бы неоднозначны (сообщите о модели или коде impl/)`;
export function duplicateIds(ms                  )           {
  const seen = new Set        (), dup = new Set        ();
  for (const { id } of ms) (seen.has(id) ? dup : seen).add(id);
  return [...dup].sort();
}

// ---------- выбор и запуск ----------
// детерминированная перестановка (seed): небольшой набор для CI
function pick   (xs     , limit        , seed        )      {
  if (!limit || limit >= xs.length) return xs;
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const idx = xs.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, limit).sort((a, b) => a - b).map(i => xs[i]);
}

// mutations.yaml: equivalent — выживают, но поведение не меняют (причина обязательна); known — известные пробелы
// сценариев, принятые на сейчас (--record записывает текущие): --strict падает только на новых выживших.
                                                                                 
export const EXCEPTIONS = 'mutations.yaml';
export function loadExceptions(path = EXCEPTIONS, numbered = false)             {
  if (!existsSync(path)) return { equivalent: new Map(), known: new Set() };
  const doc = parseYaml(readFileSync(path, 'utf8')) ?? {};
  const eq = doc.equivalent ?? [], known = doc.known ?? [];
  if (!Array.isArray(eq) || eq.some((e     ) => typeof e?.id !== 'string' || typeof e?.why !== 'string' || !e.why.trim()))
    throw new Error(`${path}: equivalent — список { id, why } (причина обязательна)`);
  if (!Array.isArray(known) || known.some((e     ) => typeof e !== 'string'))
    throw new Error(`${path}: known — список id мутаций`);
  // номер молча достался бы соседней проверке после вставки: только адрес
  const old = [...eq.map((e     ) => e.id), ...known].filter(isNumbered);
  if (old.length && !numbered) throw new Error(`${path}: номера проверок и веток (${old[0]}${old.length > 1 ? ` и ещё ${old.length - 1}` : ''}) заменены адресами — переведите до правки модели: npx specscript migrate addresses`);
  return { equivalent: new Map(eq.map((e     ) => [e.id, e.why])), known: new Set(known) };
}
const survived = (m                                , ex            )                 =>
  ex.equivalent.has(m.id) ? { ...m, status: 'equivalent', why: ex.equivalent.get(m.id) } : { ...m, status: 'survived', ...(ex.known.has(m.id) ? { known: true } : {}) };

export function runModel(ir    , files                   , ms            , exceptions            )                   {
  return ms.map(({ apply, edit, expr, ...m }) => {
    const x = structuredClone(ir);
    try { apply(x); }
    catch (e) { return { ...m, status: 'error', message: (e         ).message }; }
    // мутация, которую модель не примет (тип, сужение has()), — не собралась, как и в Go. Дальше копию не меняют: разбор — один на все сценарии
    try { hold(x); once(x, 'expressions', () => expressionIndex(x)); }
    catch (e) { return { ...m, status: 'invalid', message: String((e         )?.message ?? e).split('\n')[0] }; }
    let failed          ;
    try { failed = scenarioFailures(x, files); }
    catch (e) { return { ...m, status: 'error', message: String((e         )?.message ?? e).split('\n')[0] }; }
    if (failed.length) return { ...m, status: 'killed', scenarios: failed };
    return survived(m, exceptions);
  });
}

// То же в нескольких потоках: у каждого своя копия модели и сценариев, мутации раздаются по одной. Порядок и содержание
// результата — как у runModel.
export async function runModelParallel(model        , ms            , exceptions            , jobs        )                            {
  const results                   = new Array(ms.length), here = fileURLToPath(import.meta.url);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, ms.length) }, () => new Promise      ((done, fail) => {
    const w = new Worker(join(dirname(here), `mutate-worker${extname(here)}`), { workerData: { model, exceptions } });
    let at = -1;
    const give = () => { if (next < ms.length) w.postMessage(ms[at = next++] .id); else { at = -1; void w.terminate().then(() => done()); } };
    w.on('message', (r                ) => { results[at] = r; give(); });
    w.on('error', fail);
    w.on('exit', code => { if (at >= 0) fail(new Error(`поток проверки мутаций завершился (код ${code}) на ${ms[at] .id}`)); });
    give();
  })));
  return results;
}

// копия go/ во временном каталоге: относительные replace в go.mod — абсолютными
function goCopy(goDir        )         {
  const tmp = mkdtempSync(join(tmpdir(), 'specscript-mutate-'));
  const dst = join(tmp, 'go');
  cpSync(goDir, dst, { recursive: true });
  const mod = join(dst, 'go.mod');
  writeFileSync(mod, readFileSync(mod, 'utf8').replace(/^(replace\s+\S+\s+=>\s+)(\S+)/gm, (all, head, p) =>
    p.startsWith('.') ? head + resolve(goDir, p) : isAbsolute(p) ? all : all));
  return dst;
}
// копия: go.mod можно поправить (-mod=mod), в проекте он не меняется; Postgres и HTTP — нет (память, напрямую)
const goEnv = () => { const env                    = { ...process.env, GOFLAGS: [process.env.GOFLAGS, '-mod=mod'].filter(Boolean).join(' ') }; delete env.SPEC_PG_URL; delete env.SPEC_VIA; return env; };
// предел одного прогона: зависший go test — сбой среды, а не результат мутации
const GO_TIMEOUT_MS = 15 * 60_000;
const goTest = (dir        )        => spawnSync('go', ['test', '-json', '-p', '1', '-count=1', './...'],
  { cwd: dir, encoding: 'utf8', env: goEnv(), maxBuffer: 256 << 20, timeout: GO_TIMEOUT_MS, killSignal: 'SIGKILL' });

// Итог go test -json по событиям пакетов и тестов, а не по коду выхода:
//   pass  — прогон завершён, все пакеты прошли (или без тестов);
//   fail  — прогон завершён, упали конкретные тесты (tests), сборка прошла;
//   build — не собралось (сообщение компилятора);
//   error — нет надёжного результата: сигнал, тайм-аут (внешний — предел mutate, или -timeout тестового бинарника:
//           тест того же пакета не дошёл до итога, даже если другой упал — R12), ошибка запуска, оборванный или
//           нечитаемый поток, отказ пакета без упавшего теста, код выхода не согласован с событиями. Приоритет — у error.
//           Тест без итога (запущенный, продолженный или приостановленный t.Parallel) допустим только рядом со штатной
//           паникой теста пакета: она обрывает процесс, а упавший с паникой тест имеет итог (паника и fail — у одного
//           теста, его родителя или подтеста в том же пакете, R54). Падение другого теста
//           (t.Fatal) отсутствие итога не оправдывает — os.Exit, аварийный выход процесса (R38).
                                                                                                                             
                                                                                                             
export function classifyGoTest(r       )            {
  const tail = (t        ) => t.split('\n').map(l => l.trim()).filter(Boolean).slice(-3).join(' | ');
  if (r.error) return { outcome: 'error', message: `go test не выполнен: ${(r.error       ).code === 'ETIMEDOUT' ? `превышен предел mutate (${GO_TIMEOUT_MS / 60_000} мин), процесс остановлен` : r.error.message}` };
  if (r.signal) return { outcome: 'error', message: `go test прерван сигналом ${r.signal}` };
  const started = new Set        (), done = new Map                (), failedTests = new Set        (), testPkgs = new Set        (), compile           = [];
  const running = new Map                     (), timedOut = new Set        ();   // тесты без итога и пакеты с тайм-аутом бинарника
  // по пакету: тесты с выводом «panic: …» (не тайм-аут) и тесты с собственным итогом fail — штатная паника теста
  // доказывается их парой (R54), а не паникой и отказом где-то в пакете
  const panicked = new Map                     (), failedIn = new Map                     ();
  const add = (m                          , p        , t        ) => (m.get(p) ?? m.set(p, new Set()).get(p) ).add(t);
  let built = true, broken = '';
  for (const line of r.stdout.split('\n')) {
    if (!line.trim()) continue;
    let e     ;
    try { e = JSON.parse(line); } catch { broken ||= line.slice(0, 120); continue; }
    if (e.Action === 'build-output' && typeof e.Output === 'string' && /\.go:\d+/.test(e.Output)) compile.push(e.Output.trim());
    if (e.Action === 'build-fail') built = false;
    if (!e.Package) continue;
    if (e.Action === 'output' && /^panic: test timed out after /m.test(e.Output ?? '')) timedOut.add(e.Package);
    else if (e.Action === 'output' && e.Test && /^panic: /.test(e.Output ?? '')) add(panicked, e.Package, e.Test);
    if (e.Test) {
      const rs = running.get(e.Package) ?? running.set(e.Package, new Set()).get(e.Package) ;
      if (e.Action === 'run') rs.add(e.Test);
      if (e.Action === 'pass' || e.Action === 'fail' || e.Action === 'skip') rs.delete(e.Test);
    }
    if (!e.Test) {
      if (e.Action === 'start') started.add(e.Package);
      if (e.Action === 'pass' || e.Action === 'fail' || e.Action === 'skip') done.set(e.Package, e.Action);
      if (e.Action === 'fail' && e.FailedBuild) built = false;
      if (e.Action === 'output' && /\[(build|setup) failed\]/.test(e.Output ?? '')) built = false;
    } else if (e.Action === 'fail') { failedTests.add(e.Test); testPkgs.add(e.Package); add(failedIn, e.Package, e.Test); }
  }
  if (broken) return { outcome: 'error', message: `поток go test -json не читается: ${broken}` };
  const unfinished = [...started].filter(p => !done.has(p));
  if (unfinished.length) return { outcome: 'error', message: `go test оборван: нет итога пакетов ${unfinished.slice(0, 3).join(', ')}` };
  // тайм-аут тестового бинарника (-timeout): упавший раньше тест того же пакета не делает прогон надёжным (R12)
  const hung = (p        ) => [...running.get(p) ?? []].sort();
  if (timedOut.size) { const p = [...timedOut].sort()[0];
    return { outcome: 'error', message: `go test: тайм-аут тестового бинарника (-timeout) в ${p}${hung(p).length ? `, не завершён ${hung(p).slice(0, 3).join(', ')}` : ''}` }; }
  // тест без итога там, где не было штатной паники теста, — прогон оборван, даже если другой тест пакета упал (R38).
  // Штатная — паника в тесте, у которого (или у его родителя, подтеста) есть свой fail: testing успел записать итог.
  // Паника чужой горутины без итога своего теста — авария процесса, чужой fail её не оправдывает (R54).
  const kin = (a        , b        ) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
  const registered = (p        ) => [...panicked.get(p) ?? []].some(t => [...failedIn.get(p) ?? []].some(f => kin(t, f)));
  const orphan = [...running].filter(([p, rs]) => rs.size && !registered(p)).map(([p]) => p).sort();
  if (orphan.length) return { outcome: 'error', message: `go test оборван: не завершён ${hung(orphan[0]).slice(0, 3).join(', ')} в ${orphan[0]}` };
  if (!built) return r.status === 1 ? { outcome: 'build', message: compile[0] || tail(r.stderr) || 'ошибка сборки' }
    : { outcome: 'error', message: `ошибка сборки с кодом выхода ${r.status}` };
  const failedPkgs = [...done].filter(([, a]) => a === 'fail').map(([p]) => p);
  if (r.status === 0) return failedTests.size || failedPkgs.length || !done.size
    ? { outcome: 'error', message: !done.size ? 'go test без результатов пакетов' : 'код выхода 0, но есть отказы' } : { outcome: 'pass' };
  // каждый отказавший пакет — с отказавшим тестом; иначе отказ среды (TestMain, паника вне теста), даже если тест упал в другом
  const noTest = failedPkgs.filter(p => !testPkgs.has(p));
  if (r.status === 1 && failedTests.size && !noTest.length) return { outcome: 'fail', tests: [...failedTests].sort() };
  return { outcome: 'error', message: `go test: код ${r.status}${noTest.length ? `, отказ пакетов без упавшего теста: ${noTest.slice(0, 3).join(', ')}` : failedTests.size ? '' : ', нет упавших тестов'}${r.stderr.trim() ? ` — ${tail(r.stderr)}` : ''}` };
}

export function runGo(goDir        , ms            , exceptions            , run                         = goTest)                                                   {
  const dir = goCopy(goDir);
  try {
    const base = classifyGoTest(run(dir));
    if (base.outcome !== 'pass') return { results: [], baseline: base.tests?.length ? `падают тесты ${base.tests.slice(0, 8).join(', ')}` : base.message ?? base.outcome };
    const results = ms.map(({ apply, edit, ...m })                 => {
      const path = join(dir, m.file ), orig = readFileSync(path, 'utf8');
      try {
        writeFileSync(path, edit (orig));
        const v = classifyGoTest(run(dir));
        if (v.outcome === 'pass') return survived(m, exceptions);
        if (v.outcome === 'build') return { ...m, status: 'invalid', message: v.message };
        if (v.outcome === 'fail') return { ...m, status: 'killed', tests: v.tests };
        return { ...m, status: 'error', message: v.message };
      } catch (e) {
        return { ...m, status: 'error', message: String((e         )?.message ?? e).split('\n')[0] };
      } finally { writeFileSync(path, orig); }
    });
    return { results };
  } finally { rmSync(join(dir, '..'), { recursive: true, force: true }); }
}

// Аргумент команды повтора — как есть, если в нём нет знаков оболочки; иначе в одинарных кавычках: id вида
// init[1]#0 в zsh — шаблон имён файлов, в Bash — тоже, если такой файл есть (R39)
export const shellArg = (s        ) => /^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", `'\\''`)}'`;

// ---------- CLI ----------
// Без --go — мутации модели (check, быстро: все); с --go — мутации Go (go test, медленно: --limit и --seed).
// --record записывает выжившие в known (equivalent сохраняется), --strict — ошибка на выживших не из mutations.yaml.
export function recordKnown(results                  , go         , path = EXCEPTIONS) {
  const doc      = existsSync(path) ? parseYaml(readFileSync(path, 'utf8')) ?? {} : {};
  // --record — по полному набору своего режима: известные другого режима (модель / Go) остаются, своего — заново
  const keep = (doc.known ?? []).filter((id        ) => id.startsWith('go-') !== go);
  const known = [...new Set([...keep, ...results.filter(r => r.status === 'survived').map(r => r.id)])].sort();
  const eq = doc.equivalent ?? [];
  const body = '# Контрольные изменения (specscript mutate): исключения для --strict.\n' +
    '# equivalent — выжившие, которые поведение не меняют: id и причина (пишет человек).\n' +
    '# known — известные пробелы сценариев, принятые на сейчас (specscript mutate --record): закрыть сценарием и убрать.\n' +
    stringifyYaml({ equivalent: eq, known });
  writeFileSync(path, body);
  return known.length;
}

const HELP = `specscript mutate — заметят ли сценарии (или тесты Go) ошибку: по одной вносит небольшие изменения и смотрит, упадёт ли что-нибудь. Проект не меняется.

  --list          перечислить мутации без проверки: id, оператор, описание, место; с --json — для разбивки на --only
  --only id,…     только эти мутации
  --limit N       случайная выборка N мутаций (повторяемая: --seed)
  --seed S        начало выборки, по умолчанию 1
  --jobs N        потоков для мутаций модели, по умолчанию — число ядер, но не больше 8; результат от числа потоков не зависит
  --go            мутации сгенерированного Go и impl/ (go test на копии go/) вместо мутаций модели
  --strict        ошибка, если выжили мутации, которых нет в mutations.yaml
  --record        записать выживших в mutations.yaml (known) — по полному набору
  --json          отчёт в JSON
  --help          эта справка`;

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const report = reportFor('mutate', argv.includes('--json'), argv.includes('--strict'));
  let opt     , result     ;
  try {
    ({ values: opt } = parseArgs({ args: argv, options: {
      json: { type: 'boolean' }, strict: { type: 'boolean' }, go: { type: 'boolean' }, record: { type: 'boolean' },
      limit: { type: 'string' }, seed: { type: 'string' }, only: { type: 'string' }, list: { type: 'boolean' }, jobs: { type: 'string' }, help: { type: 'boolean', short: 'h' },
    } }));
  } catch (e) { report.error((e         ).message, 'cli', 'cli.option'); }
  if (opt?.help) { console.log(HELP); process.exit(0); }
  if (opt) {
    const int = (v                    , d        ) => (v === undefined ? d : /^\d+$/.test(v) ? Number(v) : NaN);
    const limit = int(opt.limit, 0), seed = int(opt.seed, 1), jobs = int(opt.jobs, Math.min(availableParallelism(), 8));
    const only = opt.only ? new Set        (String(opt.only).split(',').map((s        ) => s.trim()).filter(Boolean)) : undefined;
    if (Number.isNaN(limit) || Number.isNaN(seed)) report.error('--limit и --seed — неотрицательные целые', 'cli', 'cli.option');
    else if (!(jobs >= 1)) report.error('--jobs — число потоков, не меньше 1', 'cli', 'cli.option');
    else if (opt.jobs !== undefined && (opt.go || opt.list)) report.error('--jobs — для проверки мутаций модели: без --go и --list', 'cli', 'cli.option');
    else if (opt.list && (opt.record || opt.strict)) report.error('--list только перечисляет: без --record и --strict', 'cli', 'cli.option');
    else if (only && opt.limit !== undefined) report.error('--only выбирает мутации сам: без --limit', 'cli', 'cli.option');
    else if (opt.record && (only || limit)) report.error('--record — по полному набору: без --only и --limit', 'cli', 'cli.option');
    else result = await main(opt, limit, seed, only, jobs);
  }
  report.finish(result ? { result } : {});

  async function main(opt     , limit        , seed        , only                         , jobs        ) {
    const model = await compileModel(report);
    if (!model) return;
    const ir = parseIR(JSON.stringify(model.ir), 'текущая модель');
    const files = loadScenarioSet(report, [], ir);
    if (report.summary.errors) return;
    let exceptions            ;
    try { exceptions = loadExceptions(); }
    catch (e) { report.add({ code: 'mutate.exceptions', source: 'mutate', severity: 'error', message: (e         ).message, location: { file: EXCEPTIONS } }, `✖ ${(e         ).message}`); return; }
    const base = opt.list ? [] : scenarioFailures(ir, files);
    if (base.length) { report.add({ code: 'mutate.baseline', source: 'mutate', severity: 'error', message: `без мутаций не проходят сценарии: ${base.join(', ')} — сначала check` }, `✖ без мутаций не проходят сценарии: ${base.join(', ')}`); return; }
    const goDir = resolve(goPath());
    const all = opt.go ? goMutations(goDir) : modelMutations(ir);
    // до выборки: повтор id сделал бы --only и mutations.yaml неоднозначными
    const dup = duplicateIds(all);
    // остаточная коллизия — штатным отчётом (JSON, код 1), а не стеком (R13): выпуск такой отчёт не пропускает
    if (dup.length) {
      const message = duplicateMessage(dup);
      report.add({ code: 'mutate.environment', source: 'mutate', severity: 'error', message }, `✖ ${message}`);
      return;
    }
    for (const id of only ?? []) if (!all.some(m => m.id === id))
      report.error(`--only: нет мутации ${id}${id.startsWith('go-') !== !!opt.go ? (opt.go ? ' (мутации модели — без --go)' : ' (мутации Go — с --go)') : isNumbered(id) && addressId(ir, id) ? ` — теперь ${addressId(ir, id)}` : ''}`, 'cli', 'cli.option');
    if (report.summary.errors) return;
    const chosen = only ? all.filter(m => only.has(m.id)) : pick(all, limit, seed);
    if (opt.list) {
      const byOperator = Object.fromEntries([...new Set(all.map(m => m.operator))].sort().map(o => [o, chosen.filter(m => m.operator === o).length]).filter(([, n]) => n));
      report.log(`Мутации ${opt.go ? 'Go' : 'модели'}: ${all.length}, выбрано ${chosen.length} — ${Object.entries(byOperator).map(([o, n]) => `${o} ${n}`).join(', ')}`);
      for (const m of chosen) report.log(`  ${m.id} — ${m.description}${m.location ? `  ${m.location.file}:${m.location.line}` : ''}`);
      return { list: true, summary: { generated: all.length, selected: chosen.length, operators: byOperator }, mutations: chosen.map(({ apply, edit, expr, ...m }) => m) };
    }
    let results                  ;
    if (opt.go) {
      const g = runGo(goDir, chosen, exceptions);
      if (g.baseline !== undefined) { report.add({ code: 'mutate.baseline', source: 'mutate', severity: 'error', message: `без мутаций не проходит go test: ${g.baseline}` }, `✖ без мутаций не проходит go test:\n${g.baseline}`); return; }
      results = g.results;
    } else if (jobs > 1 && chosen.length >= 2 * jobs) results = await runModelParallel(JSON.stringify(model.ir), chosen, exceptions, jobs);
    else results = runModel(ir, files, chosen, exceptions);
    const count = (s        ) => results.filter(r => r.status === s).length;
    const fresh = results.filter(r => r.status === 'survived' && !r.known);
    const summary = { generated: all.length, selected: chosen.length, killed: count('killed'), survived: count('survived'), new: fresh.length,
      equivalent: count('equivalent'), invalid: count('invalid'), errors: count('error') };
    const replay = (ids          ) => `npx specscript mutate --only ${shellArg(ids.join(','))}${opt.go ? ' --go' : ''}`;
    const groups = groupSurvivors(results);
    report.log(`Мутации ${opt.go ? 'Go (go test)' : 'модели (check)'}: ${summary.generated}, выбрано ${summary.selected}${limit && !only ? ` (--limit ${limit}, seed ${seed})` : ''}: ` +
      `обнаружено ${summary.killed}, выжило ${summary.survived} (новых ${summary.new}), эквивалентных ${summary.equivalent}, не собралось ${summary.invalid}${summary.errors ? `, сбоев ${summary.errors}` : ''}`);
    for (const r of results) {
      if (r.status === 'survived')
        report.add({ code: 'mutate.survived', source: 'mutate', severity: 'warning', message: `мутация не обнаружена (${r.by})${r.known ? ', известная' : ''}: ${r.id} — ${r.description}`, location: r.location });
      else if (r.status === 'error')
        report.add({ code: 'mutate.environment', source: 'mutate', severity: 'error', message: `сбой при проверке мутации ${r.id}: ${r.message}`, location: r.location }, `  ✖ сбой ${r.id}: ${r.message}`);
    }
    for (const line of groupLines(groups, results, replay)) report.log(line);
    if (summary.survived > summary.new) report.log(`  известных выживших (mutations.yaml, known): ${summary.survived - summary.new} — список: --json`);
    // исключение, которое больше не нужно: мутация обнаруживается или её больше нет (проверяется в своём режиме)
    const mine = (id        ) => id.startsWith('go-') === !!opt.go, former = formerAddresses(ir);
    for (const id of [...exceptions.equivalent.keys(), ...exceptions.known].filter(mine)) {
      const r = results.find(x => x.id === id), gone = !all.some(m => m.id === id), moved = gone && movedId(id, former);
      if (r?.status === 'killed' || gone)
        report.add({ code: 'mutate.exception', source: 'mutate', severity: 'warning', message: `${EXCEPTIONS}: ${id} — ${moved ? `адрес теперь ${moved}: npx specscript migrate addresses --write` : `${gone ? 'такой мутации нет' : 'теперь обнаруживается'}: исключение не нужно`}`, location: { file: EXCEPTIONS } },
          `  ! ${EXCEPTIONS}: ${id} — ${moved ? `адрес теперь ${moved}: npx specscript migrate addresses --write` : gone ? 'такой мутации нет' : 'теперь обнаруживается'}`);
    }
    // сбой — не результат: known по такому набору не записывается
    if (opt.record && summary.errors) report.add({ code: 'mutate.environment', source: 'mutate', severity: 'error', message: `--record: сбоев ${summary.errors} — ${EXCEPTIONS} не изменён` }, `  ✖ --record: сбоев ${summary.errors} — ${EXCEPTIONS} не изменён`);
    else if (opt.record) report.log(`  ${EXCEPTIONS}: known — ${recordKnown(results, !!opt.go)}`);
    else if (report.strict && fresh.length)
      report.add({ code: 'mutate.strict', source: 'mutate', severity: 'error', message: `выжили мутации, которых нет в ${EXCEPTIONS}: ${fresh.length}` }, `  ✖ --strict: выжили мутации, которых нет в ${EXCEPTIONS}: ${fresh.length}`);
    return { seed, limit, ...(only ? { only: [...only] } : {}), go: !!opt.go, summary, groups, mutations: results,
      replay: `npx specscript mutate${opt.go ? ' --go' : ''}${only ? ` --only ${shellArg([...only].join(','))}` : `${limit ? ` --limit ${limit}` : ''} --seed ${seed}`}` };
  }
}
