// Граница между краткими формами TypeSpec (и IR до 0.21) и планом команды.
// В плане нет отдельного пути исполнения для @to, @keepStatus или одного @creates.
import type { Field } from './lib.ts';

export const IR_VERSION = 1;
export type SourcePoint = { file: string; line: number; column: number };
export type CommandSource = {
  declaration: SourcePoint;
  branches: SourcePoint[];
  // Общие эффекты остаются различимы после распределения по веткам.
  effects?: Record<string, SourcePoint>;
  creates?: SourcePoint[];
  emits?: SourcePoint;
  // @eventField: «Событие.поле» — где задано выражение поля события
  eventFields?: Record<string, SourcePoint>;
  lets?: Record<string, SourcePoint>;
  ensures?: Record<string, SourcePoint>;
};

export type Creates = {
  aggregate: string; status: string;
  link?: string; backlink?: string; copy?: string[];
  id?: string; when?: string; as?: string;
  items?: string;   // createsEach: по записи на элемент списка; when, id и set видят item
  set?: Record<string, string>; emits?: string[];
};
export type Invocation = { relation: string; command: string; args?: Record<string, string>; when?: string };
export type Branch = {
  name?: string; // адрес ветки (src/addresses.ts), на поведение не влияет
  when?: string;
  to?: string; // нет — оставить текущий статус
  emits: string[];
  set?: Record<string, string>;
  creates: Creates[];
  invokes: Invocation[];
  invokesEach: Invocation[];
};
export type Command = {
  actors: string[]; from: string[]; params: Record<string, Field>;
  timer?: boolean; timerRun?: { view: string; every: 'minute' | 'hour' | 'day'; at?: string };
  internal?: boolean; standard?: boolean; httpImpl?: boolean; httpBody?: string;
  file?: { resource: string; max: number; types: string[]; open?: string };   // @file: команда принимает файл вместе с запросом (src/files.ts)
  fileOpen?: string;   // @file(#{ open }) у команды без HTTP: файл кладёт сервис, а кому его открыть, решает это представление
  keepStatus?: boolean;
  // @delete: команда удаляет запись; mode — как (soft — строка остаётся в базе, hard — стирается), inUse — отказ, если на неё ссылаются
  delete?: { mode: 'soft' | 'hard'; inUse?: string };
  hold?: string[];   // @hold: связи, чьи записи не меняются до конца команды (Postgres — FOR SHARE)
  guards?: { expr: string; error: string; param?: string; name?: string; first?: true }[];   // first — @guardFirst: до проверки статуса; стоят в начале списка
  forbidden?: Record<string, string>;
  otherwise?: string;
  consistency?: 'transaction' | 'saga';
  relations?: Record<string, { aggregate: string; param: string; many?: true; optional?: true; enum?: string }>;
  factory?: { id?: string };
  // @eventField: поле события о самом агрегате <- CEL (по состоянию до команды, как set)
  eventSet?: Record<string, Record<string, string>>;
  eventParams?: string[];   // параметры, что уходят в событие по имени (events.ts: markEventParams)
  // @let: локальные значения команды — выражение (с раскрытыми @rule); в остальных CEL команды имя уже раскрыто
  lets?: Record<string, { expr: string; label: string; src?: string }>;   // src — как написано, если expr раскрыт
  letSrc?: Record<string, string>;
  // @ensures: постусловия — self до команды, result после (с раскрытыми @rule и @let); проверяются до фиксации
  ensures?: { id: string; expr: string }[];   // раскрытое выражение команды -> как написано (с именами @let) — для читаемого вида
  branches: Branch[];
};

type CompactBranch = Partial<Omit<Branch, 'creates' | 'invokesEach'>> & {
  creates?: Creates | Creates[];
  invokesEach?: Invocation | Invocation[];
};
export type CommandInput = Omit<Command, 'branches'> & Pick<CompactBranch, 'to' | 'emits' | 'set' | 'creates'> & {
  branches?: CompactBranch[];
};

const list = <T>(value?: T | T[]): T[] => value === undefined ? [] : Array.isArray(value) ? value : [value];

export function normalizeCommand(input: CommandInput): Command {
  const { branches, to, emits, set, creates, ...command } = input;
  const choices: CompactBranch[] = branches ?? [{ to, emits, set, creates }];
  const plan = choices.map((b): Branch => {
    // @rule разворачивается на месте: общие creates у разных веток не должны делить объекты.
    const shared = branches && creates ? structuredClone(list(creates)) : [];
    const writes = branches && set ? { ...set, ...b.set } : b.set;
    return {
      ...(b.name !== undefined && { name: b.name }),
      ...(b.when !== undefined && { when: b.when }),
      ...(b.to !== undefined && { to: b.to }),
      ...(writes && { set: writes }),
      emits: branches && emits ? [...new Set([...emits, ...(b.emits ?? [])])] : b.emits ?? [],
      creates: [...shared, ...list(b.creates)],
      invokes: b.invokes ?? [],
      invokesEach: list(b.invokesEach),
    };
  });
  return { ...command, branches: plan };
}
