// Дополнительный тест компилируется через go test -overlay. В каталоге проекта
// нет временных файлов, существующий domain исполняется без перегенерации.
import { rulesGo } from './calc.js';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { commandSetup, ensureGo, flowSetup, givenGo, stepScenarios } from './emit-go-tests.js';
import { bq, ir, MOD, NOTIFY, q } from './go-ctx.js';
import { pascal } from './cel-go.js';
import { goPath, RUNTIME } from './rel.js';
import { DEFAULT_AT, ownerOf, viewOwnerOf,                                                                                            } from './lib.js';
                                                   
import { parseJsonExact } from './bigint.js';
import { observeGo } from './observe-go.js';

                                                                                                            // also — вторая команда над тем же given (explore --concurrency)
                                                                                   
// запрос (query) или чтение по id (read), P02: один шаг, без вариантов
                                                                                                                          
// многошаговый сценарий (F01, D12): шаги подряд в одном хранилище; снимаемые уведомления шага — от симулятора
                                                                                  
                                                             
// поиск контрпримеров (explore --go, F03): given сценария, затем шаги, заданные при запуске — команда, участник,
// время, запись и параметры; снимаемые уведомления шага — от симулятора
                                                                                                                                
                                                                   

// вызов сервиса так же, как в сгенерированном тесте (emit-go-tests.ts), но с полным ответом: защищённый Read…, метод
// представления или …Count с тем же участником и часами; строки — из ответа сервиса, не из хранилища (P04)
function readCase(f             , i        ) {
  const sc = f.sc;
  const { code, vars } = givenGo(sc, q);
  const refs = Object.entries(vars).flatMap(([t, xs]) => xs.map(x => `{Aggregate:${q(t)}, ID:${x.v}.ID}`));
  const op = sc.query ?? sc.read ;
  const rules = rulesGo(ir, (sc       ).rules);
  return `case ${i}:
      h.svc.SetClock(specrt.FixedClock(${q(op.at ?? DEFAULT_AT)}))
      ${'rules' in ir && Object.keys(ir.rules ?? {}).length ? `h.svc.SetRules(testRules{${rules}})` : ''}
      ${code}
      return []specrt.Ref{${refs.join(',')}}, func() map[string]any {
        ${readCall(sc)}
      }`;
}

// тело вызова запроса или чтения: участник, параметры, ответ сервиса в общем виде
export function readCall(sc                              ) {
  const op = sc.query ?? sc.read ;
  let call = `actor := domain.Actor{Role:domain.Role(${q(op.actor)}), ID:${q(op.as ?? '')}}
        `;
  if (sc.read) {
    call += `x, err := h.svc.Read${sc.read.type}(h.ctx, actor, ${q(sc.read.id)})
        if err != nil { return parityErr(err) }
        return map[string]any{"state": parityView${sc.read.type}(x)}`;
  } else {
    const qv = sc.query , T = viewOwnerOf(ir, qv.view) , v = ir.aggregates[T].views [qv.view]       ;
    const PG = !!v.page, rows = v.projection || v.summary;
    const page = PG ? `, specrt.Page{${[qv.after !== undefined ? 'After: after' : '', qv.limit !== undefined ? `Limit: ${qv.limit}` : '', qv.sort !== undefined ? `Sort: ${q(qv.sort)}` : ''].filter(Boolean).join(', ')}}` : '';
    const after = PG && qv.after !== undefined && !qv.count
      ? `afterX, err := h.svc.Get${T}(h.ctx, ${q(qv.after)})
        if err != nil { return map[string]any{"setup": "after: " + err.Error()} }
        after := domain.${qv.view}Cursor(afterX${v.sortable ? `, ${q(qv.sort ?? '')}` : ''})
        ` : '';
    const list = PG ? `p, err := h.svc.${qv.view}(h.ctx, actor, in${page})
        if err != nil { return parityErr(err) }
        xs, more := p.Items, p.Cursor != ""` : `${v.single ? 'one' : 'xs'}, err := h.svc.${qv.view}(h.ctx, actor, in)
        if err != nil { return parityErr(err) }${v.single ? `
        xs := []domain.${v.projection.model}{one}` : ''}`;
    const moreOut = PG ? `, "more": more` : '';
    call += `var in domain.${qv.view}Input
        ${Object.keys(qv.args).length ? `h.patch(&in, ${bq(JSON.stringify(qv.args))})` : ''}
        ${qv.count ? `n, err := h.svc.${qv.view}Count(h.ctx, actor, in)
        if err != nil { return parityErr(err) }
        return map[string]any{"count": n}` : `${after}${list}
        ${rows ? `items := []any{}
        raw, _ := json.Marshal(xs)
        _ = jsonDecode(raw, &items)   // json.Number: целые за 2^53 — без округления
        return map[string]any{"items": items${moreOut}}` : `ids, states := []string{}, []any{}
        for _, x := range xs { ids = append(ids, x.ID); states = append(states, parityView${T}(x)) }
        return map[string]any{"ids": ids, "rows": states${moreOut}}`}`}`;
  }
  return call;
}

