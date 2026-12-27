// TypeSpec -> IR: отдельная команда ir и первый шаг генераторов.
import { compileModel } from './compile-model.js';
import { reportFor } from './diagnostics.js';

const args = process.argv.slice(2);
const report = reportFor('ir', args.includes('--json'));
const paths = args.filter(a => a !== '--json');
if (paths.length > 2 || paths.some(a => a.startsWith('-'))) {
  report.error('specscript ir [--json] [модель.tsp [снимок.json]]', 'cli', 'cli.option');
} else {
  const [main, out = 'out/model.ir.json'] = paths;
  await compileModel(report, main, out);
}
report.finish();
