// Книга сценариев (1.9.0): одна модель документации для Markdown и HTML — главы (файлы spec/), разделы, страницы
// сценариев с действием одного из трёх видов (команда, запрос, чтение по id) и индекс по полному ключу операции.
// Источник — IR, раскрытые сценарии (examples, fixtures) и профиль; ничего не исполняется и не читается из out/*.md.
// Каждый шаг render — отдельный процесс: каждый вызывает loadBook() сам (публичного снимка книги рядом с IR нет).

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadIR, loadScenarios, ownerOf, viewOwnerOf, idNotation,                                           } from '../lib.js';
import { useIdNotation } from './facts.js';
import { scenarioNames, scAnchor } from '../scenario-names.js';
import { loadProfile,              } from '../rel.js';

                                                            
                                                         

                            
                                                                                      
                                                                             
                
               
                                                             
                                                     
                                                                                                                      
                                                                                                           
                      
                                                                                                             
                                                                                   
                                                                                       
                
                                        
                                                
                                                                          
  
                                                                                                           
                                                                                                                                                              
                    
         
                                                            
                      
                                                                                                                               
                                                                                                  
                                  
  

// Порядок файлов — по коду символов имени (не localeCompare: не зависит от локали машины).
export const byName = (a        , b        ) => (a < b ? -1 : a > b ? 1 : 0);

// root — каталог проекта; путь в книге — относительно него (spec/<файл>), без абсолютных путей машины
export function readSpecFiles(root = '.')             {
  const register = scenarioNames();   // id уникальны во всех файлах: на них ссылаются якоря
  return readdirSync(join(root, 'spec')).filter(f => f.endsWith('.scenarios.yaml')).sort(byName)
    .map(f => ({ path: `spec/${f}`, file: loadScenarios(join(root, 'spec', f), undefined, register) }));
}

const anchorPart = (s        ) => s.replace(/[^a-zA-Z0-9-]+/g, '-');
// якоря главы и раздела — как в scenarios.md 1.8 (ch-<файл>, ch-<файл>-<раздел>)
export const chapterAnchor = (path        ) => `ch-${anchorPart(path.replace(/^.*\//, '').replace(/\.scenarios\.yaml$/, ''))}`;

export function buildBook(ir    , files            , profile                     )       {
  const p      = profile?.project ?? {};
  useIdNotation(ir, idNotation(ir, profile));   // id в книге — как в сценарии (facts.ts)
  const chapters            = [], pages                 = [];
  files.forEach(({ path, file }, index) => {
    const anchor = chapterAnchor(path);
    const own                 = file.scenarios.map((sc, i) => pageOf(ir, sc, index, path, file.rawScenarios?.[i]));
    const sections = Object.entries(file.sections).map(([key, s]) => ({ key, anchor: `${anchor}-${anchorPart(key)}`, title: s.title,
      ...(s.text ? { text: s.text } : {}), pages: own.filter(x => x.section === key) }));
    chapters.push({ index, key: path.replace(/^.*\//, '').replace(/\.scenarios\.yaml$/, ''), anchor, path, title: file.title,
      ...(file.intro ? { intro: file.intro } : {}), sections, pages: own });
    pages.push(...own);
  });
  const byKey = new Map                        ();
  for (const x of pages) byKey.set(x.key, [...(byKey.get(x.key) ?? []), x]);
  return { ir, project: { name: String(p.name ?? ''), lang: String(p.lang ?? 'ru'), timezone: String(p.timezone ?? 'UTC') },
    chapters, pages, byKey, byId: new Map(pages.map(x => [x.id, x])) };
}

function pageOf(ir    , sc          , chapter        , path        , raw          )               {
  // ключи then, записанные автором (events: [] — явная проверка, а не умолчание разбора; R62)
  const then = (raw       )?.then;
  const written = then && typeof then === 'object' && !Array.isArray(then) ? Object.keys(then) : [];
  const base = { id: sc.id, written, anchor: scAnchor(sc.id), title: sc.title, ...(sc.why ? { why: sc.why } : {}), chapter, section: sc.section, path, scenario: sc,
    ...('error' in sc.then ? { error: sc.then.error } : {}) };
  if (sc.read) {
    const aggregate = ir.aggregates[sc.read.type] ? sc.read.type : undefined;
    return { ...base, kind: 'read', ...(aggregate ? { aggregate } : {}), operation: 'read', key: `${sc.read.type}.read`, actor: sc.read.actor,
      ...opt(sc.read, ['as', 'at']) };
  }
  if (sc.query) {
    const aggregate = viewOwnerOf(ir, sc.query.view);
    return { ...base, kind: 'query', ...(aggregate ? { aggregate } : {}), operation: sc.query.view, key: `${aggregate ?? '?'}.${sc.query.view}`,
      actor: sc.query.actor, ...opt(sc.query, ['as', 'at']) };
  }
  const aggregate = ownerOf(ir, sc.when.command);
  return { ...base, kind: 'command', ...(aggregate ? { aggregate } : {}), operation: sc.when.command, key: `${aggregate ?? '?'}.${sc.when.command}`,
    actor: sc.when.actor, ...opt(sc.when, ['as', 'at', 'on']) };
}
const opt = (o     , keys          ) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, String(o[k])]));

// из каталога проекта: IR из out/, сценарии из spec/, профиль
export function loadBook()       {
  return buildBook(loadIR('out/model.ir.json'), readSpecFiles(), loadProfile());
}
