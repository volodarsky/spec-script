// Шаблоны общего Go-кода проекта (tools/specscript/templates/go/<пакет>/<файл>.tmpl -> go/<пакет>/zz_<файл>).
// От модели не зависят; подставляется только путь Go-модуля проекта.

import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { projectOf, goPath } from './rel.ts';

const ROOT = new URL('../templates/go/', import.meta.url);

/** Записывает шаблоны пакета pkg (tests, pg, kafka); возвращает пути записанных файлов. */
export function writeTemplates(pkg: string, header: string, vars: Record<string, string> = {}): string[] {
  const dir = new URL(`${pkg}/`, ROOT);
  if (!existsSync(dir)) return [];
  const { module } = projectOf();
  return readdirSync(dir).filter(f => f.endsWith('.tmpl')).sort().map(f => {
    const out = goPath(`${pkg}/zz_${f.replace(/\.tmpl$/, '')}`);
    writeFileSync(out, header + readFileSync(new URL(f, dir), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => ({ module, ...vars } as Record<string, string>)[k] ?? ''));
    return out;
  });
}
