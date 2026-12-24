// Исполнение на слоях поверх книги (render --matrix, план после 1.34, C2): какие ветки автомата, отказы, колонки и
// ограничения базы видели прогоны e2e. Источник — матрица (matrix.json). Ветку называет модель, итог шага — слой.
// Без матрицы книга этого модуля не касается: обычный render даёт те же байты.
import { NAMES, type Status } from '../e2e-plan.ts';
import type { Stage } from '../check.ts';
import type { Matrix, Observed } from '../matrix.ts';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export type Seen = { layer: string; scenario: string; step: number; run?: string; state: 'done' | 'bad' | 'missed'; why?: string };
export type Attempt = { command: string; from?: string; error?: string; stage?: Stage; check?: string; branch?: string; seen: Seen[] };
export type TableSeen = { columns: Map<string, { field: string; seen: Seen[] }>; records: Map<string, Seen[]>; sql: Map<string, Seen[]>; undone: Map<string, Seen[]>; refused: Map<string, Seen[]> };
export type Execution = {
  stale?: string;
  layers: { layer: string; name: string }[];   // без симулятора: он назвал ветки и сам себя не подтверждает
  branch(address: string): Seen[];
  attempts(aggregate: string): Attempt[];      // команды без смены статуса и отказы
  table(name: string): TableSeen | undefined;
  link(s: Seen): string;
};

// columns — поле модели → колонки (impact-effects.ts: fieldColumns); page — от страниц книги до e2e.html
export function executionOf(m: Matrix, columns: Map<string, string[]>, page: string, stale?: string): Execution {
  const layers = stale ? [] : m.layers.filter(l => l.layer !== 'model').map(l => ({ layer: l.layer, name: l.name }));
  const layerOf = new Map(m.runs.filter(r => !r.stale).map(r => [r.id, r.layer])), shown = new Set(layers.map(l => l.layer));
  const by = new Map<string, Observed[]>();
  for (const o of m.observations) if (shown.has(layerOf.get(o.run)!)) { const k = `${o.scenario}|${o.step}`; by.set(k, [...by.get(k) ?? [], o]); }
  const word = (s: Status | undefined) => s ? NAMES[s] : 'не выбран';
  // итог шага на каждом слое; доказательство — сверка записи или итога, а не один код ответа
  const seenOf = (scenario: string, step: number): Seen[] => layers.flatMap(({ layer }): Seen[] => {
    const own = (by.get(`${scenario}|${step}`) ?? []).filter(o => layerOf.get(o.run) === layer);
    if (!own.length) return [{ layer, scenario, step, state: 'missed', why: word(m.scenarios.find(s => s.id === scenario)?.layers[layer]) }];
    return own.map(o => {
      const e = o.effects, proof = [e.model, e.database, e.api, e.test].includes('passed');
      const state = o.status === 'failed' || o.status === 'error' ? 'bad' : (o.status === 'passed' || o.status === 'partial') && proof ? 'done' : 'missed';
      return { layer, scenario, step, run: o.run, state, ...(state !== 'done' && { why: word(o.status) }) };
    });
  });
  const branches = new Map<string, Seen[]>(), attempts = new Map<string, Attempt>();
  if (!stale) for (const s of m.scenarios) for (const st of s.steps) {
    const seen = seenOf(s.id, st.step);
    for (const b of st.branches ?? []) {
      branches.set(b, [...branches.get(b) ?? [], ...seen]);
      const [kind, aggregate, command, from, , to] = b.split('|');
      if (kind !== 'edge' || to) continue;
      const a = attempts.get(b) ?? { command: `${aggregate}.${command}`, from, branch: b, seen: [] };
      a.seen.push(...seen); attempts.set(b, a);
    }
    if (st.refusal && st.error) {
      const r = st.refusal, key = ['отказ', r.command, r.from ?? '', st.error, r.stage, r.check ?? ''].join('|');
      const a = attempts.get(key) ?? { ...r, error: st.error, seen: [] };
      a.seen.push(...seen); attempts.set(key, a);
    }
  }
  const tables = new Map<string, TableSeen>();
  const table = (name: string) => { if (!tables.has(name)) tables.set(name, { columns: new Map(), records: new Map(), sql: new Map(), undone: new Map(), refused: new Map() }); return tables.get(name)!; };
  const put = (map: Map<string, Seen[]>, key: string, s: Seen) => map.set(key, [...map.get(key) ?? [], s]);
  const KIND = { added: 'появились', changed: 'изменились', removed: 'пропали' };
  for (const list of by.values()) for (const o of list) if (o.data) {
    const s: Seen = { layer: layerOf.get(o.run)!, scenario: o.scenario, step: o.step, run: o.run, state: 'done' };
    for (const c of o.data.changes) for (const f of c.fields) for (const col of columns.get(`${c.aggregate}.${f}`) ?? []) {
      const at = col.lastIndexOf('.'), t = table(col.slice(0, at)), name = col.slice(at + 1), rows = `${c.aggregate} — ${KIND[c.kind]}`;
      const x = t.columns.get(name) ?? { field: `${c.aggregate}.${f}`, seen: [] };
      x.seen.push(s); t.columns.set(name, x);
      if (!t.records.get(rows)?.includes(s)) put(t.records, rows, s);
    }
    for (const q of o.data.sql ?? []) if (q.rows || !q.done) put(q.done ? table(q.table).sql : table(q.table).undone, q.op, s);
    for (const r of o.data.refused ?? []) put(table(r.table).refused, r.constraint, s);
  }
  return { ...(stale && { stale }), layers, branch: a => branches.get(a) ?? [], attempts: a => [...attempts.values()].filter(x => x.command.startsWith(a + '.')), table: t => tables.get(t),
    link: s => `${page}#scenario=${encodeURIComponent(s.scenario)}&step=${s.step}${s.run ? `&run=${encodeURIComponent(s.run)}` : ''}` };
}

