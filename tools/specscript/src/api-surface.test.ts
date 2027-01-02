// node --test: описание API для compat.sh (scripts/api-go.go) ловит несовместимые изменения
// и пропускает совместимые. Каждый случай — изменение одного объявления в маленьком модуле.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_GO = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'api-go.go');

const PORT = `package port

type Port interface{ Load() string }

type Reader interface{ Read() string }

type Case struct{ base }

type base struct{ ID string }

func (c Case) Title() string { return c.ID }

func New() Case { return Case{} }

type Note struct{ ID string }

type Other struct{ ID string }

type Record = Note
`;
// Реализация порта без статической проверки: проект собирается и после изменения порта,
// поэтому несовместимость видна по описанию API, а не по ошибке сборки.
const IMPL = `package impl

type store struct{}

func (store) Load() string { return "" }

var Stores = []any{store{}}
`;

function surface(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-api-go-'));
  try {
    writeFileSync(join(dir, 'go.mod'), 'module ex\n\ngo 1.22\n');
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const r = spawnSync('go', ['run', API_GO, '-impl', './impl/...', 'port'], { cwd: dir, encoding: 'utf8' });
    return { code: r.status, lines: r.stdout.split('\n').filter(Boolean), err: r.stderr };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const before = surface({ 'port/port.go': PORT, 'impl/impl.go': IMPL });
function lost(port: string, impl = IMPL) {
  const after = surface({ 'port/port.go': port, 'impl/impl.go': impl });
  assert.equal(after.code, 0, after.err);
  return before.lines.filter(l => !after.lines.includes(l));
}

test('api-go: поднятые поля и методы, реализуемые проектом интерфейсы', () => {
  assert.equal(before.code, 0, before.err);
  for (const line of ['port: field Case.ID string', 'port: method Case.Title() string', 'port: func New() Case',
    'port: implemented Port {Load() string}', 'port: interface Reader.Read() string'])
    assert.ok(before.lines.includes(line), `${line}\n${before.lines.join('\n')}`);
  assert.ok(!before.lines.some(l => l.includes('implemented Reader')));
  assert.ok(!before.lines.some(l => l.includes('base')), 'имя приватной встроенной структуры не входит в API');
});

test('api-go: несовместимые изменения теряют прежние строки', () => {
  assert.deepEqual(lost(PORT.replace('Load() string }', 'Load() string; Save() }')), ['port: implemented Port {Load() string}']);
  assert.deepEqual(lost(PORT.replace('struct{ ID string }', 'struct{ Name string }').replace('c.ID', 'c.Name')), ['port: field Case.ID string']);
  assert.deepEqual(lost(PORT.replace('func (c Case)', 'func (c *Case)')), ['port: method Case.Title() string']);
  assert.deepEqual(lost(PORT.replace('Read() string }', 'Read() []byte }')), ['port: interface Reader.Read() string']);
});

test('api-go: совместимые изменения не теряют строк', () => {
  // переименование приватной встроенной структуры с сохранением Case.ID и новая функция
  assert.deepEqual(lost(PORT.replaceAll('base', 'inner') + '\nfunc Extra() {}\n'), []);
  // новый метод интерфейса, который проект не реализует
  assert.deepEqual(lost(PORT.replace('Read() string }', 'Read() string; Close() }')), []);
  // новое поле и переименование параметра
  assert.deepEqual(lost(PORT.replace('struct{ ID string }', 'struct{ ID string; Note string }') + '\nfunc Find(id string) Case { return Case{} }\n'), []);
});

test('api-go: служебная метка specrt — не часть договора, остальные метки — часть', () => {
  const tagged = (tag: string) => PORT.replace('type Note struct{ ID string }', `type Note struct{ ID string \`${tag}\` }`);
  assert.deepEqual(lost(tagged('specrt:"service"')), []);
  assert.deepEqual(lost(tagged('json:"id"')), ['port: field Note.ID string', 'port: field Record.ID string']);
  assert.deepEqual(lost(tagged('json:"id" specrt:"service"')), ['port: field Note.ID string', 'port: field Record.ID string']);
});

// Прежний клиент собирается отдельно от описания: подтверждает, что потерянная строка — настоящая поломка.
const CLIENT = `package client

import "ex/port"

var x port.Note
var _ port.Record = x
`;
function clientBuilds(port: string) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-api-client-'));
  try {
    writeFileSync(join(dir, 'go.mod'), 'module ex\n\ngo 1.22\n');
    for (const [path, text] of Object.entries({ 'port/port.go': port, 'client/client.go': CLIENT })) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    return spawnSync('go', ['build', './...'], { cwd: dir, encoding: 'utf8' }).status === 0;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('api-go: псевдоним сравнивается по цели', () => {
  assert.ok(before.lines.includes('port: type Record = Note'), before.lines.join('\n'));
  // Смена цели при одинаковых полях: прежний клиент не собирается, строка псевдонима теряется.
  const other = PORT.replace('type Record = Note', 'type Record = Other');
  assert.equal(clientBuilds(PORT), true);
  assert.equal(clientBuilds(other), false);
  assert.deepEqual(lost(other), ['port: type Record = Note']);
  // Равнозначная цепочка псевдонимов: та же цель, клиент собирается.
  const chain = PORT.replace('type Record = Note', 'type Record = Mid\n\ntype Mid = Note');
  assert.equal(clientBuilds(chain), true);
  assert.deepEqual(lost(chain), []);
});

test('api-go: проект, который не собирается с новым портом, останавливает проверку', () => {
  const impl = IMPL.replace('package impl\n', 'package impl\n\nimport "ex/port"\n').replace('var Stores = []any{store{}}', 'var _ port.Port = store{}');
  assert.equal(surface({ 'port/port.go': PORT, 'impl/impl.go': impl }).code, 0);
  const broken = surface({ 'port/port.go': PORT.replace('Load() string }', 'Load() string; Save() }'), 'impl/impl.go': impl });
  assert.equal(broken.code, 1);
  assert.match(broken.err, /не собираются[\s\S]*missing method Save/);
});

const API_TS = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'api-ts.mjs');
const SDK = `export type Role = "Admin" | "Owner" | "Manager"
export interface Pet { species: "Dog" | "Cat"; name: string | null }
export function createApi(base: string) { return { listPets: (role: Role): Promise<Pet[]> => fetch(base + role).then(r => r.json()) } }
`;

function tsSurface(sdk: string) {
  const dir = mkdtempSync(join(tmpdir(), 'specscript-api-ts-'));
  try {
    writeFileSync(join(dir, 'zz_api.ts'), sdk);
    // typescript — из зависимостей инструментов (как из веб-клиента проекта в compat.sh)
    const r = spawnSync(process.execPath, [API_TS, dir], { cwd: join(dirname(API_TS), '..'), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.split('\n').filter(Boolean);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('api-ts: вариант объединения — отдельная строка, порядок вариантов не важен', () => {
  const was = tsSurface(SDK);
  for (const line of ['zz_api.ts: type Role', 'zz_api.ts: type Role | "Manager"', 'zz_api.ts: field Pet.species: "Cat" | "Dog"'])
    assert.ok(was.includes(line), `${line}\n${was.join('\n')}`);
  const lost = (sdk: string) => { const now = tsSurface(sdk); return was.filter(l => !now.includes(l)); };
  assert.deepEqual(lost(SDK.replace(' | "Manager"', '')), ['zz_api.ts: type Role | "Manager"']);
  assert.deepEqual(lost(SDK.replace(' | "Cat"', '')), ['zz_api.ts: field Pet.species: "Cat" | "Dog"']);
  assert.deepEqual(lost(SDK.replace('"Admin" | "Owner" | "Manager"', '"Manager" | "Admin" | "Owner"')
    .replace('"Dog" | "Cat"', '"Cat" | "Dog"').replace('string | null', 'null | string')), []);
  assert.deepEqual(lost(SDK.replace(' | "Manager"', ' | "Manager" | "Vet"') + 'export type Extra = "a" | "b"\n'), []);
});

// Направление: прежний вызов с двумя полями запроса должен подходить новому параметру.
const PAY_SDK = `export interface PayByInsuranceRequest { policyNumber: string; amount: number }
export interface InvoiceView { id: string; paid: number }
export function createApi(base: string) { return {
  payByInsurance: (id: string, body: PayByInsuranceRequest): Promise<InvoiceView> => fetch(base + id, { body: JSON.stringify(body) }).then(r => r.json()),
} }
`;
function against(oldSdk: string, newSdk: string) {
  const root = mkdtempSync(join(tmpdir(), 'specscript-api-ts-dir-'));
  try {
    for (const [d, text] of [['old', oldSdk], ['new', newSdk]]) {
      mkdirSync(join(root, d));
      writeFileSync(join(root, d, 'zz_api.ts'), text);
    }
    const r = spawnSync(process.execPath, [API_TS, '--against', join(root, 'old'), join(root, 'new')], { cwd: join(dirname(API_TS), '..'), encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test('api-ts --against: новое обязательное поле запроса ломает прежний вызов', () => {
  const same = against(PAY_SDK, PAY_SDK);
  assert.equal(same.code, 0, same.out);
  const required = against(PAY_SDK, PAY_SDK.replace('amount: number }', 'amount: number; confirmation: string }'));
  assert.equal(required.code, 1, required.out);
  assert.match(required.out, /zz_api\.ts: createApi\(\)\.payByInsurance: .*'body'.*confirmation/);
  const optional = against(PAY_SDK, PAY_SDK.replace('amount: number }', 'amount: number; confirmation?: string }'));
  assert.equal(optional.code, 0, optional.out);
  // Ответ — в обратном направлении: новое поле ответа совместимо, потерянное — нет.
  assert.equal(against(PAY_SDK, PAY_SDK.replace('paid: number }', 'paid: number; note: string }')).code, 0);
  const lostField = against(PAY_SDK, PAY_SDK.replace('; paid: number }', ' }'));
  assert.equal(lostField.code, 1);
  assert.match(lostField.out, /payByInsurance: .*paid/);
  // Расширение параметра совместимо, сужение — нет.
  assert.equal(against(PAY_SDK, PAY_SDK.replace('amount: number }', 'amount: number | string }')).code, 0);
  assert.equal(against(PAY_SDK.replace('amount: number }', 'amount: number | string }'), PAY_SDK).code, 1);
});
