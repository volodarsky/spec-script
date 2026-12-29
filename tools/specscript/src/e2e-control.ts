// Штатное приложение под управлением прогона (e2e --main): часы, проходы таймеров, файлы без настоящей корзины.
// Всё подкладывается сборке прогона через -overlay: копия go/app/zz_app.go с четырьмя вызовами и файл с ними рядом.
// В проекте ничего не меняется, рабочая сборка об управлении не знает — включить его в ней нельзя.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { parseJsonExact } from './bigint.ts';
import { COUNTERS, FILE_NUMBERS, TIMERS } from './e2e-go.ts';
import { EnvironmentError } from './e2e-plan.ts';
import { idsStub } from './emit-go-tests.ts';
import { filePlan, type FilePlan } from './files.ts';
import { MOD, q, ir } from './go-ctx.ts';
import type { Dict } from './lib.ts';
import { loadProfile, RUNTIME } from './rel.ts';
import { readResources, type Resource } from './resources.ts';

const HOOKS = 'zz_specscript_e2e.go';
/** ids — и id записей выдаёт прогон (в базе они случайные): у проекта с ключами UUID. */
export type Controlled = { replace: Record<string, string>; ids: boolean };

/** main собирает сгенерированный app.Run? Свой запуск мимо пакета app прогон не подменяет: у него системные часы. */
export function usesApp(pkg: string, cwd: string): boolean {
  try { return existsSync(join(cwd, 'app/zz_app.go')) && execFileSync('go', ['list', '-deps', pkg], { cwd, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] }).split('\n').includes(`${MOD}/app`); }
  catch (e) { throw new EnvironmentError(`--main ${pkg}: ${String((e as any).stderr || (e as Error).message).trim()}`); }
}

export function controlled(cwd: string, dir: string, on: { clock: string; background: boolean }): Controlled {
  const path = join(cwd, 'app/zz_app.go'), plan = filePlan(ir, loadProfile()), stores = readResources(loadProfile()).list;
  let text = readFileSync(path, 'utf8');
  const put = (what: string, from: string, to: string, needed = true) => {
    if (text.split(from).length !== 2) { if (needed) throw new EnvironmentError(`go/app/zz_app.go: не найдено место «${what}» — выполните specscript gen`); return false; }
    text = text.replace(from, () => to);
    return true;
  };
  if (!on.background) put('фоновые задачи', 'range opt.Background', 'range opt.Background[:0]');
  const app = join(dir, 'app.go'), hooks = join(dir, 'control.go');
  if (on.clock === 'system') { writeFileSync(app, text); return { replace: { [path]: app }, ids: false }; }
  put('часы', '\tmux := http.NewServeMux()\n', `\tif err := zzControl(ctx, svc, db${plan ? ', files' : ''}); err != nil {\n\t\treturn err\n\t}\n\tmux := http.NewServeMux()\n`);
  if (TIMERS.length) put('таймеры', 'return domain.RunTimers(ctx, svc, cfg.Loc, log)', 'return zzTimers(ctx)');
  if (stores.length) put('хранилища', 'openResources(ctx, log, cfg, opt.Resources)', 'openResources(ctx, log, cfg, zzResources(cfg, opt.Resources))');
  const ids = put('id записей', 'specrt.UUIDs{}', 'testIDs', false);
  writeFileSync(app, text); writeFileSync(hooks, hooksFile(plan, stores, ids));
  return { replace: { [path]: app, [join(cwd, 'app', HOOKS)]: hooks }, ids };
}