// вызов команды сценария: участник, цель (on или первая запись given), параметры — из args
export function commandCall(sc                 , vars                                             , args        ) {
  const type = ownerOf(ir, sc.when.command) ;
  const { command, actor, as, on } = sc.when;
  const factory = ir.aggregates[type].commands[command].factory;
  const target = on ?? vars[type]?.[0].id;
  return `var in domain.${command}Input
        h.patch(&in, ${args})
        return h.svc.${command}(h.ctx, domain.Actor{Role:domain.Role(${q(actor)}), ID:${q(as ?? '')}}, ${factory ? '' : `${q(String(target))}, `}in)`;
}

// многошаговый: given один раз, шаги подряд; перед шагом — часы шага; наблюдение — как у одиночного шага
function flowCase(x             , i        ) {
  const { f, raw } = x;
  const { code, vars } = flowSetup(f, raw, q);
  const refs = Object.entries(vars).flatMap(([t, xs]) => xs.map(v => `{Aggregate:${q(t)}, ID:${v.v}.ID}`));
  const rules = rulesGo(ir, f.rules);
  const steps = stepScenarios(f).map((sc, n) => {
    const op = sc.when ?? sc.query ?? sc.read;
    const clock = `h.svc.SetClock(specrt.FixedClock(${q(op.at ?? DEFAULT_AT)}))`;
    return sc.when ? `${clock}
      r, refs = parityStep(h, refs, withdraw[${n}], false, func() (specrt.Outcome, error) {
        ${commandCall(sc, vars, bq(JSON.stringify(sc.when.args)))}
      })
      emit(r)` : `${clock}
      emit(parityReadStep(h, refs, func() map[string]any {
        ${readCall(sc)}
      }))`;
  });
  return `case ${i}:
      ${'rules' in ir && Object.keys(ir.rules ?? {}).length ? `h.svc.SetRules(testRules{${rules}})` : ''}
      ${code}
      refs := []specrt.Ref{${refs.join(',')}}
      var r map[string]any
      ${steps.join('\n      ')}
      _ = r
      return`;
}

