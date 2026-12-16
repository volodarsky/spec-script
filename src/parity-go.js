// Дополнительный тест компилируется через go test -overlay. В каталоге проекта
// нет временных файлов, существующий domain исполняется без перегенерации.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { commandSetup } from './emit-go-tests.js';
import { ir, MOD, NOTIFY, q } from './go-ctx.js';
import { pascal } from './cel-go.js';
import { goPath, RUNTIME } from './rel.js';
import { DEFAULT_AT, ownerOf,                                 } from './lib.js';
                                                   

                                                                                 
                                                                                   

function source(fixtures           ) {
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
  const reads = Object.entries(ir.aggregates).map(([type, a]) => {
    const derived = Object.keys(a.derived ?? {}).map(f => `${q(f)}: x.${pascal(f)}()`).join(',');
    return `case ${q(type)}:
      x := h.st.${type}(ref.ID)
      if x == nil { return nil }
      return map[string]any{"fields":x, "derived":map[string]any{${derived}}}`;
  });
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

export function compileProbe(dir        , fixtures           ) {
  const cwd = resolve(goPath()), overlay = join(dir, 'overlay.json'), file = join(dir, 'parity_test.go');
  const binary = join(dir, 'tests'), output = join(dir, 'observations.jsonl');
  writeFileSync(file, source(fixtures));
  writeFileSync(overlay, JSON.stringify({ Replace: { [join(cwd, 'tests', 'zz_specscript_parity_test.go')]: file } }));
  const env = { ...process.env, SPEC_VIA: '', SPEC_PG_URL: '', SPEC_PARITY_OUTPUT: output };
  const stdio = ['pipe', 'pipe', 'pipe']         ;
  execFileSync('go', ['test', '-overlay', overlay, '-c', '-o', binary, './tests'], { cwd, env, stdio: [...stdio] });
  return (runs       , pgURL = '') => {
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
}