function hooksFile(plan: FilePlan | undefined, stores: Resource[], ids: boolean): string {
  const scenario = ids && idsStub().includes('NewScenarioIDs');
  return `// Управление штатным приложением на время прогона specscript e2e --main.
package app

import (
  "bufio"
  "context"
  "encoding/json"
  "fmt"
  ${plan ? '"io"' : ''}
  "log/slog"
  "net"
  "os"
  "strings"
  "sync"
  "time"

  "github.com/jackc/pgx/v5/pgxpool"
  "${MOD}/domain"
  ${stores.length ? `"${RUNTIME}/filert"` : ''}
  ${ids ? `"${RUNTIME}/specrt"` : ''}
)

${ids ? idsStub() : ''}
${plan ? `// zzStore — хранилище проекта; before — перед каждой записью файла
type zzStore struct { filert.Store; before func() error }

func (s zzStore) Put(ctx context.Context, key string, r io.Reader, c filert.Content) (filert.Object, error) {
  if err := s.before(); err != nil { return filert.Object{}, err }
  return s.Store.Put(ctx, key, r, c)
}

${COUNTERS(scenario)}
` : ''}
${stores.length ? `// zzResources: хранилище без адреса в окружении — в памяти приложения
func zzResources(cfg Config, r Resources) Resources {
  empty := func(prefix string) bool { return cfg.Env(prefix+"_ENDPOINT") == "" && cfg.Env(prefix+"_BUCKET") == "" }
${stores.map(x => `  if r.${x.go} == nil && empty(${q(x.envPrefix)}) { r.${x.go} = &filert.Mem{} }`).join('\n')}
  return r
}
` : ''}
${TIMERS.length ? `// zzTimers: проходы таймеров по одному начинает прогон
func zzTimers(ctx context.Context) error { <-ctx.Done(); return nil }
` : ''}
func zzControl(ctx context.Context, svc *domain.Service, db *pgxpool.Pool${plan ? ', files *filert.Uploads' : ''}) error {
  var mu sync.Mutex
  now := time.Now()
  svc.SetClock(func() time.Time { mu.Lock(); defer mu.Unlock(); return now })
  ${plan ? `restore := func() error { return nil }
  again := func() error { mu.Lock(); defer mu.Unlock(); return restore() }
  if files.Store != nil { files.Store = zzStore{files.Store, again} }
  for _, s := range files.Spaces { s.Store = zzStore{s.Store, again} }
  ${FILE_NUMBERS}` : '_ = db'}
  l, err := net.Listen("unix", os.Getenv("SPEC_E2E_CONTROL"))
  if err != nil { return fmt.Errorf("управление прогона: %w", err) }
  go func() { <-ctx.Done(); _ = l.Close() }()
  go func() {
    for {
      c, err := l.Accept()
      if err != nil { return }
      var m struct { At *time.Time; Start bool; Last map[string]int64; Timer string }
      out := map[string]string{}
      if err := json.NewDecoder(bufio.NewReader(c)).Decode(&m); err != nil { out["failed"] = err.Error() }
      if m.At != nil {
        ${plan ? `back, err := e2eCounters(ctx, db)
        if err != nil { out["failed"] = "счётчики базы: " + err.Error() }
        mu.Lock(); now = *m.At; restore = back; mu.Unlock()` : 'mu.Lock(); now = *m.At; mu.Unlock()'}
      }
      ${scenario ? 'if m.Start { testIDs.Start(m.Last) }' : ''}
      if m.Timer != "" {
        var problems strings.Builder
        tlog := slog.New(slog.NewTextHandler(&problems, nil))
        switch m.Timer {
        ${TIMERS.map(([t, c]) => `case ${q(`${t}.${c}`)}: domain.Timer${t}${c}(ctx, svc, tlog)`).join('\n        ')}
        default: tlog.Error("нет прохода " + m.Timer)
        }
        out["problems"] = problems.String()
      }
      _ = json.NewEncoder(c).Encode(out)
      _ = c.Close()
    }
  }()
  return nil
}
`;
}

/** Запрос управляемому приложению: соединение на каждый, ответ — одной строкой. */
export function askControl(path: string, m: Dict, alive: () => string, ms = 30_000): Promise<Dict> {
  return new Promise((ok, no) => {
    const fail = (why: string) => no(new EnvironmentError(`сервер: управление прогона — ${why}${alive()}`));
    const c = connect(path); let text = '';
    c.setTimeout(ms, () => { c.destroy(); fail(`нет ответа ${ms / 1000} с`); });
    c.on('error', e => fail(e.message)); c.setEncoding('utf8').on('data', (d: string) => { text += d; });
    c.on('end', () => { try { const got = parseJsonExact(text) as Dict; if (got.failed) fail(String(got.failed)); else ok(got); } catch { fail(`ответ не разобрать: ${text.slice(0, 200)}`); } });
    c.write(JSON.stringify(m) + '\n');
  });
}
