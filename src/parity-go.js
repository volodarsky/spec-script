// Дополнительный тест компилируется через go test -overlay. В каталоге проекта
// нет временных файлов, существующий domain исполняется без перегенерации.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { commandSetup, givenGo } from './emit-go-tests.js';
import { bq, ir, MOD, NOTIFY, q } from './go-ctx.js';
import { pascal } from './cel-go.js';
import { goPath, RUNTIME } from './rel.js';
import { DEFAULT_AT, ownerOf, viewOwnerOf,                                                                        } from './lib.js';
                                                   

                                                                                 
                                                                                   
// запрос (query) или чтение по id (read), P02: один шаг, без вариантов
                                                                                                                          

// вызов сервиса так же, как в сгенерированном тесте (emit-go-tests.ts), но с полным ответом: защищённый Read…, метод
// представления или …Count с тем же участником и часами; строки — из ответа сервиса, не из хранилища (P04)
function readCase(f             , i        ) {
  const sc = f.sc;
  const { code, vars } = givenGo(sc, q);
  const refs = Object.entries(vars).flatMap(([t, xs]) => xs.map(x => `{Aggregate:${q(t)}, ID:${x.v}.ID}`));
  const op = sc.query ?? sc.read ;
  const actor = `domain.Actor{Role:domain.Role(${q(op.actor)}), ID:${q(op.as ?? '')}}`;
  const rules = Object.entries((sc       ).rules ?? {}).map(([k, v]) => `${q(k)}:${v}`).join(',');
  let call        ;
  if (sc.read) {
    call = `x, err := h.svc.Read${sc.read.type}(h.ctx, actor, ${q(sc.read.id)})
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
        xs, more := p.Items, p.Cursor != ""` : `xs, err := h.svc.${qv.view}(h.ctx, actor, in)
        if err != nil { return parityErr(err) }`;
    const moreOut = PG ? `, "more": more` : '';
    call = `var in domain.${qv.view}Input
        ${Object.keys(qv.args).length ? `h.patch(&in, ${bq(JSON.stringify(qv.args))})` : ''}
        ${qv.count ? `n, err := h.svc.${qv.view}Count(h.ctx, actor, in)
        if err != nil { return parityErr(err) }
        return map[string]any{"count": n}` : `${after}${list}
        ${rows ? `items := []any{}
        raw, _ := json.Marshal(xs)
        _ = json.Unmarshal(raw, &items)
        return map[string]any{"items": items${moreOut}}` : `ids, states := []string{}, []any{}
        for _, x := range xs { ids = append(ids, x.ID); states = append(states, parityView${T}(x)) }
        return map[string]any{"ids": ids, "rows": states${moreOut}}`}`}`;
  }
  return `case ${i}:
      h.svc.SetClock(specrt.FixedClock(${q(op.at ?? DEFAULT_AT)}))
      ${'rules' in ir && Object.keys(ir.rules ?? {}).length ? `h.svc.SetRules(testRules{${rules}})` : ''}
      ${code}
      actor := ${actor}
      return []specrt.Ref{${refs.join(',')}}, func() map[string]any {
        ${call}
      }`;
}

function source(fixtures           , readFixtures                = []) {
  const setups = fixtures.map(({ sc, raw }, i) => {
    const type = ownerOf(ir, sc.when.command) ;
    const { code, vars } = commandSetup(sc, raw, type, q);
    const { command, actor, as, on, at } = sc.when;
    const factory = ir.aggregates[type].commands[command].factory;
    const target = on ?? vars[type]?.[0].id;
    const refs = Object.entries(vars).flatMap(([t, xs]) => xs.map(x => `{Aggregate:${q(t)}, ID:${x.v}.ID}`));
    const rules = Object.entries(sc.rules ?? {}).map(([k, v]) => `${q(k)}:${v}`).join(',');
    return `case ${i}:
      h.svc.SetClock(specrt.FixedClock(${q(at ?? DEFAULT_AT)}))
      ${'rules' in ir && Object.keys(ir.rules ?? {}).length ? `h.svc.SetRules(testRules{${rules}})` : ''}
      ${code}
      return []specrt.Ref{${refs.join(',')}}, func(args json.RawMessage) (specrt.Outcome, error) {
        var in domain.${command}Input
        h.patch(&in, string(args))
        return h.svc.${command}(h.ctx, domain.Actor{Role:domain.Role(${q(actor)}), ID:${q(as ?? '')}}, ${factory ? '' : `${q(String(target))}, `}in)
      }`;
  });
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
  const readCases = readFixtures.map(readCase);
  return `package tests

import (
  "encoding/json"
  "errors"
  "os"
  "testing"
  "${MOD}/domain"
  "${RUNTIME}/specrt"
)

func paritySetup(h *harness, index int) ([]specrt.Ref, func(json.RawMessage) (specrt.Outcome, error)) {
  switch index {
    ${setups.join('\n')}
  }
  panic("нет сценария")
}

func parityRead(h *harness, ref specrt.Ref) any {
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
    if err := enc.Encode(result); err != nil { t.Fatal(err) }
  }
}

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
      ${NOTIFY ? `if len(step.Withdraw) > 0 { h.seedNotes(step.Withdraw...) }
      before := append([]specrt.Notification(nil), h.st.Notifications()...)` : ''}
      offset := len(h.st.Events())
      out, err := call(step.Args)
      result := map[string]any{}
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
      result["notified"], result["withdrawn"] = notes, withdrawn
      if err := enc.Encode(result); err != nil { t.Fatal(err) }
    }
  }
}
`;
}

export function compileProbe(dir        , fixtures           , readFixtures                = []) {
  const cwd = resolve(goPath()), overlay = join(dir, 'overlay.json'), file = join(dir, 'parity_test.go');
  const binary = join(dir, 'tests'), output = join(dir, 'observations.jsonl');
  writeFileSync(file, source(fixtures, readFixtures));
  writeFileSync(overlay, JSON.stringify({ Replace: { [join(cwd, 'tests', 'zz_specscript_parity_test.go')]: file } }));
  const env = { ...process.env, SPEC_VIA: '', SPEC_PG_URL: '', SPEC_PARITY_OUTPUT: output };
  const stdio = ['pipe', 'pipe', 'pipe']         ;
  execFileSync('go', ['test', '-overlay', overlay, '-c', '-o', binary, './tests'], { cwd, env, stdio: [...stdio] });
  const reads = (indexes          , pgURL = '')         => {
    if (!indexes.length) return [];
    try {
      execFileSync(binary, ['-test.run=^TestSpecScriptParityReads$', '-test.timeout=5m'], {
        cwd: join(cwd, 'tests'), input: JSON.stringify(indexes), env: { ...env, SPEC_PG_URL: pgURL }, stdio: [...stdio],
      });
    } catch (e) {
      throw new Error(`стенд Go: ${String((e                       ).stdout ?? '')} ${(e         ).message}`);
    }
    const lines = readFileSync(output, 'utf8').trim().split('\n').map(line => JSON.parse(line)        );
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
    const lines = readFileSync(output, 'utf8').trim().split('\n').map(line => JSON.parse(line)        );
    if (lines.length !== runs.reduce((n, r) => n + r.steps.length, 0)) throw new Error('неполный ответ стенда Go');
    let i = 0;
    return runs.map(r => r.steps.map(() => lines[i++]));
  };
  return Object.assign(commands, { reads });
}