// explore: given сценария — refs; вызов любой команды по имени
export function exploreSource(fixtures           ) {
  const given = fixtures.map(({ sc, raw, also }, i) => {
    const type = ownerOf(ir, sc.when.command) ;
    const { code, vars } = commandSetup(sc, raw, type, q);
    const refs = Object.entries(vars).flatMap(([t, xs]) => xs.map(x => `{Aggregate:${q(t)}, ID:${x.v}.ID}`));
    const rules = rulesGo(ir, sc.rules), more = also ? ensureGo(also, also, ownerOf(ir, also.when.command) ).split('\n').filter(l => l && !code.includes(l)).join('\n') : '';
    return `case ${i}:
      ${'rules' in ir && Object.keys(ir.rules ?? {}).length ? `h.svc.SetRules(testRules{${rules}})` : ''}
      ${code}${more}
      return []specrt.Ref{${refs.join(',')}}`;
  });
  const calls = Object.entries(ir.aggregates).flatMap(([, a]) => Object.entries(a.commands).map(([name, cmd]) => `case ${q(name)}:
      var in domain.${name}Input
      h.patch(&in, string(args))
      return h.svc.${name}(h.ctx, actor, ${cmd.factory ? '' : 'on, '}in)`));
  return `
func parityGiven(h *harness, index int) []specrt.Ref {
  switch index {
    ${given.join('\n    ')}
  }
  panic("нет сценария")
}

func parityCall(h *harness, command string, actor domain.Actor, on string, args json.RawMessage) (specrt.Outcome, error) {
  switch command {
    ${calls.join('\n    ')}
  }
  panic("нет команды " + command)
}

func TestSpecScriptParityExplore(t *testing.T) {
  var runs []struct {
    Fixture int
    Steps []struct { Command, Role, As, At, On string; Args json.RawMessage; Withdraw []string }
  }
  if err := json.NewDecoder(os.Stdin).Decode(&runs); err != nil { t.Fatal(err) }
  file, err := os.Create(os.Getenv("SPEC_PARITY_OUTPUT"))
  if err != nil { t.Fatal(err) }
  defer file.Close()
  enc := json.NewEncoder(file)
  for _, run := range runs {
    h := newHarness(t)
    if _, memory := h.st.(*domain.MemStore); memory != (os.Getenv("SPEC_PG_URL") == "") {
      t.Fatal("стенд использует другое хранилище, выполните specscript gen")
    }
    refs := parityGiven(h, run.Fixture)
    for n, step := range run.Steps {
      h.svc.SetClock(specrt.FixedClock(step.At))
      var result map[string]any
      result, refs = parityStep(h, refs, step.Withdraw, n == 0, func() (specrt.Outcome, error) {
        return parityCall(h, step.Command, domain.Actor{Role: domain.Role(step.Role), ID: step.As}, step.On, step.Args)
      })
      if err := enc.Encode(result); err != nil { t.Fatal(err) }
    }
  }
}
`;
}

