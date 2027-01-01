// Отметка успешной генерации (02a): Go в проекте построен из этой модели этими инструментами и после этого не менялся.
// <goDir>/zz_generation.json — отпечаток исполняемой модели и параметров профиля, влияющих на генерацию, и контрольные
// суммы сгенерированных Go-файлов (zz_*.go). Версии инструментов в отпечатке нет: отметка — часть сгенерированного и
// должна совпадать при перегенерации (verify, выпуск); новые генераторы без gen ловит сверка перегенерации в verify. Пишет её только полная последовательность
// генерации (gen, steps из verify, evolve, seed): перед шагами — снимается, после всех — записывается атомарно.
// ir, check и render её не трогают. parity сверяет её до запуска стенда: устаревший или неполный Go — parity.snapshot.
//
// Отпечаток не зависит от позиций, текстов для людей (labels, docs, label правил) и записи выражений (CEL — по дереву):
// это та же нормализация, что у diff (planDiff). result.model у parity и файл повтора — прежние, отдельно от отпечатка.
// scenarios — отпечаток файлов сценариев, из которых сгенерированы тесты Go. Его сверяет только e2e --tests: сценарии
// читают и остальные команды, но сгенерированные из них тесты исполняет он один.
// Запуск: node src/generation.ts --clear | --write [отпечаток сценариев]
//   --clear печатает отпечаток сценариев до генерации, --write … --same сверяет его после шагов: пока они шли, файлы не менялись
//   --clear --keep — перед одним шагом (встроенный список миграций): тесты не перегенерируются, прежний отпечаток остаётся
import { createHash,           } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { comparablePlan } from './plan-diff.js';
import { loadIR,         } from './lib.js';
import { goPath, loadProfile } from './rel.js';

export const MARK = 'zz_generation.json';
// разделы профиля, которые на сгенерированный Go не влияют: карта контекстов (проверка contexts), читаемый вид (out/),
// ручные обработчики (impact)
const NOT_GENERATION = ['e2e', 'contexts', 'render', 'handlers'];

// JSON с упорядоченными ключами: отпечаток не зависит от порядка записи объекта
export const stable = (v         )         => Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().filter(k => (v       )[k] !== undefined).map(k => `${JSON.stringify(k)}:${stable((v       )[k])}`).join(',')}}`
  : JSON.stringify(v) ?? 'null';
const sha = (s                 ) => createHash('sha256').update(s).digest('hex');

export function fingerprint(ir    , profile                          = loadProfile())         {
  const { labels, docs, _comment, exprSrc, ...plan } = comparablePlan(ir)       ;
  for (const a of Object.values     (plan.aggregates ?? {})) for (const r of Object.values     (a.rules ?? {})) delete r.label;
  return sha(stable({ plan, profile: ofGeneration(profile) }));
}
const ofGeneration = (profile                         ) => Object.fromEntries(Object.entries(profile ?? {}).filter(([k]) => !NOT_GENERATION.includes(k)));
/** Отпечаток одного профиля: настройки хранения меняют число запросов SQL при той же модели. */
export const profileHash = (profile                         ) => sha(stable(ofGeneration(profile))).slice(0, 16);

// Файлы сценариев — в порядке загрузчика; имя и содержимое — с длиной, чтобы граница файлов была однозначной
const part = (h      , s                 ) => h.update(`${Buffer.byteLength(s)}\0`).update(s);
export function scenariosHash(paths = scenarioPaths())         {
  const h = createHash('sha256');
  for (const p of paths) { part(h, p); part(h, readFileSync(p)); }
  return h.digest('hex');
}
export const scenarioPaths = (dir = 'spec') => existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.scenarios.yaml')).sort().map(f => `${dir}/${f}`) : [];

// сгенерированные Go-файлы: zz_*.go в каталоге Go (пути — от него, через /)
export function goChecksums(goDir        )                         {
  const out                         = {};
  const walk = (d        ) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(p); }
      else if (/^zz_.*\.go$/.test(e.name)) out[relative(goDir, p).split('\\').join('/')] = sha(readFileSync(p));
    }
  };
  if (existsSync(goDir)) walk(goDir);
  return out;
}

                                                                                                       // scenarios — с 1.41.1

export function clearMark(goDir = goPath()) { rmSync(join(goDir, MARK), { force: true }); }

export function writeMark(ir    , goDir = goPath(), profile                          , scenarios         ) {
  const mark       = { version: 1, model: fingerprint(ir, profile), ...(scenarios && { scenarios }), files: goChecksums(goDir) };
  const path = join(goDir, MARK), tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(mark, null, 2) + '\n');
  renameSync(tmp, path);
}

// Почему Go нельзя считать построенным из этой модели; undefined — отметка совпадает.
export function markProblem(ir    , goDir = goPath(), profile                          )                     {
  const path = join(goDir, MARK);
  if (!existsSync(path)) return `нет отметки генерации ${relative('.', path) || MARK}: Go не построен полной генерацией этих инструментов`;
  let mark      ;
  try { mark = JSON.parse(readFileSync(path, 'utf8')); } catch { return `отметка генерации ${MARK} не читается`; }
  if (mark?.version !== 1 || typeof mark.model !== 'string' || !mark.files || typeof mark.files !== 'object') return `отметка генерации ${MARK} неполна`;
  if (mark.model !== fingerprint(ir, profile)) return 'Go построен из другой модели или профиля';
  const now = goChecksums(goDir);
  const changed = [...new Set([...Object.keys(mark.files), ...Object.keys(now)])].sort().filter(f => mark.files[f] !== now[f]);
  if (changed.length) return `сгенерированные файлы изменились после генерации: ${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ` и ещё ${changed.length - 3}` : ''}`;
}

// Почему тесты Go нельзя считать построенными из этих сценариев (остальное уже сверил markProblem)
export function testsProblem(hash        , goDir = goPath())                     {
  const { scenarios } = JSON.parse(readFileSync(join(goDir, MARK), 'utf8'))        ;
  if (!scenarios) return 'в отметке генерации нет сведений о сценариях: тесты Go построены прежней версией инструментов';
  if (scenarios !== hash) return 'сценарии изменились после генерации: тесты Go проверяют прежние';
}

if (import.meta.main) {
  const [flag, arg, same] = process.argv.slice(2), fail = (s        ) => { console.error(s); process.exit(1); };
  if (flag === '--clear') {
    let kept                    ;
    if (arg === '--keep') try { kept = (JSON.parse(readFileSync(join(goPath(), MARK), 'utf8'))        ).scenarios; } catch { /* отметки нет — и сведений нет */ }
    clearMark();
    console.log(arg === '--keep' ? kept ?? '' : scenariosHash());
  } else if (flag === '--write') {
    if (same === '--same' && arg !== scenariosHash()) fail('✖ сценарии изменились, пока шла генерация: повторите specscript gen');
    writeMark(loadIR('out/model.ir.json'), undefined, undefined, arg || undefined);
  }
  else fail('generation.ts --clear [--keep] | --write [отпечаток [--same]]');
}
