// Отказы, выведенные из модели (e2e --refusals): от успешного сценария меняется одно условие, и модель должна отказать.
// Исходный сценарий — положительный контроль: без этой правки команда проходит. Для числа у границы контроль —
// соседнее значение, которое ещё проходит. Ожидание берётся у модели, поэтому прогон проверяет, что сервис ей следует;
// верна ли сама модель, здесь не решается (для этого — explore --property). Ни процессов, ни сети.
import { fileBytes } from './e2e-files.js';
import { written } from './explore-confirm.js';
import { siteAddresses } from './addresses.js';
import { canonInt } from './bigint.js';
import { stepDetail, traceCommand } from './check.js';
import { givenVariations, OUTSIDER, patchGiven, stepVariations,             } from './explore-inputs.js';
import { ownerOf, thenIds, idKind,                                          } from './lib.js';
                                                   
                                                 
import { createSimulator,           } from './simulator/simulator.js';
                                        
import { testName } from './scenario-names.js';

                                                                                                    
export const KINDS                       = { role: 'роль', actor: 'участник', status: 'статус записи', missing: 'нет связанной записи', limit: 'граница числа', input: 'значение параметра', time: 'время', related: 'связанная запись' };
                                                                                                                                                                     
                                                                                                        
                                 
                                                                                                                                                                       

const NOBODY = { number: '990099', uuid: '00000000-0000-4000-8000-000000990099', other: 'refusal-nobody' };
                                                                                                                     