// Общая часть стенда: записи в том виде, в каком их отдаёт сервис, и наблюдение шага. Берут parity, explore и e2e.
// observe — шаг команды отдаёт и трассу: сборка тогда с пакетом наблюдения (observe-go.ts).
export function standSource(observe = false)         {
  const reads = Object.keys(ir.aggregates).map(type => `case ${q(type)}:
      x := h.st.${type}(ref.ID)
      if x == nil { return nil }
      return parityView${type}(x)`);
  // запись в том виде, в каком её отдаёт сервис: поля и вычисляемые значения
  const views = Object.entries(ir.aggregates).map(([type, a]) => {
    const derived = Object.keys(a.derived ?? {}).map(f => `${q(f)}: x.${pascal(f)}()`).join(',');
    return `func parityView${type}(x *domain.${type}) any {
  if x == nil { return nil }
  return map[string]any{"fields":x, "derived":map[string]any{${derived}}}
}`;
  });
  return `func parityRead(h *harness, ref specrt.Ref) any {
  switch ref.Aggregate {
    ${reads.join('\n')}
  }
  panic("нет агрегата " + ref.Aggregate)
}

${views.join('\n\n')}

func parityErr(err error) map[string]any {
  var e *specrt.DomainError
  if errors.As(err, &e) { return map[string]any{"error": e.Code} }
  return map[string]any{"error": err.Error()}
}

// ответ запроса или чтения и что он изменил: записи refs и события — чтение их не меняет
func parityReadStep(h *harness, refs []specrt.Ref, call func() map[string]any) map[string]any {
  before := map[string]string{}
  for _, ref := range refs { b, _ := json.Marshal(parityRead(h, ref)); before[ref.Aggregate+":"+ref.ID] = string(b) }
  offset := len(h.st.Events())
  result := call()
  changed, events := []string{}, []string{}
  for _, ref := range refs {
    if b, _ := json.Marshal(parityRead(h, ref)); string(b) != before[ref.Aggregate+":"+ref.ID] { changed = append(changed, ref.Aggregate+":"+ref.ID) }
  }
  for _, e := range h.st.Events()[offset:] { events = append(events, e.Name) }
  result["changed"], result["events"] = changed, events
  return result
}

// шаг команды: итог, записи refs после шага, созданные, события, уведомления и снятые этим шагом; созданные — в refs.
// Снимаемые уведомления подкладываются: все (одиночный) или только недостающие (шаг — прошлый мог оставить своё).
func parityStep(h *harness, refs []specrt.Ref, withdraw []string, all bool, call func() (specrt.Outcome, error)) (map[string]any, []specrt.Ref) {
  ${NOTIFY ? `if len(withdraw) > 0 { if all { h.seedNotes(withdraw...) } else { h.seedMissing(withdraw...) } }
  before := append([]specrt.Notification(nil), h.st.Notifications()...)` : '_, _ = withdraw, all'}
  offset := len(h.st.Events())
  had := parityIDs(h)
  ${observe ? `trace, plain := &zzspectrace.Recorder{}, h.ctx
  h.ctx = zzspectrace.With(plain, trace)
  out, err := call()
  h.ctx = plain
  result := map[string]any{"trace": trace.Take()}` : `out, err := call()
  result := map[string]any{}`}
  if err != nil {
    // нарушение постусловия — по типу и данным, а не по тексту: «Агрегат.Команда:id», в том числе у вложенной команды
    var ee *specrt.EnsuresError
    var e *specrt.DomainError
    if errors.As(err, &ee) { result["ensures"] = ee.Aggregate + "." + ee.Command + ":" + ee.ID
    } else if errors.As(err, &e) { result["error"] = e.Code } else { result["error"] = err.Error() }
  }
  states := map[string]map[string]any{}
  for _, ref := range refs {
    if states[ref.Aggregate] == nil { states[ref.Aggregate] = map[string]any{} }
    states[ref.Aggregate][ref.ID] = parityRead(h, ref)
  }
  created := []any{}
  for _, ref := range out.Created {
    created = append(created, map[string]any{"type":ref.Aggregate, "state":parityRead(h, ref)})
  }
  refs = append(refs, out.Created...)
  // записи, которых до шага не было и которые шаг не вернул созданными (F02, M4): в симуляторе их нет
  stray := []string{}
  reported := map[string]bool{}
  for _, ref := range out.Created { reported[ref.Aggregate+":"+ref.ID] = true }
  for k := range parityIDs(h) { if !had[k] && !reported[k] { stray = append(stray, k) } }
  slices.Sort(stray)
  events := []any{}
  for _, e := range h.st.Events()[offset:] {
    events = append(events, map[string]any{"name":e.Name, "data":e.Data})
  }
  notes, withdrawn := []any{}, []string{}
  ${NOTIFY ? `for i, n := range h.st.Notifications() {
    if n.Withdrawn {
      if i >= len(before) || !before[i].Withdrawn { withdrawn = append(withdrawn, n.Key) }
    } else if i >= len(before) {
      notes = append(notes, map[string]any{"to":n.To,"text":n.Text,"key":n.Key,"link":n.Link,"event":n.Event,"class":n.Class})
    }
  }` : ''}
  result["states"], result["created"], result["events"] = states, created, events
  result["notified"], result["withdrawn"], result["stray"] = notes, withdrawn, stray
  return result, refs
}

// parityIDs — все записи хранилища «Вид:id»: до шага и после
func parityIDs(h *harness) map[string]bool {
  out := map[string]bool{}
  ${Object.keys(ir.aggregates).map(t => `for _, id := range h.st.IDs(${q(t)}) { out[${q(t + ':')}+id] = true }`).join('\n  ')}
  return out
}

`;
}

