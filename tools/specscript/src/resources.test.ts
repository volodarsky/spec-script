import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { profileProblems } from './profile-shape.ts';
import { readResources } from './resources.ts';

const TOOLS = join(dirname(fileURLToPath(import.meta.url)), '..');
const profile = (resources: string, rest = '') => parse(`project: { name: my-app, module: m }\nstorage: { kind: postgres }\napi: { kind: http }\n${rest}resources:\n${resources}`);
const s3 = 'kind: objectStorage, provider: s3';

test('resources: имена, префиксы и значения по умолчанию', () => {
  assert.deepEqual(readResources(profile(`  scanFiles: { ${s3} }\n  drafts: { ${s3}, required: false, retention: true, envPrefix: DRAFTS }`)), { problems: [], list: [
    { name: 'scanFiles', go: 'ScanFiles', envPrefix: 'MY_APP_SCAN_FILES', required: true, retention: false, deferred: false },
    { name: 'drafts', go: 'Drafts', envPrefix: 'DRAFTS', required: false, retention: true, deferred: false }] });
  assert.equal(readResources(profile(`  docs: { ${s3}, check: deferred }`)).list[0].deferred, true);
  for (const p of [{}, { resources: null }, profile(' ')]) assert.deepEqual(readResources(p), { list: [], problems: [] });
});

test('resources: ошибка названа путём, опечатка не проходит молча', () => {
  for (const [text, want] of [
    [`  docs: { ${s3}, retentoin: true }`, /^resources\.docs\.retentoin — незнакомый ключ/],
    [`  docs: { ${s3}, secretKey: abc }`, /^resources\.docs\.secretKey — незнакомый ключ/],
    [`  docs: { kind: queue, provider: s3 }`, /^resources\.docs\.kind — нужно objectStorage/],
    [`  docs: { kind: objectStorage }`, /^resources\.docs\.provider — нужно s3/],
    [`  docs: { ${s3}, required: "no" }`, /^resources\.docs\.required — true или false/],
    [`  docs: { ${s3}, check: true }`, /^resources\.docs\.check — deferred: команда выполнится/],
    [`  docs: { ${s3}, envPrefix: docs }`, /^resources\.docs\.envPrefix — латиница/],
    [`  Docs: { ${s3} }`, /^resources\.Docs — имя латиницей/],
    [`  ready: { ${s3} }`, /^resources\.ready — имя занято/],
    [`  docs: s3`, /^resources\.docs — нужен объект, а здесь строка/],
    [`  a: { ${s3}, envPrefix: X }\n  b: { ${s3}, envPrefix: X }`, /^resources\.b\.envPrefix — переменную X_ENDPOINT уже читает resources\.a/],
    [`  docs: { ${s3} }\n  docsPublic: { ${s3} }`, /^resources\.docsPublic\.envPrefix — переменную MY_APP_DOCS_PUBLIC_ENDPOINT уже читает resources\.docs/],
  ] as [string, RegExp][]) {
    const got = profileProblems(profile(text));
    assert.equal(got.length, 1, `${text}: ${got.join('; ')}`);
    assert.match(got[0], want);
  }
  assert.throws(() => profile(`  docs: { ${s3} }\n  docs: { ${s3} }`), /unique/);
  for (const p of ['project: { name: a, module: m }\n', 'project: { name: a, module: m, app: false }\nstorage: { kind: postgres }\napi: { kind: http }\n'])
    assert.match(profileProblems(parse(`${p}resources: { docs: { ${s3} } }`)).join(), /хранилища подключает go\/app/);
});

