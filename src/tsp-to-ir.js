// TypeSpec -> IR: отдельная команда ir и первый шаг генераторов.
import { compileModel } from './compile-model.js';
import { reportFor } from './diagnostics.js';

const [main, out = 'out/model.ir.json'] = process.argv.slice(2);
const report = reportFor('ir', false);
await compileModel(report, main, out);
report.finish();