function source(fixtures           , readFixtures                = [], flowFixtures                = [], explore            = [], observe = false) {
  const setups = fixtures.map(({ sc, raw }, i) => {
    const type = ownerOf(ir, sc.when.command) ;
    const { code, vars } = commandSetup(sc, raw, type, q);
    const { at } = sc.when;
    const refs = Object.entries(vars).flatMap(([t, xs]) => xs.map(x => `{Aggregate:${q(t)}, ID:${x.v}.ID}`));
    const rules = rulesGo(ir, sc.rules);
    return `case ${i}:
      h.svc.SetClock(specrt.FixedClock(${q(at ?? DEFAULT_AT)}))
      ${'rules' in ir && Object.keys(ir.rules ?? {}).length ? `h.svc.SetRules(testRules{${rules}})` : ''}
      ${code}
      return []specrt.Ref{${refs.join(',')}}, func(args json.RawMessage) (specrt.Outcome, error) {
        ${commandCall(sc, vars, 'string(args)')}
      }`;
  });
  const readCases = readFixtures.map(readCase);
  return `package tests

import (
  "encoding/json"
  "errors"
  "os"
  "slices"
  "testing"
  "${MOD}/domain"
  "${RUNTIME}/specrt"${observe ? `
  "${MOD}/zzspectrace"` : ''}
)

${standSource(observe)}
func paritySetup(h *harness, index int) ([]specrt.Ref, func(json.RawMessage) (specrt.Outcome, error)) {
  switch index {
    ${setups.join('\n')}
  }
  panic("нет сценария")
}

func parityReadSetup(h *harness, index int) ([]specrt.Ref, func() map[string]any) {
  switch index {
    ${readCases.join('\n')}
  }
  panic("нет сценария")
}

// запросы и чтения (parity --include-reads): ответ сервиса, события и записи given после вызова — чтение их не меняет
func TestSpecScriptParityReads(t *testing.T) {
  var indexes []int
  if err := json.NewDecoder(os.Stdin).Decode(&indexes); err != nil { t.Fatal(err) }
  file, err := os.Create(os.Getenv("SPEC_PARITY_OUTPUT"))
  if err != nil { t.Fatal(err) }
  defer file.Close()
  enc := json.NewEncoder(file)
  for _, index := range indexes {
    h := newHarness(t)
    if _, memory := h.st.(*domain.MemStore); memory != (os.Getenv("SPEC_PG_URL") == "") {
      t.Fatal("стенд использует другое хранилище, выполните specscript gen")
    }
    refs, call := parityReadSetup(h, index)
    if err := enc.Encode(parityReadStep(h, refs, call)); err != nil { t.Fatal(err) }
  }
}

func parityFlow(h *harness, index int, withdraw [][]string, emit func(map[string]any)) {
  switch index {
    ${flowFixtures.map(flowCase).join('\n')}
  }
  panic("нет сценария")
}

// многошаговые сценарии (F01): шаги подряд в одном хранилище, наблюдение на шаг
func TestSpecScriptParityFlows(t *testing.T) {
  var runs []struct { Flow int; Withdraw [][]string }
  if err := json.NewDecoder(os.Stdin).Decode(&runs); err != nil { t.Fatal(err) }
  file, err := os.Create(os.Getenv("SPEC_PARITY_OUTPUT"))
  if err != nil { t.Fatal(err) }
  defer file.Close()
  enc := json.NewEncoder(file)
  for _, run := range runs {
    h := newHarness(t)
    if _, memory := h.st.(*domain.MemStore); memory != (os.Getenv("SPEC_PG_URL") == "") {
      t.Fatal("стенд использует другое хранилище, выполните specscript gen")
    }
    parityFlow(h, run.Flow, run.Withdraw, func(r map[string]any) { if err := enc.Encode(r); err != nil { t.Fatal(err) } })
  }
}

${explore.length ? exploreSource(explore) : ''}
func TestSpecScriptParity(t *testing.T) {
  var runs []struct {
    Fixture int
    Steps []struct { Args json.RawMessage; Withdraw []string }
  }
  if err := json.NewDecoder(os.Stdin).Decode(&runs); err != nil { t.Fatal(err) }
  file, err := os.Create(os.Getenv("SPEC_PARITY_OUTPUT"))
  if err != nil { t.Fatal(err) }
  defer file.Close()
  enc := json.NewEncoder(file)
  for _, run := range runs {
    h := newHarness(t)
    if _, memory := h.st.(*domain.MemStore); memory != (os.Getenv("SPEC_PG_URL") == "") {
      t.Fatal("стенд использует другое хранилище, выполните specscript gen")
    }
    refs, call := paritySetup(h, run.Fixture)
    for _, step := range run.Steps {
      var result map[string]any
      result, refs = parityStep(h, refs, step.Withdraw, true, func() (specrt.Outcome, error) { return call(step.Args) })
      if err := enc.Encode(result); err != nil { t.Fatal(err) }
    }
  }
}
`;
}

