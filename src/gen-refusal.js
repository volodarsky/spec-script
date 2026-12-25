// Отказ генератора Go с видом (R36): модель или сценарии — для явного результата сухого прогона (gen-probe.ts).
export const probing = () => process.argv.includes('--probe');
export class GenRefusal extends Error {
  kind                      ;
  constructor(kind                      , message        ) { super(message); this.kind = kind; }
}
                                                                                                                          