export const STAGE: Record<Stage, string> = { status: 'статус записи', guard: 'правило команды', data: 'запись: занятый id или уникальность', nested: 'вызванная команда', early: 'раньше правил: роль, входные данные или нет связанной записи', late: 'после правил: нет связанной записи или календаря' };
export const layersOf = (seen: Seen[], state: Seen['state']) => [...new Set(seen.filter(s => s.state === state).map(s => s.layer))];
const unique = (seen: Seen[]) => { const by = new Map<string, Seen>(); for (const s of seen) if (!by.has(`${s.scenario}|${s.step}`)) by.set(`${s.scenario}|${s.step}`, s); return [...by.values()]; };
const FEW = 3;
const linkTo = (x: Execution, s: Seen) => `<a href="${esc(x.link(s))}">${esc(s.scenario)}${s.step > 1 ? `, шаг ${s.step}` : ''}</a>`;
export function links(x: Execution, seen: Seen[]): string {
  const xs = unique(seen);
  return xs.slice(0, FEW).map(s => linkTo(x, s)).join(', ') + (xs.length > FEW ? ` <details class="more"><summary>ещё ${xs.length - FEW}</summary>${xs.slice(FEW).map(s => linkTo(x, s)).join(', ')}</details>` : '');
}
// строка на слой: что видел прогон, а без данных — почему
export function layerRows(x: Execution, seen: Seen[], done: string): string {
  return x.layers.map(l => {
    const own = seen.filter(s => s.layer === l.layer), ok = own.filter(s => s.state === 'done'), bad = own.filter(s => s.state === 'bad'), missed = own.filter(s => s.state === 'missed');
    const cells = [ok.length ? `<span class="ok">${done}: ${unique(ok).length}</span> — ${links(x, ok)}` : '', bad.length ? `<span class="bad">не прошли: ${unique(bad).length}</span> — ${links(x, bad)}` : '',
      ok.length + bad.length ? '' : missed.length ? `нет данных: ${esc([...new Set(missed.map(s => s.why ?? 'не проверено'))].join(', '))} — ${links(x, missed)}` : 'нет данных: такого сценария нет'];
    return `<tr data-layer="${esc(l.layer)}"><th>${esc(l.name)}</th><td>${cells.filter(Boolean).join('<br>')}</td></tr>`;
  }).join('');
}
const marks = (seen: Seen[]) => ` data-done="${esc(layersOf(seen, 'done').join(' '))}" data-bad="${esc(layersOf(seen, 'bad').join(' '))}"`;
export const proofTable = (x: Execution, seen: Seen[], done: string) => `<div class="proof"${marks(seen)}><table>${layerRows(x, seen, done)}</table></div>`;

