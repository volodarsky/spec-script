// Отказ генератора Go с видом (R36): модель или сценарии — для явного результата сухого прогона (gen-probe.ts).
export const probing = () => process.argv.includes('--probe');
export class GenRefusal extends Error {
  kind: 'model' | 'scenario';
  constructor(kind: 'model' | 'scenario', message: string) { super(message); this.kind = kind; }
}
export type ProbeResult = { ok: true } | { ok: false; kind: 'model' | 'scenario' | 'plan' | 'internal'; message: string };