// legends — «id домена → запись в сценарии» (resolveScenarioIds)
export function refusalsOf(ir    , legends                                               , catalog               , analysis                         , profile         )           {
  const addresses = siteAddresses(ir), { violated } = createSimulator(ir), list                   = [], controls = new Map                     (), skipped                      = [], seen = new Set        (), tried = new Set        (), ids = new Set(catalog.map(x => testName(x.id)));   // id различаются и якорем в книге, и именем теста: черновик можно перенести в spec/
  const roles           = ir.actors.filter(r => r !== 'System');
  // запись, которой точно нет ни в given, ни среди заготовок
  const nobody = (type        ) => { const k = idKind(ir, type, profile       ); return k === 'number' ? NOBODY.number : k === 'uuid' ? NOBODY.uuid : NOBODY.other; };

  // итог по модели; undefined — на этом входе она итога не даёт: вариант не подходит
  const outcome = (sc                 )                   => { try { return traceCommand(ir, sc, [sc.when.args]).steps[0]; } catch { return; } };
  const refused = (sc                 ) => { const s = outcome(sc); return s?.error ? { error: s.error, step: s } : undefined; };
  const passes = (sc                 ) => { const s = outcome(sc); return !!s && !s.error && !s.ensures && !s.violation; };
  const skip = (scenario        , what        , reason        ) => { if (!skipped.some(s => s.what === what)) skipped.push({ scenario, what, reason }); };
  // исходное состояние невозможно: запись нарушает свой инвариант или до статуса нет пути
  const impossible = (step      , type        , status         ) => {
    for (const [t, by] of Object.entries(step.states)) for (const s of Object.values      (by)) { const bad = violated(ir.aggregates[t], s); if (bad.length) return `${t} нарушает ${bad[0].id}`; }
    return status && !analysis.paths.has(`${type}.${status}`) ? `статус ${type}.${status} недостижим` : undefined;
  };

  for (const x of catalog) {
    const sc = x.steps[0].sc                   ;
    if (x.flow || !sc.when || !x.steps[0].net || 'error' in sc.then) continue;
    const type = ownerOf(ir, sc.when.command) , agg = ir.aggregates[type], cmd = agg.commands[sc.when.command], operation = `${type}.${sc.when.command}`, raw = x.raw        ;
    const base = outcome(sc);
    if (!base || base.error) continue;
    const target = cmd.factory ? undefined : String(sc.when.on ?? thenIds(ir, sc.given, type, [{}])[0]);
    const detail = stepDetail.get(base), world = (detail?.before() ?? {})       , self = target ? world[type]?.[target] : undefined;
    const cases         = [];
    const when = (patch      )                  => ({ ...sc, when: { ...sc.when, ...patch } });
    const rawWhen = (patch      )       => ({ ...raw, when: { ...raw.when, ...patch } });
    const rawArg = (key        , v         ) => rawWhen({ [sc.when.command]: { ...raw.when?.[sc.when.command], [key]: written(cmd.params[key], v) } });
    const withArg = (key        , v         ) => when({ args: { ...sc.when.args, [key]: v } });

    for (const role of roles) if (!cmd.actors.includes(role)) cases.push({ kind: 'role', key: `role-${role}`, sc: when({ actor: role }), raw: rawWhen({ by: role }), changed: [{ what: 'роль', from: sc.when.actor, to: role, why: 'роли нет в @by' }] });

    if (self) for (const status of (agg.fields[agg.stateField]       ).values ?? []) {
      if (cmd.from.includes(status) && !cmd.forbidden?.[status]) continue;
      const given = patchGiven(sc.given, type, target , agg.stateField, status), shown = given && patchGiven(raw.given ?? sc.given, type, formOf(raw.given, type, target , legends.get(x.id)), agg.stateField, status);
      if (given) cases.push({ kind: 'status', key: `status-${status}`, sc: { ...sc, given: given        }, raw: { ...raw, given: shown }, changed: [{ what: `${type}.${agg.stateField}`, from: self[agg.stateField], to: status, why: 'команда из этого статуса не выполняется' }] });
    }

    for (const [key, p] of Object.entries     (cmd.params)) {
      const rel = Object.values     ((cmd       ).relations ?? {}).find(r => r.param === key), to = rel?.aggregate ?? (String(p.type).startsWith('ref:') ? p.type.slice(4) : undefined);
      if (!to || p.type === 'list' || sc.when.args[key] === undefined) continue;
      cases.push({ kind: 'missing', key: `${key}-missing`, sc: withArg(key, nobody(to)), raw: rawArg(key, nobody(to)), changed: [{ what: key, from: sc.when.args[key], to: nobody(to), why: `записи ${to} с таким id нет` }] });
    }

    const action = { args: sc.when.args, actor: sc.when.actor, as: sc.when.as, at: sc.when.at };
    for (const v of stepVariations(ir, type, sc.when.command, { self, world, action })) {
      const c = v.changed[0];
      if (v.changed.length !== 1 || c.dim === 'role' || c.dim === 'param' && !(c.key  in cmd.params)) continue;
      const { args, actor: _, ...rest } = v.action;
      if (c.dim === 'as') {
        // посторонний — id того же вида, что у участника сценария: с --auth oidc по нему заводится запись
        const own = String(sc.when.as ?? ''), id = rest.as !== OUTSIDER ? rest.as : /^\d+$/.test(own) ? NOBODY.number : /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(own) ? NOBODY.uuid : NOBODY.other;
        cases.push({ kind: 'actor', key: c.to === OUTSIDER ? 'as-other' : `as-${id}`, sc: when({ as: id }), raw: rawWhen({ as: id }), changed: [change('участник', { ...c, to: id })] });
      } else if (c.dim === 'at') cases.push({ kind: 'time', key: `at-${rest.at}`, sc: when({ at: rest.at }), raw: rawWhen({ at: rest.at }), changed: [change('время', c)] });
      else if (c.to === undefined) {
        const { [c.key ]: _gone, ...left } = raw.when?.[sc.when.command] ?? {};
        cases.push({ kind: 'input', key: `${c.key}-none`, sc: when({ args }), raw: rawWhen({ [sc.when.command]: left }), changed: [change(c.key , c)] });
      } else cases.push({ kind: cmd.params[c.key ].type === 'int' && sc.when.args[c.key ] !== undefined ? 'limit' : 'input',   // границу искать не от чего, если параметра в сценарии нет
          key: `${c.key}-${c.to}`, sc: withArg(c.key , c.to), raw: rawArg(c.key , c.to), changed: [change(c.key , c)], param: c.key });
    }
    for (const v of givenVariations(ir, type, sc.when.command, sc.given        , { self, world, action }, legends.get(x.id)       )) {
      const given = v.patch(sc.given        ), shown = v.patch((raw.given ?? sc.given)        , true), c = v.changed[0];
      if (given) cases.push({ kind: 'related', key: `${c.key}-${Array.isArray(c.to) && !c.to.length ? 'empty' : c.to}`, sc: { ...sc, given: given        }, raw: { ...raw, given: shown ?? given }, changed: v.changed.map(y => change(y.key , y)) });
    }

    const real = (y                 ) => !cmd.file || typeof fileBytes(y.when.args) !== 'string';   // файл такого вида и размера бывает
    for (let c of cases) {
      // номер файлу даёт сервис, имя правил не касается; вид и размер меняются вместе с содержимым
      if (cmd.file && ['fileId', 'fileName'].includes(c.param ) || !real(c.sc)) continue;
      // то же изменение той же команды уже дало отказ от другого сценария
      const same = [operation, c.kind, c.key].join('|');
      if (tried.has(same)) continue;
      let hit = refused(c.sc);
      if (!hit) continue;
      // запись уперлась в инвариант: правила, которое отказало бы, в модели нет — это вопрос к модели, а не отказ
      if (hit.step.violation) { skip(x.id, `${operation}, ${changedText(c)}`, `модель не отказывает правилом, а нарушает инвариант ${hit.step.violation}: проверьте условия команды`); tried.add(same); continue; }
      const sites = (s      ) => { const last = stepDetail.get(s)?.checks.filter(h => !h.ok).at(-1); return last && (addresses.get(last.id) ?? last.id); };
      const address = sites(hit.step) ?? (c.kind === 'role' ? `${operation}.@by` : c.kind === 'status' ? `${operation}.@from` : operation);
      let control = x;
      if (c.kind === 'limit') {
        // ближайшее к сценарию значение, которому модель отказывает тем же правилом; рядом — последнее, которое проходит
        const at = (n        ) => withArg(c.param , canonInt(n)), alike = (n        ) => { const r = refused(at(n)); return !!r && r.error === hit .error && (sites(r.step) ?? operation) === (sites(hit .step) ?? operation); };
        let near = BigInt(sc.when.args[c.param ]), far = BigInt(c.changed[0].to       );
        while (far - near > 1n || near - far > 1n) { const mid = near + (far - near) / 2n; if (alike(mid)) far = mid; else near = mid; }
        const v = canonInt(far);
        c = { ...c, key: `${c.param}-${v}`, sc: at(far), raw: rawArg(c.param , v), changed: [{ ...c.changed[0], to: v }] };
        if (!real(c.sc)) continue;
        hit = refused(c.sc) ;
        if (near !== BigInt(sc.when.args[c.param ]) && real(at(near))) {
          const ok = at(near), step = outcome(ok);
          if (!step || step.error || !passes(ok)) continue;   // по соседству — другой отказ: он выйдет своим случаем
          const n = canonInt(near), id = `${x.id}~${c.param}-${n}`;
          const then = { states: {}, created: [], events: step.events.map(e => ({ name: e.name })) }                                      ;
          control = derived(x, id, `${x.title} — ${c.param}: ${n}`, { ...ok, then }, rawArg(c.param , n));
          c.changed[0].from = n;
        }
      }
      // правило уже проверено таким же изменением у другого сценария
      const once = [operation, c.kind, hit.error, address, c.kind === 'role' || c.kind === 'status' ? c.key : c.changed[0].what].join('|');
      if (seen.has(once)) { tried.add(same); continue; }
      const what = changedText(c);
      const why = impossible(hit.step, type, c.kind === 'status' ? String(c.changed[0].to) : undefined);
      if (why) { skip(x.id, `${operation}, ${what}`, `исходное состояние невозможно: ${why}`); continue; }
      seen.add(once); tried.add(same);
      let id = `${x.id}~${/^[\p{L}\p{N}_.:+-]{1,60}$/u.test(c.key) ? c.key : `${c.key.split('-')[0]}-${1 + list.filter(y => y.refusal.from === x.id).length}`}`;
      for (let n = 2, head = id; ids.has(testName(id)); n++) id = `${head}-${n}`;
      ids.add(testName(id));
      const { why: _w, ...rest } = c.raw, draft = { ...rest, id, title: `${x.title} — ${what}`, then: { error: hit.error } };
      const scenario = derived(x, id, draft.title, { ...c.sc, then: { error: hit.error } }, draft);
      controls.set(control.id, control);
      list.push({ scenario, refusal: { id, kind: c.kind, from: x.id, operation, changed: c.changed, error: hit.error, address, control: control.id, draft } });
    }
  }
  // у границы бывает невозможное состояние, а у соседнего сценария тот же отказ проверен
  return { list, controls: [...controls.values()], skipped: skipped.filter(s => !list.some(y => `${y.refusal.operation}, ${changedText(y.refusal)}` === s.what)) };
}

// для людей и для файла: что изменено, одной строкой
export const changedText = (r                                   ) => `${KINDS[r.kind]}: ${r.changed.map(y => y.what === KINDS[r.kind] ? text(y.to) : `${y.what} — ${text(y.to)}`).join(', ')}`;
const text = (v         ) => v === undefined ? 'нет' : Array.isArray(v) && !v.length ? 'пусто' : typeof v === 'string' ? v.length > 40 ? `${v.slice(0, 20)}… (${v.length})` : JSON.stringify(v) : String(v);
const change = (what        , c        ) => ({ what, from: c.from, to: c.to, why: c.why });
const derived = (x             , id        , title        , sc                 , raw      )              => {
  const own = { ...sc, id, title }                   ;
  return { ...x, id, title, raw: { ...raw, id, title }, steps: [{ ...x.steps[0], sc: own }] };
};
// id записи — как он написан в файле: по легенде сценария
function formOf(given                  , type        , id        , legend                           ) {
  const forms = [...(legend?.get(id) ?? [])], list = [given?.[type] ?? []].flat()          ;
  return forms.find(f => list.some(r => String(r?.id) === f)) ?? forms.find(f => f.startsWith(type.toLowerCase())) ?? id;
}
