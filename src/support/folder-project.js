// Проект «папка и документы» для проверок одновременных команд: закрытие папки и публикация документа решают каждая по чужой записи.
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const TOOLS = join(import.meta.dirname, '../..');
// папку не закрыть, пока в ней есть опубликованное; в закрытой не опубликовать. publish — ветка публикации
export function folderProject(root        , name        , publish        )         {
  const dir = join(root, name);
  for (const d of ['tsp', 'spec', 'go/impl', 'go/tests', 'node_modules/@specdev']) mkdirSync(join(dir, d), { recursive: true });
  symlinkSync(TOOLS, join(dir, 'node_modules/@specdev/specscript'), 'dir');
  writeFileSync(join(dir, 'profile.yaml'), `project: { name: t, module: specdev/t, model: tsp/main.tsp }\nstorage: { kind: postgres, schema: tx_${name} }\napi: { kind: http }\n`);
  writeFileSync(join(dir, 'tsp/main.tsp'), `import "@specdev/specscript";
using SpecScript;
namespace T;
enum Actor { Clerk, System }
enum FS { Open, Closed }
enum DS { Draft, Live }
@error model FolderClosed {}
@error model HasLive {}
@aggregate @hasMany("docs", Doc, "folderId") @initial(FS.Open) @terminal(FS.Closed) @sample(#{ id: "f-1", count: 0 })
model Folder { id: string; @status status: FS; count: int64; }
@commands(Folder) interface FolderCommands {
  @by(Actor.Clerk) @from(FS.Open) @guard("docs.all(d, d.status != 'Live')", HasLive) @branch(#{ to: FS.Closed, emits: #[] }) Close(): void;
  @by(Actor.System) @from(FS.Open) @forbidden(FS.Closed, FolderClosed) @branch(#{ set: #{ count: "self.count + 1" }, emits: #[] }) Touch(): void;
}
@aggregate @initial(DS.Draft) @terminal(DS.Live) @sample(#{ id: "d-1", folderId: "f-1" })
model Doc { id: string; @status status: DS; @ref(Folder, "folder") folderId: string; }
@commands(Doc) interface DocCommands { ${publish} Publish(): void; }
`);
  writeFileSync(join(dir, 'spec/main.scenarios.yaml'), `title: t
sections: { s: { title: Раздел } }
scenarios:
 - { id: s/publish, section: s, title: a, given: { Folder: { status: Open }, Doc: { status: Draft } }, when: { Publish: {}, by: Clerk }, then: { Doc: { status: Live } } }
 - { id: s/closed, section: s, title: b, given: { Folder: { status: Closed }, Doc: { status: Draft } }, when: { Publish: {}, by: Clerk }, then: { error: FolderClosed } }
 - { id: s/live, section: s, title: c, given: { Folder: { status: Open }, Doc: { status: Live } }, when: { Close: {}, by: Clerk }, then: { error: HasLive } }
`);
  writeFileSync(join(dir, 'go/impl/effects.go'), 'package impl\n\nimport "specdev/t/domain"\n\nfunc Effects() domain.Effects { return domain.Effects{} }\n');
  writeFileSync(join(dir, 'go/go.mod'), `module specdev/t\n\ngo 1.24\n\nrequire specdev/specscript v0.0.0\n\nreplace specdev/specscript => ${join(TOOLS, 'runtime')}\n`);
  return dir;
}
export const RISKY = `@by(Actor.Clerk) @from(DS.Draft) @guard("folder.status == 'Open'", FolderClosed) @branch(#{ to: DS.Live, emits: #[] })`;
export const HELD = RISKY.replace(' @branch', ' @hold("folder") @branch');
export const SAFE = `@by(Actor.Clerk) @from(DS.Draft) @branch(#{ to: DS.Live, emits: #[], invokes: #[#{ command: "folder.Touch" }] })`;
