import { CODES, type Code, type CompilerCode, type Severity, type Source } from './codes.ts';

export type Diagnostic = {
  code: Code | CompilerCode;
  severity: Severity;
  source: Source;
  message: string;
  location?: { file: string; line?: number; column?: number };
  id?: string;   // lint.*: ключ исключения в lint.yaml
  tool?: string;
  rule?: string;
  scenario?: string;
  command?: string;
  state?: string;
  branch?: number;
  field?: string;
  // analysis.*: агрегат и обоснование замечания
  aggregate?: string;
  evidence?: object;
  // contexts.denied: контексты, действие и путь зависимости
  from?: string;
  to?: string;
  action?: string;
  path?: string[];
};

// Координаты и код остаются данными, даже когда CLI печатает короткое сообщение.
export class InputError extends Error {
  diagnostic: Diagnostic;
  constructor(diagnostic: Diagnostic, text = diagnostic.message) {
    super(text);
    this.diagnostic = diagnostic;
  }
}

/** Шаг, который запускают отдельным процессом: ошибка во входных файлах — одной строкой, сбой самих инструментов — со стеком. */
export function shortInputErrors(): void {
  process.on('uncaughtException', e => { console.error(e instanceof InputError ? `✖ ${e.message}` : e); process.exit(1); });
}

const COMMON = new Set(['code', 'source', 'severity', 'message', 'location', 'scenario', 'command', 'state', 'branch', 'field']);

export function reportFor(command: 'render' | 'check' | 'lint' | 'quality' | 'fmt' | 'ir' | 'diff' | 'explain' | 'impact' | 'parity' | 'analyze' | 'contexts' | 'routes' | 'mutate' | 'explore' | 'migrate' | 'coverage' | 'play' | 'e2e' | 'doctor' | 'upgrade', json: boolean, strict = false) {
  const diagnostics: Diagnostic[] = [];
  const summary = { total: 0, passed: 0, gaps: 0, errors: 0, warnings: 0 };
  const log = (line: string) => { if (!json) console.log(line); };
  const add = (d: Diagnostic, text?: string) => {
    // Код из каталога приходит только со своим источником и уровнем.
    const entry = Object.hasOwn(CODES, d.code) ? CODES[d.code as Code] : undefined;
    if (entry && (entry.source !== d.source || entry.severity !== d.severity))
      throw new Error(`диагностика ${d.code}: ${d.source}/${d.severity}, в каталоге ${entry.source}/${entry.severity}`);
    const extra = entry && Object.keys(d).filter(k => d[k as keyof Diagnostic] !== undefined && !COMMON.has(k)
      && !(('fields' in entry ? entry.fields : []) as readonly string[]).includes(k));
    if (extra?.length) throw new Error(`диагностика ${d.code}: поля ${extra.join(', ')} не описаны в каталоге`);
    diagnostics.push(d);
    if (d.severity === 'error') summary.errors++;
    else summary.warnings++;
    if (text !== undefined) log(text);
  };
  const error = (e: unknown, source: Source, code: Code, file?: string) => {
    if (e instanceof InputError) { add(e.diagnostic, `✖ ${e.message}`); return; }
    const message = e instanceof Error ? e.message : String(e);
    const pos = (e as { linePos?: { line: number; col: number }[] })?.linePos?.[0];
    const location = file ? { file, ...(pos && { line: pos.line, column: pos.col }) } : undefined;
    add({ severity: 'error', source, code, message, location }, `✖ ${file && !message.includes(file) ? file + ': ' : ''}${message}`);
  };
  const finish = (extra: Record<string, unknown> = {}) => {
    const ok = summary.errors === 0;
    const counts = command === 'check' ? summary : { errors: summary.errors, warnings: summary.warnings };
    if (json) console.log(JSON.stringify({ version: 1, command, ok, strict: self.strict, summary: counts, diagnostics, ...extra }));
    process.exitCode = ok ? 0 : 1;
  };
  const self = { command, log, add, error, finish, summary, strict, json, diagnostics: diagnostics as readonly Diagnostic[] };
  return self;
}
export type Report = ReturnType<typeof reportFor>;
