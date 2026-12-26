// Пара независимого влияния (mcdc.ts) на слоях прогонов: coverage --mcdc --matrix. Значения частей известны от симулятора; слой
// подтверждает половину, если исполнил этот шаг с тем же итогом. Насколько подтверждает:
//   decision — решение само видно в трассе Go (e2e --trace): условие вычислено на том же месте и с тем же исходом;
//   result   — совпал только итог шага: само условие слой не показал.
// Нет наблюдений обеих половин — слоя у пары нет, а не «не прошло». Матрица другой модели не принимается целиком
// (e2e-verdict.ts: mismatch), поэтому пара прежней записи условия сюда не попадает.
import type { Matrix, Observed } from '../matrix.ts';
import type { Seen } from './conditions.ts';
import type { Witness } from './mcdc.ts';

export type Proof = 'decision' | 'result';
// Пара слоя — своя: слой мог исполнить не те прогоны, что выбраны для симулятора. status, restored, absent — об этой паре;
// pair — её прогоны, если они не те же, что у основной пары
export type PairLayer = { layer: string; name: string; proof: Proof; scenarios: [string, string]; status: 'strict' | 'masking'; restored?: true; absent?: true; pair?: [Witness, Witness] };
export type LayerProof = { layers: { layer: string; name: string }[]; of(x: Seen, traced: boolean): Map<string, Proof> };

export function layerProof(m: Matrix): LayerProof {
  const layers = m.layers.filter(l => l.layer !== 'model').map(l => ({ layer: l.layer, name: l.name })), shown = new Set(layers.map(l => l.layer));
  const layerOf = new Map(m.runs.filter(r => !r.stale).map(r => [r.id, r.layer])), by = new Map<string, Map<string, Observed[]>>();
  for (const o of m.observations) {
    const layer = layerOf.get(o.run);
    if (!layer || !shown.has(layer)) continue;
    const key = `${o.scenario}|${o.step}`, step = by.get(key) ?? new Map<string, Observed[]>(); by.set(key, step);
    step.set(layer, [...step.get(layer) ?? [], o]);
  }
  return { layers, of: (x, traced) => {
    const out = new Map<string, Proof>();
    for (const [layer, list] of by.get(`${x.scenario}|${x.step ?? 1}`) ?? []) {
      // сбой одного прогона слоя успехом соседа не закрывается
      const ran = list.filter(o => o.status === 'passed' || o.status === 'partial');
      if (!ran.length || list.some(o => o.status === 'failed' || o.status === 'error' || Object.values(o.effects).includes('failed'))) continue;
      if (traced && ran.some(o => o.trace === 'passed')) out.set(layer, 'decision');
      else if (ran.some(o => [o.effects.model, o.effects.database, o.effects.api, o.effects.test, o.effects.response].includes('passed'))) out.set(layer, 'result');
    }
    return out;
  } };
}