export function pickLayer(x: Execution): string {
  return x.layers.length > 1 ? `<div class="map-tools proof-pick" hidden><label>Исполнение <select data-proof><option value="">любой прогон</option>${x.layers.map(l => `<option value="${esc(l.layer)}">${esc(l.name)}</option>`).join('')}</select></label></div>` : '';
}
export function notice(x: Execution, page: string, what: 'model' | 'schema'): string {
  if (x.stale) return `<div class="proof-note stale" role="note"><strong>Отчёт прежний: ${esc(x.stale)}.</strong> Отметок исполнения нет. <a href="${esc(page)}">Матрица прогонов</a></div>`;
  if (!x.layers.length) return `<div class="proof-note stale" role="note"><strong>В матрице нет прогонов, кроме симулятора.</strong> Отметок исполнения нет.</div>`;
  const text = what === 'model'
    ? 'Под действием: «исполнено 1 из 2» — сколько вариантов стрелки прошло в прогонах. Какая ветка выбрана, известно из модели, прогон подтвердил итог шага. Отказы стрелку не отмечают: они в таблице «Без смены статуса и отказы».'
    : 'В таблице: «3/14» — у скольких колонок прогоны видели новое значение. Это сравнение записей до и после команды. SQL и отказ ограничения показаны отдельно: выполненный UPDATE перечисляет все колонки и изменения каждой не доказывает. Какие индексы использовала база, прогоны не проверяют.';
  return `<div class="proof-note" role="note"><strong>Исполнение: ${esc(x.layers.map(l => l.name).join('; '))}.</strong> ${text} <a href="${esc(page)}">Матрица прогонов</a></div>`;
}

export const PROOF_CSS = `
.proof-note{border:1px solid var(--book-line);border-left:3px solid var(--book-link);border-radius:8px;padding:10px 14px;margin:14px 0;font-size:14px}.proof-note.stale{border-left-color:var(--book-bad,#c0362c)}
.proof table,.proof-all table{width:auto;min-width:0;font-size:13px;margin:6px 0}.proof th,.proof td,.proof-all th,.proof-all td{padding:4px 10px 4px 0;border:0;border-bottom:1px solid var(--book-line);text-align:left;vertical-align:top;background:none}
.proof-all{overflow-x:auto}.proof .ok,.proof-all .ok{color:var(--book-ok)}.proof .bad,.proof-all .bad{color:var(--book-bad,#c0362c);font-weight:600}
.proof .more,.proof-all .more,.er .more{display:inline;padding:0;margin:0;border:0;font-size:inherit}
.fsm a text.run{font-size:11.5px;font-weight:600;fill:var(--book-muted)}.fsm a.run-all text.run{fill:var(--book-ok)}.fsm a.run-bad text.run{fill:var(--book-bad,#c0362c)}
.fsm a.run-all rect{stroke:var(--book-ok);stroke-width:2.2}.fsm a.run-some rect{stroke:var(--book-ok)}.fsm a.run-bad rect{stroke:var(--book-bad,#c0362c);stroke-width:2.2}
.erd-node .erd-run{font-size:11px;fill:var(--book-muted)}.erd-node .erd-run.on{fill:var(--book-ok);font-weight:700}
.er-run{display:block;font-size:12.5px;color:var(--book-muted)}
`;
// выбор прогона: текст и цвет отметок пересчитываются по data-done, строки остальных слоёв скрываются
export const PROOF_JS = `
{
  const picks=[...document.querySelectorAll('select[data-proof]')];
  const list=(x,k)=>(x?.dataset[k]||'').split(' ').filter(Boolean);
  function show(layer){
    for(const p of picks)p.value=layer;
    const has=(x,k)=>layer?list(x,k).includes(layer):list(x,k).length>0;
    for(const a of document.querySelectorAll('.fsm a[data-branches]')){
      const run=a.querySelector('text.run');
      if(!run)continue;
      const all=a.dataset.branches.split(' ').map(id=>document.querySelector('#'+CSS.escape(id)+' .proof'));
      const done=all.filter(x=>has(x,'done')).length,bad=all.some(x=>has(x,'bad'));
      run.textContent=(bad?'не прошло · ':'')+'исполнено '+done+' из '+all.length;
      a.classList.toggle('run-bad',bad);a.classList.toggle('run-all',!bad&&done===all.length);a.classList.toggle('run-some',!bad&&done>0&&done<all.length);
    }
    for(const node of document.querySelectorAll('.erd-node')){
      const cols=[...node.querySelectorAll('.erd-fields .erd-run')],total=node.querySelector('.erd-run.total');
      for(const c of cols){const on=has(c,'done');c.textContent=on?'✓':'—';c.classList.toggle('on',on)}
      const n=cols.filter(c=>c.classList.contains('on')).length;
      if(total){total.textContent=n+'/'+cols.length;total.classList.toggle('on',n>0)}
    }
    for(const x of document.querySelectorAll('[data-layer]'))x.hidden=!!layer&&x.dataset.layer!==layer;
  }
  for(const p of picks){p.closest('[hidden]')?.removeAttribute('hidden');p.addEventListener('change',()=>show(p.value))}
}
`;
