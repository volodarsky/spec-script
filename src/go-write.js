// Печать Go: по дереву каждой заготовки распределяем объявления вместе с их
// ссылками на пакеты. Список импортов собирается уже для конечного файла.
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
                                           

                                                                    
                                                                                                     
                                                                                                             
                                                                                                   
                                                                                  
const helper = fileURLToPath(new URL('../scripts/go-ast.go', import.meta.url));

function analyze(files                        )                         {
  return JSON.parse(execFileSync('go', ['run', helper], {
    input: JSON.stringify(files), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  }));
}

const alias = (dep            ) => dep.Alias || dep.Path.split('/').filter(x => !/^v\d+$/.test(x)).pop() ;
function add(out        , dep            ) {
  const name = alias(dep);
  const key = name === '_' || name === '.' ? `${name}:${dep.Path}` : name;
  const prev = out.imports.get(key);
  if (prev && prev.Path !== dep.Path) throw new Error(`импорт Go ${name}: и ${prev.Path}, и ${dep.Path}`);
  out.imports.set(key, dep);
}

function print(out        , own          ) {
  const std           = [], other           = [], single           = [];
  for (const { Alias, Path, Single } of out.imports.values()) {
    const line = (Alias ? Alias + ' ' : '') + JSON.stringify(Path);
    if (Single) single.push(`import ${line}\n\n`);
    else {
      const standard = !Path.split('/')[0].includes('.') && !own.some(o => Path === o || Path.startsWith(o + '/'));
      (standard ? std : other).push('\t' + line);
    }
  }
  const block = [...std.sort(), ...(std.length && other.length ? [''] : []), ...other.sort()];
  return out.head + '\n\n' + (block.length ? `import (\n${block.join('\n')}\n)\n\n` : '') +
    single.join('') + out.parts.join('\n\n') + '\n';
}

export function renderGo(files                        , { known = {}, own = [], split }          = {}) {
  const sources = analyze(files);
  const outputs = new Map                ();
  for (const [file, body] of Object.entries(files)) {
    const src = sources[file], bytes = Buffer.from(body);
    const head = bytes.toString('utf8', 0, src.PackageEnd);
    const deps = new Map((src.Imports ?? []).map(dep => [alias(dep), dep]));
    const decls = src.Decls ?? [];
    const targets = decls.map(d => split?.(file, d) ?? file);
    const whole = targets.every(path => path === file);
    const output = (path        ) => {
      if (!outputs.has(path)) outputs.set(path, { head, imports: new Map(), parts: [] });
      const out = outputs.get(path) ;
      for (const dep of src.Imports ?? []) if (dep.Alias === '_' || dep.Alias === '.') add(out, dep);
      return out;
    };
    if (whole) output(file).parts.push(bytes.toString('utf8', src.ImportsEnd).trim());
    for (const [i, d] of decls.entries()) {
      const out = output(targets[i]);
      for (const ref of d.Refs ?? []) {
        const dep = deps.get(ref);
        if (dep) add(out, dep);
        else if (Object.hasOwn(known, ref)) add(out, { Alias: '', Path: known[ref] });
      }
      if (d.Embed && !deps.has('embed')) add(out, { Alias: '_', Path: 'embed' });
      if (!whole) {
        const start = i === 0 ? src.ImportsEnd : d.Start;
        out.parts.push(bytes.toString('utf8', start, decls[i + 1]?.Start).trim());
      }
    }
  }
  return Object.fromEntries([...outputs].map(([path, out]) => [path, print(out, own)]));
}

export function writeGo(files                        , header        , o          = {})           {
  const rendered = renderGo(files, o);
  for (const [path, body] of Object.entries(rendered)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, header + body);
  }
  const all = [...Object.keys(rendered), ...(o.extra ?? [])];
  if (all.length) execFileSync('gofmt', ['-w', ...all]);
  return all;
}