test('resources: сервис без раздела — прежний; раздел добавляет поля и модуль S3 в go.mod', () => {
  const dir = mkdtempSync(join(tmpdir(), 'resources-')), lab = join(TOOLS, '..', 'lab');
  try {
    for (const f of ['profile.yaml', 'out/model.ir.json', 'go/go.mod', 'go/go.sum', 'go/app']) cpSync(join(lab, f), join(dir, f), { recursive: true });
    symlinkSync(join(lab, 'node_modules'), join(dir, 'node_modules'));
    const full = readFileSync(join(dir, 'profile.yaml'), 'utf8'), mod = readFileSync(join(dir, 'go/go.mod'), 'utf8').replaceAll('../../specscript/runtime', join(TOOLS, 'runtime'));
    const emit = (text: string, goMod: string) => {
      writeFileSync(join(dir, 'profile.yaml'), text); writeFileSync(join(dir, 'go/go.mod'), goMod);
      const r = spawnSync('node', [join(TOOLS, 'src/emit-app.ts')], { cwd: dir, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return { app: readFileSync(join(dir, 'go/app/zz_app.go'), 'utf8'), mod: readFileSync(join(dir, 'go/go.mod'), 'utf8') };
    };
    const bare = mod.split('\n').filter(l => !/s3rt|minio/.test(l)).join('\n');
    const without = emit(full.slice(0, full.indexOf('\nresources:') + 1), bare);
    assert.doesNotMatch(without.app, /Resources|StopTimeout|s3rt|filert|RunAllFor/);
    assert.match(without.app, /\tdefer db\.Close\(\)\n[\s\S]*\t\t\treturn srv\.Shutdown\(sctx\)\n[\s\S]*\treturn specrt\.RunAll\(ctx, parts\.\.\.\)\n/);
    assert.equal(without.mod, bare, 'go.mod не тронут');
    const withS3 = emit(full, bare);
    assert.match(withS3.app, /Documents filert\.Store/);
    assert.match(withS3.mod, /specdev\/specscript\/s3rt v0\.0\.0/);
    assert.ok(withS3.mod.includes(`replace specdev/specscript/s3rt => ${join(TOOLS, 'runtime/s3rt')}`), withS3.mod);
    // отложенная проверка: без неё сервис не запускается, исполнитель — только с ней
    assert.match(withS3.app, /files\.Spaces\["previews"\]\.Scan == nil[\s\S]*files\.RunChecks\(/);
    assert.doesNotMatch(emit(full.replace(', check: deferred', ''), bare).app, /RunChecks|Scan == nil/);
    assert.match(withS3.mod, /minio-go\/v7 v7\.4\.1/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('svc.WithinCommand: при resources или storage.withinCommand, иначе — нет', async () => {
  const { withinEnabled } = await import('./resources.ts');
  assert.equal(withinEnabled({ storage: { kind: 'postgres' } }), false);
  assert.equal(withinEnabled({ storage: { kind: 'postgres', withinCommand: true } }), true);
  assert.equal(withinEnabled(profile(`  docs: { ${s3} }`)), true);
});

test('отложенная проверка: создающая команда с параметрами и единственное хранилище собираются', { skip: spawnSync('go', ['version']).status !== 0 && 'нет Go' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'deferred-')), lab = join(TOOLS, '..', 'lab');
  try {
    for (const f of ['profile.yaml', 'out', 'go']) cpSync(join(lab, f), join(dir, f), { recursive: true });
    symlinkSync(join(lab, 'node_modules'), join(dir, 'node_modules'));
    writeFileSync(join(dir, 'go/go.mod'), readFileSync(join(dir, 'go/go.mod'), 'utf8').replaceAll('../../specscript/runtime', join(TOOLS, 'runtime')));
    const text = readFileSync(join(lab, 'profile.yaml'), 'utf8'), ir = readFileSync(join(lab, 'out/model.ir.json'), 'utf8');
    for (const [name, resources, model] of [
      ['два хранилища', '$1, check: deferred }', ir],
      ['одно хранилище', '$1, check: deferred }', ir.replaceAll('"previews"', '"documents"')],
    ]) {
      const own = text.replace(/(documents: \{[^}]*?) \}/, resources);
      writeFileSync(join(dir, 'profile.yaml'), name === 'одно хранилище' ? own.replace(/\n  previews: .*/, '') : own);
      writeFileSync(join(dir, 'out/model.ir.json'), model);
      for (const part of ['emit-http', 'emit-app']) {
        const r = spawnSync('node', [join(TOOLS, `src/${part}.ts`)], { cwd: dir, encoding: 'utf8' });
        assert.equal(r.status, 0, `${name}, ${part}: ${r.stdout}${r.stderr}`);
      }
      const paper = readFileSync(join(dir, 'go/api/zz_paper.go'), 'utf8');
      assert.match(paper, /func attachAddPaper\(svc \*domain\.Service, c config, actor domain\.Actor\) filert\.Attach/);
      assert.match(paper, /Held\{Command: "Paper\.AddPaper", Record: "", Actor: who\}/);
      const vet = spawnSync('go', ['vet', './api', './app'], { cwd: join(dir, 'go'), encoding: 'utf8' });
      assert.equal(vet.status, 0, `${name}: ${vet.stderr}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
