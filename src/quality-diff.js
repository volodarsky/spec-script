// Сравнение двух отчётов без доступа к репозиторию или файлам прежней генерации.
import { readFileSync } from 'node:fs';
                                                   
                                                    

                     
               
                         
                  
                                                                         
  
                                                                                      

function validCheck(c       ) {
  return typeof c?.name === 'string' && (c.version === null || typeof c.version === 'string') &&
    Array.isArray(c.scope) && c.scope.every(s => typeof s === 'string') &&
    ['passed', 'failed', 'missing', 'partial', 'not-applicable'].includes(c.status);
}

function validIssue(d            ) {
  const pos = d?.location;
  if (pos !== undefined) {
    if (typeof pos?.file !== 'string') return false;
    for (const n of [pos.line, pos.column]) if (n !== undefined && (!Number.isInteger(n) || n < 1)) return false;
  }
  return d?.source === 'quality' && typeof d.tool === 'string' && typeof d.message === 'string' &&
    (d.rule === undefined || typeof d.rule === 'string') &&
    (d.code === 'quality.missing' ? d.severity === 'warning' :
      d.severity === 'error' && (d.code === 'quality.failed' || d.code === 'quality.required'));
}

export function readBaseline(path        )      {
  const r = JSON.parse(readFileSync(path, 'utf8'));
  const checks = r?.result?.checks;
  if (r?.version !== 1 || r.command !== 'quality' || typeof r.ok !== 'boolean' || typeof r.strict !== 'boolean' ||
      !Array.isArray(checks) || !checks.length || !checks.every(validCheck) ||
      !Array.isArray(r.diagnostics) || !r.diagnostics.every(validIssue))
    throw new Error('нужен отчёт specscript quality --json версии 1');
  return { checks, diagnostics: r.diagnostics, ...(r.result.metrics ? { metrics: r.result.metrics } : {}) };
}

function complete(run     , check        ) {
  if (check?.status === 'passed') return true;
  if (check?.status !== 'failed') return false;
  const issues = run.diagnostics.filter(d => d.tool === check.name);
  return issues.length > 0 && issues.every(d => d.code === 'quality.failed' && d.location);
}

export function compareQuality(before     , after     ) {
  const names = new Set([...before.checks, ...after.checks].map(c => c.name));
  const skipped           = [];
  const added               = [], removed               = [];
  for (const name of names) {
    const a = before.checks.find(c => c.name === name), b = after.checks.find(c => c.name === name);
    if (a?.status === 'not-applicable' && b?.status === 'not-applicable') continue;
    // Не выдаём пропуск проверки или смену охвата за исправленные ошибки.
    if (!complete(before, a) || !complete(after, b) || JSON.stringify(a?.scope) !== JSON.stringify(b?.scope)) {
      skipped.push(name);
      continue;
    }
    // Две ошибки одного вида в одном файле учитываются дважды. Сдвиг строк не создаёт новую ошибку.
    const key = (d            ) => JSON.stringify([d.location?.file, d.rule ?? d.message]);
    const old = new Map                      ();
    for (const d of before.diagnostics) if (d.tool === name) {
      const k = key(d);
      if (!old.has(k)) old.set(k, []);
      old.get(k) .push(d);
    }
    for (const d of after.diagnostics) if (d.tool === name && !old.get(key(d))?.pop()) added.push(d);
    for (const group of old.values()) removed.push(...group);
  }
  return { added, removed, skipped };
}
