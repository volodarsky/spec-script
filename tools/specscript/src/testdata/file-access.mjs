// Записывает, какие файлы проекта читает и пишет шаг генерации (steps.test.ts): подключается через --import.
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { relative, resolve } from 'node:path';

const cwd = process.cwd(), seen = { reads: new Set(), writes: new Set() }, append = fs.appendFileSync;
const note = (kind, f) => { const p = relative(cwd, f instanceof URL ? f.pathname : resolve(String(f))); if (!p.startsWith('..') && !p.startsWith('node_modules')) seen[kind].add(p || '.'); };
const wrap = (kind, ...names) => { for (const n of names) { const own = fs[n]; fs[n] = (...a) => { if (typeof a[0] === 'string' || a[0] instanceof URL) note(kind, a[0]); return own.apply(fs, a); }; } };
wrap('reads', 'readFileSync', 'readdirSync', 'existsSync', 'statSync');
wrap('writes', 'writeFileSync', 'appendFileSync', 'rmSync', 'renameSync', 'unlinkSync', 'copyFileSync');
{ const own = fs.cpSync; fs.cpSync = (...a) => { note('reads', a[0]); note('writes', a[1]); return own.apply(fs, a); }; }
syncBuiltinESMExports();
process.on('exit', () => append(process.env.FILE_ACCESS, JSON.stringify({ step: process.argv[1].split('/').pop(), reads: [...seen.reads], writes: [...seen.writes] }) + '\n'));
