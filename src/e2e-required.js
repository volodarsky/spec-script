// Обязательные проверки (profile: e2e.required): операция → слои, на которых она должна быть проверена. Слой — условия прогона (matrix.ts: layerId).
// Обычный прогон о пропуске предупреждает; здесь пропуск — ошибка с причиной. Ни процессов, ни файлов.
                                                            
import { ownerOf, viewOwnerOf,         } from './lib.js';

                                    // каждый сценарий операции прошёл полностью | хотя бы один успешный
                                                                    
const LAYER = /^(model|go(-http)?(-postgres)?|(http|ui)(-oidc)?(-kafka)?(-main)?(-(routes|refusals|races))?)$/;

export function requiredOf(ir    , profile     )         {
  const list = profile.e2e?.required, out         = [];
  if (list === undefined || list === null) return out;
  const bad = (at        , text        )        => { throw new Error(`профиль: e2e.required${at} — ${text}`); };
  for (const [operation, v] of Object.entries     (list)) {
    const at = `.${operation}`, [agg, name, more] = operation.split('.');
    if (more !== undefined || !name || ownerOf(ir, name) !== agg && viewOwnerOf(ir, name) !== agg) bad(at, 'нет такой команды или представления; нужно «Агрегат.Команда»');
    const layers                      = Array.isArray(v) ? v.map(l => [l, 'all']) : v && typeof v === 'object' ? Object.entries(v) : typeof v === 'string' ? [[v, 'all']] : [];
    if (!layers.length) bad(at, 'нужен список слоёв: [http, http-main] или { http: all, http-main: any }');
    for (const [layer, want] of layers) {
      if (!LAYER.test(String(layer))) bad(at, `слоя «${layer}» не бывает: model; go, go-http, go-postgres, go-http-postgres; http или ui, затем по порядку -oidc, -kafka, -main, -routes (например http-main)`);
      if (want !== 'all' && want !== 'any') bad(`${at}.${layer}`, 'all — каждый сценарий операции, any — хотя бы один успешный');
      if (out.some(x => x.operation === operation && x.layer === layer)) bad(at, `слой ${layer} назван дважды`);
      out.push({ operation, layer, want: want         });
    }
  }
  return out;
}

const SAID                                  = { failed: 'не совпал', error: 'сбой', partial: 'проверен частично', skipped: 'не выполнен', not_applicable: 'в этих условиях не выполняется' };
const whyOf = (r                ) => r.reason ?? r.steps.find(s => s.status !== 'passed')?.reason ?? r.steps.flatMap(s => s.observations).find(o => o.status !== 'passed')?.expectation;
const RANK           = ['failed', 'error', 'blocked', 'passed', 'partial', 'skipped', 'not_applicable'];
export const checkOf = (n      ) => `${n.operation} на слое ${n.layer}`;
/** Какой командой получить слой: чего прогон не знает — в угловых скобках. */
export const runOf = (layer        )         => {
  if (layer === 'model') return 'npx specscript check';
  if (layer.startsWith('go')) return `npx specscript e2e --tests ${{ go: 'memory', 'go-http': 'http', 'go-postgres': 'postgres' }[layer] ?? 'postgres-http'}`;
  const on = (x        , flag        ) => (layer.includes(`-${x}`) ? [flag] : []);
  return ['npx specscript e2e', layer.startsWith('ui') ? '--ui <файл>' : '--http', ...on('oidc', '--auth oidc'), ...on('kafka', '--events'), ...on('main', '--main ./cmd/<имя>'), ...on('routes', '--routes <файл>'), ...on('refusals', '--refusals'), ...on('races', '--races')].join(' ');
};

/** Чего не хватает: операция, причина, сценарий и команда повтора. results — всё, что выполнено на слое; catalog — сценарии операции, которые должны быть (если известны). */
export function unmet(needs        , layers                                                 , catalog                        )                                    {
  return needs.flatMap(need => {
    const all = layers(need.layer), miss = (why        ) => [{ need, message: `${checkOf(need)}: ${why}` }], name = need.operation.split('.')[1];
    if (!all) return miss(`нет прогона — ${runOf(need.layer)}`);
    const by = new Map                        ();
    for (const r of all) if (r.operations?.some(o => o.name === name)) { const was = by.get(r.id); if (!was || RANK.indexOf(r.status) < RANK.indexOf(was.status)) by.set(r.id, r); }
    const own = [...by.values()], lost = (catalog?.(need) ?? []).filter(id => !by.has(id));
    if (!own.length) return miss('ни один сценарий операции не выполнялся');
    const open = own.filter(r => r.status !== 'passed'), broken = open.filter(r => ['failed', 'error', 'blocked'].includes(r.status));
    const told = (xs                  ) => xs.slice(0, 3).map(r => { const why = whyOf(r); return `${r.id} — ${SAID[r.status] ?? r.status}${why ? ` (${why})` : ''}${r.repeat ? `; повторить: ${r.repeat}` : ''}`; }).join('; ') + (xs.length > 3 ? `; и ещё ${xs.length - 3}` : '');
    if (need.want === 'any') {
      if (broken.length) return miss(told(broken));
      // успешен шаг самой операции: успех другой команды его не заменяет, а ожидаемый отказ соседнего шага ему не мешает
      const proof = own.flatMap(r => r.status === 'passed' ? r.operations .filter(o => o.name === name).map(o => o.outcome ?? 'unknown') : []);
      if (proof.includes('success')) return [];
      const only = proof.includes('unknown') ? 'успех операции из пройденных проверок не виден (своя проверка маршрута или разные исходы одновременных запросов)' : proof.length ? 'прошли только ожидаемые отказы' : '';
      return miss(`ни один сценарий с успешной операцией не прошёл полностью: ${[only, told(open)].filter(Boolean).join('; ')}`);
    }
    return open.length ? miss(told(open)) : lost.length ? miss(`не выполнялись: ${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ` и ещё ${lost.length - 5}` : ''}`) : [];
  });
}
