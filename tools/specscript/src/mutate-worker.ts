// Поток проверки мутаций модели (mutate --jobs): своя копия модели и сценариев, по одной мутации за сообщение.
import { parentPort, workerData } from 'node:worker_threads';
import { loadScenarioSet } from './check.ts';
import { reportFor } from './diagnostics.ts';
import { parseIR } from './lib.ts';
import { modelMutations, runModel, type Exceptions } from './mutate.ts';

const { model, exceptions } = workerData as { model: string; exceptions: Exceptions };
const ir = parseIR(model, 'текущая модель'), files = loadScenarioSet(reportFor('mutate', true), [], ir);
const all = new Map(modelMutations(ir).map(m => [m.id, m]));
parentPort!.on('message', (id: string) => parentPort!.postMessage(runModel(ir, files, [all.get(id)!], exceptions)[0]));
