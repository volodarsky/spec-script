// Поток проверки мутаций модели (mutate --jobs): своя копия модели и сценариев, по одной мутации за сообщение.
import { parentPort, workerData } from 'node:worker_threads';
import { loadScenarioSet } from './check.js';
import { reportFor } from './diagnostics.js';
import { parseIR } from './lib.js';
import { modelMutations, runModel,                 } from './mutate.js';

const { model, exceptions } = workerData                                             ;
const ir = parseIR(model, 'текущая модель'), files = loadScenarioSet(reportFor('mutate', true), [], ir);
const all = new Map(modelMutations(ir).map(m => [m.id, m]));
parentPort .on('message', (id        ) => parentPort .postMessage(runModel(ir, files, [all.get(id) ], exceptions)[0]));