export function compileProbe(dir        , fixtures           , readFixtures                = [], flowFixtures                = [], explore            = [], observe = false) {
  const cwd = resolve(goPath()), overlay = join(dir, 'overlay.json'), file = join(dir, 'parity_test.go');
  const binary = join(dir, 'tests'), output = join(dir, 'observations.jsonl');
  writeFileSync(file, source(fixtures, readFixtures, flowFixtures, explore, observe));
  writeFileSync(overlay, JSON.stringify({ Replace: { [join(cwd, 'tests', 'zz_specscript_parity_test.go')]: file, ...(observe ? observeGo(ir, MOD, cwd, dir) : {}) } }));
  const env = { ...process.env, SPEC_VIA: '', SPEC_PG_URL: '', SPEC_PARITY_OUTPUT: output };
  const stdio = ['pipe', 'pipe', 'pipe']         ;
  // пакета наблюдения на диске нет: go vet, который go test запускает сам, в его каталог войти не может
  execFileSync('go', ['test', ...(observe ? ['-vet=off'] : []), '-overlay', overlay, '-c', '-o', binary, './tests'], { cwd, env, stdio: [...stdio] });
  const reads = (indexes          , pgURL = '')         => {
    if (!indexes.length) return [];
    try {
      execFileSync(binary, ['-test.run=^TestSpecScriptParityReads$', '-test.timeout=5m'], {
        cwd: join(cwd, 'tests'), input: JSON.stringify(indexes), env: { ...env, SPEC_PG_URL: pgURL }, stdio: [...stdio],
      });
    } catch (e) {
      throw new Error(`стенд Go: ${String((e                       ).stdout ?? '')} ${(e         ).message}`);
    }
    const lines = readFileSync(output, 'utf8').trim().split('\n').map(line => parseJsonExact(line)        );
    if (lines.length !== indexes.length) throw new Error('неполный ответ стенда Go');
    return lines;
  };
  const commands = (runs       , pgURL = '') => {
    if (!runs.length) return [];
    try {
      execFileSync(binary, ['-test.run=^TestSpecScriptParity$', '-test.timeout=5m'], {
        cwd: join(cwd, 'tests'), input: JSON.stringify(runs), env: { ...env, SPEC_PG_URL: pgURL }, stdio: [...stdio],
      });
    } catch (e) {
      throw new Error(`стенд Go: ${String((e                       ).stdout ?? '')} ${(e         ).message}`);
    }
    const lines = readFileSync(output, 'utf8').trim().split('\n').map(line => parseJsonExact(line)        );
    if (lines.length !== runs.reduce((n, r) => n + r.steps.length, 0)) throw new Error('неполный ответ стенда Go');
    let i = 0;
    return runs.map(r => r.steps.map(() => lines[i++]));
  };
  // многошаговые: наблюдения по шагам каждого сценария (steps — число шагов, для проверки полноты ответа)
  const flows = (runs           , steps          , pgURL = '')           => {
    if (!runs.length) return [];
    try {
      execFileSync(binary, ['-test.run=^TestSpecScriptParityFlows$', '-test.timeout=5m'], {
        cwd: join(cwd, 'tests'), input: JSON.stringify(runs), env: { ...env, SPEC_PG_URL: pgURL }, stdio: [...stdio],
      });
    } catch (e) {
      throw new Error(`стенд Go: ${String((e                       ).stdout ?? '')} ${(e         ).message}`);
    }
    const lines = readFileSync(output, 'utf8').trim().split('\n').map(line => parseJsonExact(line)        );
    if (lines.length !== steps.reduce((a, b) => a + b, 0)) throw new Error('неполный ответ стенда Go');
    let i = 0;
    return steps.map(n => Array.from({ length: n }, () => lines[i++]));
  };
  // explore: наблюдение на каждый шаг каждой последовательности
  const explored = (runs              , pgURL = '')           => {
    if (!runs.length) return [];
    try {
      execFileSync(binary, ['-test.run=^TestSpecScriptParityExplore$', '-test.timeout=30m'], {
        cwd: join(cwd, 'tests'), input: JSON.stringify(runs), env: { ...env, SPEC_PG_URL: pgURL }, stdio: [...stdio], maxBuffer: 1 << 30,
      });
    } catch (e) {
      throw new Error(`стенд Go: ${String((e                       ).stdout ?? '')} ${(e         ).message}`);
    }
    const lines = readFileSync(output, 'utf8').trim().split('\n').map(line => parseJsonExact(line)        );
    if (lines.length !== runs.reduce((n, r) => n + r.steps.length, 0)) throw new Error('неполный ответ стенда Go');
    let i = 0;
    return runs.map(r => r.steps.map(() => lines[i++]));
  };
  return Object.assign(commands, { reads, flows, explore: explored });
}
